import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  gcpApiFetch,
  ensureGcpApiEnabled,
  createWorkloadIdentityPool,
  isTransientIamError,
} from '../framework/infra-setup/api';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const gcpError = (code: number, status: string, message: string, reason?: string) => ({
  error: {
    code,
    status,
    message,
    ...(reason ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] } : {}),
  },
});

const ENABLED = { name: 'projects/p/services/iam.googleapis.com', state: 'ENABLED' };
const DISABLED = { name: 'projects/p/services/iam.googleapis.com', state: 'DISABLED' };
const POOL_NAME = 'projects/123456/locations/global/workloadIdentityPools/firebase-deploy-pool';

const SERVICE_USAGE_URL = 'https://serviceusage.googleapis.com/v1/projects/fresh-proj/services/iam.googleapis.com';
const POOL_URL = 'https://iam.googleapis.com/v1/projects/fresh-proj/locations/global/workloadIdentityPools/firebase-deploy-pool';
const POOL_CREATE_URL = 'https://iam.googleapis.com/v1/projects/fresh-proj/locations/global/workloadIdentityPools?workloadIdentityPoolId=firebase-deploy-pool';

describe('gcpApiFetch — structured GCP error parsing & sanitization', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('surfaces HTTP status, GCP error.status, message and reason without dropping them', async () => {
    vi.mocked(fetch).mockResolvedValue(
      json(403, gcpError(403, 'PERMISSION_DENIED', 'IAM API has not been used in project 123', 'SERVICE_DISABLED'))
    );
    let caught: any;
    try {
      await gcpApiFetch('https://iam.googleapis.com/v1/projects/p/x', 'tok');
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeTruthy();
    expect(caught.status).toBe(403);
    expect(caught.gcpStatus).toBe('PERMISSION_DENIED');
    expect(caught.gcpReason).toBe('SERVICE_DISABLED');
    expect(caught.message).toMatch(/GCP API error \(403\)/);
    expect(caught.message).toContain('PERMISSION_DENIED');
    expect(caught.message).toContain('SERVICE_DISABLED');
    expect(caught.message).toContain('IAM API has not been used in project 123');
    expect(isTransientIamError(caught)).toBe(true);
  });

  it('redacts bearer/OAuth tokens echoed in GCP error bodies', async () => {
    vi.mocked(fetch).mockResolvedValue(
      json(403, gcpError(
        403,
        'PERMISSION_DENIED',
        'denied for Authorization: Bearer ya29.SECRET_TOKEN_VALUE and access_token=ya29.OTHER_SECRET'
      ))
    );
    let caught: any;
    try {
      await gcpApiFetch('https://iam.googleapis.com/v1/projects/p/x', 'tok');
    } catch (e) {
      caught = e;
    }
    expect(caught.message).not.toContain('SECRET_TOKEN_VALUE');
    expect(caught.message).not.toContain('OTHER_SECRET');
    expect(caught.message).toContain('[redacted]');
  });

  it('does not classify a real PERMISSION_DENIED as transient', async () => {
    vi.mocked(fetch).mockResolvedValue(
      json(403, gcpError(403, 'PERMISSION_DENIED', 'Permission iam.workloadIdentityPools.create denied'))
    );
    let caught: any;
    try {
      await gcpApiFetch('https://iam.googleapis.com/v1/projects/p/x', 'tok');
    } catch (e) {
      caught = e;
    }
    expect(caught.status).toBe(403);
    expect(isTransientIamError(caught)).toBe(false);
  });
});

describe('ensureGcpApiEnabled — iam.googleapis.com before WIF calls', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('short-circuits with a single read when the API is already ENABLED (no write)', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(json(200, ENABLED));
    const log = vi.fn();

    await ensureGcpApiEnabled('tok', 'fresh-proj', 'iam.googleapis.com', log);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(SERVICE_USAGE_URL);
    expect((fetchMock.mock.calls[0][1] as any).method).toBe('GET');
  });

  it('enables a DISABLED API and polls until ENABLED', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, DISABLED))
      .mockResolvedValueOnce(json(200, { name: 'operations/enable-1', done: false }))
      .mockResolvedValueOnce(json(200, DISABLED))
      .mockResolvedValueOnce(json(200, ENABLED));
    const sleep = vi.fn(async () => {});

    await ensureGcpApiEnabled('tok', 'fresh-proj', 'iam.googleapis.com', vi.fn(), {
      attempts: 5, delayMs: 1, sleep,
    });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(String(fetchMock.mock.calls[1][0])).toBe(`${SERVICE_USAGE_URL}:enable`);
    expect((fetchMock.mock.calls[1][1] as any).method).toBe('POST');
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('fails after the bounded number of checks instead of hanging', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      if (init?.method === 'POST') return json(200, { name: 'operations/enable-1', done: false });
      return json(200, DISABLED);
    });
    const sleep = vi.fn(async () => {});

    await expect(
      ensureGcpApiEnabled('tok', 'fresh-proj', 'iam.googleapis.com', vi.fn(), { attempts: 3, delayMs: 1, sleep })
    ).rejects.toThrow(/did not become ENABLED on project fresh-proj after 3 checks/);
    // 1 initial GET + 1 POST + 3 poll GETs
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('surfaces a real 403 from the enable call instead of a generic timeout message', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, DISABLED))
      .mockResolvedValueOnce(json(403, gcpError(403, 'PERMISSION_DENIED', 'Permission serviceusage.services.enable denied')));

    await expect(
      ensureGcpApiEnabled('tok', 'fresh-proj', 'iam.googleapis.com', vi.fn(), { attempts: 3, sleep: vi.fn(async () => {}) })
    ).rejects.toThrow(/GCP API error \(403\).*PERMISSION_DENIED.*serviceusage\.services\.enable denied/);
  });
});

describe('createWorkloadIdentityPool — iam API enablement, DELETED recovery, real errors', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });
  const noSleep = { sleep: vi.fn(async () => {}) };

  it('enables iam.googleapis.com before touching the Workload Identity Pool', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, DISABLED))
      .mockResolvedValueOnce(json(200, { name: 'operations/enable-1', done: false }))
      .mockResolvedValueOnce(json(200, ENABLED))
      .mockResolvedValueOnce(json(200, { name: POOL_NAME, state: 'ACTIVE' }));

    const name = await createWorkloadIdentityPool('tok', 'fresh-proj', 'firebase-deploy-pool', vi.fn(), {
      ...noSleep,
      apiPollAttempts: 3,
    });

    expect(name).toBe(POOL_NAME);
    const urls = fetchMock.mock.calls.map((c: any) => String(c[0]));
    expect(urls[0]).toBe(SERVICE_USAGE_URL);
    expect(urls[1]).toBe(`${SERVICE_USAGE_URL}:enable`);
    expect(urls[2]).toBe(SERVICE_USAGE_URL);
    expect(urls[3]).toBe(POOL_URL);
    expect(urls.findIndex((u) => u.includes('workloadIdentityPools'))).toBeGreaterThan(urls.findIndex((u) => u.includes(':enable')));
  });

  it('returns an existing ACTIVE pool on GET with zero writes (e2e keyless path)', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, ENABLED))
      .mockResolvedValueOnce(json(200, { name: POOL_NAME, state: 'ACTIVE' }));

    const name = await createWorkloadIdentityPool('tok', 'fresh-proj', 'firebase-deploy-pool', vi.fn(), noSleep);

    expect(name).toBe(POOL_NAME);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[0][1] as any).method).toBe('GET');
    expect((fetchMock.mock.calls[1][1] as any).method).toBe('GET');
  });

  it('restores a soft-deleted pool via :undelete and polls until ACTIVE', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, ENABLED))
      .mockResolvedValueOnce(json(200, { name: POOL_NAME, state: 'DELETED' }))
      .mockResolvedValueOnce(json(200, { name: `${POOL_NAME}/operations/undelete-1`, done: false }))
      .mockResolvedValueOnce(json(200, { name: `${POOL_NAME}/operations/undelete-1`, done: true }))
      .mockResolvedValueOnce(json(404, gcpError(404, 'NOT_FOUND', 'Requested entity was not found')))
      .mockResolvedValueOnce(json(200, { name: POOL_NAME, state: 'ACTIVE' }));

    const name = await createWorkloadIdentityPool('tok', 'fresh-proj', 'firebase-deploy-pool', vi.fn(), {
      ...noSleep,
      pollAttempts: 5,
    });

    expect(name).toBe(POOL_NAME);
    const calls = fetchMock.mock.calls.map((c: any) => ({ url: String(c[0]), method: c[1]?.method }));
    const undelete = calls.find((c) => c.url === `https://iam.googleapis.com/v1/${POOL_NAME}:undelete`);
    expect(undelete).toBeTruthy();
    expect(undelete?.method).toBe('POST');
    // No provider/pool create POST while restoring.
    expect(calls.some((c) => c.url === POOL_CREATE_URL)).toBe(false);
  });

  it('surfaces a real 403 on pool creation instead of timing out with a propagation message', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, ENABLED))
      .mockResolvedValueOnce(json(404, gcpError(404, 'NOT_FOUND', 'Requested entity was not found')))
      .mockResolvedValueOnce(json(403, gcpError(403, 'PERMISSION_DENIED', 'Permission iam.workloadIdentityPools.create denied')));

    await expect(
      createWorkloadIdentityPool('tok', 'fresh-proj', 'firebase-deploy-pool', vi.fn(), { ...noSleep, attempts: 2 })
    ).rejects.toThrow(/GCP API error \(403\).*PERMISSION_DENIED.*iam\.workloadIdentityPools\.create denied/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries transient SERVICE_DISABLED on pool creation with a bounded backoff', async () => {
    const fetchMock = vi.mocked(fetch);
    const sleep = vi.fn(async () => {});
    fetchMock
      .mockResolvedValueOnce(json(200, ENABLED))
      .mockResolvedValueOnce(json(404, gcpError(404, 'NOT_FOUND', 'Requested entity was not found')))
      .mockResolvedValueOnce(json(403, gcpError(403, 'PERMISSION_DENIED', 'API has not been used in project fresh-proj', 'SERVICE_DISABLED')))
      .mockResolvedValueOnce(json(200, { name: POOL_NAME, state: 'ACTIVE' }))
      .mockResolvedValueOnce(json(200, { name: POOL_NAME, state: 'ACTIVE' }));

    const name = await createWorkloadIdentityPool('tok', 'fresh-proj', 'firebase-deploy-pool', vi.fn(), {
      sleep,
      attempts: 3,
      baseDelayMs: 1,
    });

    expect(name).toBe(POOL_NAME);
    const createCalls = fetchMock.mock.calls.filter((c: any) => String(c[0]) === POOL_CREATE_URL);
    expect(createCalls).toHaveLength(2);
    expect(createCalls.every((c: any) => c[1]?.method === 'POST')).toBe(true);
    expect(sleep).toHaveBeenCalled();
  });

  it('fails cleanly after bounded retries when SERVICE_DISABLED persists', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(json(200, ENABLED))
      .mockResolvedValueOnce(json(404, gcpError(404, 'NOT_FOUND', 'Requested entity was not found')))
      .mockImplementation(async () => json(403, gcpError(403, 'PERMISSION_DENIED', 'API has not been used in project fresh-proj', 'SERVICE_DISABLED')));

    await expect(
      createWorkloadIdentityPool('tok', 'fresh-proj', 'firebase-deploy-pool', vi.fn(), {
        sleep: vi.fn(async () => {}), attempts: 3, baseDelayMs: 1,
      })
    ).rejects.toThrow(/GCP API error \(403\).*SERVICE_DISABLED/);
    const createCalls = fetchMock.mock.calls.filter((c: any) => String(c[0]) === POOL_CREATE_URL);
    expect(createCalls).toHaveLength(3);
  });
});

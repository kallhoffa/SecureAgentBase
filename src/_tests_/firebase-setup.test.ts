import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  addFirebaseToProject,
  ensureGcpProjectExists,
} from '../framework/infra-setup/firebase-setup';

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

const SERVICE_USAGE_URL = 'https://serviceusage.googleapis.com/v1/projects/proj-1/services/firebase.googleapis.com';
const FIREBASE_PROJECT_URL = 'https://firebase.googleapis.com/v1beta1/projects/proj-1';
const FIREBASE_ADD_URL = 'https://firebase.googleapis.com/v1beta1/projects/proj-1:addFirebase';

const urlOf = (call: any[]) => String(call[0]);
const initOf = (call: any[]) => (call[1] || {}) as any;
const headersOf = (call: any[]) => (initOf(call).headers || {}) as Record<string, string>;
const isFirebaseCall = (call: any[]) => urlOf(call).startsWith('https://firebase.googleapis.com/');
const isAddFirebaseCall = (call: any[]) => urlOf(call) === FIREBASE_ADD_URL && initOf(call).method === 'POST';

describe('addFirebaseToProject — GET-before-POST, quota safety, LRO', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('returns after a single GET with zero POST :addFirebase for an existing Firebase project', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      if (String(url) === SERVICE_USAGE_URL) return json(200, { state: 'ENABLED' });
      if (String(url) === FIREBASE_PROJECT_URL) return json(200, { projectId: 'proj-1', state: 'ACTIVE' });
      throw new Error(`Unexpected fetch ${url}`);
    });

    const result = await addFirebaseToProject('tok', 'proj-1', { sleep: vi.fn(async () => {}) });

    expect(result.alreadyExists).toBe(true);
    expect(calls.filter(isFirebaseCall)).toHaveLength(1);
    expect(calls.filter(isAddFirebaseCall)).toHaveLength(0);
  });

  it('enables firebase.googleapis.com before :addFirebase and sends x-goog-user-project on Firebase requests', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    let enabled = false;
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === SERVICE_USAGE_URL) return json(200, { state: enabled ? 'ENABLED' : 'DISABLED' });
      if (u === `${SERVICE_USAGE_URL}:enable`) {
        enabled = true;
        return json(200, { name: 'operations/enable-1', done: false });
      }
      if (u === FIREBASE_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'Requested entity was not found'));
      if (u === FIREBASE_ADD_URL) return json(200, { name: 'operations/add-1', done: true, response: { projectId: 'proj-1' } });
      throw new Error(`Unexpected fetch ${url}`);
    });

    await addFirebaseToProject('tok', 'proj-1', { sleep: vi.fn(async () => {}) });

    const urls = calls.map(urlOf);
    const enableIdx = urls.indexOf(`${SERVICE_USAGE_URL}:enable`);
    const addIdx = urls.findIndex((u) => u === FIREBASE_ADD_URL);
    expect(enableIdx).toBeGreaterThanOrEqual(0);
    expect(addIdx).toBeGreaterThan(enableIdx);
    expect(urls[0]).toBe(SERVICE_USAGE_URL);

    for (const call of calls.filter(isFirebaseCall)) {
      expect(headersOf(call)['x-goog-user-project']).toBe('proj-1');
    }
  });

  it('polls the :addFirebase operation to done: true before returning', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === SERVICE_USAGE_URL) return json(200, { state: 'ENABLED' });
      if (u === FIREBASE_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'not found'));
      if (u === FIREBASE_ADD_URL) {
        return json(200, { name: 'operations/projects/proj-1/addFirebase', done: false });
      }
      if (u === 'https://firebase.googleapis.com/v1beta1/operations/projects/proj-1/addFirebase') {
        const polls = calls.filter((c) => urlOf(c) === u).length;
        if (polls === 1) return json(200, { name: 'operations/projects/proj-1/addFirebase', done: false });
        return json(200, { name: 'operations/projects/proj-1/addFirebase', done: true, response: { projectId: 'proj-1' } });
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    const sleep = vi.fn(async () => {});

    const result = await addFirebaseToProject('tok', 'proj-1', {
      sleep,
      pollDelayMs: 10,
      pollAttempts: 5,
    });

    expect(result.operation).toEqual({ projectId: 'proj-1' });
    const pollCalls = calls.filter((c) => urlOf(c).includes('/operations/projects/proj-1/addFirebase'));
    expect(pollCalls).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('fails immediately on a deterministic 403 PERMISSION_DENIED (1 POST attempt)', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === SERVICE_USAGE_URL) return json(200, { state: 'ENABLED' });
      if (u === FIREBASE_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'not found'));
      if (u === FIREBASE_ADD_URL) {
        return json(403, gcpError(403, 'PERMISSION_DENIED', 'The caller does not have permission'));
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    const sleep = vi.fn(async () => {});

    await expect(addFirebaseToProject('tok', 'proj-1', { sleep })).rejects.toThrow(
      /403 PERMISSION_DENIED.*caller does not have permission/
    );
    expect(calls.filter(isAddFirebaseCall)).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('retries transient 403 SERVICE_DISABLED with a bounded cap of 3 attempts (5s -> 15s)', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === SERVICE_USAGE_URL) return json(200, { state: 'ENABLED' });
      if (u === FIREBASE_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'not found'));
      if (u === FIREBASE_ADD_URL) {
        return json(403, gcpError(403, 'PERMISSION_DENIED', 'Firebase Management API has not been used in project proj-1', 'SERVICE_DISABLED'));
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    const sleep = vi.fn(async () => {});

    await expect(addFirebaseToProject('tok', 'proj-1', { sleep })).rejects.toThrow(/SERVICE_DISABLED/);
    expect(calls.filter(isAddFirebaseCall)).toHaveLength(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([5000, 15000]);
  });

  it('does not loop on 429 RESOURCE_EXHAUSTED and surfaces a sanitized wait-60s message', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === SERVICE_USAGE_URL) return json(200, { state: 'ENABLED' });
      if (u === FIREBASE_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'not found'));
      if (u === FIREBASE_ADD_URL) {
        return json(
          429,
          gcpError(
            429,
            'RESOURCE_EXHAUSTED',
            "Quota exceeded for quota metric 'Provision requests' and limit 'ProvisionPerMinutePerProject'. Authorization: Bearer ya29.SECRET_TOKEN_VALUE",
            'RATE_LIMIT_EXCEEDED'
          )
        );
      }
      throw new Error(`Unexpected fetch ${url}`);
    });
    const sleep = vi.fn(async () => {});

    let caught: any;
    try {
      await addFirebaseToProject('tok', 'proj-1', { sleep });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeTruthy();
    const message = String(caught.message || '');
    expect(message).toMatch(/rate limit/i);
    expect(message).toMatch(/60 seconds/);
    expect(message).toMatch(/ProvisionPerMinutePerProject/);
    expect(message).not.toContain('SECRET_TOKEN_VALUE');
    expect(message).not.toContain('"error"');
    expect(calls.filter(isAddFirebaseCall)).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('falls back once without x-goog-user-project on a consumer-project permission error', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    let firebaseGets = 0;
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === SERVICE_USAGE_URL) return json(200, { state: 'ENABLED' });
      if (u === FIREBASE_PROJECT_URL) {
        firebaseGets += 1;
        if (firebaseGets === 1) {
          return json(403, gcpError(403, 'PERMISSION_DENIED', 'serviceusage.services.use denied for consumer project', 'USER_PROJECT_DENIED'));
        }
        return json(200, { projectId: 'proj-1', state: 'ACTIVE' });
      }
      throw new Error(`Unexpected fetch ${url}`);
    });

    const result = await addFirebaseToProject('tok', 'proj-1', { sleep: vi.fn(async () => {}) });

    expect(result.alreadyExists).toBe(true);
    const firebaseCalls = calls.filter(isFirebaseCall);
    expect(firebaseCalls).toHaveLength(2);
    expect(headersOf(firebaseCalls[0])['x-goog-user-project']).toBe('proj-1');
    expect(headersOf(firebaseCalls[1])['x-goog-user-project']).toBeUndefined();
    expect(calls.filter(isAddFirebaseCall)).toHaveLength(0);
  });
});

describe('ensureGcpProjectExists — global 409 collisions get a cryptographic suffix', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const CRM_PROJECT_URL = 'https://cloudresourcemanager.googleapis.com/v1/projects/my-proj';
  const CRM_CREATE_URL = 'https://cloudresourcemanager.googleapis.com/v1/projects';
  const SUFFIXED_URL = 'https://cloudresourcemanager.googleapis.com/v1/projects/my-proj-abcd';

  it('returns an existing accessible project with no create POST', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      if (String(url) === CRM_PROJECT_URL) return json(200, { projectId: 'my-proj', lifecycleState: 'ACTIVE' });
      throw new Error(`Unexpected fetch ${url}`);
    });

    const result = await ensureGcpProjectExists('tok', 'my-proj', 'My App', { sleep: vi.fn(async () => {}) });
    expect(result).toEqual({ projectId: 'my-proj', suffixedFrom: null });
    expect(calls.filter((c) => initOf(c).method === 'POST')).toHaveLength(0);
  });

  it('retries a 409 collision once with a 4-hex suffix and returns the actual created projectId', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    let createCount = 0;
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === CRM_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'Not found'));
      if (u === CRM_CREATE_URL && init?.method === 'POST') {
        createCount += 1;
        if (createCount === 1) return json(409, gcpError(409, 'ALREADY_EXISTS', 'Requested entity already exists'));
        return json(200, { name: 'operations/create-1', done: true, response: { projectId: 'my-proj-abcd' } });
      }
      if (u === SUFFIXED_URL) return json(200, { projectId: 'my-proj-abcd', lifecycleState: 'ACTIVE' });
      throw new Error(`Unexpected fetch ${url}`);
    });
    const sleep = vi.fn(async () => {});

    const result = await ensureGcpProjectExists('tok', 'my-proj', 'My App', {
      sleep,
      randomBytes: () => new Uint8Array([0xab, 0xcd]),
    });

    expect(result).toEqual({ projectId: 'my-proj-abcd', suffixedFrom: 'my-proj' });
    const createCalls = calls.filter((c) => urlOf(c) === CRM_CREATE_URL && initOf(c).method === 'POST');
    expect(createCalls).toHaveLength(2);
    const bodies = createCalls.map((c) => JSON.parse(initOf(c).body));
    expect(bodies[0]).toEqual({ projectId: 'my-proj', name: 'My App' });
    expect(bodies[1]).toEqual({ projectId: 'my-proj-abcd', name: 'My App' });
    // Wait path polls the suffixed project, never reuses the colliding ID.
    expect(calls.some((c) => urlOf(c) === SUFFIXED_URL)).toBe(true);
  });

  it('fails closed when the suffixed ID also collides (409)', async () => {
    const fetchMock = vi.mocked(fetch);
    const calls: any[][] = [];
    fetchMock.mockImplementation(async (url: any, init?: any) => {
      calls.push([url, init]);
      const u = String(url);
      if (u === CRM_PROJECT_URL) return json(404, gcpError(404, 'NOT_FOUND', 'Not found'));
      if (u === CRM_CREATE_URL && init?.method === 'POST') {
        return json(409, gcpError(409, 'ALREADY_EXISTS', 'Requested entity already exists'));
      }
      throw new Error(`Unexpected fetch ${url}`);
    });

    await expect(
      ensureGcpProjectExists('tok', 'my-proj', 'My App', {
        sleep: vi.fn(async () => {}),
        randomBytes: () => new Uint8Array([0xab, 0xcd]),
      })
    ).rejects.toThrow(/both taken/i);
    expect(calls.filter((c) => initOf(c).method === 'POST')).toHaveLength(2);
  });
});

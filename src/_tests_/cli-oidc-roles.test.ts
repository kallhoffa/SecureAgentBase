import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { setupOidc, assertValidRepoName } from '../../cli/src/lib/github';
import { fetchVmLogs, createServiceAccount, grantRole } from '../../cli/src/lib/gcp';
import type { AuthClient } from '../../cli/src/lib/auth';

const mockAuth: AuthClient = {
  getToken: vi.fn(async () => 'test-token'),
  getProjectId: vi.fn(async () => 'fresh-proj-123'),
  getClientEmail: vi.fn(async () => 'operator@example.com'),
};

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('CLI setupOidc (CEL injection + least-privilege roles)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('rejects a repo name that breaks out of the CEL condition', async () => {
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
    // `'} || assertion.repository.startsWith('x` would escape the single-quoted
    // CEL string and let ANY repository impersonate the deploy SAs.
    await expect(
      setupOidc(mockAuth, 'fresh-proj-123', "evil/repo'} || assertion.repository.startsWith('x")
    ).rejects.toThrow(/Invalid repository name/);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('rejects repo names with spaces, quotes, and CEL metacharacters', () => {
    for (const bad of ["a b/c", "a/b'", 'a/b"', 'a/b`', 'a/b\\', 'a/b;c']) {
      expect(() => assertValidRepoName(bad)).toThrow(/Invalid repository name/);
    }
  });

  it('accepts ordinary repo names (letters, digits, . _ -)', () => {
    expect(() => assertValidRepoName('kallhoffa/SecureAgentBase')).not.toThrow();
    expect(() => assertValidRepoName('user-01/my_app.v2')).not.toThrow();
  });

  it('never grants iam.securityAdmin or workloadIdentityPoolAdmin to deploy SAs', async () => {
    // Pool create (ok), provider create (ok), 2x SA create (ok),
    // then per-SA: getIamPolicy + setIamPolicy + the four grantRole calls
    // (grantRole = getIamPolicy + setIamPolicy per role via gcp.ts grantRole).
    const fetchMock = vi.fn().mockImplementation(async (url: any, init?: any) => {
      const u = String(url);
      if (u.includes(':setIamPolicy')) return jsonResponse(200, {});
      if (u.includes(':getIamPolicy')) return jsonResponse(200, { etag: 'e', bindings: [] });
      return jsonResponse(200, { email: `${u.split('/').pop()}@fresh-proj-123.iam.gserviceaccount.com` });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await setupOidc(mockAuth, 'fresh-proj-123', 'kallhoffa/SecureAgentBase');

    const allBodies = fetchMock.mock.calls.map((c: any) => String(c[1]?.body || ''));
    const urls = fetchMock.mock.calls.map((c: any) => String(c[0]));
    const everything = allBodies.join('\n') + '\n' + urls.join('\n');
    expect(everything).not.toContain('roles/iam.securityAdmin');
    expect(everything).not.toContain('roles/iam.workloadIdentityPoolAdmin');
    // The wizard-parity role set IS granted.
    expect(everything).toContain('roles/firebase.admin');
    expect(everything).toContain('roles/datastore.owner');
    expect(everything).toContain('roles/serviceusage.serviceUsageConsumer');
    expect(everything).toContain('roles/serviceusage.serviceUsageAdmin');
    expect(everything).toContain("assertion.ref == 'refs/heads/main'");
  });

  it('writes IAM policy version 3 so conditional bindings survive', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: any, init?: any) => {
      const u = String(url);
      if (u.includes(':setIamPolicy')) return jsonResponse(200, {});
      if (u.includes(':getIamPolicy')) return jsonResponse(200, { etag: 'e', bindings: [] });
      return jsonResponse(200, { email: 'firebase-deploy-staging@fresh-proj-123.iam.gserviceaccount.com' });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await setupOidc(mockAuth, 'fresh-proj-123', 'kallhoffa/SecureAgentBase');

    const setCalls = fetchMock.mock.calls.filter((c: any) => String(c[0]).includes(':setIamPolicy') && String(c[0]).includes('serviceAccounts'));
    expect(setCalls.length).toBeGreaterThan(0);
    for (const c of setCalls) {
      const body = JSON.parse(String(c[1]?.body));
      expect(body.policy.version).toBe(3);
    }
    const saGetCalls = fetchMock.mock.calls.filter((c: any) => String(c[0]).includes('serviceAccounts') && String(c[0]).includes(':getIamPolicy'));
    for (const c of saGetCalls) {
      const body = JSON.parse(String(c[1]?.body));
      expect(body.options.requestedPolicyVersion).toBe(3);
    }
  });

  it('setupOidc returns a provider resource name (not the bare pool) for GCP_WIF_PROVIDER', async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: any, init?: any) => {
      const u = String(url);
      if (u.includes(':setIamPolicy')) return jsonResponse(200, {});
      if (u.includes(':getIamPolicy')) return jsonResponse(200, { etag: 'e', bindings: [] });
      return jsonResponse(200, { email: 'firebase-deploy-staging@fresh-proj-123.iam.gserviceaccount.com' });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await setupOidc(mockAuth, 'fresh-proj-123', 'kallhoffa/SecureAgentBase');
    expect(result.wifProviderName).toContain('/providers/');
    expect(result.wifProviderName).not.toBe(result.wifPoolName);
  });
});

describe('CLI fetchVmLogs (serial port endpoint)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('reads /serialPort?port=1 and returns plain-text contents without atob', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, { contents: 'BOOT: Node.js 22.24.0 installed\nKIMAKI_BOT_ONLINE' })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const logs = await fetchVmLogs(mockAuth, 'fresh-proj-123', 'us-central1-a', 'agent-vm');
    expect(logs).toBe('BOOT: Node.js 22.24.0 installed\nKIMAKI_BOT_ONLINE');
    const url = String(fetchMock.mock.calls[0][0]);
    // The serialPortOutput endpoint returns base64 line-wrapped payloads and
    // is browser-CORS-blocked; /serialPort returns plain text.
    expect(url).toContain('/serialPort?port=1');
    expect(url).not.toContain('serialPortOutput');
  });

  it('returns empty string when contents is missing', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(200, {}));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    await expect(fetchVmLogs(mockAuth, 'p', 'z', 'vm')).resolves.toBe('');
  });
});

describe('createServiceAccount (GET-before-POST, Option C)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('returns a pre-created SA without any POST (read-only IAM path)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, { email: 'secureagent-runtime@fresh-proj-123.iam.gserviceaccount.com', displayName: 'x' })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const sa = await createServiceAccount(mockAuth, 'fresh-proj-123', 'secureagent-runtime', 'SecureAgent VM Runtime');
    expect(sa.email).toBe('secureagent-runtime@fresh-proj-123.iam.gserviceaccount.com');
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/serviceAccounts/secureagent-runtime%40fresh-proj-123.iam.gserviceaccount.com');
    expect(url).not.toContain(':create');
    expect(fetchMock).toHaveBeenCalledTimes(1); // no POST at all
  });

  it('creates via POST when the SA is absent (404 on the GET)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(404, { error: { code: 404 } }))
      .mockResolvedValueOnce(jsonResponse(200, { email: 'new-sa@fresh-proj-123.iam.gserviceaccount.com' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const sa = await createServiceAccount(mockAuth, 'fresh-proj-123', 'new-sa', 'New');
    expect(sa.email).toBe('new-sa@fresh-proj-123.iam.gserviceaccount.com');
    const postUrl = String(fetchMock.mock.calls[1][0]);
    expect(postUrl).toContain('/serviceAccounts');
    expect(String(fetchMock.mock.calls[1][1]?.method)).toBe('POST');
  });
});

describe('grantRole conditional-binding semantics (audit round 20)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('short-circuits with zero writes when member is already in an unconditional binding', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        etag: 'e1',
        bindings: [{ role: 'roles/firebase.admin', members: ['serviceAccount:sa@p.iam.gserviceaccount.com'] }],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await grantRole(mockAuth, 'projects/fresh-proj-123', 'serviceAccount:sa@p.iam.gserviceaccount.com', 'roles/firebase.admin');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails closed when member is only bound via a conditional binding (no silent skip or upgrade)', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        etag: 'e1',
        bindings: [{
          role: 'roles/firebase.admin',
          members: ['serviceAccount:sa@p.iam.gserviceaccount.com'],
          condition: { title: 'scoped', expression: 'request.time < timestamp("2025-01-01T00:00:00Z")' },
        }],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      grantRole(mockAuth, 'projects/fresh-proj-123', 'serviceAccount:sa@p.iam.gserviceaccount.com', 'roles/firebase.admin')
    ).rejects.toThrow(/Refusing to assume or upgrade/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('appends to the unconditional binding in a mixed conditional + unconditional policy', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          etag: 'e1',
          bindings: [
            {
              role: 'roles/firebase.admin',
              members: ['user:temp@example.com'],
              condition: { title: 'temp', expression: 'request.time < timestamp("2027-01-01T00:00:00Z")' },
            },
            {
              role: 'roles/firebase.admin',
              members: ['user:owner@example.com'],
            },
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse(200, {}));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await grantRole(mockAuth, 'projects/fresh-proj-123', 'serviceAccount:sa@p.iam.gserviceaccount.com', 'roles/firebase.admin');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body.policy.bindings[0].members).toEqual(['user:temp@example.com']);
    expect(body.policy.bindings[1].members).toEqual([
      'user:owner@example.com',
      'serviceAccount:sa@p.iam.gserviceaccount.com',
    ]);
  });

  it('fails closed when only conditional bindings exist for the role and member is absent', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        etag: 'e1',
        bindings: [{
          role: 'roles/firebase.admin',
          members: ['user:other@example.com'],
          condition: { title: 'scoped', expression: 'request.time < timestamp("2027-01-01T00:00:00Z")' },
        }],
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      grantRole(mockAuth, 'projects/fresh-proj-123', 'serviceAccount:sa@p.iam.gserviceaccount.com', 'roles/firebase.admin')
    ).rejects.toThrow(/only CONDITIONAL/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

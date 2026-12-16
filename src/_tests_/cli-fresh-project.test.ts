import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  addFirebaseToProject,
  createWebApp,
  getWebAppConfig,
  setupFirebaseProject,
} from '../../cli/src/lib/firebase';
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

describe('CLI fresh-project Firebase onboarding', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('polls long-running Operation from POST /webApps until appId is ready', async () => {
    const fetchMock = vi
      .fn()
      // 1. POST /webApps returns an incomplete Operation (no appId)
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/waf.123' }))
      // 2. First poll: still running
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/waf.123', done: false }))
      // 3. Second poll: done with appId
      .mockResolvedValueOnce(
        jsonResponse(200, {
          name: 'operations/waf.123',
          done: true,
          response: { appId: '1:999:web:fresh', displayName: 'staging' },
        })
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = createWebApp(mockAuth, 'fresh-proj-123', 'staging');
    await vi.runAllTimersAsync();
    const app = await promise;

    expect(app.appId).toBe('1:999:web:fresh');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://firebase.googleapis.com/v1beta1/operations/waf.123'
    );
  });

  it('falls back to listWebApps when Operation completes without response.appId', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/waf.456', done: true }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          apps: [{ appId: '1:999:web:listed', displayName: 'staging' }],
        })
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const app = await createWebApp(mockAuth, 'fresh-proj-123', 'staging');
    expect(app.appId).toBe('1:999:web:listed');
  });

  it('rejects empty appId in getWebAppConfig without issuing a /webApps/undefined/config request', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(getWebAppConfig(mockAuth, 'fresh-proj-123', '')).rejects.toThrow(
      /missing appId/i
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retries transient 400 INVALID_ARGUMENT in getWebAppConfig during fresh app provisioning', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(400, { error: { code: 400, message: 'Request contains an invalid argument.', status: 'INVALID_ARGUMENT' } })
      )
      .mockResolvedValueOnce(
        jsonResponse(200, { apiKey: 'AIzaTestKey', projectId: 'fresh-proj-123' })
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = getWebAppConfig(mockAuth, 'fresh-proj-123', '1:999:web:fresh');
    await vi.runAllTimersAsync();
    const config = await promise;

    expect(config.apiKey).toBe('AIzaTestKey');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('polls :addFirebase Operation and handles ALREADY_FIREBASE_PROJECT cleanly', async () => {
    const fetchMock = vi
      .fn()
      // GET-first (Option C review): not yet a Firebase project -> 404.
      .mockResolvedValueOnce(jsonResponse(404, { error: { code: 404 } }))
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/addfb.1' }))
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/addfb.1', done: true }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = addFirebaseToProject(mockAuth, 'fresh-proj-123');
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toContain('firebase.googleapis.com/v1beta1/projects/fresh-proj-123');
  });

  it('short-circuits addFirebaseToProject when the project is already added (read-only)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { projectId: 'fresh-proj-123', displayName: 'x' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(addFirebaseToProject(mockAuth, 'fresh-proj-123')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).not.toContain(':addFirebase');
  });

  it('completes setupFirebaseProject end-to-end on a brand-new project with propagation lag', async () => {
    const fetchMock = vi
      .fn()
      // 0. GET-first (Option C review): not yet a Firebase project -> 404.
      .mockResolvedValueOnce(jsonResponse(404, { error: { code: 404 } }))
      // 1. :addFirebase returns Operation
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/addfb.2' }))
      // 2. Poll :addFirebase -> done
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/addfb.2', done: true }))
      // 3. listWebApps -> 404 propagation lag
      .mockResolvedValueOnce(jsonResponse(404, { error: { message: 'NOT_FOUND' } }))
      // 4. listWebApps retry -> empty (brand-new project!)
      .mockResolvedValueOnce(jsonResponse(200, { apps: [] }))
      // 5. createWebApp -> Operation
      .mockResolvedValueOnce(jsonResponse(200, { name: 'operations/waf.789' }))
      // 6. Poll createWebApp -> done with appId
      .mockResolvedValueOnce(
        jsonResponse(200, {
          name: 'operations/waf.789',
          done: true,
          response: { appId: '1:777:web:brandnew', displayName: 'staging' },
        })
      )
      // 7. getWebAppConfig -> transient 400
      .mockResolvedValueOnce(jsonResponse(400, { error: { status: 'INVALID_ARGUMENT' } }))
      // 8. getWebAppConfig retry -> 200
      .mockResolvedValueOnce(jsonResponse(200, { apiKey: 'AIzaFresh', projectId: 'fresh-proj-123' }))
      // 9. updateAuthDomains GET config
      .mockResolvedValueOnce(jsonResponse(200, { authorizedDomains: ['localhost'] }))
      // 10. updateAuthDomains PATCH config
      .mockResolvedValueOnce(jsonResponse(200, {}));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = setupFirebaseProject(mockAuth, 'fresh-proj-123', 'staging');
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(result.appId).toBe('1:777:web:brandnew');
    expect(result.config.apiKey).toBe('AIzaFresh');
    const patchBody = JSON.parse(String(fetchMock.mock.calls[10][1]?.body));
    expect(patchBody.authorizedDomains).toEqual([
      'localhost',
      'fresh-proj-123.web.app',
      'fresh-proj-123.firebaseapp.com',
    ]);
  });

  it('retries grantRoleOnServiceAccount while a freshly created SA propagates (404 Unknown service account)', async () => {
    const { grantRoleOnServiceAccount } = await import('../../cli/src/lib/gcp');
    const fetchMock = vi
      .fn()
      // 1. getIamPolicy -> 404: SA not yet visible to the IAM policy backend
      .mockResolvedValueOnce(
        jsonResponse(404, { error: { code: 404, message: 'Unknown service account', status: 'NOT_FOUND' } })
      )
      // 2. Retry after 5s -> still propagating
      .mockResolvedValueOnce(
        jsonResponse(404, { error: { code: 404, message: 'Unknown service account', status: 'NOT_FOUND' } })
      )
      // 3. Retry -> SA visible, policy with an existing binding
      .mockResolvedValueOnce(
        jsonResponse(200, {
          etag: 'etag-1',
          bindings: [{ role: 'roles/iam.serviceAccountUser', members: ['user:other@example.com'] }],
        })
      )
      // 4. setIamPolicy -> ok
      .mockResolvedValueOnce(jsonResponse(200, { etag: 'etag-2' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = grantRoleOnServiceAccount(
      mockAuth,
      'fresh-proj-123',
      'secureagent-runtime@fresh-proj-123.iam.gserviceaccount.com',
      'user:operator@example.com',
      'roles/iam.serviceAccountUser'
    );
    await vi.runAllTimersAsync();
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(4);
    // URL-shape guard: the IAM path must carry the SA EMAIL, not a bare
    // account name — a bare ID 404s "Unknown service account" forever.
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://iam.googleapis.com/v1/projects/fresh-proj-123/serviceAccounts/' +
        'secureagent-runtime%40fresh-proj-123.iam.gserviceaccount.com:getIamPolicy'
    );
    const setBody = JSON.parse(String(fetchMock.mock.calls[3][1]?.body));
    const su = setBody.policy.bindings.find((b: any) => b.role === 'roles/iam.serviceAccountUser');
    expect(su.members).toContain('user:operator@example.com');
    expect(su.members).toContain('user:other@example.com'); // etag-aware merge, not replace
  });

  it('normalizes a bare account ID to the project-scoped email in the resource path', async () => {
    const { grantRoleOnServiceAccount } = await import('../../cli/src/lib/gcp');
    const fetchMock = vi
      .fn()
      // getIamPolicy -> empty policy
      .mockResolvedValueOnce(jsonResponse(200, { etag: 'etag-1', bindings: [] }))
      // setIamPolicy -> ok
      .mockResolvedValueOnce(jsonResponse(200, { etag: 'etag-2' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // Bare name, as init.ts used to pass before the deterministic-404 fix
    await grantRoleOnServiceAccount(
      mockAuth,
      'fresh-proj-123',
      'secureagent-runtime',
      'user:operator@example.com',
      'roles/iam.serviceAccountUser'
    );

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://iam.googleapis.com/v1/projects/fresh-proj-123/serviceAccounts/' +
        'secureagent-runtime%40fresh-proj-123.iam.gserviceaccount.com:getIamPolicy'
    );
  });

  it('fails grantRoleOnServiceAccount after the SA never propagates (6 attempts)', async () => {
    const { grantRoleOnServiceAccount } = await import('../../cli/src/lib/gcp');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(404, { error: { code: 404, message: 'Unknown service account', status: 'NOT_FOUND' } })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const promise = expect(
      grantRoleOnServiceAccount(
        mockAuth,
        'fresh-proj-123',
        'secureagent-runtime@fresh-proj-123.iam.gserviceaccount.com',
        'user:operator@example.com',
        'roles/iam.serviceAccountUser'
      )
    ).rejects.toThrow(/404|Unknown service account/i);
    await vi.runAllTimersAsync();
    await promise;

    // 6 attempts, then gives up with the real error (fails closed)
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('createProjectUnique retries with a hex suffix when the global ID is taken (409)', async () => {
    const { createProjectUnique } = await import('../../cli/src/lib/gcp');
    const fetchMock = vi
      .fn()
      // 1. POST create -> 409: some other Google account owns this ID
      .mockResolvedValueOnce(
        jsonResponse(409, { error: { code: 409, message: 'Requested entity already exists', status: 'ALREADY_EXISTS' } })
      )
      // 2. Suffix retry -> created
      .mockResolvedValueOnce(jsonResponse(200, { projectId: 'common-name-1a2b' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await createProjectUnique(mockAuth, 'common-name', 'My App');
    expect(result.suffixedFrom).toBe('common-name');
    expect(result.projectId).toMatch(/^common-name-[0-9a-f]{4}$/);
    const retryBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(retryBody.name).toBe('My App'); // display name unchanged
    expect(retryBody.projectId).toBe(result.projectId);
  });

  it('createProjectUnique returns the requested ID untouched when it is free', async () => {
    const { createProjectUnique } = await import('../../cli/src/lib/gcp');
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(200, { projectId: 'my-unique-proj' }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await createProjectUnique(mockAuth, 'my-unique-proj', 'My App');
    expect(result).toEqual({ projectId: 'my-unique-proj', suffixedFrom: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('createProjectUnique fails closed on non-409 errors (no silent retry)', async () => {
    const { createProjectUnique } = await import('../../cli/src/lib/gcp');
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(403, { error: { code: 403, message: 'PERMISSION_DENIED', status: 'PERMISSION_DENIED' } })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(createProjectUnique(mockAuth, 'any-proj', 'My App')).rejects.toThrow(/403|PERMISSION_DENIED/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

import {
  ensureGcpApiEnabled,
  gcpApiFetch,
  parseGcpErrorDetails,
  sanitizeGcpErrorText,
  type GcpHttpError,
} from './api';

const FIREBASE_API_BASE = 'https://firebase.googleapis.com/v1beta1';
const CRM_API_BASE = 'https://cloudresourcemanager.googleapis.com/v1';
const FIREBASE_MAX_ADD_ATTEMPTS = 3;
const FIREBASE_RETRY_BACKOFF_MS = [5000, 15000];

type Sleep = (ms: number) => Promise<void>;
type Log = (msg: string) => void;

const defaultSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const asGcpError = (error: unknown): GcpHttpError => {
  if (error instanceof Error) return error as GcpHttpError;
  return new Error(String(error)) as GcpHttpError;
};

const errorText = (err: GcpHttpError): string =>
  `${err.gcpStatus || ''} ${err.gcpReason || ''} ${err.gcpMessage || ''} ${err.message || ''}`;

const isAlreadyFirebaseError = (err: GcpHttpError): boolean =>
  /ALREADY_FIREBASE_PROJECT|ALREADY_EXISTS|already exists|already a Firebase/i.test(errorText(err));

const isRateLimitError = (err: GcpHttpError): boolean =>
  err.status === 429 ||
  err.gcpStatus === 'RESOURCE_EXHAUSTED' ||
  err.gcpReason === 'RATE_LIMIT_EXCEEDED' ||
  /ProvisionPerMinutePerProject/i.test(errorText(err));

const isConsumerProjectPermissionError = (err: GcpHttpError): boolean =>
  err.status === 403 &&
  /USER_PROJECT_DENIED|USER_PROJECT_DISALLOWED|serviceusage\.services\.use|x-goog-user-project|CONSUMER_INVALID/i.test(
    errorText(err)
  );

const isTransientFirebaseError = (err: GcpHttpError, opts: { iamPropagation?: boolean } = {}): boolean => {
  if (isRateLimitError(err)) return false;
  const status = err.status;
  const gcpStatus = String(err.gcpStatus || '');
  const gcpReason = String(err.gcpReason || '');
  const text = errorText(err);
  if (gcpStatus === 'UNAVAILABLE' || gcpStatus === 'INTERNAL' || gcpStatus === 'DEADLINE_EXCEEDED') return true;
  if (status === 500 || status === 502 || status === 503 || status === 504) return true;
  if (gcpReason === 'SERVICE_DISABLED') return true;
  if (/SERVICE_DISABLED|accessNotConfigured|API has not been used in project|is disabled/i.test(text)) return true;
  // Only retry permission denials as propagation when the caller just wrote
  // an IAM policy binding that may not have propagated yet.
  if (opts.iamPropagation && status === 403 && /PERMISSION_DENIED|permission/i.test(text)) return true;
  return false;
};

const sanitizeDetails = (err: GcpHttpError): string =>
  sanitizeGcpErrorText(err.gcpMessage || err.message || 'Request failed');

export type FirebaseSetupDeps = {
  sleep?: Sleep;
  log?: Log;
  pollAttempts?: number;
  pollDelayMs?: number;
  enableApiAttempts?: number;
  enableApiDelayMs?: number;
  iamPropagation?: boolean;
  randomBytes?: (length: number) => Uint8Array;
};

const waitForOperation = async (
  initial: any,
  request: (url: string, opts?: Record<string, any>) => Promise<any>,
  opts: { attempts: number; delayMs: number; sleep: Sleep }
): Promise<any> => {
  const checkOperationError = (op: any) => {
    if (op && typeof op === 'object' && op.error) {
      const message = op.error?.message || JSON.stringify(op.error);
      throw new Error(`Firebase operation failed: ${sanitizeGcpErrorText(message)}`);
    }
  };
  checkOperationError(initial);
  if (!initial || typeof initial !== 'object' || initial.done || !initial.name) {
    return initial?.response || initial;
  }
  const opName = String(initial.name);
  for (let i = 0; i < opts.attempts; i++) {
    if (opts.delayMs > 0) await opts.sleep(opts.delayMs);
    let polled: any;
    try {
      polled = await request(`${FIREBASE_API_BASE}/${opName}`);
    } catch (e) {
      const err = asGcpError(e);
      if (isRateLimitError(err)) {
        throw new Error(
          sanitizeGcpErrorText(
            `Firebase provisioning rate limit reached while waiting for ${opName} (429 RESOURCE_EXHAUSTED). ` +
            'Firebase allows a limited number of provision requests per minute per project. Wait about 60 seconds before retrying. ' +
            `Details: ${sanitizeDetails(err)}`
          ),
          { cause: e }
        );
      }
      if (isTransientFirebaseError(err) && i < opts.attempts - 1) continue;
      throw new Error(sanitizeGcpErrorText(`Firebase operation failed: ${sanitizeDetails(err)}`), { cause: e });
    }
    checkOperationError(polled);
    if (polled?.done) return polled.response || polled;
  }
  throw new Error(`Timed out waiting for Firebase operation ${opName}`);
};

// Enable Firebase Management on the project (idempotent), then add it.
// - GET-before-POST: an existing Firebase project returns with zero POSTs.
// - x-goog-user-project attributes provisioning quota to the target project;
//   if that consumer project is denied, retry once without the header.
// - Deterministic 403s fail immediately; only transient errors get at most
//   three attempts (5s -> 15s backoff). 429s surface a clear wait-60s message
//   instead of hammering the per-minute provisioning quota.
export const addFirebaseToProject = async (
  token: string,
  projectId: string,
  deps: FirebaseSetupDeps = {}
): Promise<any> => {
  const sleep = deps.sleep ?? defaultSleep;
  const log = deps.log;
  const pollAttempts = Math.max(1, deps.pollAttempts ?? 20);
  const pollDelayMs = deps.pollDelayMs ?? 3000;

  await ensureGcpApiEnabled(token, projectId, 'firebase.googleapis.com', log, {
    attempts: deps.enableApiAttempts,
    delayMs: deps.enableApiDelayMs,
    sleep,
  });

  let useUserProject = true;
  const request = async (url: string, opts: Record<string, any> = {}): Promise<any> => {
    const run = (withUserProject: boolean) =>
      gcpApiFetch(url, token, {
        ...opts,
        headers: {
          ...(opts.headers || {}),
          ...(withUserProject ? { 'x-goog-user-project': projectId } : {}),
        },
      });
    try {
      return await run(useUserProject);
    } catch (e) {
      const err = asGcpError(e);
      if (useUserProject && isConsumerProjectPermissionError(err)) {
        useUserProject = false;
        log?.('x-goog-user-project denied for this consumer project; retrying once without it.');
        return await run(false);
      }
      throw err;
    }
  };

  // GET-before-POST (matches cli/src/lib/firebase.ts): projects already on
  // Firebase succeed with read-only permissions and consume no provision quota.
  try {
    const existing = await request(`${FIREBASE_API_BASE}/projects/${projectId}`);
    if (existing) return { alreadyExists: true, project: existing };
  } catch {
    // 404 = not yet a Firebase project (or inaccessible GET); fall through to add.
  }

  let operation: any;
  let lastError: unknown;
  for (let attempt = 1; attempt <= FIREBASE_MAX_ADD_ATTEMPTS; attempt++) {
    try {
      operation = await request(`${FIREBASE_API_BASE}/projects/${projectId}:addFirebase`, {
        method: 'POST',
      });
      lastError = undefined;
      break;
    } catch (e) {
      const err = asGcpError(e);
      if (isAlreadyFirebaseError(err)) return { alreadyExists: true };
      if (isRateLimitError(err)) {
        throw new Error(
          sanitizeGcpErrorText(
            `Firebase provisioning rate limit reached for project ${projectId} (429 RESOURCE_EXHAUSTED). ` +
            'Firebase allows about 9 provision requests per minute per project. Wait about 60 seconds before retrying. ' +
            `Details: ${sanitizeDetails(err)}`
          ),
          { cause: e }
        );
      }
      const transient = isTransientFirebaseError(err, { iamPropagation: deps.iamPropagation });
      lastError = err;
      if (!transient || attempt === FIREBASE_MAX_ADD_ATTEMPTS) break;
      const delay = FIREBASE_RETRY_BACKOFF_MS[Math.min(attempt - 1, FIREBASE_RETRY_BACKOFF_MS.length - 1)];
      log?.(`Firebase addFirebase transient error (attempt ${attempt}/${FIREBASE_MAX_ADD_ATTEMPTS}), retrying in ${Math.round(delay / 1000)}s...`);
      await sleep(delay);
    }
  }

  if (lastError) {
    const err = asGcpError(lastError);
    const statusLabel = `${err.status || 500}${err.gcpStatus ? ` ${err.gcpStatus}` : ''}${err.gcpReason ? ` ${err.gcpReason}` : ''}`;
    if (err.status === 403 && !isTransientFirebaseError(err, { iamPropagation: deps.iamPropagation })) {
      throw new Error(
        sanitizeGcpErrorText(
          `Firebase rejected adding project ${projectId} (${statusLabel}): ${sanitizeDetails(err)}`
        )
      );
    }
    throw new Error(
      sanitizeGcpErrorText(
        `Failed to add Firebase to project ${projectId} (${statusLabel}): ${sanitizeDetails(err)}`
      )
    );
  }

  const resolved = await waitForOperation(operation, request, {
    attempts: pollAttempts,
    delayMs: pollDelayMs,
    sleep,
  });
  return { operation: resolved };
};

export const normalizeProjectIdSuffix = (projectId: string, suffix: string): string =>
  `${projectId}-${suffix}`.substring(0, 30);

const makeHexSuffix = (deps: FirebaseSetupDeps): string => {
  const bytes = deps.randomBytes
    ? deps.randomBytes(2)
    : crypto.getRandomValues(new Uint8Array(2));
  return [bytes[0], bytes[1]].map((b) => b.toString(16).padStart(2, '0')).join('');
};

export type EnsureGcpProjectResult = {
  projectId: string;
  suffixedFrom: string | null;
};

const waitForProjectAccessible = async (
  token: string,
  projectId: string,
  deps: FirebaseSetupDeps
): Promise<void> => {
  const sleep = deps.sleep ?? defaultSleep;
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    try {
      const project = await gcpApiFetch(`${CRM_API_BASE}/projects/${projectId}`, token);
      if (project && project.lifecycleState !== 'DELETE_REQUESTED') return;
    } catch {
      // Keep polling until the new project is readable.
    }
  }
  throw new Error('Project created but did not become available within 20s');
};

// Ensure the project exists and is accessible. Existing projects return
// immediately; 409 collisions retry ONCE with a 4-hex cryptographic suffix
// (IDs are globally unique across all of Google Cloud, so returning the
// colliding ID would target a project this account does not own).
export const ensureGcpProjectExists = async (
  token: string,
  projectIdVal: string,
  displayName: string,
  deps: FirebaseSetupDeps = {}
): Promise<EnsureGcpProjectResult> => {
  const sleep = deps.sleep ?? defaultSleep;
  try {
    const existing = await gcpApiFetch(`${CRM_API_BASE}/projects/${projectIdVal}`, token);
    if (existing && existing.lifecycleState !== 'DELETE_REQUESTED') {
      return { projectId: projectIdVal, suffixedFrom: null };
    }
  } catch {
    // 404/NOT_FOUND (or inaccessible) — create below.
  }

  const postProject = (id: string) =>
    gcpApiFetch(CRM_API_BASE + '/projects', token, {
      method: 'POST',
      body: JSON.stringify({ projectId: id, name: displayName }),
    });

  let actualId = projectIdVal;
  let suffixedFrom: string | null = null;
  try {
    await postProject(actualId);
  } catch (e) {
    const err = asGcpError(e);
    if (err.status === 409) {
      const suffix = makeHexSuffix(deps);
      const suffixedId = normalizeProjectIdSuffix(projectIdVal, suffix);
      logSuffix(deps, projectIdVal, suffixedId);
      try {
        await postProject(suffixedId);
      } catch (retryErr) {
        const retryGcpErr = asGcpError(retryErr);
        if (retryGcpErr.status === 409) {
          throw new Error(
            sanitizeGcpErrorText(
              `Project ID "${projectIdVal}" and suffixed fallback "${suffixedId}" are both taken globally. Try a different name.`
            ),
            { cause: retryErr }
          );
        }
        throw new Error(
          sanitizeGcpErrorText(
            `Failed to create GCP project ${suffixedId} (${retryGcpErr.status || 500}): ${sanitizeDetails(retryGcpErr)}`
          ),
          { cause: retryErr }
        );
      }
      suffixedFrom = projectIdVal;
      actualId = suffixedId;
    } else if (err.status === 403) {
      throw new Error('Cloud Resource Manager API not enabled.', { cause: e });
    } else {
      throw new Error(
        sanitizeGcpErrorText(`Failed to create GCP project ${projectIdVal} (${err.status || 500}): ${sanitizeDetails(err)}`),
        { cause: e }
      );
    }
  }

  await waitForProjectAccessible(token, actualId, { ...deps, sleep });
  return { projectId: actualId, suffixedFrom };
};

const logSuffix = (deps: FirebaseSetupDeps, original: string, suffixed: string) => {
  deps.log?.(`Project ID "${original}" was taken; trying "${suffixed}".`);
};

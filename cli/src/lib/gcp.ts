import type { AuthClient } from './auth.js';

export async function gcpFetch(
  auth: AuthClient,
  url: string,
  opts?: { method?: string; body?: any; headers?: Record<string, string> }
): Promise<any> {
  const token = await auth.getToken();
  const method = opts?.method || 'GET';
  const hasBody = opts?.body != null;
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${token}`,
    ...opts?.headers,
  };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    method,
    headers,
    body: hasBody ? JSON.stringify(opts.body) : undefined,
  });

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`GCP API error (${response.status}): ${err}`);
  }

  if (response.status === 204) return {};
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

export async function listProjects(auth: AuthClient): Promise<any[]> {
  const data = await gcpFetch(auth, 'https://cloudresourcemanager.googleapis.com/v1/projects');
  return data.projects || [];
}

export async function createProject(
  auth: AuthClient,
  projectId: string,
  displayName: string
): Promise<any> {
  return gcpFetch(auth, 'https://cloudresourcemanager.googleapis.com/v1/projects', {
    method: 'POST',
    body: { projectId, name: displayName },
  });
}

/**
 * Create a project, self-healing through the one failure a fresh name can
 * hit: 409 ALREADY_EXISTS. GCP project IDs are globally unique across ALL
 * of Google Cloud — the caller's project list cannot see projects owned by
 * other accounts, so a "brand new" name can still collide. On 409 we retry
 * once with a 4-hex suffix on the ID (display name unchanged).
 */
export async function createProjectUnique(
  auth: AuthClient,
  projectId: string,
  displayName: string
): Promise<{ projectId: string; suffixedFrom: string | null }> {
  try {
    await createProject(auth, projectId, displayName);
    return { projectId, suffixedFrom: null };
  } catch (e: any) {
    if (!/409|ALREADY_EXISTS|already exists/i.test(e.message || '')) throw e;
    // Cryptographic randomness: CodeQL flags Math.random() reaching API
    // resource names as insecure. globalThis.crypto (WebCrypto) is default-on
    // in Node 20+ — the CLI engines floor — and keeps this module free of
    // node: builtins so the web test suite can import it under coverage.
    const rnd = new Uint8Array(2);
    (globalThis.crypto as Crypto).getRandomValues(rnd);
    const suffix = [rnd[0], rnd[1]].map((b) => b.toString(16).padStart(2, '0')).join('');
    const suffixedId = `${projectId}-${suffix}`.substring(0, 30);
    await createProject(auth, suffixedId, displayName);
    return { projectId: suffixedId, suffixedFrom: projectId };
  }
}

export async function getProject(
  auth: AuthClient,
  projectId: string
): Promise<any | null> {
  try {
    return await gcpFetch(auth, `https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}`);
  } catch {
    return null;
  }
}

export async function enableApi(
  auth: AuthClient,
  projectId: string,
  apiName: string
): Promise<void> {
  const url = `https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${apiName}:enable`;
  try {
    await gcpFetch(auth, url, { method: 'POST', body: {} });
  } catch (e: any) {
    if (!e.message?.includes('already enabled')) throw e;
  }
}

/**
 * Enable an API and VERIFY it's actually reachable — the Service Usage
 * enable call is fire-and-forget and the API endpoint can 404 for seconds
 * after (the v1.5.18-v1.5.21 gate failures: smWriteSecret hit a disabled
 * Secret Manager endpoint immediately after enableApi returned 200).
 */
export async function enableApiVerified(
  auth: AuthClient,
  projectId: string,
  apiName: string,
  log?: (msg: string) => void
): Promise<void> {
  await enableApi(auth, projectId, apiName);
  for (let attempt = 0; attempt < 15; attempt++) {
    if (await checkApiEnabled(auth, projectId, apiName)) return;
    log?.(`Waiting for ${apiName} to propagate (attempt ${attempt + 1}/15)...`);
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error(`${apiName} did not become ENABLED within 30s — re-run init.`);
}

export async function checkApiEnabled(
  auth: AuthClient,
  projectId: string,
  apiName: string
): Promise<boolean> {
  try {
    const result = await gcpFetch(
      auth,
      `https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${apiName}`
    );
    return result.state === 'ENABLED';
  } catch {
    return false;
  }
}

export async function createServiceAccount(
  auth: AuthClient,
  projectId: string,
  accountId: string,
  displayName: string
): Promise<{ email: string }> {
  const email = `${accountId}@${projectId}.iam.gserviceaccount.com`;
  // GET-before-POST (matches the wizard's createServiceAccountProgrammatically):
  // a pre-created SA (trusted bootstrap provisioning) must succeed with
  // READ-ONLY IAM permissions — the old POST-then-409 path required
  // serviceAccounts.create even when nothing needed creating.
  try {
    const existing = await gcpFetch(
      auth,
      `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts/${encodeURIComponent(email)}`
    );
    if (existing?.email) return { email: existing.email };
  } catch {
    // 404 = absent, fall through and create.
  }
  const url = `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts`;
  try {
    const sa = await gcpFetch(auth, url, {
      method: 'POST',
      body: { accountId, serviceAccount: { displayName } },
    });
    return { email: sa.email };
  } catch (e: any) {
    if (e.message?.includes('409')) {
      return { email };
    }
    throw e;
  }
}

export async function gcpGetIamPolicy(
  auth: AuthClient,
  projectId: string
): Promise<{ bindings?: Array<{ role: string; members?: string[] }> }> {
  const url = `https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:getIamPolicy`;
  // Request v3 so conditional bindings survive the read-modify-write cycles
  // below — a v1 read silently drops conditions, turning scoped grants into
  // unconditional ones on write-back (auditor round 13).
  return gcpFetch(auth, url, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });
}

export async function grantRole(
  auth: AuthClient,
  resource: string,
  member: string,
  role: string
): Promise<void> {
  const url = `https://cloudresourcemanager.googleapis.com/v1/${resource}:getIamPolicy`;
  const policy = await gcpFetch(auth, url, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });

  const bindings = policy.bindings || [];
  // Conditional-binding semantics (audit round 20): only an UNCONDITIONAL
  // binding guarantees the member holds the role for the intended operation
  // (and short-circuits with zero writes under Option C). If the member is
  // bound only conditionally, we cannot verify its CEL condition here — fail
  // closed instead of falsely succeeding or silently upgrading it. If the
  // role has ONLY conditional bindings (no unconditional binding at all),
  // fail closed; in a mixed policy, append only to the unconditional binding.
  const roleBindings = bindings.filter((b: any) => b.role === role);
  const unconditionalBinding = roleBindings.find((b: any) => !b.condition);
  if (unconditionalBinding && (unconditionalBinding.members || []).includes(member)) {
    return; // Already bound unconditionally — no write needed.
  }
  if (roleBindings.some((b: any) => b.condition && (b.members || []).includes(member))) {
    throw new Error(
      `Refusing to assume or upgrade ${role} for ${member}: member is only bound via a CONDITIONAL ` +
      'binding whose CEL condition cannot be verified for this operation. ' +
      'Adjust the IAM policy manually if an unconditional grant is intended.'
    );
  }
  if (!unconditionalBinding && roleBindings.some((b: any) => b.condition)) {
    throw new Error(
      `Refusing to grant ${role} to ${member}: the resource has only CONDITIONAL ` +
      'bindings for that role — granting unconditionally would bypass their conditions. ' +
      'Adjust the IAM policy manually if this grant is intended.'
    );
  }
  if (!unconditionalBinding) {
    bindings.push({ role, members: [member] });
  } else {
    unconditionalBinding.members = unconditionalBinding.members || [];
    unconditionalBinding.members.push(member);
  }

  const setUrl = `https://cloudresourcemanager.googleapis.com/v1/${resource}:setIamPolicy`;
  await gcpFetch(auth, setUrl, {
    method: 'POST',
    body: { policy: { bindings, etag: policy.etag, version: 3 } },
  });
}

// The IAM resource path (projects/{project}/serviceAccounts/{ACCOUNT})
// only accepts the service account's EMAIL or numeric unique ID. A bare
// account name (e.g. "secureagent-runtime") 404s DETERMINISTICALLY with
// "Unknown service account" — no retry can fix it. Normalize bare names
// to the project-scoped email so no caller can hit that trap again.
const saResource = (projectId: string, accountId: string): string => {
  if (accountId.includes('@') || /^\d+$/.test(accountId)) return accountId;
  return `${accountId}@${projectId}.iam.gserviceaccount.com`;
};

// Grants a role ON a service account resource (e.g. iam.serviceAccountUser on
// the agent SA so a VM creator can attach it). The IAM API is used instead of
// cloudresourcemanager because the latter only supports projects/folders.
// A freshly created SA can 404 ("Unknown service account") for several
// seconds until it propagates to the IAM policy backend, so the policy read
// retries with backoff before giving up (PR #129 fixed the same lag class
// for Firebase webApps; this is the SA-level twin).
export async function grantRoleOnServiceAccount(
  auth: AuthClient,
  projectId: string,
  accountId: string,
  member: string,
  role: string
): Promise<void> {
  const base = `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts/${encodeURIComponent(saResource(projectId, accountId))}`;

  let policy: any;
  const MAX_ATTEMPTS = 6;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      policy = await gcpFetch(auth, `${base}:getIamPolicy`, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });
      break;
    } catch (e: any) {
      if (attempt < MAX_ATTEMPTS - 1 && /404|NOT_FOUND|Unknown service account/i.test(e.message || '')) {
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      throw e;
    }
  }

  const bindings = policy.bindings || [];
  // Conditional-binding semantics (audit round 20): only an UNCONDITIONAL
  // binding guarantees the member holds the role for the intended operation
  // (and short-circuits with zero writes under Option C). If the member is
  // bound only conditionally, we cannot verify its CEL condition here — fail
  // closed instead of falsely succeeding or silently upgrading it. If the
  // role has ONLY conditional bindings (no unconditional binding at all),
  // fail closed; in a mixed policy, append only to the unconditional binding.
  const roleBindings = bindings.filter((b: any) => b.role === role);
  const unconditionalBinding = roleBindings.find((b: any) => !b.condition);
  if (unconditionalBinding && (unconditionalBinding.members || []).includes(member)) {
    return; // Already bound unconditionally — no write needed.
  }
  if (roleBindings.some((b: any) => b.condition && (b.members || []).includes(member))) {
    throw new Error(
      `Refusing to assume or upgrade ${role} for ${member}: member is only bound via a CONDITIONAL ` +
      'binding whose CEL condition cannot be verified for this operation. ' +
      'Adjust the IAM policy manually if an unconditional grant is intended.'
    );
  }
  if (!unconditionalBinding && roleBindings.some((b: any) => b.condition)) {
    throw new Error(
      `Refusing to grant ${role} to ${member}: the resource has only CONDITIONAL ` +
      'bindings for that role — granting unconditionally would bypass their conditions. ' +
      'Adjust the IAM policy manually if this grant is intended.'
    );
  }
  if (!unconditionalBinding) {
    bindings.push({ role, members: [member] });
  } else {
    unconditionalBinding.members = unconditionalBinding.members || [];
    unconditionalBinding.members.push(member);
  }

  await gcpFetch(auth, `${base}:setIamPolicy`, {
    method: 'POST',
    body: { policy: { bindings, etag: policy.etag, version: 3 } },
  });
}

export async function createVm(
  auth: AuthClient,
  projectId: string,
  zone: string,
  instanceName: string,
  metadata: Record<string, string>,
  saEmail?: string
): Promise<{ ip: string; zone: string }> {
  const url = `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances`;

  // The VM boots with the identity-only agent SA (map #36 decision #3) so the
  // startup script can fetch the 2 secrets via the metadata-server identity.
  const body: Record<string, any> = {
    name: instanceName,
    // Default to e2-small — same default as the web wizard (see
    // infra-setup.tsx). 1GB e2-micro is too tight for bot + agent; 4GB
    // e2-medium is comfort most users don't need at ~2x the cost.
    machineType: `zones/${zone}/machineTypes/e2-small`,
    disks: [
      {
        boot: true,
        autoDelete: true,
        initializeParams: {
          // debian-11 hit EOS 2026-08-31 and its image family was removed —
          // creating with it now 404s in every zone. debian-12 is GA to 2028.
          sourceImage: 'projects/debian-cloud/global/images/family/debian-12',
          diskSizeGb: '10',
        },
      },
    ],
    networkInterfaces: [
      {
        network: 'global/networks/default',
        // No explicit name: GCE defaults the access config to 'external-nat'.
        // An explicit name like 'External NAT' (space/uppercase) is invalid
        // and GCE rejects the create operation, tearing the VM down to
        // STOPPING within seconds (observed across all 12 zones).
        accessConfigs: [{ type: 'ONE_TO_ONE_NAT' }],
      },
    ],
    metadata: {
      items: Object.entries(metadata).map(([key, value]) => ({
        key,
        value,
      })),
    },
  };
  if (saEmail) {
    body.serviceAccounts = [
      { email: saEmail, scopes: ['https://www.googleapis.com/auth/cloud-platform'] },
    ];
  }

  // Try to delete any existing VM with this name in the target zone
  const existingUrl = `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`;
  try {
    await gcpFetch(auth, existingUrl, { method: 'DELETE' });
    // Poll until deletion completes (up to 3 min)
    for (let d = 0; d < 36; d++) {
      await new Promise((r) => setTimeout(r, 5000));
      try {
        await gcpFetch(auth, existingUrl);
      } catch {
        break; // Gone
      }
    }
  } catch {
    // VM doesn't exist — that's fine
  }

  // POST create returns an Operation; poll it to DONE. If the operation
  // fails, its error is the ground truth for why the VM never becomes
  // RUNNING (GCE otherwise tears the instance down to STOPPING/TERMINATED
  // with no obvious cause from the instance resource itself).
  const op = await gcpFetch(auth, url, { method: 'POST', body });
  const opName = op?.name;
  const opSelfLink = op?.selfLink;
  let opBase: string | undefined;
  if (opName) {
    opBase = opSelfLink?.includes('global/operations')
      ? `https://compute.googleapis.com/compute/v1/projects/${projectId}/global/operations/${opName}`
      : `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/operations/${opName}`;
    for (let o = 0; o < 60; o++) {
      await new Promise((r) => setTimeout(r, 3000));
      let status;
      try {
        status = await gcpFetch(auth, opBase);
      } catch {
        continue; // Operation not visible yet
      }
      if (status?.status === 'DONE') {
        if (status?.error) {
          const detail = JSON.stringify(status.error.errors || status.error).slice(0, 2000);
          throw new Error(`VM create operation failed: ${detail}`);
        }
        break;
      }
    }
  }

  // Poll until VM is RUNNING (up to 10 minutes)
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    try {
      const instance = await gcpFetch(
        auth,
        `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`
      );
      if (instance.status === 'RUNNING') {
        const ip = instance.networkInterfaces?.[0]?.accessConfigs?.[0]?.natIP;
        return { ip, zone };
      }
      if (instance.status === 'STOPPING' || instance.status === 'TERMINATED') {
        // VM is dying — abort early, delete it, and let the caller try the next zone
        console.log(`    VM is ${instance.status}, aborting and trying next zone...`);
        // Dump the create operation error if we still have one, plus the
        // serial console, for ground truth on why the VM stopped.
        if (opName && opBase) {
          try {
            const opNow = await gcpFetch(auth, opBase);
            if (opNow?.error) {
              console.log(`    create operation error: ${JSON.stringify(opNow.error.errors || opNow.error).slice(0, 2000)}`);
            }
          } catch { /* best-effort operation poll: the create error is logged above */ }
        }
        try {
          const serial = await fetchVmLogs(auth, projectId, zone, instanceName);
          const tail = serial.split('\n').filter((l) => l.trim()).slice(-30).join('\n');
          console.log(`    --- serial console (last 30 lines) ---\n${tail}\n    ----------------------------------------`);
        } catch (e: any) {
          console.log(`    (serial console unavailable: ${e.message})`);
        }
        try { await gcpFetch(auth, existingUrl, { method: 'DELETE' }); } catch { /* best-effort teardown of the failed instance */ }
        throw new Error(`VM entered ${instance.status} state`);
      }
      if (i % 6 === 0) {
        console.log(`    VM status: ${instance.status} (attempt ${i + 1}/120)`);
      }
    } catch (e: any) {
      if (e.message?.includes('aborting') || e.message?.includes('STOPPING') || e.message?.includes('TERMINATED') || e.message?.includes('operation failed')) throw e;
      // Instance not yet available
    }
  }

  throw new Error('VM did not start within 10 minutes');
}

export async function deleteVm(
  auth: AuthClient,
  projectId: string,
  zone: string,
  instanceName: string
): Promise<void> {
  try {
    await gcpFetch(
      auth,
      `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`,
      { method: 'DELETE' }
    );
  } catch {
    // VM may not exist
  }
}

export async function cleanupVmByName(
  auth: AuthClient,
  projectId: string,
  instanceName: string
): Promise<void> {
  const zones = [
    'us-central1-a', 'us-central1-b', 'us-central1-c',
    'us-west1-a', 'us-west1-b',
    'us-east1-b', 'us-east1-c', 'us-east1-d',
    'europe-west1-b', 'europe-west1-c', 'europe-west1-d',
    'asia-east1-a',
  ];
  for (const zone of zones) {
    try {
      const inst = await gcpFetch(
        auth,
        `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`
      );
      if (inst && inst.status) {
        console.log(`  Found existing VM "${instanceName}" in ${zone} (${inst.status}), deleting...`);
        await gcpFetch(
          auth,
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`,
          { method: 'DELETE' }
        );
        // Poll until deletion completes (up to 3 min)
        for (let d = 0; d < 36; d++) {
          await new Promise((r) => setTimeout(r, 5000));
          try {
            await gcpFetch(
              auth,
              `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`
            );
          } catch {
            break; // Deleted
          }
        }
      }
    } catch (e: any) {
      // VM not in this zone (404) or other error
      if (e.message && !e.message.includes('404')) {
        console.log(`  Warning: failed to check zone ${zone}: ${e.message}`);
      }
    }
  }
}

export async function fetchVmLogs(
  auth: AuthClient,
  projectId: string,
  zone: string,
  instanceName: string
): Promise<string> {
  // /serialPort?port=1 (not /serialPortOutput: that endpoint is
  // CORS-blocked for browser-originated calls and returns base64
  // line-wrapped payloads; /serialPort returns plain text contents).
  const result = await gcpFetch(
    auth,
    `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}/serialPort?port=1`
  );
  return result.contents || '';
}

// ---------------------------------------------------------------------------
// Secret Manager helpers (map #36 decision #7). The CLI writes the 2 secrets
// (github-pat, discord-bot-token) to the SAME SM store the web wizard uses, at
// prompt time. The operator (ADC identity) must have roles/secretmanager.admin
// — granted in stepServiceAccount — and per-secret secretAccessor is bound to
// the operator + the identity-only agent SA (the VM's metadata identity).
// Mirrors src/framework/infra-setup/api.ts.
// ---------------------------------------------------------------------------

const SM_BASE = 'https://secretmanager.googleapis.com/v1';

const base64Encode = (value: string) => Buffer.from(value, 'utf-8').toString('base64');

// Project-level member prefix: service accounts end in *.gserviceaccount.com,
// everything else (gcloud ADC user, WIF-federated user) is a `user:`.
export const smMember = (email: string): string =>
  email.endsWith('.gserviceaccount.com') ? `serviceAccount:${email}` : `user:${email}`;

export const smEnsureSecret = async (auth: AuthClient, projectId: string, secretId: string): Promise<string> => {
  // The API-enable loop activates secretmanager.googleapis.com before writing,
  // but GCP can lag a few seconds past the status poll. Retry briefly on
  // SERVICE_DISABLED so a brand-new project doesn't 403 on the first write.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const secret = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets?secretId=${encodeURIComponent(secretId)}`, {
        method: 'POST',
        body: { replication: { automatic: {} } },
      });
      return secret.name;
    } catch (e: any) {
      if (e.message?.includes('SERVICE_DISABLED')) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        throw new Error(`Secret Manager API is not active for project ${projectId}: ${e.message}`, { cause: e });
      }
      // 409 ALREADY_EXISTS — fetch the existing secret instead.
      if (!e.message?.includes('409')) throw e;
      const existing = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}`);
      return existing.name;
    }
  }
  throw new Error(`Secret Manager API did not activate for project ${projectId}`);
};

export const smAddVersion = async (auth: AuthClient, projectId: string, secretId: string, value: string): Promise<string> => {
  const added = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:addVersion`, {
    method: 'POST',
    body: { payload: { data: base64Encode(value) } },
  });
  return added.name;
};

export const smSetSecretAccess = async (auth: AuthClient, projectId: string, secretId: string, members: string[]): Promise<void> => {
  // GET, not POST (probed 2026-12-07 from Node.js): Secret Manager's
  // :getIamPolicy endpoint returns 404 for POST requests — the documented
  // POST form is not implemented. GET with a query param works.
  const policy = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:getIamPolicy?options.requestedPolicyVersion=3`);
  const bindings = policy.bindings || [];
  // Merge into an UNCONDITIONAL binding only: a conditional binding makes the
  // member's access CEL-gated, and the VM's boot fetch fails whenever the
  // condition is false (auditor round 14). Conditional bindings are left
  // untouched; if only conditional ones exist, a fresh unconditional binding
  // is created.
  let binding = bindings.find(
    (b: any) => b.role === 'roles/secretmanager.secretAccessor' && !b.condition
  );
  if (!binding) {
    binding = { role: 'roles/secretmanager.secretAccessor', members: [] };
    bindings.push(binding);
  }
  for (const member of members) {
    if (!binding.members.includes(member)) binding.members.push(member);
  }
  await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:setIamPolicy`, {
    method: 'POST',
    body: { policy: { bindings, etag: policy.etag, version: 3 } },
  });
};

// Idempotent write: create-or-get the secret, add a new version, and bind the
// per-secret accessors (operator + agent SA). Returns the secret resource name
// used as a config reference.
export const smWriteSecret = async (
  auth: AuthClient,
  projectId: string,
  secretId: string,
  value: string,
  members: string[],
  log?: (msg: string) => void
): Promise<string> => {
  const secretName = await smEnsureSecret(auth, projectId, secretId);
  await smAddVersion(auth, projectId, secretId, value);
  await smSetSecretAccess(auth, projectId, secretId, members);
  log?.(`Secret ${secretId} stored in Secret Manager (${secretName})`);
  return secretName;
};

/**
 * Etag-aware per-secret member removal (migration): smSetSecretAccess only
 * merges, so legacy members from earlier writes persist until explicitly
 * stripped. A missing secret (404) is a clean no-op; every other error
 * propagates and the removal is verified after writing.
 */
export const smRemoveSecretMember = async (
  auth: AuthClient,
  projectId: string,
  secretId: string,
  member: string
): Promise<boolean> => {
  // Preflight existence: getIamPolicy on a NONEXISTENT secret returns 403
  // PERMISSION_DENIED (not 404) — tolerance by status alone cannot
  // distinguish fresh from forbidden. The plain GET returns a clean 404
  // for absent secrets.
  try {
    await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}`);
  } catch (e: any) {
    if (/404|NOT_FOUND/i.test(e.message || '')) return false; // secret absent
    throw e;
  }
  const policy: any = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:getIamPolicy?options.requestedPolicyVersion=3`);
  const bindings = policy.bindings || [];
  // Multiple bindings for the same role are legal (conditional grants) —
  // process EVERY matching binding, not the first (auditor round 10).
  const matching = bindings.filter(
    (b: any) => b.role === 'roles/secretmanager.secretAccessor' && (b.members || []).includes(member)
  );
  if (matching.length === 0) return false;
  for (const binding of matching) {
    binding.members = binding.members.filter((m: string) => m !== member);
    if (binding.members.length === 0) bindings.splice(bindings.indexOf(binding), 1);
  }
  await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:setIamPolicy`, {
    method: 'POST',
    body: { policy: { bindings, etag: policy.etag, version: 3 } },
  });
  // Verify unconditionally: a lost update must not pass as completed.
  const verify: any = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:getIamPolicy?options.requestedPolicyVersion=3`);
  const stillPresent = (verify.bindings || []).some(
    (b: any) => b.role === 'roles/secretmanager.secretAccessor' && (b.members || []).includes(member)
  );
  if (stillPresent) throw new Error('per-secret member removal did not persist (concurrent policy write?)');
  return true;
};

// Read the latest version on demand (decision #7). Used for re-runs that need
// the in-memory value (e.g. re-validate a PAT). Returns null if the secret
// does not exist (404) so callers can fall back to a prompt.
export const smFetchSecret = async (auth: AuthClient, projectId: string, secretId: string): Promise<string | null> => {
  try {
    const result = await gcpFetch(auth, `${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}/versions/latest:access`);
    const b64 = result?.payload?.data;
    if (!b64) return null;
    return Buffer.from(b64, 'base64').toString('utf-8');
  } catch (e: any) {
    if (e.message?.includes('404') || e.message?.includes('403')) return null;
    throw e;
  }
};

/**
 * Etag-aware IAM role revocation (invariant §6: never write a policy without
 * its etag). Removes a member from a project-level binding, retrying once on
 * a 409 conflict so a concurrent policy write cannot cause a lost update.
 */
export async function revokeRole(
  auth: AuthClient,
  projectId: string,
  member: string,
  role: string
): Promise<boolean> {
  const url = `https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:getIamPolicy`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const policy = await gcpFetch(auth, url, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });
    const bindings = policy.bindings || [];
    // GCP allows MULTIPLE bindings for the same role (e.g. conditional
    // grants) — a find()-first scan misses later ones and would report
    // "absent" while the member still holds the role (auditor round 9).
    const matching = bindings.filter((b: any) => b.role === role && (b.members || []).includes(member));
    if (matching.length === 0) return false;
    let removed = false;
    for (const existing of matching) {
      const filtered = existing.members.filter((m: string) => m !== member);
      if (filtered.length === 0) {
        const idx = bindings.indexOf(existing);
        if (idx >= 0) bindings.splice(idx, 1);
      } else {
        existing.members = filtered;
      }
      removed = true;
    }
    if (!removed) return false;
    try {
      await gcpFetch(
        auth,
        `https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:setIamPolicy`,
        { method: 'POST', body: { policy: { bindings, etag: policy.etag, version: 3 } } }
      );
      return true;
    } catch (e: any) {
      if (attempt === 0 && /409|conflict/i.test(e.message || '')) continue;
      throw e;
    }
  }
  return false;
}

/** Authoritative actAs check: true when the CALLER holds the permission on
 * the SA directly OR through any inherited/group binding. */
export async function gcpCallerCanActAs(
  auth: AuthClient,
  projectId: string,
  accountId: string
): Promise<boolean> {
  const url = `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts/${encodeURIComponent(saResource(projectId, accountId))}:testIamPermissions`;
  const result = await gcpFetch(auth, url, {
    method: 'POST',
    body: { permissions: ['iam.serviceAccounts.actAs'] },
  });
  return (result.permissions || []).includes('iam.serviceAccounts.actAs');
}

/** Etag-aware removal of a member from a SA-level role binding, verified. */
export async function revokeSaLevelMember(
  auth: AuthClient,
  projectId: string,
  accountId: string,
  member: string,
  role: string
): Promise<boolean> {
  const base = `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts/${encodeURIComponent(saResource(projectId, accountId))}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const policy: any = await gcpFetch(auth, `${base}:getIamPolicy`, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });
    const bindings = policy.bindings || [];
    const matching = bindings.filter((b: any) => b.role === role && (b.members || []).includes(member));
    if (matching.length === 0) return false;
    for (const binding of matching) {
      binding.members = binding.members.filter((m: string) => m !== member);
      if (binding.members.length === 0) bindings.splice(bindings.indexOf(binding), 1);
    }
    try {
      await gcpFetch(auth, `${base}:setIamPolicy`, { method: 'POST', body: { policy: { bindings, etag: policy.etag, version: 3 } } });
      const verify: any = await gcpFetch(auth, `${base}:getIamPolicy`, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });
      const survivor = (verify.bindings || []).some(
        (b: any) => b.role === role && (b.members || []).includes(member)
      );
      if (survivor) throw new Error('SA-level member removal did not persist');
      return true;
    } catch (e: any) {
      if (attempt === 0 && /409|conflict/i.test(e.message || '')) continue;
      throw e;
    }
  }
  return false;
}

/** Read a single service account's own IAM policy (who can act as it). */
export async function gcpGetServiceAccountPolicy(
  auth: AuthClient,
  projectId: string,
  accountId: string
): Promise<{ bindings?: Array<{ role: string; members?: string[] }> }> {
  const url = `https://iam.googleapis.com/v1/projects/${projectId}/serviceAccounts/${encodeURIComponent(saResource(projectId, accountId))}:getIamPolicy`;
  return gcpFetch(auth, url, { method: 'POST', body: { options: { requestedPolicyVersion: 3 } } });
}

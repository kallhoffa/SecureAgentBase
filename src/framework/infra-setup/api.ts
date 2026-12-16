export const gcpApiFetch = async (url: string, token: string, opts?: Record<string, any>) => {
  const options = opts || {};
  const response = await fetch(url, {
    method: (options as any).method || 'GET',
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json', ...((options as any).headers || {}) },
    body: (options as any).body || undefined
  });
  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`GCP API error (${response.status}) [${url}]: ${err}`);
  }
  if (response.status === 204) return {};
  const text = await response.text();
  return text ? JSON.parse(text) : {};
};

/**
 * Resolve the consenting Google account's email from the GIS access token.
 * Google Identity Services TokenResponse objects never carry an `email`
 * field — the earlier `(response as any).email` read was always undefined,
 * so every IAM grant silently targeted a blank member. The userinfo v3
 * endpoint (which requires ONLY the Authorization header — passing the
 * default Content-Type alongside triggers a CORS preflight failure) is
 * the documented way to get the signed-in identity.
 */
export const fetchGoogleUserEmail = async (accessToken: string): Promise<string> => {
  try {
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) return '';
    const data = await resp.json().catch(() => null);
    return typeof data?.email === 'string' ? data.email : '';
  } catch {
    return '';
  }
};

export const githubApiFetch = async (pat: string, path: string, opts?: Record<string, any>) => {
  const options = opts || {};
  const response = await fetch(`https://api.github.com${path}`, {
    method: (options as any).method || 'GET',
    headers: { 'Authorization': `Bearer ${pat}`, 'Accept': 'application/vnd.github.v3+json', 'Content-Type': 'application/json', ...((options as any).headers || {}) },
    body: (options as any).body || undefined
  });
  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`GitHub API error (${response.status}): ${err}`);
  }
  if (response.status === 204) return {};
  const text = await response.text();
  return text ? JSON.parse(text) : {};
};

export const ensureGitHubRepo = async (pat: string, repoFull: string, log: (msg: string) => void) => {
  const [owner, repo] = repoFull.split('/');
  if (!owner || !repo) throw new Error(`Invalid repo name: ${repoFull}`);

  try {
    await githubApiFetch(pat, `/repos/${repoFull}`);
    log(`Repo ${repoFull} already exists`);
    return;
  } catch (e) {
    if (!e.message?.includes('404')) throw e;
  }

  log(`Creating repo ${repoFull}...`);
  await githubApiFetch(pat, '/user/repos', {
    method: 'POST',
    body: JSON.stringify({
      name: repo,
      description: `Created by SecureAgentBase`,
      private: false,
      auto_init: true,
      license_template: 'apache-2.0',
    })
  });
  log(`Repo ${repoFull} created`);
};

export const setGitHubVariable = async (pat: string, repoFull: string, name: string, value: string) => {
  if (!value) {
    console.warn(`Skipping setting GitHub variable '${name}' because its value is empty.`);
    return;
  }
  try {
    await githubApiFetch(pat, `/repos/${repoFull}/actions/variables`, {
      method: 'POST',
      body: JSON.stringify({ name, value })
    });
  } catch {
    await githubApiFetch(pat, `/repos/${repoFull}/actions/variables/${name}`, {
      method: 'PATCH',
      body: JSON.stringify({ name, value })
    });
  }
};

export const generateShortLivedToken = async (userToken: string, saEmail: string): Promise<string | null> => {
  try {
    const resp = await fetch(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(saEmail)}:generateAccessToken`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${userToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          scope: [
            'https://www.googleapis.com/auth/cloud-platform'
          ],
          lifetime: '3600s'
        })
      }
    );
    if (!resp.ok) return null;
    const data = await resp.json();
    return data.accessToken;
  } catch {
    return null;
  }
};

const awaitOperation = async (token: string, operationName: string, log?: (msg: string) => void) => {
  for (let i = 0; i < 30; i++) {
    const op = await gcpApiFetch(`https://iam.googleapis.com/v1/${operationName}`, token);
    if (op.error) {
      throw new Error(`IAM operation failed: ${op.error.message || JSON.stringify(op.error)}`);
    }
    if (op.done) return op.response;
    log?.(`Waiting for operation ${operationName}...`);
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error(`Operation ${operationName} did not complete within 60s`);
};

export const createWorkloadIdentityPool = async (token: string, gcpProjectId: string, poolId: string, log: (msg: string) => void) => {
  log('Creating workload identity pool...');
  const poolFullName = `projects/${gcpProjectId}/locations/global/workloadIdentityPools/${poolId}`;
  // GET-before-POST (Edit 3.2): a pre-provisioned pool must succeed with
  // READ-ONLY permissions — the old POST-then-recover path needed create.
  try {
    const existing = await gcpApiFetch(
      `https://iam.googleapis.com/v1/projects/${gcpProjectId}/locations/global/workloadIdentityPools/${poolId}`,
      token
    );
    if (existing?.name) {
      log('Workload identity pool already exists — no write needed.');
      return existing.name;
    }
  } catch {
    // 404 = absent; create below.
  }
  try {
    const pool = await gcpApiFetch(
      `https://iam.googleapis.com/v1/projects/${gcpProjectId}/locations/global/workloadIdentityPools?workloadIdentityPoolId=${poolId}`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          displayName: 'Firebase Deploy Pool',
          description: 'For GitHub Actions Firebase deployment via OIDC'
        })
      }
    );
    if (pool.name?.includes('/operations/')) {
      log('Pool creation is async, waiting for completion...');
      const result = await awaitOperation(token, pool.name, log);
      return result?.name || poolFullName;
    }
    return pool.name || poolFullName;
  } catch (e) {
    try {
      const existing = await gcpApiFetch(
        `https://iam.googleapis.com/v1/projects/${gcpProjectId}/locations/global/workloadIdentityPools/${poolId}`,
        token
      );
      return existing.name || poolFullName;
    } catch (e2) {
      log('Pool GET failed, using constructed name');
      return poolFullName;
    }
  }
};

// GitHub repo identifiers are interpolated into IAM policy CEL conditions
// and principalSet URLs — validate strictly before they reach either.
const REPO_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const assertValidRepoName = (repoFullName: string) => {
  if (!REPO_NAME_RE.test(repoFullName)) {
    throw new Error(`Invalid repository name "${repoFullName}" — expected owner/name with [A-Za-z0-9_.-] only`);
  }
};

const EXPECTED_GITHUB_ISSUER = 'https://token.actions.githubusercontent.com';
const EXPECTED_GITHUB_MAPPING: Record<string, string> = {
  'google.subject': 'assertion.sub',
  'attribute.actor': 'assertion.actor',
  'attribute.repository': 'assertion.repository',
  'attribute.ref': 'assertion.ref',
};

const isExpectedGitHubProvider = (provider: any, expectedCondition: string): boolean => {
  if (!provider || typeof provider !== 'object') return false;
  if (provider.state !== 'ACTIVE') return false;
  if (provider.disabled === true) return false;
  if (provider.aws) return false;
  if (provider.oidc?.issuerUri !== EXPECTED_GITHUB_ISSUER) return false;
  if (provider.oidc?.jwksJson) return false;
  if (provider.attributeCondition !== expectedCondition) return false;
  const mapping = provider.attributeMapping;
  if (!mapping || typeof mapping !== 'object') return false;
  const expectedKeys = Object.keys(EXPECTED_GITHUB_MAPPING);
  const actualKeys = Object.keys(mapping);
  if (actualKeys.length !== expectedKeys.length) return false;
  return expectedKeys.every((k) => mapping[k] === EXPECTED_GITHUB_MAPPING[k]);
};

export const createWorkloadIdentityProvider = async (token: string, gcpProjectId: string, poolId: string, providerId: string, repoFullName: string, log: (msg: string) => void) => {
  assertValidRepoName(repoFullName);
  log('Creating workload identity provider for GitHub...');
  const providerFullName = `projects/${gcpProjectId}/locations/global/workloadIdentityPools/${poolId}/providers/${providerId}`;
  const providerUrl = `https://iam.googleapis.com/v1/${providerFullName}`;
  const expectedCondition = `assertion.repository == '${repoFullName}' && (assertion.ref == 'refs/heads/main' || assertion.ref.matches(r'^refs/tags/v[0-9]+\\.[0-9]+\\.[0-9]+$'))`;

  const repairProvider = async () => {
    log('Provider drifted — repairing enabled state, issuer, attribute mapping, and condition...');
    const op = await gcpApiFetch(
      `${providerUrl}?updateMask=disabled,attributeMapping,attributeCondition,oidc`,
      token,
      {
        method: 'PATCH',
        body: JSON.stringify({
          disabled: false,
          attributeMapping: EXPECTED_GITHUB_MAPPING,
          attributeCondition: expectedCondition,
          oidc: { issuerUri: EXPECTED_GITHUB_ISSUER }
        })
      }
    );
    if (op?.name?.includes('/operations/')) {
      log('Provider update is async, waiting for completion...');
      await awaitOperation(token, op.name, log);
    }
  };

  const verifyProvider = async () => {
    const verified = await gcpApiFetch(providerUrl, token);
    if (!isExpectedGitHubProvider(verified, expectedCondition)) {
      throw new Error(
        `WIF provider ${providerId} failed verification (state, enabled, issuer, mapping, or condition drifted) — refusing to bind deploy SAs.`
      );
    }
    return verified.name || providerFullName;
  };

  // GET-first (audit round 21): short-circuit with zero writes only when the
  // COMPLETE live config matches (ACTIVE, enabled, GitHub issuer, no custom
  // JWKS/AWS, exact mapping, and exact ref-restricted condition). On drift,
  // repair all fields and post-verify, failing closed if drift remains.
  let exists = false;
  try {
    const existing = await gcpApiFetch(providerUrl, token);
    if (existing) {
      exists = true;
      if (isExpectedGitHubProvider(existing, expectedCondition)) {
        log('Provider already exists with verified GitHub OIDC config — no write needed.');
        return existing.name || providerFullName;
      }
    }
  } catch (e: any) {
    if (!/404|NOT_FOUND/i.test(e?.message || '')) throw e;
  }

  if (exists) {
    await repairProvider();
    return await verifyProvider();
  }

  try {
    const provider = await gcpApiFetch(
      `https://iam.googleapis.com/v1/projects/${gcpProjectId}/locations/global/workloadIdentityPools/${poolId}/providers?workloadIdentityPoolProviderId=${providerId}`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          displayName: 'GitHub Actions',
          description: 'OIDC provider for GitHub Actions',
          disabled: false,
          attributeMapping: EXPECTED_GITHUB_MAPPING,
          attributeCondition: expectedCondition,
          oidc: {
            issuerUri: EXPECTED_GITHUB_ISSUER
          }
        })
      }
    );
    if (provider?.name?.includes('/operations/')) {
      log('Provider creation is async, waiting for completion...');
      await awaitOperation(token, provider.name, log);
    }
    return await verifyProvider();
  } catch (e: any) {
    if (!/409|ALREADY_EXISTS/i.test(e?.message || '')) throw e;
    const existing = await gcpApiFetch(providerUrl, token);
    if (isExpectedGitHubProvider(existing, expectedCondition)) {
      log('Provider already exists with verified GitHub OIDC config — no write needed.');
      return existing.name || providerFullName;
    }
    await repairProvider();
    return await verifyProvider();
  }
};

export const createDeployServiceAccount = async (token: string, gcpProjectId: string, accountId: string, displayName: string, log: (msg: string) => void) => {
  log(`Creating service account: ${displayName}...`);
  // GET-before-POST (Option C review): pre-provisioned deploy SAs must
  // succeed with read-only permissions.
  try {
    const existing = await gcpApiFetch(
      `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${accountId}@${gcpProjectId}.iam.gserviceaccount.com`,
      token
    );
    if (existing?.email) {
      log(`Service account already exists: ${existing.email}`);
      return existing.email;
    }
  } catch {
    // 404 = absent; create below.
  }
  try {
    const sa = await gcpApiFetch(
      `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          accountId,
          serviceAccount: {
            displayName
          }
        })
      }
    );
    return sa.email;
  } catch (e) {
    try {
      const existing = await gcpApiFetch(
        `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${accountId}@${gcpProjectId}.iam.gserviceaccount.com`,
        token
      );
      return existing.email;
    } catch (e2) {
      log('SA not found after conflict, retrying creation...');
      await new Promise(r => setTimeout(r, 3000));
      const sa = await gcpApiFetch(
        `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            accountId,
            serviceAccount: { displayName }
          })
        }
      );
      return sa.email;
    }
  }
};

export const grantFirebaseRoles = async (token: string, firebaseProjectId: string, saEmail: string, log: (msg: string) => void) => {
  log(`Granting Firebase deploy roles to ${saEmail} on ${firebaseProjectId}...`);
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const policy = await gcpApiFetch(
        `https://cloudresourcemanager.googleapis.com/v1/projects/${firebaseProjectId}:getIamPolicy`,
        token,
        { method: 'POST', body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }) }
      );

      const bindings = policy.bindings || [];
      const MEMBER = `serviceAccount:${saEmail}`;
      const NEEDED_ROLES = [
        'roles/firebase.admin',
        'roles/datastore.owner',
        'roles/serviceusage.serviceUsageConsumer',
        'roles/serviceusage.serviceUsageAdmin',
      ];
      // Conditional-binding semantics (audit round 20): only an unconditional
      // binding satisfies the role (short-circuiting writes under Option C).
      // Conditional-only membership or conditional-only role policies fail
      // closed; mixed policies append only to the existing unconditional binding.
      let needsWrite = false;
      for (const neededRole of NEEDED_ROLES) {
        const roleBindings = bindings.filter((b: any) => b.role === neededRole);
        const unconditional = roleBindings.find((b: any) => !b.condition);
        if (unconditional && (unconditional.members || []).includes(MEMBER)) {
          continue;
        }
        if (roleBindings.some((b: any) => b.condition && (b.members || []).includes(MEMBER))) {
          throw new Error(
            `Refusing to assume or upgrade ${neededRole} for ${MEMBER}: member is only bound via a CONDITIONAL ` +
            'binding whose CEL condition cannot be verified here.'
          );
        }
        if (!unconditional && roleBindings.some((b: any) => b.condition)) {
          throw new Error(
            `Refusing to grant ${neededRole}: only CONDITIONAL bindings exist for it — ` +
            'granting unconditionally would bypass their conditions.'
          );
        }
        if (!unconditional) {
          bindings.push({ role: neededRole, members: [MEMBER] });
        } else {
          unconditional.members = unconditional.members || [];
          unconditional.members.push(MEMBER);
        }
        needsWrite = true;
      }
      if (!needsWrite) {
        log(`Firebase deploy roles already bound for ${saEmail} — no write needed.`);
        return;
      }

      await gcpApiFetch(
        `https://cloudresourcemanager.googleapis.com/v1/projects/${firebaseProjectId}:setIamPolicy`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } })
        }
      );
      return;
    } catch (e) {
      if (/Refusing to/.test(e?.message || '')) throw e;
      if (e.message?.includes('does not exist') && attempt < 5) {
        log(`SA not ready yet (attempt ${attempt + 1}), waiting...`);
        await new Promise(r => setTimeout(r, 5000));
        continue;
      }
      log(`Warning: Could not grant Firebase roles on ${firebaseProjectId}: ${e.message}`);
      return;
    }
  }
};

// ---------------------------------------------------------------------------
// Secret Manager helpers (map #36) — the credential store for the VM boot.
// Secrets are per-secret IAM-gated: accessors are the operator (via Google
// OAuth) and the identity-only agent SA (VM boot via metadata server).
// The web app writes here using the operator's token; Firestore keeps
// references only (`sm_secrets`), never secret values.
// ---------------------------------------------------------------------------

const SM_BASE = 'https://secretmanager.googleapis.com/v1';

const base64Encode = (value: string) => {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
};

const base64Decode = (value: string) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};

export const smEnsureSecret = async (token: string, projectId: string, secretId: string) => {
  // The API-enable loop activates secretmanager.googleapis.com before writing,
  // but GCP can lag a few seconds past the status poll (same behavior as
  // cloudbilling). Retry briefly on SERVICE_DISABLED so a brand-new project
  // whose SM API was just enabled doesn't 403 on the very first write.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const secret = await gcpApiFetch(
        `${SM_BASE}/projects/${projectId}/secrets?secretId=${secretId}`,
        token,
        { method: 'POST', body: JSON.stringify({ replication: { automatic: {} } }) }
      );
      return secret.name;
    } catch (e) {
      if (e.message?.includes('SERVICE_DISABLED')) {
        if (attempt < 2) {
          await new Promise(r => setTimeout(r, 5000));
          continue;
        }
        throw new Error(`Secret Manager API is not active for project ${projectId}: ${e.message}`, { cause: e });
      }
      // 409 ALREADY_EXISTS — fetch the existing secret instead.
      if (!e.message?.includes('409')) throw e;
      const existing = await gcpApiFetch(
        `${SM_BASE}/projects/${projectId}/secrets/${secretId}`,
        token
      );
      return existing.name;
    }
  }
  throw new Error(`Secret Manager API did not activate for project ${projectId}`);
};

export const smAddVersion = async (token: string, projectId: string, secretId: string, value: string) => {
  const added = await gcpApiFetch(
    `${SM_BASE}/projects/${projectId}/secrets/${secretId}:addVersion`,
    token,
    { method: 'POST', body: JSON.stringify({ payload: { data: base64Encode(value) } }) }
  );
  return added.name;
};

/** Etag-aware per-secret member removal: smSetSecretAccess only merges, so
 * stale members (e.g. the default compute SA after the runtime identity
 * takes over) persist until explicitly stripped. */
export const smRemoveSecretMember = async (token: string, projectId: string, secretId: string, member: string): Promise<boolean> => {
  // Preflight existence: getIamPolicy on a NONEXISTENT secret returns 403
  // PERMISSION_DENIED (not 404), so tolerance by status alone cannot
  // distinguish fresh from forbidden. The plain GET returns a clean 404
  // for absent secrets — use it first, then read the policy.
  try {
    await gcpApiFetch(`${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}`, token);
  } catch (e: any) {
    if (/404|NOT_FOUND/i.test(e.message || '')) return false; // secret absent
    throw e; // exists but unreadable, or transient — the policy read decides
  }
  const policy: any = await gcpApiFetch(`${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:getIamPolicy?options.requestedPolicyVersion=3`, token);
  const bindings = policy.bindings || [];
  const matching = bindings.filter(
    (b: any) => b.role === 'roles/secretmanager.secretAccessor' && (b.members || []).includes(member)
  );
  if (matching.length === 0) return false;
  for (const binding of matching) {
    binding.members = binding.members.filter((m: string) => m !== member);
    if (binding.members.length === 0) bindings.splice(bindings.indexOf(binding), 1);
  }
  await gcpApiFetch(`${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:setIamPolicy`, token, {
    method: 'POST',
    body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } }),
  });
  const verify: any = await gcpApiFetch(`${SM_BASE}/projects/${projectId}/secrets/${encodeURIComponent(secretId)}:getIamPolicy?options.requestedPolicyVersion=3`, token);
  const stillPresent = (verify.bindings || []).some(
    (b: any) => b.role === 'roles/secretmanager.secretAccessor' && (b.members || []).includes(member)
  );
  if (stillPresent) throw new Error('per-secret member removal did not persist');
  return true;
};

export const smSetSecretAccess = async (token: string, projectId: string, secretId: string, members: string[]) => {
  // GET, not POST: Secret Manager's CORS allowlist permits only GET on
  // :getIamPolicy from browsers (probed empirically 2026-12-04 — the POST
  // form dies as a TypeError 'Failed to fetch' and broke the wizard e2e in
  // v1.5.13/v1.5.14). The version-3 request rides a query param instead.
  const policy = await gcpApiFetch(
    `${SM_BASE}/projects/${projectId}/secrets/${secretId}:getIamPolicy?options.requestedPolicyVersion=3`,
    token
  );
  const bindings = policy.bindings || [];
  // Merge into an UNCONDITIONAL binding only (auditor round 14): a
  // conditional binding would make the VM's boot-secret access CEL-gated.
  let binding = bindings.find((b: any) => b.role === 'roles/secretmanager.secretAccessor' && !b.condition);
  if (!binding) {
    binding = { role: 'roles/secretmanager.secretAccessor', members: [] };
    bindings.push(binding);
  }
  for (const member of members) {
    if (!binding.members.includes(member)) binding.members.push(member);
  }
  await gcpApiFetch(
    `${SM_BASE}/projects/${projectId}/secrets/${secretId}:setIamPolicy`,
    token,
    { method: 'POST', body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } }) }
  );
};

// Idempotent write: create-or-get the secret, add a new version, and bind the
// per-secret accessors (operator + agent SA). Returns the secret resource name
// used as a Firestore reference (`sm_secrets`).
export const smWriteSecret = async (token: string, projectId: string, secretId: string, value: string, members: string[], log?: (msg: string) => void) => {
  const secretName = await smEnsureSecret(token, projectId, secretId);
  await smAddVersion(token, projectId, secretId, value);
  await smSetSecretAccess(token, projectId, secretId, members);
  log?.(`Secret ${secretId} stored in Secret Manager (${secretName})`);
  return secretName;
};

// Read the latest version of a stored secret by its full resource name
// (e.g. `projects/{project}/secrets/{secretId}`, exactly what smWriteSecret
// returns and what `sm_secrets` refs hold). Used to repopulate the wizard
// (Discord token, GitHub PAT) when the operator returns and reconnects.
// Returns null when the secret doesn't exist yet (never written).
export const smReadSecret = async (token: string, secretResourceName: string, log?: (msg: string) => void) => {
  try {
    const res = await gcpApiFetch(
      `${SM_BASE}/${secretResourceName}/versions/latest:access`,
      token
    );
    if (!res?.payload?.data) return null;
    log?.(`Secret read: ${secretResourceName}`);
    return base64Decode(res.payload.data);
  } catch (e) {
    if (e.message?.includes('404') || e.message?.includes('NOT_FOUND')) return null;
    throw e;
  }
};

export const grantPoolAccessToSA = async (token: string, gcpProjectId: string, saEmail: string, poolName: string, repoFullName: string, log: (msg: string) => void) => {
  assertValidRepoName(repoFullName);
  log(`Granting pool access to impersonate ${saEmail}...`);
  const member = `principalSet://iam.googleapis.com/${poolName}/attribute.repository/${repoFullName}`;

  // GCP may take a while to propagate a freshly-created Workload Identity
  // Pool. The setIamPolicy call validates the principal reference, so retry
  // with back-off if the pool isn't ready yet. Retries span ~2.5 minutes
  // (5s→30s ramp, capped); pools can take a minute or more to settle.
  for (let attempt = 0; attempt < 9; attempt++) {
    try {
      const policy = await gcpApiFetch(
        `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${saEmail}:getIamPolicy`,
        token,
        { method: 'POST', body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }) }
      );
      const bindings = policy.bindings || [];
      // Conditional-binding semantics (audit round 20): only an unconditional
      // binding guarantees the WIF member applies to this repository/ref;
      // conditional-only membership or conditional-only policies fail closed,
      // and mixed policies append only to the unconditional binding.
      const roleBindings = bindings.filter((b: any) => b.role === 'roles/iam.workloadIdentityUser');
      const unconditionalBinding = roleBindings.find((b: any) => !b.condition);
      if (unconditionalBinding && (unconditionalBinding.members || []).includes(member)) {
        log(`Pool access already bound for ${repoFullName} — no write needed.`);
        return;
      }
      if (roleBindings.some((b: any) => b.condition && (b.members || []).includes(member))) {
        throw new Error(
          'Refusing to assume or upgrade roles/iam.workloadIdentityUser: the WIF member is only bound via a CONDITIONAL ' +
          'binding whose CEL condition cannot be verified for this repository/ref.'
        );
      }
      if (!unconditionalBinding && roleBindings.some((b: any) => b.condition)) {
        throw new Error(
          'Refusing to grant roles/iam.workloadIdentityUser: the SA has only CONDITIONAL bindings ' +
          'for it — granting unconditionally would bypass their restrictions.'
        );
      }
      if (!unconditionalBinding) {
        bindings.push({ role: 'roles/iam.workloadIdentityUser', members: [member] });
      } else {
        unconditionalBinding.members = unconditionalBinding.members || [];
        unconditionalBinding.members.push(member);
      }
      await gcpApiFetch(
        `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${saEmail}:setIamPolicy`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } })
        }
      );
      return; // success
    } catch (e) {
      const isPoolError = e.message?.includes('Identity Pool does not exist');
      if (isPoolError && attempt < 8) {
        const delay = Math.min(5000 * (attempt + 1), 30000);
        log(`Pool not yet propagated (attempt ${attempt + 1}/${9}), retrying in ${delay / 1000}s...`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      // Destructive fallback removed (external security audit): submitting a
      // bare policy with no etag WIPES every other binding on the SA —
      // including the firebase.admin / datastore.owner roles granted earlier
      // in the wizard. Any non-pool error now fails cleanly; pool propagation
      // errors keep retrying above.
      if (/Refusing to/.test(e?.message || '')) throw e;
      if (isPoolError) {
        throw new Error('Workload Identity Pool did not propagate after retries. Please wait a minute and try again.', { cause: e });
      }
      throw new Error(`setIamPolicy failed for ${saEmail}: ${e.message}. No fallback applied — existing bindings preserved.`, { cause: e });
    }
  }
};



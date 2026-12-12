import type { AuthClient } from './auth.js';
import { gcpFetch, createServiceAccount, grantRole, getProject } from './gcp.js';

export async function githubFetch(
  pat: string,
  path: string,
  opts?: { method?: string; body?: any }
): Promise<any> {
  const response = await fetch(`https://api.github.com${path}`, {
    method: opts?.method || 'GET',
    headers: {
      'Authorization': `Bearer ${pat}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
    },
    body: opts?.body ? JSON.stringify(opts.body) : undefined,
  });

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`GitHub API error (${response.status}): ${err}`);
  }

  if (response.status === 204) return {};
  const text = await response.text();
  return text ? JSON.parse(text) : {};
}

export async function validatePat(pat: string): Promise<{ login: string; scopes: string[] }> {
  const user = await githubFetch(pat, '/user');
  const response = await fetch('https://api.github.com/user', {
    headers: { 'Authorization': `Bearer ${pat}` },
  });
  const scopes = (response.headers.get('x-oauth-scopes') || '').split(',').map((s) => s.trim());
  return { login: user.login, scopes };
}

export async function ensureRepo(
  pat: string,
  repoFull: string
): Promise<void> {
  const [owner, repo] = repoFull.split('/');
  try {
    await githubFetch(pat, `/repos/${repoFull}`);
  } catch (e: any) {
    if (e.message?.includes('404')) {
      await githubFetch(pat, '/user/repos', {
        method: 'POST',
        body: {
          name: repo,
          description: 'Created by SecureAgentBase',
          private: false,
          auto_init: true,
          license_template: 'apache-2.0',
        },
      });
    } else {
      throw e;
    }
  }
}

export async function setGitHubVariable(
  pat: string,
  repoFull: string,
  name: string,
  value: string
): Promise<void> {
  if (!value) return;
  try {
    await githubFetch(pat, `/repos/${repoFull}/actions/variables`, {
      method: 'POST',
      body: { name, value },
    });
  } catch {
    await githubFetch(pat, `/repos/${repoFull}/actions/variables/${name}`, {
      method: 'PATCH',
      body: { name, value },
    });
  }
}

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

const awaitIamOperation = async (auth: AuthClient, op: any): Promise<any> => {
  if (!op?.name?.includes('/operations/')) return op;
  for (let i = 0; i < 30; i++) {
    const polled = await gcpFetch(auth, `https://iam.googleapis.com/v1/${op.name}`);
    if (polled.error) {
      throw new Error(`IAM operation failed: ${polled.error.message || JSON.stringify(polled.error)}`);
    }
    if (polled.done) return polled.response || polled;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`IAM operation ${op.name} did not complete within 60s`);
};

// GitHub repo identifiers are interpolated into IAM policy CEL conditions
// and principalSet URLs — validate strictly before they reach either
// (mirrors src/framework/infra-setup/api.ts, invariant §7).
const REPO_NAME_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const assertValidRepoName = (repoFullName: string): void => {
  if (!REPO_NAME_RE.test(repoFullName)) {
    throw new Error(
      `Invalid repository name "${repoFullName}" — expected owner/name with [A-Za-z0-9_.-] only`
    );
  }
};

export async function setupOidc(
  auth: AuthClient,
  projectId: string,
  repoFullName: string
): Promise<{
  wifPoolName: string;
  wifProviderName: string;
  saStagingEmail: string;
  saProductionEmail: string;
}> {
  assertValidRepoName(repoFullName);
  const poolId = 'firebase-deploy-pool';
  const providerId = 'github-provider';
  const poolName = `projects/${projectId}/locations/global/workloadIdentityPools/${poolId}`;
  // Canonical pool resource via GET (Option C review): the returned name
  // carries the NUMERIC project number, which principalSet:// references
  // require — string project IDs in principalSet are INVALID_ARGUMENT.
  let canonicalPoolName = poolName;
  try {
    const pool = await gcpFetch(
      auth,
      `https://iam.googleapis.com/v1/${poolName}`
    );
    if (pool?.name) canonicalPoolName = pool.name;
  } catch {
    // 403/404: fall back to the constructed name (fresh project path).
  }

  // Create WIF pool (handle 409 already exists, 403 permission denied if pool exists from prior run)
  try {
    await gcpFetch(auth, `https://iam.googleapis.com/v1/projects/${projectId}/locations/global/workloadIdentityPools?workloadIdentityPoolId=${poolId}`, {
      method: 'POST',
      body: { displayName: 'Firebase Deploy Pool' },
    });
  } catch (e: any) {
    if (!e.message?.includes('409') && !e.message?.includes('ALREADY_EXISTS') && !e.message?.includes('PERMISSION_DENIED')) throw e;
  }
  // Fresh-project path: the pre-create GET 404'd, so canonicalPoolName may
  // still carry the string project ID. Re-read the created pool; if that is
  // still unavailable, resolve the numeric project number via CRM and
  // rebuild the resource name — principalSet:// requires the NUMBER
  // (string IDs are INVALID_ARGUMENT).
  if (canonicalPoolName === poolName) {
    try {
      const pool = await gcpFetch(auth, `https://iam.googleapis.com/v1/${poolName}`);
      if (pool?.name) canonicalPoolName = pool.name;
    } catch {
      // fall through to the project-number fallback
    }
  }
  if (canonicalPoolName === poolName) {
    const project = await getProject(auth, projectId);
    const projectNumber = project?.projectNumber ? String(project.projectNumber) : '';
    if (projectNumber) {
      canonicalPoolName = `projects/${projectNumber}/locations/global/workloadIdentityPools/${poolId}`;
    }
  }

  // Create/verify WIF provider — GET-first (audit round 21): verify the FULL
  // provider config (ACTIVE, enabled, GitHub issuer, no custom JWKS/AWS,
  // exact attribute mappings, and ref-restricted CEL condition). Short-circuit
  // with zero writes only when the complete config matches; on drift, repair
  // all fields and post-verify, failing closed if drift remains or repair fails.
  const expectedCondition = `assertion.repository == '${repoFullName}' && (assertion.ref == 'refs/heads/main' || assertion.ref.matches(r'^refs/tags/v[0-9]+\\.[0-9]+\\.[0-9]+$'))`;
  const providerUrl = `https://iam.googleapis.com/v1/projects/${projectId}/locations/global/workloadIdentityPools/${poolId}/providers/${providerId}`;
  const repairProvider = async () => {
    const op = await gcpFetch(
      auth,
      `${providerUrl}?updateMask=disabled,attributeMapping,attributeCondition,oidc`,
      {
        method: 'PATCH',
        body: {
          disabled: false,
          attributeMapping: EXPECTED_GITHUB_MAPPING,
          attributeCondition: expectedCondition,
          oidc: { issuerUri: EXPECTED_GITHUB_ISSUER },
        },
      }
    );
    await awaitIamOperation(auth, op);
  };
  const verifyProvider = async () => {
    const verified = await gcpFetch(auth, providerUrl);
    if (!isExpectedGitHubProvider(verified, expectedCondition)) {
      throw new Error(
        `WIF provider ${providerId} failed verification (state, enabled, issuer, mapping, or condition drifted) — refusing to bind deploy SAs.`
      );
    }
  };

  let providerExists = false;
  let providerReady = false;
  try {
    const existing = await gcpFetch(auth, providerUrl);
    if (existing) {
      providerExists = true;
      if (isExpectedGitHubProvider(existing, expectedCondition)) {
        providerReady = true; // Verified complete config — skip POST/PATCH.
      }
    }
  } catch (e: any) {
    if (!/404|NOT_FOUND/i.test(e?.message || '')) throw e;
  }
  if (!providerReady) {
    if (providerExists) {
      await repairProvider();
      await verifyProvider();
    } else {
      try {
        const op = await gcpFetch(
          auth,
          `https://iam.googleapis.com/v1/projects/${projectId}/locations/global/workloadIdentityPools/${poolId}/providers?workloadIdentityPoolProviderId=${providerId}`,
          {
            method: 'POST',
            body: {
              displayName: 'GitHub Actions',
              disabled: false,
              attributeMapping: EXPECTED_GITHUB_MAPPING,
              attributeCondition: expectedCondition,
              oidc: { issuerUri: EXPECTED_GITHUB_ISSUER },
            },
          }
        );
        await awaitIamOperation(auth, op);
        await verifyProvider();
      } catch (e: any) {
        if (!/409|ALREADY_EXISTS/i.test(e?.message || '')) throw e;
        const existing = await gcpFetch(auth, providerUrl);
        if (!isExpectedGitHubProvider(existing, expectedCondition)) {
          await repairProvider();
          await verifyProvider();
        }
      }
    }
  }

  // Create deploy service accounts
  const { email: saStagingEmail } = await createServiceAccount(auth, projectId, 'firebase-deploy-staging', 'Firebase Deploy Staging');
  const { email: saProductionEmail } = await createServiceAccount(auth, projectId, 'firebase-deploy-prod', 'Firebase Deploy Production');

  // Grant roles on the project (best-effort — deploy SA may not have
  // permission). Role set mirrors the web wizard's grantFirebaseRoles
  // (src/framework/infra-setup/api.ts) EXACTLY: firebase.admin,
  // datastore.owner, and the two serviceusage roles. iam.securityAdmin and
  // iam.workloadIdentityPoolAdmin were removed — the deploy SAs never
  // configure pools or IAM bindings; their workflows only deploy Firebase
  // hosting/rules, and a leaked deploy token must not own project IAM.
  for (const saEmail of [saStagingEmail, saProductionEmail]) {
    const member = `serviceAccount:${saEmail}`;
    await grantRole(auth, `projects/${projectId}`, member, 'roles/firebase.admin').catch(() => {});
    await grantRole(auth, `projects/${projectId}`, member, 'roles/datastore.owner').catch(() => {});
    await grantRole(auth, `projects/${projectId}`, member, 'roles/serviceusage.serviceUsageConsumer').catch(() => {});
    await grantRole(auth, `projects/${projectId}`, member, 'roles/serviceusage.serviceUsageAdmin').catch(() => {});

    // Grant pool impersonation (best-effort). Policy version 3 on both read
    // and write so conditional bindings survive the round-trip instead of
    // being silently stripped.
    const poolMember = `principalSet://iam.googleapis.com/${canonicalPoolName}/attribute.repository/${repoFullName}`;
    try {
      const saUrl = `projects/${projectId}/serviceAccounts/${saEmail}`;
      const policyUrl = `https://iam.googleapis.com/v1/${saUrl}:getIamPolicy`;
      const policy = await gcpFetch(auth, policyUrl, {
        method: 'POST',
        body: { options: { requestedPolicyVersion: 3 } },
      });

      const bindings = policy.bindings || [];
      // Conditional-binding semantics (audit round 20): only an unconditional
      // binding guarantees the poolMember works for this repo's ref-restricted
      // provider; conditional-only membership fails closed instead of skipping
      // or silently upgrading, and mixed policies update only the unconditional
      // binding.
      const roleBindings = bindings.filter((b: any) => b.role === 'roles/iam.workloadIdentityUser');
      const unconditionalBinding = roleBindings.find((b: any) => !b.condition);
      if (unconditionalBinding && (unconditionalBinding.members || []).includes(poolMember)) {
        continue;
      }
      if (roleBindings.some((b: any) => b.condition && (b.members || []).includes(poolMember))) {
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
        bindings.push({ role: 'roles/iam.workloadIdentityUser', members: [poolMember] });
      } else {
        unconditionalBinding.members = unconditionalBinding.members || [];
        unconditionalBinding.members.push(poolMember);
      }

      await gcpFetch(auth, `https://iam.googleapis.com/v1/${saUrl}:setIamPolicy`, {
        method: 'POST',
        body: { policy: { bindings, etag: policy.etag, version: 3 } },
      });
    } catch (e: any) {
      if (/Refusing to/.test(e?.message || '')) throw e;
      // May already be set or may lack permission — that's fine
    }
  }

  return { wifPoolName: canonicalPoolName, wifProviderName: `${canonicalPoolName}/providers/${providerId}`, saStagingEmail, saProductionEmail };
}

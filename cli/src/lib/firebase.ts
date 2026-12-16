import type { AuthClient } from './auth.js';
import { gcpFetch } from './gcp.js';

export async function listFirebaseProjects(auth: AuthClient): Promise<any[]> {
  const data = await gcpFetch(auth, 'https://firebase.googleapis.com/v1beta1/projects');
  return data.results || [];
}

async function pollFirebaseOperation(auth: AuthClient, opName: string): Promise<any> {
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const op = await gcpFetch(auth, `https://firebase.googleapis.com/v1beta1/${opName}`);
    if (op.error) {
      throw new Error(`Firebase operation failed: ${op.error.message || JSON.stringify(op.error)}`);
    }
    if (op.done) return op.response || op;
  }
  throw new Error(`Timed out waiting for Firebase operation ${opName}`);
}

export async function addFirebaseToProject(
  auth: AuthClient,
  projectId: string
): Promise<boolean> {
  // GET-before-POST (Option C): a project already added to Firebase must
  // succeed with read-only permissions — the old POST-only path 403'd
  // under a read-only e2e identity and retried into failure.
  try {
    const existing = await gcpFetch(auth, `https://firebase.googleapis.com/v1beta1/projects/${projectId}`);
    if (existing) return true;
  } catch {
    // 404 = not yet a Firebase project; fall through to addFirebase.
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await gcpFetch(auth, `https://firebase.googleapis.com/v1beta1/projects/${projectId}:addFirebase`, {
        method: 'POST',
      });
      if (res?.name && !res?.done) {
        await pollFirebaseOperation(auth, res.name);
      }
      return true;
    } catch (e: any) {
      if (
        e.message?.includes('ALREADY_FIREBASE_PROJECT') ||
        e.message?.includes('ALREADY_EXISTS') ||
        e.message?.includes('already exist')
      ) {
        return true;
      }
      if ((e.message?.includes('403') || e.message?.includes('400')) && attempt < 5) {
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
        continue;
      }
      throw e;
    }
  }
  return false;
}

export async function listWebApps(
  auth: AuthClient,
  projectId: string
): Promise<any[]> {
  const data = await gcpFetch(auth, `https://firebase.googleapis.com/v1beta1/projects/${projectId}/webApps`);
  return data.apps || [];
}

export async function createWebApp(
  auth: AuthClient,
  projectId: string,
  displayName: string
): Promise<any> {
  try {
    const res = await gcpFetch(auth, `https://firebase.googleapis.com/v1beta1/projects/${projectId}/webApps`, {
      method: 'POST',
      body: { displayName },
    });
    if (res?.appId) return res;
    if (res?.done && res?.response?.appId) return res.response;
    if (res?.name && !res?.done) {
      const resolved = await pollFirebaseOperation(auth, res.name);
      if (resolved?.appId) return resolved;
    }
    const apps = await listWebApps(auth, projectId);
    const created = apps.find((a: any) => a.displayName === displayName) || apps[0];
    if (created?.appId) return created;
    throw new Error(`Created Firebase web app "${displayName}" but could not determine its appId`);
  } catch (e: any) {
    if (e.message?.includes('ALREADY_EXISTS') || e.message?.includes('already exist')) {
      const apps = await listWebApps(auth, projectId);
      const existing = apps.find((a: any) => a.displayName === displayName);
      if (existing) return existing;
    }
    throw e;
  }
}

export async function getWebAppConfig(
  auth: AuthClient,
  projectId: string,
  appId: string
): Promise<Record<string, string>> {
  if (!appId) {
    throw new Error(`Cannot fetch Firebase SDK config: missing appId for project ${projectId}`);
  }
  // After creating a new web app, the config endpoint may briefly return 400/404
  // while Firebase finishes provisioning the app.
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      return await gcpFetch(auth, `https://firebase.googleapis.com/v1beta1/projects/${projectId}/webApps/${encodeURIComponent(appId)}/config`);
    } catch (e: any) {
      if ((e.message?.includes('(400)') || e.message?.includes('(404)')) && attempt < 5) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      throw e;
    }
  }
  throw new Error(`Failed to fetch Firebase web app config for ${appId} after retries`);
}

export async function updateAuthDomains(
  auth: AuthClient,
  projectId: string,
  domains: string[]
): Promise<void> {
  try {
    const config = await gcpFetch(
      auth,
      `https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`
    );

    const existing = config.authorizedDomains || [];
    const merged = [...new Set([...existing, ...domains])];

    // Short-circuit when the domains are already correct (Option C): the
    // PATCH is a policy write a read-only identity cannot make, and it is
    // unnecessary when the desired state already holds (matches the wizard).
    if (merged.length === existing.length) return;

    await gcpFetch(
      auth,
      `https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config?updateMask=authorizedDomains`,
      {
        method: 'PATCH',
        body: { authorizedDomains: merged },
      }
    );
  } catch {
    // Identity Toolkit may not be enabled yet
  }
}

export interface FirebaseSetupResult {
  projectId: string;
  config: Record<string, string>;
  appId: string;
}

export async function setupFirebaseProject(
  auth: AuthClient,
  gcpProjectId: string,
  displayName: string
): Promise<FirebaseSetupResult> {
  // Add Firebase to the GCP project
  await addFirebaseToProject(auth, gcpProjectId);

  // Wait for Firebase webApps endpoint to become ready (retries handle propagation)
  let apps: any[] = [];
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      apps = await listWebApps(auth, gcpProjectId);
      break;
    } catch (e) {
      if (attempt >= 9) throw e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  let webApp = apps.find((a: any) => a.displayName === displayName);

  if (!webApp) {
    webApp = await createWebApp(auth, gcpProjectId, displayName);
  }

  // Get SDK config
  const config = await getWebAppConfig(auth, gcpProjectId, webApp.appId);

  // Update auth domains
  await updateAuthDomains(auth, gcpProjectId, [
    // Exact project domains only (external security audit): the shared
    // public-suffix Firebase hosting wildcards would let any third-party
    // Firebase site initiate sign-in flows against this project.
    'localhost',
    `${gcpProjectId}.web.app`,
    `${gcpProjectId}.firebaseapp.com`,
  ]);

  return { projectId: gcpProjectId, config, appId: webApp.appId };
}

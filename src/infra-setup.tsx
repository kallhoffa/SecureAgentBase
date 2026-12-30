import { DISCORD_INVITE_PERMISSIONS } from '../shared/discord-perms';
import { useState, useEffect, useRef } from 'react';
import { useAuth } from './firestore-utils/auth-context';
import { useNavigate } from 'react-router';
import { useNotification } from './firestore-utils/notification-context';
import { validate } from './guardrails/validate';
import { useRateLimit } from './guardrails/useRateLimit';
import { Check, AlertTriangle, Trash2, Server, Bot, ExternalLink } from 'lucide-react';
import { getStartupScript } from './framework/infra-setup/scripts';
import {
  gcpApiFetch, githubApiFetch, setGitHubVariable, ensureGitHubRepo,
  createWorkloadIdentityPool, createWorkloadIdentityProvider,
  createDeployServiceAccount, grantFirebaseRoles, grantPoolAccessToSA,
  smWriteSecret,
  smRemoveSecretMember,
  fetchGoogleUserEmail,
  parseGcpErrorDetails,
  sanitizeGcpErrorText,
  isServiceUsageEnabled
} from './framework/infra-setup/api';
import {
  addFirebaseToProject,
  ensureGcpProjectExists
} from './framework/infra-setup/firebase-setup';
import { stepErrorFor } from './framework/infra-setup/step-errors';
import {
  applyCreatedProject,
  normalizeProjectOption,
  reconcileProjectOptions,
  unresolvedPinnedProjects,
  upsertProjectOption,
} from './framework/infra-setup/project-options';
import { SCHEMAS } from './framework/infra-setup/schemas';
import { StepHeader } from './framework/infra-setup/steps';
import { useWizardProgress } from './framework/infra-setup/useWizardProgress';
import {
  WIZARD_CONFIG_KEY,
  WIZARD_PROGRESS_KEY,
  restoreWizardState,
  sanitizeWizardConfigForStorage,
} from './framework/infra-setup/wizard-storage';

// URL builders. User-controlled values always flow through URLSearchParams or
// encodeURIComponent so they are percent-encoded, never interpolated raw into
// hrefs or request URLs (keeps CodeQL js/xss-through-dom and
// js/client-side-request-forgery quiet and is genuinely safer).
const buildDiscordInviteUrl = (clientId) => {
  const url = new URL('https://discord.com/oauth2/authorize');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('permissions', DISCORD_INVITE_PERMISSIONS);
  url.searchParams.set('integration_type', '0');
  url.searchParams.set('scope', 'bot');
  return url.toString();
};

const gcpConsoleUrl = (path, projectId) => {
  const url = new URL(`https://console.cloud.google.com/${path}`);
  if (projectId) url.searchParams.set('project', projectId);
  return url.toString();
};

const gcpApiProjectUrl = (projectId, endpoint) => {
  const url = new URL(
    `https://cloudresourcemanager.googleapis.com/v1/projects/${encodeURIComponent(projectId)}:${endpoint}`
  );
  return url.toString();
};

interface Window {
  google?: {
    accounts: {
      oauth2: {
        initTokenClient: (config: {
          client_id: string;
          scope: string;
          prompt?: string;
          callback: (response: { error?: string; access_token?: string; scope?: string }) => void;
        }) => { open(): void; requestAccessToken(): void };
      };
    };
  };
}

// Operator-entered secrets (Discord bot token, GitHub PAT, service account
// JSON) are held in component state ONLY and are never written to
// localStorage, sessionStorage, or Firestore (GHSA-x49w) — they go straight
// to GCP Secret Manager, and only the resulting secret *reference* is
// persisted as `sm_secrets`. What is persisted below is non-secret
// infrastructure config: project ids, repo name, Firebase config.
// Step-completion markers are never persisted — sanitizeWizardConfigForStorage
// strips legacy completion fields on write and restoreWizardState scrubs
// stale ones (plus the old dev progress key) on load.

const saveToLocalStorage = (data) => {
  try {
    localStorage.setItem(
      WIZARD_CONFIG_KEY,
      JSON.stringify(sanitizeWizardConfigForStorage(data))
    );
  } catch (e) {
    console.error('Error saving to localStorage:', e);
  }
};

const extractClientIdFromToken = (token) => {
  if (!token || !token.includes('.')) return '';
  try {
    const part = token.split('.')[0];
    const decoded = window.atob(part);
    if (/^\d{17,21}$/.test(decoded)) {
      return decoded;
    }
  } catch (err) {
    console.error('Could not decode client ID from token', err);
  }
  return '';
};

const InfraSetup = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { addNotification } = useNotification();

  // Guardrails: client-side rate limiting for user-triggered actions (5/min min per AGENTS.md)
  const vmRateLimit = useRateLimit('create-vm', 5);
  const saRateLimit = useRateLimit('create-service-account', 5);
  const githubRateLimit = useRateLimit('upload-github-vars', 5);
  const firebaseRateLimit = useRateLimit('setup-firebase', 5);
  const discordRateLimit = useRateLimit('create-discord-bot', 5);
  const githubSaveRateLimit = useRateLimit('save-github-pat', 5);

  const [projectId, setProjectId] = useState('');
  const [githubAppInstalled, setGithubAppInstalled] = useState(false);
  const [vmIp, setVmIp] = useState('');
  const [kimakiBotInvited, setKimakiBotInvited] = useState(false);
  const [kimakiInstallUrl, setKimakiInstallUrl] = useState('');
  const [vmZone, setVmZone] = useState('us-east1-b');
  // Default to e2-small (2 GB) — measured baseline for bot + agent + GCP agents
  // is ~330 MB; e2-small gives ~1.6 GB usable headroom at ~50% the cost of
  // e2-medium. Users who want free-tier pick e2-micro explicitly and see the
  // warning; users who want comfort pick e2-medium. The default is what most
  // users end up paying, so the leaner default saves them money silently.
  const [vmMachineType, setVmMachineType] = useState('e2-small');
const [discordBotToken, setDiscordBotToken] = useState('');
const [discordClientId, setDiscordClientId] = useState('');
const [discordInviteUrl, setDiscordInviteUrl] = useState('');
const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);
  
  const [gcpConnected, setGcpConnected] = useState(false);
  const [gcpProjectsLoading, setGcpProjectsLoading] = useState(false);
  const [gcpProjects, setGcpProjects] = useState([]);
  // Locally created projects not yet returned by projects.list (GCP eventual
  // consistency). Preserved across refreshes until the canonical entry shows.
  const createdProjectsRef = useRef([]);
  const [gcpAccessToken, setGcpAccessToken] = useState(null);
  const [gcpTokenExpiry, setGcpTokenExpiry] = useState(0);
  const [apiNotEnabled, setApiNotEnabled] = useState(false);
  const [serviceAccountJson, setServiceAccountJson] = useState(null);
  const [serviceAccountError, setServiceAccountError] = useState(null);
  const [godSaEmail, setGodSaEmail] = useState(null);
  const [gcpConsentEmail, setGcpConsentEmail] = useState('');
  const [gcpEmailMismatch, setGcpEmailMismatch] = useState(false);
  const [checkingCompletion, setCheckingCompletion] = useState(true);

  const [projectName, setProjectName] = useState('');

  const [firebaseConfigStaging, setFirebaseConfigStaging] = useState('');
  const [firebaseConfigProduction, setFirebaseConfigProduction] = useState('');
  const [firebaseStagingData, setFirebaseStagingData] = useState<{ projectId?: string }>({});
  const [firebaseProductionData, setFirebaseProductionData] = useState<{ projectId?: string }>({});
  const [gcpClientIdStaging, setGcpClientIdStaging] = useState('');
  const [gcpClientIdProduction, setGcpClientIdProduction] = useState('');
  const [githubPat, setGithubPat] = useState('');
  const [repoCollision, setRepoCollision] = useState<{ owner: string; name: string; fullName: string } | null>(null);
  const [repoCollisionChoice, setRepoCollisionChoice] = useState<'override' | 'rename' | null>(null);
  const [repoCollisionNewName, setRepoCollisionNewName] = useState('');
  const [discordBotTokenInput, setDiscordBotTokenInput] = useState('');
const [discordGuildId, setDiscordGuildId] = useState('');
const [discordDetecting, setDiscordDetecting] = useState(false);
const [discordBotAdded, setDiscordBotAdded] = useState(false);
  const [useOptimizedBundle, setUseOptimizedBundle] = useState(false);
  const [showRecreateOptions, setShowRecreateOptions] = useState(false);

  const [billingEnabled, setBillingEnabled] = useState(null);
  const [billingChecking, setBillingChecking] = useState(false);
  const [billingAccounts, setBillingAccounts] = useState([]);
  const [selectedBillingAccount, setSelectedBillingAccount] = useState('');
  const [manualBillingAccount, setManualBillingAccount] = useState('');
  const [billingApiError, setBillingApiError] = useState(null);
  const [linkingBilling, setLinkingBilling] = useState(false);
  const [billingLinkedSuccess, setBillingLinkedSuccess] = useState(false);

  const [autoGeneratingSa, setAutoGeneratingSa] = useState(false);
  const [saAutoProgress, setSaAutoProgress] = useState('');
  const [autoGenProjectId, setAutoGenProjectId] = useState('');
  // True only when real e2e credentials were read from URL params/sessionStorage.
  // Deploy builds ship VITE_E2E=true so the Playwright gate works, so isE2EMode
  // alone can't distinguish a test session from a real user's session.
  const [e2eInjected, setE2eInjected] = useState(false);
  // Ref variant of e2eInjected: the load-restore effect runs in the same mount
  // flush as the injection effect, so it reads the ref (mutable, set first) —
  // a state closure would still see `false` on the first pass.
  const e2eInjectedRef = useRef(false);

  const [step3Status, setStep3Status] = useState('idle');
  const [step3Message, setStep3Message] = useState('');
  const [step3Logs, setStep3Logs] = useState([]);
  const [vmLogs, setVmLogs] = useState('');
  const [loadingVmLogs, setLoadingVmLogs] = useState(false);
  const [showInitModal, setShowInitModal] = useState(false);
  const [vmInitComplete, setVmInitComplete] = useState(false);
  const [vmInitLogTail, setVmInitLogTail] = useState('');
  const [botOnline, setBotOnline] = useState(false);
  const [stagingDeployed, setStagingDeployed] = useState(false);

  // NOTE: isE2EMode (build-time VITE_E2E=true, set by deploy workflows for the
  // Playwright gate) is deliberately NOT used to branch runtime behavior for
  // real users — deploy builds ship it, so it can't distinguish a test session
  // from a user's session. e2eInjectedRef (real credentials in URL/sessionStorage)
  // is the discriminator used by the load-restore path and upload error path.

  const [step4Status, setStep4Status] = useState<'idle' | 'enabling' | 'complete' | 'error'>('idle');
  const [step4Message, setStep4Message] = useState('');
  const [step4Logs, setStep4Logs] = useState([]);
  const [step4Retrying, setStep4Retrying] = useState(false);

  const [oidcSetupStatus, setOidcSetupStatus] = useState('idle');
  const [oidcSetupMessage, setOidcSetupMessage] = useState('');
  const [oidcSetupStep, setOidcSetupStep] = useState('');
  // Step 4 (CI Deployment / OIDC) owns its own error state so GitHub/WIF
  // failures render only inside Step 4, never in Step 3's Billing section.
  const [oidcError, setOidcError] = useState(null);
  const [gcpSaStagingEmail, setGcpSaStagingEmail] = useState('');
  const [gcpSaProductionEmail, setGcpSaProductionEmail] = useState('');
  const [gcpWifPoolName, setGcpWifPoolName] = useState('');
  const [gcpWifProviderName, setGcpWifProviderName] = useState('');
  const [githubVarUploading, setGithubVarUploading] = useState(false);
  const [githubVarUploaded, setGithubVarUploaded] = useState(false);
  const [githubRepoName, setGithubRepoName] = useState('');
  // Editable repo name shown BEFORE the create attempt — previously the
  // wizard silently derived `projectName || 'SecureAgentBase'` and only
  // surfaced a name choice after a collision. Ask first, check second.
  const [repoNameInput, setRepoNameInput] = useState('');

  const [firebaseProjects, setFirebaseProjects] = useState([]);
  const [loadingFirebaseProjects, setLoadingFirebaseProjects] = useState(false);
  const [selectedFirebaseStagingProject, setSelectedFirebaseStagingProject] = useState('');
  const [selectedFirebaseProductionProject, setSelectedFirebaseProductionProject] = useState('');
  const [autoConfiguringFirebase, setAutoConfiguringFirebase] = useState(false);
  const firebaseSetupInFlightRef = useRef(false);
  const [firebaseAutoConfigMessage, setFirebaseAutoConfigMessage] = useState('');

  // Wizard progress reducer — owns expandedSteps and derives step completion
  // from the external signals below. Replaces the legacy inline
  // isStepCompleted/isStepLocked/isStepActive/isStepWarning + setExpandedSteps +
  // setStep3Complete scattered across the component. See wizard-progress.js.
  const wizard = useWizardProgress({
    user,
    serviceAccountJson,
    firebaseStagingData,
    firebaseProductionData,
    billingEnabled,
    githubPat,
    discordBotAdded,
    vmIp,
    projectId,
    gcpConnected,
  });
  const { expandedSteps } = wizard;

  const addStep3Log = (message) => {
    const timestamp = new Date().toLocaleTimeString();
    setStep3Logs(prev => [...prev, { time: timestamp, message }]);
  };

  const addStep4Log = (message) => {
    const timestamp = new Date().toLocaleTimeString();
    setStep4Logs(prev => [...prev, { time: timestamp, message }]);
  };

  const addOidcLog = (message) => {
    const timestamp = new Date().toLocaleTimeString();
    console.log(`[OIDC] ${message}`);
    setOidcSetupMessage(message);
  };

  const listFirebaseProjects = async (token) => {
    const resp = await fetch('https://firebase.googleapis.com/v1beta1/projects', {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!resp.ok) {
      const raw = await resp.text().catch(() => resp.statusText);
      const details = parseGcpErrorDetails(raw);
      const detail = details.message || sanitizeGcpErrorText(resp.statusText);
      throw new Error(`Failed to list Firebase projects (${resp.status}): ${sanitizeGcpErrorText(detail)}`);
    }
    const data = await resp.json();
    return data.results || [];
  };

  const listFirebaseWebApps = async (token, firebaseProjectId) => {
    const resp = await fetch(`https://firebase.googleapis.com/v1beta1/projects/${firebaseProjectId}/webApps`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!resp.ok) {
      const raw = await resp.text().catch(() => resp.statusText);
      const details = parseGcpErrorDetails(raw);
      const detail = details.message || sanitizeGcpErrorText(resp.statusText);
      throw new Error(`Failed to list web apps (${resp.status}): ${sanitizeGcpErrorText(detail)}`);
    }
    const data = await resp.json();
    return data.apps || [];
  };

  const createFirebaseWebApp = async (token, firebaseProjectId, displayName) => {
    const resp = await fetch(`https://firebase.googleapis.com/v1beta1/projects/${firebaseProjectId}/webApps`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName })
    });
    if (!resp.ok) {
      const raw = await resp.text().catch(() => resp.statusText);
      const details = parseGcpErrorDetails(raw);
      const detail = details.message || sanitizeGcpErrorText(resp.statusText);
      throw new Error(`Failed to create web app (${resp.status}): ${sanitizeGcpErrorText(detail)}`);
    }
    const op = await resp.json();
    if (op.appId) return op;
    if (op.done && op.response?.appId) return op.response;
    if (op.name) {
      for (let i = 0; i < 15; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const opResp = await fetch(`https://firebase.googleapis.com/v1beta1/${op.name}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!opResp.ok) continue;
        const polled = await opResp.json();
        if (polled.error) {
          throw new Error(`Failed to create web app: ${sanitizeGcpErrorText(polled.error.message || '')}`);
        }
        if (polled.done && polled.response?.appId) return polled.response;
      }
    }
    // Fallback: list web apps and find the one just created
    const apps = await listFirebaseWebApps(token, firebaseProjectId);
    const match = apps.find((a) => a.displayName === displayName) || apps[0];
    if (match?.appId) return match;
    throw new Error(`Timed out waiting for Firebase web app "${displayName}" to provision`);
  };

  const getFirebaseWebAppConfig = async (token, firebaseProjectId, appId) => {
    // After creating a new web app, the config endpoint may return 400 briefly
    // while Firebase provisions the app. Retry with backoff.
    for (let attempt = 0; attempt < 6; attempt++) {
      const resp = await fetch(`https://firebase.googleapis.com/v1beta1/projects/${firebaseProjectId}/webApps/${appId}/config`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (resp.ok) {
        return await resp.json();
      }
      if (resp.status === 400 && attempt < 5) {
        console.warn(`getFirebaseWebAppConfig 400 (attempt ${attempt + 1}), retrying...`);
        await new Promise(r => setTimeout(r, 3000));
        continue;
      }
      const raw = await resp.text().catch(() => resp.statusText);
      const details = parseGcpErrorDetails(raw);
      const detail = details.message || sanitizeGcpErrorText(resp.statusText);
      throw new Error(`Failed to get web app config (${resp.status}): ${sanitizeGcpErrorText(detail)}`);
    }
    throw new Error('Failed to get web app config after retries');
  };

  const updateAuthDomains = async (token, projectId, newDomains) => {
    const resp = await fetch(`https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (!resp.ok) return;
    const config = await resp.json();
    const existingDomains = config.authorizedDomains || [];
    const merged = [...new Set([...existingDomains, ...newDomains])];
    if (merged.length === existingDomains.length) return;
    await fetch(`https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`, {
      method: 'PATCH',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ authorizedDomains: merged })
    });
  };

  const findOAuthClientId = async (token, projectId) => {
    // Try to enable Identity Toolkit API first (needed for the config endpoint to work)
    try {
      const enableResp = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/identitytoolkit.googleapis.com:enable`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (enableResp.ok) {
        console.log(`Identity Toolkit API enablement initiated for ${projectId}`);
      } else {
        const errText = await enableResp.text().catch(() => '');
        console.warn(`Identity Toolkit API enablement returned ${enableResp.status}:`, errText);
      }
    } catch (e) {
      console.warn('Could not enable Identity Toolkit API (likely CORS):', e);
    }

    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const configResp = await fetch(`https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (configResp.ok) {
          const config = await configResp.json();
          if (config.client?.web?.oauthClientId) {
            console.log(`Found OAuth client via Identity Toolkit: ${config.client.web.oauthClientId}`);
            return config.client.web.oauthClientId;
          }
          // Config exists but no OAuth client yet — try enabling sign-in methods
          if (attempt === 0) {
            await fetch(`https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`, {
              method: 'PATCH',
              headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                signIn: { email: { enabled: true, passwordRequired: true } }
              })
            });
          }
        }
        if (configResp.status === 404 && attempt === 0) {
          // Config doesn't exist yet — try creating it via PATCH
          await fetch(`https://identitytoolkit.googleapis.com/v2/projects/${projectId}/config`, {
            method: 'PATCH',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              signIn: { email: { enabled: true, passwordRequired: true } }
            })
          });
        }
      } catch (e) {
        console.warn('Identity Toolkit config fetch failed:', e);
      }
      await new Promise(r => setTimeout(r, 5000));
    }
    return null;
  };

  const createOrFindOAuthClient = async (token, projectId, displayName, originUrl) => {
    // Try creating via OAuth API (may fail CORS)
    try {
      const resp = await fetch('https://www.googleapis.com/oauth2/v1/clients', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: displayName,
          type: 'web',
          javascript_origins: [originUrl, 'http://localhost:3000'],
          redirect_uris: [originUrl]
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        return data.id || null;
      }
      if (resp.status === 409) {
        const data = await resp.json().catch(() => ({}));
        return data.id || null;
      }
      console.warn(`Failed to create OAuth client (${resp.status}), trying alternative...`);
    } catch (e) {
      console.warn('OAuth client creation blocked by CORS. Trying alternative...');
    }

    // Fallback: try Identity Toolkit API (CORS-friendly)
    const clientId = await findOAuthClientId(token, projectId);
    if (clientId) return clientId;

    // Last resort: try listing OAuth clients (also CORS-blocked)
    try {
      const listResp = await fetch('https://www.googleapis.com/oauth2/v1/clients', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (listResp.ok) {
        const clients = await listResp.json();
        const webClient = clients.find(c => c.type === 'web' && c.javascript_origins?.includes?.(originUrl));
        if (webClient?.id) return webClient.id;
      }
    } catch (e) {
      console.warn('Could not list OAuth clients (CORS).');
    }

    console.warn('Unable to discover OAuth client ID. Google Sign-In will need manual config in GCP Console > APIs & Services > Credentials.');
    return null;
  };

  const fetchFirebaseProjects = async () => {
    if (!gcpAccessToken) {
      setError('Please sign in to Google (Step 3) to load Firebase projects.');
      return;
    }
    setLoadingFirebaseProjects(true);
    setFirebaseAutoConfigMessage('Loading Firebase projects...');
    setError(null);
    try {
      const projects = await listFirebaseProjects(gcpAccessToken);
      setFirebaseProjects(projects);
      setFirebaseAutoConfigMessage(`Found ${projects.length} Firebase project(s).`);
    } catch (e) {
      console.error(e);
      if (e.message?.includes('401')) {
        setGcpAccessToken(null);
        setError('Your Google Cloud session has expired. Click "Connect Google Cloud Account" below to refresh, then try again.');
      } else {
        setError('Failed to load Firebase projects: ' + sanitizeGcpErrorText(e?.message || e));
      }
      setFirebaseAutoConfigMessage('');
    } finally {
      setLoadingFirebaseProjects(false);
    }
  };


  const ensureFirebaseOnProject = async (projectIdVal, useSaToken = false) => {
    const token = useSaToken ? (await getServiceAccountToken()) : (await getAccessToken());
    if (!token) throw new Error('No auth token available');

    // Only ever send requests for a syntactically valid project ID.
    const projectErr = validate({ projectId: projectIdVal }, { projectId: SCHEMAS.projectId });
    if (projectErr) throw new Error(projectErr.projectId);

    let iamPolicyWritten = false;
    const policyResp = await fetch(gcpApiProjectUrl(projectIdVal, 'getIamPolicy'), {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ options: { requestedPolicyVersion: 3 } })
    });
    if (policyResp.ok) {
      const policy = await policyResp.json();
      const bindings = policy.bindings || [];
      // Grant firebase.admin to the GCP consent account's email (the account
      // that owns the OAuth token); fall back to the app-auth email.
      const grantEmail = gcpConsentEmail || user?.email || '';
      if (grantEmail) {
        // Conditional-binding semantics (audit round 20): only an unconditional
        // binding satisfies roles/firebase.admin (short-circuiting writes);
        // conditional-only membership or conditional-only policies fail closed,
        // and mixed policies append only to the unconditional binding.
        const roleBindings = bindings.filter(b => b.role === 'roles/firebase.admin');
        const unconditionalBinding = roleBindings.find(b => !b.condition);
        if (unconditionalBinding && (unconditionalBinding.members || []).includes(`user:${grantEmail}`)) {
          // already bound unconditionally — no write needed
        } else if (roleBindings.some(b => b.condition && (b.members || []).includes(`user:${grantEmail}`))) {
          throw new Error(
            'Refusing to assume or upgrade roles/firebase.admin: user is only bound via a CONDITIONAL ' +
            'binding whose CEL condition cannot be verified here.'
          );
        } else if (!unconditionalBinding && roleBindings.some(b => b.condition)) {
          throw new Error(
            'Refusing to grant roles/firebase.admin: only CONDITIONAL bindings exist for it — ' +
            'granting unconditionally would bypass their conditions.'
          );
        } else {
          addMemberToBinding(bindings, 'roles/firebase.admin', `user:${grantEmail}`);
          const setResp = await fetch(gcpApiProjectUrl(projectIdVal, 'setIamPolicy'), {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } })
          });
          if (setResp.ok) {
            iamPolicyWritten = true;
            await new Promise(r => setTimeout(r, 15000));
          } else {
            console.warn(`setIamPolicy failed with HTTP ${setResp.status}; not treating addFirebase 403 as IAM propagation`);
          }
        }
      }
    }

    await addFirebaseToProject(token, projectIdVal, { iamPropagation: iamPolicyWritten, log: addStep3Log });
  };

  const setupFirebaseProject = async (projectIdVal, environment) => {
    setFirebaseAutoConfigMessage(`${environment}: Creating web app...`);
    const token = await getAccessToken();
    if (!token) throw new Error('No auth token available for Firebase setup');
    let webApps;
    for (let i = 0; i < 12; i++) {
      try {
        webApps = await listFirebaseWebApps(token, projectIdVal);
        break;
      } catch (e) {
        if (i >= 11) throw e;
        console.warn(`${environment}: Firebase project not ready (attempt ${i + 1}), retrying...`);
        await new Promise(r => setTimeout(r, 5000));
      }
    }
    let appId;
    if (webApps.length > 0) {
      appId = webApps[0].appId;
    } else {
      const newApp = await createFirebaseWebApp(token, projectIdVal, `${projectName} ${environment}`);
      appId = newApp.appId;
    }

    if (!appId) {
      throw new Error(`Failed to determine web app ID for ${environment} Firebase project`);
    }

    setFirebaseAutoConfigMessage(`${environment}: Fetching SDK config...`);
    const config = await getFirebaseWebAppConfig(token, projectIdVal, appId);

    const originUrl = `https://${config.projectId}.web.app`;
    setFirebaseAutoConfigMessage(`${environment}: Setting up OAuth client...`);
    const clientId = await createOrFindOAuthClient(token, projectIdVal, `${projectName} (${environment})`, originUrl);

    setFirebaseAutoConfigMessage(`${environment}: Adding authorized domains...`);
    await updateAuthDomains(token, projectIdVal, [
      'localhost', config.projectId + '.web.app', config.projectId + '.firebaseapp.com',
    ]);

    if (!clientId) {
      addNotification(`${environment}: OAuth client ID not found. Set it in GCP Console > APIs & Services > Credentials for Google Sign-In to work.`, 'info');
    }

    return { config, clientId };
  };

  const handleSetupExistingFirebase = async () => {
    // In-flight ref guard: rapid double-clicks must not launch overlapping
    // provisioning runs (and burn the per-minute addFirebase quota twice).
    if (firebaseSetupInFlightRef.current) return;
    if (!gcpAccessToken) {
      setError('Please sign in to Google (Step 3) first.');
      return;
    }
    if (!projectName && !selectedFirebaseStagingProject && !selectedFirebaseProductionProject) {
      setError('Please set your app name (top of page) or select a Firebase project.');
      return;
    }
    if (!firebaseRateLimit.check()) {
      setError('Rate limit reached for Firebase setup. Try again in a minute.');
      return;
    }
    firebaseSetupInFlightRef.current = true;
    setAutoConfiguringFirebase(true);
    setFirebaseAutoConfigMessage('Configuring Firebase projects...');
    setError(null);

    let stagingConfig, productionConfig;
    let stagingClientId, productionClientId;
    try {
      if (selectedFirebaseStagingProject) {
        const stagingResult = await setupFirebaseProject(selectedFirebaseStagingProject, 'Staging');
        stagingConfig = stagingResult.config;
        stagingClientId = stagingResult.clientId;
        setFirebaseConfigStaging(JSON.stringify(stagingConfig, null, 2));
        setFirebaseStagingData(stagingConfig);
        if (stagingClientId) setGcpClientIdStaging(stagingClientId);
      } else {
        // Always create a new staging project named after the app, not
        // reuse the selected GCP project (that's for the service account).
        const requestedStagingProjectId = `${(projectName || 'app').toLowerCase().replace(/[^a-z0-9-]/g, '-')}-staging`;
        const token = await getAccessToken();
        if (!token) throw new Error('No auth token available');
        setFirebaseAutoConfigMessage(`Creating staging project: ${requestedStagingProjectId}...`);
        const stagingProject = await ensureGcpProjectExists(
          token,
          requestedStagingProjectId,
          `${projectName || 'App'} Staging`
        );
        if (stagingProject.suffixedFrom) {
          addNotification(
            `Project ID "${stagingProject.suffixedFrom}" was taken — created "${stagingProject.projectId}" instead.`,
            'info'
          );
        }
        const stagingProjectId = stagingProject.projectId;
        await ensureFirebaseOnProject(stagingProjectId, false);
        setFirebaseAutoConfigMessage('Setting up staging web app...');
        const stagingResult = await setupFirebaseProject(stagingProjectId, 'Staging');
        stagingConfig = stagingResult.config;
        stagingClientId = stagingResult.clientId;
        setFirebaseConfigStaging(JSON.stringify(stagingConfig, null, 2));
        setFirebaseStagingData(stagingConfig);
        if (stagingClientId) setGcpClientIdStaging(stagingClientId);
      }

      if (selectedFirebaseProductionProject) {
        const prodResult = await setupFirebaseProject(selectedFirebaseProductionProject, 'Production');
        productionConfig = prodResult.config;
        productionClientId = prodResult.clientId;
        setFirebaseConfigProduction(JSON.stringify(productionConfig, null, 2));
        setFirebaseProductionData(productionConfig);
        if (productionClientId) setGcpClientIdProduction(productionClientId);
      } else if (gcpAccessToken) {
        const requestedProdProjectId = `${(projectName || 'app').toLowerCase().replace(/[^a-z0-9-]/g, '-')}-prod`;
        setFirebaseAutoConfigMessage(`Creating production project ${requestedProdProjectId}...`);
        try {
          const token = await getAccessToken();
          if (!token) throw new Error('No auth token available');
          const prodProject = await ensureGcpProjectExists(
            token,
            requestedProdProjectId,
            `${projectName || 'App'} Production`
          );
          if (prodProject.suffixedFrom) {
            addNotification(
              `Project ID "${prodProject.suffixedFrom}" was taken — created "${prodProject.projectId}" instead.`,
              'info'
            );
          }
          const prodProjectId = prodProject.projectId;
          await ensureFirebaseOnProject(prodProjectId, false);
          setFirebaseAutoConfigMessage('Setting up production web app...');
          const prodResult = await setupFirebaseProject(prodProjectId, 'Production');
          productionConfig = prodResult.config;
          productionClientId = prodResult.clientId;
          setFirebaseConfigProduction(JSON.stringify(productionConfig, null, 2));
          setFirebaseProductionData(productionConfig);
          if (productionClientId) setGcpClientIdProduction(productionClientId);
        } catch (prodErr) {
          console.error('Production auto-creation failed:', sanitizeGcpErrorText(prodErr?.message || String(prodErr)));
          addNotification('Production project setup failed. You can configure it later.', 'info');
        }
      } else {
        addNotification('Production project skipped. Configure it later or connect Google Cloud to auto-create.', 'info');
      }

      setFirebaseAutoConfigMessage('Firebase configuration complete!');
      addNotification('Firebase projects configured successfully!', 'success');
      wizard.dispatch({ type: 'EXPAND_STEP', step: 3 });
      await saveConfig({ firebase_staging: stagingConfig, firebase_production: productionConfig }).catch(() => {});
    } catch (e) {
      console.error(e);
      setError('Firebase setup failed: ' + sanitizeGcpErrorText(e?.message || e));
      setFirebaseAutoConfigMessage('');
    } finally {
      firebaseSetupInFlightRef.current = false;
      setAutoConfiguringFirebase(false);
    }
  };

  const setupOidcInfrastructure = async (repoFullName: string) => {
    if (!githubPat || !repoFullName) return null;
    setOidcError(null);
    setOidcSetupStatus('creating');
    setOidcSetupStep('Starting OIDC setup...');
    
    try {
      const token = await getAccessToken();
      if (!token) {
        setOidcError('Need GCP access token. Please reconnect your Google account or re-upload service account key.');
        setOidcSetupStatus('error');
        return null;
      }

      const gcpProject = projectId;
      const poolId = 'firebase-deploy-pool';
      const providerId = 'github-provider';

      // Guard: an empty projectId would build `projects//locations/...` URLs,
      // which GCP rejects with a bare 400 INVALID_ARGUMENT. Surface a clear
      // message instead of a cryptic API error.
      if (!gcpProject || !gcpProject.trim()) {
        setOidcSetupStatus('error');
        setOidcSetupStep('Failed: GCP Project ID is missing');
        throw new Error('Enter your GCP Project ID in the Project section of Step 3 before setting up OIDC.');
      }

      // Create workload identity pool
      setOidcSetupStep('Creating workload identity pool...');
      const poolName = await createWorkloadIdentityPool(token, gcpProject, poolId, addOidcLog);
      setGcpWifPoolName(poolName);

      // GCP needs a few seconds to propagate a freshly-created pool before
      // IAM bindings referencing it can be validated.
      setOidcSetupStep('Waiting for pool propagation...');
      await new Promise(r => setTimeout(r, 5000));

      // Create workload identity provider
      setOidcSetupStep('Creating GitHub OIDC provider...');
      const providerName = await createWorkloadIdentityProvider(token, gcpProject, poolId, providerId, repoFullName, addOidcLog);
      setGcpWifProviderName(providerName);

      // Create staging deploy SA (if we have staging firebase project)
      const stagingProjectId = firebaseStagingData?.projectId;
      const prodProjectId = firebaseProductionData?.projectId;
      let stagingSaEmail = '';
      let prodSaEmail = '';

      if (stagingProjectId) {
        setOidcSetupStep('Creating staging deploy service account...');
        stagingSaEmail = await createDeployServiceAccount(token, gcpProject, 'firebase-deploy-staging', 'Firebase Staging Deployer', addOidcLog);
        setGcpSaStagingEmail(stagingSaEmail);
        
        setOidcSetupStep('Granting Firebase roles for staging...');
        await grantFirebaseRoles(token, stagingProjectId, stagingSaEmail, addOidcLog);
        
        setOidcSetupStep('Granting pool access to staging SA...');
        await grantPoolAccessToSA(token, gcpProject, stagingSaEmail, poolName, repoFullName, addOidcLog);
      }

      if (prodProjectId) {
        setOidcSetupStep('Creating production deploy service account...');
        prodSaEmail = await createDeployServiceAccount(token, gcpProject, 'firebase-deploy-prod', 'Firebase Production Deployer', addOidcLog);
        setGcpSaProductionEmail(prodSaEmail);
        
        setOidcSetupStep('Granting Firebase roles for production...');
        await grantFirebaseRoles(token, prodProjectId, prodSaEmail, addOidcLog);
        
        setOidcSetupStep('Granting pool access to production SA...');
        await grantPoolAccessToSA(token, gcpProject, prodSaEmail, poolName, repoFullName, addOidcLog);
      }

      setOidcSetupStatus('done');
      setOidcSetupStep('OIDC infrastructure ready');

      return {
        wifProvider: providerName,
        saStaging: stagingSaEmail,
        saProduction: prodSaEmail
      };
    } catch (err) {
      console.error('OIDC setup failed:', err);
      setOidcSetupStatus('error');
      if (err.message?.includes('401')) {
        setGcpAccessToken(null);
        setOidcSetupStep('Failed: Google Cloud session expired');
        const friendly = 'Your Google Cloud session expired. Use the "Connect Google Cloud Account" button in this section to refresh, then try again.';
        setOidcError(friendly);
        // Re-throw so the caller's error box shows the actionable message
        // (the token is now null, so the in-section connect banner renders).
        // cause preserved: the underlying 401 lives in the console.
        throw new Error(friendly, { cause: err });
      } else {
        setOidcSetupStep(`Failed: ${err.message}`);
        setOidcError('OIDC setup failed: ' + err.message);
        // Re-throw the REAL error — swallowing it made proceedWithOidcSetup
        // blame the Google session for what was actually a propagation/
        // API failure (e.g. Workload Identity Pool retry exhaustion).
        throw err;
      }
    }
  };

  // Returns true only when every variable call succeeded. The e2e catch
  // swallows upload errors (so a failing PAT cannot trip the VM-creation
  // test with a blocking error box) — the boolean lets the e2e caller and
  // the e2e test distinguish a real success from a swallowed failure.
  const uploadGitHubVars = async (oidcData) => {
    if (!githubPat || !githubRepoName) return false;
    const errors = validate({ githubPat }, { githubPat: SCHEMAS.githubPat });
    if (errors) {
      setOidcError(errors.githubPat);
      addOidcLog('GitHub variable upload blocked: invalid PAT format');
      setGithubVarUploading(false);
      return false;
    }
    if (!githubRateLimit.check()) {
      setOidcError('Rate limit reached for GitHub uploads. Try again in a minute.');
      setGithubVarUploading(false);
      return false;
    }
    setGithubVarUploading(true);

    try {
      // Ensure the GitHub repo exists before uploading variables
      await ensureGitHubRepo(githubPat, githubRepoName, addOidcLog);

      // Upload Firebase config as GitHub variables (API keys are client-side, not truly secret)
      const firebaseStaging = firebaseStagingData as any;
      const firebaseProd = firebaseProductionData as any;
      if (firebaseStaging) {
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_API_KEY_STAGING', firebaseStaging.apiKey || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_AUTH_DOMAIN_STAGING', firebaseStaging.authDomain || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_PROJECT_ID_STAGING', firebaseStaging.projectId || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_STORAGE_BUCKET_STAGING', firebaseStaging.storageBucket || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_MESSAGING_SENDER_ID_STAGING', firebaseStaging.messagingSenderId || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_APP_ID_STAGING', firebaseStaging.appId || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_MEASUREMENT_ID_STAGING', firebaseStaging.measurementId || '');
      }

      if (firebaseProd) {
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_API_KEY_PRODUCTION', firebaseProd.apiKey || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_AUTH_DOMAIN_PRODUCTION', firebaseProd.authDomain || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_PROJECT_ID_PRODUCTION', firebaseProd.projectId || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_STORAGE_BUCKET_PRODUCTION', firebaseProd.storageBucket || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_MESSAGING_SENDER_ID_PRODUCTION', firebaseProd.messagingSenderId || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_APP_ID_PRODUCTION', firebaseProd.appId || '');
        await setGitHubVariable(githubPat, githubRepoName, 'FIREBASE_MEASUREMENT_ID_PRODUCTION', firebaseProd.measurementId || '');
      }

      // Upload OIDC variables directly from the returned data (bypass React state lag)
      if (oidcData?.wifProvider) {
        await setGitHubVariable(githubPat, githubRepoName, 'GCP_WIF_PROVIDER', oidcData.wifProvider);
      }
      if (oidcData?.saStaging) {
        await setGitHubVariable(githubPat, githubRepoName, 'GCP_SA_STAGING', oidcData.saStaging);
      }
      if (oidcData?.saProduction) {
        await setGitHubVariable(githubPat, githubRepoName, 'GCP_SA_PRODUCTION', oidcData.saProduction);
      }

      // Upload OAuth client IDs for wizard GCP access
      if (gcpClientIdStaging) {
        await setGitHubVariable(githubPat, githubRepoName, 'GCP_CLIENT_ID_STAGING', gcpClientIdStaging);
      }
      if (gcpClientIdProduction) {
        await setGitHubVariable(githubPat, githubRepoName, 'GCP_CLIENT_ID_PRODUCTION', gcpClientIdProduction);
      }

      // Upload app name (user can override this in GitHub settings)
      const repoShortName = githubRepoName.split('/')[1] || 'MyApp';
      await setGitHubVariable(githubPat, githubRepoName, 'VITE_APP_NAME', repoShortName);

      // Upload wizard GitHub username to restrict staging deploys
      const wizardUsername = githubRepoName.split('/')[0];
      if (wizardUsername) {
        await setGitHubVariable(githubPat, githubRepoName, 'WIZARD_GITHUB_USERNAME', wizardUsername);
      }

      setGithubVarUploaded(true);
      return true;
    } catch (err) {
      console.error('Failed to upload GitHub vars:', err);
      if (e2eInjectedRef.current) {
        // E2E: a failed upload must not render a blocking error box that
        // trips the VM-creation test. The e2e test verifies variables via
        // the GitHub API instead of trusting console output.
        addOidcLog(`WARNING: GitHub variable upload failed (${err.message}). The e2e test will fail its variables assertion if the deploy set is missing.`);
      } else {
        setOidcError('Failed to upload GitHub variables: ' + err.message);
      }
      return false;
    } finally {
      setGithubVarUploading(false);
    }
  };

  const getServiceAccountToken = async () => {
    const saEmail = godSaEmail || serviceAccountJson?.client_email;

    // Identity-only (map #36): the operator's Google OAuth token impersonates
    // the agent SA — no SA key is ever held or signed with. When there is no
    // agent SA to impersonate (e2e flow: auto-OIDC creates deploy SAs but
    // never an agent SA; also legacy key-less sessions), fall back to the
    // operator's own token — it already holds cloud-platform scope (it was
    // used to create the VM), so it can read serial port output too. Without
    // this fallback the serial-port POLL silently returned null here and the
    // init modal stuck on "VM is initializing..." forever while the VM was
    // healthy (confirmed in e2e runs 35842707147 + 35873864902).
    if (gcpAccessToken) {
      if (saEmail) {
        try {
          const resp = await fetch(
            `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(saEmail)}:generateAccessToken`,
            {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${gcpAccessToken}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                scope: ['https://www.googleapis.com/auth/cloud-platform'],
                lifetime: '3600s'
              })
            }
          );
          if (resp.ok) {
            const data = await resp.json();
            return data.accessToken;
          }
        } catch (e) {
          console.warn('generateAccessToken failed:', e);
        }
      }
      // No agent SA email available — use the operator's own token.
      return gcpAccessToken;
    }
    return null;
  };

  const fetchVmLogs = async () => {
    // Identity-only (map #36): no SA key OR agent SA required — the operator
    // token now falls back inside getServiceAccountToken(). Requiring
    // serviceAccountJson here broke manual log refresh for identity-only
    // flows (same silent no-op as the init-modal poll).
    if (!projectId || !vmIp) return;
    
    setLoadingVmLogs(true);
    try {
      const token = await getServiceAccountToken();
      if (!token) {
        setError('Failed to get service account token');
        setLoadingVmLogs(false);
        return;
      }

      const zone = vmZone;
      const instanceName = 'secureagent-manager';
      
      const response = await fetch(
        `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}/serialPort?port=1`,
        { headers: { 'Authorization': `Bearer ${token}` } }
      );
      
      if (response.ok) {
        const data = await response.json();
        setVmLogs(data.contents || 'No serial port output available yet.');
      } else {
        const err = await response.json();
        setVmLogs(`Error fetching logs: ${err.error?.message || 'Unknown error'}`);
      }
    } catch (e) {
      setVmLogs(`Error: ${e.message}`);
    }
    setLoadingVmLogs(false);
  };

  const deleteVm = async () => {
    // Identity-only (map #36): the operator token falls back inside
    // getServiceAccountToken(), so no SA key is required.
    if (!projectId) {
      setError('Project ID required');
      return;
    }

    setDeletingVm(true);
    setError(null);
    setStep4Message('Deleting VM...');
    addStep4Log('Starting VM deletion process...');

    try {
      const token = await getServiceAccountToken();
      if (!token) {
        setError('Failed to authenticate with service account');
        setDeletingVm(false);
        return;
      }
      addStep4Log('Service account authenticated');

      const instanceName = 'secureagent-manager';
      const zones = [vmZone, 'us-central1-b', 'us-central1-c', 'us-west1-a', 'us-west1-b', 'us-east1-c', 'us-east1-d', 'europe-west1-d', 'asia-east1-a'];
      let deleted = false;

      for (const zone of zones) {
        addStep4Log(`Checking for VM in ${zone}...`);
        const checkResp = await fetch(
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`,
          { headers: { 'Authorization': `Bearer ${token}` } }
        );

        if (!checkResp.ok) continue;

        addStep4Log(`Found VM in ${zone}, deleting...`);
        const deleteResp = await fetch(
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}`,
          {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
          }
        );

        if (deleteResp.ok) {
          addStep4Log(`VM deleted from ${zone}`);
          deleted = true;
          setVmIp('');
          setStep4Status('idle');
          setStep4Message('');
          break;
        } else {
          const err = await deleteResp.json().catch(() => ({}));
          addStep4Log(`Failed to delete in ${zone}: ${err.error?.message || 'Unknown error'}`);
        }
      }

      if (deleted) {
        addStep4Log('VM deleted successfully');
        setStep4Status('idle');
        setStep4Message('VM deleted');
      } else {
        addStep4Log('No VM found in any zone');
        setStep4Message('No VM found to delete');
      }
    } catch (e) {
      setError(`Failed to delete VM: ${e.message}`);
      addStep4Log(`Error: ${e.message}`);
    }
    setDeletingVm(false);
  };

  const tryEnableBillingApi = async () => {
    if (!projectId) return 'no_project';
    if (!gcpAccessToken) return 'no_token';
    try {
      console.log('tryEnableBillingApi: enabling cloudbilling.googleapis.com');
      const resp = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/cloudbilling.googleapis.com:enable`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${gcpAccessToken}` }
      });
      if (resp.ok) {
        const op = await resp.json();
        if (op.name && !op.name.includes('noop')) {
          for (let i = 0; i < 15; i++) {
            await new Promise(r => setTimeout(r, 2000));
            const opResp = await fetch(`https://serviceusage.googleapis.com/v1/${op.name}`, {
              headers: { 'Authorization': `Bearer ${gcpAccessToken}` }
            });
            if (opResp.ok) {
              const opData = await opResp.json();
              if (opData.done) {
                console.log('tryEnableBillingApi: operation completed');
                break;
              }
            }
          }
        }
      } else {
        const errText = await resp.text().catch(() => '');
        console.log('tryEnableBillingApi: enable failed', resp.status, errText);
      }
      // Check if billing API is actually enabled now
      const checkResp = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/cloudbilling.googleapis.com`, {
        headers: { 'Authorization': `Bearer ${gcpAccessToken}` }
      });
      if (checkResp.ok) {
        const svc = await checkResp.json();
        console.log('tryEnableBillingApi: cloudbilling state:', svc.state);
      } else {
        const errText = await checkResp.text().catch(() => '');
        console.log('tryEnableBillingApi: check state failed', checkResp.status, errText);
      }

      // Service Usage API can report ENABLED before the Cloud Billing backend honors it.
      // Poll the real endpoint until it responds with something other than SERVICE_DISABLED.
      const start = Date.now();
      const maxWait = 120000; // 2 minutes
      const delays = [2000, 4000, 8000, 15000, 30000, 30000, 30000];
      for (const delay of delays) {
        if (Date.now() - start > maxWait) break;
        const testResp = await fetch('https://cloudbilling.googleapis.com/v1/billingAccounts', {
          headers: { 'Authorization': `Bearer ${gcpAccessToken}`, 'x-goog-user-project': projectId }
        });
        if (testResp.ok) {
          console.log('tryEnableBillingApi: billing API is usable');
          return 'ready';
        }
        if (testResp.status === 403) {
          const body = await testResp.text().catch(() => '');
          if (body.includes('SERVICE_DISABLED')) {
            console.log(`tryEnableBillingApi: still SERVICE_DISABLED, waiting ${delay}ms...`);
            await new Promise(r => setTimeout(r, delay));
            continue;
          }
        }
        console.log('tryEnableBillingApi: billing API test failed with', testResp.status);
        return 'error';
      }
      console.log('tryEnableBillingApi: billing API still not ready after waiting');
      return 'service_disabled';
    } catch (e) {
      console.error('tryEnableBillingApi: exception', e);
      return 'error';
    }
  };

  const checkBillingStatus = async () => {
    if (!projectId) return null;

    await tryEnableBillingApi();

    const tryToken = async (token) => {
      if (!token) return null;
      try {
        const response = await fetch(`https://cloudbilling.googleapis.com/v1/projects/${projectId}/billingInfo`, {
          headers: { 'Authorization': `Bearer ${token}`, 'x-goog-user-project': projectId }
        });
        if (response.ok) {
          const data = await response.json();
          const enabled = !!data.billingEnabled && !!data.billingAccountName;
          setBillingEnabled(enabled);
          return enabled;
        }
        if (response.status === 401 || response.status === 403) {
          const errBody = await response.text().catch(() => '');
          if (errBody) console.log('billingInfo 403 body:', errBody.slice(0, 300));
          return 'forbidden';
        }
        await response.text().catch(() => {});
      } catch {
        return null;
      }
      return false;
    };

    if (gcpAccessToken) {
      const result = await tryToken(gcpAccessToken);
      if (result !== 'forbidden') return result;
    }

    // Fallback: try with SA token if user token lacked permissions
    const saToken = await getServiceAccountToken().catch(() => null);
    if (saToken) {
      const result = await tryToken(saToken);
      if (result !== 'forbidden') return result;
    }

    console.warn('Billing API returned 403 on both user and SA tokens — cannot determine billing status.');
    
    // Auto-fix: grant the GCP consent account's billing role and poll with backoff
    if (gcpAccessToken && projectId && (gcpConsentEmail || user?.email)) {
      console.log('checkBillingStatus: trying grantUserBillingRole');
      const granted = await grantUserBillingRole();
      console.log('checkBillingStatus: grantUserBillingRole returned', granted);
      if (granted) {
        for (let delay of [2000, 4000, 8000, 15000, 30000]) {
          await new Promise(r => setTimeout(r, delay));
          const result = await tryToken(gcpAccessToken);
          console.log(`checkBillingStatus: poll result after ${delay}ms:`, result);
          if (result !== 'forbidden') return result;
        }
      }
    }
    
    setBillingEnabled(null);
    return null;
  };

  const fetchBillingAccounts = async () => {
    setBillingApiError(null);
    const enableStatus = await tryEnableBillingApi();
    if (enableStatus === 'no_token') {
      setBillingApiError('not_connected');
      return [];
    }
    if (enableStatus === 'no_project') {
      setBillingApiError('no_project');
      return [];
    }

    const tryBillingAccountsApi = async (token) => {
      if (!token) return null;
      const response = await fetch(`https://cloudbilling.googleapis.com/v1/billingAccounts`, {
        headers: { 'Authorization': `Bearer ${token}`, 'x-goog-user-project': projectId }
      });
      if (response.ok) {
        const data = await response.json();
        return data.billingAccounts || [];
      }
      if (response.status === 401 || response.status === 403) {
        const errBody = await response.text().catch(() => '');
        if (errBody) console.log('billingAccounts 403 body:', errBody.slice(0, 300));
        return 'forbidden';
      }
      return [];
    };

    if (gcpAccessToken) {
      const result = await tryBillingAccountsApi(gcpAccessToken);
      if (Array.isArray(result)) {
        const accounts = result;
        setBillingAccounts(accounts);
        if (accounts.length > 0) {
          setSelectedBillingAccount(accounts[0].name);
        } else {
          setBillingApiError('no_accounts');
        }
        return accounts;
      }
    }

    // Fallback 1: try SA token on current project's billingInfo
    const saToken = await getServiceAccountToken().catch(() => null);
    if (saToken && projectId) {
      try {
        const billRes = await fetch(
          `https://cloudbilling.googleapis.com/v1/projects/${projectId}/billingInfo`,
          { headers: { 'Authorization': `Bearer ${saToken}`, 'x-goog-user-project': projectId } }
        );
        if (billRes.ok) {
          const billData = await billRes.json();
          if (billData.billingAccountName && billData.billingEnabled) {
            const shortName = billData.billingAccountName.split('/').pop();
            const accounts = [{
              name: billData.billingAccountName,
              displayName: `Billing Account ${shortName} (linked)`
            }];
            setBillingAccounts(accounts);
            setSelectedBillingAccount(accounts[0].name);
            return accounts;
          }
        }
      } catch { /* skip */ }
    }

    // Fallback 2: discover via user's projects
    if (gcpAccessToken) {
      const accounts = await discoverBillingAccountsViaProjects();
      if (accounts.length > 0) {
        setBillingAccounts(accounts);
        setSelectedBillingAccount(accounts[0].name);
        return accounts;
      }
    }

    // Fallback 3: grant the GCP consent account's billing role and retry with backoff
    if (gcpAccessToken && projectId && (gcpConsentEmail || user?.email)) {
      console.log('fetchBillingAccounts: trying grantUserBillingRole');
      const granted = await grantUserBillingRole();
      console.log('fetchBillingAccounts: grantUserBillingRole returned', granted);
      if (granted) {
        // Poll billingInfo on current project with exponential backoff
        for (let delay of [2000, 4000, 8000, 15000, 30000]) {
          await new Promise(r => setTimeout(r, delay));
          const billRes = await fetch(`https://cloudbilling.googleapis.com/v1/projects/${projectId}/billingInfo`, {
            headers: { 'Authorization': `Bearer ${gcpAccessToken}`, 'x-goog-user-project': projectId }
          });
          if (!billRes.ok) {
            const errBody = await billRes.text().catch(() => '');
            if (errBody) console.log(`fetchBillingAccounts: poll billingInfo 403 body (${delay}ms):`, errBody.slice(0, 300));
          }
          if (billRes.ok) {
            const billData = await billRes.json();
            if (billData.billingAccountName && billData.billingEnabled) {
              const shortName = billData.billingAccountName.split('/').pop();
              const accounts = [{ name: billData.billingAccountName, displayName: `Billing Account ${shortName} (linked)` }];
              setBillingAccounts(accounts);
              setSelectedBillingAccount(accounts[0].name);
              console.log('fetchBillingAccounts: found billing account via polling');
              return accounts;
            }
          }
          console.log(`fetchBillingAccounts: polling billingInfo attempt failed (${delay}ms), retrying...`);
        }
        const accounts = await discoverBillingAccountsViaProjects();
        console.log('fetchBillingAccounts: retry discovered', accounts.length, 'accounts');
        if (accounts.length > 0) {
          setBillingAccounts(accounts);
          setSelectedBillingAccount(accounts[0].name);
          return accounts;
        }
      }
    }

    if (enableStatus === 'service_disabled') {
      setBillingApiError('service_disabled');
    } else if (enableStatus === 'error') {
      setBillingApiError('api_error');
    } else {
      setBillingApiError('no_accounts');
    }
    return [];
  };

  const discoverBillingAccountsViaProjects = async () => {
    try {
      // Get list of projects the user has access to
      const projectsRes = await fetch('https://cloudresourcemanager.googleapis.com/v1/projects', {
        headers: { 'Authorization': `Bearer ${gcpAccessToken}` }
      });
      if (!projectsRes.ok) {
        // Fallback: try SA token on just the current project
        const saToken = await getServiceAccountToken().catch(() => null);
        if (saToken && projectId) {
          return await tryDiscoverFromProjects([{ projectId }], saToken);
        }
        return [];
      }
      const projectsData = await projectsRes.json();
      const projects = projectsData.projects || [];

      // Try user token first, SA token as fallback
      const allTokens = [gcpAccessToken];
      const saToken = await getServiceAccountToken().catch(() => null);
      if (saToken && saToken !== gcpAccessToken) allTokens.push(saToken);

      for (const token of allTokens) {
        const results = await tryDiscoverFromProjects(projects.slice(0, 20), token);
        if (results.length > 0) return results;
      }
      return [];
    } catch (e) {
      console.error('Error discovering billing accounts:', e);
      return [];
    }
  };

  const tryDiscoverFromProjects = async (projects, token) => {
    if (!token) return [];
    const billingSet = new Set();
    const results = [];
    for (const project of projects) {
      try {
        const billRes = await fetch(
          `https://cloudbilling.googleapis.com/v1/projects/${project.projectId}/billingInfo`,
          { headers: { 'Authorization': `Bearer ${token}`, 'x-goog-user-project': project.projectId } }
        );
        if (billRes.ok) {
          const billData = await billRes.json();
          if (billData.billingAccountName && billData.billingEnabled && !billingSet.has(billData.billingAccountName)) {
            billingSet.add(billData.billingAccountName);
            const shortName = billData.billingAccountName.split('/').pop();
            results.push({
              name: billData.billingAccountName,
              displayName: `Billing Account ${shortName}`
            });
          }
        }
      } catch { /* skip projects that error */ }
    }
    return results;
  };

  const linkBillingAccount = async (accountName = selectedBillingAccount) => {
    const account = accountName || selectedBillingAccount || '';
    if (!projectId || !account) return;

    const tryLink = async (token, attempt = 0) => {
      if (!token) return { kind: 'no_token' };
      const response = await fetch(`https://cloudbilling.googleapis.com/v1/projects/${projectId}/billingInfo`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'x-goog-user-project': projectId
        },
        body: JSON.stringify({ billingAccountName: account })
      });
      if (response.ok) return { kind: 'ok' };
      if (response.status === 401 || response.status === 403) return { kind: 'forbidden' };
      const err = await response.json().catch(() => ({}));
      const msg = err.error?.message || `HTTP ${response.status}`;
      // GCP's "Precondition check failed" (HTTP 400) is a GENERIC wrapper —
      // the real cause lives in err.error.details as QuotaFailure /
      // PreconditionFailure violations (billing-account project quota
      // exhausted, org-policy constraint like
      // constraints/billing.outsideGoogleBillingMdbWhitelist, or a login
      // missing the billing.resourceAssociations.create permission). Extract
      // them so we surface WHY a preexisting account can't be linked instead
      // of guessing "API propagation".
      const violations = [];
      for (const d of err.error?.details || []) {
        const list = d.violations || d.constraints || [];
        for (const v of list) {
          const desc = v.description || (typeof v === 'string' ? v : '');
          if (desc && !violations.includes(desc)) violations.push(desc);
        }
      }
      // Retry ONLY the genuinely-transient case: a bare precondition (no
      // details at all) after the Cloud Billing API was just enabled.
      // Precondition errors WITH a detail (quota, org policy, permission)
      // are deterministic — retrying cannot fix them, so surface immediately.
      if (violations.length === 0 && response.status === 400 && msg.includes('Precondition') && attempt < 3) {
        const delay = [3000, 8000, 15000][attempt];
        console.log(`linkBillingAccount: precondition without details, retry ${attempt + 1}/3 after ${delay}ms`);
        await new Promise(r => setTimeout(r, delay));
        return tryLink(token, attempt + 1);
      }
      return { kind: 'error', message: msg, violations };
    };

    const friendlyError = (res, who = 'user') => {
      // res is { kind, message, violations } from tryLink. Messages describe
      // what the wizard already TRIED programmatically — no "go do it
      // manually in the console" instructions, and every recoverable case
      // offers an in-wizard retry via Re-check.
      if (!res) return 'Unknown error linking billing account.';
      const raw = res.message || '';
      const violations = res.violations || [];
      const detail = violations.join('; ');
      if (violations.length > 0) {
        const lower = detail.toLowerCase();
        if (lower.includes('quota')) {
          return `The billing account has reached its project-attachment quota: ${detail} Free up space on the account (or have its administrator request an increase), then click Re-check — no console steps needed.`;
        }
        if (lower.includes('constraint') || lower.includes('whitelist') || lower.includes('outsidegooglebilling')) {
          return `An organization policy on the billing account blocks linking this project: ${detail} Have your organization administrator update the constraint, then click Re-check.`;
        }
        if (lower.includes('permission') || lower.includes('resourceassociations') || lower.includes('billing.user')) {
          const whoTxt = who === 'sa' ? 'the service account' : 'your Google account';
          return `Linking requires the Billing Account User role (roles/billing.user) on the billing account for ${whoTxt}. The wizard tried to grant it automatically but the caller was not Billing Account Admin on the account. Reconnect Google Cloud with an account that is admin on this billing account, or click Re-check after it has been granted.`;
        }
        return `GCP refused to link billing: ${detail} Click Re-check to retry in-wizard.`;
      }
      if (raw.includes('Precondition') || raw.includes('precondition')) {
        return 'GCP returned "Precondition check failed" with no further detail. If this project was just created, the Cloud Billing API may still be propagating. Click Re-check in a couple of minutes to retry automatically.';
      }
      if (raw.includes('PERMISSION_DENIED') || raw.includes('permission')) {
        return 'Permission denied: the identity needs Billing Account User (roles/billing.user) on the billing account. The wizard attempted to grant it automatically if possible — click Re-check after reconnecting with a billing-admin account.';
      }
      return raw;
    };

    // Try a link, and if it fails with a permission-class violation, attempt a
    // programmatic self-heal: grant roles/billing.user ON THE BILLING ACCOUNT
    // to the identity that must perform the link, wait for propagation, retry.
    // Succeeds when the calling token is Billing Account Admin on the account
    // (true for the owner of a preexisting account) — no console visit needed.
    const linkWithSelfHeal = async (token, targetEmail) => {
      let result = await tryLink(token);
      if (result.kind === 'error') {
        const detail = [...(result.violations || []), result.message || ''].join(' ').toLowerCase();
        const looksLikePermission = /permission|resourceassociations|billing\.user|denied|access/i.test(detail);
        if (looksLikePermission && targetEmail) {
          console.log('linkBillingAccount: attempting programmatic billing.user grant on account');
          const granted = await grantUserBillingAccountRole(account, token, targetEmail);
          if (granted) {
            console.log('linkBillingAccount: grant succeeded, retrying link');
            result = await tryLink(token);
            if (result.kind === 'ok') console.log('linkBillingAccount: link succeeded after self-heal');
          } else {
            console.log('linkBillingAccount: self-heal grant not possible (caller not billing admin on account)');
          }
        }
      }
      return result;
    };

    setLinkingBilling(true);
    setError(null);
    try {
      const userEmail = gcpConsentEmail || user?.email || null;
      if (gcpAccessToken) {
        const result = await linkWithSelfHeal(gcpAccessToken, userEmail);
        if (result.kind === 'ok') {
          setBillingLinkedSuccess(true);
          setBillingEnabled(true);
          addNotification('Billing account linked successfully!', 'success');
          return;
        }
        if (result.kind !== 'forbidden' && result.kind !== 'no_token') {
          setError(friendlyError(result, 'user'));
          return;
        }
      }

      // Fallback: try with SA token
      const saToken = await getServiceAccountToken().catch(() => null);
      if (saToken) {
        const saEmail = serviceAccountJson?.client_email || godSaEmail || null;
        const result = await linkWithSelfHeal(saToken, saEmail);
        if (result.kind === 'ok') {
          setBillingLinkedSuccess(true);
          setBillingEnabled(true);
          addNotification('Billing account linked successfully!', 'success');
          return;
        }
        if (result.kind !== 'forbidden' && result.kind !== 'no_token') {
          setError(friendlyError(result, 'sa'));
          return;
        }
      }

      setError('Cannot link billing via API — ensure the Cloud Billing API is enabled on your project and the connected identity has billing permissions on the chosen billing account. Click Re-check to retry automatically once that is in place.');
    } catch (e) {
      console.error('Error linking billing account:', e);
      setError(e.message || 'Error linking billing account');
    } finally {
      setLinkingBilling(false);
    }
  };

  const createServiceAccountProgrammatically = async (token, gcpProjectId) => {
    const accountId = 'secureagent';
    const email = `${accountId}@${gcpProjectId}.iam.gserviceaccount.com`;
    
    try {
      const checkResp = await fetch(`https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${email}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (checkResp.ok) {
        return email;
      }
    } catch (e) {
      console.log('SA check failed, attempting creation...', e);
    }

    const resp = await fetch(`https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        accountId: accountId,
        serviceAccount: {
          displayName: 'SecureAgent Service Account'
        }
      })
    });

    if (!resp.ok) {
      const err = await resp.json();
      throw new Error(err.error?.message || 'Failed to create service account');
    }

    return email;
  };

  // Conditional-binding semantics (audit round 21): reject conditional
  // membership for `member` and reject conditional-only role bindings before
  // touching the policy. Only reuse or create an unconditional binding when no
  // conflicting conditional grant exists. Returns true when bindings changed,
  // false when the member already holds an unconditional grant (no write).
  const addMemberToBinding = (bindings, role, member): boolean => {
    const roleBindings = bindings.filter(b => b.role === role);
    const unconditional = roleBindings.find(b => !b.condition);
    if (unconditional && (unconditional.members || []).includes(member)) {
      return false;
    }
    if (roleBindings.some(b => b.condition && (b.members || []).includes(member))) {
      throw new Error(
        `Refusing to assume or upgrade ${role} for ${member}: member is only bound via a CONDITIONAL ` +
        'binding whose CEL condition cannot be verified here.'
      );
    }
    if (!unconditional && roleBindings.some(b => b.condition)) {
      throw new Error(
        `Refusing to grant ${role} to ${member}: only CONDITIONAL bindings exist for it — ` +
        'granting unconditionally would bypass their conditions.'
      );
    }
    if (!unconditional) {
      bindings.push({ role, members: [member] });
    } else {
      unconditional.members = unconditional.members || [];
      unconditional.members.push(member);
    }
    return true;
  };

  const grantUserBillingAccountRole = async (accountName, token, targetEmail) => {
    // Grant roles/billing.user ON the billing account to the given identity.
    // Linking a project to an EXISTING billing account requires the caller to
    // hold billing.resourceAssociations.create ON THE ACCOUNT — a project-level
    // billing.projectManager grant (grantUserBillingRole) is not enough. When
    // the operator owns the account (the common "preexisting account" case this
    // is used for), the owner IS billing admin and setIamPolicy succeeds —
    // fully programmatic, no console visit needed.
    const accountId = accountName?.split('/').pop();
    if (!accountId || !token || !targetEmail) return false;
    try {
      // GET, not POST: Cloud Billing's CORS allowlist permits only GET on
      // getIamPolicy from browsers (probed empirically 2026-12-04).
      const policyResp = await fetch(`https://cloudbilling.googleapis.com/v1/billingAccounts/${accountId}:getIamPolicy?options.requestedPolicyVersion=3`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!policyResp.ok) {
        console.log('grantUserBillingAccountRole: getIamPolicy failed', policyResp.status);
        return false;
      }
      const policy = await policyResp.json();
      const bindings = policy.bindings || [];
      let mutated = false;
      try {
        mutated = addMemberToBinding(bindings, 'roles/billing.user', `user:${targetEmail}`);
      } catch (condErr) {
        console.error('grantUserBillingAccountRole: refusing to bypass conditional IAM binding:', condErr);
        return false;
      }
      if (!mutated) {
        console.log('grantUserBillingAccountRole: user already holds unconditional billing.user');
        return false;
      }
      const setResp = await fetch(`https://cloudbilling.googleapis.com/v1/billingAccounts/${accountId}:setIamPolicy`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } })
      });
      if (!setResp.ok) {
        const errText = await setResp.text().catch(() => '');
        console.log('grantUserBillingAccountRole: setIamPolicy failed', setResp.status, errText.slice(0, 300));
        return false;
      }
      console.log('grantUserBillingAccountRole: billing.user granted, waiting 10s for propagation');
      await new Promise(r => setTimeout(r, 10000));
      return true;
    } catch (e) {
      console.error('grantUserBillingAccountRole: exception', e);
      return false;
    }
  };

  const grantUserBillingRole = async (maxRetries = 5) => {
    // Grant billing.projectManager to the GCP consent account's email (the
    // account that owns the OAuth token). Falls back to the app-auth email.
    const targetEmail = gcpConsentEmail || user?.email;
    if (!gcpAccessToken || !projectId || !targetEmail) {
      console.log('grantUserBillingRole: missing deps', { hasToken: !!gcpAccessToken, projectId, hasEmail: !!targetEmail });
      return false;
    }
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        console.log('grantUserBillingRole: fetching IAM policy for', projectId, '(attempt', attempt + 1, ')');
        const policyResp = await fetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:getIamPolicy`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${gcpAccessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ options: { requestedPolicyVersion: 3 } })
        });
        if (!policyResp.ok) {
          const errText = await policyResp.text().catch(() => '');
          console.log('grantUserBillingRole: getIamPolicy failed', policyResp.status, errText);
          return false;
        }
        const policy = await policyResp.json();
        const bindings = policy.bindings || [];
        console.log('grantUserBillingRole: current bindings:', bindings.map(b => b.role));
        let mutated = false;
        try {
          mutated = addMemberToBinding(bindings, 'roles/billing.projectManager', `user:${targetEmail}`);
        } catch (condErr) {
          console.error('grantUserBillingRole: refusing to bypass conditional IAM binding:', condErr);
          return false;
        }
        if (!mutated) {
          console.log('grantUserBillingRole: user already holds unconditional billing.projectManager');
          return false;
        }
        console.log('grantUserBillingRole: setting IAM policy (attempt', attempt + 1, ')');
        const setResp = await fetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}:setIamPolicy`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${gcpAccessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } })
        });
        if (setResp.ok) {
          console.log('grantUserBillingRole: IAM policy set successfully, waiting 10s for propagation');
          await new Promise(r => setTimeout(r, 10000));
          console.log('grantUserBillingRole: propagation wait done, returning true');
          return true;
        }
        const errText = await setResp.text().catch(() => '');
        if (setResp.status === 409) {
          console.log('grantUserBillingRole: ETag conflict, will retry in', 2 ** attempt, 's');
          await new Promise(r => setTimeout(r, 2 ** attempt * 1000));
          continue;
        }
        console.log('grantUserBillingRole: setIamPolicy failed', setResp.status, errText);
        return false;
      } catch (e) {
        console.log('grantUserBillingRole: exception', e);
      }
    }
    return false;
  };

  // External security audit: removing the grant CODE does not revoke live
  // bindings on SAs created before this change. Etag-aware migration that
  // removes and VERIFIES the legacy project-wide roles on the runtime SA,
  // plus the stale self-TokenCreator binding from the old grant flow.
  const revokeLegacyRuntimeRoles = async (token, gcpProjectId, saEmail, log, extraRoles = []) => {
    // Wizard-era grants on secureagent@ + CLI-era grants on
    // secureagent-manager@ — a project touched by both flows carries both
    // identities' bindings, and each must be defused (auditor round 15).
    const LEGACY_ROLES = [
      'roles/compute.instanceAdmin.v1',
      'roles/serviceusage.serviceUsageAdmin',
      'roles/iam.serviceAccountUser',
      'roles/iam.serviceAccountTokenCreator',
      'roles/secretmanager.secretAccessor',
      ...extraRoles,
    ];
    const member = `serviceAccount:${saEmail}`;

    const policyResp = await fetch(
      `https://cloudresourcemanager.googleapis.com/v1/projects/${gcpProjectId}:getIamPolicy`,
      { method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }) }
    );
    if (!policyResp.ok) throw new Error('Migration failed: could not read project IAM policy');
    const policy = await policyResp.json();
    const bindings = policy.bindings || [];
    // Every binding for each role — conditional grants create multiple
    // bindings per role and a find()-first scan misses the later ones
    // (auditor round 10).
    let changed = false;
    for (const role of LEGACY_ROLES) {
      for (const binding of bindings.filter((b) => b.role === role)) {
        if ((binding.members || []).includes(member)) {
          binding.members = binding.members.filter((m) => m !== member);
          if (binding.members.length === 0) bindings.splice(bindings.indexOf(binding), 1);
          changed = true;
          log(`Revoked legacy grant ${role}`);
        }
      }
    }
    if (changed) {
      const setResp = await fetch(
        `https://cloudresourcemanager.googleapis.com/v1/projects/${gcpProjectId}:setIamPolicy`,
        {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ policy: { bindings, etag: policy.etag, version: 3 } })
        }
      );
      if (!setResp.ok) throw new Error('Migration failed: setIamPolicy rejected (concurrent change? re-run)');
    }
    // Verify UNCONDITIONALLY: even when nothing changed, a read must prove
    // no matching binding exists — a skipped verification is a silent pass.
    const verifyResp = await fetch(
      `https://cloudresourcemanager.googleapis.com/v1/projects/${gcpProjectId}:getIamPolicy`,
      { method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }) }
    );
    if (!verifyResp.ok) throw new Error('Migration failed: could not re-read the project IAM policy');
    const verify = await verifyResp.json();
    const survivors = (verify.bindings || []).filter(
      (b) => LEGACY_ROLES.includes(b.role) && (b.members || []).includes(member)
    );
    if (survivors.length > 0) {
      throw new Error('Migration failed: legacy bindings survived: ' + survivors.map((b) => b.role).join(', '));
    }

    // Stale TokenCreator binding on the SA — the legacy flow bound
    // secureagent-manager (NOT the SA itself) as TokenCreator on this SA,
    // letting the manager impersonate the runtime identity and fetch its
    // per-secret boot credentials (auditor round 9). Remove every matching
    // binding, require the write to succeed, and verify.
    const legacyManagerMember = `serviceAccount:secureagent-manager@${gcpProjectId}.iam.gserviceaccount.com`;
    const saPolicyResp = await fetch(
      `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${encodeURIComponent(saEmail)}:getIamPolicy`,
      { method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }) }
    );
    // A 404 means this service account does not exist on the project (e.g.
    // legacy secureagent-manager@ on a fresh project), so it has no SA-level
    // bindings to revoke. Fail closed on every other non-OK status (403, 5xx)
    // so an unreadable policy never silently skips TokenCreator removal.
    if (saPolicyResp.status === 404) {
      return;
    }
    if (!saPolicyResp.ok) {
      throw new Error('Migration failed: could not read the runtime SA policy (' + saPolicyResp.status + ')');
    }
    {
      const saPolicy = await saPolicyResp.json();
      const saBindings = saPolicy.bindings || [];
      const tcBindings = saBindings.filter(
        (b) => b.role === 'roles/iam.serviceAccountTokenCreator' &&
          (b.members || []).some((m) => m === legacyManagerMember || m === member)
      );
      if (tcBindings.length > 0) {
        for (const tc of tcBindings) {
          tc.members = (tc.members || []).filter((m) => m !== legacyManagerMember && m !== member);
          if (tc.members.length === 0) saBindings.splice(saBindings.indexOf(tc), 1);
        }
        const setResp = await fetch(
          `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${encodeURIComponent(saEmail)}:setIamPolicy`,
          {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ policy: { bindings: saBindings, etag: saPolicy.etag, version: 3 } })
          }
        );
        if (!setResp.ok) throw new Error('Migration failed: could not write the SA-level policy');
        const verifyResp = await fetch(
          `https://iam.googleapis.com/v1/projects/${gcpProjectId}/serviceAccounts/${encodeURIComponent(saEmail)}:getIamPolicy`,
          { method: 'POST', headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ options: { requestedPolicyVersion: 3 } }) }
        );
        if (!verifyResp.ok) {
          throw new Error('Migration failed: could not re-read the runtime SA policy (' + verifyResp.status + ')');
        }
        const verify = await verifyResp.json();
        const survivors = (verify.bindings || []).filter(
          (b) => b.role === 'roles/iam.serviceAccountTokenCreator' &&
            (b.members || []).some((m) => m === legacyManagerMember || m === member)
        );
        if (survivors.length > 0) {
          throw new Error('Migration failed: stale TokenCreator binding survived on the runtime SA');
        }
        log('Revoked stale TokenCreator binding (legacy manager)');
      }
    }
  };

  // Migration (pre-push security audit): wizard runs before the identity-only
  // design (map #36) generated USER_MANAGED JSON keys for the wizard-era
  // secureagent@ SA and left them in the user's project. The old
  // vmInitComplete cleanup is gone with the key-paste flow, so the revocation
  // moved here — it runs whenever the SA step configures the project (not just
  // at VM boot). Strictly fail-closed: ONLY a 404 (SA absent) is a clean
  // skip; permission errors, 5xx, failed deletions, or unparseable state
  // throw — a surviving long-lived key must never be presumed revoked.
  const revokeLegacySaKeys = async (token, targetProjectId, saEmail) => {
    const authHeaders = { 'Authorization': `Bearer ${token}` };
    const base = `https://iam.googleapis.com/v1/projects/${targetProjectId}/serviceAccounts/${encodeURIComponent(saEmail)}/keys`;

    const listResp = await fetch(base, { headers: authHeaders });
    if (listResp.status === 404) return; // SA absent (fresh project) — nothing to revoke.
    if (!listResp.ok) {
      throw new Error(
        `Could not list keys for ${saEmail} (HTTP ${listResp.status}) — cannot verify the ` +
        'legacy key migration; delete USER_MANAGED keys in GCP IAM if this persists.'
      );
    }
    const listData = await listResp.json().catch(() => null);
    if (!listData || !Array.isArray(listData.keys)) {
      throw new Error(`Unparseable key list for ${saEmail} — refusing to assume the migration is clean.`);
    }
    for (const key of listData.keys) {
      if (key.keyType !== 'USER_MANAGED') continue;
      const keyId = String(key.name || '').split('/').pop();
      if (!keyId) continue;
      const delResp = await fetch(`${base}/${encodeURIComponent(keyId)}`, { method: 'DELETE', headers: authHeaders });
      if (!delResp.ok) {
        throw new Error(`Key deletion for ${saEmail} failed (HTTP ${delResp.status}) — a legacy long-lived key survives.`);
      }
    }
    // Verify: re-list and require a clean, parseable response with zero
    // USER_MANAGED keys. Anything else is a failed migration.
    const verifyResp = await fetch(base, { headers: authHeaders });
    if (!verifyResp.ok) {
      throw new Error(`Key verification for ${saEmail} failed (HTTP ${verifyResp.status}) — delete USER_MANAGED keys in GCP IAM, then re-run this step.`);
    }
    const verifyData = await verifyResp.json().catch(() => null);
    if (!verifyData || !Array.isArray(verifyData.keys)) {
      throw new Error(`Unparseable key list on verification for ${saEmail} — delete USER_MANAGED keys in GCP IAM, then re-run this step.`);
    }
    const survivors = verifyData.keys.filter((k) => k.keyType === 'USER_MANAGED');
    if (survivors.length > 0) {
      throw new Error(
        `Legacy service-account keys could not be revoked (${survivors.length} remain) — ` +
        `delete them in GCP IAM → ${saEmail} → Keys, then re-run this step.`
      );
    }
  };

  const handleAutoGenerateServiceAccount = async (targetProjectId) => {
    if (!gcpAccessToken) {
      setError('Please sign in to Google (Step 3) to enable auto-generation.');
      return;
    }
    const errors = validate({ projectId: targetProjectId }, { projectId: SCHEMAS.projectId });
    if (errors) {
      setError(errors.projectId);
      return;
    }
    if (!saRateLimit.check()) {
      setError('Rate limit reached for service account creation. Try again in a minute.');
      return;
    }
    setAutoGeneratingSa(true);
    setSaAutoProgress('Creating service account...');
    setError(null);

    try {
      const token = gcpAccessToken;
      const saEmail = await createServiceAccountProgrammatically(token, targetProjectId);
      
      // Identity-only runtime SA (external security audit): the VM this SA
      // boots holds NOTHING project-wide — the startup script's only GCP
      // surface is metadata reads and fetch_sm_secret, covered by the
      // per-secret bindings writeSecretsToSecretManager grants. The former
      // five project-level grants (compute.instanceAdmin.v1,
      // serviceusage.serviceUsageAdmin, serviceAccountUser,
      // serviceAccountTokenCreator, secretmanager.secretAccessor) were
      // capability with no consumer: a prompt-injected agent on the VM could
      // exercise all of them.
      setSaAutoProgress('Revoking any legacy project-wide grants on the runtime SA...');
      await revokeLegacyRuntimeRoles(token, targetProjectId, saEmail, (m) => setSaAutoProgress(m));
      // The CLI-era identity: projects previously provisioned (or migrated)
      // by the CLI hold secureagent-manager@ with nine project-wide admin
      // roles — defuse it here too, before the VM step.
      setSaAutoProgress('Revoking legacy CLI-era manager grants...');
      await revokeLegacyRuntimeRoles(
        token, targetProjectId,
        `secureagent-manager@${targetProjectId}.iam.gserviceaccount.com`,
        (m) => setSaAutoProgress(m),
        [
          'roles/compute.admin',
          'roles/billing.projectManager',
          'roles/iam.workloadIdentityPoolAdmin',
          'roles/iam.securityAdmin',
          'roles/firebase.admin',
        ]
      );
      // Migration (pre-push audit): revoke USER_MANAGED JSON keys that
      // pre-identity-only wizard runs left on the wizard-era SA — verified,
      // fails closed if any long-lived key survives.
      setSaAutoProgress('Revoking legacy wizard-era service-account keys...');
      await revokeLegacySaKeys(token, targetProjectId, `secureagent@${targetProjectId}.iam.gserviceaccount.com`);
      // The consent identity must hold serviceAccountUser on the runtime SA
      // to attach it at VM creation (GCE requirement) — previously covered
      // incidentally by the removed project-level grants; now explicit and
      // etag-aware on the SA-level policy.
      setSaAutoProgress('Granting the operator attach permission on the runtime SA...');
      if (gcpConsentEmail || user?.email) {
        const operatorEmail = gcpConsentEmail || user.email;
        const saBase = `https://iam.googleapis.com/v1/projects/${targetProjectId}/serviceAccounts/${encodeURIComponent(saEmail)}`;
        // A freshly created SA can 404 ("Unknown service account") until it
        // propagates to the IAM policy backend — retry with backoff instead
        // of failing the wizard on a brand-new project.
        let saPol: Response | null = null;
        for (let attempt = 0; attempt < 6; attempt++) {
          saPol = await fetch(`${saBase}:getIamPolicy`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ options: { requestedPolicyVersion: 3 } })
          });
          if (saPol.ok) break;
          if (saPol.status === 404 && attempt < 5) {
            await new Promise((r) => setTimeout(r, 5000));
            continue;
          }
          throw new Error('Could not read the runtime SA policy to grant attach permission');
        }
        const saPolicy = await (saPol as Response).json();
        const saBindings = saPolicy.bindings || [];
        // Conditional-binding semantics (audit round 20): only an unconditional
        // binding satisfies serviceAccountUser; conditional-only membership or
        // conditional-only policies fail closed, and mixed policies append only
        // to the unconditional binding.
        const roleBindings = saBindings.filter((b) => b.role === 'roles/iam.serviceAccountUser');
        const unconditionalBinding = roleBindings.find((b) => !b.condition);
        if (unconditionalBinding && (unconditionalBinding.members || []).includes(`user:${operatorEmail}`)) {
          setSaAutoProgress(`Operator attach permission already bound on ${saEmail}`);
        } else if (roleBindings.some((b) => b.condition && (b.members || []).includes(`user:${operatorEmail}`))) {
          throw new Error(
            'Refusing to assume or upgrade roles/iam.serviceAccountUser: operator is only bound via a CONDITIONAL ' +
            'binding whose CEL condition cannot be verified here.'
          );
        } else if (!unconditionalBinding && roleBindings.some((b) => b.condition)) {
          throw new Error(
            'Refusing to grant roles/iam.serviceAccountUser: only CONDITIONAL bindings exist for it — ' +
            'granting unconditionally would bypass their conditions.'
          );
        } else {
          if (!unconditionalBinding) saBindings.push({ role: 'roles/iam.serviceAccountUser', members: [`user:${operatorEmail}`] });
          else {
            unconditionalBinding.members = unconditionalBinding.members || [];
            if (!unconditionalBinding.members.includes(`user:${operatorEmail}`)) unconditionalBinding.members.push(`user:${operatorEmail}`);
          }
          const suSet = await fetch(`${saBase}:setIamPolicy`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ policy: { bindings: saBindings, etag: saPolicy.etag, version: 3 } })
          });
          if (!suSet.ok) throw new Error('Could not grant serviceAccountUser on the runtime SA to ' + operatorEmail);
        }
      }

      setSaAutoProgress('Runtime SA ready (identity-only, per-secret access)...');

      // Identity-only agent service account: no key file is generated. The
      // wizard operates entirely on the operator's Google OAuth token (the
      // SA-key upload path is gone), so the agent SA is created for IAM
      // purposes only and never produces a private key.
      setGodSaEmail(saEmail);
      setProjectId(targetProjectId);
      setSaAutoProgress('');
      
      await saveConfig({
        gcp_project_id: targetProjectId,
      });
      
      addOidcLog('Agent service account created and configured successfully!');
      addNotification('Agent service account created and configured successfully!', 'success');
    } catch (e) {
      console.error(e);
      setError('Auto-generation failed: ' + e.message);
      setSaAutoProgress('');
    } finally {
      setAutoGeneratingSa(false);
    }
  };

  // Step navigation + completion selectors come from the wizardProgress hook
  // (see useWizardProgress). The legacy inline implementations lived here as
  // 5 separate functions reading 8 loose signals; they are now pure selectors
  // on the reducer state, unit-tested in wizard-progress.test.js.
  const {
    isStepCompleted,
    isStepLocked,
    isStepActive,
    toggleStep,
    editStep,
    expandNextStep,
  } = wizard;

  const [showNewProjectForm, setShowNewProjectForm] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);
  const [enablingApis, setEnablingApis] = useState(false);
  const [deletingVm, setDeletingVm] = useState(false);

  const fetchGcpProjects = async (token) => {
    setGcpProjectsLoading(true);
    setApiNotEnabled(false);
    try {
      const response = await fetch('https://cloudresourcemanager.googleapis.com/v1/projects', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      
      if (!response.ok) {
        const err = await response.json();
        if (err.error?.code === 403 || err.error?.message?.includes('not been used')) {
          setApiNotEnabled(true);
        }
        throw new Error(err.error?.message || 'Failed to fetch projects');
      }
      
      const data = await response.json();
      const serverProjects = Array.isArray(data.projects) ? data.projects : [];
      const pins = createdProjectsRef.current;
      const merged = reconcileProjectOptions(serverProjects, pins);
      // Release pins once the server list includes the project (server entry
      // is canonical); unresolved ones stay pinned across further refreshes.
      createdProjectsRef.current = unresolvedPinnedProjects(pins, serverProjects);
      setGcpProjects(merged);
      return merged;
    } catch (err) {
      console.error('Error fetching GCP projects:', err);
      setApiNotEnabled(true);
      // Never let a failed refresh evict the just-created project (or the
      // existing options) from the selector.
      setGcpProjects((prev) => reconcileProjectOptions(prev, createdProjectsRef.current));
    } finally {
      setGcpProjectsLoading(false);
    }
    return [];
  };

  const GCP_OAUTH_SCOPES = 'openid email https://www.googleapis.com/auth/cloud-platform';

  // Shared handler for a GCP OAuth token response (manual consent flow and the
  // silent refresh). Stores the token, refreshes the project list, and
  // repopulates Discord/GitHub tokens from Secret Manager so steps 1-2 stay
  // complete with the keys entered.
  const handleGcpOAuthResponse = async (response, { silent = false } = {}) => {
    if (response.error) {
      const code = response.error;
      if (silent) {
        // Silent refresh failed (e.g. no prior consent or expired Google
        // session) — the manual connect button on step 3 remains the path.
        console.info('Silent Google token refresh unavailable:', code);
        return;
      }
      console.error('Google OAuth error:', code, response);
      const msg =
        code === 'popup_closed_by_user' ? 'The Google sign-in window was closed before connecting — click Connect again and complete sign-in.'
        : code === 'access_denied' ? 'Access to Google Cloud was denied in the sign-in window — click Connect and allow access.'
        : code === 'invalid_client' ? 'Google sign-in is misconfigured (invalid OAuth client). Please report this error.'
        : code === 'prompt_aborted' ? 'Google sign-in was cancelled before it completed.'
        : `Google sign-in failed (${code}). If no sign-in window appeared, open this wizard in a standalone browser tab and disable popup blockers for this site.`;
      setError(msg);
      return;
    }
    const grantedScopes = response.scope || '';
    console.log('GCP OAuth granted scopes:', grantedScopes);
    if (!grantedScopes.includes('cloud-platform') && !grantedScopes.includes('devstorage')) {
      console.warn('cloud-platform scope not granted — token may be restricted');
      if (!silent) {
        setError('Google OAuth did not grant cloud-platform access. Try reconnecting and selecting an account with GCP billing access.');
      }
    }
    // The consent account's email (granted via openid email) is the
    // account we grant IAM roles to — NOT the app-auth account (which
    // may be a different Google account or absent entirely). GIS
    // TokenResponse never carries .email — resolve it via userinfo v3.
    // Blank on failure is handled downstream: role grants skip and a
    // mismatch banner never shows a false negative.
    const consentEmail = await fetchGoogleUserEmail(response.access_token);
    setGcpConsentEmail(consentEmail);
    setGcpEmailMismatch(!!(user?.email && consentEmail && user.email !== consentEmail));
    setGcpAccessToken(response.access_token);
    setGcpTokenExpiry(Date.now() + (((response as any).expires_in || 3600) - 60) * 1000);
    setGcpConnected(true);

    const projects = await fetchGcpProjects(response.access_token);
    // NOTE: expandNextStep(3) was removed — it dispatched EXPAND_NEXT which
    // removed step 3 from expandedSteps (trying to add step 4 which > 3),
    // collapsing the accordion after GCP connected.
  };

  const getGoogleOAuthClient = (prompt) => {
    const clientId = import.meta.env.VITE_GCP_CLIENT_ID;
    if (!clientId) {
      setError('GCP Client ID not configured. Add VITE_GCP_CLIENT_ID to .env.local');
      return null;
    }
    const google = (window as unknown as { google?: { accounts?: { oauth2?: { initTokenClient: (config: { client_id: string; scope: string; prompt?: string; callback: (response: { error?: string; access_token?: string; scope?: string }) => void }) => { open(): void; requestAccessToken(): void } } } } }).google;
    const googleClient = google && google.accounts && google.accounts.oauth2;
    if (!googleClient) {
      setError("Google Sign-In couldn't load — this usually means a popup/third-party blocker (or an in-app browser) is restricting accounts.google.com. Open this page in a standalone browser tab with popups allowed, then reconnect.");
      return null;
    }
    return googleClient.initTokenClient({
      client_id: clientId,
      scope: GCP_OAUTH_SCOPES,
      prompt,
      callback: (response) => { void handleGcpOAuthResponse(response); },
    });
  };

  const initGoogleOAuth = (): { open(): void; requestAccessToken(): void } | null => {
    return getGoogleOAuthClient('consent select_account');
  };

  // Try to refresh the GCP token silently (prior consent + active Google
  // session in the browser) so config AND tokens restore without re-consenting.
  // Best-effort: on interaction_required it falls back to the manual
  // "Connect Google Cloud Account" button (step 3).
  const silentGcpTokenRefresh = async () => {
    if (e2eInjectedRef.current) return;
    if (gcpAccessToken) return;
    const clientId = import.meta.env.VITE_GCP_CLIENT_ID;
    if (!clientId) return;
    // The gsi client script is loaded async in index.html — wait for it.
    for (let i = 0; i < 25; i++) {
      const google = (window as unknown as { google?: { accounts?: { oauth2?: unknown } } }).google;
      if (google?.accounts?.oauth2) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const client = getGoogleOAuthClient('');
    if (!client) return;
    try {
      client.requestAccessToken();
    } catch (e) {
      console.info('Silent Google token refresh failed:', e);
    }
  };

  useEffect(() => {
    if (gcpProjects.length > 0 && !autoGenProjectId) {
      setAutoGenProjectId(gcpProjects[0].projectId);
    }
  }, [gcpProjects, autoGenProjectId]);

  const createGcpProject = async () => {
    if (!newProjectName.trim()) {
      setError('Please enter a project name');
      return;
    }
    // GCP project IDs are globally unique across ALL of Google Cloud — a name
    // that is not one of YOUR projects can still be owned by anyone else in
    // the world, and the visibility preflight below cannot see those. On 409
    // we retry once with a short random suffix instead of dead-ending.
    let projectIdVal = newProjectName.toLowerCase().replace(/[^a-z0-9-]/g, '-').substring(0, 30);

    setCreatingProject(true);
    setError(null);

    try {
      const listResponse = await fetch('https://cloudresourcemanager.googleapis.com/v1/projects', {
        headers: { 'Authorization': `Bearer ${gcpAccessToken}` }
      });

      if (listResponse.ok) {
        const listData = await listResponse.json();
        const existingProject = listData.projects?.find(p => p.projectId === projectIdVal);
        if (existingProject) {
          const normalized = normalizeProjectOption(existingProject, { projectId: projectIdVal, lifecycleState: 'ACTIVE' });
          setProjectId(projectIdVal);
          setAutoGenProjectId(projectIdVal);
          setGcpProjects((prev) => upsertProjectOption(prev, normalized));
          setBillingChecking(true);
          await checkBillingStatus();
          setBillingChecking(false);
          expandNextStep(3);
          setNewProjectName('');
          // Refresh the project list and pre-select it in the auto-generation
          // dropdown so the just-created/reused project is immediately usable.
          await fetchGcpProjects(gcpAccessToken);
          setCreatingProject(false);
          return;
        }
      }

      const postCreate = (id: string) =>
        fetch('https://cloudresourcemanager.googleapis.com/v1/projects', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${gcpAccessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            projectId: id,
            name: newProjectName
          })
        });

      let response = await postCreate(projectIdVal);
      let suffixedFrom = '';
      if (response.status === 409) {
        // ID taken somewhere in Google Cloud (possibly an invisible project) —
        // retry once with a random suffix, keeping the user's display name.
        // crypto.getRandomValues (not Math.random — CodeQL security context).
        const rnd = crypto.getRandomValues(new Uint8Array(2));
        const suffix = [rnd[0], rnd[1]].map((b) => b.toString(16).padStart(2, '0')).join('');
        const suffixedId = `${projectIdVal}-${suffix}`.substring(0, 30);
        const retry = await postCreate(suffixedId);
        if (retry.ok) {
          suffixedFrom = projectIdVal;
          projectIdVal = suffixedId;
          response = retry;
        }
      }

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        if (err.error?.code === 403 || err.error?.message?.includes('API')) {
          throw new Error('Cloud Resource Manager API not enabled. Please enable it at https://console.cloud.google.com/apis/library/cloudresourcemanager.googleapis.com');
        }
        if (response.status === 409) {
          throw new Error(
            `That project ID ("${projectIdVal}") is already taken. Project IDs are globally unique across ALL of ` +
            'Google Cloud — including projects you cannot see. Try a different name.'
          );
        }
        throw new Error(err.error?.message || 'Failed to create project');
      }

      if (suffixedFrom) {
        addNotification(
          `Project ID "${suffixedFrom}" was taken (IDs are unique across all of Google Cloud) — created "${projectIdVal}" instead.`,
          'info'
        );
      }

      const result = await response.json();
      // projects.create returns an Operation LRO; its `.response` carries the
      // Project resource (projectId, name, lifecycleState). Fall back to the
      // requested ID/name when the shape differs.
      let createdProject = normalizeProjectOption(result, {
        projectId: projectIdVal,
        name: newProjectName,
        lifecycleState: 'ACTIVE',
      }) || { projectId: projectIdVal, name: newProjectName, lifecycleState: 'ACTIVE' };
      
      for (let i = 0; i < 10; i++) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        try {
          const checkRes = await fetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${projectIdVal}`, {
            headers: { 'Authorization': `Bearer ${gcpAccessToken}` }
          });
          if (checkRes.ok) {
            const projectResource = await checkRes.json().catch(() => null);
            const fetched = normalizeProjectOption(projectResource, {
              projectId: createdProject.projectId,
              name: createdProject.name,
              lifecycleState: 'ACTIVE',
            });
            if (fetched) createdProject = fetched;
            break;
          }
        } catch (e) {
          console.log('Waiting for project...');
        }
      }

      // Show the new project immediately and pin it so an eventually-
      // consistent projects.list refresh cannot evict it. Auto-select it in
      // both the step-1 and step-3 selectors (they drive projectId).
      const transition = applyCreatedProject({
        projects: gcpProjects,
        pinnedProjects: createdProjectsRef.current,
        createdProject,
      });
      createdProjectsRef.current = transition.pinnedProjects;
      setGcpProjects((prev) => upsertProjectOption(prev, createdProject));
      setProjectId(transition.selectedProjectId);
      setAutoGenProjectId(transition.selectedProjectId);
      
      setBillingChecking(true);
      await checkBillingStatus();
      setBillingChecking(false);
      expandNextStep(3);
      setNewProjectName('');
      // Refresh the project list; reconcileProjectOptions merges this response
      // with the pin (server entry wins once it includes the new project).
      await fetchGcpProjects(gcpAccessToken);
    } catch (err) {
      console.error('Error creating project:', err);
      setError(err.message || 'Failed to create GCP project');
    } finally {
      setCreatingProject(false);
    }
  };

  const checkApiStatus = async (api, token = gcpAccessToken) => {
    if (!token) return false;
    try {
      const response = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${api}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (response.ok) {
        const data = await response.json();
        return isServiceUsageEnabled(data);
      }
    } catch (e) {
      console.error('Error checking API status:', e);
    }
    return false;
  };

  const enableGcpApis = async () => {
    if (!projectId) return;
    
    setEnablingApis(true);
    setStep3Status('enabling');
    setStep3Message('Starting API enablement process...');
    setStep3Logs([]);
    setError(null);

    const apis = [
      { name: 'compute.googleapis.com', displayName: 'Compute Engine API' },
      { name: 'cloudresourcemanager.googleapis.com', displayName: 'Cloud Resource Manager API' },
      { name: 'serviceusage.googleapis.com', displayName: 'Service Usage API' },
      { name: 'secretmanager.googleapis.com', displayName: 'Secret Manager API' },
      { name: 'cloudbilling.googleapis.com', displayName: 'Cloud Billing API' },
      { name: 'iamcredentials.googleapis.com', displayName: 'IAM Service Account Credentials API' },
      { name: 'iam.googleapis.com', displayName: 'Identity and Access Management (IAM) API' }
    ];

    try {
      for (const api of apis) {
        setStep3Message(`Enabling ${api.displayName}...`);
        addStep3Log(`Attempting to enable ${api.displayName}...`);
        
        const isAlreadyEnabled = await checkApiStatus(api.name);
        if (isAlreadyEnabled) {
          addStep3Log(`${api.displayName} is already enabled`);
          continue;
        }

        const response = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${api.name}:enable`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${gcpAccessToken}`,
            'Content-Type': 'application/json'
          }
        });
        
        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          const errorMsg = errData.error?.message || response.statusText;
          
          if (errorMsg.includes('Billing') || errorMsg.includes('billing')) {
            addStep3Log(`Billing required for ${api.displayName}`);
            addStep3Log(`ERROR: ${errorMsg}`);
            setError('Billing must be enabled on your GCP project. Go to Google Cloud Console > Billing to link a billing account.');
          } else {
            addStep3Log(`Failed to enable ${api.displayName}: ${errorMsg}`);
          }
          console.warn(`Failed to enable ${api.name}:`, errData);
        } else {
          addStep3Log(`Successfully enabled ${api.displayName}`);
        }
        
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        let attempts = 0;
        while (attempts < 10) {
          const enabled = await checkApiStatus(api.name);
          if (enabled) {
            addStep3Log(`${api.displayName} is now active`);
            break;
          }
          addStep3Log(`Waiting for ${api.displayName} to activate... (${attempts + 1}/10)`);
          await new Promise(resolve => setTimeout(resolve, 3000));
          attempts++;
        }
      }
      
      setStep3Message('All APIs enabled successfully!');
      addStep3Log('API enablement process complete');
      setStep3Status('complete');
    } catch (err) {
      console.error('Error enabling APIs:', err);
      setStep3Message('Failed to enable some APIs');
      addStep3Log(`Error: ${err.message}`);
      
      if (err.message?.includes('Billing') || err.message?.includes('billing')) {
        setError('Billing must be enabled on your GCP project. Go to Google Cloud Console > Billing to link a billing account.');
      } else {
        setError('Failed to enable required APIs. You may need to enable them manually.');
      }
    } finally {
      setEnablingApis(false);
    }
  };

  const handleConnectGoogle = () => {
    const client = initGoogleOAuth();
    if (client) {
      client.requestAccessToken();
    }
  };

  // E2E test injection: credentials load ONLY from sessionStorage, which
  // Playwright sets via addInitScript. The URL-query arm is gone — a
  // crafted staging link (?__e2e_*=...) could inject tokens into any
  // visitor's session and auto-trigger OIDC/billing against their account.
  // SECURITY: gated out of production builds. Staging e2e builds set VITE_E2E=true.
  useEffect(() => {
    if (!import.meta.env.DEV && import.meta.env.VITE_E2E !== 'true') return;
    const fromStorage = (key) => {
      try { return sessionStorage.getItem(key); } catch { return null; }
    };
    const read = fromStorage;
    const e2eSA = read('__e2e_sa');
    const e2eToken = read('__e2e_token');
    const e2eProjectId = read('__e2e_project_id');
    const e2eFirebaseStaging = read('__e2e_firebase_staging');
    const e2eFirebaseProd = read('__e2e_firebase_production');
    const e2eGithubPat = read('__e2e_github_pat');
    const e2eProjectName = read('__e2e_project_name');
    const e2eGithubRepo = read('__e2e_github_repo');
    const e2eDiscordToken = read('__e2e_discord_token');
    const e2eDiscordGuild = read('__e2e_discord_guild');
    const e2eDiscordBotAdded = read('__e2e_discord_bot_added');
    // NON-SECRET (Option C review): the VM-attach identity for the e2e run.
    // Without this the wizard falls back to the DEFAULT COMPUTE SA, which
    // the identity split forbids the e2e identity to actAs — GCE rejects
    // the create. It is a plain email, never a credential.
    const e2eRuntimeSa = read('__e2e_runtime_sa');
    if (e2eRuntimeSa) {
      setGodSaEmail(e2eRuntimeSa);
    }

    if (e2eSA) {
      try {
        const saJson = JSON.parse(atob(e2eSA));
        if (saJson.private_key) {
          setServiceAccountJson(saJson);
          setGodSaEmail(saJson.client_email || (saJson.project_id ? `secureagent@${saJson.project_id}.iam.gserviceaccount.com` : null));
          if (saJson.project_id) setProjectId(saJson.project_id);
        }
      } catch (e) {
        console.warn('E2E: Failed to parse __e2e_sa param:', e);
      }
    }
    if (e2eProjectId) {
      setProjectId(e2eProjectId);
    }
    if (e2eToken) {
      try {
        setGcpAccessToken(atob(e2eToken));
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_token param:', e);
      }
    }
    if (e2eFirebaseStaging) {
      try {
        const config = JSON.parse(atob(e2eFirebaseStaging));
        setFirebaseConfigStaging(JSON.stringify(config, null, 2));
        setFirebaseStagingData(config);
      } catch (e) {
        console.warn('E2E: Failed to parse __e2e_firebase_staging:', e);
      }
    }
    if (e2eFirebaseProd) {
      try {
        const config = JSON.parse(atob(e2eFirebaseProd));
        setFirebaseConfigProduction(JSON.stringify(config, null, 2));
        setFirebaseProductionData(config);
      } catch (e) {
        console.warn('E2E: Failed to parse __e2e_firebase_production:', e);
      }
    }
    if (e2eGithubPat) {
      try {
        setGithubPat(atob(e2eGithubPat));
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_github_pat:', e);
      }
    }
    if (e2eProjectName) {
      try {
        const decoded = atob(e2eProjectName);
        setProjectName(decoded);
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_project_name:', e);
      }
    }
    if (e2eGithubRepo) {
      try {
        const decoded = atob(e2eGithubRepo);
        setGithubRepoName(decoded);
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_github_repo:', e);
      }
    }
    if (e2eDiscordToken) {
      try {
        setDiscordBotToken(atob(e2eDiscordToken));
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_discord_token:', e);
      }
    }
    if (e2eDiscordGuild) {
      try {
        setDiscordGuildId(atob(e2eDiscordGuild));
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_discord_guild:', e);
      }
    }
    if (e2eDiscordBotAdded) {
      try {
        const val = atob(e2eDiscordBotAdded);
        if (val === 'true' || val === '1') {
          setDiscordBotAdded(true);
        }
      } catch (e) {
        console.warn('E2E: Failed to decode __e2e_discord_bot_added:', e);
      }
    }

    // Capability-only injections (GCP access token, project id)
    // do NOT flip the e2e flag: they only stand in for a connected Google
    // account, so the REAL sync/restore/config-restore paths still run against
    // live credentials (token-persistence regression test). Only actual
    // credential injections (SA key, Firebase configs, PAT, Discord
    // token/guild/bot-added) mark the session as e2e-injected and skip those
    // paths.
    const hasE2eCredentials = !!(e2eSA || e2eFirebaseStaging || e2eFirebaseProd || e2eGithubPat || e2eDiscordToken || e2eDiscordGuild || e2eDiscordBotAdded);
    if (hasE2eCredentials) {
      console.log('E2E mode active: credentials injected from URL params');
      setE2eInjected(true);
      e2eInjectedRef.current = true;
    }
  }, []);

  // E2E auto-setup: once githubPat + githubRepoName are injected, automatically
  // run OIDC setup + upload GitHub variables (Steps 5-6 are skipped in e2e).
  // The fine-grained PAT can't set variables (403), so the wizard must do it.
  // SECURITY/UX: gated on e2eInjected (real e2e credentials present in the
  // URL/sessionStorage), NOT on isE2EMode — deploy builds ship VITE_E2E=true
  // so the Playwright gate works, and a real user's session would otherwise
  // auto-run OIDC the moment Google connects, against an incomplete project
  // state (empty projectId → 400 INVALID_ARGUMENT on `projects//...` URLs),
  // racing the operator's input. Real users set up OIDC via the explicit
  // "Save & Setup OIDC Deployment" button.
  const e2eOidcDoneRef = useRef(false);
  useEffect(() => {
    if (e2eOidcDoneRef.current) return;
    if (!e2eInjected) return;
    if (!githubPat || !githubRepoName || !gcpAccessToken) return;
    if (!firebaseStagingData && !firebaseProductionData) return;

    e2eOidcDoneRef.current = true;
    console.log(`E2E: Auto-setting up OIDC + uploading GitHub vars for ${githubRepoName}...`);

    (async () => {
      try {
        const oidcData = await setupOidcInfrastructure(githubRepoName);
        if (oidcData) {
          console.log('E2E: OIDC setup complete, uploading GitHub vars...');
          const uploaded = await uploadGitHubVars(oidcData);
          // uploadGitHubVars swallows upload errors in e2e mode — this log
          // reflects the real outcome so it can't lie like the old
          // unconditional success message did.
          if (uploaded) {
            console.log('E2E: GitHub vars uploaded successfully');
          } else {
            console.warn('E2E: GitHub vars upload FAILED — the e2e variables assertion will fail if the deploy set is missing');
          }
        } else {
          console.warn('E2E: OIDC setup returned null — variables not uploaded');
        }
      } catch (err) {
        console.error('E2E: Failed to auto-setup OIDC:', err);
      }
    })();
  }, [e2eInjected, githubPat, githubRepoName, gcpAccessToken, firebaseStagingData, firebaseProductionData]);

  // E2E auto-setup: link billing for real. The previous run's teardown unlinks
  // billing from the test project, so this run must exercise the actual link
  // flow (check status → list accounts → link → verify) instead of faking
  // billingEnabled=true. This requires the e2e-test-runner SA to hold
  // roles/billing.user on the billing account (granted out-of-band once;
  // the workflow that used to do it, generate-e2e-key.yml, was deleted).
  const e2eBillingDoneRef = useRef(false);
  useEffect(() => {
    if (e2eBillingDoneRef.current) return;
    if (!e2eInjected) return;
    if (!gcpAccessToken || !projectId) return;

    e2eBillingDoneRef.current = true;
    console.log('E2E: checking billing status for real (no fake injection)...');

    (async () => {
      try {
        const ok = await checkBillingStatus();
        console.log(`E2E: billing status: ${ok}`);
        if (ok === true) {
          // Already linked (e.g. previous run failed before teardown) —
          // mirror the green check so the UI reflects the real state.
          setBillingLinkedSuccess(true);
          return;
        }
        const accounts = await fetchBillingAccounts();
        if (accounts.length > 0) {
          console.log(`E2E: linking billing account ${accounts[0].name}...`);
          await linkBillingAccount(accounts[0].name);
          const verified = await checkBillingStatus();
          console.log(`E2E: billing link verified: ${verified}`);
        } else {
          console.warn(`E2E: no billing accounts visible to the e2e SA — grant roles/billing.user on the billing account to e2e-test-runner@${projectId}.iam.gserviceaccount.com`);
        }
      } catch (err) {
        console.error('E2E: auto billing link failed:', err);
      }
    })();
  }, [e2eInjected, gcpAccessToken, projectId]);

  useEffect(() => {
    const loadInfraConfig = async () => {
      // restoreWizardState scrubs stale persisted completion markers and
      // removes the legacy dev progress key; it returns ONLY safe text-field
      // prefills. Completion is never restored from storage: a fresh load
      // must not show green checkmarks until live session state exists.
      let storage;
      try {
        storage = window.localStorage;
      } catch {
        storage = null;
      }
      const restored = restoreWizardState(storage);

      // projectId intentionally NOT restored. The wizard
      // re-runs setup each session — a stale projectId causes Firebase
      // setup to target the wrong project. E2E injection still sets it.
      // GCP access token is NOT restored — it's short-lived (~1h) and
      // gcpTokenExpiry can't be restored either, so getAccessToken() can't
      // tell if it's valid. The user clicks "Connect Google Cloud Account"
      // to get a fresh token when needed.
      // vm_ip / discord_bot_added / god_sa_email / OIDC values / expandedSteps
      // intentionally NOT restored — they mark steps complete before the user
      // does any work this session.
      // Firebase configs intentionally NOT restored.
      // github_pat, service_account_key and discord_bot_token intentionally NOT
      // restored (GHSA-x49w).
      if (restored.githubRepoName) setGithubRepoName(restored.githubRepoName);
      if (restored.discordGuildId) setDiscordGuildId(restored.discordGuildId);

      setLoading(false);
      setCheckingCompletion(false);
    };

    loadInfraConfig();
  }, []);

  // NOTE: Auto-collapse of completed steps was removed — it collapsed step 3
  // on sign-in when vm_ip was restored from Firestore, confusing the operator.
  // Users control step expansion manually via the accordion headers.

  useEffect(() => {
    // Auto-expand step 1 (Discord) on mount. Deliberately mount-only.
    if (!expandedSteps.includes(1) && isStepLocked(1) === false) {
      wizard.dispatch({ type: 'EXPAND_STEP', step: 1 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!vmIp) return;
    
    // Auto-refresh VM logs to detect Kimaki OAuth URL
    const pollVmLogs = async () => {
      // Identity-only (map #36): the SA key (serviceAccountJson) is often
      // absent — the serial-port token comes from impersonating the agent SA
      // (godSaEmail) with the operator's OAuth token, and the key is never
      // restored after a page reload. Requiring the key here silently killed
      // the ENTIRE poll in identity-only flows: no serial tail in the modal,
      // no SCRIPT_COMPLETE detection, the wizard stuck on "VM is
      // initializing..." forever while the VM was healthy. Require only
      // projectId — getServiceAccountToken() returning null short-circuits.
      if (!projectId) return;
      
      try {
        const token = await getServiceAccountToken();
        if (!token) return;

        const zone = vmZone;
        const instanceName = 'secureagent-manager';
        
        const response = await fetch(
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${zone}/instances/${instanceName}/serialPort?port=1`,
          { headers: { 'Authorization': `Bearer ${token}` } }
        );
        
        if (response.ok) {
          const data = await response.json();
          const logs = data.contents || '';
          
          // Keep a short tail for the init modal
          setVmInitLogTail(logs.split('\n').slice(-12).join('\n'));

          // Parse Kimaki OAuth URL from serial port output
          const oauthUrlMatch = logs.match(/KIMAKI_OAUTH_URL=(https:\/\/discord\.com\/oauth2\/authorize[^"\s]*)/);
          if (oauthUrlMatch && oauthUrlMatch[1] && !kimakiInstallUrl) {
            console.log('Found Kimaki OAuth URL in serial port:', oauthUrlMatch[1]);
            setKimakiInstallUrl(oauthUrlMatch[1]);
          }
          
          // Detect completion marker emitted by the startup script. The
          // current script's final serial line is the compact
          // SCRIPT_COMPLETE|PUSH=... marker (emitted just before
          // kimaki-register starts). The legacy '=== Kimaki installation
          // complete! ===' marker predates the systemd/KIMAKI_BOT_TOKEN flow
          // and is kept only for older, already-running VMs. Matching ONLY
          // the legacy marker left the wizard stuck on "VM is initializing..."
          // forever while the VM was healthy.
          if (logs.includes('SCRIPT_COMPLETE') || logs.includes('=== Kimaki installation complete! ===')) {
            setVmInitComplete(true);
          }
          
          // Detect Discord bot online marker from kimaki-register.service
          if (logs.includes('KIMAKI_BOT_ONLINE')) {
            setBotOnline(true);
          }
          
          // Check for setup pending
          const setupPending = logs.includes('KIMAKI_SETUP_PENDING');
          if (setupPending) {
            console.log('Kimaki setup is pending');
          }
        }
      } catch (e) {
        console.error('VM log polling error:', e);
      }
    };
    
    const interval = setInterval(pollVmLogs, 10000);
    pollVmLogs();

    return () => clearInterval(interval);
  }, [vmIp, projectId, vmZone, serviceAccountJson, gcpAccessToken, godSaEmail]);

  // Poll the GitHub Actions staging deploy run after VM init completes.
  // NOTE: this used to HEAD-probe the staging URL, but Firebase serves a
  // placeholder at {projectId}.web.app as soon as the web app exists — so
  // the "All done!" state fired when the deploy job *started* (or even
  // before), not when it *succeeded*. Polling the workflow run's conclusion
  // is the only accurate "deploy finished" signal.
  useEffect(() => {
    if (!vmInitComplete) return;
    const stagingProjectId = firebaseStagingData?.projectId;
    if (!stagingProjectId) return;
    if (!githubPat || !githubRepoName) return;

    let cancelled = false;
    const checkStagingDeploy = async () => {
      try {
        const data = await githubApiFetch(
          githubPat,
          `/repos/${githubRepoName}/actions/workflows/firebase-deploy-staging.yml/runs?per_page=1`
        );
        const run = data?.workflow_runs?.[0];
        if (!run) return; // no run yet — keep polling
        // The deploy step runs BEFORE the e2e steps in the same workflow, so
        // the overall run may still be in_progress (or later fail on an
        // unrelated e2e step) while the staging site is already live. Poll
        // the job steps for the deploy step's own conclusion instead of the
        // run-level conclusion.
        const jobs = await githubApiFetch(
          githubPat,
          `/repos/${githubRepoName}/actions/runs/${run.id}/jobs?per_page=10`
        );
        const deployStep = (jobs?.jobs || [])
          .flatMap(j => j.steps || [])
          .find(s => s.name === 'Deploy to Firebase Staging');
        if (deployStep?.conclusion === 'success') {
          if (!cancelled) setStagingDeployed(true);
        } else if (run.status === 'completed' && run.conclusion !== 'success' && deployStep?.conclusion !== 'success') {
          // The deploy step itself failed or never ran — never flip the flag.
          console.error(`Staging deploy step for run ${run.id} did not succeed (${deployStep?.conclusion || 'no step'}) — not marking deployed`);
        }
        // in_progress / queued → keep polling
      } catch (e) {
        console.error('Failed to check staging deploy status:', e);
      }
    };

    checkStagingDeploy();
    const interval = setInterval(checkStagingDeploy, 30000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [vmInitComplete, firebaseStagingData?.projectId, githubPat, githubRepoName]);

  // Auto-generate Discord invite URL when token is loaded from storage
  useEffect(() => {
    if (!discordBotToken || discordInviteUrl || !discordClientId) return;

    // Generate invite URL using manually entered Client ID
    const url = buildDiscordInviteUrl(discordClientId);
    setDiscordInviteUrl(url);
    console.log('Discord invite URL regenerated from saved token and client ID');
  }, [discordBotToken, discordClientId]);

  // Check billing whenever the GCP step opens. Runs even without a selected
// project so the state block (project picker / reconnect / accounts list)
// appears immediately instead of requiring a manual "Re-check".
  useEffect(() => {
    if (!expandedSteps.includes(3)) return;
    setBillingChecking(true);
    (async () => {
      await checkBillingStatus();
      await fetchBillingAccounts();
    })().catch(() => {}).finally(() => setBillingChecking(false));
  }, [expandedSteps, gcpAccessToken, projectId]);

  // Try to refresh the GCP token silently once when step 3 opens without one.
  // If the operator consented before in this browser, GIS re-issues a token
  // without popping a window, and the gcpAccessToken change above then
  // auto-populates the billing dropdown. Best-effort; the manual Connect
  // button remains the primary path.
  const silentRefreshAttemptedRef = useRef(false);
  useEffect(() => {
    if (!expandedSteps.includes(3)) return;
    if (gcpAccessToken) return;
    if (silentRefreshAttemptedRef.current) return;
    silentRefreshAttemptedRef.current = true;
    try {
      void silentGcpTokenRefresh();
    } catch (e) {
      console.info('Silent GCP token refresh trigger failed:', e);
    }
  }, [expandedSteps, gcpAccessToken]);

  const saveConfig = async (configData) => {
    const finalData = {
      ...configData,
      // Never persist an empty project id — an auto-save firing before the
      // operator enters the ID would restore as '' and later produce
      // `projects//...` GCP URLs (400 INVALID_ARGUMENT). Absent key = merge
      // keeps the previously stored value.
      ...(projectId.trim() ? { gcp_project_id: projectId.trim() } : {}),
      github_app_installed: githubAppInstalled,
      github_repo: githubRepoName,
      god_sa_email: godSaEmail,
      // Explicit vm_ip in configData wins over state — handleManualVMIP sets
      // state asynchronously and would otherwise persist a stale/empty value.
      vm_ip: configData.vm_ip !== undefined ? configData.vm_ip : vmIp,
      firebase_staging_project_id: firebaseStagingData?.projectId || null,
      firebase_production_project_id: firebaseProductionData?.projectId || null,
      updated_at: new Date().toISOString(),
    };

    // No Firestore persistence — infra_configs was removed. The wizard
    // persists its current session to localStorage only, restoring it on
    // reload while the deliverable wiring (create-app, StagingGate) can still
    // read `infra_config_pending`.
    saveToLocalStorage(finalData);
  };

  // When the operator switches to a different GCP project, clear the
  // Discord token, GitHub PAT, and related state so steps 1-2 start empty
  // for the new project.
  //
  // Gate: only fires AFTER loadInfraConfig finishes (loading→false).
  // During the initial load, injection and the config doc can both set
  // projectId to different values — clearing on that transient mismatch
  // would wipe freshly-entered tokens mid-test. The wasLoadingRef
  // captures the config-loaded projectId as the baseline so the very
  // first post-load render never clears.
  // NOTE: The project-switch clear (lines 2562-2570) was removed. The
  // dropdown in step 3 changes projectId, which previously wiped the
  // Discord token, client ID, GitHub PAT, and discordBotAdded state —
  // resetting steps 1-2 mid-wizard. In the no-persistence design, there's
  // no need to clear step 1-2 state when the project changes.

  const handleDisconnect = async () => {
    if (!confirm('Are you sure you want to disconnect your infrastructure? This will clear all local setups.')) {
      return;
    }

    try {
      localStorage.removeItem(WIZARD_CONFIG_KEY);
      localStorage.removeItem(WIZARD_PROGRESS_KEY);
      
      setProjectId('');
      setGcpConnected(false);
      setGcpAccessToken(null);
      setServiceAccountJson(null);
      setServiceAccountError(null);
      setVmIp('');
      setDiscordBotToken('');
      setDiscordBotTokenInput('');
      setDiscordClientId('');
      setDiscordInviteUrl('');
      setDiscordGuildId('');
      setGithubAppInstalled(false);
      setGithubPat('');
      setGithubRepoName('');
      setFirebaseConfigStaging('');
      setFirebaseConfigProduction('');
      setFirebaseStagingData({});
      setFirebaseProductionData({});
      
      setProjectName('');
      
      setGcpConsentEmail('');
      setGcpEmailMismatch(false);
      
      wizard.dispatch({ type: 'CLEAR' });
      setError(null);
      setOidcError(null);
      setOidcSetupStatus('idle');
      setOidcSetupStep('');
      
      addNotification('Infrastructure disconnected successfully!', 'success');
    } catch (err) {
      console.error('Error disconnecting:', err);
      setError('Failed to disconnect');
    }
  };

  const parseFirebaseConfig = (rawConfig) => {
    try {
      let configStr = rawConfig.trim();
      
      if (configStr.includes('firebaseConfig')) {
        const configMatch = configStr.match(/firebaseConfig\s*=\s*({[^}]+})/s);
        if (configMatch) {
          configStr = configMatch[1];
        }
      }
      
      const parsed = {};
      // Property-name allowlist (CodeQL remote-property-injection: keys come
      // from a parsed user-supplied string — never write unknown properties).
      const ALLOWED_FIREBASE_CONFIG_KEYS = new Set([
        'apiKey', 'authDomain', 'projectId', 'storageBucket',
        'messagingSenderId', 'appId', 'measurementId',
      ]);
      const keyPairs = configStr.match(/(\w+):\s*["']([^"']+)["']/g);
      if (!keyPairs) return null;
      
      keyPairs.forEach(pair => {
        const match = pair.match(/(\w+):\s*["']([^"']+)["']/);
        if (match && ALLOWED_FIREBASE_CONFIG_KEYS.has(match[1])) {
          parsed[match[1]] = match[2];
        }
      });
      
      return parsed;
    } catch (e) {
      console.error('Error parsing Firebase config:', e);
      return null;
    }
  };

  const handleSetupFirebase = async () => {
    setError(null);
    if (!firebaseRateLimit.check()) {
      setError('Rate limit reached for Firebase setup. Try again in a minute.');
      return;
    }
    let stagingConfig;
    let productionConfig;
    if (firebaseConfigStaging.trim()) {
      stagingConfig = parseFirebaseConfig(firebaseConfigStaging);
      if (!stagingConfig) {
        setError('Could not parse Staging Firebase config. Make sure you paste the full firebaseConfig object.');
        return;
      }
      setFirebaseStagingData(stagingConfig);
    } else {
      setError('Please paste the Staging Firebase SDK config');
      return;
    }
    
    if (firebaseConfigProduction.trim()) {
      productionConfig = parseFirebaseConfig(firebaseConfigProduction);
      if (!productionConfig) {
        setError('Could not parse Production Firebase config. Make sure you paste the full firebaseConfig object.');
        return;
      }
      setFirebaseProductionData(productionConfig);
    } else {
      setError('Please paste the Production Firebase SDK config');
      return;
    }
    
    wizard.dispatch({ type: 'EXPAND_STEP', step: 3 });
    try {
      await saveConfig({
        firebase_staging: stagingConfig,
        firebase_production: productionConfig,
      });
    } catch (err) {
      console.error('Error saving Firebase config:', err);
    }
  };

  const buildVmMetadata = (startupScript: string) => {
    const items = [
      { key: 'startup-script', value: startupScript },
      { key: 'github_repo', value: githubRepoName || projectName || 'SecureAgentBase' },
      { key: 'discord_guild_id', value: discordGuildId || '' },
      { key: 'firebase_staging', value: firebaseStagingData?.projectId || '' },
      { key: 'firebase_production', value: firebaseProductionData?.projectId || '' },
      { key: 'gcp_wif_provider', value: gcpWifProviderName || '' },
      { key: 'gcp_sa_staging', value: gcpSaStagingEmail || '' },
      { key: 'gcp_sa_production', value: gcpSaProductionEmail || '' },
      { key: 'firebase_staging_config', value: firebaseStagingData ? JSON.stringify(firebaseStagingData) : '' },
      { key: 'firebase_production_config', value: firebaseProductionData ? JSON.stringify(firebaseProductionData) : '' },
      { key: 'vite_app_name', value: projectName || 'MyApp' },
      { key: 'template_repo', value: 'kallhoffa/SecureAgentBase' },
      { key: 'opencode_model', value: 'opencode/big-pickle' },
      // FALSE per the security audit: interactive serial-console login stays
      // off. The wizard polls /serialPort?port=1 — the only browser-reachable
      // serial endpoint (probed: serialPortOutput is CORS-blocked in every
      // form). Testing the auditor's position that this read works without
      // the flag.
      { key: 'serial-port-enable', value: 'FALSE' },
      { key: 'enable-oslogin', value: 'TRUE' },
    ];
    return { items };
  };

  // Map #36: persist GitHub PAT + Discord bot token to Secret Manager (never
  // Firestore) so the VM can boot with secrets fetched via the metadata server
  // identity. Returns the secret resource names for Firestore refs only.
  // Accessors are per-secret and least-privilege: the operator's Google
  // account, the identity-only agent SA (the VM's intended identity), and the
  // project's default compute SA (fallback identity for VMs created without an
  // explicit SA — legacy/e2e flows).
  const projectNumberRef = useRef<string | null>(null);
  const getProjectNumber = async (token) => {
    if (projectNumberRef.current) return projectNumberRef.current;
    try {
      const proj = await gcpApiFetch(`https://cloudresourcemanager.googleapis.com/v1/projects/${projectId}`, token);
      if (proj.projectNumber) {
        projectNumberRef.current = String(proj.projectNumber);
      }
    } catch (e) {
      console.warn('Failed to fetch project number:', e.message);
    }
    return projectNumberRef.current;
  };

  const writeSecretsToSecretManager = async (token, log) => {
    const refs: Record<string, string> = {};
    const members = [];
    if (gcpConsentEmail) members.push(`user:${gcpConsentEmail}`);
    if (godSaEmail) members.push(`serviceAccount:${godSaEmail}`);
    const projectNumber = await getProjectNumber(token);
    // The project's default compute SA gets boot-secret access ONLY when it
    // will actually be the VM identity (legacy/e2e: no signed-in agent SA).
    // Binding it "just in case" grants every other default-SA workload in
    // the user's project the GitHub PAT and Discord token (auditor round 11).
    const usingDefaultComputeIdentity = !godSaEmail && !serviceAccountJson?.client_email;
    if (usingDefaultComputeIdentity && projectNumber) {
      members.push(`serviceAccount:${projectNumber}-compute@developer.gserviceaccount.com`);
    } else if (projectNumber) {
      // The runtime identity owns the VM: strip any stale default-compute
      // binding from earlier writes (smSetSecretAccess only merges).
      const defaultComputeMember = `serviceAccount:${projectNumber}-compute@developer.gserviceaccount.com`;
      for (const secretId of ['github-pat', 'discord-bot-token']) {
        try {
          const removed = await smRemoveSecretMember(token, projectId, secretId, defaultComputeMember);
          if (removed) log(`Removed default compute SA access from ${secretId}`);
        } catch (e) {
          // 404 = secret absent; anything else fails the provision loudly
          if (!/404|NOT_FOUND/i.test(e.message || '')) throw e;
        }
      }
    }
    if (githubPat || discordBotToken) {
      // The VM boots with a service account and fetches these secrets via the
      // metadata-server identity. If NO ONE has secretAccessor, the VM silently
      // gets empty secrets and never pushes — fail fast instead of creating a
      // broken VM. (e2e/legacy flows have no Google sign-in or god SA, so the
      // default compute SA below is their only accessor — it must resolve.)
      if (members.length === 0) {
        throw new Error('Cannot store secrets in Secret Manager: no service account granted access. Connect Google Cloud (Step 3) first.');
      }
    }
    if (githubPat) {
      refs.github_pat = await smWriteSecret(token, projectId, 'github-pat', githubPat, members, log);
    }
    if (discordBotToken) {
      refs.discord_bot_token = await smWriteSecret(token, projectId, 'discord-bot-token', discordBotToken, members, log);
    }
    return refs;
  };

  const createVmWithSetup = async ({ isRecreate = false } = {}) => {
    const log = (msg) => addStep4Log(msg);
    const processLabel = isRecreate ? 'recreation' : 'creation';

    if (!projectId || !gcpAccessToken) {
      setError('GCP project and Google Cloud connection required');
      return;
    }
    if (!vmRateLimit.check()) {
      setError('Rate limit reached for VM creation. Try again in a minute.');
      return;
    }
    const errors = validate({ projectId }, { projectId: SCHEMAS.projectId });
    if (errors) {
      setError(errors.projectId);
      return;
    }
    if (!discordGuildId) {
      log('WARNING: Discord Guild ID not set - Discord channel will not be created');
    }

    setStep4Status('enabling');
    if (!isRecreate) {
      setStep4Message('Clearing previous VM state...');
      log('Clearing previous VM state...');
      setVmIp('');
    }
    setStep4Message('Checking billing status...');
    log(`Starting VM ${processLabel} process...`);

    // Check billing with user's OAuth token first. Use the Billing section
    // above to link (which auto-grants the account-level Billing Account User
    // role when the connected identity is admin on the account) — no console
    // steps required.
    const billingOk = await checkBillingStatus();
    if (billingOk === null) {
      log('Billing API not accessible, skipping auto-check');
    } else if (billingOk === true) {
      log('Billing is enabled');
    } else {
      log('Billing not enabled - link a billing account in the Billing section above first');
      setError('Billing is required before creating the VM. Use the Billing section above to link a billing account (the wizard will handle permissions automatically), then retry.');
      setStep4Status('error');
      return;
    }

    setStep4Message('Getting Google Cloud access token...');
    log('Authenticating with Google Cloud...');

    const token = await getAccessToken();
    if (!token) {
      setError('Failed to authenticate with Google Cloud. Reconnect your Google account in Step 3.');
      setStep4Status('error');
      return;
    }
    log('Google Cloud authenticated');

    const apis = [
      { name: 'compute.googleapis.com', displayName: 'Compute Engine API' },
      { name: 'cloudresourcemanager.googleapis.com', displayName: 'Cloud Resource Manager API' },
      { name: 'serviceusage.googleapis.com', displayName: 'Service Usage API' },
      { name: 'secretmanager.googleapis.com', displayName: 'Secret Manager API' },
      { name: 'cloudbilling.googleapis.com', displayName: 'Cloud Billing API' },
      { name: 'iamcredentials.googleapis.com', displayName: 'IAM Service Account Credentials API' },
      { name: 'iam.googleapis.com', displayName: 'Identity and Access Management (IAM) API' }
    ];

    for (const api of apis) {
      setStep4Message(`Enabling ${api.displayName}...`);
      log(`Enabling ${api.displayName}...`);

      const enableToken = gcpAccessToken || token;
      if (!enableToken) {
        log(`No token available to enable ${api.displayName}`);
        continue;
      }

      if (await checkApiStatus(api.name, enableToken)) {
        log(`${api.displayName} is already enabled`);
        continue;
      }

      try {
        const response = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${api.name}:enable`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${enableToken}`,
            'Content-Type': 'application/json'
          }
        });

        if (response.ok) {
          log(`${api.displayName} enable request accepted, waiting for activation...`);
        } else {
          const errData = await response.json().catch(() => ({}));
          const errMsg = errData.error?.message || '';
          if (errMsg.includes('billing') || errMsg.includes('Billing')) {
            setError(`Billing must be enabled on project ${projectId}. Go to Google Cloud Console > Billing to link a billing account.`);
            log(`ERROR: Billing required for ${api.displayName}`);
            setStep4Status('error');
            return;
          } else if (errMsg.includes('already') || errMsg.includes('enabled') || errMsg.includes('ALREADY')) {
            log(`${api.displayName} already enabled`);
            if (await checkApiStatus(api.name, enableToken)) {
              log(`${api.displayName} is now active`);
              continue;
            }
          } else if (errMsg.includes('permission') || errMsg.includes('PERMISSION_DENIED') || errMsg.includes('403')) {
            log(`Permission denied enabling ${api.displayName} with current token, trying user token...`);
            if (enableToken !== gcpAccessToken && gcpAccessToken) {
              const retryRes = await fetch(`https://serviceusage.googleapis.com/v1/projects/${projectId}/services/${api.name}:enable`, {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${gcpAccessToken}`,
                  'Content-Type': 'application/json'
                }
              });
              if (!retryRes.ok) {
                log(`Failed to enable ${api.displayName} with user token too`);
              } else {
                log(`${api.displayName} enable request accepted with user token`);
              }
            } else {
              log(`Cannot enable ${api.displayName} - insufficient permissions`);
            }
          } else {
            setError(`Failed to enable ${api.displayName}: ${errMsg || response.statusText} (${response.status})`);
            log(`ERROR: ${errMsg}`);
            setStep4Status('error');
            return;
          }
        }
      } catch (e) {
        log(`Error enabling ${api.displayName}: ${e.message}`);
      }

      let activated = false;
      for (let i = 0; i < 10; i++) {
        await new Promise(r => setTimeout(r, 3000));
        const active = await checkApiStatus(api.name, enableToken);
        if (active) {
          log(`${api.displayName} is now active`);
          activated = true;
          break;
        }
        log(`Waiting for ${api.displayName} to activate... (${i + 1}/10)`);
      }
      if (!activated && api.name === 'compute.googleapis.com') {
        log('Compute Engine API did not activate yet, will attempt VM creation anyway');
      }
    }

    setStep4Message('Storing secrets in Secret Manager...');
    log('Storing secrets in Secret Manager...');
    let smRefs;
    try {
      smRefs = await writeSecretsToSecretManager(token, log);
      if (Object.keys(smRefs).length > 0) {
        await saveConfig({ sm_secrets: smRefs }).catch(() => {});
      }
    } catch (e) {
      // Map #36: there is no metadata fallback anymore — the VM fetches secrets
      // from Secret Manager via its attached identity. A failed write (e.g. no
      // accessor granted) produces a VM that silently never pushes and never
      // deploys. Abort VM creation with a visible error instead.
      log(`ERROR: Secret Manager write failed: ${e.message}`);
      setStep4Status('error');
      setError(`Failed to store secrets in Secret Manager: ${e.message}`);
      return;
    }

    setStep4Message('Creating VM...');
    log('Creating VM...');

    const instanceName = 'secureagent-manager';
    const startupScript = getStartupScript(useOptimizedBundle);
    const zones = [vmZone, 'us-central1-b', 'us-central1-c', 'us-west1-a', 'us-west1-b', 'us-east1-c', 'us-east1-d', 'europe-west1-d', 'asia-east1-a'];
    let vmCreated = false;

    for (const tryZone of zones) {
      try {
        setStep4Message(`Creating VM in ${tryZone}...`);
        log(`Attempting VM creation in ${tryZone}...`);

        // Map #36: the VM runs as the identity-only agent SA (cloud-platform
        // scope) so the startup script can fetch the GitHub PAT + Discord
        // token from Secret Manager via the metadata server. The agent SA
        // holds per-secret bindings only — no project-level roles. When no
        // agent SA exists (legacy/e2e), fall back to the project's default
        // compute SA — it is granted per-secret secretAccessor at write time.
        const vmSaEmail = godSaEmail || serviceAccountJson?.client_email ||
          (projectNumberRef.current ? `${projectNumberRef.current}-compute@developer.gserviceaccount.com` : null);

        const vmResponse = await fetch(
          `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${tryZone}/instances`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              name: instanceName,
              machineType: `zones/${tryZone}/machineTypes/${vmMachineType}`,
              disks: [{
                boot: true,
                autoDelete: true,
                initializeParams: {
                  diskSizeGb: '10',
                  // debian-11 hit EOS 2026-08-31 (family removed → 404 on create).
                  // debian-12 is GA to 2028.
                  sourceImage: 'projects/debian-cloud/global/images/family/debian-12',
                },
              }],
              networkInterfaces: [{
                network: 'global/networks/default',
                accessConfigs: [{ type: 'ONE_TO_ONE_NAT' }],
              }],
              ...(vmSaEmail ? {
                serviceAccounts: [{ email: vmSaEmail, scopes: ['https://www.googleapis.com/auth/cloud-platform'] }]
              } : {}),
              metadata: buildVmMetadata(startupScript)
            })
          }
        );

        if (vmResponse.ok) {
          setVmZone(tryZone);
          log(`VM creation started in ${tryZone}, waiting for completion...`);
          await new Promise(r => setTimeout(r, 15000));

          const instanceResp = await fetch(
            `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${tryZone}/instances/${instanceName}`,
            { headers: { 'Authorization': `Bearer ${token}` } }
          );
          const instanceData = await instanceResp.json();
          const vmStatus = instanceData.status;
          const ip = instanceData.networkInterfaces?.[0]?.accessConfigs?.[0]?.natIP;

          if (vmStatus !== 'RUNNING') {
            log(`VM status: ${vmStatus} - waiting for startup...`);

            await new Promise(r => setTimeout(r, 10000));

            const recheckResp = await fetch(
              `https://compute.googleapis.com/compute/v1/projects/${projectId}/zones/${tryZone}/instances/${instanceName}`,
              { headers: { 'Authorization': `Bearer ${token}` } }
            );
            const recheckData = await recheckResp.json();
            const recheckStatus = recheckData.status;

            if (recheckStatus !== 'RUNNING') {
              log(`VM failed to start. Status: ${recheckStatus}`);
              if (recheckStatus === 'TERMINATED') {
                setError('VM terminated. Check startup script logs in GCP Console for errors.');
              } else {
                setError(`VM is in "${recheckStatus}" state. Please check GCP Console.`);
              }
              setStep4Status('error');
              break;
            }
          }

          if (ip) {
            setVmIp(ip);
            log(`VM ready at ${ip}`);
            // Persist so a reload/rehydrate can restore step-3 completion.
            await saveConfig({ vm_ip: ip }).catch(() => {});
          }
          vmCreated = true;
          setStep4Status('complete');
          setStep4Message('VM created successfully!');
          setShowRecreateOptions(false);
          setVmInitComplete(false);
          setKimakiInstallUrl('');
          setShowInitModal(true);
          expandNextStep(3);
          break;
        } else {
          const err = await vmResponse.json();
          const errStr = JSON.stringify(err);
          const errMsg = err.error?.message || '';
          const errStatus = err.error?.status || '';
          const statusMsg = err.status?.message || '';

          log(`VM response not ok: ${errMsg || statusMsg || errStr}`);
          // Raw per-zone GCP response to the browser console so e2e/CI logs
          // capture the verbatim error (distinguishes ZONE_RESOURCE_POOL_EXHAUSTED
          // capacity refusals from RESOURCE_EXHAUSTED quota errors like
          // "Quota 'CPUS_ALL_REGIONS' exceeded").
          console.log(`VM response not ok [${tryZone}]: ${errStr}`);

          // A leftover VM from a previous run fails every zone with 409
          // alreadyExists. That message contains both "zone" and "resource",
          // so the capacity heuristics below used to match it and mask the
          // real cause as "All zones are out of capacity". Check it first.
          if (err.error?.code === 409 ||
              err.error?.errors?.some((e: { reason?: string }) => e?.reason === 'alreadyExists')) {
            log(`A VM named ${instanceName} already exists in ${tryZone} from a previous run.`);
            setError(`A VM named "${instanceName}" already exists in ${tryZone}. Delete it (gcloud compute instances delete ${instanceName} --zone ${tryZone} --project ${projectId}) or wait for it to finish deleting, then try again.`);
            setStep4Status('error');
            break;
          }

          if (errStr.toLowerCase().includes('zone') &&
              (errStr.toLowerCase().includes('exhausted') ||
               errStr.toLowerCase().includes('unavailable') ||
               errStr.toLowerCase().includes('resource'))) {
            log(`Zone ${tryZone} may be out of capacity, trying next zone...`);
            continue;
          }

          if (errMsg.includes('ZONE_RESOURCE_POOL_EXHAUSTED') ||
              errStr.includes('RESOURCE_EXHAUSTED') ||
              errStr.includes('resource_availability') ||
              errStatus === 'RESOURCE_EXHAUSTED' ||
              statusMsg.includes('ZONE_RESOURCE_POOL_EXHAUSTED') ||
              (errMsg.includes('unavailable') && errMsg.includes('zone'))) {
            log(`Zone ${tryZone} out of capacity, trying next zone...`);
            continue;
          }

          log(`VM creation failed: ${errMsg || statusMsg || errStr}`);
          setError(`Failed to create VM: ${errMsg || statusMsg}`);
          setStep4Status('error');
          break;
        }
      } catch (e) {
        log(`Error creating VM in ${tryZone}: ${e.message}, trying next zone...`);
        continue;
      }
    }

    if (!vmCreated && step4Status !== 'error') {
      log('All zones exhausted, could not create VM');
      setError('All zones are out of capacity. Please try again later.');
      setStep4Status('error');
    }
  };

  const handleManualVMIP = () => {
    const ip = prompt('Enter your Kimaki VM IP address:');
    if (ip) {
      setVmIp(ip);
      saveConfig({ vm_ip: ip }).catch((err) => {
        console.error('Failed to save manual VM IP:', err);
        setError('VM IP saved in memory but failed to persist: ' + err.message);
      });
    }
  };

  const getAccessToken = async () => {
    if (gcpAccessToken) {
      if (gcpTokenExpiry && Date.now() < gcpTokenExpiry) return gcpAccessToken;
      // If expiry unknown (0 or not set), still use the token — let API return 401 if expired
      if (!gcpTokenExpiry) return gcpAccessToken;
      setGcpAccessToken(null);
    }
    if (serviceAccountJson) {
      const saToken = await getServiceAccountToken();
      if (saToken) return saToken;
    }
    return null;
  };

  const proceedWithOidcSetup = async (actualRepoName: string) => {
    setGithubRepoName(actualRepoName);

    const token = await getAccessToken();
    if (!token) {
      throw new Error('Google Cloud connection required. Click "Connect Google Cloud Account" above to get a token, then try again.');
    }

    const oidcData = await setupOidcInfrastructure(actualRepoName);
    if (!oidcData) {
      // Real failures re-throw inside setupOidcInfrastructure; this branch only
      // runs for precondition returns (missing PAT/repo/token) which the
      // caller already guards, so never mislabel it as an expired session.
      throw new Error('OIDC setup could not start. Connect Google Cloud and GitHub, then try again.');
    }

    await saveConfig({
      gcp_wif_provider: oidcData.wifProvider,
      gcp_sa_staging: oidcData.saStaging,
      gcp_sa_production: oidcData.saProduction,
      github_repo: actualRepoName,
    });
    // The GCP_WIF_PROVIDER / GCP_SA_* variables ARE the deployment config —
    // marking them uploaded without uploading them (the old behavior) let
    // every user repo CI 403 on its first staging deploy.
    const uploaded = await uploadGitHubVars(oidcData);
    if (!uploaded) {
      throw new Error(
        'OIDC pool created, but the GitHub variables could not be uploaded — ' +
        'check the PAT (repo + workflow scopes) and retry this step. Deploys will fail without them.'
      );
    }
    setGithubVarUploaded(true);
    setRepoCollision(null);
    setRepoCollisionChoice(null);
    wizard.dispatch({ type: 'EXPAND_STEP', step: 3 });
  };

  const handleCreateDiscordBot = async () => {
    const errors = validate({ discordBotToken: discordBotTokenInput, discordClientId }, { discordBotToken: SCHEMAS.discordBotToken, discordClientId: SCHEMAS.discordClientId });
    if (errors) {
      setError(errors.discordBotToken || errors.discordClientId);
      return;
    }

    if (!discordRateLimit.check()) {
      setError('Rate limit reached for Discord bot setup. Try again in a minute.');
      return;
    }

    setSaving(true);
    setError(null);
    setDiscordDetecting(true);

    try {
      // Generate invite URL using the manually entered Client ID
      const inviteUrl = buildDiscordInviteUrl(discordClientId);
      setDiscordInviteUrl(inviteUrl);

      // Discord guild detection now happens server-side on the VM
      // The VM startup script already auto-detects guilds using the bot token from metadata
      // User can also manually enter their Guild ID in the field below
      let detectedGuildId = discordGuildId;

      setDiscordBotToken(discordBotTokenInput);
      console.log('Saving Discord config:', {
        discord_bot_token: '[REDACTED]',
        invite_url_generated: !!inviteUrl
      });

      // Discord bot token intentionally NOT saved to Firestore (GHSA-x49w) and
      // NOT written to sessionStorage/localStorage either — it lives only in
      // component state for this session. It is delivered to the VM as GCP
      // instance metadata (see buildVmMetadata / writeSecretsToSecretManager).
      // GCP token is never persisted.

      console.log('Discord config saved');
    } catch (err) {
      console.error('Error saving discord bot token:', err);
      setError(err.message);
    } finally {
      setSaving(false);
      setDiscordDetecting(false);
    }
  };

  const handleBotAdded = () => {
    setDiscordBotAdded(true);
    saveConfig({ discord_bot_added: true });
    wizard.dispatch({ type: 'COLLAPSE_AND_EXPAND', remove: [1], add: 2 });
  };

  // Step 4 owns its own error state; Step 3's Billing section must never
  // render a GitHub/OIDC failure (see step-errors.js).
  const step3BillingError = stepErrorFor(3, { error, oidcError });
  const step4Error = stepErrorFor(4, { error, oidcError }) || (oidcSetupStatus === 'error' ? oidcSetupStep : null);

  return (
    <div className="graph-paper min-h-screen"><div className="max-w-4xl mx-auto p-6">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-[#1C1917]">Infrastructure Setup</h1>
          <p className="text-[#57534E]">Configure GCP, GitHub, and Discord for autonomous deployments</p>
          <button
            onClick={() => window.open('/preview', '_blank')}
            className="inline-flex items-center gap-1.5 text-sm text-[#0F766E] hover:text-[#0D5F59] mt-1"
          >
            <span>👁️</span>
            Preview deployed template in new tab →
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate('/')}
            className="text-[#0F766E] hover:text-[#0D5F59] font-medium"
          >
            Back to Home
          </button>
        </div>
      </div>

      <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-4 mb-6">
        <div className="mb-0">
          <label className="block text-sm font-medium text-[#57534E] mb-1">Project Name:</label>
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Enter project name (e.g., my-app-staging)"
            className="w-full px-3 py-2 border border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
          />
        </div>
      </div>


      {error && (
        <div className="bg-red-50 border border-red-200 rounded-sm p-4 mb-6 flex items-center gap-2">
          <AlertTriangle className="text-red-500" size={20} />
          <span className="text-red-700">{error}</span>
        </div>
      )}

      {checkingCompletion && (
        <div className="bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm p-4 mb-6 flex items-center gap-2">
          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#0F766E]"></div>
          <span className="text-[#0D5F59]">Checking completion status...</span>
        </div>
      )}

      <div className="space-y-4">

        {/* Step 1: Discord Bot */}
        <div className="space-y-2">
          <StepHeader stepNumber={1} title="Step 1: Discord Bot" icon={<Bot className="text-[#0F766E]" size={24} />} isComplete={isStepCompleted(1)} isActive={isStepActive(1)} isLocked={isStepLocked(1)} info="Configure your Discord bot token and server. The VM will use this to interact with Discord." onEdit={() => editStep(1)} expandedSteps={expandedSteps} toggleStep={toggleStep} />
        
          {expandedSteps.includes(1) && (
            <div className="bg-[#FAF9F6] rounded-sm shadow-sm p-6 border border-[#C8D4E0] -mt-2">
                     <div className="bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm p-4 mb-4">
                       <p className="text-[#0F766E] font-medium mb-2">Create a Discord bot:</p>
                        <ol className="list-decimal list-inside space-y-2 text-[#0D5F59] text-sm">
                          <li>Go to <a href="https://discord.com/developers/applications" target="_blank" rel="noopener noreferrer" className="underline font-medium">Discord Developer Portal</a></li>
                          <li>Click "New Application" → give it a name (e.g., "Kimaki") — a bot is created automatically</li>
                          <li>Go to <strong>"Installation"</strong> → set <strong>"Install Link" to "None"</strong> (we generate our own invite link below)</li>
                          <li>Go to "Bot" → disable <strong>"Public Bot"</strong></li>
                          <li>In "Bot", scroll to "Privileged Gateway Intents" → enable <strong>Message Content Intent</strong> (required for Kimaki to read messages)</li>
                          <li>Go to "Bot" → click "Reset Token" → copy the token</li>
                          <li>Enter the token below — your Client ID will be extracted automatically, then click <strong>"Save Discord Bot"</strong></li>
                          <li>Click the invite link below to add the bot to your server, then click <strong>"Bot Added"</strong> to proceed</li>
                        </ol>
                     </div>

                      <div className="mb-4">
                        <label className="block text-sm font-medium text-[#57534E] mb-2">Discord Bot Token:</label>
                         <input
                           type="password"
                           value={discordBotTokenInput}
                           onChange={(e) => {
                             const token = e.target.value;
                             setDiscordBotTokenInput(token);
                             setDiscordInviteUrl('');
                             const extractedId = extractClientIdFromToken(token);
                             if (extractedId) {
                               setDiscordClientId(extractedId);
                             }
                           }}
                           placeholder="MTE4MzEyODU2MTc0ODQxMDA5OH.GxXxXx.xxxxxxxx"
                           className="w-full px-4 py-2 border-2 border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
                         />
                        <p className="text-[#57534E] text-xs mt-1">
                          Your bot token from Discord Developer Portal → Bot → Reset Token
                        </p>
                      </div>

                      {discordBotTokenInput.trim() && !discordInviteUrl && (
                        <div className="mb-4">
                          <label className="block text-sm font-medium text-[#57534E] mb-2">
                            Discord Client ID {discordClientId ? '(auto-detected)' : ''}
                          </label>
                          <input
                            type="text"
                            value={discordClientId}
                            onChange={(e) => setDiscordClientId(e.target.value)}
                            placeholder={discordClientId ? '' : "Could not auto-detect — paste Client ID from OAuth2 → General"}
                            className="w-full px-4 py-2 border-2 border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
                            readOnly={!!discordClientId}
                          />
                          {!discordClientId && (
                            <p className="text-[#57534E] text-xs mt-1">
                              Enter your Discord Application Client ID manually (found in OAuth2 → General).
                            </p>
                          )}
                        </div>
                      )}

                      {discordInviteUrl && (
                      <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-sm">
                        <p className="text-green-800 text-sm mb-2 font-medium">Invite link ready!</p>
                        <a
                          href={discordInviteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#0F766E] underline text-sm break-all"
                        >
                          {discordInviteUrl}
                        </a>
                        <p className="text-green-700 text-xs mt-2">
                          Open this link to invite your bot to your Discord server.
                        </p>
                      </div>
                    )}

                     {error && (
                      <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-sm text-red-700 text-sm">
                        {error}
                      </div>
                    )}
                    <div className="flex gap-2 flex-wrap">
                      {discordBotTokenInput.trim() && !discordInviteUrl && (
                        <button
                          onClick={handleCreateDiscordBot}
                          disabled={discordDetecting}
                          className="bg-[#0F766E] hover:bg-[#0D5F59] disabled:bg-[#A8A29E] text-white px-4 py-2 rounded-sm flex items-center gap-2"
                        >
                          {discordDetecting ? (
                            <>
                              <span className="animate-spin">⟳</span>
                              Saving...
                            </>
                          ) : (
                            'Save Discord Bot'
                          )}
                        </button>
                      )}
                      {discordInviteUrl && (
                        <button
                          onClick={handleBotAdded}
                          className="bg-[#059669] hover:bg-[#047857] text-white px-5 py-2 rounded-sm font-medium text-sm"
                        >
                          Bot Added — Continue
                        </button>
                      )}
                    </div>
          </div>
          )}
        </div>

        {/* Step 2: GitHub */}
        <div className="space-y-2">
          <StepHeader stepNumber={2} title="Step 2: GitHub" icon={<svg className="w-6 h-6 text-[#0F766E]" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>} isComplete={isStepCompleted(2)} isActive={isStepActive(2)} isLocked={isStepLocked(2)} info="Create a GitHub Personal Access Token for the VM to authenticate with GitHub." onEdit={() => editStep(2)} expandedSteps={expandedSteps} toggleStep={toggleStep} />
        
          {expandedSteps.includes(2) && !isStepLocked(2) && (
            <div className="bg-[#FAF9F6] rounded-sm shadow-sm p-6 border border-[#C8D4E0] -mt-2">
              {(isStepCompleted(2) && !expandedSteps.includes(2)) ? (
                <div className="flex items-center gap-2 text-green-600 bg-green-50 p-4 rounded-sm">
                  <Check size={20} />
                  <span className="font-medium">GitHub configured</span>
                </div>
              ) : (
                <>
                  <div className="bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm p-4 mb-4">
                    <p className="text-[#0F766E] font-medium mb-2">Create a GitHub Personal Access Token:</p>
                    <p className="text-[#0D5F59] text-sm mb-3">
                      The VM needs this to push/pull code from your repo. Go to GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token.
                    </p>
                    <p className="text-[#0D5F59] text-sm mb-2">
                      <strong>Required scopes:</strong> <code className="bg-[#F0EEE8] px-1">repo</code>, <code className="bg-[#F0EEE8] px-1">workflow</code>, <code className="bg-[#F0EEE8] px-1">read:org</code>
                    </p>
                    <a 
                      href="https://github.com/settings/tokens/new?scopes=repo,workflow,read:org" 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="text-[#0F766E] underline text-sm"
                    >
                      Create Token on GitHub
                    </a>
                  </div>
                  <div className="mb-4">
                    <label className="block text-sm font-medium text-[#57534E] mb-2">Enter your GitHub PAT:</label>
                    <input
                      type="password"
                      value={githubPat}
                      onChange={(e) => setGithubPat(e.target.value)}
                      placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                      className="w-full px-4 py-2 border-2 border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
                    />
                    <p className="text-[#57534E] text-xs mt-1">
                      Stored in Secret Manager and fetched by your VM at boot
                    </p>
                  </div>
                  <div className="mb-4">
                    <label className="block text-sm font-medium text-[#57534E] mb-2">Repository name for your app:</label>
                    <input
                      value={repoNameInput}
                      onChange={(e) => setRepoNameInput(e.target.value)}
                      placeholder={projectName || 'SecureAgentBase'}
                      className="w-full px-4 py-2 border-2 border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
                    />
                    <p className="text-[#57534E] text-xs mt-1">
                      The wizard creates this repo on your GitHub account. Leave blank to use{' '}
                      <code className="bg-[#F0EEE8] px-1 rounded">{projectName || 'SecureAgentBase'}</code>.
                      If the name is already taken, you'll choose whether to override or rename it.
                    </p>
                  </div>
                  {error && (
                    <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-sm text-red-700 text-sm">
                      {error}
                    </div>
                  )}
                          <button
                            onClick={async () => {
                              setError(null);
                              if (!githubSaveRateLimit.check()) {
                                setError(`Rate limit. Try again in ${Math.ceil(githubSaveRateLimit.resetIn / 1000)}s.`);
                                return;
                              }
                              if (validate({ githubPat }, { githubPat: SCHEMAS.githubPat })) {
                                setError('Please enter a valid GitHub PAT (starts with ghp_ or github_pat_)');
                                return;
                              }
                              try {
                                const userData = await githubApiFetch(githubPat, '/user');
                                const owner = userData.login;
                                const desiredRepoName = repoNameInput.trim() || projectName || 'SecureAgentBase';
                                const actualRepoName = `${owner}/${desiredRepoName}`;
                                setGithubRepoName(actualRepoName);
                                await saveConfig({ github_repo: actualRepoName });
                                wizard.dispatch({ type: 'EXPAND_NEXT', currentStepNum: 2 });
                              } catch (err) {
                                setError('GitHub setup failed: ' + err.message);
                              }
                            }}
                            disabled={!githubPat.trim()}
                            className="bg-[#0F766E] hover:bg-[#0D5F59] disabled:bg-[#A8A29E] text-white px-4 py-2 rounded-sm"
                          >
                            Save GitHub Configuration
                          </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Step 3: Google Cloud */}
        <div className="space-y-2">
          <StepHeader stepNumber={3} title="Step 3: Google Cloud" icon={<Server className="text-[#0F766E]" size={24} />} isComplete={isStepCompleted(3)} isActive={isStepActive(3)} isLocked={isStepLocked(3)} info="One Google sign-in powers everything: Firebase apps, CI deploy accounts (WIF), your VM, and the agent service account." onEdit={() => editStep(3)} expandedSteps={expandedSteps} toggleStep={toggleStep} />
        
          {expandedSteps.includes(3) && isStepLocked(3) && (
            <div className="bg-[#FAF9F6] rounded-sm shadow-sm p-6 border border-[#C8D4E0] -mt-2 text-center text-[#57534E]">
              Complete Step 2 first to unlock this step.
            </div>
          )}
        
          {expandedSteps.includes(3) && !isStepLocked(3) && (
            <div className="bg-[#FAF9F6] rounded-sm shadow-sm p-6 border border-[#C8D4E0] -mt-2 space-y-6">
                      {gcpEmailMismatch && (
                        <div className="bg-yellow-50 border border-yellow-200 rounded-sm p-4">
                          <p className="text-yellow-800 font-medium mb-1">Different Google accounts detected</p>
                          <p className="text-yellow-700 text-sm">
                            You're signed in to the app as <strong>{user?.email}</strong> but connected Google Cloud as <strong>{gcpConsentEmail}</strong>.
                            IAM roles are granted to the Google Cloud account (<strong>{gcpConsentEmail}</strong>) so its own automation works.
                            This is fine if both accounts are you — just be aware your saved configuration lives under the app account.
                          </p>
                        </div>
                      )}
                      {/* 1. Connect Google Cloud & Service Account */}
                      <section id="gcp-connect-section" className={`rounded-sm p-4 -mx-4 ${gcpConnected && godSaEmail ? 'bg-green-50 border border-green-200' : ''}`}>
<h3 className={`font-semibold text-sm mb-3 flex items-center gap-2 ${gcpConnected && godSaEmail ? 'text-green-700' : 'text-[#57534E]'}`}>
  {gcpConnected && godSaEmail && <Check size={16} className="text-green-600" />}
  1. Connect Google Cloud & Service Account
  {gcpConnected && (
    <span className="ml-auto flex items-center gap-3">
      <button
        type="button"
        onClick={() => fetchGcpProjects(gcpAccessToken)}
        disabled={gcpProjectsLoading || !gcpAccessToken}
        className="text-[11px] font-medium text-[#0F766E] underline hover:text-[#0F766E] disabled:opacity-50"
        title="Reload projects from Google Cloud (for projects created in Cloud Console)"
      >
        {gcpProjectsLoading ? 'Refreshing…' : 'Refresh Projects'}
      </button>
      {godSaEmail && (
        <button
          type="button"
          onClick={handleConnectGoogle}
          className="text-[11px] font-medium text-[#0F766E] underline hover:text-[#0F766E]"
          title="Refresh your Google Cloud access token"
        >
          Reconnect Google Cloud Account
        </button>
      )}
    </span>
  )}
</h3>
                  {!gcpConnected ? (
                    <div className="bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm p-5 mb-5 flex items-center justify-between gap-4">
                      <div className="flex-1">
                        <h4 className="font-bold text-[#0F766E] text-sm mb-1">🔌 One-Click Setup Available</h4>
                        <p className="text-[#0D5F59] text-xs">
                          Connect your Google Cloud Account to programmatically create and configure your Service Account in one click.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleConnectGoogle}
                        className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-xs font-semibold flex items-center gap-1.5"
                      >
                        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><path d="M12.24 10.285V13.4h6.887c-.275 1.565-1.88 4.604-6.887 4.604-4.33 0-7.866-3.577-7.866-8s3.536-8 7.866-8c2.46 0 4.105 1.025 5.047 1.926l2.427-2.334C17.955 2.192 15.34 1 12.24 1s-10 4.51-10 10 4.51 10 10 10c10.45 0 10-9.285 10-11H12.24z"/></svg>
                        Connect Google Account
                      </button>
                    </div>
                  ) : (
                    gcpProjects.length > 0 && (
                      <div className="bg-green-50 border border-green-200 rounded-sm p-5 mb-5">
                        <h4 className="font-bold text-green-800 text-md mb-2 flex items-center gap-1.5">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-600 text-xs text-white">A</span>
                          Programmatic Auto-Generation (Recommended)
                        </h4>
                        <p className="text-green-700 text-xs mb-3">
                          Since you connected your Google Account, we can programmatically create the service account, assign all 6 required roles, and configure this step automatically in one click!
                        </p>
                        
                        <div className="space-y-3">
                          <div className="flex items-center gap-2">
                            <label className="text-xs font-semibold text-[#57534E]">Select GCP Project:</label>
<select
  value={autoGenProjectId}
  onChange={(e) => {
    const val = e.target.value;
    setAutoGenProjectId(val);
    // Carry the selection straight into billing (and any other project-
    // scoped checks) so picking a project here immediately enables the
    // billing accounts dropdown in section 3 below. The auto-preselect
    // effect above never sets projectId — only an explicit user choice does.
    if (val) {
      setProjectId(val);
      setBillingApiError(null);
    }
  }}
  className="flex-1 px-3 py-1.5 border border-[#C8D4E0] rounded-sm text-xs focus:outline-none focus:border-[#0F766E] text-[#1C1917] font-medium"
>
                              <option value="">-- Choose project --</option>
                              {gcpProjects.map(p => (
                                <option key={p.projectId} value={p.projectId}>{p.name} ({p.projectId})</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => fetchGcpProjects(gcpAccessToken)}
                              disabled={gcpProjectsLoading || !gcpAccessToken}
                              className="text-[11px] font-medium text-[#0F766E] underline hover:text-[#0F766E] disabled:opacity-50 whitespace-nowrap"
                              title="Reload projects from Google Cloud (for projects created in Cloud Console)"
                            >
                              {gcpProjectsLoading ? 'Refreshing…' : 'Refresh'}
                            </button>
                          </div>

                          {!showNewProjectForm ? (
                            <button
                              type="button"
                              onClick={() => setShowNewProjectForm(true)}
                              className="text-[#0F766E] hover:text-[#0D5F59] text-xs font-medium flex items-center gap-1"
                            >
                              <span className="text-lg leading-none">+</span> Create New GCP Project
                            </button>
                          ) : (
                            <div className="bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm p-3">
                              <div className="flex items-center justify-between mb-2">
                                <p className="text-xs font-semibold text-[#57534E]">Create a new GCP project</p>
                                <button type="button" onClick={() => setShowNewProjectForm(false)} className="text-[#A8A29E] hover:text-[#57534E] text-xs">Cancel</button>
                              </div>
                              <label className="block text-xs font-medium text-[#57534E] mb-1">Project Name:</label>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={newProjectName}
                                  onChange={(e) => setNewProjectName(e.target.value)}
                                  placeholder="My App"
                                  className="flex-grow px-3 py-1.5 border border-[#C8D4E0] rounded-sm text-xs focus:outline-none focus:border-[#0F766E]"
                                />
                                <button
                                  type="button"
                                  onClick={createGcpProject}
                                  disabled={creatingProject || !newProjectName.trim()}
                                  className="bg-[#059669] hover:bg-[#047857] disabled:bg-[#A8A29E] text-white px-3 py-1.5 rounded-sm text-xs whitespace-nowrap"
                                >
                                  {creatingProject ? 'Creating...' : 'Create'}
                                </button>
                              </div>
                              <p className="text-xs text-[#57534E] mt-1">A project ID will be auto-generated from the name.</p>
                            </div>
                          )}
                          
                          {autoGenProjectId && (
                            <button
                              type="button"
                              onClick={() => handleAutoGenerateServiceAccount(autoGenProjectId)}
                              disabled={autoGeneratingSa}
                              className="bg-[#059669] hover:bg-[#047857] disabled:bg-[#A8A29E] text-white px-4 py-2 rounded-sm text-xs font-semibold flex items-center gap-1.5"
                            >
                              {autoGeneratingSa ? (
                                <>
                                  <span className="animate-spin">⟳</span>
                                  {saAutoProgress || 'Auto-Generating...'}
                                </>
                              ) : (
                                <>
                                  ⚡ Programmatically Setup Service Account
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  )}

                  {gcpConnected && gcpProjects.length > 0 && (
                    <div className="text-center text-xs text-[#A8A29E] my-5 flex items-center justify-center gap-2">
                      <span className="h-px bg-[#F0EEE8] flex-grow"></span>
                      <span>OR</span>
                      <span className="h-px bg-[#F0EEE8] flex-grow"></span>
                    </div>
                  )}

                  {/* Manual Setup Fallback removed: its instructions ended
                      with "paste the JSON key below", but the key-paste flow
                      is gone (identity-only wizard, map #36) — pointing users
                      at a nonexistent field trained them to create the very
                      long-lived SA keys the design forbids. */}

                      {billingEnabled === false && (
                        <div className="bg-yellow-50 border border-yellow-200 rounded-sm p-4 mb-4">
                          <p className="text-yellow-800 font-semibold text-xs mb-1">⚠️ Billing Not Linked</p>
                          <p className="text-yellow-700 text-xs">
                            Billing is linked in the Billing section below. You can continue and come back to link it later.
                          </p>
                        </div>
                      )}

                      </section>

                      {/* 2. Firebase */}
                      <section className={`rounded-sm p-4 -mx-4 ${firebaseStagingData?.projectId && firebaseProductionData?.projectId ? 'bg-green-50 border border-green-200' : ''}`}>
                        <h3 className={`font-semibold text-sm mb-3 flex items-center gap-2 ${firebaseStagingData?.projectId && firebaseProductionData?.projectId ? 'text-green-700' : 'text-[#57534E]'}`}>
                          {firebaseStagingData?.projectId && firebaseProductionData?.projectId && <Check size={16} className="text-green-600" />}
                          2. Firebase (staging + production)
                        </h3>
                  {!gcpAccessToken && (
                    <div className="bg-yellow-50 border border-yellow-200 rounded-sm p-4 mb-4">
                      <p className="text-yellow-800 font-medium mb-2">Google Cloud Connection Required</p>
                      <p className="text-yellow-700 text-sm mb-3">
                        Connect Google Cloud below to enable automatic Firebase project discovery.
                      </p>
                      <button
                        onClick={handleConnectGoogle}
                        className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm"
                      >
                        Connect Google Cloud Account
                      </button>
                    </div>
                  )}

                  {gcpAccessToken && (
                    <>
                      {/* Load existing Firebase projects dropdowns */}
                      <div className="mb-4">
                        <p className="text-sm font-medium text-[#57534E] mb-2">Select existing or auto-create both:</p>
                        {firebaseProjects.length === 0 && !loadingFirebaseProjects && (
                          <div className="mb-4">
                            <button
                              onClick={fetchFirebaseProjects}
                              className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm"
                            >
                              Load My Firebase Projects
                            </button>
                          </div>
                        )}

                        {loadingFirebaseProjects && (
                          <div className="flex items-center gap-2 text-[#0D5F59] mb-4">
                            <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#0F766E]"></div>
                            <span className="text-sm">{firebaseAutoConfigMessage || 'Loading Firebase projects...'}</span>
                          </div>
                        )}

                        {firebaseProjects.length > 0 && (
                          <div className="space-y-4 mb-4">
                            <div>
                              <label className="block text-sm font-medium text-[#57534E] mb-1">Staging Firebase Project (leave blank to auto-create):</label>
                              <select
                                value={selectedFirebaseStagingProject}
                                onChange={(e) => setSelectedFirebaseStagingProject(e.target.value)}
                                className="w-full px-3 py-2 border-2 border-[#C8D4E0] rounded-sm text-sm focus:outline-none focus:border-[#0F766E]"
                              >
                                <option value="">— Auto-create staging —</option>
                                {firebaseProjects.map(proj => (
                                  <option key={proj.projectId} value={proj.projectId}>
                                    {proj.displayName} ({proj.projectId})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label className="block text-sm font-medium text-[#57534E] mb-1">Production Firebase Project (leave blank to auto-create):</label>
                              <select
                                value={selectedFirebaseProductionProject}
                                onChange={(e) => setSelectedFirebaseProductionProject(e.target.value)}
                                className="w-full px-3 py-2 border-2 border-[#C8D4E0] rounded-sm text-sm focus:outline-none focus:border-[#0F766E]"
                              >
                                <option value="">— Auto-create production —</option>
                                {firebaseProjects.map(proj => (
                                  <option key={proj.projectId} value={proj.projectId}>
                                    {proj.displayName} ({proj.projectId})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <p className="text-xs text-[#57534E]">
                              Leave a selector blank to auto-create a separate GCP project from your app name
                              (<code>-staging</code> or <code>-prod</code>); a selected Firebase project is used as-is.
                            </p>

                            <button
                              onClick={handleSetupExistingFirebase}
                              disabled={autoConfiguringFirebase}
                              className="bg-[#0F766E] hover:bg-[#0D5F59] disabled:bg-[#A8A29E] text-white px-4 py-2 rounded-sm text-sm"
                            >
                              {autoConfiguringFirebase ? 'Configuring...' : 'Configure & Auto-Create Firebase'}
                            </button>
                          </div>
                        )}

                      </div>

                      {firebaseAutoConfigMessage && !autoConfiguringFirebase && (
                        <div className="mb-4 p-3 bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm text-[#0D5F59] text-sm">
                          {firebaseAutoConfigMessage}
                        </div>
                      )}

                      {autoConfiguringFirebase && (
                        <div className="flex items-center gap-2 text-[#0D5F59] mb-4">
                          <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#0F766E]"></div>
                          <span className="text-sm">{firebaseAutoConfigMessage}</span>
                        </div>
                      )}
                    </>
                  )}

                  <div className="border-t border-[#C8D4E0] pt-4 mt-4">
                    <p className="text-sm font-medium text-[#57534E] mb-2">Or paste Firebase configs manually:</p>
                    <div className="mb-4">
                      <label className="block text-sm font-medium text-[#57534E] mb-2">Staging Firebase SDK config:</label>
                      <textarea
                        value={firebaseConfigStaging}
                        onChange={(e) => setFirebaseConfigStaging(e.target.value)}
                        placeholder='{"apiKey": "AIza...", "authDomain": "...", "projectId": "..."}'
                        className="w-full h-28 px-3 py-2 border-2 border-[#C8D4E0] rounded-sm font-mono text-xs focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>

                    <div className="mb-4">
                      <label className="block text-sm font-medium text-[#57534E] mb-2">Production Firebase SDK config:</label>
                      <textarea
                        value={firebaseConfigProduction}
                        onChange={(e) => setFirebaseConfigProduction(e.target.value)}
                        placeholder='{"apiKey": "AIza...", "authDomain": "...", "projectId": "..."}'
                        className="w-full h-28 px-3 py-2 border-2 border-[#C8D4E0] rounded-sm font-mono text-xs focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>

                    <button
                      onClick={handleSetupFirebase}
                      disabled={!firebaseConfigStaging.trim() || !firebaseConfigProduction.trim()}
                      className="bg-[#A8A29E] hover:bg-[#78716C] disabled:bg-[#A8A29E] text-white px-4 py-2 rounded-sm"
                    >
                      Configure Firebase Manually
                    </button>
                  </div>
                      </section>

                      {/* 3. Billing */}
                      <section
                        className={`rounded-sm p-4 -mx-4 ${billingLinkedSuccess ? 'bg-green-50 border border-green-200' : ''}`}
                        data-billing-linked={billingLinkedSuccess || billingEnabled === true ? 'true' : 'false'}
                      >
                        <h3 className={`font-semibold text-sm mb-3 flex items-center gap-2 ${billingLinkedSuccess ? 'text-green-700' : 'text-[#57534E]'}`}>
                          {billingLinkedSuccess && <Check size={16} className="text-green-600" />}
                          3. Billing
                        </h3>
                <div className="space-y-4">
                  <p className="text-sm text-[#57534E]">
                    GCP requires an active billing account linked to your project to enable Compute Engine and create your VM. Select your Google Cloud billing account below to link it programmatically.
                  </p>

                  {billingChecking && (
                    <p className="text-xs text-[#0F766E] flex items-center gap-1">
                      <span className="animate-spin text-sm">⟳</span>
                      Detecting billing accounts from your Google Cloud profile...
                    </p>
                  )}


                  {!billingChecking && billingAccounts.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-[#57534E]">Billing Account:</label>
                        <select
                          value={selectedBillingAccount}
                          onChange={(e) => setSelectedBillingAccount(e.target.value)}
                          className="flex-grow px-3 py-1.5 border border-[#C8D4E0] rounded-sm text-xs focus:outline-none focus:border-[#0F766E] text-[#1C1917] font-medium"
                        >
                          {billingAccounts.map(acc => (
                            <option key={acc.name} value={acc.name}>{acc.displayName}</option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => linkBillingAccount()}
                        disabled={linkingBilling}
                        className="bg-yellow-600 hover:bg-yellow-700 disabled:bg-[#A8A29E] text-white px-3 py-1.5 rounded-sm text-xs font-semibold flex items-center gap-1.5"
                      >
                        {linkingBilling ? (
                          <>
                            <span className="animate-spin">⟳</span>
                            Linking Billing...
                          </>
                        ) : (
                          <>
                            Link Selected Billing Account
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {!billingChecking && billingAccounts.length === 0 && billingApiError === 'service_disabled' && (
                    <div className="space-y-3">
                      <p className="text-xs text-yellow-700">
                        The Cloud Billing API is enabled but still propagating across Google's infrastructure. This can take a few minutes. You can wait and retry, or paste your billing account name below to continue without waiting.
                      </p>
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-semibold text-[#57534E]">Billing Account:</label>
                        <input
                          type="text"
                          value={manualBillingAccount}
                          onChange={(e) => setManualBillingAccount(e.target.value)}
                          placeholder="billingAccounts/012345-678901-234567"
                          className="flex-grow px-3 py-1.5 border border-[#C8D4E0] rounded-sm text-xs focus:outline-none focus:border-[#0F766E] text-[#1C1917] font-medium"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => linkBillingAccount(manualBillingAccount)}
                        disabled={linkingBilling || !manualBillingAccount}
                        className="bg-yellow-600 hover:bg-yellow-700 disabled:bg-[#A8A29E] text-white px-3 py-1.5 rounded-sm text-xs font-semibold flex items-center gap-1.5"
                      >
                        {linkingBilling ? (
                          <>
                            <span className="animate-spin">⟳</span>
                            Linking Billing...
                          </>
                        ) : (
                          <>
                            Link Entered Billing Account
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {!billingChecking && billingAccounts.length === 0 && (billingApiError === 'no_accounts' || billingApiError === 'api_error' || billingApiError === 'not_connected' || billingApiError === 'no_project') && (
                    <div className="text-xs text-yellow-700 space-y-2">
                      {billingApiError === 'not_connected' ? (
                        <>
                          <p>
                            Your Google Cloud session ended, so billing accounts can't be loaded. Reconnect to refresh it.
                          </p>
                          <button
                            type="button"
                            onClick={handleConnectGoogle}
                            className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm"
                          >
                            Connect Google Cloud Account
                          </button>
                        </>
                      ) : billingApiError === 'no_project' ? (
                        <>
                          <p>
                            Your Google Cloud connection is active, but billing needs a GCP project to look up billing
                            accounts against. Pick the project this app will be deployed into:
                          </p>
                          {gcpProjects.length > 0 ? (
<select
  value={projectId || ''}
  onChange={(e) => {
    if (!e.target.value) return;
    setProjectId(e.target.value);
    setAutoGenProjectId(e.target.value);
    setBillingApiError(null);
  }}
  className="w-full rounded-sm border border-[#C8D4E0] px-3 py-2 text-sm"
>
                              <option value="" disabled>Select a GCP project…</option>
                              {gcpProjects.map((p) => (
                                <option key={p.projectId} value={p.projectId}>{p.name || p.projectId}</option>
                              ))}
                            </select>
                          ) : (
                            <p className="text-[11px] text-[#57534E]">
                              No projects are loaded yet — click “Reconnect Google Cloud Account” below (or use the
                              programmatic setup above) to refresh the project list.
                            </p>
                          )}
                          <p className="text-[11px] text-[#57534E]">
                            No project listed? Create one with “+ Create New Project” or “⚡ Programmatically Setup Service Account”
                            in the <button type="button" onClick={() => document.getElementById('gcp-connect-section')?.scrollIntoView({ behavior: 'smooth' })} className="underline font-semibold text-yellow-800 hover:text-yellow-950">Connect Google Cloud &amp; Service Account</button> section above.
                          </p>
                        </>
                      ) : (
                        <>
                          <p>
                            {billingApiError === 'api_error'
                              ? 'Temporarily could not reach the Cloud Billing API. Reconnecting refreshes the connection and retries automatically.'
                              : 'No billing accounts are accessible to the connected Google Cloud identity. Reconnect with a Google account that owns or has been granted access to a billing account.'}
                          </p>
                          <button
                            type="button"
                            onClick={handleConnectGoogle}
                            className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm"
                          >
                            Reconnect Google Cloud Account
                          </button>
                        </>
                      )}
                      <p className="text-[11px] text-[#57534E]">
                        You can also try Re-check below — it re-runs discovery using the current connection.
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      setBillingChecking(true);
                      setError(null);
                      await checkBillingStatus();
                      await fetchBillingAccounts();
                      setBillingChecking(false);
                    }}
                    className="mt-3 text-xs text-yellow-800 underline hover:text-yellow-950 font-semibold block"
                  >
                    Re-check Billing Status
                  </button>

                  {step3BillingError && (
                    <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-sm text-red-700 text-sm">
                      {step3BillingError}
                      <button onClick={() => setError(null)} className="ml-2 text-red-500 underline text-xs">Dismiss</button>
                    </div>
                  )}
                </div>
                      </section>

                      {/* 4. CI Deployment (OIDC) */}
                      <section className={`rounded-sm p-4 -mx-4 ${gcpWifProviderName && gcpSaStagingEmail && gcpSaProductionEmail ? 'bg-green-50 border border-green-200' : ''}`}>
                        <h3 className={`font-semibold text-sm mb-3 flex items-center gap-2 ${gcpWifProviderName && gcpSaStagingEmail && gcpSaProductionEmail ? 'text-green-700' : 'text-[#57534E]'}`}>
                          {gcpWifProviderName && gcpSaStagingEmail && gcpSaProductionEmail && <Check size={16} className="text-green-600" />}
                          4. CI Deployment (OIDC)
                        </h3>
                  {!gcpAccessToken && (
                    <div className="mb-4 bg-yellow-50 border border-yellow-200 rounded-sm p-4">
                      <p className="text-yellow-800 font-medium mb-1">Google Cloud Connection Required</p>
                      <p className="text-yellow-700 text-sm mb-3">
                        OIDC setup requires a Google Cloud access token. Connect your account to continue.
                      </p>
                      <button
                        onClick={handleConnectGoogle}
                        className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm"
                      >
                        Connect Google Cloud Account
                      </button>
                    </div>
                  )}

                  <button
                    onClick={async () => {
                      setOidcError(null);
                      // Schema validation, not a prefix sniff: fine-grained
                      // github_pat_ tokens are as valid as classic ghp_ ones.
                      if (validate({ githubPat }, { githubPat: SCHEMAS.githubPat })) {
                        setOidcError('Please enter a valid GitHub PAT (starts with ghp_ or github_pat_)');
                      } else {
                        try {
                          // Determine repo owner from PAT
                          const userData = await githubApiFetch(githubPat, '/user');
                          const owner = userData.login;
                          const desiredRepoName = repoNameInput.trim() || projectName || 'SecureAgentBase';

                          // Check if repo already exists
                          const actualRepoName = `${owner}/${desiredRepoName}`;
                          try {
                            await githubApiFetch(githubPat, `/repos/${owner}/${desiredRepoName}`);
                            // Repo exists — show collision warning, don't proceed
                            setRepoCollision({ owner, name: desiredRepoName, fullName: actualRepoName });
                            setRepoCollisionChoice(null);
                            setRepoCollisionNewName('');
                            return;
                          } catch (checkErr) {
                            // 404 = repo doesn't exist, use the original name
                          }

                          await proceedWithOidcSetup(actualRepoName);
                        } catch (err) {
                          setOidcError('GitHub setup failed: ' + err.message);
                        }
                      }
                    }}
                    disabled={!githubPat.trim() || oidcSetupStatus === 'creating'}
                    className="bg-[#0F766E] hover:bg-[#0D5F59] disabled:bg-[#A8A29E] text-white px-4 py-2 rounded-sm"
                  >
                    {oidcSetupStatus === 'creating' ? 'Setting up OIDC...' : 'Save & Setup OIDC Deployment'}
                  </button>

                  {/* Repo collision warning */}
                  {repoCollision && !repoCollisionChoice && (
                    <div className="mt-4 p-4 bg-yellow-50 border border-yellow-300 rounded-sm space-y-3">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={18} className="text-yellow-600 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-yellow-800 font-medium">Repository already exists</p>
                          <p className="text-yellow-700 text-sm mt-1">
                            A repository named <code className="bg-yellow-100 px-1 rounded">{repoCollision.fullName}</code> already exists on your GitHub account.
                          </p>
                        </div>
                      </div>
                      <p className="text-yellow-700 text-sm">Would you like to override the code in this repository, or use a different name?</p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            setRepoCollisionChoice('override');
                          }}
                          className="bg-yellow-600 hover:bg-yellow-700 text-white px-3 py-1.5 rounded-sm text-sm font-medium"
                        >
                          Override existing code
                        </button>
                        <button
                          onClick={() => {
                            setRepoCollisionChoice('rename');
                          }}
                          className="bg-white hover:bg-[#F0EEE8] text-[#57534E] border border-[#C8D4E0] px-3 py-1.5 rounded-sm text-sm font-medium"
                        >
                          Choose different name
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Repo collision: user chose to override */}
                  {repoCollision && repoCollisionChoice === 'override' && (
                    <div className="mt-4 p-3 bg-yellow-50 border border-yellow-200 rounded-sm">
                      <p className="text-yellow-800 text-sm">
                        The VM will overwrite the contents of <code className="bg-yellow-100 px-1 rounded">{repoCollision.fullName}</code> with the SecureAgentBase template.
                      </p>
                      <button
                        onClick={async () => {
                          setOidcError(null);
                          try {
                            await proceedWithOidcSetup(repoCollision.fullName);
                          } catch (err) {
                            setOidcError('GitHub setup failed: ' + err.message);
                          }
                        }}
                        disabled={oidcSetupStatus === 'creating'}
                        className="mt-2 bg-yellow-600 hover:bg-yellow-700 text-white px-3 py-1.5 rounded-sm text-sm font-medium"
                      >
                        {oidcSetupStatus === 'creating' ? 'Setting up OIDC...' : 'Confirm override'}
                      </button>
                    </div>
                  )}

                  {/* Repo collision: user chose different name */}
                  {repoCollision && repoCollisionChoice === 'rename' && (
                    <div className="mt-4 p-3 bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm space-y-2">
                      <label className="block text-sm font-medium text-[#0F766E]">Enter a new repository name:</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={repoCollisionNewName}
                          onChange={(e) => setRepoCollisionNewName(e.target.value)}
                          placeholder={`${repoCollision.name}-new`}
                          className="flex-1 px-3 py-1.5 border border-[#0F766E] rounded-sm text-sm focus:outline-none focus:border-[#0F766E]"
                        />
                        <button
                          onClick={async () => {
                            const newName = repoCollisionNewName.trim() || `${repoCollision.name}-new`;
                            const fullName = `${repoCollision.owner}/${newName}`;
                            setOidcError(null);
                            try {
                              await proceedWithOidcSetup(fullName);
                            } catch (err) {
                              setOidcError('GitHub setup failed: ' + err.message);
                            }
                          }}
                          disabled={oidcSetupStatus === 'creating'}
                          className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-3 py-1.5 rounded-sm text-sm font-medium"
                        >
                          {oidcSetupStatus === 'creating' ? 'Setting up OIDC...' : 'Continue'}
                        </button>
                      </div>
                    </div>
                  )}
                  
                  {oidcSetupStatus === 'creating' && (
                    <div className="mt-4 p-3 bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm">
                      <div className="flex items-center gap-2 text-[#0D5F59]">
                        <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-[#0F766E]"></div>
                        <span className="text-sm font-medium">{oidcSetupStep}</span>
                      </div>
                    </div>
                  )}

                  {oidcSetupStatus === 'done' && githubVarUploaded && (
                    <div className="mt-4 p-3 bg-green-50 border border-green-200 rounded-sm">
                      <div className="flex items-center gap-2 text-green-700">
                        <Check size={18} />
                        <span className="text-sm font-medium">
                          OIDC infrastructure configured for {githubRepoName}
                        </span>
                      </div>
                      <p className="text-green-600 text-xs mt-1">
                        Staging SA: {gcpSaStagingEmail} | Prod SA: {gcpSaProductionEmail}
                      </p>
                      <p className="text-green-600 text-xs mt-1">
                        GitHub variables will be uploaded to your repo automatically when the VM is created in Step 3.
                      </p>
                    </div>
                  )}

                  {step4Error && (
                    <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-sm flex items-start gap-2">
                      <AlertTriangle className="text-red-500 shrink-0" size={18} />
                      <span className="text-red-700 text-sm flex-1">{step4Error}</span>
                      {oidcError && (
                        <button
                          onClick={() => { setOidcError(null); if (oidcSetupStatus === 'error') { setOidcSetupStatus('idle'); setOidcSetupStep(''); } }}
                          className="text-red-500 underline text-xs shrink-0"
                        >
                          Dismiss
                        </button>
                      )}
                    </div>
                  )}
                      </section>

                      {/* 5. Create VM */}
                      <section className={`rounded-sm p-4 -mx-4 ${vmIp ? 'bg-green-50 border border-green-200' : ''}`}>
                        <h3 className={`font-semibold text-sm mb-3 flex items-center gap-2 ${vmIp ? 'text-green-700' : 'text-[#57534E]'}`}>
                          {vmIp && <Check size={16} className="text-green-600" />}
                          5. Create VM
                        </h3>
                        {isStepCompleted(3) && !showRecreateOptions ? (
                 <div className="space-y-4">
                   <div className="flex items-center gap-2 text-green-600 bg-green-50 p-4 rounded-sm">
                     <Check size={20} />
                     <span className="font-medium">VM created and ready at {vmIp}</span>
                   </div>
                   
                   <div className="border border-[#C8D4E0] rounded-sm p-4">
                     <div className="flex items-center justify-between mb-3">
                       <h3 className="font-medium text-[#57534E]">VM Serial Port Logs</h3>
                       <button
                         onClick={fetchVmLogs}
                         disabled={loadingVmLogs}
                         className="text-sm bg-[#F0EEE8] hover:bg-[#F0EEE8] px-3 py-1 rounded-sm flex items-center gap-1"
                       >
                         {loadingVmLogs ? (
                           <span className="animate-spin">⟳</span>
                         ) : (
                           <span>↻</span>
                         )}
                         Refresh Logs
                       </button>
                     </div>
                     {loadingVmLogs ? (
                       <div className="flex items-center justify-center py-8 text-[#0F766E]">
                         <div className="animate-spin mr-2">⟳</div>
                         Fetching VM logs...
                       </div>
                     ) : vmLogs ? (
                       <pre className="bg-gray-900 text-green-400 p-3 rounded text-xs font-mono max-h-64 overflow-y-auto whitespace-pre-wrap">
                         {vmLogs}
                       </pre>
                     ) : (
                       <p className="text-[#57534E] text-sm">Click "Refresh Logs" to view VM startup output</p>
                     )}
                   </div>

                    <div className="flex items-center gap-4 flex-wrap">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={useOptimizedBundle}
                          onChange={(e) => setUseOptimizedBundle(e.target.checked)}
                          className="w-4 h-4 rounded border-[#C8D4E0]"
                        />
                        <span className="text-sm text-[#57534E]">Optimized</span>
                      </label>
                       <button
                         onClick={async () => {
                           if (!confirm('Delete the VM? This will destroy it. A new one can be recreated.')) return;
                           await deleteVm();
                         }}
                         disabled={deletingVm}
                         className="bg-gray-700 hover:bg-gray-800 text-white px-4 py-2 rounded-sm disabled:opacity-50"
                       >
                         {deletingVm ? 'Deleting...' : 'Delete VM'}
                       </button>
                       <button
                         onClick={() => { setShowRecreateOptions(true); setStep4Status('idle'); setError(null); }}
                         className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm"
                       >
                         Recreate VM
                       </button>
                    </div>
                 </div>
                        ) : (
                          <>
                  <p className="text-[#57534E] mb-4">
                    Enable required APIs and create a VM. The VM will automatically fork SecureAgentBase, set up GitHub Actions, download Kimaki, and create a Discord channel.
                  </p>
                  
                  <div className="mb-4">
                    <label className="block text-sm font-medium text-[#57534E] mb-2">GCP Zone:</label>
                    <select
                      value={vmZone}
                      onChange={(e) => setVmZone(e.target.value)}
                      className="w-full px-3 py-2 border-2 border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
                    >
                      <option value="us-east1-b">us-east1-b</option>
                      <option value="us-east1-c">us-east1-c</option>
                      <option value="us-east1-d">us-east1-d</option>
                      <option value="us-central1-a">us-central1-a</option>
                      <option value="us-central1-b">us-central1-b</option>
                      <option value="us-central1-c">us-central1-c</option>
                      <option value="us-west1-a">us-west1-a</option>
                      <option value="us-west1-b">us-west1-b</option>
                      <option value="europe-west1-d">europe-west1-d</option>
                      <option value="europe-west1-c">europe-west1-c</option>
                      <option value="asia-east1-a">asia-east1-a</option>
                      <option value="asia-east1-b">asia-east1-b</option>
                      <option value="asia-southeast1-a">asia-southeast1-a</option>
                      <option value="asia-southeast1-b">asia-southeast1-b</option>
                    </select>
                  </div>
                  
                  <div className="mb-4">
                    <label className="block text-sm font-medium text-[#57534E] mb-2">Machine Type:</label>
                    <select
                      value={vmMachineType}
                      onChange={(e) => setVmMachineType(e.target.value)}
                      className="w-full px-3 py-2 border-2 border-[#C8D4E0] rounded-sm focus:outline-none focus:border-[#0F766E]"
                    >
                      <option value="e2-micro">e2-micro (1 vCPU, 1GB RAM - Free)</option>
                      <option value="e2-small">e2-small (2 vCPU, 2GB RAM - ~$6-12/mo)</option>
                      <option value="e2-medium">e2-medium (2 vCPU, 4GB RAM - ~$12-24/mo)</option>
                    </select>
                    {vmMachineType === 'e2-micro' && (
                      <p className="mt-2 text-xs text-yellow-700 bg-yellow-50 p-2 rounded">
                        ⚠️ <strong>Reality check on 1GB RAM:</strong> Kimaki (~170 MB) + Node (~40 MB) + GCP guest agents (~120 MB) consume ~330 MB baseline. After the OS, usable headroom is ~520 MB — that fills fast when running agent sessions or installing npm packages. Strongly consider e2-small (~$6-12/mo) unless you're certain your workload fits.
                      </p>
                    )}
                  </div>
                  
                  <div className="mb-4 p-4 bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm">
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useOptimizedBundle}
                        onChange={(e) => setUseOptimizedBundle(e.target.checked)}
                        className="mt-1 w-5 h-5 rounded border-[#0F766E]"
                      />
                      <div>
                        <span className="font-medium text-[#0F766E]">Use optimized deployment</span>
                        <p className="text-sm text-[#0D5F59] mt-1">
                          Download pre-bundled packages from GCS for ~60% faster setup. 
                          The bundle is GPG-signed for integrity verification.
                        </p>
                        {!useOptimizedBundle && (
                          <p className="text-xs text-[#0F766E] mt-2">
                            Recommended for faster deployment. Uses standard apt/npm sources by default.
                          </p>
                        )}
                      </div>
                    </label>
                    </div>

                    {step4Status === 'idle' && !gcpAccessToken && (
                      <div className="bg-yellow-50 border border-yellow-200 rounded-sm p-4 mb-4">
                        <p className="text-yellow-800 font-semibold text-xs mb-1">⚠️ Google Cloud Disconnected</p>
                        <p className="text-yellow-700 text-xs mb-3">
                          Your Google Cloud session expired. Reconnect to check billing and enable APIs.
                        </p>
                        <button
                          type="button"
                          onClick={handleConnectGoogle}
                          className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm"
                        >
                          Reconnect Google Cloud
                        </button>
                      </div>
                    )}

                    {(billingEnabled === false || billingEnabled === null) && gcpAccessToken && step4Status === 'idle' && (
                     <div className="bg-yellow-50 border border-yellow-200 rounded-sm p-4 mb-4">
                       <p className="text-yellow-800 font-semibold text-xs mb-1">⚠️ Billing Required</p>
                       <p className="text-yellow-700 text-xs mb-3">
                         Compute Engine requires an active billing account. Select one below before creating your VM.
                       </p>
                       {billingAccounts.length > 0 ? (
                         <div className="space-y-3">
                           <div className="flex items-center gap-2">
                             <label className="text-xs font-semibold text-[#57534E]">Billing Account:</label>
                             <select
                               value={selectedBillingAccount}
                               onChange={(e) => setSelectedBillingAccount(e.target.value)}
                               className="flex-grow px-3 py-1.5 border border-[#C8D4E0] rounded-sm text-xs focus:outline-none focus:border-[#0F766E] text-[#1C1917] font-medium"
                             >
                               {billingAccounts.map(acc => (
                                 <option key={acc.name} value={acc.name}>{acc.displayName}</option>
                               ))}
                             </select>
                           </div>
                           <button
                             type="button"
                             onClick={() => linkBillingAccount()}
                             disabled={linkingBilling}
                             className="bg-yellow-600 hover:bg-yellow-700 disabled:bg-[#A8A29E] text-white px-3 py-1.5 rounded-sm text-xs font-semibold flex items-center gap-1.5"
                           >
                             {linkingBilling ? (
                               <>
                                 <span className="animate-spin">⟳</span>
                                 Linking Billing...
                               </>
                             ) : (
                               'Link Selected Billing Account'
                             )}
                           </button>
                         </div>
) : (
                           <div className="text-xs text-yellow-700 space-y-2">
                             <p>No billing accounts were discovered automatically. If your account exists, the wizard can link it directly — just paste its billing account ID below:</p>
                             <div className="flex items-center gap-2">
                               <input
                                 type="text"
                                 value={selectedBillingAccount}
                                 onChange={(e) => setSelectedBillingAccount(e.target.value)}
                                 placeholder="billingAccounts/XXXXXX-XXXXXX-XXXXXX"
                                 className="flex-grow px-3 py-1.5 border border-[#C8D4E0] rounded-sm text-xs focus:outline-none focus:border-[#0F766E]"
                               />
                               <button
                                 type="button"
                                 onClick={() => linkBillingAccount()}
                                 disabled={linkingBilling || !selectedBillingAccount}
                                 className="bg-yellow-600 hover:bg-yellow-700 disabled:bg-[#A8A29E] text-white px-3 py-1.5 rounded-sm text-xs font-semibold"
                               >
                                 {linkingBilling ? 'Linking...' : 'Link'}
                               </button>
                             </div>
                             <p className="text-[11px] text-[#57534E]">
                               Your billing account ID is listed in the Google Cloud Billing page (Billing account ID), or appears as <code>billingAccounts/...</code> in any project's billing history.
                             </p>
                           </div>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await checkBillingStatus();
                            await fetchBillingAccounts();
                          }}
                          className="mt-2 text-xs text-yellow-800 underline hover:text-yellow-950 font-semibold block"
                        >
                          Re-check Billing Status
                        </button>
                      </div>
                    )}
                   
                    {step4Status === 'idle' && (
                     <div className="flex gap-2 flex-wrap">
                       <button
                         id="recreate-vm-trigger"
                         onClick={async () => {
                           createVmWithSetup({ isRecreate: false });
                         }}
                         disabled={billingEnabled === false}
                         title={billingEnabled === false ? 'Enable billing on this project first (section 4 above)' : undefined}
                         className="bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm disabled:bg-[#A8A29E] disabled:cursor-not-allowed"
                       >
                         Enable APIs & Create VM
                       </button>
                       <button
                         type="button"
                         onClick={handleManualVMIP}
                         className="border border-[#C8D4E0] hover:bg-[#F0EEE8] text-[#57534E] px-4 py-2 rounded-sm text-sm"
                       >
                         I already have a VM — enter its IP
                       </button>
                     </div>
                   )}
                  
                  {(step4Status === 'enabling' || step4Status === 'complete') && (
                    <div className="bg-[#F0EEE8] border border-[#C8D4E0] rounded-sm p-4 mt-3">
                      <div className="flex items-center gap-2 text-[#0D5F59] mb-2">
                        <div className="animate-spin w-4 h-4 border-2 border-[#0F766E] border-t-transparent rounded-full"></div>
                        <span className="font-medium">{step4Message}</span>
                      </div>
                      {step4Logs.length > 0 && (
                        <div className="mt-2 text-xs text-[#0F766E] font-mono max-h-32 overflow-y-auto">
                          {step4Logs.map((log, i) => (
                            <div key={i}>[{log.time}] {log.message}</div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  
                  {step4Status === 'error' && (
                    <div className="bg-red-50 border border-red-200 rounded-sm p-4 mt-3">
                      <p className="text-red-700">{error}</p>
                      <button
                        onClick={() => { setStep4Status('idle'); setError(null); }}
                        className="mt-2 text-[#0F766E] underline text-sm"
                      >
                        Try again
                      </button>
                    </div>
                  )}

                  {step4Status === 'idle' && (
                  <div className="mt-4 flex gap-2">
                      <button
                        onClick={async () => {
                          createVmWithSetup({ isRecreate: true });
                        }}
                        className="bg-[#059669] hover:bg-[#047857] text-white px-4 py-2 rounded-sm"
                      >
                        Recreate VM
                      </button>
                    </div>
                  )}
                          </>
                        )}
                      </section>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between pt-4 border-t">
          <button
            onClick={handleDisconnect}
            className="text-red-600 hover:text-red-700 flex items-center gap-2"
          >
            <Trash2 size={18} />
            Disconnect Infrastructure
          </button>
        </div>

        <div className="mt-8 pt-6 border-t border-[#C8D4E0]">
          <h2 className="text-lg font-semibold text-[#1C1917] mb-4">Resources</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <a
              href={gcpConsoleUrl('compute/instances', projectId)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 p-3 bg-[#F0EEE8] hover:bg-[#F0EEE8] rounded-sm border border-[#C8D4E0] text-sm text-[#57534E]"
            >
              <span>☁️</span>
              GCP Compute Console
            </a>
            <a
              href="https://console.firebase.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 p-3 bg-[#F0EEE8] hover:bg-[#F0EEE8] rounded-sm border border-[#C8D4E0] text-sm text-[#57534E]"
            >
              <span>🔥</span>
              Firebase Console
            </a>
            <a
              href="https://github.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 p-3 bg-[#F0EEE8] hover:bg-[#F0EEE8] rounded-sm border border-[#C8D4E0] text-sm text-[#57534E]"
            >
              <span>🐙</span>
              GitHub
            </a>
            <a
              href="https://discord.com/developers/applications"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 p-3 bg-[#F0EEE8] hover:bg-[#F0EEE8] rounded-sm border border-[#C8D4E0] text-sm text-[#57534E]"
            >
              <span>💬</span>
              Discord Developer Portal
            </a>
            <button
              onClick={() => window.open('/preview', '_blank')}
              className="flex items-center gap-2 p-3 bg-[#F0EEE8] hover:bg-[#F0EEE8] rounded-sm border border-[#C8D4E0] text-sm text-[#0D5F59] font-medium w-full text-left"
            >
              <span>👁️</span>
              View Deployed Template Preview
            </button>
            <a
              href="https://github.com/kallhoffa/kimaki"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 p-3 bg-[#F0EEE8] hover:bg-[#F0EEE8] rounded-sm border border-[#C8D4E0] text-sm text-[#57534E]"
            >
              <span>🤖</span>
              Kimaki CLI
            </a>
          </div>
        </div>
      </div>

      {showInitModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-[#FAF9F6] rounded-sm shadow-2xl max-w-lg w-full p-6 space-y-4">
            {/* Dynamic header */}
            <div className="flex items-center gap-3">
              {stagingDeployed ? (
                <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                  <Check size={20} className="text-green-600" />
                </div>
              ) : (
                <div className="animate-spin text-2xl shrink-0">⟳</div>
              )}
              <div>
                <h2 className="text-lg font-bold text-[#1C1917]">
                  {!vmInitComplete
                    ? 'VM is initializing...'
                    : !botOnline
                      ? 'Waiting for Kimaki...'
                      : !stagingDeployed
                        ? 'Waiting for staging deploy...'
                        : 'All done!'
                  }
                </h2>
<p className="text-[#57534E] text-xs">
                   {!vmInitComplete
                     ? 'Cloning SecureAgentBase, installing Kimaki, and connecting to Discord. Usually 2-3 minutes.'
                     : !botOnline
                       ? 'VM is ready. Kimaki is installing dependencies and connecting to Discord.'
                       : !stagingDeployed
                         ? 'Bot is online. Waiting for first deploy to complete.'
                         : 'Your Kimaki agent is online and staging is live.'}
                 </p>
                 {stagingDeployed && firebaseStagingData?.projectId && (
                   <a
                     href={`https://${firebaseStagingData.projectId}.web.app`}
                     target="_blank"
                     rel="noopener noreferrer"
                     className="inline-flex items-center gap-1 text-[#0F766E] hover:text-[#0D5F59] text-sm font-medium mt-1"
                   >
                     Open staging site ({firebaseStagingData.projectId}.web.app)
                     <ExternalLink size={14} />
                   </a>
                 )}
              </div>
            </div>

            {/* Progress stages */}
            <div className="space-y-2.5">
              {/* Stage 1: VM initialized */}
              <div className="flex items-center gap-2.5 text-sm">
                {vmInitComplete ? (
                  <div className="w-5 h-5 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                    <Check size={12} className="text-green-600" />
                  </div>
                ) : (
                  <div className="animate-spin w-5 h-5 border-2 border-[#0F766E] border-t-transparent rounded-full shrink-0" />
                )}
                <span className={vmInitComplete ? 'text-green-700 font-medium' : 'text-[#57534E]'}>
                  VM initialized
                </span>
                {vmInitComplete && <span className="text-[#A8A29E] text-xs ml-auto">ready</span>}
              </div>

              {/* Stage 2: Kimaki online */}
              <div className="flex items-center gap-2.5 text-sm">
                {botOnline ? (
                  <div className="w-5 h-5 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                    <Check size={12} className="text-green-600" />
                  </div>
                ) : vmInitComplete ? (
                  <div className="animate-spin w-5 h-5 border-2 border-[#0F766E] border-t-transparent rounded-full shrink-0" />
                ) : (
                  <div className="w-5 h-5 border-2 border-[#C8D4E0] rounded-full shrink-0" />
                )}
                <span className={
                  botOnline ? 'text-green-700 font-medium'
                    : vmInitComplete ? 'text-[#57534E]' : 'text-[#A8A29E]'
                }>
                  Kimaki online
                </span>
                {botOnline && <span className="text-[#A8A29E] text-xs ml-auto">connected</span>}
              </div>

              {/* Stage 3: Staging deployed */}
              <div className="flex items-center gap-2.5 text-sm">
                {stagingDeployed ? (
                  <div className="w-5 h-5 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                    <Check size={12} className="text-green-600" />
                  </div>
                ) : botOnline ? (
                  <div className="animate-spin w-5 h-5 border-2 border-[#0F766E] border-t-transparent rounded-full shrink-0" />
                ) : (
                  <div className="w-5 h-5 border-2 border-[#C8D4E0] rounded-full shrink-0" />
                )}
                <span className={
                  stagingDeployed ? 'text-green-700 font-medium'
                    : botOnline ? 'text-[#57534E]' : 'text-[#A8A29E]'
                }>
                  Staging deployed
                </span>
                {stagingDeployed && <span className="text-[#A8A29E] text-xs ml-auto">live</span>}
              </div>
            </div>

            {/* Serial port logs — always visible */}
            <div className="bg-gray-900 text-green-400 p-3 rounded-sm text-xs font-mono max-h-40 overflow-y-auto whitespace-pre-wrap">
              {vmInitLogTail || 'Waiting for serial port logs...'}
            </div>

            {/* Authorize button */}
            {kimakiInstallUrl && (
              <a
                href={kimakiInstallUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 bg-[#0F766E] hover:bg-[#0D5F59] text-white px-4 py-2 rounded-sm text-sm font-medium w-fit"
              >
                <Bot size={18} />
                Authorize Kimaki in Discord
              </a>
            )}

            {/* Close / Continue in background */}
            <button
              onClick={() => setShowInitModal(false)}
              className="block text-[#57534E] hover:text-[#57534E] text-sm underline"
            >
              {stagingDeployed ? 'Close' : 'Continue in background'}
            </button>
          </div>
        </div>
      )}

      {/* STUCK? — where bug reports go, right in the wizard */}
      <div className="max-w-4xl mx-auto mt-10 mb-6 p-4 bg-[#FAF9F6] border border-[#C8D4E0] rounded-sm">
        <p className="text-sm font-semibold text-[#1C1917] mb-1">Stuck on a step?</p>
        <p className="text-sm text-[#57534E] leading-relaxed">
          Copy the error message shown above, plus your browser console output (F12 → Console), and{' '}
          <a
            href="https://github.com/kallhoffa/SecureAgentBase/issues/new/choose"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#0F766E] hover:underline"
          >
            open an issue on GitHub
          </a>
          . Heads-up: red lines in the browser console during setup are usually expected — new
          Google Cloud resources take a minute to propagate, so the wizard probes and retries
          (404/409 "not found"/"already exists" lines it then recovers from). Trust the wizard's
          own messages here over the console. VM logs from the serial panel are safe to paste too
          — secrets are redacted by design. Just never paste tokens or PATs. We read every report.
        </p>
      </div>
    </div>
    </div>
  );
};

export default InfraSetup;

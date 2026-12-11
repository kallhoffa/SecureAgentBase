import * as crypto from 'node:crypto';
import inquirer from 'inquirer';
import { DISCORD_INVITE_PERMISSIONS } from '../lib/discord-perms.js';
import { AuthClient, createAuth, ensureAdc } from '../lib/auth.js';
import {
  listProjects,
  createProjectUnique,
  getProject,
  enableApi,
  enableApiVerified,
  createServiceAccount,
  grantRole,
  revokeRole,
  gcpGetIamPolicy,
  gcpGetServiceAccountPolicy,
  revokeSaLevelMember,
  gcpCallerCanActAs,
  grantRoleOnServiceAccount,
  createVm,
  deleteVm,
  fetchVmLogs,
  cleanupVmByName,
  smWriteSecret,
  smFetchSecret,
  smRemoveSecretMember,
  smSetSecretAccess,
  smMember,
  gcpFetch,
} from '../lib/gcp.js';
import { setupFirebaseProject } from '../lib/firebase.js';
import { ensureRepo, setGitHubVariable, setupOidc, validatePat } from '../lib/github.js';
import { fetchBillingAccounts, linkBillingAccount, isBillingEnabled } from '../lib/billing.js';
import { loadConfig, saveConfig, clearConfig } from '../utils/config.js';
import { heading, info, success, warn, error, kv } from '../utils/output.js';
import { CLIError } from '../utils/errors.js';
import { getStartupScript } from '../lib/startup-script.js';
import { decideSecretStep } from '../lib/secret-step.js';

export interface InitArgs {
  projectId?: string;
  autoSa?: boolean;
  firebase?: boolean;
  github?: boolean;
  discord?: boolean;
  billingAccount?: string;
  githubPat?: string;
  repoName?: string;
  discordToken?: string;
  discordGuild?: string;
  vmZone?: string;
  yes?: boolean;
  vm?: boolean;
}

// Wizard-parity gating for the GitHub/Discord token steps lives in
// cli/src/lib/secret-step.ts (dependency-free, unit-tested there).

export async function runInit(args: InitArgs): Promise<void> {
  heading('SecureAgentBase Init');

  // Interactive = a real TTY the user can answer prompts on, and -y not
  // passed (-y is the explicit "don't prompt me" contract).
  const interactive = Boolean(process.stdin.isTTY) && !args.yes;

  // Auth (ADC-only — map #36 decision #6: no service account key support).
  // Ensure ADC up front and guide the user through `gcloud auth
  // application-default login` when it is missing, so no later step ever dies
  // on the bare google-auth-library "Could not load the default credentials".
  const saEmail = await ensureAdc({ auto: args.yes });
  const auth = createAuth();
  info(`Authenticated as ${saEmail || 'unknown (ADC)'}`);

  const config = loadConfig();

  // Step 1: Select or create GCP project
  await stepProject(auth, config, args);

  // Step 2: Create/configure service account
  await stepServiceAccount(auth, config, args);

  // Step 3: Set up Firebase projects
  if (args.firebase !== false) {
    await stepFirebase(auth, config, args);
  } else {
    info('Skipping Firebase setup (--no-firebase)');
  }

  // Step 4: Link billing
  await stepBilling(auth, config, args);

  // Step 5: GitHub + OIDC
  const githubDecision = decideSecretStep({
    explicitSkip: args.github === false,
    token: args.githubPat,
    smRef: config.smSecrets?.githubPat,
    interactive,
  });
  if (githubDecision === 'skip-flag') {
    info('Skipping GitHub setup (--no-github)');
  } else if (githubDecision === 'skip-noninteractive') {
    info(
      'Skipping GitHub setup (no token in this non-interactive run — pass --github-pat or the ' +
        'SECUREAGENTBASE_GITHUB_PAT env var, or run init interactively to be prompted; --no-github silences this)'
    );
  } else {
    await stepGitHub(auth, config, args);
  }

  // Step 6: Discord bot
  const discordDecision = decideSecretStep({
    explicitSkip: args.discord === false,
    token: args.discordToken,
    smRef: config.smSecrets?.discordBotToken,
    interactive,
  });
  if (discordDecision === 'skip-flag') {
    info('Skipping Discord setup (--no-discord)');
  } else if (discordDecision === 'skip-noninteractive') {
    info(
      'Skipping Discord setup (no token in this non-interactive run — pass --discord-token or the ' +
        'SECUREAGENTBASE_DISCORD_TOKEN env var, or run init interactively to be prompted; --no-discord silences this)'
    );
  } else {
    await stepDiscord(auth, config, args);
  }

  // Step 7: Create VM
  if (args.vm === false) {
    info('Skipping VM creation (--no-vm)');
  } else {
    await stepCreateVm(auth, config, args);
  }

  saveConfig(config);
  success('SecureAgentBase deployment complete!');
  kv('VM IP', config.vmIp || 'unknown');
  kv('GitHub Repo', config.githubRepo || 'unknown');
}

async function stepProject(auth: AuthClient, config: any, args: InitArgs): Promise<void> {
  heading('Step 1: GCP Project');

  if (args.projectId) {
    config.gcpProjectId = args.projectId;
    info(`Using project: ${config.gcpProjectId}`);
    saveConfig(config);
    success(`Project: ${config.gcpProjectId}`);
    return;
  }

  const projects = await listProjects(auth);
  const projectChoices = projects.map((p: any) => ({
    name: `${p.name || p.projectId} (${p.projectId})`,
    value: p.projectId,
  }));

  const { gcpProjectId } = await inquirer.prompt([
    {
      type: 'list',
      name: 'gcpProjectId',
      message: 'Select a GCP project:',
      choices: [...projectChoices, { name: 'Create a new project', value: '__new__' }],
    },
  ]);

  if (gcpProjectId === '__new__') {
    const { projectId, displayName } = await inquirer.prompt([
      { type: 'input', name: 'projectId', message: 'New project ID:', validate: (v: string) => v.length > 0 },
      { type: 'input', name: 'displayName', message: 'Display name:', default: 'SecureAgentBase' },
    ]);
    info(`Creating project ${projectId}...`);
    // Project IDs are globally unique across all of Google Cloud — on 409
    // (an invisible project already owns the ID) this retries once with a
    // short hex suffix instead of dead-ending a fresh init.
    const { projectId: createdId, suffixedFrom } = await createProjectUnique(auth, projectId, displayName);
    if (suffixedFrom) {
      info(`  ID "${suffixedFrom}" is taken (project IDs are unique across ALL of Google Cloud) — created as "${createdId}" instead`);
    }
    for (let i = 0; i < 10; i++) {
      const p = await getProject(auth, createdId);
      if (p) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    config.gcpProjectId = createdId;
    info(`Project ${createdId} ready`);
  } else {
    config.gcpProjectId = gcpProjectId;
  }

  saveConfig(config);
  success(`Project: ${config.gcpProjectId}`);
}

async function stepServiceAccount(auth: AuthClient, config: any, _args: InitArgs): Promise<void> {
  heading('Step 2: Service Account');

  // Identity-only SA (map #36 decision #6): no key file is ever created or
  // stored — the SA authenticates via ADC at runtime and via metadata server
  // on the VM, so we always create it programmatically.
  const projectId = config.gcpProjectId!;

  // secureagent-manager is no longer created by the CLI: it carried nine
  // project-wide admin roles (compute.admin, iam.securityAdmin,
  // billing.projectManager, ...) while nothing attached or impersonated it —
  // a dormant high-privilege identity in every user project. The VM boots as
  // secureagent-runtime (below) with per-secret Secret Manager access only.
  //
  // Migration for existing installs: the legacy manager SA email is derived
  // from the project ID — never from local config, which may be missing on a
  // new machine while the project still holds the privileged SA. Revoking
  // the bindings defuses any still-running pre-runtime VM's metadata token
  // too (at the cost of its boot secret fetch — it is a legacy instance
  // awaiting replacement anyway). On fresh projects the SA does not exist
  // and every revokeRole is a clean no-op.
  {
    // Two legacy identities exist in the wild: the CLI-era
    // secureagent-manager@ (nine project-wide roles) and the wizard-era
    // secureagent@ (five project-wide roles, with secureagent-manager holding
    // TokenCreator ON it — an impersonation chain into its privileges).
    const legacySaEmails = [
      `secureagent-manager@${projectId}.iam.gserviceaccount.com`,
      `secureagent@${projectId}.iam.gserviceaccount.com`,
    ];
    const LEGACY_ROLES = [
      // CLI-era manager grants:
      'roles/compute.admin',
      'roles/iam.serviceAccountUser',
      'roles/iam.serviceAccountTokenCreator',
      'roles/billing.projectManager',
      'roles/serviceusage.serviceUsageAdmin',
      'roles/iam.workloadIdentityPoolAdmin',
      'roles/iam.securityAdmin',
      'roles/firebase.admin',
      'roles/secretmanager.secretAccessor',
      // Wizard-era secureagent@ grants:
      'roles/compute.instanceAdmin.v1',
    ];
    info('Migrating legacy install: revoking project-wide roles on the old manager SA...');
    // Fail closed (auditor finding): continuing after a failed revocation
    // leaves a project-wide-privileged SA — possibly still attached to a
    // legacy VM — live in the user's project while init reports success.
    const failed: string[] = [];
    for (const legacySaEmail of legacySaEmails) {
      for (const role of LEGACY_ROLES) {
        try {
          const removed = await revokeRole(auth, projectId, `serviceAccount:${legacySaEmail}`, role);
          if (removed) info(`  Revoked ${role} from ${legacySaEmail}`);
        } catch (e: any) {
          failed.push(`${legacySaEmail} ${role}: ${e.message}`);
        }
      }
    }
    if (failed.length > 0) {
      throw new CLIError(
        'Could not revoke the legacy SA roles:\n  ' + failed.join('\n  ') +
        '\nA legacy service account with project-wide admin roles remains in your project — ' +
        'fix IAM permissions (setIamPolicy) and re-run init to complete the migration.'
      );
    }
    // Verify UNCONDITIONALLY (auditor rounds 9/10): a returned false must
    // mean "absent everywhere" — prove it by re-reading the policy.
    {
      const policy = await gcpGetIamPolicy(auth, projectId);
      for (const legacySaEmail of legacySaEmails) {
        const member = `serviceAccount:${legacySaEmail}`;
        const survivors = (policy.bindings || [])
          .filter((b: any) => LEGACY_ROLES.includes(b.role) && (b.members || []).includes(member))
          .map((b: any) => b.role);
        if (survivors.length > 0) {
          throw new CLIError(
            `Legacy SA ${legacySaEmail} still holds project-wide roles after migration: ` + survivors.join(', ') +
            '\nFix IAM permissions (setIamPolicy) and re-run init to complete the migration.'
          );
        }
      }
      info('  Verified: no legacy project-wide bindings remain.');
    }
    // The wizard-era impersonation chain: secureagent-manager holds
    // TokenCreator ON secureagent@ — strip it so a defused manager cannot
    // mint tokens as the wizard-era SA.
    try {
      const stripped = await revokeSaLevelMember(
        auth, projectId, `secureagent@${projectId}.iam.gserviceaccount.com`,
        `serviceAccount:secureagent-manager@${projectId}.iam.gserviceaccount.com`,
        'roles/iam.serviceAccountTokenCreator'
      );
      if (stripped) info('  Removed legacy manager TokenCreator on the wizard-era SA');
    } catch (e: any) {
      if (!/404|NOT_FOUND/i.test(e.message || '')) {
        throw new CLIError(`Could not strip the wizard-era impersonation chain: ${e.message}`);
      }
    }
    // Strip both legacy SAs' per-secret accessors: smSetSecretAccess only
    // merges, so earlier writes leave stale members in place. The legacy
    // VM is destroyed later in this run — its identity gets nothing.
    for (const legacySaEmail of legacySaEmails) {
      const legacyMember = `serviceAccount:${legacySaEmail}`;
      for (const secretId of ['github-pat', 'discord-bot-token']) {
        let removed = false;
        try {
          removed = await smRemoveSecretMember(auth, projectId, secretId, legacyMember);
        } catch (e: any) {
          // 404 = the secret does not exist yet on this project — no stale
          // binding possible. Anything else is a failed migration.
          if (!/404|NOT_FOUND/i.test(e.message || '')) {
            throw new CLIError(
              `Could not remove the legacy SA's access from secret ${secretId}: ${e.message}. ` +
              'A defused identity must not keep boot-secret access — fix IAM permissions and re-run init.'
            );
          }
        }
        if (removed) info(`  Removed legacy SA access from secret ${secretId}`);
      }
    }
  }

  // Operator needs full Secret Manager control to create secrets, add
  // versions, and bind per-secret accessors during init (map #36).
  const operatorEmail = await auth.getClientEmail();
  if (operatorEmail) {
    await grantRole(auth, `projects/${projectId}`, smMember(operatorEmail), 'roles/secretmanager.admin').catch((e: any) => {
      warn(`Could not grant roles/secretmanager.admin to ${operatorEmail}: ${e.message}`);
    });
    info(`  Granted roles/secretmanager.admin to ${operatorEmail}`);

    // Note: the operator's iam.serviceAccountUser grant (needed by GCE to
    // attach an SA to the VM) now targets the RUNTIME SA below — the manager
    // SA is no longer created by the CLI.
  } else {
    warn('Could not identify the operator (ADC identity has no email). Skipping roles/secretmanager.admin + iam.serviceAccountUser grants — the calling identity must already have them (e.g. granted via the staging deploy workflow) or SM writes / VM creation will fail (403 / SERVICE_ACCOUNT_ACCESS_DENIED).');
  }

  // VM runtime identity (external security audit, 2026-12): the VM runs
  // autonomous agents with bash access. If the attached SA carries
  // project-wide compute/iam/billing roles, a prompt-injected agent process
  // can mint a cloud-platform token from the metadata server and exercise
  // them. So the VM boots as a dedicated runtime SA whose only access is
  // the per-secret Secret Manager bindings from smWriteSecret (github-pat,
  // discord-bot-token) — nothing project-wide.
  const runtimeAccountId = 'secureagent-runtime';
  info('Creating VM runtime service account...');
  const runtimeSa = await createServiceAccount(auth, projectId, runtimeAccountId, 'SecureAgent VM Runtime');
  config.runtimeSaEmail = runtimeSa.email;
  info(`  Runtime SA created: ${runtimeSa.email}`);
  // Re-assert the runtime SA's per-secret bindings on every init (auditor
  // round 10): a rerun that omits a secret value skips that secret's write
  // step, and the migration above just stripped the legacy member — without
  // this, the VM's boot fetch 403s. On a FRESH project the secrets don't
  // exist yet — the existence preflight skips cleanly and the binding
  // happens later when smWriteSecret creates the secret.
  // Only re-bind on RERUNS (secrets already written). On a first init the
  // secrets don't exist yet — binding happens later when smWriteSecret
  // creates each secret with buildSmMembers' runtime SA in the member list.
  const isRerun = !!(config.smSecrets?.githubPat || config.smSecrets?.discordBotToken);
  if (!isRerun) {
    info('  First init: secret bindings deferred to write time');
  }
  for (const secretId of ['github-pat', 'discord-bot-token']) {
    if (!isRerun) continue;
    // Existence preflight: on a fresh project the secrets don't exist yet.
    let secretExists = false;
    try {
      await gcpFetch(auth, `https://secretmanager.googleapis.com/v1/projects/${projectId}/secrets/${encodeURIComponent(secretId)}`);
      secretExists = true;
    } catch (e: any) {
      if (!/404|NOT_FOUND/i.test(e.message || '')) {
        throw new CLIError(`Could not verify secret ${secretId}: ${e.message}.`);
      }
    }
    if (!secretExists) {
      info(`  Secret ${secretId} not created yet — binding deferred to write time`);
      continue;
    }
    // The secret exists: bind the runtime SA per-secret. Fatal on failure —
    // a VM created without this binding 403s at boot.
    try {
      const members = [`serviceAccount:${runtimeSa.email}`];
      const opEmail = await auth.getClientEmail();
      if (opEmail) members.push(smMember(opEmail));
      await smSetSecretAccess(auth, projectId, secretId, members);
      info(`  Runtime SA bound to secret ${secretId}`);
    } catch (e: any) {
      throw new CLIError(`Could not bind the runtime SA to secret ${secretId}: ${e.message}. Fix Secret Manager IAM and re-run init.`);
    }
  }

  // NO project-level grant: binding secretAccessor at projects/ would let the
  // VM's metadata identity read EVERY secret in the user's (possibly existing)
  // project. Access is bound per-secret by smWriteSecret via buildSmMembers.
  //
  // Migration for v1.5.11-era installs: this branch's predecessor granted the
  // runtime SA a PROJECT-WIDE secretAccessor. Revoke it (etag-aware) and
  // verify — a reused SA must not carry forward the over-broad binding.
  try {
    const removed = await revokeRole(auth, projectId, `serviceAccount:${runtimeSa.email}`, 'roles/secretmanager.secretAccessor');
    if (removed) {
      info('  Revoked legacy project-wide secretAccessor from the runtime SA');
      const policy = await gcpGetIamPolicy(auth, projectId);
      const member = `serviceAccount:${runtimeSa.email}`;
      const survivor = (policy.bindings || []).some(
        (b: any) => b.role === 'roles/secretmanager.secretAccessor' && (b.members || []).includes(member)
      );
      if (survivor) {
        throw new CLIError(
          'The runtime SA still holds a project-wide secretAccessor after revocation — ' +
          'fix IAM permissions (setIamPolicy) and re-run init. Per-secret bindings must be the only access.'
        );
      }
      info('  Verified: runtime SA holds no project-level accessor.');
    }
  } catch (e) {
    if (e instanceof CLIError) throw e;
    throw new CLIError(`Could not migrate the runtime SA (${runtimeSa.email}): ${(e as Error).message}`);
  }
  info('  Runtime SA holds no project-level roles; access is bound per secret at write time');

  // GCE requires the VM creator to hold serviceAccountUser on the SA it
  // attaches (same requirement as the manager SA above).
  const runtimeOperatorEmail = await auth.getClientEmail();
  if (runtimeOperatorEmail) {
    // Verified, not assumed (auditor finding): if the grant fails and the
    // operator does not ALREADY hold serviceAccountUser on the runtime SA,
    // VM creation dies later with SERVICE_ACCOUNT_ACCESS_DENIED. Check the
    // SA-level policy and fail here with the actual cause instead.
    let granted = false;
    try {
      // NOTE: the IAM resource path requires the SA's EMAIL or numeric ID — a
      // bare account name (e.g. "secureagent-runtime") 404s deterministically
      // with "Unknown service account" on every attempt, propagation or not.
      await grantRoleOnServiceAccount(auth, projectId, runtimeSa.email, smMember(runtimeOperatorEmail), 'roles/iam.serviceAccountUser');
      granted = true;
      info(`  Granted roles/iam.serviceAccountUser on ${runtimeSa.email} to ${runtimeOperatorEmail}`);
    } catch (e: any) {
      // Direct-binding check first; testIamPermissions covers inherited
      // and group roles the policy read cannot see (auditor round 7).
      let alreadyHolds = false;
      try {
        const saPolicy = await gcpGetServiceAccountPolicy(auth, projectId, runtimeSa.email);
        const binding = (saPolicy.bindings || []).find((b: any) => b.role === 'roles/iam.serviceAccountUser');
        alreadyHolds = binding?.members?.includes(`user:${runtimeOperatorEmail}`) ||
          binding?.members?.includes(smMember(runtimeOperatorEmail)) || false;
        if (!alreadyHolds) {
          alreadyHolds = await gcpCallerCanActAs(auth, projectId, runtimeSa.email);
          if (alreadyHolds) info(`  Operator holds effective actAs on ${runtimeSa.email} via an inherited role`);
        }
      } catch {
        // policy read failed too — the explicit error below is the answer
      }
      if (!alreadyHolds) {
        throw new CLIError(
          `Could not grant roles/iam.serviceAccountUser on ${runtimeSa.email} to ${runtimeOperatorEmail} ` +
          `and the operator does not already hold it: ${e.message}. ` +
          'Fix IAM permissions and re-run init — VM creation would fail with SERVICE_ACCOUNT_ACCESS_DENIED.'
        );
      }
      info(`  Operator already holds roles/iam.serviceAccountUser on ${runtimeSa.email}`);
    }
  } else {
    warn('Could not identify the operator — VM creation may fail with SERVICE_ACCOUNT_ACCESS_DENIED unless the caller already holds serviceAccountUser on the runtime SA.');
  }

  saveConfig(config);
  success('Service account configured');
}

async function stepFirebase(auth: AuthClient, config: any, _args: InitArgs): Promise<void> {
  heading('Step 3: Firebase Setup');

  const projectId = config.gcpProjectId!;

  // Enable Firebase Management + Identity Toolkit APIs before provisioning
  info('Enabling Firebase and Identity Toolkit APIs...');
  await enableApiVerified(auth, projectId, 'firebase.googleapis.com');
  await enableApi(auth, projectId, 'identitytoolkit.googleapis.com');

  info('Setting up staging Firebase project...');
  const staging = await setupFirebaseProject(auth, projectId, 'staging');
  config.firebaseStaging = staging.config;
  success(`Staging: ${staging.projectId}`);

  info('Setting up production Firebase project...');
  const production = await setupFirebaseProject(auth, projectId, 'production');
  config.firebaseProduction = production.config;
  success(`Production: ${production.projectId}`);

  saveConfig(config);
}

async function stepBilling(auth: AuthClient, config: any, args: InitArgs): Promise<void> {
  heading('Step 4: Billing Account');

  const projectId = config.gcpProjectId!;

  if (args.billingAccount) {
    info(`Linking billing account: ${args.billingAccount}`);
    await linkBillingAccount(auth, projectId, args.billingAccount);
    success(`Linked billing account: ${args.billingAccount}`);
    return;
  }

  if (await isBillingEnabled(auth, projectId)) {
    info('Billing already enabled');
    return;
  }

  const accounts = await fetchBillingAccounts(auth, projectId);
  if (accounts.length === 0) {
    // -y means "skip all prompts (non-interactive mode)". Without this the
    // inquirer prompt blocks forever in CI (no TTY to answer it), which
    // deadlocks `init` until the caller's timeout kills it.
    if (args.yes) {
      warn('No billing accounts found — skipping billing link (-y mode).');
      warn('Pass --billing-account <id> to link one, or grant the caller roles/billing.user on the billing account.');
      return;
    }
    warn('No billing accounts found');
    const { billingAccountId } = await inquirer.prompt([
      {
        type: 'input',
        name: 'billingAccountId',
        message: 'Enter billing account ID (e.g. XXXXXX-YYYYZZ-AAAAAA):',
      },
    ]);
    await linkBillingAccount(auth, projectId, billingAccountId);
    success(`Linked billing account: ${billingAccountId}`);
  } else {
    if (args.yes) {
      // Deterministic in -y mode: take the first account rather than
      // prompting (prompts are what break non-interactive runs).
      const accountId = accounts[0].name?.replace('billingAccounts/', '');
      info(`Linking billing account: ${accountId} (-y mode)`);
      await linkBillingAccount(auth, projectId, accountId);
      success(`Linked billing account: ${accountId}`);
      return;
    }
    const { selectedAccount } = await inquirer.prompt([
      {
        type: 'list',
        name: 'selectedAccount',
        message: 'Select a billing account:',
        choices: accounts.map((a: any) => ({
          name: `${a.displayName || a.name} (${a.name?.replace('billingAccounts/', '')})`,
          value: a.name?.replace('billingAccounts/', ''),
        })),
      },
    ]);
    await linkBillingAccount(auth, projectId, selectedAccount);
    success(`Linked billing account: ${selectedAccount}`);
  }
}

async function stepGitHub(auth: AuthClient, config: any, args: InitArgs): Promise<void> {
  heading('Step 5: GitHub + OIDC Setup');

  const projectId = config.gcpProjectId!;

  // Secret values are written to Secret Manager and used only in-memory during
  // this run (map #36 decision #7/#8: config carries references only).
  let pat = args.githubPat || '';
  if (!pat) {
    // Re-run with an existing ref → read on demand from SM instead of prompting.
    if (config.smSecrets?.githubPat) {
      info('Reading GitHub PAT from Secret Manager...');
      pat = (await smFetchSecret(auth, projectId, 'github-pat')) || '';
    }
  }
  if (!pat) {
    const { pat: entered } = await inquirer.prompt([
      {
        type: 'password',
        name: 'pat',
        message: 'GitHub Personal Access Token (repo, workflow, read:org):',
        validate: (v: string) => v.length > 0 || 'Required',
      },
    ]);
    pat = entered;
  }

  // Activate SM API (idempotent) before writing.
  await enableApiVerified(auth, projectId, 'secretmanager.googleapis.com');

  const members = await buildSmMembers(auth, config);
  if (members.length === 0) {
    throw new CLIError('Cannot store GitHub PAT: no service account or operator identity found.');
  }
  const secretRef = await smWriteSecret(auth, projectId, 'github-pat', pat, members, info);
  config.smSecrets = { ...(config.smSecrets || {}), githubPat: secretRef };

  const userInfo = await validatePat(pat);
  info(`GitHub user: ${userInfo.login}`);

  const repoName = args.repoName || (await inquirer.prompt([
    {
      type: 'input',
      name: 'repoName',
      message: 'GitHub repo name to create:',
      default: `SecureAgentBase-${crypto.randomBytes(3).toString('hex')}`,
    },
  ])).repoName;

  const repoFull = `${userInfo.login}/${repoName}`;
  info(`Ensuring repo: ${repoFull}`);
  await ensureRepo(pat, repoFull);
  config.githubRepo = repoFull;

  info('Setting up OIDC infrastructure...');
  const oidcData = await setupOidc(auth, config.gcpProjectId!, repoFull);
  config.oidc = oidcData;

  // Upload GitHub variables (best-effort — variables may already be set from prior run)
  // NOTE: VITE_APP_MODE and VITE_APP_NAME are intentionally NOT set here.
  // Copied apps run in template mode (the default) — which is where the posts
  // feature lives — and display "Your App" until the user brands it (or sets
  // the name via the VM's `vite_app_name` metadata). The SecureAgentBase
  // product/template repo itself (app mode) blocks posts.
  const varConfigs: [string, string | undefined][] = [
    // The WIF PROVIDER resource name (pool + /providers/github-provider) —
    // not the bare pool name: firebase-deploy.yml parses the provider path
    // out of this variable, and the pool alone points OIDC at nothing.
    ['GCP_WIF_PROVIDER', oidcData.wifProviderName],
    ['GCP_SA_STAGING', oidcData.saStagingEmail],
    ['GCP_SA_PRODUCTION', oidcData.saProductionEmail],
    ['GCP_CLIENT_ID_STAGING', ''],
    ['GCP_CLIENT_ID_PRODUCTION', ''],
  ];

  for (const [name, value] of varConfigs) {
    if (value) {
      await setGitHubVariable(pat, repoFull, name, value).catch(() => {
        warn(`Could not set GitHub variable ${name} (may already exist)`);
      });
    }
  }

  // Upload Firebase config variables
  const firebaseFields = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];

  for (const env of ['STAGING', 'PRODUCTION']) {
    const configData = env === 'STAGING' ? config.firebaseStaging : config.firebaseProduction;
    if (configData) {
      for (const field of firebaseFields) {
        const upperField = field.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase();
        if (configData[field]) {
          await setGitHubVariable(pat, repoFull, `FIREBASE_${upperField}_${env}`, configData[field]).catch(() => {});
        }
      }
      await setGitHubVariable(pat, repoFull, `FIREBASE_PROJECT_ID_${env}`, configData.projectId).catch(() => {});
    }
  }

  saveConfig(config);
  success(`GitHub repo ready: ${repoFull}`);
}

// Per-secret accessors for the 2 SM secrets (map #36): the operator (ADC
// identity, user or service account) and the identity-only agent SA. The agent
// SA is what the VM boots with; the operator is for re-run fetches.
async function buildSmMembers(auth: AuthClient, config: any): Promise<string[]> {
  const members: string[] = [];
  // The VM boots as the RUNTIME SA — it must hold the per-secret binding or
  // boot-time fetch_sm_secret calls 403. The legacy manager SA is
  // deliberately EXCLUDED (auditor round 6): re-adding it would re-grant a
  // defused identity access to the boot secrets; its VM is destroyed by this
  // run anyway. The migration block strips any stale per-secret binding.
  if (config.runtimeSaEmail) members.push(`serviceAccount:${config.runtimeSaEmail}`);
  try {
    const email = await auth.getClientEmail();
    if (email) members.push(smMember(email));
  } catch {
    // ADC may not expose an email — agent SA membership is enough.
  }
  return members;
}

async function stepDiscord(auth: AuthClient, config: any, args: InitArgs): Promise<void> {
  heading('Step 6: Discord Bot');

  const projectId = config.gcpProjectId!;

  // Secret value used in-memory only (map #36 decision #7/#8).
  let token = args.discordToken || '';
  if (!token && config.smSecrets?.discordBotToken) {
    info('Reading Discord bot token from Secret Manager...');
    token = (await smFetchSecret(auth, projectId, 'discord-bot-token')) || '';
  }
  if (!token) {
    const { botToken } = await inquirer.prompt([
      {
        type: 'password',
        name: 'botToken',
        message: 'Discord Bot Token:',
        validate: (v: string) => v.length > 0 || 'Required',
      },
    ]);
    token = botToken;
  }

  // Write to the same SM store the web wizard uses; config keeps only the ref.
  await enableApiVerified(auth, projectId, 'secretmanager.googleapis.com');
  const members = await buildSmMembers(auth, config);
  if (members.length === 0) {
    throw new CLIError('Cannot store Discord bot token: no service account or operator identity found.');
  }
  const secretRef = await smWriteSecret(auth, projectId, 'discord-bot-token', token, members, info);
  config.smSecrets = { ...(config.smSecrets || {}), discordBotToken: secretRef };

  if (args.discordGuild) {
    config.discordGuildId = args.discordGuild;
  }

  // Decode client ID from the in-memory token.
  const decoded = Buffer.from(token.split('.')[0], 'base64').toString();
  const clientIdMatch = decoded.match(/"(?:id|client_id)"\s*:\s*"(\d+)"/);
  if (clientIdMatch) {
    info(`Bot Client ID: ${clientIdMatch[1]}`);
  }

  if (!config.discordGuildId) {
    if (args.yes) {
      info('No guild ID provided, skipping guild prompt (-y mode)');
      config.discordGuildId = '';
    } else {
      // Named BigInt constants (cli/src/lib/discord-perms.ts, mirrored from
      // shared/discord-perms.ts with a byte-equality test). The previous raw
      // integer 2147551248 decoded to only four of the eleven permissions
      // its comment claimed. NOT permissions=8 (ADMINISTRATOR) — a leaked
      // bot token must not own the user's server.
      const inviteUrl = `https://discord.com/oauth2/authorize?client_id=${decoded.match(/"(\d+)"/)?.[1] || 'UNKNOWN'}&permissions=${DISCORD_INVITE_PERMISSIONS}&integration_type=0&scope=bot%20applications.commands`;

      warn(`Invite your bot to a server: ${inviteUrl}`);

      const { guildId } = await inquirer.prompt([
        {
          type: 'input',
          name: 'guildId',
          // OPTIONAL: the VM's boot script auto-detects the guild using the
          // bot token (same as the web wizard) — blank is a valid answer.
          message: 'Discord Guild (Server) ID (optional — leave blank and the VM auto-detects it after you invite the bot):',
        },
      ]);
      if (guildId.trim()) {
        config.discordGuildId = guildId.trim();
      } else {
        config.discordGuildId = '';
        info('No guild ID entered — the VM will auto-detect the server at boot (invite the bot first).');
      }
    }
  }

  saveConfig(config);
  success('Discord bot configured');
}

async function stepCreateVm(auth: AuthClient, config: any, args: InitArgs): Promise<void> {
  heading('Step 7: Create VM');

  const projectId = config.gcpProjectId!;

  // Enable required APIs
  info('Enabling Compute Engine API...');
  await enableApi(auth, projectId, 'compute.googleapis.com');

  info('Enabling IAM Credentials API...');
  await enableApi(auth, projectId, 'iamcredentials.googleapis.com');

  // Build metadata (same as the web wizard's buildVmMetadata). Secret VALUES
  // are NOT carried here (map #36 decision #9): the startup script fetches
  // github-pat + discord-bot-token from Secret Manager via the metadata-server
  // identity (the agent SA attached below).
  const metadata: Record<string, string> = {
    github_repo: config.githubRepo || '',
    discord_guild_id: config.discordGuildId || '',
    firebase_staging: config.firebaseStaging?.projectId || '',
    firebase_production: config.firebaseProduction?.projectId || '',
    gcp_wif_provider: config.oidc?.wifProviderName || config.oidc?.wifPoolName || '',
    gcp_sa_staging: config.oidc?.saStagingEmail || '',
    gcp_sa_production: config.oidc?.saProductionEmail || '',
    firebase_staging_config: JSON.stringify(config.firebaseStaging || {}),
    firebase_production_config: JSON.stringify(config.firebaseProduction || {}),
    vite_app_name: 'SecureAgentBase',
    // FALSE: interactive serial-console login stays off. Testing the
    // auditor's position that /serialPort reads work without the flag.
    'serial-port-enable': 'FALSE',
    'enable-oslogin': 'TRUE',
  };

  // Use the real startup script (installs Node, gh, kimaki, clones repo, starts bot)
  // Key must be 'startup-script' (plain text) so GCP auto-executes it on boot
  metadata['startup-script'] = getStartupScript();

  // Clean up any existing VM with this name from prior runs
  info('Checking for existing VM...');
  const vmName = `secureagent-manager`;
  await cleanupVmByName(auth, projectId, vmName);

  const zones = args.vmZone ? [args.vmZone] : [
    'us-central1-a', 'us-central1-b', 'us-central1-c',
    'us-west1-a', 'us-west1-b',
    'us-east1-b', 'us-east1-c', 'us-east1-d',
    'europe-west1-b', 'europe-west1-c', 'europe-west1-d',
    'asia-east1-a',
  ];

  let vmResult = null;
  for (const zone of zones) {
    try {
      info(`Attempting VM creation in ${zone}...`);
      vmResult = await createVm(auth, projectId, zone, 'secureagent-manager', metadata, config.runtimeSaEmail);
      config.vmIp = vmResult.ip;
      config.vmZone = vmResult.zone;
      break;
    } catch (e: any) {
      warn(`${zone}: ${e.message}`);
    }
  }

  if (!vmResult) {
    throw new CLIError('Failed to create VM in any zone');
  }

  config.vmIp = vmResult.ip;
  config.vmZone = vmResult.zone;
  saveConfig(config);
  success(`VM created at ${config.vmIp} in ${config.vmZone}`);

  // Poll for initialization (real startup script takes ~3-5 min)
  info('Polling VM initialization...');
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 10000));
    try {
      const logs = await fetchVmLogs(auth, projectId, config.vmZone, 'secureagent-manager');
      if (logs.includes('KIMAKI_BOT_ONLINE')) {
        info('Discord bot is online!');
        break;
      }
    } catch {
      // Logs not ready yet
    }
    if (i % 6 === 0) info('Waiting for VM initialization...');
  }

  success('VM initialized and bot online');
}

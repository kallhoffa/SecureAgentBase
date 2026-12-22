import { describe, it, expect, beforeEach } from 'vitest';
import {
  WIZARD_CONFIG_KEY,
  WIZARD_PROGRESS_KEY,
  COMPLETION_STORAGE_FIELDS,
  sanitizeWizardConfigForStorage,
  restoreWizardState,
  emptyRestoredWizardState,
} from '../framework/infra-setup/wizard-storage';
import {
  initialWizardProgress,
  isStepCompleted,
  isStepLocked,
  isStepActive,
} from '../framework/infra-setup/wizard-progress';

// Mirror of the initial completion context in infra-setup.tsx on a fresh load
// with no live session credentials/tokens.
const freshSessionCtx = (restored = emptyRestoredWizardState()) => ({
  user: null,
  serviceAccountJson: null,
  firebaseStagingData: {},
  firebaseProductionData: {},
  billingEnabled: null,
  githubPat: '',
  discordBotAdded: false,
  vmIp: '',
  projectId: '',
  gcpConnected: false,
  ...restored,
});

describe('wizard storage — stale completion markers do not mark steps complete', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('a browser that previously completed setup mounts with no green steps when session is empty', () => {
    localStorage.setItem(
      WIZARD_CONFIG_KEY,
      JSON.stringify({
        gcp_project_id: 'my-proj',
        github_repo: 'kallhoffa/agentbase-testing',
        discord_guild_id: '123456',
        // Legacy persisted completion markers from an old build:
        vm_ip: '34.1.2.3',
        discord_bot_added: true,
        github_app_installed: true,
        god_sa_email: 'runtime@my-proj.iam.gserviceaccount.com',
        gcp_wif_provider: 'projects/1/locations/global/workloadIdentityPools/p/providers/github-provider',
        gcp_sa_staging: 'firebase-deploy-staging@my-proj.iam.gserviceaccount.com',
        gcp_sa_production: 'firebase-deploy-prod@my-proj.iam.gserviceaccount.com',
      })
    );
    localStorage.setItem(
      WIZARD_PROGRESS_KEY,
      JSON.stringify({
        githubPat: 'saved',
        discordBotToken: 'saved',
        serviceAccountJson: 'saved',
        gcpAccessToken: 'saved',
        expandedSteps: [1, 2, 3],
        vmHttpsUrl: 'https://34.1.2.3',
      })
    );

    const restored = restoreWizardState(localStorage);
    const ctx = freshSessionCtx(restored);

    // Safe non-completion text prefill only — never a completion signal.
    expect(restored).toEqual({
      githubRepoName: 'kallhoffa/agentbase-testing',
      discordGuildId: '123456',
    });
    expect(restored.vmIp).toBeUndefined();
    expect(restored.discordBotAdded).toBeUndefined();
    expect(restored.githubPat).toBeUndefined();

    // No step renders as green/completed on a fresh load.
    expect(isStepCompleted(initialWizardProgress, ctx, 1)).toBe(false);
    expect(isStepCompleted(initialWizardProgress, ctx, 2)).toBe(false);
    expect(isStepCompleted(initialWizardProgress, ctx, 3)).toBe(false);
    // Linear lock chain still holds: only step 1 is active.
    expect(isStepLocked(initialWizardProgress, ctx, 2)).toBe(true);
    expect(isStepLocked(initialWizardProgress, ctx, 3)).toBe(true);
    expect(isStepActive(initialWizardProgress, ctx, 1)).toBe(true);
  });

  it('clears the stale dev progress key and scrubs completion fields from stored config', () => {
    localStorage.setItem(
      WIZARD_CONFIG_KEY,
      JSON.stringify({
        gcp_project_id: 'my-proj',
        github_repo: 'owner/repo',
        vm_ip: '34.1.2.3',
        discord_bot_added: true,
        github_app_installed: true,
        god_sa_email: 'runtime@my-proj.iam.gserviceaccount.com',
        gcp_wif_provider: 'wif',
        gcp_sa_staging: 'staging@my-proj.iam.gserviceaccount.com',
        gcp_sa_production: 'prod@my-proj.iam.gserviceaccount.com',
      })
    );
    localStorage.setItem(WIZARD_PROGRESS_KEY, JSON.stringify({ githubPat: 'saved' }));

    restoreWizardState(localStorage);

    expect(localStorage.getItem(WIZARD_PROGRESS_KEY)).toBeNull();
    const stored = JSON.parse(localStorage.getItem(WIZARD_CONFIG_KEY));
    for (const field of COMPLETION_STORAGE_FIELDS) {
      expect(stored).not.toHaveProperty(field);
    }
    // The staging access marker key still exists with non-completion config.
    expect(stored.gcp_project_id).toBe('my-proj');
    expect(stored.github_repo).toBe('owner/repo');
  });

  it('does not rewrite storage when no stale completion fields are present', () => {
    const clean = JSON.stringify({ github_repo: 'owner/repo', gcp_project_id: 'p' });
    localStorage.setItem(WIZARD_CONFIG_KEY, clean);

    restoreWizardState(localStorage);

    expect(localStorage.getItem(WIZARD_CONFIG_KEY)).toBe(clean);
    expect(localStorage.getItem(WIZARD_PROGRESS_KEY)).toBeNull();
  });

  it('live session state still drives completion (derivation unchanged)', () => {
    const restored = restoreWizardState(localStorage);
    // Simulate signals set THIS session by live actions:
    const ctx = freshSessionCtx({ ...restored, discordBotAdded: true, githubPat: 'ghp_x', vmIp: '1.2.3.4' });
    expect(isStepCompleted(initialWizardProgress, ctx, 1)).toBe(true);
    expect(isStepCompleted(initialWizardProgress, ctx, 2)).toBe(true);
    expect(isStepCompleted(initialWizardProgress, ctx, 3)).toBe(true);
  });

  it('handles empty, corrupt, and unavailable storage safely', () => {
    expect(restoreWizardState(null)).toEqual({ githubRepoName: '', discordGuildId: '' });
    expect(restoreWizardState(localStorage)).toEqual({ githubRepoName: '', discordGuildId: '' });

    localStorage.setItem(WIZARD_CONFIG_KEY, '{not json');
    expect(restoreWizardState(localStorage)).toEqual({ githubRepoName: '', discordGuildId: '' });

    const throwingStorage = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); },
      removeItem() { throw new Error('denied'); },
    };
    expect(restoreWizardState(throwingStorage)).toEqual({ githubRepoName: '', discordGuildId: '' });
  });
});

describe('sanitizeWizardConfigForStorage', () => {
  it('strips every completion marker but keeps non-completion infrastructure config', () => {
    const input = {
      gcp_project_id: 'p',
      github_repo: 'owner/repo',
      discord_guild_id: 'g',
      vm_ip: '1.2.3.4',
      discord_bot_added: true,
      github_app_installed: true,
      god_sa_email: 'sa@p.iam.gserviceaccount.com',
      gcp_wif_provider: 'wif',
      gcp_sa_staging: 'staging@p.iam.gserviceaccount.com',
      gcp_sa_production: 'prod@p.iam.gserviceaccount.com',
    };
    expect(sanitizeWizardConfigForStorage(input)).toEqual({
      gcp_project_id: 'p',
      github_repo: 'owner/repo',
      discord_guild_id: 'g',
    });
  });

  it('never writes back completion markers across sessions', () => {
    const persisted = sanitizeWizardConfigForStorage({ vm_ip: '1.2.3.4', discord_bot_added: true, github_repo: 'a/b' });
    localStorage.clear();
    localStorage.setItem(WIZARD_CONFIG_KEY, JSON.stringify(persisted));

    const restored = restoreWizardState(localStorage);
    expect(restored).toEqual({ githubRepoName: 'a/b', discordGuildId: '' });
    expect(JSON.parse(localStorage.getItem(WIZARD_CONFIG_KEY))).toEqual({ github_repo: 'a/b' });
  });

  it('returns an empty object for non-object input', () => {
    expect(sanitizeWizardConfigForStorage(null)).toEqual({});
    expect(sanitizeWizardConfigForStorage(undefined)).toEqual({});
    expect(sanitizeWizardConfigForStorage('x')).toEqual({});
    expect(sanitizeWizardConfigForStorage([1, 2])).toEqual({});
  });
});

// wizard-storage — pure helpers for what the wizard may rehydrate from
// browser storage on a fresh mount, and what it is allowed to persist.
//
// INVARIANT: step completion is derived strictly from live, in-memory
// session state (see wizard-progress.js: discordBotAdded, githubPat, vmIp
// created THIS session, ...). Nothing persisted in localStorage may make a
// step render as complete/green on a fresh load when the live session
// signals are absent.
//
// Older builds persisted completion markers in `infra_config_pending`
// (vm_ip, discord_bot_added, github_app_installed, god_sa_email, OIDC
// values) and a dev-only `infra_form_progress` key carrying 'saved'
// presence markers. We strip those fields on write, and on load we delete
// the stale progress key and scrub the legacy completion fields from the
// stored config so existing browsers reset automatically without manual
// cache clearing. Credentials/tokens/PATs are never persisted here.

export const WIZARD_CONFIG_KEY = 'infra_config_pending';
export const WIZARD_PROGRESS_KEY = 'infra_form_progress';

// Persisted completion markers from older builds. Never written back and
// scrubbed from storage on load — completion must come from live state.
export const COMPLETION_STORAGE_FIELDS = [
  'vm_ip',
  'discord_bot_added',
  'github_app_installed',
  'god_sa_email',
  'gcp_wif_provider',
  'gcp_sa_staging',
  'gcp_sa_production',
];

export const emptyRestoredWizardState = () => ({
  githubRepoName: '',
  discordGuildId: '',
});

// Strip completion markers before writing to localStorage.
export const sanitizeWizardConfigForStorage = (config) => {
  if (!config || typeof config !== 'object' || Array.isArray(config)) return {};
  const clean = { ...config };
  for (const field of COMPLETION_STORAGE_FIELDS) {
    delete clean[field];
  }
  return clean;
};

// Read browser storage for safe, non-completion UI prefill and clear stale
// progress/completion data. Never returns a value that would mark a step
// complete: callers only receive text-field prefills (repo name, guild id).
export const restoreWizardState = (storage) => {
  const restored = emptyRestoredWizardState();
  if (!storage) return restored;

  // Legacy dev-only progress key: presence markers ('saved') and
  // expandedSteps from old builds. Always remove it.
  try {
    storage.removeItem(WIZARD_PROGRESS_KEY);
  } catch {
    // Storage unavailable (private mode/quota) — nothing to clean.
  }

  let raw;
  try {
    raw = storage.getItem(WIZARD_CONFIG_KEY);
  } catch {
    raw = null;
  }
  if (!raw) return restored;

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return restored;
  }

  const hadStale = COMPLETION_STORAGE_FIELDS.some((field) =>
    Object.prototype.hasOwnProperty.call(parsed, field)
  );
  if (hadStale) {
    try {
      storage.setItem(
        WIZARD_CONFIG_KEY,
        JSON.stringify(sanitizeWizardConfigForStorage(parsed))
      );
    } catch {
      // Best-effort cleanup; read path below still ignores stale fields.
    }
  }

  if (typeof parsed.github_repo === 'string') restored.githubRepoName = parsed.github_repo;
  if (typeof parsed.discord_guild_id === 'string') {
    restored.discordGuildId = parsed.discord_guild_id;
  } else if (typeof parsed.discordGuildId === 'string') {
    restored.discordGuildId = parsed.discordGuildId;
  }
  return restored;
};

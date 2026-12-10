/**
 * Wizard-parity gating for the token steps (GitHub + OIDC, Discord):
 * - an explicit --no-github / --no-discord flag skips the step;
 * - a token provided via flag or env var, or a stored Secret Manager
 *   reference (re-runs read the secret on demand), runs headless;
 * - otherwise an interactive TTY PROMPTS (the default — same UX as the web
 *   wizard; previously these steps were silently skipped without a flag);
 * - a non-interactive run with no token skips with instructions instead of
 *   hanging on a prompt nobody can answer (preserves CI/e2e behavior).
 *
 * Kept in a dependency-free module so the unit test can import it without
 * dragging node built-ins into the web test suite's coverage transform.
 */
export type SecretStepDecision = 'run' | 'skip-flag' | 'skip-noninteractive';

export const decideSecretStep = (o: {
  explicitSkip: boolean;
  token?: string;
  smRef?: string;
  interactive: boolean;
}): SecretStepDecision => {
  if (o.explicitSkip) return 'skip-flag';
  if (o.token || o.smRef || o.interactive) return 'run';
  return 'skip-noninteractive';
};

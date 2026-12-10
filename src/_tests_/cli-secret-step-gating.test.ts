import { describe, it, expect } from 'vitest';
import { decideSecretStep } from '../../cli/src/lib/secret-step';

describe('CLI secret-step gating (GitHub / Discord defaults)', () => {
  it('prompts by default in an interactive run (wizard parity)', () => {
    expect(
      decideSecretStep({ explicitSkip: false, interactive: true })
    ).toBe('run');
  });

  it('runs headless when a token is provided via flag or env', () => {
    expect(
      decideSecretStep({ explicitSkip: false, token: 'ghp_x', interactive: false })
    ).toBe('run');
  });

  it('runs headless on re-runs with a stored Secret Manager reference', () => {
    expect(
      decideSecretStep({ explicitSkip: false, smRef: 'projects/p/secrets/github-pat', interactive: false })
    ).toBe('run');
  });

  it('skips with instructions in a non-interactive run with no token (CI/e2e parity)', () => {
    expect(
      decideSecretStep({ explicitSkip: false, interactive: false })
    ).toBe('skip-noninteractive');
  });

  it('skips immediately on the explicit --no-github / --no-discord flag, even with a token', () => {
    expect(
      decideSecretStep({ explicitSkip: true, token: 'ghp_x', interactive: true })
    ).toBe('skip-flag');
  });
});

import { describe, it, expect } from 'vitest';
import { stepErrorFor, isStep4ScopedError } from '../framework/infra-setup/step-errors';

describe('step error scoping — Step 4 OIDC/GitHub errors never render in Step 3', () => {
  it('identifies Step 4-scoped messages', () => {
    expect(isStep4ScopedError('GitHub setup failed: boom')).toBe(true);
    expect(isStep4ScopedError('OIDC setup failed: boom')).toBe(true);
    expect(isStep4ScopedError('Failed to upload GitHub variables: boom')).toBe(true);
    expect(isStep4ScopedError('Billing must be enabled on your GCP project')).toBe(false);
    expect(isStep4ScopedError(null)).toBe(false);
  });

  it('Step 3 renders billing errors but not GitHub/OIDC setup errors', () => {
    expect(stepErrorFor(3, { error: 'Billing must be enabled on your GCP project' }))
      .toBe('Billing must be enabled on your GCP project');
    expect(stepErrorFor(3, {
      error: 'GitHub setup failed: Workload Identity Pool did not propagate after retries.',
      oidcError: 'GitHub setup failed: Workload Identity Pool did not propagate after retries.',
    })).toBeNull();
    expect(stepErrorFor(3, { error: 'OIDC setup failed: Permission denied' })).toBeNull();
  });

  it('Step 4 renders only its own oidcError state', () => {
    expect(stepErrorFor(4, {
      error: null,
      oidcError: 'GitHub setup failed: Workload Identity Pool did not propagate after retries.',
    })).toBe('GitHub setup failed: Workload Identity Pool did not propagate after retries.');
    expect(stepErrorFor(4, { error: 'Billing must be enabled on your GCP project', oidcError: null })).toBeNull();
  });

  it('Step 1/2 keep the global error state', () => {
    expect(stepErrorFor(2, { error: 'GitHub setup failed: repo collision' })).toBe('GitHub setup failed: repo collision');
    expect(stepErrorFor(1, { error: 'Discord token invalid' })).toBe('Discord token invalid');
  });
});

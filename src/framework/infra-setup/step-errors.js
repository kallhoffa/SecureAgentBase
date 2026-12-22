// Step-error scoping for the infra-setup wizard.
//
// The wizard historically kept ONE global `error` string rendered at the top
// and inside Steps 1-3 (including the "3. Billing" section). Step 4 (CI
// Deployment / OIDC) reused that same state for its GitHub/WIF failures, so
// a Step 4 failure rendered a duplicate "GitHub setup failed: ..." banner
// inside Step 3's Billing section.
//
// Step 4 now owns a dedicated `oidcError` state rendered only inside Step 4.
// The helpers below make the step boundary explicit and guarantee Step 3
// never renders Step-4-scoped messages even if a legacy caller writes one
// into the global `error` state.

export const STEP4_ERROR_PREFIXES = [
  'GitHub setup failed:',
  'OIDC setup failed:',
  'Failed to upload GitHub variables:',
];

export const isStep4ScopedError = (message) => {
  if (typeof message !== 'string') return false;
  return STEP4_ERROR_PREFIXES.some((prefix) => message.startsWith(prefix));
};

// Which error message (if any) a given step renders. Step 3 renders the
// global error state, minus any Step-4-scoped message. Step 4 renders only
// its own oidcError state.
export const stepErrorFor = (step, { error, oidcError } = {}) => {
  if (step === 4) return oidcError || null;
  if (step === 3) {
    if (!error || isStep4ScopedError(error)) return null;
    return error;
  }
  return error || null;
};

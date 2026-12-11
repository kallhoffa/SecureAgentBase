// Open-redirect guard for auth flows (login / signup / protected routes).
//
// A raw `returnUrl` from the query string is attacker-controlled:
//   /login?returnUrl=https://evil.example  — full URL (react-router treats
//   it as external navigation)
//   /login?returnUrl=//evil.example        — protocol-relative, becomes
//   https://evil.example after the browser normalizes it
//   /login?returnUrl=/\evil.example         — backslash trick some browsers
//   treat as protocol-relative
// Only a relative path starting with a single '/' is safe to navigate to.
export const getSafeReturnUrl = (raw: string | null | undefined, fallback = '/'): string => {
  if (!raw) return fallback;
  // Reject anything that isn't a plain relative path: other schemes
  // (https:, javascript:, data:), protocol-relative //, backslash tricks,
  // and non-/-prefixed values.
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return fallback;
  }
  // React-router navigate() also accepts full URLs — this check makes the
  // contract explicit even if the prefix test above already covers them.
  if (/:\/\//.test(raw)) return fallback;
  return raw;
};

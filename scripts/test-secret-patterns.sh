#!/usr/bin/env bash
# CI canary: asserts every pattern in scripts/secret-patterns.txt is live ERE
# that matches a synthetic fixture. The scan loop once used plain grep (BRE)
# and silently killed every quantified pattern — dialect drift must never
# again disable the gate without CI noticing.
set -euo pipefail

FIXTURES=$(mktemp -d)
trap 'rm -rf "$FIXTURES"' EXIT
{
  # Exact-length synthetic secrets (never real):
  printf 'GITHUB_PAT=ghp_%s\n'  "$(printf 'A%.0s' $(seq 1 36))"
  printf 'GITHUB_PAT=github_pat_%s\n' "$(printf 'A%.0s' $(seq 1 80))"
  printf 'CLIENT_SECRET=%s\n' "$(printf 'a%.0s' $(seq 1 32))"
  printf 'FIREBASE_API_KEY=AIza%s\n' "$(printf 'A%.0s' $(seq 1 35))"
  # Assembled at runtime from split fragments so this SOURCE file contains no
  # line that literally matches the scan patterns (the scanner stays honest).
  printf 'SERVICE_ACCOUNT_DATA %s%s\n' '"priv' 'ate_key"'
  printf -- '-----BEGIN %sKEY-----\n' 'RSA PRIVATE '
  printf -- '-----BEGIN %sKEY-----\n' 'PRIVATE '
  printf 'AKIA%s\n' "$(printf 'A%.0s' $(seq 1 16))"
} > "$FIXTURES/secrets.txt"

FAIL=0
while IFS= read -r pattern || [ -n "$pattern" ]; do
  case "$pattern" in ''|'#'*) continue ;; esac
  # Exercise the PRODUCTION invocation: the hook runs
  # `xargs -0 grep -lE -- "$pattern"` — a canary that tests a different
  # invocation form once reported "all live" while production was dead.
  if ! printf '%s\n' "$FIXTURES/secrets.txt" | tr '\n' '\0' | xargs -0 grep -lE -- "$pattern" >/dev/null 2>&1; then
    echo "DEAD PATTERN (matches no fixture): $pattern"
    FAIL=1
  fi
done < scripts/secret-patterns.txt

[ "$FAIL" -eq 0 ] && echo "All secret patterns are live ERE (canary OK)."
exit $FAIL

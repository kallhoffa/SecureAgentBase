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
  echo 'SERVICE_ACCOUNT_DATA "private_key"'
  echo '-----BEGIN RSA PRIVATE KEY-----'
  echo '-----BEGIN PRIVATE KEY-----'
  printf 'AKIA%s\n' "$(printf 'A%.0s' $(seq 1 16))"
} > "$FIXTURES/secrets.txt"

FAIL=0
while IFS= read -r pattern; do
  case "$pattern" in ''|'#'*) continue ;; esac
  # -- guards patterns that begin with '-'
  if ! grep -qE -- "$pattern" "$FIXTURES/secrets.txt"; then
    echo "DEAD PATTERN (matches no fixture): $pattern"
    FAIL=1
  fi
done < scripts/secret-patterns.txt

[ "$FAIL" -eq 0 ] && echo "All secret patterns are live ERE (canary OK)."
exit $FAIL

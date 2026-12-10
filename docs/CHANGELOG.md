# Changelog

Chronological record of changes. Durable rules stay in `AGENTS.md`; this file
captures outcomes, fixes and releases.

## 2026-12-10 (c)

- **Project-ID 409 self-heal**: GCP project IDs are globally unique across ALL of Google Cloud, so a "brand new" name can still be owned by a stranger — the wizard's visibility preflight can't see that, and create died with a raw "Requested entity already exists". Both wizard and CLI now retry once with a 4-hex suffix on the ID (display name unchanged) and tell the user; a double-409 fails closed with an explanation. 3 unit tests cover `createProjectUnique`.
- **Stuck-user signposts**: the wizard now ends with a persistent "Stuck on a step?" card (copy the error + browser console, open an issue; serial logs safe to paste, tokens never) and the CLI prints a report link on every failure. The card also sets expectations about DevTools: red 404/409/CORS lines during setup are the wizard's own propagation probes recovering — trust the wizard UI over the console. Completes the feedback loop started in v1.5.42: issue template (what info to include) → landing-page link → in-product guidance at the point of failure.
- **update-bundle pipeline**: repaired two stacked failures from the PR #132 Node bump — a doubled quote that made the workflow unparseable (every run died at trigger time; fixed in #137 with a parse-all-workflows test guard in `npm run check`) and the nonexistent `node:22.24.0-bullseye` image (Debian bullseye LTS-EOL; switched to `bookworm`, #138). First green bundle run in a day; new Node 22 bundle signed and on GCS.
- **OG preview**: production verified byte-identical with the new `og-image.png` (hash match). Stale link previews are per-platform caches — LinkedIn: Post Inspector to force a re-scrape; Discord: cache-busting query string.

## 2026-12-10 (b)

- **Feedback path**: GitHub issue template (`.github/ISSUE_TEMPLATE/bug-report.md`) + a "leave a note / report a bug" link on the landing page. Policy in the template: console and VM serial logs are safe to paste (secrets are redacted by design); tokens/PATs never.
- **Wizard repo naming**: the GitHub step now shows an editable **repository name field before the create attempt** (defaults to the project name) instead of silently deriving `projectName || 'SecureAgentBase'` and only offering a rename after a collision.
- **npm README**: `cli/README.md` added — the npm package page previously showed no readme. Verified included in the published tarball.
- **CLI Discord prompt**: the guild ID prompt now says it is **optional** and explains the VM auto-detects the server at boot (blank was always valid, but the prompt implied it was required). `--discord-guild` help + `docs/cli.md` updated to match.

## 2026-12-10

- **CLI wizard parity**: `init` now **prompts for the GitHub PAT and Discord bot token by default** (interactive TTY), instead of silently skipping Steps 5/6 without flags. Tokens can still be supplied headless via `--github-pat` / `--discord-token` or their `SECUREAGENTBASE_*` env vars; new `--no-github` / `--no-discord` flags skip a step explicitly; non-interactive runs without a token skip with instructions (CI/e2e behavior preserved). Gating centralized in a tested `decideSecretStep()` helper; docs/cli.md updated.
- **IAM resource IDs (deterministic 404)**: the CLI passed the bare account name (`secureagent-runtime`) where GCP's IAM resource path requires the SA's **email or numeric ID** — `grantRoleOnServiceAccount` 404'd "Unknown service account" on every attempt (propagation retries can't fix a malformed ID). Same latent bug in the legacy TokenCreator strip (`revokeSaLevelMember`), silently no-oping behind its 404-tolerant catch. Fixed by passing full emails in `init.ts` and normalizing bare IDs to `accountId@project.iam.gserviceaccount.com` inside all four SA-level helpers in `gcp.ts`; URL-shape test guards regression.

## 2026-12-09

- **VM runtime**: bumped the pinned Node from `20.18.0` to `22.24.0` in the VM startup script, `scripts/build-bundle.sh`, and `.github/workflows/update-bundle.yml` (tarball SHA256 re-pinned to the official checksum). kimaki 1.4.x calls `Promise.withResolvers` — a Node 22 API — so VMs booted on Node 20 crashed at `kimaki.service` startup with `Promise.withResolvers is not a function`. Added a unit-test floor (`scripts.test.ts`) asserting the startup script pins Node ≥ 22.
- **IAM propagation**: `grantRoleOnServiceAccount` (CLI) and the wizard's SA policy read now retry up to 6 × 5s on `404 Unknown service account` — GCP's IAM policy backend lags SA creation by seconds, which aborted fresh-project init at Step 2 (PR #131). Same propagation-lag class as the Firebase webApp fixes in PR #129.
- **Fresh-project onboarding**: PRs #129/#130 — 404-tolerant legacy SA checks, Firebase long-running Operation polling, `listWebApps`/config retries, ADC userinfo fallback, and 8 unit tests covering the fresh-project paths e2e cannot reach.

## 2026-11-16

- **Dependencies**: cleared 4 fresh advisories — cross-spawn 7.1.2 (critical command injection), react-router 8.5.3 (high; runtime dep, full suite re-run), glob 14.0.7, minimatch 11.0.10 via override (no in-range fix existed). npm audit back to 0.
- **Docs**: added `docs/oauth-verification-submission.md` — the complete operator package for issue #19 (Verification Center answers, per-scope justifications grounded in the wizard's actual API calls, limited-use statement, demo video script).

## 2026-10-29 (v1.5.2 release, 5c40fa6)

- **Release**: `v1.5.2` — staging gate, production deploy and npm publish all green. Production bundle verified to serve `LEGAL_URLS` from `secureagentbase.com`; npm registry at `1.5.2`.
- **Legal URLs**: `LEGAL_URLS` now points at `secureagentbase.com/privacy` and `/terms` instead of `agentbase.web.app` (Google rejects production consent screens on Public Suffix List subdomains). Recorded as ADR-0007. Merged as PR #70 — the first change through the newly enabled branch protection (10 required checks, PRs mandatory, force pushes blocked).
- **Branch protection**: `main` now requires a PR with all 10 PR-context checks green; direct pushes (admin included) are rejected, force pushes and deletions blocked. Verified by attempting and being rejected. `CODEOWNERS` stays advisory while the repo is single-maintainer (self-approval deadlock).

## 2026-10-29 (v1.5.1 release, 9a7a316)

- **Release**: `v1.5.1` shipped the apt-key fingerprint verification added after `v1.5.0`. Staging E2E gate, production deploy and npm publish all green; the published tarball confirmed to contain `key_fprs_allowlisted()` and both pinned fingerprints. Production live.
- **VM hardening**: The git-core PPA key (keyserver.ubuntu.com) and the GitHub CLI keyring (cli.github.com) were previously installed into `/usr/share/keyrings` unverified. Both are now checked against fingerprints pinned in the startup script, and the apt repository is skipped entirely on mismatch — a missing PPA downgrades git to the distro version, a substituted signing key is root code execution. The check rejects *every* primary key not in the allowlist, so a key appended to a genuine keyring is refused.

## 2026-10-29 (bbaceb6, 047dd70, bb8e962, 7515fbb, c358da3, 4962f0a, v1.5.0 release)

- **Release**: `v1.5.0` shipped. Staging E2E gate (full wizard + CLI e2e), production deploy and npm publish all green; `secureagentbase@1.5.0` verified on the registry and its bundled startup script confirmed to contain the pinned kimaki. `patched_versions: 1.5.0` recorded on `GHSA-jr35-vrjh-x8m8` / `GHSA-8v3r-8672-22m5` (published advisories cannot be closed through the API).
- **Supply chain**: The bundle pipeline no longer runs `curl … | bash` and no longer pulls any floating version. Every input is pinned to an exact version *and* SHA256, verified with `sha256sum -c`: opencode `1.18.9`, gh `2.63.2`, Node `20.18.0`, Bun `1.1.42`. `kimaki@latest` became `kimaki@1.4.0` in the bundle build, the VM startup script, the `npx -y` registration fallback, and `scripts/build-bundle.sh`. Docker image `node:20-bullseye` became `node:20.18.0-bullseye`. Fixes `GHSA-jr35-vrjh-x8m8` / `GHSA-8v3r-8672-22m5`.
- **Security (pre-review)**: Dropped the `--sa-key` flag from the landing-page copy, deleted the undeployed `functions/create-secret/` function (took a raw service-account key in `req.body`), deleted the dead `secret-storage.js`, and added `.github/CODEOWNERS`.
- **CI**: Pinned the three Playwright jobs to `ubuntu-24.04`. GitHub moved `ubuntu-latest` to 26.04, where Playwright cannot install Chromium (`Playwright does not support chromium on ubuntu26.04-x64`).
- **Dependencies**: Cleared 7 newly published advisories (vite, vitest/@vitest/mocker, zod, qs, fast-uri) with same-major bumps; `npm audit` back to 0. Kept `typed-rest-client` at 2.3.1 because Stryker requires `~2.3.0`.
- **CLI**: `SECUREAGENTBASE_GITHUB_PAT` / `SECUREAGENTBASE_DISCORD_TOKEN` env fallbacks so tokens stay out of argv; explicit flags still win.

## 2026-10-01 (e1361a9, fcf8b1b, 81cbfca)

- **CLI**: Added `ensureAdc()` to guide users through `gcloud auth application-default login` instead of dying on raw Google Auth errors; `init` and `destroy` now surface copy-pasteable "Fix/Then/Docs" guidance. Handles common cases (no credential source, expired/revoked, gcloud missing, scope-less VM, GCE metadata) without spawning the interactive login on a GCE VM.
- **Security**: Fixed `npm audit` by overriding vulnerable transitives (@grpc/grpc-js, brace-expansion, @vitest/mocker, fast-uri, qs) so the security scan passes.
- **CI**: Unshared concurrency between deploy workflows (`secureagentbase-e2e`) to prevent e2e races.
- **CLI**: `secureagentbase --version` now reads from `cli/package.json`.

## 2026-09-30 (4d9f97d, b66dccb, 3829e96, b4db476)

- **Discord cleanup**: Added `scripts/e2e-discord-cleanup.sh`; both e2e workflows now run pre-flight and post-run (always) cleanup of `#agentbase-testing` channels.
- **Billing/roles**: Staging deploy SA gets `billing.projectManager` + `compute.admin`. Stopped unlinking billing between e2e suites.
- **Cache headers**: `firebase.json` sets immutable assets and no-store for HTML to kill stale bundle issues.
- **VM pre-flight**: Hardened teardown and cleanup of leftover `secureagent-manager` VMs before wizard runs.

## 2026-09-30 (v1.4.7 release)

- Gate green, production deployed, `secureagentbase@1.4.7` published to npm.
- Tag moved to `b66dccb`. Production serves updated assets (409 classifier included).

## Earlier

See git history for full detail. This changelog tracks user-visible behavior,
security fixes, and CI hardenings only; resolved-debug sections were removed
from `AGENTS.md` in favour of ADRs.
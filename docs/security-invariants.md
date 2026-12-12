# Security Invariants

The rubric the adversarial security auditor gates against (`.opencode/agent/security-auditor.md`).
Every rule here exists because something concrete happened or was caught in this repo.
Keep it current: when the auditor or CI catches a new anti-pattern, add the invariant
**and** the deterministic `.semgrep/` rule in the same PR.

## Identity & secrets

1. **Firestore writes go through the guardrails layer** (`src/guardrails/`). Raw
   `setDoc`/`updateDoc`/`addDoc`/`deleteDoc` outside `src/guardrails/` is a defect; CI's
   Grep Guard already fails the build on it.
2. **Credentials never persist client-side.** No GitHub PATs, Discord tokens, SA keys, or
   OAuth tokens in `localStorage`, Firestore documents, or VM instance metadata. Secrets
   live only in GCP Secret Manager; the VM fetches them at boot via `fetch_sm_secret`.
   Metadata carries non-sensitive config only.
3. **Telemetry is scrubbed.** Sentry: replays mask all text/inputs; `beforeSend` redacts
   GitHub PATs (classic + fine-grained), Discord tokens, Slack tokens, Google access
   tokens/API keys, and Bearer headers from `message`, `exception.values`, `request`,
   `breadcrumbs`, `extra`, `contexts`, `tags`. Adding a Sentry field = adding its scrub.
4. **Startup scripts never interpolate user input into heredocs.** Anything piped into a
   root-executed script is either validated against a strict allowlist pattern or passed
   out-of-band (Secret Manager / metadata with validation).

## IAM & least privilege

5. **The agent VM's runtime SA holds the minimum it needs** — today that is
   `roles/secretmanager.secretAccessor` and nothing else. Provisioning privileges live
   with the operator's token, never on the box the agents run on.
6. **Never write an IAM policy without an etag.** An etag-less `setIamPolicy` wipes every
   other binding on the resource. Read the policy, mutate it, write it back with its etag;
   on conflict, re-read and retry — never fall back to a bare policy.
7. **User-controlled strings never reach IAM CEL conditions or principalSet URLs
   unvalidated.** Repo names must match `^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$` before
   interpolation.
8. **Firebase authorized domains are exact.** `<projectId>.web.app`,
   `<projectId>.firebaseapp.com`, `localhost` (dev only). Never `*.web.app` or
   `*.firebaseapp.com` — shared public suffixes.
9. **Discord invite permissions are the named BigInt bits in `shared/discord-perms.ts`**
   (mirrored into `cli/src/lib/discord-perms.ts`, byte-equality tested). The invite carries
   exactly MANAGE_CHANNELS, VIEW_CHANNEL, SEND_MESSAGES (+in threads), EMBED_LINKS,
   ATTACH_FILES, READ_MESSAGE_HISTORY, USE_APPLICATION_COMMANDS, and the three
   thread-management bits — computed from names, never a raw integer.
   `permissions=8` (ADMINISTRATOR) grants full server takeover to a leaked bot token;
   the forbidden bits are asserted clear by unit test.

## Supply chain

10. **No `curl … | bash`, ever.** Installers are replaced by pinned, SHA256-verified
    release assets (`sha256sum -c` before extraction or execution).
11. **No floating versions in CI or bundles.** Actions pin commit SHAs (no `@master`),
    Docker images pin exact tags, npm installs in the bundle pipeline come from the
    committed lockfile via `npm ci --ignore-scripts`.

## Corrections

- **serial-port-enable: testing FALSE** (2026-12-05): the wizard polls
  `/serialPort?port=1` — the only browser-reachable serial endpoint
  (probed: `getSerialPortOutput` is CORS-blocked in every form). The
  auditor's position is that this read works without the flag; v1.5.15's
  first-test pass partially supports that (the wizard's own reads may
  have worked with flag=FALSE). The second-test 404s may have been a
  zone-sweep issue in the e2e, not a flag dependency. This entry will
  be updated with the gate result.

## Process

12. **`main` is protected** (PR + 10 required checks; direct pushes rejected, admins
    included). **`git push --no-verify` is forbidden** (AGENTS.md); hooks are discipline,
    CI is the boundary.
13. **Security-relevant findings become deterministic rules.** If the auditor catches it,
    the same PR adds the `.semgrep/` rule so GitHub Actions enforces it forever after.
14. **Claims match evidence** (`docs/branding.md`): marketing and PR descriptions never
    promise security properties the code does not machine-enforce.

## Network & transport

15. **Plaintext `node:http` is forbidden outside the link-local GCP metadata endpoint.**
    External requests must use HTTPS (`fetch` / `node:https`). The GCP metadata server
    (`metadata.google.internal` / `169.254.169.254`) is link-local and HTTP-only by
    design; its sole call in `functions/budget-killswitch/index.js` carries explicit
    inline exemptions (`no-node-http-import` and `node-http-non-metadata`), while
    `.semgrep/appsec-ratchet.yml` blocks all other `http`/`node:http` imports,
    requests, and binding aliases repo-wide.

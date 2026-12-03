---
name: security-audit
description: Adversarial security audit of a diff or the full cross-file surface, gated by docs/security-invariants.md. Use pre-push (automatic, diff-only) or pre-release (manual, full surface). Read-only auditor; never edits code.
---

# Security Audit

Two workflows, one rubric (`docs/security-invariants.md`), one read-only auditor
(`.opencode/agent/security-auditor.md`).

## Workflow 1 — Pre-push, diff-only (automatic)

`scripts/pre-push.sh` (stage 3) runs after `npm run check` via the repo's
`pre-push` hook. It sends the upstream diff (lockfiles and prerendered snapshots excluded) to the
running OpenCode server as the `security-auditor` agent and gates on
`VERDICT: PASS`. Output lands in `.scratch/last-security-audit.md`.

RAM discipline on small VMs:

- `npm run check` runs and **exits** before the audit starts — no overlapping
  Vitest/Vite/OpenCode memory.
- The audit attaches to Kimaki's already-running OpenCode server
  (`opencode run --attach`); never boots a second daemon.
- `flock /tmp/opencode-security-audit.lock` serializes concurrent pushes.
- The hook fails closed when no server is reachable; it never silently skips.

## Workflow 2 — Pre-release, full surface (manual)

Before tagging `vX.Y.Z`, audit the whole cross-file surface — multi-PR
privilege-escalation bugs hide across file boundaries:

```
.firestore.rules, firebase.json, src/index.tsx,
src/framework/infra-setup/, cli/src/, shared/startup-script.sh,
.github/workflows/, .semgrep/
```

Run `/security-audit full` (`.opencode/command/security-audit.md`) or invoke the
auditor agent directly with those paths.

## The ratchet

Every concrete anti-pattern the auditor catches becomes a `.semgrep/` rule **in the
same PR** (see `docs/security-invariants.md` §13). Deterministic rules survive
`--no-verify`; the auditor exists for the novel architectural flaws no rule can
anticipate yet.

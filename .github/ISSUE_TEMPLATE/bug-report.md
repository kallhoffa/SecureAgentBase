---
name: Bug report
about: Something broke in the wizard, CLI, or on a provisioned VM
title: '[bug] '
labels: bug
---

**What were you doing?**
Wizard step number, CLI command, or VM stage (boot / agent / deploy).

**What happened?**
What you saw — error message, screenshot, or the step that hung.

**What did you expect?**

**Environment**
- Browser + OS (wizard) or Node version (CLI)
- CLI version if applicable (`secureagentbase --version`)

**Logs**

Browser DevTools console output and CLI terminal output are both useful — paste them.
If the failure was during VM provisioning, the serial-console log (wizard "View Logs")
helps too: it prints only SET/UNSET markers for secrets, never the values themselves.

> [!WARNING]
> **Never paste tokens or secrets** — GitHub PATs (`ghp_…`), Discord bot tokens, or
> Firebase/GCP credentials. Redact them before posting.

# TODO

Planned work items that are not yet implemented. Keep entries concrete and
reference the files/systems they touch.

## Safe upgrade workflow for long-running SecureAgentBase servers

Add a first-class, idempotent upgrade path for VMs that were provisioned by an
older wizard/startup script — e.g. a `secureagentbase upgrade` CLI command and an
in-VM upgrade helper kept in sync with `shared/startup-script.sh`. It must cover
the real failure modes observed on long-running hosts:

- **Pre-flight disk and inode checks (prevent mid-upgrade `ENOSPC`).**
  Check `df -h /` and `df -i /` headroom before touching packages; offer safe
  pruning of `journalctl --vacuum-size`, npm caches, `/tmp/opencode/*`,
  `/root/.local/share/opencode/tool-output/*`, and `*.heapsnapshot`.
- **Node.js / Kimaki / OpenCode compatibility matrix and pins.**
  Validate runtime engines before upgrading (Node.js >= 22 LTS is required by
  Kimaki for `Promise.withResolvers`, `undici`, and `@discordjs/voice`). Account
  for OpenCode v2 CLI/service changes (lowercase `--log-level warn`, shared
  `opencode serve --service` model, `opencode run` flags such as `--server`
  replacing `--attach`/`--dir`). Keep `shared/startup-script.sh` aligned with the
  same tested version pins used for fresh VMs.
- **Clean service stop, orphan cleanup, and DB backup.**
  Stop `kimaki.service` cleanly (`systemctl stop --no-block`, with a timeout /
  `SIGKILL` fallback if it is wedged in a restart loop), reap orphaned
  `opencode serve` processes (`PPID == 1`), and back up `/root/.kimaki/*.db`
  before upgrades that run schema migrations (`discord-sessions.db` ->
  `kimaki.db`).
- **OpenCode v1 -> v2 config hygiene.**
  Detect and archive stale v1 manifests (`/root/.config/opencode/package.json`,
  `package-lock.json`, `node_modules` referencing `@opencode-ai/plugin` v1) that
  conflict with v2 ESM plugins under `/root/.config/opencode/plugins/`. Restart
  the shared OpenCode service (`opencode service restart`) before restarting
  `kimaki.service` so newly written plugins load cleanly.
- **Post-upgrade health verification.**
  Confirm `kimaki.service` stays `active (running)` (no restart loop), a single
  fresh OpenCode service is listening, the `kimaki` / `kimaki-anthropic` plugins
  report `active` via OpenCode's plugin API, and `opencode debug agents` serves
  the current in-repo agent definitions (`security-auditor` as `primary`, no
  stale cache).

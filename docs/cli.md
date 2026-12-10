# SecureAgentBase CLI

The `secureagentbase` CLI provisions a Google Cloud VM that runs a Discord agent
(Kimaki). It is the CLI counterpart to the web setup wizard and can be used
instead of, or to redo, any wizard step.

## Install

Requires **Node 18+**.

```bash
npx secureagentbase@latest init     # run without installing
```

or install globally:

```bash
npm install -g secureagentbase
secureagentbase init
```

Check the installed version:

```bash
secureagentbase --version
```

The version is read from the published package, so it always matches what you
installed.

## Authentication

The CLI authenticates to Google Cloud with **Application Default Credentials**.
It never creates or downloads a service account key file.

```bash
gcloud auth application-default login
```

If credentials are missing, `init` and `destroy` detect it and offer to run that
command for you. Non-interactive runs (`--yes`, CI) do this automatically.

The CLI tells you *which* problem it hit, because the fix differs:

| Message | Fix |
|---|---|
| `No credential source is available.` | Run the login above. |
| `Stored credentials are expired or were revoked.` | Re-run the login. |
| `The gcloud CLI was not found on PATH.` | Install the [Cloud SDK](https://cloud.google.com/sdk/docs/install). |
| `...service account has no OAuth scopes` | You are on a VM — attach a service account with the `cloud-platform` scope. |

On a Google Cloud VM the CLI deliberately never runs the interactive login,
because that would overwrite the VM's metadata identity.

**On Windows (Git Bash / MINGW64):** if the browser does not open during
`gcloud auth application-default login`, run it from PowerShell or CMD instead.
Credentials are stored in the same location either way.

**On Windows (all shells):** the Cloud SDK installs `gcloud` as a batch wrapper
(`gcloud.cmd`), which Node cannot execute directly. The CLI handles this, but
if you ever see `spawnSync gcloud ENOENT`, the CLI is an older build — upgrade
with `npm install -g secureagentbase@latest`. Run `secureagentbase --version` to
confirm which build you have.

## `secureagentbase init`

Runs the seven-step setup. **Steps 5 and 6 prompt for your GitHub PAT and
Discord bot token by default (same flow as the web wizard).** Pass the tokens
via flags or env vars to run headless, or `--no-github` / `--no-discord` to
skip a step entirely. In a non-interactive run (CI, piped stdin) with no
token provided, the token steps skip with a notice instead of hanging.

```
Step 1: GCP Project       --project-id <id>
Step 2: Service Account   --auto-sa
Step 3: Firebase Setup    --no-firebase
Step 4: Billing Account   --billing-account <id>
Step 5: GitHub + OIDC     --github-pat <token>  --repo-name <name>  --no-github
Step 6: Discord Bot       --discord-token <token>  --discord-guild <id>  --no-discord
Step 7: Create VM         --no-vm  --vm-zone <zone>
```

### Options

| Flag | Effect |
|---|---|
| `--project-id <id>` | Use this GCP project instead of prompting. |
| `--auto-sa` | Create the service account without prompting. |
| `--no-firebase` | Skip Firebase project setup. |
| `--no-github` | Skip GitHub + OIDC setup (the default prompt never runs). |
| `--no-discord` | Skip Discord bot setup (the default prompt never runs). |
| `--billing-account <id>` | Link this billing account. |
| `--github-pat <token>` | Use this PAT instead of prompting (requires `--repo-name`). Prefer env `SECUREAGENTBASE_GITHUB_PAT`. |
| `--repo-name <name>` | GitHub repo to create for the generated app. |
| `--discord-token <token>` | Use this bot token instead of prompting. Prefer env `SECUREAGENTBASE_DISCORD_TOKEN`. |
| `--discord-guild <id>` | Discord guild (server) ID. **Optional** — blank/auto-detect: the VM auto-detects the guild at boot from the bot token, after you invite the bot. |
| `--vm-zone <zone>` | VM zone. Default `us-central1-a`, falls back across regions. |
| `--no-vm` | Stop after Step 6; no VM is created. |
| `-y, --yes` | Skip confirmations. Non-interactive — token steps without a provided token are skipped, not prompted. **With `-y` and no `--billing-account`, `init` links your first billing account automatically** — see the note below. |

### Non-interactive billing links (`-y`)

With `-y` (or `--yes`) and no explicit `--billing-account`, `init` links the
first billing account your credentials can see without prompting. That keeps
CI runs non-interactive, but it means a one-command run can attach billing to
the new project on your behalf. Pass `--billing-account` explicitly to pick
the account, or run without `-y` to be prompted. Billing can be unlinked at
any time in the GCP console; the budget killswitch function ships enabled.

### SSH access to the VM (OS Login)

Provisioned VMs enable **OS Login**, so SSH access is IAM-controlled: run
`gcloud compute ssh secureagent-manager --zone <zone>` and gcloud handles the
key flow. Plain `ssh -i key user@ip` with metadata-managed keys will not
work on these instances.

### Environment variables (preferred for secrets)

Passing secrets as flags exposes them to `ps`, shell history, and any CI log
that echoes the command. Supply them through the environment instead — GitHub
Actions masks values injected as secrets.

| Variable | Equivalent flag |
|---|---|
| `SECUREAGENTBASE_GITHUB_PAT` | `--github-pat` |
| `SECUREAGENTBASE_DISCORD_TOKEN` | `--discord-token` |

An explicit flag still wins over the environment variable, so existing
automation is unaffected. The CLI prints a warning to **stderr** whenever a
secret is passed as a flag (the value itself is never echoed).

```bash
export SECUREAGENTBASE_GITHUB_PAT="$(gh auth token)"
export SECUREAGENTBASE_DISCORD_TOKEN="$DISCORD_BOT_TOKEN"
secureagentbase init --project-id my-project --repo-name my-repo -y
```

Secrets are stored in **Secret Manager**, never in local config. Local config
holds only secret *references*.

## `secureagentbase status`

Prints the deployment recorded in `~/.secureagentbase/config.json`: GCP project,
service account, Firebase projects, GitHub repo, Discord guild, VM IP and zone,
and which secrets are stored in Secret Manager.

Warns and exits if no deployment is found.

## `secureagentbase destroy`

Deletes the VM and clears local configuration. It does **not** delete the GCP
project, service account, Firebase apps, or Secret Manager entries — remove
those yourself if you want them gone.

```bash
secureagentbase destroy           # asks for confirmation
secureagentbase destroy --yes     # no prompt
```

## Local configuration

```
~/.secureagentbase/config.json
```

Written by `init`, read by `status`, cleared by `destroy`. Contains no secret
values, only references to Secret Manager entries.

## Troubleshooting

**`Not signed in to Google Cloud`** — see [Authentication](#authentication).

**VM creation fails with a billing error** — the project has no billing account
attached. The CLI prints the link URL to fix it in the console.

**`Already exists` during VM creation** — a VM from a previous run is still
present under the same fixed name (`secureagent-manager`). Run
`secureagentbase destroy`, or delete it in the console.

**Zone out of capacity** — pass `--vm-zone` with another zone; the CLI already
falls back across regions, but you can pin one explicitly.

## Related

- `../.opencode/skills/infra-setup/SKILL.md` — wizard and CLI internals
- `../.opencode/skills/release-gate/SKILL.md` — how CLI changes get released
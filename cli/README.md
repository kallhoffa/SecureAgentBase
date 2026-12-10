# secureagentbase

Ship from your phone. Trust the pipeline, not the prompt.

One command bootstraps a security-hardened **GCP + Firebase + GitHub Actions**
software factory in your cloud account. OpenCode agents then build through
automated proof — spec-first skills, validated Firestore writes, tested
security rules, static security scans, and strict PR gates — commanded
asynchronously from Discord.

- **Your cloud, your keys, your code** — no proprietary sandbox, no vendor lock.
- **Least privilege by default** — identity-only runtime service accounts,
  per-secret Secret Manager bindings, OIDC Workload Identity instead of
  long-lived keys.
- **Protected main** — 10 required CI checks, merges deploy to staging, tags
  promote to production.

## Install

```bash
npm install -g secureagentbase@latest
secureagentbase --version   # confirm the build you have
```

Requires Node 18+ (Node 22 LTS recommended). A `gcloud` CLI install is
detected automatically; `gcloud auth application-default login` is the only
login you need.

## Quick start

```bash
secureagentbase init
```

Runs the seven-step wizard. **Steps 5 and 6 prompt for your GitHub PAT and
Discord bot token by default** (same flow as the web wizard). Pass tokens via
flags or env vars to run headless, or `--no-github` / `--no-discord` to skip.

```
Step 1: GCP Project       --project-id <id>
Step 2: Service Account   --auto-sa
Step 3: Firebase Setup    --no-firebase
Step 4: Billing Account   --billing-account <id>
Step 5: GitHub + OIDC     --github-pat <token>  --repo-name <name>  --no-github
Step 6: Discord Bot       --discord-token <token>  --discord-guild <id>  --no-discord
Step 7: Create VM         --no-vm  --vm-zone <zone>
```

The Discord guild ID is **optional** — leave the prompt blank and the VM
auto-detects the server after you invite the bot.

### Headless / CI usage

```bash
export SECUREAGENTBASE_GITHUB_PAT=ghp_...
export SECUREAGENTBASE_DISCORD_TOKEN=...
secureagentbase init --project-id my-project --auto-sa \
  --repo-name my-app --vm-zone us-central1-a -y
```

Env vars beat flags for secrets: argv is visible in `ps` and shell history.
Non-interactive runs without a token skip Steps 5/6 with a notice instead of
hanging.

## Other commands

```bash
secureagentbase status    # deployment state at a glance
secureagentbase destroy   # tear down what init created (idempotent)
```

## Docs

- Install, auth, and troubleshooting: `docs/cli.md` in the
  [SecureAgentBase repo](https://github.com/kallhoffa/SecureAgentBase)
- Developer guide for agents: [`AGENTS.md`](https://github.com/kallhoffa/SecureAgentBase/blob/main/AGENTS.md)
- Bug reports and feedback:
  [open an issue](https://github.com/kallhoffa/SecureAgentBase/issues/new/choose) —
  paste console logs freely, but **never paste tokens or PATs**.

## License

Apache 2.0 — see [LICENSE](https://github.com/kallhoffa/SecureAgentBase/blob/main/LICENSE).

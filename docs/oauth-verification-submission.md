# Google OAuth Verification Submission Package

Operator aid for issue #19. Everything Google's Verification Center asks for,
with copy-paste answers grounded in what the code actually does. Sources:
[0002-sa-oauth-scope-policy.md](./adr/0002-sa-oauth-scope-policy.md) (scope policy),
[0007-custom-domain-secureagentbase-com.md](./adr/0007-custom-domain-secureagentbase-com.md)
(domain decision), `src/framework/infra-setup/api.ts` (actual API calls).

## 0. Prerequisites checklist

| Item | Status | Where |
|---|---|---|
| Homepage on owned domain | ✅ | https://secureagentbase.com |
| Privacy policy (live, 200) | ✅ | https://secureagentbase.com/privacy |
| Terms of service (live, 200) | ✅ | https://secureagentbase.com/terms |
| Support email | ✅ | kallhoff@gmail.com (already on the privacy page) |
| Firebase sign-in client published | operator step | Google Auth Platform → Clients → *Publish to production* |
| Search Console verification of secureagentbase.com | operator step | search.google.com/search-console → Add property → DNS TXT |
| Brand verification | operator step, after Search Console | Google Auth Platform → Branding → **Verify Branding** → publish within 7 days |
| Demo video | operator records | script in §4 below |
| Scope declarations match code | ✅ verify once | Consent screen → Data access: declare exactly `cloud-platform` (+ the non-sensitive `openid`/`userinfo.email`/`userinfo.profile` already pre-filled) |

Order matters: publishing status → brand verification → sensitive-scope
verification (the Verification Center requires a published branding status
before data-access review).

## 1. Verification Center form answers

**Application home page:** `https://secureagentbase.com`
**Application privacy policy:** `https://secureagentbase.com/privacy`
**Application terms of service:** `https://secureagentbase.com/terms`
**Support email:** `kallhoff@gmail.com`
**Authorized domain:** `secureagentbase.com`

**Scopes requested and justification (per scope):**

Non-sensitive (pre-filled by the Console; declare as-is): `openid`, `userinfo.email`, `userinfo.profile` — Google sign-in identity only, used to greet the user and to bind IAM grants to the consenting account's email.

`https://www.googleapis.com/auth/cloud-platform` (the only sensitive scope)

> SecureAgentBase is an open-source infrastructure bootstrapping wizard
> (github.com/kallhoffa/SecureAgentBase). During optional guided setup, the
> signed-in user provisions infrastructure **in their own GCP project**. With
> this scope the wizard performs, on the user's behalf: listing and creating
> GCP projects; attaching one of the user's existing billing accounts to the
> project they selected; enabling seven named APIs (Compute Engine, Cloud
> Resource Manager, Service Usage, Secret Manager, Cloud Billing, IAM
> Credentials, Identity Toolkit); creating a Workload Identity Pool and OIDC
> provider for keyless GitHub Actions deploys; creating and role-binding
> least-privilege service accounts (deploy SAs and an identity-only runtime
> SA with per-secret Secret Manager bindings — never a project-wide
> credential); adding the project to Firebase (web app creation and exact
> authorized-domain configuration); and creating and monitoring one Compute
> Engine VM. Read operations are limited to what the flow itself needs
> (project list, billing-account associations, operation polling). The full
> call inventory is public in `src/infra-setup.tsx` and
> `src/framework/infra-setup/api.ts`, and the same operations are available
> non-interactively via the open-source CLI (`npx secureagentbase init`),
> which uses Application Default Credentials and no OAuth client at all.

**Ready-to-paste "How will scopes be used?" (≤1000 chars):**

> Open-source setup wizard (github.com/kallhoffa/SecureAgentBase). Guided setup provisions infrastructure in the signed-in user's OWN GCP project, billed to the user's OWN account: create the GCP project; attach one of the user's existing billing accounts; create a Workload Identity Pool + OIDC provider for keyless GitHub Actions deploys; create least-privilege service accounts + IAM bindings; enable seven named APIs; create Firebase web apps; create one Compute Engine VM. Reads are limited to what the flow needs (project list, billing associations, operation polling). Least privilege is enforced via IAM: an identity-only runtime service account with per-secret Secret Manager bindings. Full public call inventory: src/infra-setup.tsx and src/framework/infra-setup/api.ts.

**How you comply with the API Services User Data Policy (limited use
statement):**

> The application requests only the scopes above. Data received via those
> scopes (project IDs, service account identifiers, billing-account
> association status) is used solely to complete the user's in-session
> infrastructure provisioning and is displayed back to that user. It is not
> sold, not shared with third parties, and not used to serve ads. Secrets the
> user provides during setup (GitHub PAT, Discord bot token) are written to the
> user's own GCP Secret Manager in their own project and are never transmitted
> to our servers. The entire application is open source and auditable.

**Demo video URL:** record per §4, upload unlisted to YouTube, paste the link.

## 2. What the reviewer will see in the video vs. the code

Every claim above maps to a visible step in the wizard and a function in
Every claim above maps to a visible step in the wizard and to code in
`src/infra-setup.tsx` and `src/framework/infra-setup/api.ts`: project
listing/creation, the seven-API enablement list, billing association check
and attach, pool/provider creation (`createWorkloadIdentityPool`,
`createWorkloadIdentityProvider`), service accounts (`createServiceAccount`,
binding grants), Firebase web-app creation and authorized-domain updates,
and Compute Engine VM creation/monitoring. If asked for source citations,
point at both files and the scope policy in ADR-0002.

## 3. During review

- The Verification Center asks follow-up questions by email — answer within
  the stated window or the request auto-closes.
- Reviews for sensitive scopes are documented as taking up to several
  business days; brand verification itself is automated (minutes) unless it
  falls to manual (2–3 business days).
- While under review, users see the last verified configuration; the danger
  screen remains until approval.

## 4. Demo video script (~2 minutes, screen recording)

Google wants: the OAuth consent flow, the scopes in action, and data handling.
Shoot in one take; narration optional but captions help.

1. **0:00–0:15** — https://secureagentbase.com on screen; click **Launch Setup
   Wizard**; sign in with a Google account. Show the consent screen **full
   frame** — the scopes listed must match the declared set.
2. **0:15–0:45** — Wizard step: select/create the GCP project. Note on camera:
   "the project is mine; the wizard only provisions resources inside it."
3. **0:45–1:30** — Run the provisioning steps: Workload Identity Pool +
   provider creation, service accounts, API enablement, billing pre-check.
   Leave the wizard log visible so individual API calls scroll past.
4. **1:30–1:50** — Cut to the **user's own GCP console**: show the created pool,
   service accounts, enabled APIs in *their* project — proof the scope was
   used only there.
5. **1:50–2:00** — Back to the site: the finished app + one line of where
   secrets live ("stored in my project's Secret Manager, never on their
   servers").

No credentials, tokens, or PATs visible on camera at any point.

## 5. After approval

The danger interstitial and the 100-user cap disappear for the hosted wizard.
The site badge "Works today — Google sign-in verification in progress"
(`src/posts.tsx`) should be removed in the next PR — per
[branding.md](./branding.md) status rules, copy and reality move together.

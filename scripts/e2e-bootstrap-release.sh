#!/usr/bin/env bash
# Extracted from .github/workflows/firebase-deploy.yml to stay under GitHub Actions' 21,000-character
# expression length limit. All workflow inputs arrive via env: variables.
set -eo pipefail
# Key hygiene (audit review): restricted mode + cleanup trap so an
# enforced check failing never leaves the bootstrap key on disk or
# active in gcloud's config for later steps.
umask 077
trap 'gcloud auth revoke --all 2>/dev/null || true; rm -f /tmp/e2e-sa.json' EXIT
printf '%s' "$E2E_SA_KEY" > /tmp/e2e-sa.json
gcloud auth activate-service-account --key-file=/tmp/e2e-sa.json
PROJECT="${E2E_GCP_PROJECT_ID}"
for proj in "$PROJECT" "${E2E_FIREBASE_PRODUCTION_PROJECT_ID}"; do
  echo "=== Enabling APIs on $proj ==="
  gcloud services enable serviceusage.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable firestore.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable firebasestorage.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable firebase.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable firebasehosting.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable identitytoolkit.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable iam.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable cloudbilling.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable compute.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable cloudresourcemanager.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable secretmanager.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable iamcredentials.googleapis.com --project "$proj" 2>/dev/null || true
  gcloud services enable cloudasset.googleapis.com --project "$proj" 2>/dev/null || true
done
# Identity split (audit round 12): the STAGING deploy SA
# (vars.GCP_SA_STAGING, which deploys the staging hosting site)
# gets ZERO roles on the E2E project — its OIDC token must never
# reach test secrets, VMs, or billing. The dedicated e2e-only
# identity (e2e-test-runner) holds the e2e grants, and the CI job
# re-authenticates as it AFTER the staging deploy.
E2E_SA="e2e-test-runner@${PROJECT}.iam.gserviceaccount.com"
# Intentional single-identity loop (Option C allowlist)
# shellcheck disable=SC2066
for sa in "$E2E_SA"; do
  # browser: lets the wizard's getProjectNumber()
  # resolve the default compute SA (projectNumber-compute@...), which is
  # the identity the e2e VM runs as and MUST be granted SM secretAccessor
  # at write time or the VM can never fetch github-pat/discord-bot-token.
  # compute.admin: the teardown test lists + deletes the e2e VM with the
  # e2e SA's own token. Without it the GET returns 403, the teardown
  # treats it as "no VM found", and a leftover VM makes every later run
  # fail VM creation with 409 alreadyExists.
  #
  # Option C (operator decision, after securityAdmin ->
  # projectIamAdmin -> custom-role iterations): the runtime
  # identities hold ZERO policy-write roles. The CLI is strictly
  # fail-closed and every helper reads-before-write — with the
  # bindings pre-provisioned below by this trusted bootstrap
  # identity, each runtime check finds the desired state and
  # short-circuits. roles/iam.securityReviewer grants the
  # read-only IAM inspection (get/getIamPolicy, no setIamPolicy)
  # those checks need. Pool/provider WRITES (audit round 8) and
  # token-minting happen only via the bootstrap identity below —
  # the runtime no longer holds poolAdmin, TokenCreator, or
  # project-wide serviceAccountUser (the attach permission is
  # SA-scoped, pre-provisioned on secureagent-runtime).
  for role in roles/iam.securityReviewer roles/firebase.viewer roles/serviceusage.serviceUsageAdmin roles/billing.projectManager roles/secretmanager.admin roles/browser roles/iam.workloadIdentityPoolViewer roles/compute.admin; do
    gcloud projects add-iam-policy-binding "$PROJECT" \
      --member="serviceAccount:${sa}" \
      --role="${role}" --quiet >/dev/null
  done
done
# Pre-provision EVERY runtime-needed binding through THIS trusted
# bootstrap identity (the runtime loop above cannot write policy).
# 0) The WIF pool + provider with the e2e repo condition — the
# runtime's setupOidc POST then 409-short-circuits with no
# poolAdmin grant (github.ts tolerates 409/ALREADY_EXISTS).
# Canonical resource name resolved via describe (carries the
# NUMERIC project number — principalSet:// references with a
# string project ID are INVALID_ARGUMENT).
gcloud iam workload-identity-pools create firebase-deploy-pool \
  --project "$PROJECT" --location=global \
  --display-name "Firebase Deploy Pool" 2>/dev/null || true
TEST_POOL=$(gcloud iam workload-identity-pools describe firebase-deploy-pool \
  --project "$PROJECT" --location=global --format='value(name)')
if [ -z "$TEST_POOL" ]; then
  echo "::error::could not resolve the test-project WIF pool resource name."
  exit 1
fi
TEST_REPO="${GH_REPOSITORY_OWNER}/${E2E_GITHUB_REPO}"
TEST_ISSUER="https://token.actions.githubusercontent.com"
TEST_CONDITION="assertion.repository == '${TEST_REPO}' && (assertion.ref == 'refs/heads/main' || assertion.ref.matches(r'^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+\$'))"
TEST_MAPPING="google.subject=assertion.sub,attribute.actor=assertion.actor,attribute.repository=assertion.repository,attribute.ref=assertion.ref"

# Read-first + fail-closed verify (audit rounds 19-22): github-provider
# grants deploy SAs firebase.admin + datastore.owner on the E2E
# project. Verify exact config (ACTIVE, enabled, no AWS/SAML, no
# custom jwksJson, exact 4-key mapping, GitHub issuer, ref-restricted
# CEL); on drift, reject non-OIDC or clear custom JWKS via empty file
# + update-oidc and post-verify.
TEST_PROV_OK=false
if TEST_PROV_JSON=$(gcloud iam workload-identity-pools providers describe github-provider \
    --project "$PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool --format=json 2>/dev/null); then
  if echo "$TEST_PROV_JSON" | jq -e \
      --arg issuer "$TEST_ISSUER" \
      --arg cond "$TEST_CONDITION" \
      '.state == "ACTIVE"
       and ((.disabled // false) == false)
       and (.aws == null)
       and (.saml == null)
       and ((.oidc.issuerUri // "") == $issuer)
       and ((.oidc.jwksJson // "") == "")
       and (((.attributeMapping // {}) | keys | sort) == ["attribute.actor", "attribute.ref", "attribute.repository", "google.subject"])
       and .attributeMapping["google.subject"] == "assertion.sub"
       and .attributeMapping["attribute.actor"] == "assertion.actor"
       and .attributeMapping["attribute.repository"] == "assertion.repository"
       and .attributeMapping["attribute.ref"] == "assertion.ref"
       and ((.attributeCondition // "") == $cond)' >/dev/null 2>&1; then
    TEST_PROV_OK=true
  else
    if echo "$TEST_PROV_JSON" | jq -e '.aws != null or .saml != null' >/dev/null 2>&1; then
      echo "::error::test-project github-provider has non-OIDC (AWS/SAML) config — refusing to bind deploy SAs."
      exit 1
    fi
    EMPTY_JWK=$(mktemp)
    rc=0
    gcloud iam workload-identity-pools providers update-oidc github-provider \
      --project "$PROJECT" --location=global \
      --workload-identity-pool=firebase-deploy-pool \
      --no-disabled \
      --issuer-uri="$TEST_ISSUER" \
      --jwk-json-path="$EMPTY_JWK" \
      --attribute-mapping="$TEST_MAPPING" \
      --attribute-condition="$TEST_CONDITION" || rc=$?
    rm -f "$EMPTY_JWK"
    [ "$rc" -eq 0 ] || exit "$rc"
  fi
else
  gcloud iam workload-identity-pools providers create-oidc github-provider \
    --project "$PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool \
    --issuer-uri="$TEST_ISSUER" \
    --attribute-mapping="$TEST_MAPPING" \
    --attribute-condition="$TEST_CONDITION"
fi
if [ "$TEST_PROV_OK" != "true" ]; then
  TEST_PROV_JSON=$(gcloud iam workload-identity-pools providers describe github-provider \
    --project "$PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool --format=json)
  echo "$TEST_PROV_JSON" | jq -e \
    --arg issuer "$TEST_ISSUER" \
    --arg cond "$TEST_CONDITION" \
    '.state == "ACTIVE"
     and ((.disabled // false) == false)
     and (.aws == null)
     and (.saml == null)
     and ((.oidc.issuerUri // "") == $issuer)
     and ((.oidc.jwksJson // "") == "")
     and (((.attributeMapping // {}) | keys | sort) == ["attribute.actor", "attribute.ref", "attribute.repository", "google.subject"])
     and .attributeMapping["google.subject"] == "assertion.sub"
     and .attributeMapping["attribute.actor"] == "assertion.actor"
     and .attributeMapping["attribute.repository"] == "assertion.repository"
     and .attributeMapping["attribute.ref"] == "assertion.ref"
     and ((.attributeCondition // "") == $cond)' >/dev/null || {
    echo "::error::test-project github-provider failed post-write verification."
    exit 1
  }
fi
if ! TEST_PROVS_JSON=$(gcloud iam workload-identity-pools providers list \
    --project "$PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool \
    --format=json 2>/dev/null); then
  echo "::error::Failed to list WIF providers in test-project firebase-deploy-pool (fail closed)."
  exit 1
fi
if ! echo "$TEST_PROVS_JSON" | jq -e 'type == "array" and length > 0' >/dev/null 2>&1; then
  echo "::error::Unparseable or empty provider list for test-project firebase-deploy-pool (fail closed)."
  exit 1
fi
EXTRA_PROVS=$(echo "$TEST_PROVS_JSON" | jq -r '.[] | select((.state // "") != "DELETED" and ((.name // "" | split("/") | last) != "github-provider")) | .name')
if [ -n "$EXTRA_PROVS" ]; then
  echo "::error::Unexpected non-deleted WIF provider(s) in test-project firebase-deploy-pool:"
  echo "$EXTRA_PROVS"
  exit 1
fi
# 1) Deploy SAs + their four Firebase deploy roles.
for sa_id in firebase-deploy-staging firebase-deploy-prod; do
  SA_EMAIL="${sa_id}@${PROJECT}.iam.gserviceaccount.com"
  gcloud iam service-accounts create "$sa_id" --project "$PROJECT" \
    --display-name "Firebase Deploy ${sa_id}" 2>/dev/null || true
  for role in roles/firebase.admin roles/datastore.owner roles/serviceusage.serviceUsageConsumer roles/serviceusage.serviceUsageAdmin; do
    gcloud projects add-iam-policy-binding "$PROJECT" \
      --member="serviceAccount:${SA_EMAIL}" \
      --role="${role}" 2>/dev/null || true
  done
  # 2) WIF pool impersonation for the test repo via the CANONICAL
  # pool name (numeric project number) — enforced, not || true:
  # a failed binding means the deploy SAs cannot be impersonated
  # and the CI deploy would fail anyway.
  gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" \
    --member="principalSet://iam.googleapis.com/${TEST_POOL}/attribute.repository/${GH_REPOSITORY_OWNER}/${E2E_GITHUB_REPO}" \
    --role="roles/iam.workloadIdentityUser" \
    --project "$PROJECT" 2>/dev/null || true
done
# 3b) Cross-project WIF (audit review fixes): e2e-test-runner (in
# the TEST project) is impersonated via the STAGING project's pool.
# The pool path derives from vars.GCP_WIF_PROVIDER — it already
# carries the staging project's NUMERIC number (a project-ID string
# here is INVALID_ARGUMENT), and the repository attribute is THIS
# workflow's repo (github.repository), not the throwaway test
# repo. Enforced: a failed binding means CI cannot authenticate as
# the e2e identity at all.
STAGING_POOL="${GCP_WIF_PROVIDER}"
STAGING_POOL="${STAGING_POOL%/providers/*}"
STAGING_PROJECT="${FIREBASE_PROJECT_ID_STAGING}"
EXPECTED_ISSUER="https://token.actions.githubusercontent.com"
EXPECTED_CONDITION="assertion.repository == '${GH_REPOSITORY}' && (assertion.ref == 'refs/heads/main' || assertion.ref.matches(r'^refs/tags/v[0-9]+\.[0-9]+\.[0-9]+$'))"
EXPECTED_MAPPING="google.subject=assertion.sub,attribute.e2e_runner='allowed'"

# Read-first (round 19 review): if e2e-runner-provider already
# exists and matches the exact anchored condition + mapping +
# issuer, zero write permission is needed on STAGING_PROJECT.
# Otherwise create or update (no || true) and fail-closed verify
# the live provider config.
PROV_OK=false
if PROV_JSON=$(gcloud iam workload-identity-pools providers describe e2e-runner-provider \
    --project "$STAGING_PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool --format=json 2>/dev/null); then
  if echo "$PROV_JSON" | jq -e \
      --arg issuer "$EXPECTED_ISSUER" \
      --arg cond "$EXPECTED_CONDITION" \
      '.state == "ACTIVE"
       and ((.disabled // false) == false)
       and (.aws == null)
       and (.saml == null)
       and ((.oidc.issuerUri // "") == $issuer)
       and ((.oidc.jwksJson // "") == "")
       and (((.attributeMapping // {}) | keys | sort) == ["attribute.e2e_runner", "google.subject"])
       and .attributeMapping["google.subject"] == "assertion.sub"
       and .attributeMapping["attribute.e2e_runner"] == "'\''allowed'\''"
       and ((.attributeCondition // "") == $cond)' >/dev/null 2>&1; then
    PROV_OK=true
  else
    if echo "$PROV_JSON" | jq -e '.aws != null or .saml != null' >/dev/null 2>&1; then
      echo "::error::e2e-runner-provider has non-OIDC (AWS/SAML) config — refusing to bind e2e trust."
      exit 1
    fi
    EMPTY_JWK=$(mktemp)
    rc=0
    gcloud iam workload-identity-pools providers update-oidc e2e-runner-provider \
      --project "$STAGING_PROJECT" --location=global \
      --workload-identity-pool=firebase-deploy-pool \
      --no-disabled \
      --issuer-uri="$EXPECTED_ISSUER" \
      --jwk-json-path="$EMPTY_JWK" \
      --attribute-mapping="$EXPECTED_MAPPING" \
      --attribute-condition="$EXPECTED_CONDITION" || rc=$?
    rm -f "$EMPTY_JWK"
    [ "$rc" -eq 0 ] || exit "$rc"
  fi
else
  gcloud iam workload-identity-pools providers create-oidc e2e-runner-provider \
    --project "$STAGING_PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool \
    --issuer-uri="$EXPECTED_ISSUER" \
    --attribute-mapping="$EXPECTED_MAPPING" \
    --attribute-condition="$EXPECTED_CONDITION"
fi
if [ "$PROV_OK" != "true" ]; then
  PROV_JSON=$(gcloud iam workload-identity-pools providers describe e2e-runner-provider \
    --project "$STAGING_PROJECT" --location=global \
    --workload-identity-pool=firebase-deploy-pool --format=json)
  echo "$PROV_JSON" | jq -e \
    --arg issuer "$EXPECTED_ISSUER" \
    --arg cond "$EXPECTED_CONDITION" \
    '.state == "ACTIVE"
     and ((.disabled // false) == false)
     and (.aws == null)
     and (.saml == null)
     and ((.oidc.issuerUri // "") == $issuer)
     and ((.oidc.jwksJson // "") == "")
     and (((.attributeMapping // {}) | keys | sort) == ["attribute.e2e_runner", "google.subject"])
     and .attributeMapping["google.subject"] == "assertion.sub"
     and .attributeMapping["attribute.e2e_runner"] == "'\''allowed'\''"
     and ((.attributeCondition // "") == $cond)' >/dev/null || {
    echo "::error::e2e-runner-provider failed post-write verification."
    exit 1
  }
fi
# Full staging-pool provider enumeration (audit round 20): e2e-test-runner
# trusts principalSet://.../STAGING_POOL/attribute.e2e_runner/allowed at
# the POOL level. Before binding trust, list EVERY non-deleted provider
# in the staging pool and fail closed if any unexpected provider exists,
# if the staging deploy provider can emit attribute.e2e_runner (or lacks
# a repo-scoped GitHub OIDC condition), or if e2e-runner-provider drifted.
STAGING_POOL_ID="${STAGING_POOL##*/workloadIdentityPools/}"
STAGING_DEPLOY_PROVIDER_ID="${GCP_WIF_PROVIDER}"
STAGING_DEPLOY_PROVIDER_ID="${STAGING_DEPLOY_PROVIDER_ID##*/providers/}"
if [ -z "$STAGING_POOL_ID" ] || [ -z "$STAGING_DEPLOY_PROVIDER_ID" ]; then
  echo "::error::Could not parse staging pool/provider IDs from vars.GCP_WIF_PROVIDER."
  exit 1
fi
if ! STAGING_PROVS_JSON=$(gcloud iam workload-identity-pools providers list \
    --project "$STAGING_PROJECT" --location=global \
    --workload-identity-pool="$STAGING_POOL_ID" --format=json 2>/dev/null); then
  echo "::error::Failed to list WIF providers in staging pool $STAGING_POOL_ID (fail closed)."
  exit 1
fi
if ! echo "$STAGING_PROVS_JSON" | jq -e 'type == "array" and length > 0' >/dev/null 2>&1; then
  echo "::error::Unparseable or empty provider list for staging pool $STAGING_POOL_ID (fail closed)."
  exit 1
fi
BAD_STAGING_PROVS=$(echo "$STAGING_PROVS_JSON" | jq -r \
  --arg deploy_prov "$STAGING_DEPLOY_PROVIDER_ID" \
  --arg issuer "$EXPECTED_ISSUER" \
  --arg cond "$EXPECTED_CONDITION" \
  --arg repo "${GH_REPOSITORY}" '
  .[]
  | select((.state // "") != "DELETED")
  | ((.name // "") | split("/") | last) as $id
  | if $id == "e2e-runner-provider" then
      if (.state == "ACTIVE"
          and ((.disabled // false) == false)
          and (.aws == null)
          and (.saml == null)
          and ((.oidc.issuerUri // "") == $issuer)
          and ((.oidc.jwksJson // "") == "")
          and (((.attributeMapping // {}) | keys | sort) == ["attribute.e2e_runner", "google.subject"])
          and .attributeMapping["google.subject"] == "assertion.sub"
          and .attributeMapping["attribute.e2e_runner"] == "'\''allowed'\''"
          and ((.attributeCondition // "") == $cond))
      then empty
      else "e2e-runner-provider drifted from verified config: " + (.name // "?")
      end
    elif $id == $deploy_prov then
      if (.state == "ACTIVE"
          and ((.disabled // false) == false)
          and (.aws == null)
          and (.saml == null)
          and ((.oidc.issuerUri // "") == $issuer)
          and ((.oidc.jwksJson // "") == "")
          and (((.attributeMapping // {}) | has("attribute.e2e_runner") | not))
          and (((.attributeMapping // {}) | to_entries | all(((.key | tostring) | contains("e2e_runner") | not) and ((.value | tostring) | contains("e2e_runner") | not))))
          and ((.attributeCondition // "") | contains($repo)))
      then empty
      else "staging deploy provider " + $id + " failed OIDC/JWKS/mapping verification"
      end
    else
      "unexpected provider in staging pool " + (.name // "?") + " (state=" + (.state // "?") + ")"
    end
')
if [ -n "$BAD_STAGING_PROVS" ]; then
  echo "::error::Staging WIF pool provider verification failed — refusing to bind e2e trust:"
  echo "$BAD_STAGING_PROVS"
  exit 1
fi
echo "$STAGING_PROVS_JSON" | jq -e '
  any(.[]; ((.name // "") | split("/") | last) == "e2e-runner-provider" and .state == "ACTIVE" and ((.disabled // false) == false))
' >/dev/null || {
  echo "::error::Active e2e-runner-provider missing from staging pool provider list."
  exit 1
}
EXPECTED_WIF_MEMBER="principalSet://iam.googleapis.com/${STAGING_POOL}/attribute.e2e_runner/allowed"
gcloud iam service-accounts add-iam-policy-binding "$E2E_SA" \
  --member="$EXPECTED_WIF_MEMBER" \
  --role="roles/iam.workloadIdentityUser" \
  --project "$PROJECT"
# 3c) The identity-only runtime SA + the operator's attach permission
# on it (grantRoleOnServiceAccount's verify finds it, no write) —
# the operator for the CLI e2e is e2e-test-runner (identity split).
RUNTIME_SA="secureagent-runtime@${PROJECT}.iam.gserviceaccount.com"
gcloud iam service-accounts create secureagent-runtime --project "$PROJECT" \
  --display-name "SecureAgent VM Runtime" 2>/dev/null || true
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
  --member="serviceAccount:e2e-test-runner@${PROJECT}.iam.gserviceaccount.com" \
  --role="roles/iam.serviceAccountUser" \
  --project "$PROJECT" 2>/dev/null || true

# Firebase + web-app pre-provisioning (audit rounds 19-22): the
# runtime identity holds only read-only firebase.viewer — this
# step (trusted bootstrap) ensures the test project is a Firebase
# project with both web apps, failing closed on any provisioning
# error and verifying both apps exist before proceeding.
BOOTSTRAP_TOKEN=$(gcloud auth print-access-token)
echo "::add-mask::$BOOTSTRAP_TOKEN"
if ! curl -sf -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
    "https://firebase.googleapis.com/v1beta1/projects/${PROJECT}" >/dev/null 2>&1; then
  ADD_OP=$(curl -sf -X POST -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
    "https://firebase.googleapis.com/v1beta1/projects/${PROJECT}:addFirebase")
  ADD_OP_NAME=$(echo "$ADD_OP" | jq -r '.name // empty')
  if [ -n "$ADD_OP_NAME" ] && [ "$(echo "$ADD_OP" | jq -r '.done // false')" != "true" ]; then
    OP_DONE=false
    for _ in $(seq 1 20); do
      sleep 3
      OP_STATE=$(curl -sf -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
        "https://firebase.googleapis.com/v1beta1/${ADD_OP_NAME}")
      if echo "$OP_STATE" | jq -e '.error != null' >/dev/null 2>&1; then
        echo "::error::addFirebase operation failed: $(echo "$OP_STATE" | jq -c '.error')"
        exit 1
      fi
      if echo "$OP_STATE" | jq -e '.done == true' >/dev/null 2>&1; then
        OP_DONE=true
        break
      fi
    done
    if [ "$OP_DONE" != "true" ]; then
      echo "::error::Timed out waiting for addFirebase operation ${ADD_OP_NAME}."
      exit 1
    fi
  fi
  curl -sf -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
    "https://firebase.googleapis.com/v1beta1/projects/${PROJECT}" >/dev/null || {
    echo "::error::Firebase project ${PROJECT} not present after addFirebase."
    exit 1
  }
fi
WEB_APPS=$(curl -sf -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
  "https://firebase.googleapis.com/v1beta1/projects/${PROJECT}/webApps")
for app_name in staging production; do
  if ! echo "$WEB_APPS" | jq -e --arg n "$app_name" \
      '(.apps // []) | any(.displayName == $n and ((.appId // "") != ""))' >/dev/null 2>&1; then
    APP_OP=$(curl -sf -X POST -H "Authorization: Bearer $BOOTSTRAP_TOKEN" -H "Content-Type: application/json" \
      -d "{\"displayName\":\"${app_name}\"}" \
      "https://firebase.googleapis.com/v1beta1/projects/${PROJECT}/webApps")
    APP_OP_NAME=$(echo "$APP_OP" | jq -r '.name // empty')
    if [ -n "$APP_OP_NAME" ] && [ "$(echo "$APP_OP" | jq -r '.done // false')" != "true" ]; then
      OP_DONE=false
      for _ in $(seq 1 20); do
        sleep 3
        OP_STATE=$(curl -sf -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
          "https://firebase.googleapis.com/v1beta1/${APP_OP_NAME}")
        if echo "$OP_STATE" | jq -e '.error != null' >/dev/null 2>&1; then
          echo "::error::Firebase web app '${app_name}' creation failed: $(echo "$OP_STATE" | jq -c '.error')"
          exit 1
        fi
        if echo "$OP_STATE" | jq -e '.done == true' >/dev/null 2>&1; then
          OP_DONE=true
          break
        fi
      done
      if [ "$OP_DONE" != "true" ]; then
        echo "::error::Timed out waiting for Firebase web app '${app_name}' operation ${APP_OP_NAME}."
        exit 1
      fi
    fi
  fi
done
WEB_APPS_VERIFIED=$(curl -sf -H "Authorization: Bearer $BOOTSTRAP_TOKEN" \
  "https://firebase.googleapis.com/v1beta1/projects/${PROJECT}/webApps")
for app_name in staging production; do
  echo "$WEB_APPS_VERIFIED" | jq -e --arg n "$app_name" \
    '(.apps // []) | any(.displayName == $n and ((.appId // "") != ""))' >/dev/null || {
    echo "::error::Required Firebase web app '${app_name}' missing on ${PROJECT} after bootstrap provisioning."
    exit 1
  }
done
unset BOOTSTRAP_TOKEN
# Legacy revocation (audit rounds 9-13): prior grant loops bound
# IAM-admin and trust-editing roles to the runtime identities, and
# generate-e2e-key.yml bound SA-level TokenCreator letting the
# staging deploy SA impersonate e2e-test-runner directly. Option C
# requires ALL of it GONE — dynamically strip every project-level
# binding the staging deploy SA still holds, strip its SA-level
# bindings, then VERIFY with fail-closed reads.
E2E_SA_ADDR="e2e-test-runner@${PROJECT}.iam.gserviceaccount.com"
DEPLOY_SA="${GCP_SA_STAGING}"
# E1) Project-level: strip EVERY binding of the staging deploy SA.
for role in $(gcloud projects get-iam-policy "$PROJECT" --format=json 2>/dev/null \
    | jq -r --arg deploy "$DEPLOY_SA" '.bindings[]? | select((.members // []) | any(. == "serviceAccount:" + $deploy)) | .role'); do
  gcloud projects remove-iam-policy-binding "$PROJECT" \
    --member="serviceAccount:${DEPLOY_SA}" --role="${role}" --all >/dev/null 2>&1 || true
done
# E2) Project-level: strip the forbidden legacy roles from the e2e
# identity (its allowlist is enforced below).
# Dynamic off-allowlist strip (round 19 review): ANY stale role
# outside E2E_ALLOWED is revoked automatically, not a fixed list.
E2E_ALLOWED='roles/iam.securityReviewer roles/firebase.viewer roles/serviceusage.serviceUsageAdmin roles/billing.projectManager roles/secretmanager.admin roles/browser roles/iam.workloadIdentityPoolViewer roles/compute.admin'
for role in $(gcloud projects get-iam-policy "$PROJECT" --format=json 2>/dev/null \
    | jq -r --arg e2e "${E2E_SA_ADDR}" --arg allowed "$E2E_ALLOWED" '
        ($allowed | split(" ")) as $ok
        | .bindings[]?
        | select((.members // []) | any(. == "serviceAccount:" + $e2e))
        | select(.role as $r | $ok | index($r) | not)
        | .role' | sort -u); do
  gcloud projects remove-iam-policy-binding "$PROJECT" \
    --member="serviceAccount:${E2E_SA_ADDR}" --role="${role}" --all >/dev/null 2>&1 || true
done
# E3) SA-level: strip the staging deploy SA from e2e-test-runner
# (legacy TokenCreator impersonation) and from secureagent-runtime.
for sa_email in "$E2E_SA_ADDR" "secureagent-runtime@${PROJECT}.iam.gserviceaccount.com"; do
  for member_role in $(gcloud iam service-accounts get-iam-policy "$sa_email" --project "$PROJECT" --format=json 2>/dev/null \
      | jq -r --arg deploy "$DEPLOY_SA" '.bindings[]? | select((.members // []) | any(. == "serviceAccount:" + $deploy)) | .role'); do
    gcloud iam service-accounts remove-iam-policy-binding "$sa_email" \
      --member="serviceAccount:${DEPLOY_SA}" --role="${member_role}" \
      --project "$PROJECT" >/dev/null 2>&1 || true
  done
done
# Fail closed (audit rounds 11-12): a failed or unparseable read
# must NEVER read as "clean".
set -o pipefail
if ! POLICY=$(gcloud projects get-iam-policy "$PROJECT" --format=json 2>/dev/null); then
  echo "::error::get-iam-policy failed — cannot verify the runtime identities are clean."
  exit 1
fi
if ! echo "$POLICY" | jq empty 2>/dev/null; then
  echo "::error::unparseable IAM policy — refusing to declare the identities clean."
  exit 1
fi
# ALLOWLIST enforcement (audit round 13 review): the e2e identity
# may hold ONLY the seven Option C roles — any other role (owner,
# editor, securityAdmin, key admin, custom roles, ...) fails the
# job. The staging deploy SA must hold NOTHING (any role is a
# leak of the identity split).
E2E_ALLOWED='roles/iam.securityReviewer roles/firebase.viewer roles/serviceusage.serviceUsageAdmin roles/billing.projectManager roles/secretmanager.admin roles/browser roles/iam.workloadIdentityPoolViewer roles/compute.admin'
LEAK=$(echo "$POLICY" | jq -r \
  --arg deploy "$DEPLOY_SA" --arg proj "$PROJECT" --arg allowed "$E2E_ALLOWED" '
  ($allowed | split(" ")) as $ok
  | .bindings[]?
  | .role as $r
  | .members[]?
  | if . == "serviceAccount:" + $deploy then
      "DEPLOY-SA LEAK (identity split — ANY role is a leak): " + $r + " -> " + .
    elif . == "serviceAccount:e2e-test-runner@" + $proj + ".iam.gserviceaccount.com"
      and ($ok | index($r) | not) then
      "E2E-IDENTITY LEAK (not on the allowlist): " + $r + " -> " + .
    else empty end
')
if [ -n "$LEAK" ]; then
  echo "::error::Forbidden IAM bindings survive on the runtime identities — remove them manually in GCP IAM:"
  echo "$LEAK"
  exit 1
fi
# SA-level verification: the staging deploy SA must hold NOTHING on
# either SA's policy (fail-closed reads, then assert absence).
for sa_email in "$E2E_SA_ADDR" "secureagent-runtime@${PROJECT}.iam.gserviceaccount.com"; do
  if ! SAPOL=$(gcloud iam service-accounts get-iam-policy "$sa_email" --project "$PROJECT" --format=json 2>/dev/null); then
    echo "::error::SA policy read failed for $sa_email — cannot verify the identity split."
    exit 1
  fi
  if ! echo "$SAPOL" | jq empty 2>/dev/null; then
    echo "::error::unparseable SA policy for $sa_email — refusing to declare it clean."
    exit 1
  fi
  if echo "$SAPOL" | jq -e --arg deploy "$DEPLOY_SA" \
    '(.bindings[]? | select((.members // []) | any(. == "serviceAccount:" + $deploy))) != null' >/dev/null; then
    echo "::error::the staging deploy SA still holds an SA-level binding on $sa_email."
    exit 1
  fi
done
# Exact WIF trust allowlist on e2e-test-runner (audit rounds 17-20):
# strip every workloadIdentityUser member other than the dedicated
# ref-restricted e2e-runner-provider principalSet, then fail-closed
# verify ONLY $EXPECTED_WIF_MEMBER remains (and is present).
for member in $(gcloud iam service-accounts get-iam-policy "$E2E_SA" --project "$PROJECT" --format=json 2>/dev/null \
    | jq -r --arg ok "$EXPECTED_WIF_MEMBER" '
        .bindings[]?
        | select(.role == "roles/iam.workloadIdentityUser")
        | .members[]?
        | select(. != $ok)' | sort -u); do
  gcloud iam service-accounts remove-iam-policy-binding "$E2E_SA" \
    --member="$member" --role="roles/iam.workloadIdentityUser" \
    --all --project "$PROJECT" >/dev/null 2>&1 || true
done
if ! E2E_SAPOL=$(gcloud iam service-accounts get-iam-policy "$E2E_SA" --project "$PROJECT" --format=json 2>/dev/null); then
  echo "::error::SA policy read failed for $E2E_SA — cannot verify the WIF trust scope."
  exit 1
fi
if ! echo "$E2E_SAPOL" | jq empty 2>/dev/null; then
  echo "::error::unparseable SA policy for $E2E_SA — refusing to declare its WIF trust clean."
  exit 1
fi
BAD_TRUST=$(echo "$E2E_SAPOL" | jq -r --arg ok "$EXPECTED_WIF_MEMBER" '
  .bindings[]?
  | select(.role == "roles/iam.workloadIdentityUser")
  | .members[]?
  | select(. != $ok)
')
if [ -n "$BAD_TRUST" ]; then
  echo "::error::Unexpected WIF trust members survive on $E2E_SA (only $EXPECTED_WIF_MEMBER is allowed):"
  echo "$BAD_TRUST"
  exit 1
fi
echo "$E2E_SAPOL" | jq -e --arg ok "$EXPECTED_WIF_MEMBER" '
  (.bindings[]? | select(.role == "roles/iam.workloadIdentityUser" and ((.members // []) | any(. == $ok)))) != null
' >/dev/null || {
  echo "::error::Expected ref-restricted WIF member missing on $E2E_SA: $EXPECTED_WIF_MEMBER"
  exit 1
}
# Ancestor-aware inherited-grant verification (round 19 review):
# project-scoped Policy Analyzer never sees org/folder
# inheritance, and without --show-response the gcloud wrapper
# does not emit mainAnalysis. Standalone personal projects
# fail-closed assert zero org/folder parents; org/folder
# projects run the analyzer at the actual ancestor scope.
if ! ANCESTORS=$(gcloud projects get-ancestors "$PROJECT" --format=json 2>/dev/null); then
  echo "::error::gcloud projects get-ancestors failed — cannot verify whether org/folder policies apply (fail closed)."
  exit 1
fi
if ! echo "$ANCESTORS" | jq -e 'type == "array" and length >= 1' >/dev/null 2>&1; then
  echo "::error::unparseable project ancestry — refusing to declare inherited grants clean."
  exit 1
fi
ORG_ID=$(echo "$ANCESTORS" | jq -r '.[] | select(.type == "organization") | .id' | head -n1)
TOP_FOLDER_ID=$(echo "$ANCESTORS" | jq -r '.[] | select(.type == "folder") | .id' | tail -n1)
if [ -z "$ORG_ID" ] && [ -z "$TOP_FOLDER_ID" ]; then
  echo "$ANCESTORS" | jq -e 'length == 1 and .[0].type == "project"' >/dev/null || {
    echo "::error::unexpected ancestor shape: $ANCESTORS"
    exit 1
  }
  echo "Standalone project verified (no organization or folder ancestors — no inherited IAM possible)."
else
  SCOPE_FLAG=(--folder="$TOP_FOLDER_ID")
  [ -n "$ORG_ID" ] && SCOPE_FLAG=(--organization="$ORG_ID")
  if ! ANALYSIS=$(gcloud asset analyze-iam-policy "${SCOPE_FLAG[@]}" \
      --full-resource-name="//cloudresourcemanager.googleapis.com/projects/$PROJECT" \
      --show-response --format=json 2>/dev/null); then
    echo "::error::Policy Analyzer unavailable at ancestor scope — cannot verify inherited grants (fail closed)."
    exit 1
  fi
  echo "$ANALYSIS" | jq -e '(.mainAnalysis.fullyExplored // false) == true and (.mainAnalysis.analysisResults | type == "array" and length > 0) and ((.nonCriticalErrors // []) | length == 0)' >/dev/null || {
    echo "::error::Policy Analyzer incomplete or errored — refusing to declare inherited grants clean."
    exit 1
  }
  INHERITED=$(echo "$ANALYSIS" | jq -r \
    --arg deploy "serviceAccount:${DEPLOY_SA}" --arg e2e "serviceAccount:${E2E_SA}" --arg allowed "$E2E_ALLOWED" '
    ($allowed | split(" ")) as $ok
    | .mainAnalysis.analysisResults[]?
    | .iamBinding as $b
    | select(($b.members // []) | any(. == $deploy or . == $e2e))
    | ($b.role // "?") as $r
    | (.attachedResourceFullName // "unknown") as $ap
    | if ($b.members | any(. == $deploy)) then
        "DEPLOY-SA INHERITED (identity split — ANY role is a leak): " + $r + " at: " + $ap
      elif ($ok | index($r) | not) then
      "E2E-IDENTITY INHERITED (not on the allowlist): " + $r + " at: " + $ap
      else empty end
  ')
  if [ -n "$INHERITED" ]; then
    echo "::error::INHERITED grants found via Policy Analyzer — remove them at their source:"
    echo "$INHERITED"
    exit 1
  fi
  echo "No unauthorized inherited org/folder grants (Policy Analyzer verified)."
fi
echo "Runtime identities verified clean (allowlist enforced; identity split holds)."

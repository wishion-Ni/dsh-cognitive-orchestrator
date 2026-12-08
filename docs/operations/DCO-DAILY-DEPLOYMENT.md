# DCO Daily deployment preparation (Stage B)

Status: preparation only. This document does **not** authorize installation into a
profile, `/dco enable`, a real Claude dispatch or access to private records.
Stage C/D require separate owner authorization.

## Target profile and linked bundle

Observed installed environment (read-only):

- `DSH_PROFILE=desktop`
- `DSH_PROFILE_DIR=C:\Users\43461\.dsh\profiles\desktop`
- DSH executable `D:\DeepSeek Harness\DeepSeek Harness.exe`, version `0.2.2-rc.5`
- profile bundles: `@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app`
- no DCO bundle, no `/dco` command, and no `dco`/`dco_consult` model tool
- native command mechanism is active

Recommended deployment target: the existing `desktop` profile, because `/dco`
must be available in ordinary work. Do **not** create or switch a new profile
for this first deployment.

Linked bundle path (must remain stable):

`E:\Development\DCO-SELF-002\bundle\dco-daily`

The bundle entry imports the shared source by relative path, so install the
repository directory as a local linked bundle; do not copy the bundle directory
away from this worktree.

The disposable actual loader fixture
`tests/dsh-offline/daily-bundle-loader.cjs` resolved this bundle from a profile
and loaded its `config: {}` row without a skipped bundle; the production
`apply` then registered only `/dco` and no model tool. This verifies empty-config
handling without installing into `desktop`:

```json
{"bundleLoader":true,"configEmpty":true,"skippedBundles":0,"layer":"@dco/dsh-daily","command":"dco","modelTool":false}
```

## Installation and rollback

Stage C owner operation, after the exact commit is reviewed:

1. Stop unrelated profile writes. Back up the profile's `package.json` and
   `cordis.patch.yml` to timestamped files.
2. Install the absolute linked directory with DSH `plugin_manager`
   `install_bundle`, target `E:\Development\DCO-SELF-002\bundle\dco-daily`, or
   Plugins > Add plugin. The package has no install/build script.
3. Open a new session and run `/dco status`. Expected: `DCO daily: off (no
   policy)` and no model tool named `dco` or `dco_consult`.
4. Do not enable or consult until the private storage and policy preparation in
   this document are complete.

Rollback:

1. Remove the bundle with `plugin_manager` `remove_bundle` target
   `@dco/dsh-daily`, or disable/remove it in Plugins.
2. If the profile manifest or patch is damaged, restore the timestamped backups
   after confirming the profile is stopped.
3. Open a new session and confirm `/dco` is absent. Do not delete the canonical
   ledger, Manual records, Daily policy archive or prior allocations.

## Private storage and ACL

Canonical private root:

`%LOCALAPPDATA%\DCO\consult-private`

Daily configuration root:

`%LOCALAPPDATA%\DCO\consult-private\daily`

Daily subdirectories:

- `daily\requests`
- `daily\policies`

The canonical `manual-execution.sqlite` is never created, copied, migrated or
reset by Daily. The parent `consult-private` root must already exist with the
accepted Manual protected ACL.

Dry-run the prepared storage script first:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/prepare-daily-storage.ps1
```

After Stage C authorization, apply it:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/prepare-daily-storage.ps1 -Apply
```

The script creates only `daily`, `daily\requests` and `daily\policies`, sets
protected ACLs limited to the current user, SYSTEM and local Administrators, and
never writes the ledger or Manual records.

## One-time policy preparation

Use the prepared tool only after the owner supplies the trusted Manual evidence
and the independent review reference for the current implementation:

```powershell
node --no-warnings scripts/prepare-daily-policy.ts `
  --evidence <private-manual-evidence.json> `
  --response-observed-at <original-response-observation-epoch-ms> `
  --implementation-review <independent-review-digest> `
  --review-observed-at <review-observation-epoch-ms> `
  --now <current-epoch-ms> `
  --output <private-daily-policy.json>
```

The tool:

- reuses stable Manual facts: resource/executable identity, model,
  configuration inventory, coverage, response evidence digest, economic
  evidence and stable attestations;
- distinguishes actual configuration-file metadata from the Windows Registry
  operator attestation and the official `official_client_observed` source;
- preserves server `observedAt`, `provenanceDigest` and `observationDigest`;
- rebinds the official source's applicability fields (`inputDigest`,
  recipient Session/context, `applicableAt`) to the Daily policy scope; the
  per-command execution binding is constructed by the host at `/dco consult`;
- rebinds `implementationReviewed` to the supplied independent review digest
  and current implementation digest;
- computes policy expiry from the actual evidence validity;
- refuses to write when doctor/configuration evidence is already expired;
- prints `doctorRemainingMs` so the owner can see the remaining validity;
- writes the private policy with create-only semantics; it does not install it.

The command `--response-observed-at` is the original retained observation time.
Do not fabricate or refresh it. If the retained response evidence is missing,
mismatched, or unsupported by the strict predicate, re-observation is required.

## Evidence classification

**Reusable directly**

- retained response-compatibility predicate for the same resource/executable;
- `owner_attested_quota_stop` economic evidence;
- resource and executable identity;
- stable attestations: policy adopted, resource authorized, native route,
  no-tools, retention, residual-risk authorization, disclosure authorization;
- server `observedAt`, provenance and `observationDigest`.

**Refresh current applicability only**

- official server `applicableAt`;
- Windows Registry operator-attested `observedAt`;
- policy `issuedAt`/`expiresAt`;
- `daily.enabled` current enablement;
- new implementation-review binding for the current code digest.

**Re-observe only when actually needed**

- response framing if no retained valid evidence, or executable/resource changed;
- doctor/configuration evidence older than 24 hours, changed, contradictory or
  invalidated;
- any configuration source whose actual metadata no longer matches.

Elapsed time alone is not a reason to re-observe response compatibility.

## Current implementation identity

Current `implementationDigest()` before deployment documentation:

`4989129b869162296cf5735f836c84ac344bcb87e0f025a701db65be9eb3e191`

This identity requires independent review and a new `implementationReview`
reference before a policy can be enabled. The old Manual review must not be
reused after this digest changes.

## Stage C owner-authorized steps

1. Install the reviewed linked bundle and verify `/dco status` is off.
2. Apply the private storage/ACL preparation.
3. Prepare, validate and install the private policy from trusted Manual
   evidence; do not access or replace the ledger.
4. Run `/dco enable`, then `/dco consult --dry-run ...` with a short public-safe
   text task.
5. Run `/dco disable` and retain the dry-run result. No backend dispatch or
   Claude call is permitted in Stage C.

## Stage D separate authorization

After Stage C passes, a separate owner authorization is required for one short,
public-safe, plain-text live consultation: one exact dispatch, one candidate
publication/receipt, canonical ledger attempt verification, unknown usage/
billing/remote effects retained, `/dco disable` afterwards and no automatic
retry.

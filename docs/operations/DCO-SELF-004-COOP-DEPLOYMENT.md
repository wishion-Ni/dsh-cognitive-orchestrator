# DCO SELF-004 Cooperative Deployment (prepared, not installed)

Status: deployment HOLD. This document is preparation only. It does not
authorize installing bundles, changing the desktop Profile, enabling Daily, or
calling Claude.

## Unified worktree and bundles

Use SELF-004 as the complete v0.2 workspace:

- `E:\Development\DCO-SELF-004\bundle\dco-daily`
- `E:\Development\DCO-SELF-004\bundle\dco-coop`

Both linked bundles must come from the same SELF-004 checkout and the same
reviewed `implementationDigest`. The accepted SELF-002 v0.1 worktree and its
`bundle/dco-daily` remain the complete rollback version.

## Required identity and policy evidence

The v0.2 implementation identity includes:

- the accepted Daily host and its bundle;
- `src/dsh/coop-tool.ts`;
- `bundle/dco-coop/index.js`;
- `bundle/dco-coop/package.json`;
- `bundle/dco-coop/cordis.patch.yml`;
- the Cooperative README.

Before installation, the owner must independently review that exact
`implementationDigest` and record a review reference. The accepted v0.1
implementation digest and its policy are not authorization for Cooperative
dispatch.

Prepare a new Daily policy from retained Manual evidence with explicit
Cooperative authorization:

```powershell
node --no-warnings scripts/prepare-daily-policy.ts `
  --evidence <trusted-manual-evidence.json> `
  --response-observed-at <original-observation-epoch-ms> `
  --implementation-review <new-independent-review-digest> `
  --review-observed-at <review-epoch-ms> `
  --now <epoch-ms> `
  --cooperative-authorized true `
  --output <new-private-policy.json>
```

The generated policy contains `cooperativeAuthorized: true`. A policy without
that field, or with it false, cannot authorize `dco_consult`; the tool returns
`unavailable` without asking for approval.

Reuse the existing response compatibility, economic evidence, observation
timestamps and provenance. Do not re-observe merely to change the
implementation binding.

## Profile backup and install preparation

Do not execute these steps in this readiness round.

1. Stop or quiesce unrelated desktop Profile writes.
2. Back up `package.json`, `cordis.patch.yml`, and `cordis.yml` under
   `%LOCALAPPDATA%\DCO\deployment-backups\<timestamp>`.
3. Archive the current Daily policy state without changing the canonical
   ledger: copy `daily\policy.json`, `daily\daily.enabled`, and
   `daily\policies\*` to the same backup directory. `/dco policy update`
   additionally retains the prior policy in `daily\policies`.
4. Record the current SELF-002 linked bundle path and commit.
5. Install `E:\Development\DCO-SELF-004\bundle\dco-daily` as the linked
   `@dco/dsh-daily` package, replacing the SELF-002 link.
6. Install `E:\Development\DCO-SELF-004\bundle\dco-coop` as the linked
   `@dco/dsh-coop` package.
7. Restart DSH and open a new desktop Session.
8. Verify `/dco status` is disabled and that the model tool catalog contains
   `dco_consult` before enabling.
9. Validate the new policy, archive the old policy through `/dco policy
   update`, and enable only when the owner authorizes.

The two bundles are additive: `@dco/dsh-daily` retains the human `/dco`
command; `@dco/dsh-coop` adds the model-facing confirmed consultation tool.
They share one Daily policy, canonical ledger and allocation fence.

## Rollback

1. Run `/dco disable`.
2. Remove `@dco/dsh-coop` from the Profile.
3. Re-link `@dco/dsh-daily` to
   `E:\Development\DCO-SELF-002\bundle\dco-daily`.
4. Restore the timestamped Profile manifest/patch if the install changed
   unrelated profile fields.
5. Restore/activate the archived v0.1 policy and its review binding.
6. Restart and verify `/dco status` is disabled and `dco_consult` is absent.

Never delete, migrate, reset or rewrite the canonical ledger. Do not copy a
ledger or release an allocation during rollback.

## Inert GUI acceptance plan

The current native harness already proves:

- native user-question approval card binding;
- one inert dispatch after a single Approve;
- no dispatch on Reject or cancellation;
- candidate in the same Agent's next model request;
- Fast Path remains one normal model call.

For a later actual GUI inert acceptance in a disposable Profile, split the
checks so the production bundle never reaches a real backend:

1. Install both bundles in the disposable Profile only after owner
   authorization, enable a current policy, and ask DeepSeek to invoke
   `dco_consult` for a public-safe task.
2. Verify the native approval card displays the complete exact task.
3. Choose Reject and verify no backend invocation. Repeat with close/cancel.
4. Confirm the native harness's Approve path (already implemented with an inert
   backend) for candidate-in-loop continuation, duplicate-call rejection and
   Fast Path.
5. A full GUI Approve-and-continue inert test requires a separate test-only
   bundle/Profile that injects a synthetic backend under the offline guard; it
   is not part of the production bundle and is not authorized by this round.
6. Restore the Profile to the v0.1 rollback state.

Do not use a real Claude call for GUI inert acceptance. Any real live test is a
separate owner authorization after this deployment review.

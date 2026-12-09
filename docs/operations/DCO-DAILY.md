# DCO daily consultation (MVP)

Status: implementation candidate on `task/DCO-SELF-002-daily-bridge`, based on
`e4bf60fd5ff8ad93a4b2c02d2c72dce53027ad18`. It is inert-test verified only. It
does not authorize installation into the desktop profile, a real provider call,
or any widening of the existing Manual/economic/configuration/recipient gates.

## What it is

A Host-only bundle, `bundle/dco-daily`, that adds one human command, `/dco`, to
an ordinary DSH profile. It registers no model-callable tool and creates no
state at load time. Daily is off until a validated policy and a current
enablement exist under the private Daily root.

The command is registered through the native DSH human-command API and is
invoked through its native command service; no model-callable tool is
registered. The command builds one `Daily` approval from a stable policy plus the exact
task text, computes every grant/input/session/config/argv digest, and binds
the stable policy scope together with the actual caller Session/input/context
in an applicability digest. It runs one fixed no-tools Claude process in the
fixed private work/temp environment and publishes the parsed candidate once
through the existing one-shot release authority into the caller's Session. It
does not start a second DSH coordinator process, seed a separate Session, or
ask a model to select a model, executable, root or allocation. This first
release accepts public-safe text only; `--input` and `--read` are deferred. The
attempt record is the existing canonical
`consult-private/manual-execution.sqlite`; Daily never creates a second ledger.
The configuration digest uses the accepted Manual `JSON.stringify`
convention. Actual file metadata, the Windows known-folder Registry read and
operator-attested Claude registry evidence remain distinct checks.

## Prerequisites

- DSH `0.2.2-rc.5`; the bundle is linked from a checkout, not copied away.
- The verified Claude CLI pin used by the Manual path; the Daily policy binds
  the executable path/digest/version and the fixed no-tools argv.
- A private Daily root at
  `%LOCALAPPDATA%\DCO\consult-private\daily`, already protected with the same
  ACL expectations as the existing `consult-private` root. This MVP does not
  create the root or alter ACLs automatically.
- A current `policy.json` with applicable resource/route/economic/configuration
  evidence, response-compatibility evidence, and the stable attestations
  required by `validateDailyPolicy`. The policy is valid for at most one hour.
- A current `daily.enabled` state (created by `/dco enable`) and no
  `daily.disabled` marker.

## Commands

```text
/dco ready
/dco status
/dco policy template
/dco policy validate <private-policy.json>
/dco policy install <private-policy.json>
/dco enable
/dco disable
/dco consult --dry-run [--mode review] <task>
/dco consult [--mode review] <task>
/dco policy update <private-policy.json>
/dco policy renew
```

`/dco ready` is the unified human entry. It checks deployment, policy,
implementation identity, configuration evidence and the canonical ledger; it
enables a current policy, renews an expired policy only when the retained
evidence is still valid, and refuses with a diagnosis otherwise. It performs no
renewal or write when Daily is already validly enabled. It never dispatches a
consultation and never replaces per-call human approval. Any policy/enabled
transition is written under a temporary `daily.disabled` fence; the fence is
removed only after both files and the host state are verified, so a failed or
interrupted write leaves Daily disabled.

`--dry-run` builds and validates the exact request but performs no persistence
or process creation. File inputs and `--read` are not accepted in this first
release.

## Install and first-run (later, separately authorized)

1. Keep this checkout in place. Install `bundle/dco-daily` as a local linked
   bundle through DSH `plugin_manager` or Plugins > Add plugin.
2. Confirm a new session lists `/dco` and `/dco status` reports `off`.
3. Create a private policy draft from `/dco policy template`; fill it only from
   current evidence; run `/dco policy validate`; then `/dco policy install`.
4. Run `/dco ready`; it enables the current policy and creates a bounded
   current enablement (at most one hour) without rewriting the policy.
5. Run `/dco consult --dry-run ...`; inspect the task, mode, model, deadline
   and request identity. Then run the same command without `--dry-run`.
6. For a simple expiry, run `/dco ready` or `/dco policy renew`; the host
   retains the prior policy archive, response observation, provenance,
   observationDigest, economic evidence, attestations and original
   `observedAt` values, refreshes only current applicability, and removes
   `daily.enabled`. Re-observation is a separate owner action, required only
   when the retained doctor/configuration evidence is outside its bound. For a
   reviewed implementation/configuration change use
   `/dco policy update <new-policy.json>`; a changed implementation needs a new
   implementation-review binding.
7. On completion, failure, cancellation or any ambiguity, run `/dco disable`.
   Do not retry an unknown result; the retained canonical record fences the
   same task and cross-mode conflicts.

## Result and evidence boundaries

The receipt contains the attempt id and SHA-256 of the exact published JSON.
`usage`, `billing`, remote activity and effects remain `unknown`; local process
exit does not prove remote quiescence. The Daily attempt is recorded in the
existing canonical `consult-private/manual-execution.sqlite` with
`purpose=manual` and the same schema. Daily does not create, copy, migrate or
reset a ledger. An unresolved local closure blocks further dispatch and fences
Manual, and a Manual unresolved attempt fences Daily. A prior unknown result
for the same task blocks that task. A timeout, cancellation, nonzero exit or
invalid response is retained and is not retried automatically.

The command output is a result for the human session. It is not an automatic
coordinator continuation, and it does not grant a second expert dispatch.

## Known limits

- A full installed-profile execution was not run in this increment. Native DSH
  fixtures check bundle activation/registration and an inert human command
  invocation; they do not prove a real provider call.
- The Daily root provisioning/ACL setup is deliberately not automated.
- The Daily policy is a one-hour bounded bundle for current
  economic/configuration applicability; retained response compatibility is not
  re-observed merely because time elapsed. `/dco ready` and `/dco policy renew`
  retain the original doctor and registry `observedAt` values and refresh only
  `applicableAt`; a legacy registry source with one timestamp still expires
  after one hour.
- This branch's shared launch/backend seam changes `implementationDigest()`.
  The frozen `e4bf60f` Manual worktree remains the Manual reference; do not
  reuse a Manual approval bundle prepared against the old digest on this
  branch without a separate rebinding review.

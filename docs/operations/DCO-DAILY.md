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

The command builds one `Daily` approval from a stable policy plus the exact
task/input text, computes every grant/input/session/config/argv digest, runs one
fixed no-tools Claude process, and publishes the parsed candidate once through
the existing one-shot release authority into the caller's Session. It does not
start a second DSH coordinator process, seed a separate Session, or ask a model
to select a model, executable, root or allocation.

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
/dco status
/dco policy template
/dco policy validate <private-policy.json>
/dco policy install <private-policy.json>
/dco enable
/dco disable
/dco consult --dry-run [--mode review] [--read] [--input <file>] <task>
/dco consult [--mode review] [--read] [--input <file>] <task>
```

`--input` is limited to text files inside the caller's working directory
(8192 bytes per file, 32768 bytes total). `--dry-run` builds and validates the
exact request but performs no persistence or process creation.

## Install and first-run (later, separately authorized)

1. Keep this checkout in place. Install `bundle/dco-daily` as a local linked
   bundle through DSH `plugin_manager` or Plugins > Add plugin.
2. Confirm a new session lists `/dco` and `/dco status` reports `off`.
3. Create a private policy draft from `/dco policy template`; fill it only from
   current evidence; run `/dco policy validate`; then `/dco policy install`.
4. Run `/dco enable`; this reuses the stable policy and creates a bounded
   current enablement (at most one hour).
5. Run `/dco consult --dry-run ...`; inspect the task, mode, inputs, model,
   deadline and request identity. Then run the same command without
   `--dry-run`.
6. On completion, failure, cancellation or any ambiguity, run `/dco disable`.
   Do not retry an unknown result; the retained record fences the same task.

## Result and evidence boundaries

The receipt contains the attempt id and SHA-256 of the exact published JSON.
`usage`, `billing`, remote activity and effects remain `unknown`; local process
exit does not prove remote quiescence. The Daily attempt is recorded with the
existing `ManualAttemptRecord` (purpose `manual`, same schema). No new ledger
is created. An unresolved local closure blocks further dispatch; a prior
unknown result for the same task blocks that task. A timeout, cancellation,
nonzero exit or invalid response is retained and is not retried automatically.

## Known limits

- A full installed-profile execution was not run in this increment. The native
  DSH load fixture only checks that the bundle activates, registers `/dco`, and
  exposes no model tool with Daily off.
- The Daily root provisioning/ACL setup is deliberately not automated.
- The Daily policy is a one-hour bounded enablement bundle; stable attestations
  are reused, but current economic/configuration applicability must be
  re-established when it expires.
- This branch's shared launch/backend seam changes `implementationDigest()`.
  The frozen `e4bf60f` Manual worktree remains the Manual reference; do not
  reuse a Manual approval bundle prepared against the old digest on this
  branch without a separate rebinding review.

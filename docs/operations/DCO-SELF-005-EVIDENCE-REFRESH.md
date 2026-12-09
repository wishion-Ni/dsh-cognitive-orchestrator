# DCO evidence lifecycle and owner-driven refresh

Status: SELF-005 implementation note. It describes the current renewal semantics
and the only legitimate way to refresh evidence. It does not authorize a real
Claude call or a new remote observation.

## Two different timestamps

DCO now distinguishes an original observation from current applicability:

| Evidence | Original observation | Current applicability | Refresh rule |
|---|---|---|---|
| Official client `claude_doctor` | `observedAt` (retained) | `applicableAt` | Applicability may move forward; the observation is valid for at most 24h. |
| Windows registry operator attestation | `observedAt` (retained) | `applicableAt` | Applicability may move forward for one hour; a renewal never fabricates a new registry observation. |
| Response compatibility | `observedAt` (retained) | none | Never re-observed merely because time elapsed. |
| Economic evidence | `confirmedAt` / `observedAt` | none | Retained; a known change or expiry blocks renewal. |
| Implementation review | `observedAt` (retained) | none | Rebinding requires a new independent review digest. |

A legacy policy whose registry source has only `observedAt` is still accepted.
In that shape the single timestamp means both observation and applicability, so
it expires after one hour. New preparation and renewal write the explicit
`applicableAt` form.

## What renew does

`/dco policy renew` and the renewal branch of `/dco ready`:

1. Keep the original doctor and registry `observedAt` values.
2. Set the current `applicableAt` values to the renewal time.
3. Recompute the configuration digest and policy expiry from the retained
   evidence.
4. Archive the prior policy; never touch the canonical ledger.
5. Refuse when the doctor observation would exceed 24h, when an
   `official_control_verified` economic observation is stale, or when host
   revalidation fails.

Renewal is applicability revalidation, not a new observation. The success text
says so explicitly.

## Diagnose before refreshing

Run `/dco ready`. On refusal it prints the policy identity and a diagnosis:
doctor observation and remaining validity, registry observation and
applicability, retained response compatibility, economic evidence, and the
implementation review. Typical outcomes:

| Outcome | Meaning | Owner action |
|---|---|---|
| `DCO_DAILY_READY: already enabled` | Current policy is enabled and host checks pass. | None. |
| `DCO_DAILY_READY: enabled` | Current policy was valid; only enablement was written. | None. |
| `DCO_DAILY_READY: policy renewed and enabled` | Applicability was refreshed from retained evidence. | None; the text records the retained observation time. |
| `CONFIGURATION_DENIED` (doctor expired) | The original doctor observation is older than 24h. | Re-observe with the official client as described below. |
| `CONFIGURATION_DENIED` (economic expired) | Official-control economic evidence is stale. | Obtain current official-control evidence. |
| `IMPLEMENTATION_DENIED` | The policy is bound to another implementation digest. | Review the current implementation and prepare a new policy. |
| `RECORD_CONFLICT` | The canonical ledger has an unresolved or conflicting attempt. | Inspect the ledger; never retry the unknown call. |
| `EXECUTABLE_DENIED` / `CONFIGURATION_DENIED` / `ENVIRONMENT_DENIED` | The pinned executable, effective configuration, or private environment changed. | Re-inspect and prepare a new policy; do not edit the old evidence. |

## Standard owner-driven refresh

1. The owner runs the official client diagnostic (`claude doctor`) under the
   authorized subscription route and retains the sanitized observation.
2. The owner captures the trusted Manual evidence bundle. Do not edit the old
   observation, and do not copy a timestamp forward.
3. Prepare a new private policy with the existing helper, supplying the new
   observation and a current independent implementation review:

   ```powershell
   node --no-warnings scripts/prepare-daily-policy.ts `
     --evidence <trusted-manual-evidence.json> `
     --response-observed-at <original-response-observation-epoch-ms> `
     --implementation-review <independent-review-digest> `
     --review-observed-at <review-observation-epoch-ms> `
     --now <current-epoch-ms> `
     --cooperative-authorized true `
     --output <new-private-policy.json>
   ```

4. Validate and install it through the human command surface:
   `/dco policy validate <file>`, then `/dco policy update <file>`, then
   `/dco ready` (or `/dco enable`).
5. If only applicability elapsed and the retained observations are still
   inside their bounds, `/dco ready` performs the renewal itself. Do not
   re-observe merely to refresh applicability.

## Hard boundaries

- Re-observation is an owner action; this repository cannot perform it and
  must not synthesize a newer timestamp.
- No real Claude dispatch is authorized by this workflow. Preparation and
  renewal are local policy operations.
- A failed or unknown consultation is never retried automatically; the ledger
  fence remains authoritative.
- `/dco ready` is human-command-only. The model cannot call it, cannot enable
  Daily, and cannot bypass a disabled marker.

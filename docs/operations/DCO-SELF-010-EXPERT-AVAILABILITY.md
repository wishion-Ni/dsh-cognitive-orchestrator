# DCO v0.4.0 expert availability

Status: SELF-010 implementation candidate. Not deployed.

## Layers

- **A. Persistent Resource Authority** — owner-authorized native subscription
  route, public-safe text, no paid fallback, no automatic retry. Stored as
  `expert-authority.json` in the private Daily root; it references the installed
  policy digest and stable identity fields. It does not expire by the wall clock.
  Each new authorization has a unique `generation`; disable/re-enable creates a
  new generation, so old proposals cannot become executable again.
- **B. Environment Evidence** — executable/configuration/environment identity and
  the official doctor observation. Doctor freshness remains a 24-hour hard bound;
  the original `observedAt` is never renewed by DCO.
- **C. Derived Readiness** — computed on demand from A, B, implementation review,
  revocation and the ledger fence. It is not a stored authority.
- **D. Ephemeral Per-execution Grant** — the existing exact task/caller binding,
  human approval, single-use grant, append-before-send ledger record and
  unknown-in-flight fence.
- **E. Persistent Owner Disablement** — `daily.disabled` plus authority removal;
  survives process/session restart. `/dco expert enable` is the only path back.

## No hourly owner maintenance

`/dco expert enable` is an explicit owner command. After it succeeds, each real
consultation derives an in-memory short-lived Daily policy context from the
installed policy: original observations and review are retained; only
`applicableAt`, `issuedAt`, `expiresAt` and the derived configuration digest
move. No policy file is rewritten, no `/dco ready` is required hourly, and no
remote diagnostic is run.

The derived context still requires doctor observation age < 24 hours. If it is
older, both consultation and `/dco expert enable` fail until the owner refreshes
evidence. The derived policy expiry is at most one hour, but it is automatic
context, not an authorization requiring owner renewal.

## Minimal evidence/policy CLI

The local helper prepares evidence and a candidate policy without touching the
installed policy or running any remote diagnostic:

```powershell
node --no-warnings scripts/prepare-expert-policy.ts `
  --policy C:\Users\<owner>\AppData\Local\DCO\consult-private\daily\policy.json `
  --evidence <trusted-manual-evidence.json> `
  --observation <sanitized-doctor-observation.json> `
  --evidence-output <new-private-evidence.json> `
  --output <new-private-policy.json> `
  --response-observed-at <original-response-observation-epoch-ms> `
  --implementation-review <accepted-review-digest> `
  --review-observed-at <review-observation-epoch-ms> `
  --now <current-epoch-ms>
```

It preserves the newest retained registry `observedAt`, requires explicit
doctor/owner-attested status fields (it never defaults a missing remote status
to `none configured`), runs the existing renewal preflight, and writes
create-only files. Install the result through the human commands below.

## Commands

```text
/dco expert status
/dco expert enable
/dco expert disable
/dco expert refresh
```

- `status`: read-only; no remote calls; no writes; reports owner-disabled,
  revoked, authority missing/invalid/ACL-denied, implementation mismatch, doctor
  expired, continuity mismatch, unresolved attempt, or ready; includes local/UTC
  and remaining validity. Ledger inspection uses a read-only SQLite connection,
  never journal-mode initialization.
- `enable`: owner-only; validates installed policy/evidence and host, then writes
  the persistent authority and removes the disable/revocation markers. It does
  not run a remote diagnostic and does not widen scope. Repeated enable without
  revocation is idempotent; a new authorization after disable/revocation receives
  a new generation.
- `disable`: writes the persistent disabled/revocation markers and removes the
  authority.
- `refresh`: reports only the operation needed by the actual blocker; it never
  runs `claude doctor` itself. A disabled/revoked or missing authority does not
  trigger a doctor instruction.

## Policy update preflight

`/dco policy validate <file>` now validates the policy and, when a policy is
installed, reports exact renewal-continuity fields instead of only a generic
success. `/dco policy update <file>` reports
`DCO_DAILY_POLICY_UPDATE_REJECTED: <fields>` for the same conditions. Policy
update removes any prior persistent authority; the owner must explicitly run
`/dco expert enable` afterward.

## Migration and rollback

SELF-010 must not be enabled by reusing the SELF-006 policy. Deployment order is:

1. Keep Daily disabled.
2. Prepare a new policy bound to the SELF-010 implementation review and digest,
   using retained evidence whose original observations are still valid.
3. If doctor evidence is expired, obtain separate owner authorization and refresh
   it; do not fabricate or extend `observedAt`.
4. Validate and update the new policy through the human command surface.
5. Let the owner explicitly run `/dco expert enable`.

Existing SELF-006 users retain their installed policy until this explicit
migration. `/dco ready`, `/dco enable`, and `/dco disable` remain legacy
commands and never create persistent authority. After `/dco expert disable`,
the `expert-revoked` marker makes `/dco ready` and `/dco enable` refuse until
`/dco expert enable` is explicitly chosen.

Rollback: stop the profile, restore the SELF-006 Profile, bundles and Skill,
restore the prior policy, remove `expert-authority.json` and `expert-revoked`,
leave Daily disabled by default, and start a new runtime. Never copy, rebuild or
restore the historical canonical ledger.

## Security boundaries

Native route, no paid fallback, public-safe text, exact task/caller, per-call
human approval, short-lived grant, ledger append-before-send, unknown-in-flight
no-retry, and dispatch/publication revalidation are unchanged. The
`owner_attested_quota_stop` record remains an owner attestation, not an
independently verified billing control. Authority generations bind proposals,
host admission and publication so a disable/re-enable cycle cannot revive an
old approval.

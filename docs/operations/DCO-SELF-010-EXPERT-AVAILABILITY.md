# DCO v0.4.0 expert availability

Status: SELF-010 implementation candidate. Not deployed.

## Layers

- **A. Persistent Resource Authority** — owner-authorized native subscription
  route, public-safe text, no paid fallback, no automatic retry. Stored as
  `expert-authority.json` in the private Daily root; it references the installed
  policy digest and stable identity fields. It does not expire by the wall clock.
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

## Commands

```text
/dco expert status
/dco expert enable
/dco expert disable
/dco expert refresh
```

- `status`: read-only; no remote calls; no writes; reports owner-disabled,
  authority missing/invalid, implementation mismatch, doctor expired,
  continuity mismatch, unresolved attempt, or ready; includes local/UTC and
  remaining validity.
- `enable`: owner-only; validates installed policy/evidence and host, then writes
  the persistent authority and removes the disable marker. It does not run a
  remote diagnostic and does not widen scope.
- `disable`: writes the persistent disabled marker and removes the authority.
- `refresh`: reports the exact owner diagnostic/evidence/policy steps; it never
  runs `claude doctor` itself.

## Policy update preflight

`/dco policy validate <file>` now validates the policy and, when a policy is
installed, reports exact renewal-continuity fields instead of only a generic
success. `/dco policy update <file>` reports
`DCO_DAILY_POLICY_UPDATE_REJECTED: <fields>` for the same conditions. Policy
update removes any prior persistent authority; the owner must explicitly run
`/dco expert enable` afterward.

## Migration and rollback

Existing SELF-006 users retain their installed policy. After review and
deployment, the owner runs `/dco expert enable` once. Do not convert the old
one-hour enablement into persistent authority automatically.

Rollback: stop the profile, restore the previous bundles/profile, and remove
`expert-authority.json`; either restore the previous `daily.enabled`/disable
markers or leave Daily disabled, then start a new runtime. Never copy or migrate
the canonical ledger.

## Security boundaries

Native route, no paid fallback, public-safe text, exact task/caller, per-call
human approval, short-lived grant, ledger append-before-send, unknown-in-flight
no-retry, and dispatch/publication revalidation are unchanged. The
`owner_attested_quota_stop` record remains an owner attestation, not an
independently verified billing control.

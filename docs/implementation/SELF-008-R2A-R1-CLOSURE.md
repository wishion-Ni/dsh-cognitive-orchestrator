# SELF-008-R2A-R1: read-only state integrity closure

Status: R2A read-only closure baseline; R2B now adds the controlled writer. No runtime hook,
profile, policy, ledger, telemetry, Skill installation, or deployment change.

Base: R2A at `79225bb4ebaf4a0b7be3913f9531d81301c534b1`.

## B1 — one disclosure-aware projection

All three exports now build an explicit `Projection` and derive every output
field from it. No output path re-reads the unfiltered state for objective,
summary, next step, counts, conflicts, paths or IDs.

- Resume, task and evidence modes use the same projection contract:
  allowed records/evidence/conflicts/links plus `mandatoryHidden` and
  `optionalHidden` sets.
- The objective is part of the projection. A hidden objective blocks task
  export; it is never read from full state after selection.
- `summaryOf`, next step and counts use projected records/conflicts only.
- `stateRef.path` is the constant `project-state.json`; it is a verification
  reference, not the local source path.
- `contextRequirements.mustRead` no longer demands the full authoritative
  state; the digest/revision is the local verification reference.
- Hidden mandatory records, dependencies, open conflicts or objective return
  `MUST_READ_DISCLOSURE_BLOCKED`.
- Hidden optional evidence produces a generic `category: "disclosure"`
  omission with no ID, path, count or derived summary, and sets
  `completeness: "bounded"`.
- The exporter never treats disclosure class as provider authorization; it is
  a data classification only.

## B2 — faithful bounded records

`taskContext` now uses a record view that preserves:

- exact statement, kind, epistemic status and lifecycle;
- review status/kind/attestation and evidence id when allowed;
- scope object, conditions object including units/environment/validity;
- kind-specific details (method parameters, calculation reproduction/tolerance,
  polarity, assumption basis/impact, task status/blocker, decision fields);
- evidence roles: supports, contradicts, constrains, derivedFrom, references;
- selected record-to-record relations;
- negative-result and refuted indicators.

Selection is explicit:
- Resume Core = active objective, open questions, active hypotheses/claims,
  assumptions, observations, calculations, decisions, pending/in-progress/
  blocked tasks, and next actions. Superseded records are excluded.
- Task Context = selected records plus deterministic `uses_method` and
  `depends_on` dependencies, and the objective.
- Evidence export = selected evidence only.

A selected record is never silently stripped of conditions/parameters. If the
faithful projection exceeds the byte budget, the export fails with
`CONTEXT_BUDGET_EXCEEDED` rather than truncating science.

## B3 — handoff consistency

`validateHandoff` reconstructs the expected projection from the source state
and compares actual content, not just IDs:

- project identity, revision, digest, constant verification path;
- every record view (statement/status/lifecycle/review/scope/conditions/
  details/roles/relations);
- every conflict summary/status/disclosure;
- every evidence locator/integrity/disclosure;
- every Resume Core ID and summary;
- completeness and omission consistency;
- canonical output byte count and heuristic estimate;
- export mode/kind exclusivity.

A changed statement, condition, verified label, evidence locator, conflict
summary, disclosure or budget fails even with the correct source ID/digest.
`state_delta` remains a change manifest; it requires base/target and is never
treated as a complete resume state or applied automatically.

## B4 — scientific semantics

- Supporting evidence is separated from contradicting, constraining,
  provenance/reference and review evidence. `contradicts`, `constrains` or
  `references` alone cannot satisfy a supporting-evidence requirement.
- Supported/verified records require a grounded supporting or `derived_from`
  path; self-reference and circular derivation fail. Verified observations
  require supporting evidence; verified calculations/propositions require a
  grounded path.
- Self-declared human review cannot promote a verified proposition; human
  review on verified empirical records must be evidence-backed.
- Evidence-backed review must reference a hashed, related evidence item
  captured no later than the review.
- Contradiction coverage now requires both endpoints (or the evidence endpoint)
  in a conflict, not an unrelated conflict sharing one record.
- Resolved conflicts cannot leave a member record `contested`; exactly one
  active objective is required; retraction requires a reviewed note.
- Structural schema failure stops semantic traversal and returns stable
  structural issues only.

## B5 — JSON/JCS/output boundaries

- JCS remains RFC 8785; `1e30` and the standard number vectors still pass.
- Exact safe-integer fields (revision, sequence, byte counts, budget) have
  schema maxima and semantic checks, independent of lexical notation.
- Calendar dates are validated against actual month/day/time ranges instead of
  `Date.parse` normalization.
- The restricted schema engine rejects unsupported keywords explicitly.
- Final output is canonical UTF-8; `budget.usedBytes` equals the canonical
  bytes and is checked by `validateHandoff`. File output has no trailing
  newline; stdout adds one framing newline that is not counted in the payload
  budget.
- Exact decimal values should use strings or explicitly documented rounded
  numbers; IEEE-754 precision is not hidden. This is documented as a
  limitation rather than silently normalized.

## Focused tests

`node --no-warnings --test tests/project-state.test.ts` — **35 pass / 0 fail**
with synthetic data only. It covers the required A–M regressions: restricted
objective/task evidence/conflict, locator/ID leakage, parameters/units/scope/
review/task progress, content tampering, contradiction-only support, review
independence, structural fail-fast, numeric/calendar edges, byte boundary,
delta manifest, and the valid fixture.

## R2 final corrections

- `validateHandoff` now regenerates the complete deterministic handoff from
  the source state and compares canonical equality, after rejecting any
  projection with `mandatoryHidden`. Field-by-field reassembly is no longer the
  acceptance path.
- Handoff identity hashes project/revision/digest, mode, task, selection and
  disclosure; it does not depend on the local source path. Selection is an
  explicit bounded `selection` object (`explicit`, record IDs, evidence IDs).
- Resume uses a minimal default core or an explicit `--record` selection;
  task and resume both expand `uses_method` / `depends_on` dependencies.
  Missing derivation dependencies are reported as `not_selected` omissions
  rather than silently disappearing.
- Record views preserve review scope and `forContentVersion`; relations carry
  unambiguous `from`/`to`/`relation`; `references` direction is
  evidence-to-record.
- Derived-from self-links and cycles are rejected even when an external
  supporting-evidence anchor exists.
- Digest and validator entry points no longer normalize through
  `JSON.stringify`/`JSON.parse`; cyclic/non-finite values are rejected.
- Shipped schemas are audited for unsupported keywords across all definitions,
  not only visited instance branches.
- Delta validation runs common project/disclosure/state/budget checks first;
  it remains an unverified change manifest, never an apply operation.

Current CLI metrics on the 24-record fixture:

- `validate`: revision 3, digest `93415c27…5efb`.
- `export-resume` default: 14,420 bytes, bounded, with `CALC-001` reported as
  a `not_selected` derivation dependency.
- `export-resume --record OBS-001 --record TASK-001`: 5,357 bytes, complete,
  includes `METH-001` parameters.
- `export-task --record OBS-001 --record TASK-001 --record NEXT-001`:
  6,097 bytes, includes the explicit `NEXT-001 → TASK-001 depends_on` edge.
- `export-evidence --evidence EV-006`: 1,585 bytes, integrity `unknown`.

## Remaining limitations

- The schema engine is a restricted subset, not a general JSON Schema
  implementation.
- Review evidence is workflow evidence, not cryptographic identity.
- Disclosure is explicit classification, not semantic content detection.
- The exporter cannot protect against arbitrary same-user processes or direct
  human edits of the state file.
- R2B adds the controlled writer, lock, atomic replace, history and recovery semantics.
- No automatic delta apply or cross-provider transfer.

## implementationDigest impact

The new files are outside `src/consult/code-integrity.ts`; the reviewed
worktree still computes
`c7963e3b423d4adf9cea87aed11d92fa1c45394390c70ad3b3e0b9a334f0809b`.
A fresh CRLF checkout of the cooperative Skill can produce
`10fdafc4…d891`; this is a line-ending phenomenon, not a source change.
Deployment must verify the LF digest.

# SELF-008-R2B: controlled scientific state updates

Status: implementation candidate, synthetic validation only. Production remains
SELF-007 v0.4.1. No live Skill installation, provider call, deployment, ledger,
telemetry, profile, or policy change.

## Preflight closure

- Record review declarations now carry a stable `review.forContentVersion`
  SHA-256 over identity/kind, statement, conditions, applicability, immutable
  details and evidence basis. The exporter emits the stored binding; it does
  not fabricate a binding from the current `updatedAt`.
- Unverified `state_delta` returns `HANDOFF_DELTA_MANIFEST_UNVERIFIED`; it is
  never presented as content-verified.
- Duplicate `completeness` keys removed; public canonicalization rejects
  sparse arrays, cyclic objects and non-finite values; writer inputs are
  validated JSON data.

## Initialization

```text
node --no-warnings scripts/project-state.ts init <new-project-directory> \
  --project-id ID --disclosure internal --objective TEXT [--title TITLE]
```

Creates `project-state.json` with revision 1, canonical digest, one objective,
empty evidence/links/conflicts. Create-only: an existing state is never
overwritten. No remote repository, private Session, or GUI is created.

## Proposal contract

`schemas/self008/update-proposal.schema.json` is closed. It contains:

- `schemaVersion`, `proposalId`, `projectId`;
- exact `base.revision` / `base.digest`;
- `origin`, `createdAt`, `rationale`, optional `reviewRef`;
- explicit allowlisted operations:
  - `add_record`
  - `add_evidence`
  - `add_link`
  - `add_conflict`
  - `transition_record`
  - `resolve_conflict`

There is no arbitrary JSON Patch, delete, overwrite, or content-edit operation.
New IDs must be unique against the current state and all validated history
snapshots. Scientific revisions use new records plus `supersedes` /
`derived_from`; old records remain.

## Classification

Deterministic, not proposal-declared:

- **Routine:** provisional hypothesis, evidence reference, ordinary working
  record, task work-status transition, open question, pending observation or
  calculation.
- **Material:** new/replaced objective, verified or supported scientific
  claim, material content/evidence-basis change, retraction, conflict
  resolution, disclosure change, negative result/constraint replacement.
- **Forbidden:** deleting/overwriting history, ID reuse, unsupported
  verification, silent conflict merge, revision/digest edits, immutable
  identity changes, authority expansion, self-declared `ownerApproved`.

`ownerApproved`, arbitrary operation names, `delete`, `replace`, and other
unknown fields are rejected by schema before any candidate is built.

## Material review

A material proposal needs an explicit, approved review record bound to:

- project and exact proposal digest;
- base revision and digest;
- candidate content digests for every affected record;
- review scope, reviewer declaration, and timestamp.

The review is created create-only via `review-proposal`; it is not a
cryptographic reviewer identity and does not reuse Claude execution grants.
The approval decision is mandatory (no silent default). A changed proposal,
base, or scientific content invalidates the review.

## Candidate and writer

`buildCandidate` is pure: it validates the proposal, applies allowlisted
operations to a structured clone, rejects forbidden transitions, assigns
revision `base + 1`, binds `previous`, recomputes the canonical digest, and
runs the full R2A validator. Preview is read-only.

Commit order:

1. acquire exclusive cooperating lock;
2. load/validate authoritative state;
3. recheck exact base revision/digest;
4. construct and validate candidate/review;
5. preserve the previous revision as a create-only verified history snapshot;
6. write a unique same-directory temporary file;
7. flush and validate the temporary file;
8. atomically replace the authoritative file;
9. read back and verify revision/digest;
10. release the lock with owner verification.

If an existing history snapshot has different bytes it is never overwritten;
the update is rejected. A lock owned by an unknown token is never auto-deleted.
`inspect-recovery` reports artifacts but does not repair automatically.

Outcomes:

- `rejected_before_commit`
- `committed`
- `committed_with_cleanup_warning`
- `outcome_unknown`

An uncertain replace re-reads the authoritative state once; it does not retry
the proposal or overwrite history with an old snapshot.

## CLI

```text
validate-proposal <project> <proposal.json>
preview <project> <proposal.json> [--review <review.json>]
review-proposal <project> <proposal.json> --reviewer NAME --decision approved|rejected --out <review.json>
apply-proposal <project> <proposal.json> [--review <review.json>]
inspect-history <project>
declare-baseline <project>
inspect-recovery <project>
reconcile-recovery <project> --confirm
```

All writes require an explicit project path. There is no digest-repair
command and no import path that silently accepts a directly edited state.

## R2B-R1 closures
## R3A preflight closures

- A rename that completed is not automatically a verified commit: readback is
  required. `afterRename` failures also read back before warning. Unknown
  outcomes retain a project/base/candidate-bound recovery marker; if that
  marker cannot be written, the lock is retained. `reconcile-recovery`
  acquires the same lock and removes only artifacts bound to the current
  transaction.
- History rejects future revisions, baseline/snapshot disagreement, foreign
  projects, conflicting same-revision snapshots, missing chain elements and
  missing/modified committed proposal/review/provenance artifacts. Baseline
  declaration is serialized and only allowed before committed update history.
- Classification treats supported/verified promotions and
  supported/verified → contested/refuted changes as material, and returns
  `forbidden` for illegal transitions. `rebind_review` records the actual
  review event (`reviewId`, `reviewedAt`) and content binding.
- Task completion uses `done`; question closure uses `answered`/`abandoned`.
  Provenance is create-only and bound to proposal, base, classification,
  review digest and resulting revision.

## R2B-R1 closures

- Classification now inspects the source record and the actual candidate
  transition. Promotion to `supported`/`verified`, archiving significant
  verified/negative/assumption/constraint/refuted records, conflict changes and
  review rebinding are material. Illegal transitions return `forbidden`
  rather than being silently routine.
- History has one shared validator: filename/project/content checks, duplicate
  revision conflicts, baseline declaration, revision/digest continuity,
  `previous` chains, missing-history rejection, current-revision pre-commit
  snapshot distinction, and historical IDs derived from the validated disk
  chain. A synthetic fixture must declare a `history/baseline.json` baseline.
- Transaction execution now has one result exit and an explicit phase. A
  failed replace before replacement is a clean rejection; a replace followed
  by an exception is committed after readback; readback mismatch becomes
  `outcome_unknown`; afterRename/report and lock cleanup failures become
  `committed_with_cleanup_warning`; unresolved outcomes write a recovery
  marker and block subsequent updates until explicit `reconcile-recovery`.
- Task completion uses `done`; questions use `open → answered/abandoned`.
  Scientific content binding includes evidence relation/direction/integrity,
  record derivation dependencies and method references. `rebind_review` is the
  explicit material refresh operation for legitimate new evidence; it requires
  a material review and does not claim reviewer identity.
- Provenance is written before the authoritative commit as create-only
  proposal, review and provenance artifacts; it binds proposal digest, base,
  classification, review digest and resulting revision without a circular
  digest.
- Higher-class records/evidence are rejected rather than weakening the project
  disclosure; the limited project-class model is documented.

## Reproducible identity and deployment

`node --no-warnings scripts/project-state.ts module-digest` computes a
SHA-256 over the explicit project-state implementation/schema/skill manifest.
Current candidate: `93df38f6c8982ca988ac31ba5c0114a134f629b24a6203a6906aa9bef808894b`.
It is separate from the production consultation `implementationDigest` and
does not claim integrity of the DSH installation.

Production remains SELF-007 v0.4.1. The new writer is not registered in the
live DSH profile, no Skill is installed, and no production worktree,
registry, STATUS, ledger, telemetry, or policy file is changed. Deployment
would require a separate reviewed change, an LF-normalized checkout, and an
explicit target project.

## Tests

- R2A read-only suite: 35 pass.
- R2B writer suite: 33 pass, including create-only init, routine/material
  proposals, review reuse rejection, two actual child processes with one
  commit, history conflict, injected pre-commit failure, post-commit cleanup
  warning, uncertain outcome without retry, actual child-process termination,
  corrupted state/history, R2A validity after commit, preservation of
  negative/refuted/superseded records, stale handoff rejection, and no
  digest-repair command.

## Known limitations

- Cooperating lock only; direct edits and malicious same-user processes are
  outside the trust boundary.
- No strong transaction guarantee on network filesystems.
- File fsync is used; directory fsync and power-loss durability are not
  proven on Windows.
- No direct-edit import/reconciliation command in this round.
- Project disclosure is the export ceiling: higher-class records/evidence are
  rejected rather than stored locally under a higher class. The limited
  project-class model is explicit; data classification never grants provider
  authority.
- No database, FTS/vector index, merge engine, distributed lock, reviewer
  cryptography, runtime hook, or cross-provider scheduler.

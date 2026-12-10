# SELF-008-R3A: synthetic scientific lifecycle pilot

Status: synthetic pilot completed. Real research authoritative writes remain
HOLD. Production remains SELF-007 v0.4.1. No deployment, Skill installation,
provider call, private state access, or API spend.

## Pilot project

An independent synthetic project was created outside the accepted worktree:

```text
E:\Development\DCO-SELF-008-R3A-PILOT
```

It is explicitly fictional semiconductor carrier-dynamics research: the
objective asks whether an engineered structure changes carrier cooling or
recombination at 470 nm excitation and 300 K. No real unpublished results were
used.

Reproducible script:

```text
node --no-warnings scripts/pilot-self008-r3a.mjs <new-external-directory>
```

The script uses the real CLI for every write and validates/export through
separate CLI processes.

## Lifecycle

| Phase | Content | Result |
|---|---|---|
| A | project objective | revision 1 |
| B | question, two competing hypotheses, methods, blocked task | routine |
| C | evidence, quantitative observation, negative result, calculation | routine + one material negative-result review |
| D | reviewed observation/claim promotion; bare verified label rejected | material review MR-001 |
| E | changed calculation, explicit supersession of CALC-001 | material review MR-002 |
| F | conflicting observation/CF-001, operational disposition, task done, question answered | material reviews MR-003/MR-004; routine closure |
| G | bounded resume and task context | complete, no omissions |
| H | separate-process validation and handoff binding | valid |

Final synthetic state: revision 11, 13 records, 3 evidence references,
14 links, 1 resolved conflict. Final digest:
`0bfc95f965140880853c2c789ba9b6ffca1ba8d7dc04f3ad169dc72d25536f0c`.

The negative observation, superseded calculation, resolved conflict, both
competing hypotheses, conditions, method parameters and tolerance survived to
the final state and bounded context.

The material review approved the proposal's stated scope; it did not promote
P-001 to `verified`. The claim remains `supported` and reviewed.
Classification is operation/source-state impact based, not a claim that a
proposition is true.

## Evidence accuracy

All hashes, evidence locators, numerically stated lifetimes/CIs and the
reproduction command are synthetic fixture declarations. They are not
independently verified source data, and the calculation was not executed or
reproduced during the pilot. The five "reviews" are scripted local review
records with a synthetic reviewer name; they are not actual human reviews.
The conflict was operationally disposed as unresolved variability, not
scientifically resolved by new measurement.

The pilot did not complete a verified-promotion lifecycle. OBS-001 and P-001
are reviewed and `supported`; P-001 is not `verified`. The scripted review
approved the proposal scope only and did not imply scientific truth.

## Usability measurements (actual)

- CLI commands: 41 (A=1, B=3, C=7, D=5, E=4, F=17, G=4).
- Proposals: 5 routine, 5 material.
- Scripted explicit review records: 5 (not human identity verification).
- Failed/rejected operations: 1 (label-only verification attempt; rejected
  before commit).
- Authoritative state: 11,768 bytes.
- Default resume capsule: 4,699 bytes (about 60% smaller than full state).
- Explicit scientific resume: 11,642 bytes; task context: 11,638 bytes.
  These selected views deliberately include nearly all scientific records; byte
  reduction is not a token or billing claim.
- History/provenance storage: 112,938 bytes (10 history snapshots, 10
  provenance artifacts, plus proposal/review copies).
- Total scripted lifecycle wall time: 20,059 ms for 41 CLI invocations.
- Standalone CLI validation wall time: 345 ms.
- Manual intervention: 5 scripted material-review operations; no manual state edits.
  The workflow is CLI-heavy: validate, preview, review and apply are separate
  commands.

The main friction is repeated process startup and explicit review artifact
handling, not schema ambiguity.

## Scientific information recovery checklist

The task context was checked for:

- objective and both competing hypotheses;
- question and its answered status;
- observation conditions: 300 K, 470 nm, 1.0 uJ/cm2, 40% relative humidity,
  units ns, synthetic dry-air environment;
- method parameters: excitation 470 nm, fluence 1.0 uJ/cm2, temperature 300 K;
- calculation reproduction command and 0.1 ns tolerance;
- negative result OBS-002 and its contradictory evidence role;
- supporting evidence roles for OBS-001/P-001;
- operationally disposed conflict CF-001 with its explicit disposition text;
- task completion and superseded CALC-001 history;
- review event MR-001 and content binding for reviewed claims.

No essential condition, negative result, historical record or review binding
was silently omitted. `completeness` was `complete` and `omitted` was empty.

## Fault and recovery evidence

Focused suites: 35 read-only tests + 33 writer/pilot tests = 68 pass.
Focused writer tests use isolated synthetic projects and real filesystem
operations. Confirmed behavior:

- stale proposal/base rejected without overwrite;
- competing child writers: one commit, one lock/stale rejection;
- missing/foreign/conflicting history rejected;
- missing or modified committed provenance rejected;
- baseline declaration rejected after committed history;
- pre-commit failure preserves authoritative state and reuses a valid
  pre-commit snapshot;
- verified commit + cleanup failure reports warning, not rejection;
- unknown outcome + cleanup failure remains unknown and retains the lock;
- recovery marker blocks normal writes until explicit reconcile;
- unrelated temporary artifact is not removed by reconciliation;
- rename completion + readback is required before calling a commit verified;
- stale review after scientific content/evidence change is rejected;
- task `pending → in_progress → done` and question `open → answered` succeed.

## Preflight corrections (R3A)

- Rename completion is not equated with verified commit; afterRename failure
  must read back. Unknown outcomes retain a project/base/candidate-bound
  recovery marker, or retain the lock if the marker cannot be written.
  Reconciliation acquires the writer lock and removes only transaction-bound
  artifacts.
- History rejects future snapshots, baseline/snapshot disagreement, missing or
  modified committed proposal/review/provenance artifacts, and missing chain
  elements. Baseline declaration is serialized and only allowed before
  committed update history.
- Classification treats supported/verified promotion and
  supported/verified → contested/refuted as material; illegal transitions are
  `forbidden`.
- Review refresh records the actual review event and content binding
  (`reviewId`, `reviewedAt`). Task completion uses `done`.
- Provenance is created before the authoritative commit and remains traceable.

## Remaining limitations / real-pilot blockers

- Project-state module digest for this candidate:
  `93df38f6c8982ca988ac31ba5c0114a134f629b24a6203a6906aa9bef808894b`.
  The consultation implementationDigest remains
  `c7963e3b423d4adf9cea87aed11d92fa1c45394390c70ad3b3e0b9a334f0809b`.
- Real research writes remain HOLD pending authorization.
- Project disclosure is the export ceiling; higher-class local records are
  rejected rather than stored under a higher class.
- Reviewer name is not cryptographic identity.
- Windows directory fsync/power-loss durability is not proven; process-crash
  and injected-failure behavior are tested separately.
- No direct-edit import/reconciliation; no digest-repair command.
- No database, FTS/vector index, auto-injection, scheduler, runtime hook or
  distributed lock.
- CLI process startup dominates the measured lifecycle time for this small
  synthetic project.

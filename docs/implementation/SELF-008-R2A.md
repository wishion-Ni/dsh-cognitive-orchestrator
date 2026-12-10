# DCO SELF-008-R2A: read-only project-state MVP

Status: implementation candidate. Read-only validator, canonical digest,
bounded exporter and CLI only. No authoritative writer, runtime hook, profile,
policy, ledger, telemetry, or deployment change.

## What is implemented

| Component | Path |
|---|---|
| Final v1 schemas | `schemas/self008/project-state.schema.json`, `evidence-reference.schema.json`, `handoff.schema.json` |
| Strict JSON / UTF-8 / duplicate-key parser | `src/project-state/json.ts` |
| RFC 8785 JCS and SHA-256 digest | `src/project-state/jcs.ts` |
| Schema subset validator | `src/project-state/schema.ts` |
| Structural + semantic validator | `src/project-state/validator.ts` |
| Bounded read-only exporter | `src/project-state/exporter.ts` |
| Local CLI | `scripts/project-state.ts` |
| Skill (not installed) | `skills/dco-project-state/SKILL.md` |
| Valid synthetic fixture | `fixtures/project-state/valid/synthetic-project.json` |
| Focused tests | `tests/project-state.test.ts` |

## Schema and semantic contract

`project-state.json` is the only authoritative state. `PROJECT.md` and handoffs
are derived views. The state schema separates:

`kind`, `epistemicStatus`, `lifecycle`, `review` (status/kind/attestation),
`origin`, `scope`, `disclosure`, `conditions`, and typed top-level links.

Scientific content is immutable in this round. The update protocol is reserved
for R2B. The schema rejects unknown fields, including unknown `details` fields
per kind, and bounds method parameters to named scalar entries rather than an
open object.

Relationship authority lives in `links`; the draft fields `methodId`,
`dependsOn`, `answeredBy`, `testMethod`, and `prerequisite` were removed.
Allowed relations: supports, contradicts, constrains, derived_from, supersedes,
addresses, depends_on, reproduces, references, uses_method.

## Validator checks

The deterministic validator performs schema conformance plus:

- supported schema version, revision and timestamp sanity;
- duplicate IDs across records, evidence, links and conflicts;
- dangling references and invalid relation endpoints;
- supersession cardinality and cycles;
- task/next-action dependency cycles;
- invalid epistemic/lifecycle/review combinations;
- verified observation/calculation conditions and evidence;
- missing evidence for supported/verified records, unless a record-level
  derived_from chain or method exemption applies;
- review evidence references when `attestation: evidence_backed`;
- declared conflicts backed by a `contradicts` relation;
- canonical digest mismatch.

Error output is a stable code plus a JSON path and a short message. The
validator never repairs or rewrites the input. A schema-valid `review` object is
not independent proof of human identity; this round records review evidence as
workflow evidence only.

## Canonicalization and digest

Digest scope: the entire state object except the top-level `digest` field.
Canonicalization is RFC 8785 JCS (UTF-8, sorted UTF-16 keys, no insignificant
whitespace, ECMAScript number serialization). Duplicate keys, unpaired
surrogates, invalid UTF-8 and unsafe integer literals are rejected before
canonicalization. The fixture digest is
`93415c27eaa40eaa2f4843c80af5e87c4e4bbf68c3903cad1f60a4a183475efb`.
JCS test vectors in `tests/project-state.test.ts` cover key ordering, Unicode
keys and values, number serialization, `-0`, non-finite rejection and the
RFC input/output example with `1e+30`, `0.002` and `1e-27`.

## CLI

```text
node --no-warnings scripts/project-state.ts validate <state.json>
node --no-warnings scripts/project-state.ts verify-digest <state.json>
node --no-warnings scripts/project-state.ts export-resume <state.json> [--out <new-file>] [--max-bytes 16384] [--max-disclosure LEVEL] [--task-id ID]
node --no-warnings scripts/project-state.ts export-task <state.json> --record <id> [--record <id>] [--out <new-file>] [--max-bytes 32768]
node --no-warnings scripts/project-state.ts export-evidence <state.json> --evidence <id> [--out <new-file>] [--max-bytes 16384]
```

Commands are read-only. An export can write only an explicitly named new file;
an existing file or the authoritative state path is refused. No network,
credential, ledger, telemetry, or evidence-locator command is executed.

## Exporter

- Resume Core is a minimal default: objective, open questions, active
  hypotheses/claims, assumptions, decisions, pending/in-progress/blocked tasks,
  next actions, and `uses_method` / `depends_on` dependencies. Explicit
  `--record` selection adds task-relevant observations/calculations and their
  required methods; missing derivation dependencies are reported as omissions.
  Task Context includes the selected records and their dependencies. The
  16 KiB and 32 KiB defaults are measured on canonical UTF-8 output.
- Task Context includes the explicitly selected records and related open
  conflicts/evidence.
- Selected records preserve statement, kind, status, lifecycle, review
  status/kind/attestation, scope, conditions with units, kind-specific details,
  typed evidence roles, relations, and negative-result/refuted indicators.
  Superseded records are not presented as current. The R2A-R1 closure document
  records the full projection and validation fixes.
- Must-read content that does not fit fails with `CONTEXT_BUDGET_EXCEEDED`;
  there is no arbitrary string truncation. Optional evidence omissions are
  recorded in `omitted` and set `completeness: "bounded"`.
- Disclosure is checked across project metadata, records, conflicts, evidence
  locators, and evidence IDs. A restricted evidence reference is removed from
  record views and reported as a category `disclosure` omission, without
  emitting its ID. A required record/conflict above the export class fails.
- `stateRef` binds the source revision and digest. Handoff `permissions` has
  `grants: false`; it is descriptive only.
- A `state_delta` is a change manifest: it requires base/target and cannot be
  used as a complete resume state without the base.

## Fixtures and tests

The valid fixture is synthetic and not a scientific result. It includes units,
conditions, a negative result, a refuted explanation, an open conflict, a
superseded calculation, a missing/unknown integrity reference, and review
status. Invalid cases are deterministic mutations of that fixture (unknown
field, duplicate ID, dangling link, missing conditions, missing evidence,
unsupported verification, digest mismatch, supersession cycle, dependency
cycle, disclosure block, budget overflow). Tests execute the validator,
exporter and CLI; they do not only inspect documentation. The focused test
file currently contains 35 executing tests, including RFC 8785 vectors, CLI
read-only/overwrite checks, disclosure and budget failures.

## R2B follow-on

R2B now implements the controlled writer and proposal flow in
`SELF-008-R2B.md`. R2A's read-only validator/exporter remains the baseline.
Still out of scope: automatic delta apply, runtime hooks or automatic
injection, summarization, database/FTS/vector indexing, Skill installation
into the live profile, cross-provider handoff automation, and a generalized
merge engine.

## implementationDigest impact

These files are not in `src/consult/code-integrity.ts` and no production
bundle, Skill junction, profile, policy, or telemetry path is changed. The
SELF-007 production implementationDigest remains
`c7963e3b423d4adf9cea87aed11d92fa1c45394390c70ad3b3e0b9a334f0809b` in the
reviewed worktree. This worktree's new files do not become production authority
until a separate reviewed deployment.

Reproducibility caveat: a fresh checkout under `core.autocrlf=true` can check
out `skills/dco-cooperative/SKILL.md` as CRLF, which changes the digest to
`10fdafc44fef8c7ece5e3f46c9d06bbfe87de49b0d786cca3e83ebea5a15d891` purely from
line endings. The reviewed worktree keeps the accepted LF content and computes
`c7963e3b…0809b`; do not deploy from a CRLF-normalized checkout without
re-verifying the digest.

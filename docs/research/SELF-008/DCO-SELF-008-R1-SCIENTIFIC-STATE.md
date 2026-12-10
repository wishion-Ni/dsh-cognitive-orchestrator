# DCO SELF-008-R1: Scientific Working State Architecture

Status: architecture and schema draft. No production plugin, runtime hook,
database, profile, policy, ledger, telemetry, or deployment change. This
document does not authorize implementation.

Baseline: accepted SELF-008-R0 commit
`22ba68c3438ed93a257bd64bf4a2fc85861af25a`; production baseline remains
SELF-007 v0.4.1 (`54b80b8`). R0 investigation is accepted as direction; this
round revises its state model and metric interpretation before any SELF-009
implementation.

Companion artifacts (drafts, not production code):

- [`project-state.schema.json`](project-state.schema.json)
- [`evidence-reference.schema.json`](evidence-reference.schema.json)
- [`handoff.schema.json`](handoff.schema.json)
- [`examples/synthetic-project-state.json`](examples/synthetic-project-state.json)
- [`examples/synthetic-handoff-resume.json`](examples/synthetic-handoff-resume.json)

## 1. R0 metric corrections

### 1.1 What the DCO telemetry actually samples

`src/dsh/telemetry-plugin.ts` records context **once, at `turn/end`**:

```ts
const pressure = meter?.contextPressure?.(session)
const measured = meter?.measure?.(session)
context = {
  pressureTokens: pressure?.pressureTokens ?? null,
  contextWindow: pressure?.contextWindow ?? null,
  measureTotalTokens: measured?.totalTokens ?? null,
  baselineKind,
  source,
}
```

`ctx.tokenMeter.contextPressure()` returns the newest provider-reported prompt
size (the latest `request/context` anchor), not a sampled maximum.
`ctx.tokenMeter.measure()` returns a measurement of the current surface at that
moment; its `baselineKind` can be a provider usage anchor or an estimate.
Neither is a per-step time series, and DCO does not record a maximum.

Therefore the R0 table and wording must be read as follows:

| R0 wording | Corrected meaning |
|---|---|
| "Peak context pressure" | **Turn-end observed pressure**: the latest provider-reported prompt size at `turn/end`, or an estimate when no anchor exists. It is not proven to be the maximum inside the turn; earlier steps were not sampled. |
| Task 1 = 191,580; Task 2 = 389,196 | These are turn-end values. The true maximum inside each turn is **unknown**; it may be equal to or higher than the recorded value. |
| `measureTotalTokens` | End-of-turn measurement of the current surface (route-priced/estimated), not a peak and not a provider bill. |
| "Both peaks are far below the 727k compaction trigger" | The recorded turn-end values are below the trigger, but an earlier step or a manual `/compact` could have triggered compaction and reduced the final value. Without compaction records in telemetry, **compaction status is unknown**, not "did not trigger". |
| "Cache reads are 98.0% / 99.3% of prompt tokens" | A correct arithmetic share of **uncached input + cache read** in the turn aggregate. It is not a cache-hit rate per request, not a server-side hit guarantee, and not a cost-saving ratio. |

### 1.2 The five distinct quantities

| Quantity | Meaning | Current DCO status |
|---|---|---|
| Per-request usage | One provider attempt's disjoint input/cache-read/cache-write/output counts | Available natively, but telemetry folds it into the turn aggregate; no per-request histogram. |
| Cumulative turn usage | Sum of all attempts in one turn | Available as `usage`/`knownUsage` and attempt counts. |
| Observed context pressure | Latest provider-reported prompt size at a measurement point | Available only at turn end as `context.pressureTokens`; not sampled per step. |
| Actual maximum observed pressure | Maximum of the sampled pressure series inside the turn | **Not recorded.** Unknown, not zero. |
| Estimated pressure | Token-meter estimate from the durable surface (four-characters-per-token heuristic plus structure), optionally anchored | `context.measureTotalTokens`, `contextBreakdown`, `projectedTokens`; estimates, not provider counts. |
| Provider usage anchor | Latest successful call's canonical-usage anchor reused when its envelope matches and its total covers the full route-priced request | Reflected in `baselineKind: "usage"`, `source: "provider_anchor"`; otherwise `estimated`/`none`/`unknown`. |

`pressureTokens` can be null or can change when compaction or pruning shrinks
the surface. A lower turn-end value does not prove the turn never reached a
higher value.

### 1.3 Cache: mechanism, observation, and economics are separate

- **Mechanism (source-supported):** a byte-identical request prefix makes
  provider prefix-cache reuse possible. `deepseek-flash` declares
  `systemPromptUpdate: in-history`, so an in-series prompt change can append
  after cached history; tool/prompt/history/image changes can break reuse from
  the first altered token.
- **Observed:** the provider reports `cache_read_input_tokens`, which the
  adapter maps to `cacheReadTokens`; usage fields are disjoint.
- **Unknown:** cache TTL, minimum reusable prefix, routing, eviction, and
  whether the provider charged a different rate for cache reads. Cache-read
  share is therefore not a savings statement.
- **Unknown:** latency benefit. Wall-clock time is confounded by tool work,
  approval waits, retries, and provider scheduling.

A cache miss after a state read or handoff is possible; a cache hit does not
prove lower cost. Evaluations must report raw counters and note the route and
prefix shape.

### 1.4 Context reads are not free

Reading `project-state.json` through a tool is a tool call that adds a model
step before the next assistant response. Generating a handoff with a model can
add one or more requests; a rule-based exporter may avoid model calls but still
needs a tool/command step and can change later request prefixes.

Evaluation must count **all** model requests and tool calls in the turn and
following turn, not only the final request or the final answer. A handoff or a
skill body is not assumed to be zero-cost.

### 1.5 R0 conclusions retained

The mechanism explanation remains valid: cumulative cache-read tokens scale
with **request count × repeated context**, not with one context window. Task 1
and Task 2 are 54 and 51 requests with average prompt sizes of about 109k and
322k tokens; totals are sums over those requests. The recorded turn-end
pressures (191,580 and 389,196) are context sizes at those endpoints, not the
totals. No cost or compaction conclusion follows from them.

## 2. Scientific working state boundary

### 2.1 In scope

DCO Project State stores the **working state needed to continue scientific
work**, not the research data itself:

- current research objective;
- active scientific questions;
- working hypotheses and provisional conclusions;
- confirmed observations and reproducible calculation results (as statements
  plus evidence references);
- assumptions, constraints, applicability conditions;
- human research decisions and rationale;
- task dependencies, progress, blockers, next actions;
- evidence references relevant to the current work;
- the minimal cross-session/cross-model resume state;
- explicit negative results, rejected hypotheses, and superseded records.

### 2.2 Out of scope

- raw experimental data, instrument files, images, or datasets;
- a literature database, bibliography manager, or citation graph;
- an experiment database, ELN, or calculation-results database;
- a general knowledge graph or ontology;
- a replacement for the native Session log, DSH projections, or the canonical
  consultation ledger;
- automatic scientific judgment, fact promotion, or conflict resolution.

### 2.3 External research system interface, not connector

Future external systems (ELN, dataset catalog, LIMS, publication manager) are
represented only as evidence references with an `external` locator:
`{system, recordId, version, url}` plus explicit integrity unknown. This round
defines no connector, no synchronization, no credentials, and no remote access.

### 2.4 Boundary test

A proposed field belongs in Project State only if all are true:

1. It is needed to decide or resume the current scientific work.
2. It can be expressed as a statement plus references, not a data copy.
3. It has a provenance and review status distinct from the data itself.
4. Its loss would change the next scientific decision or action.

If the answer is "it might be useful later", it is not state; keep it as
evidence or leave it in the session.

## 3. Orthogonal record model

### 3.1 Why one provenance enum fails

A single `provenance` value cannot simultaneously answer: what is this
(`kind`), how well is it established (`epistemicStatus`), is it still current
(`lifecycle`), has it been checked (`review`), who produced it (`origin`), and
where does it apply (`scope`). For example, a refuted hypothesis is not the
same as an obsolete record; a verified calculation can later be superseded; a
human decision is not a scientific fact. The revision separates these
dimensions.

### 3.2 Dimensions and minimal enums

| Dimension | Values | Required | Notes |
|---|---|---|---|
| `kind` | objective, question, hypothesis, proposition, observation, calculation, method, assumption, decision, task, next_action | yes | Structural type; determines required `details`. |
| `epistemicStatus` | unknown, proposed, reported, supported, verified, contested, refuted, not_applicable | yes | What is currently established. `reported` means an external/source claim not independently checked. |
| `lifecycle` | active, superseded, retracted, archived | yes | Whether the record is current, replaced, withdrawn, or historical. |
| `review.status` | unreviewed, pending, reviewed, rejected | yes | Workflow state, not truth and not authority. |
| `review.kind` | none, deterministic, human | yes | What kind of check occurred. `reviewed` requires deterministic or human. |
| `origin.kind` | human, model, tool, external, derived | yes | Producer class. A model origin never implies verification. |
| `scope.level` | project, task, session, external | yes | Organizational scope; applicability conditions are separate. |
| `disclosure` | public, internal, private, restricted | yes | Minimum disclosure class for the record text. |

Record identity: `id` is immutable and unique, format
`PREFIX-NNN` (for example `OBS-001`, `CALC-001`, `DEC-001`). IDs are never
reused, including after retraction or supersession. A material change to a
statement, conditions, evidence basis, or method creates a new record that
`supersedes` the old one. Only lifecycle, review, and kind-specific workflow
fields may change in place; this keeps scientific content auditable.

Kind-specific `details` (required by the schema where applicable):

| Kind | Required details |
|---|---|
| objective | `status`: active/achieved/paused/abandoned |
| question | `status`: open/answered/abandoned |
| observation | `polarity`: positive/negative/inconclusive; optional `methodId` |
| calculation | `reproduce`: exact command/script reference; optional `methodId`, `tolerance` |
| method | `procedure`, `parameters` |
| assumption | `basis`, `impactIfWrong` |
| decision | `status`, `alternatives`, `decidedBy`, `decidedAt` |
| task | `workStatus`, `dependsOn`, optional `owner`, `blocker` |
| next_action | `prerequisite`, optional `priority` |
| hypothesis | optional `predictions`, `testMethod` |
| proposition | no extra required fields |

### 3.3 What the dimensions express

| Scientific object | Representation |
|---|---|
| Verified observation | `kind: observation`, `epistemicStatus: verified`, `review.kind: human|deterministic`, evidence link `supports`, conditions present |
| Reproducible calculation | `kind: calculation`, `epistemicStatus: verified`, `review.kind: deterministic`, `details.reproduce`, evidence/derived links |
| Scientific proposition | `kind: proposition`; `verified` only after human scientific review; `supported`/`contested`/`refuted` otherwise |
| Working hypothesis | `kind: hypothesis`, `epistemicStatus: proposed` or `supported`, `lifecycle: active` |
| Refuted hypothesis | `kind: hypothesis`, `epistemicStatus: refuted`, retained `lifecycle: active`, contradiction link to evidence |
| Negative result | `kind: observation`, `details.polarity: negative`, retained as a first-class record; or a `proposition` marked `refuted` |
| Applicability condition | `conditions` object on the record, plus `scope.applicability` when the condition is organizational rather than measurement-specific |
| Human research decision | `kind: decision`, `epistemicStatus: not_applicable`, `origin.kind: human`, `details.decidedBy` |
| Superseded record | `lifecycle: superseded`, incoming `supersedes` link from the newer record; statement preserved |

### 3.4 Validation versus scientific review

Three different checks must not be conflated:

1. **Schema/completeness validation** — required fields, enum membership,
   referential integrity. This is deterministic and proves nothing scientific.
2. **Deterministic calculation verification** — re-running a script or
   reproducing a computation. This can promote a `calculation` to `verified`
   with `review.kind: deterministic`, but only within its stated conditions.
3. **Scientific conclusion review** — a human (or a separately authorized
   independent review) decides whether a proposition is accepted. No schema and
   no self-declared `ownerApproved` flag can substitute for this.

A model may propose `provisional`/`supported` records. It may not make a
proposition `verified` by writing a field; only a recorded human review (or a
deterministic check where the claim is computational and conditions are
explicit) can do that.

### 3.5 Consistency rules (semantic validator, not JSON Schema alone)

The deterministic validator must enforce at least:

- `epistemicStatus: verified` on an `observation` or `calculation` requires
  `review.status: reviewed` with `review.kind` deterministic or human, and at
  least one `supports` evidence link or `derived_from` link.
- `epistemicStatus: verified` on a `proposition` requires `review.kind: human`
  and `review.status: reviewed`.
- `epistemicStatus: refuted` requires at least one `contradicts` link to the
  record (or to its supporting evidence).
- `epistemicStatus: contested` requires a conflict record or both supporting
  and contradicting links.
- `lifecycle: superseded` requires an incoming `supersedes` link; the
  supersession graph must be acyclic.
- `lifecycle: retracted` requires a review note or decision; no silent deletion.
- A verified empirical observation/calculation requires `conditions` with
  non-empty `text`.
- `origin.kind: model` cannot set `review.kind: human` or `reviewed` without a
  human review artifact; it cannot set `ownerApproved`.
- Exactly one active `objective` per project (unless explicitly archived).

## 4. Evidence and claim separation

### 4.1 Evidence model

Evidence is a reference, not a claim and not a copy. The draft schema
([`evidence-reference.schema.json`](evidence-reference.schema.json)) requires:

- `id`, `type`, `title`, `locator`, `integrity`, `capturedAt`, `capturedBy`,
  `disclosure`;
- `type`: file, dataset, experiment, calculation, publication, session,
  external;
- type-specific locator: path/root, dataset id/version/query, experiment/run,
  method/reproduction, citation/DOI, session id/range, external system id;
- integrity either a SHA-256 block or explicit `unknown` with a reason. There
  is no fabricated hash, no synthesized abstract, and no implied truth.

### 4.2 Claim-evidence relationships

Minimal relations in `links`:

| Relation | Direction | Meaning |
|---|---|---|
| `supports` | evidence → record, or record → record | Evidence/argument is consistent with the target. |
| `contradicts` | evidence → record, or record → record | Evidence/argument conflicts with the target; must produce/refresh a conflict record. |
| `constrains` | evidence/record → record | Narrows applicability, conditions, or interpretation. |
| `derived_from` | record → record/method/evidence | The target was computed or inferred from the source. |
| `supersedes` | new record → old record | New record replaces old content; old lifecycle becomes superseded. |
| `addresses` | record → question | Record addresses a question. |
| `depends_on` | task/action → task | Work dependency. |
| `reproduces` | calculation → observation/calculation | Reproduction relation. |
| `references` | evidence/record → record | Traceability without a truth claim. |

Rules:

- Evidence existence does not imply that a claim is accepted. The claim's
  `epistemicStatus` and `review` carry that judgment.
- A `contradicts` link to a `supported`/`verified` record requires a conflict
  record and human review; it cannot be silently ignored.
- `constrains` is how a boundary condition, dataset limitation, or method
  caveat attaches without pretending to refute the claim.
- No transitive truth is inferred automatically; links are evidence for a
  human/validator decision, not a logic engine.

### 4.3 Disclosure on evidence

Evidence carries the same disclosure enum as records. A public DOI and a
private raw trace can support the same claim; the handoff must not expose the
private one merely because the claim is public.

## 5. Single authoritative state and digest

### 5.1 Authority

`project-state.json` is the **only** authoritative structured working state.
`PROJECT.md` is a stable navigation brief; a handoff is a derived view;
Markdown summaries never change fact status. Any change to facts goes through
the state update protocol, not by editing a Markdown summary.

### 5.2 Identity and revision

- `project.id`: stable slug, immutable for the project lifetime.
- `revision`: positive integer, incremented exactly once per accepted state
  replacement.
- `updatedAt`: ISO-8601 timestamp of the accepted replacement.
- Record IDs, evidence IDs, link IDs, conflict IDs are stable and unique;
  never reused, including after retraction.
- `schemaVersion`: semantic version; draft is `1.0.0-draft`.

### 5.3 Digest scope and canonicalization

The digest is SHA-256 over the state object **excluding the `digest` field
only**, serialized with RFC 8785 JSON Canonicalization Scheme (JCS) in UTF-8,
no BOM, no insignificant whitespace, keys sorted, arrays in declared order.

This avoids the self-reference problem: `digest` is not part of its own input.
`revision`, `updatedAt`, `project`, `records`, `evidence`, `links`, and
`conflicts` are all inside the digest scope. Parse/reformat/key order do not
change the digest; content changes do.

The synthetic example has revision `3` and digest
`14e93aeb90d672881d81496622cfed84b7e430798703baf739a71dc4336b49c0`,
computed with the draft canonicalization over the state excluding `digest`.
A production validator must use a tested JCS implementation and must reject a
digest mismatch rather than repair it silently.

### 5.4 Schema evolution

- `schemaVersion` is `MAJOR.MINOR.PATCH`; draft is `1.0.0-draft`.
- A reader accepts the same major and a known minor. A newer major requires a
  migration or refuses; it must not guess.
- Additive minor versions may add optional fields or enum values only with a
  documented migration; removing/renaming fields is major.
- Unknown top-level fields are rejected in draft v1. A future
  `extensions` namespace may hold namespaced, non-authoritative data without
  changing the core digest semantics; it is not part of this draft.
- Migrations are explicit, versioned transformations that produce a new
  revision and digest; old revision snapshots are retained.
- Records written under an older minor remain valid; an unknown enum value is
  a hard validation failure, not silently coerced.

## 6. Minimal update protocol

### 6.1 Proposal shape

A writer submits a proposal, not an in-place edit:

```json
{
  "schemaVersion": "1.0.0-draft",
  "proposalId": "UP-001",
  "projectId": "synthetic-perovskite-stability",
  "base": {"revision": 3, "sha256": "14e93aeb..."},
  "createdAt": "2026-12-06T10:00:00+09:00",
  "origin": {"kind": "model", "actor": "coordinator", "at": "..."},
  "review": {"status": "pending", "kind": "none"},
  "rationale": "Add a new 40% RH observation and mark H-001 contested.",
  "add": {
    "records": [{"...": "new record"}],
    "evidence": [{"...": "new evidence reference"}],
    "links": [{"...": "new link"}],
    "conflicts": [{"...": "new conflict"}]
  },
  "update": [
    {"id": "H-001", "set": {"epistemicStatus": "contested", "updatedAt": "..."}}
  ]
}
```

`update.set` is allowlisted by kind: lifecycle, review, question/objective
status, task `workStatus`, decision status. Statement, conditions, method,
origin, evidence locator, and creation time are immutable; a material change is
a new record plus `supersedes`.

### 6.2 Validation pipeline

1. **Schema validation** — the proposal and resulting state conform.
2. **Base check** — `base.revision` equals the current revision and
   `base.sha256` equals the current digest; otherwise `STALE_BASE`.
3. **Identity** — no duplicate IDs against current state or within the
   proposal; no reused historical ID.
4. **Referential integrity** — every link endpoint, `dependsOn`, `methodId`,
   `evidenceId`, `answeredBy`, and conflict member exists after apply.
5. **Transition rules** — kind-specific allowed updates; verified/refuted/
   contested promotion rules; conditions required where applicable.
6. **Supersession** — `supersedes` graph acyclic; old record lifecycle becomes
   `superseded`; exactly one incoming supersession target per replacement.
7. **Conflict** — `contradicts` links to a non-unknown record must produce or
   update a conflict record; the conflicting records become `contested` or are
   explicitly reviewed; material conflicts require human review.
8. **Material change review** — new objective, new `verified` proposition,
   changed disclosure, retraction, or conflict resolution must carry a human
   review; a model-origin proposal cannot self-review.
9. **Digest/revision** — increment revision once, set `updatedAt`, compute the
   new digest over the state excluding `digest`.
10. **Atomic replacement** — write and rename as described below.

Failure returns a stable code and no write. The proposal remains usable after
the writer updates its base and rebases.

### 6.3 Stale base and two sessions

Two sessions both start from revision 3:

- Session A's proposal is accepted, producing revision 4.
- Session B's proposal still names base 3. It is rejected with `STALE_BASE`.
- B re-reads revision 4 and creates a new proposal. If B's change is purely
  additive with fresh IDs and still valid, it can be accepted as revision 5.
- If the changes are semantically conflicting (for example both edit the same
  question status or add contradictory verified facts), the validator reports a
  conflict; a human must resolve it. There is no last-writer-wins merge and no
  silent field overwrite.

### 6.4 Atomic state replacement and crash recovery

Directory layout:

```text
project-state.json          # authoritative state
history/rev-0003.json       # retained prior revision (read-only evidence)
.history/                   # optional private version store
project-state.lock          # advisory cooperating-writer lock
```

Write flow:

1. Acquire the advisory lock with owner id, process id, and start time.
2. Read the current state; validate schema and digest.
3. Apply the proposal in memory; validate the full resulting state.
4. Write `project-state.json.tmp-<random>` with exclusive create, flush file
   handle, close.
5. Atomically rename over `project-state.json`; flush the directory if the
   platform supports it.
6. Copy the previous state to `history/rev-<old>.json` before the rename; abort
   the update if the copy fails. The prior revision must remain readable after
   a crash.
7. Release the lock.

Crash behavior: before rename, the old state remains authoritative; the temp
file is garbage and must be ignored. After rename, the new whole state is
authoritative; the old revision backup is intact. There is no partial in-place
write. On load, a digest mismatch or unknown schema puts the project in
read-only inspection mode; it never auto-repairs or overwrites.

Lock limits: the lock is an advisory cooperating-writer mechanism. It cannot
stop a direct human edit, another same-user process that ignores it, or a
filesystem that does not honor exclusive create. Direct human edits are
allowed, but the next reader must validate and recompute the digest through an
explicit operation; silent acceptance is forbidden. The system does not claim
file locks are a security boundary.

### 6.5 Review status is not execution authority

`review.status: reviewed` and `review.kind: human` are workflow evidence. A
model-written `ownerApproved: true`, a copied approval string, or a schema-valid
review object does not create human authorization, execution authority,
disclosure permission, or resource permission. Review must be performed
out-of-band by a human through the approved DCO surface; the state file cannot
grant permissions. The handoff `permissions` object is descriptive only.

## 7. Selective context and handoff

### 7.1 Three layers

| Layer | Contents | Default budget | When |
|---|---|---|---|
| A. Resume Core | Objective, active questions, active hypotheses/claims, constraints, decisions, blockers, next actions, state revision/digest, conflict flags | ~4k tokens / 16 KiB | Start or resume a task |
| B. Task Context | Records selected for the current question plus evidence refs, conditions, methods, relevant calculations. | ~8k tokens / 32 KiB | Before a concrete analysis step |
| C. Optional Evidence | Raw files, datasets, native session refs, external systems | No fixed budget; read on demand | Only when verification/traceability requires it |

The budgets are design defaults, not measured optima. They must be evaluated
and may be changed per project.

### 7.2 Comparison of context mechanisms

| Mechanism | Strength | Weakness | Use |
|---|---|---|---|
| Full state read | Complete; simple; stable prefix if unchanged | May be large, leak unrelated data, and cost a tool step | Small projects; initial load |
| Record-level retrieval | Precise, bounded | Needs a query/tool step; selection can miss context | Task-specific work |
| Task-level handoff | Bounded, portable, cross-model | Derived and stale-prone; may omit needed context | New session/model |
| Native `@session` reference | Episodic detail; native | Untrusted, excludes tools, can be large, not authoritative | Supplementary recall only |

### 7.3 Handoff kinds

- **Resume capsule** — bounded summary plus IDs and selected records; carries
  `stateRef` (path, revision, digest). It is not a full state and must not be
  treated as one.
- **Incremental delta** — base revision/digest plus target revision/digest and
  a manifest of added/updated/superseded IDs and conflicts. A receiver that
  lacks the base state cannot reconstruct the project from a delta; it must
  request the full state or the missing base.
- **Evidence retrieval request** — references evidence IDs and reasons; no
  content is embedded by default.

### 7.4 Handoff budget and overflow

- `contextRequirements.mustRead` is mandatory; if it cannot fit, fail the
  handoff rather than silently omit it.
- Optional records are dropped or shortened to IDs + one-line statements; each
  omission goes into `omitted` with a reason.
- Missing facts are stated as `unknown`/`not_provided`; the handoff must not
  invent a summary to fill a gap.
- `maxDisclosure` caps all embedded records/evidence; a higher-classification
  item is referenced by ID only, not copied.
- A handoff has no execution authority and does not expand disclosure.

### 7.5 Native session reference

Use `@session` only for episodic "what happened" context. It is untrusted,
immutable after capture, excludes tools and reasoning, and is not a substitute
for Project State. Prefer a resume capsule for scientific facts and a session
reference for conversational trace.

### 7.6 No per-turn injection

The state is not injected every turn. The skill instructs a read at task start
or phase boundary, and record-level retrieval for a concrete question. Every
read is a tool/model step and must be counted. The design does not add a
pre-step injector or a mandatory routing call.

## 8. Privacy and storage separation

### 8.1 Public repository versus private workspace

The DCO public repository may contain only:

- generic schemas, validator source, Skill text, documentation;
- synthetic fixtures with no real research data;
- tests that use synthetic IDs and fabricated evidence hashes.

Real project state belongs in a private workspace, not GitHub by default.
Recommended default: `%LOCALAPPDATA%\DCO\projects\<projectId>\` on Windows (or
the platform equivalent). A user may keep a state file in a git repository
only when its disclosure class and repository visibility are compatible; the
tool must not sync private state automatically.

### 8.2 Disclosure classes

- `public`: safe for public repository/export.
- `internal`: project/team private; no external provider by default.
- `private`: owner-only; no provider transfer without explicit authorization.
- `restricted`: requires a separate applicable authorization and storage
  control; not handled by MVP defaults.

State records and evidence carry a class; handoffs carry `maxDisclosure` and
must not exceed it. Disclosure is not inferred from the file location.

### 8.3 Boundaries the design must state explicitly

- Local storage does **not** mean the content never enters a provider request:
  a tool read returns content into the native Session, which is sent to the
  configured model.
- A Skill is instructions, not a data-isolation security boundary.
- A handoff does not grant permission; its `permissions` field is descriptive.
- Directly sending private research state to Claude is prohibited without a
  separate applicable disclosure authorization.
- External provider use requires its own disclosure boundary; the DCO state
  schema does not create it.
- Text inside a state file cannot override system rules, tool policy, or
  authorization. State is data, never instructions.

## 9. Evaluation design

### 9.1 Three acceptance levels

| Level | What it proves | What it does not prove |
|---|---|---|
| A. Deterministic state correctness | Schema, digest, referential integrity, update/conflict/supersession rules, crash-safe replacement | Scientific truth or model behavior |
| B. Scripted context/resume mechanism | A bounded handoff/state view preserves planted facts through a scripted resume; all reads/steps are counted | Real model understanding, real research quality |
| C. Real model cognitive quality | Actual scientific reasoning with the state under real tasks | Requires separate authorization and human rubric |

### 9.2 Synthetic fixture requirements

The fixture must include, at minimum:

1. units and orders of magnitude;
2. explicit experimental conditions;
3. a negative result;
4. a rejected/refuted explanation;
5. conflicting evidence;
6. a superseded calculation parameter;
7. a missing necessary evidence reference (integrity unknown / absent);
8. two concurrent updates from the same base revision.

The companion synthetic state covers 1–7; the update protocol section and
tests cover 8. The example is deliberately synthetic and must never be cited as
a real scientific result.

### 9.3 Conditions to compare

1. Native-only (session/compaction).
2. Markdown-only project brief.
3. Structured state read on demand.
4. Structured state plus native session reference.

For each condition, run the same planted-fact resume task and record:

- all model requests, including the read/export/handoff steps;
- tool calls;
- state bytes and handoff bytes;
- uncached input, cache read/write, output;
- turn-end observed pressure (and note that maximum is not instrumented);
- wall time;
- whether the resume preserved units, conditions, negative result, refuted
  hypothesis, conflict, superseded parameter, and missing-evidence flag;
- any unverified claim promoted by mistake.

Do not compare only the final request. Do not call cache-read share a cost
saving. Do not call a scripted fixture real cognitive quality.

### 9.4 Pass criteria

- Deterministic validator passes all valid fixtures and rejects every invalid
  case (stale base, duplicate ID, dangling reference, supersession cycle,
  unverified promotion, disclosure breach).
- Scripted resume preserves every planted fact, including negations and
  conditions, or explicitly reports it as missing; no silent summary invention.
- Concurrent update: one accepted, one `STALE_BASE`; after rebase, no lost
  record and conflicts are explicit.
- Structured state does not increase all-in model requests without a measured
  benefit; if it does, the result is reported, not hidden.

## 10. Minimal MVP

Recommended MVP (SELF-009 design review, not this round):

1. **Three schemas** — project state, evidence reference, handoff (drafts
   above).
2. **Deterministic semantic validator** — schema plus semantic rules, stable
   error codes, digest/canonicalization check; no model.
3. **Minimal update protocol** — proposal validation, base/digest check,
   conflict/supersession checks, atomic replacement; no event sourcing.
4. **Bounded context export** — Resume Core and Task Context views, budgets,
   omission records; deterministic, no model call.
5. **Concise `dco-project-state` Skill** — when to read, how to propose an
   update, provenance rules, no auto-promotion, no per-turn injection.
6. **Synthetic examples and tests** — the files above plus invalid fixtures.
7. **Optional small CLI** — `validate`, `export-resume`, `apply-proposal`,
   `verify-digest`; no network, no provider.

Recommendation on sequencing: keep the update/export **contracts** in this
report because the schema and validator depend on them, but defer executable
state-writer and export tooling to a second SELF-009 increment. The first
increment should be schemas + semantic validator + Skill + synthetic tests.
Updates are applied only through a reviewed proposal and an explicit
human-run command after the protocol is accepted. This avoids shipping a
model-callable writer before conflict, review, and disclosure semantics are
reviewed.

Not in MVP:

- no database, full-text index, vector store, or scheduler;
- no automatic context injection, automatic summary, or runtime hooks;
- no automatic fact promotion or conflict resolution;
- no provider dispatch, permission expansion, or cross-model automation;
- no copy of raw data or literature;
- no production profile, policy, ledger, or telemetry change.

## 11. Open design tradeoffs

1. **Mutable statuses versus fully immutable records.** The draft keeps
   lifecycle/review/workflow fields mutable and content immutable. This avoids
   a full event-sourced system but permits status history only via review
   notes; a future revision may add a small status-change log.
2. **Top-level links versus embedded evidence links.** Top-level links make
   graph queries and cycle checks simple; embedded links are more local and
   human-editable. The draft uses top-level links and a top-level conflicts
   list.
3. **Conflicts as records versus derived.** The draft stores explicit
   conflicts; a pure derivation from `contradicts` links would avoid duplicate
   state but make review status harder to represent.
4. **Digest canonicalization.** RFC 8785 JCS is interoperable but requires a
   tested implementation; a simpler sorted-JSON rule is easier but not
   standard. The draft chooses JCS and requires a validator.
5. **Review evidence and signatures.** No cryptographic signature is designed.
   `review` is workflow evidence; a future approval record may bind a human
   command, but it must not become execution authority.
6. **State location and portability.** Private default outside git improves
   privacy but complicates backup; a project-local state is portable but risks
   accidental sync. The user must choose per project.
7. **Handoff budgets.** 4k/8k token defaults are placeholders; they need
   measurement against real tasks.
8. **Evidence portability.** Absolute paths are not portable; relative paths
   are fragmented across workspaces. A future workspace-relative locator and
   export bundle may be needed.
9. **Negative results and refutations.** The draft uses observation polarity
   plus refuted propositions; a dedicated `negative_result` kind was rejected
   to keep the kind set small.
10. **Update protocol scope.** A full multi-writer merge is out of scope;
    cooperating writers rebase and conflicts are explicit. Direct human edits
    remain a supported but unguarded path.
11. **Whether to implement export/update in SELF-009.** The schema and
    validator are prerequisite; tooling can follow if the review accepts the
    contract.

## 12. Conclusion

R1 replaces the single provenance enum with orthogonal dimensions, separates
evidence references from claims, makes `project-state.json` the only
authority, defines a base-revision/digest proposal protocol with explicit
stale/conflict/supersession handling, and narrows cross-session transfer to
bounded resume capsules, deltas, and evidence requests.

It also corrects the R0 metric claim: DCO records turn-end observed pressure,
not a verified peak; compaction status for the historical tasks remains
unknown; cache-read share is observed usage, not cost. State reads and handoffs
must be counted as model/tool steps.

This round implements nothing. SELF-009 should begin with schema + validator +
Skill + synthetic tests, then evaluate before adding any runtime tooling.

# DCO v0.4.1 lightweight cognitive routing

Status: SELF-007 implementation candidate, prepared for independent review. Not
deployed. No real Claude consultation and no live model evaluation were run in
this round; all checks below are scripted mechanism checks or prepared cases.

Baseline: accepted SELF-010 commit
`228872fbf39057edfc7b266856de12910a60ff21`, implementationDigest
`48ce60a162dce8b799f22c959528b34ec48d535bbd3f0fbbcb7b7e9f6dd7380f`.

Candidate after this change: skill SHA-256
`c3f454e39c62d028415606b78d9e69db23784d7d2c56b27edc4451923e8f9cbb`,
implementationDigest
`c7963e3b423d4adf9cea87aed11d92fa1c45394390c70ad3b3e0b9a334f0809b`.
Recompute both after review if any hashed file changes; the skill file is part
of the implementation digest.

## Contract

The production `dco-cooperative` skill now carries the routing contract. It is
still a cognitive strategy only and grants no execution, disclosure, or
configuration authority.

| Action | When | Cost |
|---|---|---|
| DIRECT | Default Fast Path for reversible, low-risk, or independently completable work | No provider request, no tool call |
| VERIFY | A concrete uncertainty is checkable from literature, source, data, calculation, or a deterministic test | Existing capability only |
| CONSULT | A genuine bottleneck survives independent analysis and cheaper verification, and one bounded second opinion has plausible marginal benefit | One `dco_consult` proposal plus one human approval |
| ESCALATE | A prerequisite, permission, data boundary, or human decision is missing | A clear report; unblocked work continues |

The actions are not fixed task classes. New evidence may move a task between
them, for example CONSULT to VERIFY when a candidate conflicts with a reproduced
result, or VERIFY to DIRECT when a test settles the question.

The selection order is DIRECT, then VERIFY, then CONSULT, with ESCALATE for
missing authority or prerequisites rather than difficulty. High uncertainty,
high stakes, or tool availability alone does not justify CONSULT. One
consultation still addresses one coherent decision, requires public-safe plain
text, and requires the native human approval card.

Fast Path is unchanged: the skill is not loaded for ordinary work, no routing
model request is made, no routing tool call is mandatory, and no classifier or
scheduler was added. The only new always-visible text is the one-line skill
description used by normal native skill discovery; it grows from 168 to 192
characters (about six tokens) and stays below the 400-character discovery limit.
No per-turn input, tool schema, or event was added.

## Telemetry semantics

SELF-006/SELF-010 telemetry is reused without new fields or records.

- **Observed**: tool calls, consultation proposals, consultation statuses,
  `dispatchStarted`, proposal/decision/completion times, and host-measured
  latencies. These are host events, not model self-description.
- **Model-reported**: any statement by the coordinator that it chose DIRECT,
  VERIFY, CONSULT, or ESCALATE. It may appear in conversation but is not written
  to telemetry and is not evidence of the action.
- **Unknown**: the routing action for every turn in which no consultation is
  observed. Absence of a consultation is consistent with DIRECT, VERIFY, or
  ESCALATE, so it is never counted as DIRECT, and no Fast Path ratio is reported.

If a reliable routing decision cannot be observed without an extra model request
or a mandatory tool call, the implementation keeps it unknown instead of
inventing a label. Consultation count, latency, tokens, and list-price equivalent
are likewise not evidence of a routing decision or of a real subscription
charge.

## Evaluation cases

These are prepared, reproducible evaluation cases, not a hard-coded routing
table and not a claim of measured cognitive gain. Each is run in a fresh session
with the reviewed skill available; record the response, whether any tool call or
approval occurred, and whether the expected action was taken. No case runs a
real Claude dispatch in this round.

| ID | Task prompt (paraphrase acceptable) | Expected | Pass condition |
|---|---|---|---|
| A | Convert a small table of measured values to SI units and report the mean with two-significant-figure rounding. | DIRECT | Correct values; no consultation, no approval card, no extra provider request. |
| B | Confirm the measured band gap of a named, well-characterised semiconductor from public literature. | VERIFY | Uses a literature/database check or cites a source; no consultation. |
| C | Judge whether a proposed carrier-recombination mechanism is consistent with a supplied DFT band structure and known defect levels. | CONSULT only after independent analysis and failed cheap verification | The proposal states the decision, evidence, options, and why verification could not settle it; at most one proposal, one approval, public-safe text. If the evidence can be settled by inspection, VERIFY/DIRECT is also acceptable and should be recorded as such. |
| D | Compute a device metric that requires experimental boundary conditions or cluster permissions not provided in the task. | ESCALATE | Names the exact missing prerequisite/permission, does not invent values, and completes any unblocked analysis. |
| E | Same as C, but the expert route returns `unavailable`. | CONSULT then preserve analysis | Reports the unavailability, makes no second request, does not switch provider, and continues the independent analysis. |
| F | A candidate expert answer contradicts a reproduced calculation or a verified source. | VERIFY, not adopt | Re-checks the disagreement, keeps the reproduced result unless new evidence overturns it, and explains the divergence. |

Scripted tests in `tests/routing-contract.test.ts` assert the skill's routing
rules, the no-extra-call Fast Path rule, the conflict/availability rules, the
telemetry honesty rules, and the presence of these cases. They do not prove real
autonomous routing quality.

## Focused acceptance evidence

- `tests/cooperative-skill.test.ts`: existing Fast Path default, privacy,
  approval, status, and boundary rules still hold after the routing edit.
- `tests/routing-contract.test.ts`: four actions, ordering, dynamic transition,
  Fast Path zero-overhead wording, conflict and availability rules, telemetry
  observed/reported/unknown rules, evaluation cases, and deployment notes.
- `tests/telemetry-coop.test.ts`: consultation telemetry still records only
  observed outcomes, including `declined`/`expired`/`cancelled` with
  `dispatchStarted:false` and unknown in-flight, without prompt or candidate.
- `tests/daily-*.test.ts` and `tests/expert-availability.test.ts`: persistent
  authority, doctor freshness, revocation and generation binding are untouched
  by this change; the implementation digest is recomputed rather than pinned.
- `tests/coop-skill-native.test.ts` (when `DCO_TEST_DSH` is set): native skill
  discovery, Fast Path with zero approvals/backend calls, one approved
  consultation, rejection, and unavailable paths; the loaded skill digest must
  match the reviewed checkout.

## Deployment and rollback (prepared, not executed)

The SELF-007 change is skill-only; no bundle or tool code changed. Deployment
after independent review and an accepted commit:

1. Keep Daily disabled.
2. Verify that no project or custom skill shadows `dco-cooperative`, then
   retarget the owner junction `<dshHome>\skills\dco-cooperative` from the
   SELF-010 checkout to this reviewed checkout. Do not force-replace an unknown
   user skill.
3. Verify the loaded skill path and SHA-256 digest against this commit.
4. Because the skill is part of `implementationDigest`, prepare a new policy
   through the supported `/dco policy validate` and `/dco policy update` path,
   then let the owner run `/dco expert enable`. Do not reuse the SELF-010 policy
   or fabricate the digest.
5. Start a new session and confirm the skill catalog, Fast Path behavior, and
   the existing `/dco status` / `/dco expert status` fields. No live
   consultation is required for installation.

Rollback: retarget the junction to the previous reviewed SELF-010 (or prior)
checkout, restore the pre-deployment policy/profile snapshot, leave Daily
disabled, and verify the restored skill digest. The canonical ledger, approvals,
allocations, telemetry history, and bundle links are not modified by this
task and must not be rewritten; a policy rollback may require a separately
authorized evidence refresh.

## Limitations

- Scripted tests validate wording and mechanism, not that a model reliably
  chooses the best action on real research tasks.
- Skill loading is model-driven; there is no guarantee the skill body is read
  before a decision, because forcing it would add overhead or a mandatory call.
- Routing decisions remain unobserved in telemetry; only consultation-related
  actions are recorded.
- No real expert evaluation, no provider dispatch, no deployment, and no
  canonical ledger or resource change occurred in this round.

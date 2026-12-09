# DCO operational telemetry and cognitive economics (v0.3.2)

Status: SELF-006 implementation candidate. It is observational only and is not
installed into the live desktop Profile by this worktree.

## What it is

An independent host-only bundle, `@dco/dsh-telemetry`, that subscribes to the
committed `session/event` feed, folds turn/tool usage and latency, stores small
privacy-reduced records under `%LOCALAPPDATA%\DCO\telemetry`, and exposes
human-only `/dco stats` and `/dco feedback` through the existing `/dco` command
when both the Daily and telemetry bundles are loaded.

It does not call a provider, create a model request, grant execution authority,
change approvals/policy/allocation, release a reservation, or touch the
canonical execution ledger. Telemetry failure is swallowed and cannot block
Fast Path, change a consultation result, or discard a candidate.

## DSH native sources and GUI semantics

DSH 0.2.2-rc.5 provides these confirmed sources:

| Source | Native meaning | Use |
|---|---|---|
| `turn/start`, `turn/end`, `step/start`, `step/end` | durable Turn/Step lifecycle | turn count, wall boundaries |
| `assistant/attempt`, `assistant/message` | one provider attempt settlement; final message embeds stream and optional `usage` | token accounting, attempts, retries |
| `llm/retry`, `llm/retry-started` | durable retry schedule/start; each retry is another provider request | retry count, no usage by itself |
| `tool/call`, `tool/result` | durable tool request/result with event timestamps | tool wall latency and outcome; no args/results retained |
| `request/context`, `request/header` | provider/model/context window and request envelope | route attribution |
| `sessionProjections.stateOf(session,'tokenUsage')` | session cumulative provider buckets: uncached input, output, cache read/write; a final sample replaces streaming usage from the same attempt, retry-started opens a new attempt | session cumulative values; not per-request |
| `tokenMeter.contextPressure(session)` | newest provider prompt pressure and context window, with an estimated projection; `tokenMeter.measure()` is a heuristic/anchored surface estimate | context estimate; never billing |
| `deriveTurnTokenUsage` | exact per-turn usage only when every attempt reports safe, consistent values | GUI per-turn usage row; missing/contradictory hides disclosure |

GUI semantics:

- A completed Turn's expandable usage row uses exact per-turn attempt accounting.
  It is hidden when any started attempt lacks safe exact usage.
- The composer's usage statistic uses the session `tokenUsage` cumulative buckets
  and cache-hit percentage; it is a session total, not one request.
- The composer's activity statistic reports Turn/Step counts, output speed, LLM
  time, tool time and TTFT from the native session-statistics path.
- Context pressure/occupancy is a provider-anchored prompt size or a fixed
  heuristic estimate; it is not a provider bill.
- `reasoningTokens` is contained in `outputTokens`; it is never added again.
  `inputTokens` excludes cache reads/writes in the native contract.
- API list-price equivalent, actual incremental charge and subscription-quota
  consumption are always `unknown` in this implementation.

## Architecture and storage

- Observation source: post-commit `session/event` subscription only. No hook is
  added to the model loop.
- In-memory turn buffer: lifecycle and attempt/tool events until `turn/end`;
  then one folded record is appended.
- Store: append-only JSONL in `%LOCALAPPDATA%\DCO\telemetry\events.jsonl`.
  The root is fixed and trusted; if it cannot be established, telemetry stays
  unavailable and never falls back to the project working directory. Symlinked,
  dangling-link or reparse-point roots/targets are refused; production roots are
  also checked with the existing private-root ACL/file-identity verifier. A root
  that fails that check remains unavailable until host provisioning fixes it.
  Write failures are caught; stats reports unavailable instead of throwing.
- Rotation: 4 MiB per active file, at most 8 files, 14-day retention. `stats
  clear` removes only `events*.jsonl`; the canonical ledger is never touched.
  Stats reports files read, truncated reads and corrupt records.
- Pseudonym: session ids are hashed with a local random salt; the raw session id
  is not stored. Proposal ids and receipt/attempt ids are opaque correlations.
- Prohibited payloads: prompt/task text, candidate, tool arguments/results,
  credentials, absolute paths, complete Session dumps. The store constructs a
  fixed field allowlist; unknown input fields are ignored.

Minimal record kinds:

- `turn`: session key, turn, wall/monotonic duration, provider/model, usage
  buckets with coverage `complete|partial|missing`, attempt/sample/invalid/retry
  counts, outcome/error code, context pressure/window, session cumulative buckets,
  unknown cost fields.
- `tool`: session key, turn, tool name, call-id hash, wall/observed duration,
  outcome/error code.
- `consultation`: mode, session key, proposal id, status, `dispatchStarted`,
  proposal/decision/completion wall times, proposal->decision/decision->result/total
  observed durations, attempt id, receipt SHA-256, failure code, task byte length.
  `decisionToResultMs` is the host-observed interval from human decision to
  result handling; it is not a verified Claude process duration. No prompt/candidate.
- `feedback`: proposal id, human rating 0–4, source human; revisions are retained
  but aggregation uses only the latest valid rating per proposal.

## Token accounting rules

- `complete`: every observed attempt reports a safe usage sample; totals are
  sums of uncached input, cache read, cache write and output.
- `partial`: some observed attempt lacks or has invalid usage; `usage` fields
  remain `null`, while `known` holds a labelled known subtotal per field and
  `totalTokens` is never presented as exact. Field coverage is
  `complete|known_subtotal|missing`.
- `missing`: no usage sample; all token fields are `null`, never zero.
- Duplicate `assistant/attempt` settlements and replayed events cannot produce
  a complete exact total; the native attempt lifecycle (step, retry, message)
  is the authority, not a loose sample count.
- Retry events alone do not create attempts or usage.
- Unsafe sums become `null`; zero is preserved as a reported zero.
- A turn with multiple provider/model routes retains all routes and marks
  attribution `mixed`; missing route metadata marks it `unknown`, never assigns
  all usage to the last model.
- Context pressure is stored separately from provider usage and is never added
  to token totals. Its source is `provider_anchor`, `estimate`, `none`, or
  `unknown` based on `tokenMeter.measure().baseline.kind`, not merely on the
  presence of `pressureTokens`.
- Claude process usage remains `unknown`: the synthetic Claude parser was not
  validated against a real production response schema and is not used here.
  No real Claude request was made to obtain a sample.

## Commands

```text
/dco stats
/dco stats session
/dco stats last
/dco stats today
/dco stats week
/dco feedback <proposalId> <0-4>
/dco stats clear
```

Stats work when Daily is disabled or its policy is expired; they do not enable,
renew, or dispatch anything. `/dco stats last` includes the latest consultation
detail with its full `proposalId` and status so it can be bound to `/dco
Feedback`. The output reports observed turns, covered model requests, usage
coverage, per-field coverage, known token buckets from complete turns, known
subtotals from partial turns, consultation statuses, possible and unknown
dispatch attempts, latency medians, and human-rated benefit. It explicitly
states that turn count is not an independent research-task count and does not
report a Fast Path ratio without complete coverage.

Cognitive benefit levels: `0` no benefit, `1` confirmation, `2` material
improvement, `3` decision change, `4` critical correction. Only human-rated
feedback is implemented. Re-evaluating the same proposal appends a revision;
aggregation uses the latest valid rating only. `0` is a real rating while no
feedback is `unrated`. No model self-rating or extra model call is made.

## Failure isolation and privacy

- Every observation call is wrapped; store errors are swallowed. A broken
  telemetry root leaves normal turns and consultations unchanged.
- No telemetry record is an execution grant, allocation, approval, policy or
  ledger input.
- Stats are read-only; `stats clear` only deletes telemetry records.
- No credentials are read. No Session history is bulk-mined; only live committed
  events are observed.
- The store is local and not synchronized by DCO.

## Deployment and rollback (prepared, not executed)

The SELF-006 deployment unit is **three linked bundles plus the reviewed Skill**:

- `@dco/dsh-daily` from `E:\Development\DCO-SELF-006\bundle\dco-daily`
- `@dco/dsh-coop` from `E:\Development\DCO-SELF-006\bundle\dco-coop`
- `@dco/dsh-telemetry` from `E:\Development\DCO-SELF-006\bundle\dco-telemetry`
- `skills/dco-cooperative/SKILL.md` from the same SELF-006 checkout (content digest
  compared with the reviewed file before installation)

The existing user Skill junction currently targets SELF-005. Switching it is an
explicit, verified junction-retarget operation after the new snapshot and digest
review; never use an unqualified force overwrite. The new snapshot records the
junction target so rollback can restore it.

Do not mix a SELF-006 telemetry bundle with SELF-005 Daily/Coop. The integration
test loads all three actual bundle entry points under the native DSH runtime and
exercises skill loading, approval/rejection, candidate continuation, consultation
recording and the human `/dco stats` command; a separate actual DSH Loader test
composes all three layers with no skipped bundle.

Because implementationDigest changes, deployment must rebind the policy through
the supported `policy update` path. Prepare a new timestamped
SELF-005-to-SELF-006 rollback snapshot covering the current desktop Profile
manifests, **the two deployed SELF-005 DCO bundle links (`dsh-daily`, `dsh-coop`)
and the existing SELF-005 Skill junction**, Daily policy/enabled/disabled state;
never copy the canonical ledger. The currently deployed SELF-005 has no third
DCO telemetry bundle.

Rollback: `/dco disable`; remove the SELF-006 telemetry bundle and restore the
previous Daily/Coop link targets; optionally delete `%LOCALAPPDATA%\DCO\telemetry`;
restore the new snapshot's Profile/policy state. The canonical ledger, approvals
and allocations are unaffected.

## Known limitations

- No real Claude usage sample exists; Claude consultation token accounting is
  `unknown` by design.
- Per-turn exact usage is unavailable when the provider omits any attempt usage;
  this is reported as partial/missing, not estimated.
- Context occupancy is provider-anchored or heuristic, not a bill.
- The stats `last` scope is the last 20 turns and their time window, not a
  complete event replay; retention limits bound older data.
- The telemetry plugin observes live events only; it does not reconstruct old
  sessions or full historical coverage.
- Consultation timing comes from DCO instrumentation, not from a remote provider
  acknowledgment; `dispatchStarted` does not prove a remote send, completion or
  charge.
- No adaptive routing or automatic budget decision is implemented.

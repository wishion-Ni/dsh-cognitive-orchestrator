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
  Write failures are caught; stats reports unavailable instead of throwing.
- Rotation: 4 MiB per active file, at most 8 files, 14-day retention. `stats
  clear` removes only `events*.jsonl`; the canonical ledger is never touched.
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
  proposal/decision/completion wall times, proposal->decision/post-decision/total
  observed durations, attempt id, receipt SHA-256, failure code, task byte length.
  No prompt/candidate.
- `feedback`: proposal id, human rating 0–4, source `human`.

## Token accounting rules

- `complete`: every observed attempt reports a safe usage sample; totals are
  sums of uncached input, cache read, cache write and output.
- `partial`: some observed attempt lacks or has invalid usage; known buckets may
  be shown, but `totalTokens` is `null` and the record is not used for exact
  token totals.
- `missing`: no usage sample; all token fields are `null`, never zero.
- Duplicate `assistant/attempt` settlements for a step that also has a final
  `assistant/message` are not counted as a second billed attempt.
- Retry events alone do not create attempts or usage.
- Unsafe sums become `null`; zero is preserved as a reported zero.
- Context pressure is stored separately from provider usage and is never added
  to token totals.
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
renew, or dispatch anything. The output reports observed turns, covered model
requests, usage coverage, known token buckets from complete turns, consultation
statuses, possible dispatch attempts (`dispatchStarted=true`), latency medians,
and human-rated benefit. It explicitly states that turn count is not an
independent research-task count and does not report a Fast Path ratio without
complete coverage.

Cognitive benefit levels: `0` no benefit, `1` confirmation, `2` material
improvement, `3` decision change, `4` critical correction. Only human-rated
feedback is implemented. No model self-rating or extra model call is made;
missing feedback is `unrated`, not zero.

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

Deployment unit: link `@dco/dsh-telemetry` from
`E:\Development\DCO-SELF-006\bundle\dco-telemetry` alongside the accepted SELF-005
Daily/Coop bundles, then start a new session. The telemetry root is created on
first load. No policy or approval change is required for stats.

Rollback: unload/remove the telemetry bundle; optionally delete
`%LOCALAPPDATA%\DCO\telemetry`. The canonical ledger, Daily policy, approvals and
allocations are unaffected.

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

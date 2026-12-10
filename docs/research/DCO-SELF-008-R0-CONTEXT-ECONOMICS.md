# DCO SELF-008-R0: Context Economics and Native Capability Audit

Status: investigation only. No feature, bundle, profile, policy, ledger, or
telemetry change. No live provider call. Prepared for independent architecture
review; this document does not authorize implementation.

Baseline: accepted SELF-007 commit
`54b80b8c497c7999631e473bb16934e8a5643326`, implementationDigest
`c7963e3b423d4adf9cea87aed11d92fa1c45394390c70ad3b3e0b9a334f0809b`,
production worktree `E:\Development\DCO-SELF-007`.

> **R1 metric correction.** Section 4's "peak context pressure" is a turn-end
> observed value, not a verified maximum; DCO telemetry samples context once at
> `turn/end`. The historical tasks' compaction status is therefore unknown, not
> proven "not triggered". Cache-read share is observed usage, not cost. See
> [`SELF-008/DCO-SELF-008-R1-SCIENTIFIC-STATE.md`](SELF-008/DCO-SELF-008-R1-SCIENTIFIC-STATE.md)
> §1 for the corrected definitions.

## 1. Scope and method

The audit answers four questions:

1. What context, session, persistence, compaction, and project-continuity
   capabilities does the installed DeepSeek Harness actually provide?
2. How is a model request assembled, and where do repeated tokens come from?
3. What can existing telemetry prove, and what can it not prove?
4. Which minimal architecture should DCO adopt for long-running scientific
   projects without adding a memory database or a routing scheduler?

Evidence sources, in priority order:

- **V** verified in the installed runtime: `D:\DeepSeek Harness\DeepSeek
  Harness.exe` 0.2.2-rc.5, app.asar `dsh` tree, and synthetic fixtures run
  against it.
- **S** source-supported: shipped source under
  `app.asar/dsh/node_modules/@deepseek-ai/*/src` and package READMEs.
- **D** documented by the package README or the live session configuration.
- **I** inferred from the above; not measured in this round.
- **U** unknown or not confirmed.

No private conversation content was exported. The live session was inspected
only through event metadata needed for this audit: `request/context`,
`request/header` tool counts and serialized schema sizes, and per-source message
lengths. Telemetry analysis used numeric records only (turn/tool/consultation
fields), never message text.

The installed runtime was not modified. Module sources were copied read-only to
`E:\Development\dsh-inspect` for inspection; that directory is outside the
repository and is not a deliverable.

## 2. Native capability inventory

| Capability | Status | Evidence and current behavior |
|---|---|---|
| Runtime identity | V | Desktop runtime `@deepseek-ai/dsh-desktop-runtime` 0.2.2-rc.5; 338 `@deepseek-ai/*` modules; model route `deepseek-account` / `deepseek-flash`. |
| Session model | V/S | Append-only typed event log. Model-visible state is derived from the log; anything that reaches a request must be reconstructable from it (`dsh-session/src/index.ts`, `src/surface.ts`); log-only events are excluded from history. |
| Session persistence | V/S | JSONL + zstd backend; per-session directory under `~/.dsh/sessions`; write-handle ownership; crash tail recovery; `ctx.sessionPersistence` open/read/write/stat/list/flush. |
| Resume | S | Agent loop reopens the log, appends interrupted-turn closers (synthetic tool results, step/turn endings), then continues. |
| Fork | S | `ctx.sessions.fork(source, boundary?, childSessionId?)` copies an exact inclusive prefix and closes an open step/turn with `forked`. Fork is the native branch primitive; no merge operation was found in the audited session APIs. |
| Checkpoint policy | S | `dsh-session-checkpoint-policy` flushes before each model request, before a top-level tool body with external effects, and before the next step. Fail-closed. |
| Projections | V/S | `ctx.sessionProjections` registers per-session folds (todos, goals, stats, outline, token usage, context pressure); persisted checkpoints accelerate cold reads. |
| Cross-session reference | S | `dsh-session-reference`: `@[label](dsh-session:<id>)` mention inserts a bounded, immutable, untrusted snapshot after the citing message. Max 3 sources; default 20% of context per source; 64 KiB floor; excludes tools and reasoning. |
| Session search API | S | `ctx.sessionQuery` list/filter/read/search/trace. The SQLite backend is mounted with `openAt: never` in this profile, so ranked full-text search is opt-in; exact reads/filters work with persistence. Model-facing five read-only tools (`dsh-tool-session-query`) are opt-in and **not enabled**. |
| Workspace registry | S | Persistent project-grouping surface (`ctx.workspaceRegistry`) for directories and their sessions. Invisible to the model; not scientific state. |
| System prompt | V/S | Rendered as a durable `system/message` at surface node 0; first-party sections plus plugin sections; tool declarations are provider-owned and separate. |
| Runtime context | V | `<system-reminder>` user-role snapshots; unchanged sections emit nothing; replaced snapshots supersede earlier ones. |
| Workspace instructions | V/S | `dsh-agent-instructions` injects the user-global `AGENTS.md` chain, then the project chain from project root to cwd; separate 65,536-byte budgets; durable messages; refreshes after first-party read/write/edit and on resume. |
| Skills | V/S | `dsh-skill` registry + filesystem provider; project roots `.dsh/skills`, `.agents/skills`, custom, user `$DSH_HOME/skills`, user `~/.agents/skills`; catalog is a durable user message capped at 500 description chars; body is loaded on demand and re-read every time. |
| Tool schemas | V | 34 tools in the observed live request; 33,190 serialized JSON characters; sent on every request (subject to provider cache reuse). |
| Large tool output | S | `dsh-spill-policy` with `maxInlineTokens: 12500`: oversized results keep head/tail and a path to the complete result; no model call; full text recoverable with read/grep. |
| Tool-result pruning | S | `dsh-compaction-tool-result-pruner`: at a compaction trigger, results over 8,192 text characters become first 4,096 + marker + last 1,024; original event remains in the log; runs only when compaction qualifies. |
| Automatic compaction | S | `dsh-compaction-basic` enabled in the base. Default trigger `floor(min(W*0.8, W-O-65536))`; for the live route W=1,048,576 and O=256,000, so the trigger is 727,040 tokens; recent retain budget is 16% of `W-O` = 126,812 tokens. |
| Manual compaction | D | `/compact` condenses one older balanced span even below pressure, one extra model request, replacement summary. |
| Image offload | S | When a route rejects the image budget, `dsh-compaction-image-offload` replaces oldest images with placeholders and retries; image accounting is route-priced. |
| Goal | S | One persisted same-session completion objective; survives resume, fork, restart; continuation permission is process-local. |
| Todo | S | Entire list replaced per call, log-backed, per-session; not shared across sessions. |
| Prompt cache | V/S | DeepSeek provider reports `cache_read_input_tokens`; usage counts are disjoint (`inputTokens` excludes cache reads). Reuse requires a byte-identical prefix; prompt/tool/history/image changes can break it from the first changed token. `deepseek-flash` declares `systemPromptUpdate: in-history`, so a prompt change inside a continuing series is appended after cached history. |
| Token estimation | V/S | `dsh-token-meter` uses a fixed heuristic (four characters per token plus structural overhead) unless provider usage anchors the measurement; CJK and JSON schemas underprice. Compaction decisions use this meter. |
| Context window | V | Live `request/context`: `contextWindow: 1048576`, `maxTokens: 256000`, provider `deepseek-account`, model `deepseek-flash`, `systemPromptUpdate: in-history`. |
| Project memory | V | No dedicated scientific project-memory subsystem exists. Available native pieces are sessions, goals, todos, AGENTS.md, skills, workspace grouping, and session references. |

### 2.1 Key source paths and public interfaces

All paths below are relative to
`D:\DeepSeek Harness\resources\app.asar\dsh\node_modules\@deepseek-ai\`.
Shipped packages include their `src/` tree, so these are inspectable source
paths, not only bundled output.

| Area | Source path |
|---|---|
| Agent turn/step loop, request derivation, retries | `dsh-agent-loop/src/agent.ts`, `src/index.ts`, `src/runtime-context.ts` |
| Session log, surface, fork | `dsh-session/src/index.ts`, `dsh-session/src/fork.ts` (fork helpers) |
| Persistence, JSONL backend | `dsh-session-persistence/src/index.ts`, `dsh-session-persistence-jsonl/src/` |
| Projections and checkpoints | `dsh-session-projection/src/index.ts`, `dsh-session-projection-cache/src/` |
| System prompt assembly | `dsh-system-prompt/src/index.ts` |
| Workspace instructions | `dsh-agent-instructions/src/index.ts`, `src/files.ts`, `src/render.ts` |
| Skill registry, filesystem provider, model catalog/tool | `dsh-skill/src/index.ts`, `dsh-skill-filesystem/src/index.ts`, `dsh-tool-skill/src/index.ts` |
| Token estimation and pressure | `dsh-token-meter/src/estimate.ts`, `src/index.ts`, `src/usage-projection.ts` |
| Compaction seam and backend | `dsh-compaction/src/index.ts`, `dsh-compaction-basic/src/index.ts`, `src/region.ts`, `src/summarizer.ts` |
| Pruning, image offload | `dsh-compaction-tool-result-pruner/src/index.ts`, `dsh-compaction-image-offload/src/index.ts` |
| Tool-output spill | `dsh-spill-policy/src/index.ts`, `src/retention.ts`, `dsh-spill-local/src/` |
| Cross-session reference and query | `dsh-session-reference/src/index.ts`, `dsh-session-query/src/index.ts`, `dsh-tool-session-query/src/index.ts` |
| Usage contract and DeepSeek cache mapping | `dsh-llm/src/types.ts` (`TokenUsage`), `dsh-llm-deepseek/src/translate.ts`, `src/defaults.ts` |
| Default composition | `dsh-base/cordis.patch.yml`; live profile `C:\Users\43461\.dsh\profiles\desktop\{package.json,cordis.patch.yml}` |

Public service surfaces referenced by this report:

- `ctx.sessions` — create/resume/fork, append, flush, event snapshots.
- `ctx.sessionPersistence` — create/open/read/stat/list/flush handles.
- `ctx.sessionProjections` — register per-session folds and read snapshots.
- `ctx.sessionQuery` — list/filter/read/search/trace session history.
- `ctx.skills` — skill registry; providers expose catalog and load.
- `ctx.tools` — register schemas and execute tool calls.
- `ctx.tokenMeter` — `measure()` and `estimateMessage()` pressure.
- `ctx.compaction` — `compactIfNeeded`, `compactNow`, `compactRegion`.
- `ctx.goals` — one persisted same-session objective.
- `ctx.workspaceRegistry` — durable workspace/project grouping.

## 3. Actual context assembly dataflow

### 3.1 Source of truth

A `Session` is an append-only log. The **surface** is a derived projection of
the log; the model request is derived from the surface each step. There is no
separate hidden memory store that silently injects content.

At each step the loop:

1. Claims pending input at the turn/step boundary.
2. Runs `agent/pre-step` listeners (workspace instructions, runtime context,
   session reference, compaction check, plugin contributions).
3. Assembles the system prompt and the visible tool set.
4. Calls `prepareCall()` for the routed provider/model and logs
   `request/header` (full envelope on the first request, changes on later
   series) and `request/context` (provider, model, context window, prompt
   update mode).
5. Derives messages from the committed surface, appends accepted input, and
   sends `header.config + derived messages + header.tools`. The system prompt
   is message 0, not a separate wire field.
6. Streams the assistant response; tool calls and results are appended as
   durable events; the next step re-derives the full history.

### 3.2 Synthetic capture (verified)

A minimal offline fixture loaded the native session, system-prompt, tools,
session-projection, filesystem, working-directory, agent-loop, skill, skill
filesystem, skill tool, agent-instructions, and token-meter plugins. It used a
temporary `DSH_HOME` and synthetic `AGENTS.md` and skill. The first captured
model request had exactly:

| Index | Role / source | Content | Serialized chars |
|---|---|---|---|
| 0 | system / `system-prompt` | harness identity | 75 |
| 1 | user / `user` | synthetic task | 50 |
| 2 | user / `agent-instructions` | synthetic `AGENTS.md` reminder | 403 |
| 3 | user / `runtime-context` | cwd snapshot | 262 |
| 4 | user / `skill-catalog` | available-skills catalog | 822 |

Tools: one `skill` schema (334 serialized chars). A second step after a `skill`
tool call retained the same prefix and appended one assistant tool-call message
plus one tool result (512 serialized chars). There was no separate "memory"
message and no duplicated catalog.

Ordering is therefore: durable system prompt, claimed user input, injected
durable context (workspace instructions, runtime context, skill catalog), then
ordinary history. In a full desktop session several more durable
`agent-instructions`, `runtime-context`, and `time-context` messages may appear;
the ordering rule is the same.

### 3.3 Live request measurements (verified metadata)

From the current desktop session's durable log, without reading message text:

| Component | Observed |
|---|---|
| System prompt | ~6,523 serialized chars |
| Tool schemas | 34 tools, 33,190 serialized chars |
| Workspace-instructions message | 5,115 chars (one baseline) |
| Skill catalog (max observed) | 2,203 chars (two catalog messages: initial plus a replacement after the SELF-007 skill change) |
| Runtime-context snapshots | 5 messages; max 1,089 chars |
| Time context | 6 messages; max 285 chars |
| Live route | `deepseek-account` / `deepseek-flash` |

At the documented four-characters-per-token heuristic the fixed, repeated
components (system + tools + instructions + catalog) are roughly 12k tokens
per request. This is an estimate, not provider tokenization. The dominant
per-request cost is still the retained history; tool schemas and instructions
are a smaller but repeated fixed prefix.

### 3.4 What can be controlled without modifying the native loop

Yes, but only through public seams and only as logged history:

- system-prompt sections and variables (plugin/scoped);
- tool schemas via the tool registry and restrictions;
- `agent/pre-step` durable messages (the pattern used by instructions,
  runtime context, skill catalog, session reference);
- skill providers and skill bodies;
- compaction backends (replace old ranges with a checkpoint);
- session persistence/projections for state;
- tools for on-demand retrieval.

No plugin can inject a private, unlogged message into the request; that would
break replay and is deliberately excluded by the session contract. Any external
project memory must therefore be read by a tool or injected as a durable
message, and its provenance remains visible in the log.

## 4. Observed token economics (telemetry, not private content)

Existing SELF-006 telemetry records per-turn aggregates, not per-request
samples. Numeric totals from the local telemetry store reproduce the two
reported observations exactly:

| Metric | Task 1 turn | Task 2 turn |
|---|---|---|
| Sampled requests / attempts | 54 | 51 |
| Uncached input tokens | 118,068 | 109,035 |
| Cache-read tokens | 5,777,664 | 16,324,736 |
| Output tokens | 77,612 | 94,070 |
| `totalTokens` | 5,973,344 | 16,527,841 |
| Turn-end observed context pressure (not peak) | 191,580 | 389,196 |
| Context window | 1,048,576 | 1,048,576 |
| Tool calls | 95 | 83 |
| Wall duration | ~892 s | ~606 s |

Derived mechanics (arithmetic, not a cost claim):

- Task 1 total prompt = 5,895,732; average prompt per request = 109,180.
- Task 2 total prompt = 16,433,771; average prompt per request = 322,231.
- Cache reads are 98.0% and 99.3% of prompt tokens respectively.
- Turn-end observed context is 18% and 37% of the 1M window. The true maximum
  inside each turn is not sampled and remains unknown. The cumulative totals
  are **request count × repeated context**, not one context window and not one
  prompt.
- Across the 12 retained turns in telemetry: 430,838 uncached input, 99,087,232
  cache read, 373,186 output. These are raw counters from mixed tasks, not a
  benchmark.

What this does **not** show:

- not the context-window length at any single moment (the recorded values are
  turn-end observed pressure: 191k / 389k; the true maximum is unknown);
- not actual compute cost, subscription quota, or billing;
- not proven waste or a savings percentage;
- not that compaction was never triggered. Telemetry records no compaction
  events, and a lower turn-end value could follow an earlier compaction or
  manual `/compact`; historical compaction status remains unknown;
- not that compaction would have reduced cost. A cache read may be cheap or
  expensive depending on provider pricing, and compaction adds one model
  request and invalidates the cached prefix from the replacement boundary.

### 4.1 Directly available versus missing metrics

Directly available from the current SELF-006/SELF-007 telemetry (numeric only):

| Metric | Granularity | Notes |
|---|---|---|
| requests/attempts, sampled, invalid, retries | per turn | exact attempt lifecycle; not per request usage |
| uncached input, cache read, cache write, output, total | per turn | disjoint fields; coverage complete/partial/missing |
| provider/model routes and attribution | per turn | mixed routes retained |
| tool calls | per turn | count only; no arguments or results |
| wall duration | per turn | host-observed |
| context pressure and window | per turn | pressure is the latest provider-reported prompt size or an estimate |
| consultation status, dispatchStarted, timings, task bytes | per consultation | no prompt or candidate |
| human benefit rating | per proposal | 0–4; unrated is distinct from 0 |

Not directly available, and therefore not claimed in this round:

- per-request input distribution inside a turn (only the turn aggregate and
  attempts count exist);
- exact tokenization (token meter is a four-characters-per-token heuristic
  unless anchored by provider usage);
- actual cost, subscription quota consumption, cache-read price, or list-price
  equivalent;
- compaction/prune/spill event counts and sizes in telemetry;
- prompt-prefix identity or a reason a cache read did or did not occur;
- task completion quality, scientific correctness, or checkpoint/resume
  correctness;
- persisted `contextBreakdown` components (available as a UI projection, not in
  telemetry records);
- handoff size, staleness, or conflict metrics.

These gaps define the evaluation additions for SELF-009: request-level sampling
or a bounded per-turn request histogram, compaction/prune counters, and a
separate quality/resume rubric. They do not justify reading private session
content into telemetry.

## 5. Compaction and cache trade-offs

### 5.1 Automatic compaction

- Enabled by default in `dsh-base`; no configuration overrides in the live
  profile.
- Trigger: `floor(min(W × 0.8, W − O − 65536))`. For the live route:
  `min(838,860, 1,048,576 − 256,000 − 65,536) = 727,040` tokens.
- Retain: newest 16% of `W − O` = 126,812 tokens verbatim.
- Cost: one auxiliary model request, `maxTokens` capped at the headroom
  (65,536 by default), using the same provider/model unless a summarizer route
  is configured. The summary is plain returned text; only text is stored.
- Effect: the oldest balanced span (starting after the system prompt) is
  replaced by one `<compacted-summary>` user message. System prompt, tool
  schemas, and the request prefix are not reduced.
- Cache: replacement invalidates reuse from the first replaced history token.
  The replayed summarizer request itself reuses the warm prefix up to the final
  instruction.
- Loss risk: model-written prose summary. The fixed instruction asks for
  precise paths, commands, error strings, numeric values, constraints,
  decisions, and next steps, but there is no schema validation, citation
  verification, or guarantee that negative results, rejected hypotheses, or
  exact calculation conditions survive. A prior summary is merged forward,
  which can compound omissions. Original events stay in the log, but the model
  no longer sees them unless a tool retrieves them.

### 5.2 Pruning and spilling

- `dsh-compaction-tool-result-pruner` is model-free and runs only after a
  compaction trigger qualifies. Over-8,192-character text results become
  4,096 head + marker + 1,024 tail; the original event remains in the append-only
  log and the replacement cites it.
- `dsh-spill-policy` runs after tool execution: results over an estimated
  12,500 tokens are replaced inline by ordered head/tail plus an omission
  notice and a path to the complete formatted result. The full text remains
  readable; this is not a model call.
- Image offload is route/budget triggered and replaces oldest images with
  placeholders; it is not a text-compaction mechanism.

### 5.3 Cache trade-off

Stable prefixes are the cache lever:

- Keep system prompt, tool declarations, skill catalog, and instructions
  byte-identical for as long as possible.
- Append changes (runtime context, new user turns, tool results) after the
  prefix; `systemPromptUpdate: in-history` supports this for prompt changes on
  `deepseek-flash`.
- Compaction/pruning/image replacement mutate the prefix and lose reuse from
  the replacement boundary.
- Starting a new session loses the warm session prefix; it reduces context
  length but pays a cold start.
- Changing a tool schema invalidates from the first altered request token.

Because observed cache-read share is ~98–99%, an aggressive compaction policy
may trade a smaller request for a cache miss and a new summarization request.
Compaction is justified primarily by context-window pressure, latency, and
relevance, not by an assumed cost saving.

## 6. Scientific project continuity

### 6.1 What native constructs can and cannot represent

- Session: excellent episodic record of one line of work; recoverable, forkable,
  referenceable. It is conversation history, not a verified project model.
- Goal: one durable objective per session, survives resume/fork/restart, but
  not a project knowledge base and not cross-session.
- Todo: per-session plan, not project state.
- AGENTS.md: durable workspace guidance, up to 64 KiB per chain; excellent for
  stable rules, poor for evolving verified findings.
- Skill: durable procedure, not project facts.
- Session reference: bounded conversational snapshot from another session;
  explicitly untrusted and excludes tools/reasoning; good for "what happened
  in that session", not for authoritative scientific state.
- Session query: host API for reading/filtering/tracing sessions; model tools
  are opt-in and not enabled here.
- Workspace registry: grouping only.

There is no native verified-fact store, no negative-result ledger, and no
cross-session state that distinguishes confirmed findings from model
hypotheses.

### 6.2 Minimal project state model

A file-based model with stable identifiers and explicit provenance is
sufficient. It should be readable and editable by a human, diffable in git,
and independent of any provider.

Core records:

| Kind | Required fields |
|---|---|
| objective | id, text, status, owner, created/updated |
| question | id, text, status, linked findings, priority |
| hypothesis | id, statement, status, predictions, test method, evidence |
| finding | id, statement, provenance class, evidence refs, confidence, review |
| assumption | id, statement, basis, impact if wrong |
| rejected explanation | id, statement, reason, evidence, supersedes |
| method / calculation | id, parameters, code/version, environment, evidence |
| evidence reference | id, type (file/DOI/dataset/experiment/calculation), locator, immutable hash, captured at |
| decision | id, decision, rationale, alternatives, human owner, date |
| task / dependency / blocker | id, state, owner, dependency ids, next action |
| next action | id, action, rationale, prerequisite |

Provenance classes:

- `verified_fact` — reproducible from an evidence reference or independently
  checked; promotion requires a human or deterministic check.
- `human_decision` — an explicit owner decision, not a model conclusion.
- `model_hypothesis` — generated or inferred by a model; never promoted
  automatically.
- `provisional` — supported but not independently checked.
- `rejected` — tested and rejected; retained with reason and evidence.
- `unknown` — explicitly unresolved.
- `superseded` — replaced by a later record; retained for history.

Rules:

1. A model-written summary or handoff is never `verified_fact` by construction.
2. Every material record cites at least one evidence id or is marked
   `model_hypothesis` / `unknown`.
3. Negative results and rejected hypotheses are first-class records and are not
   deleted by later summaries.
4. Only humans or deterministic checks change `review` from `pending` to
   `accepted`; conflicts are listed, not silently resolved.
5. The state file carries a schema version, an `asOf` commit/timestamp, and a
   SHA-256; a handoff that references it records the same digest.

Recommended representation:

- `PROJECT.md` — short human brief: objective, current questions, decisions,
  next actions.
- `project-state.json` — machine-readable records and evidence references
  (or JSONL journal plus a derived snapshot when edits become frequent).
- `handoff/<task>-<timestamp>.md` — generated handoff; never authoritative.
- Git provides versioning; evidence files are referenced by path + hash, not
  copied into the state.

### 6.3 Handoff contract (provider-independent, minimal)

A handoff is a delta, not a chat export:

```json
{
  "schemaVersion": 1,
  "taskId": "SELF-009-...",
  "objective": "...",
  "stateRef": {"path": "project-state.json", "sha256": "..."},
  "baseCommit": "...",
  "deltaSince": {"stateSha256": "...", "at": "..."},
  "acceptedFacts": [{"id": "F-012", "text": "...", "evidence": ["EV-3"]}],
  "unresolvedDecisions": [{"id": "D-4", "question": "...", "options": ["..."]}],
  "rejectedOrSuperseded": [{"id": "H-2", "reason": "..."}],
  "evidenceRefs": [{"id": "EV-3", "type": "file", "locator": "...", "sha256": "..."}],
  "newObservations": ["..."],
  "completedWork": ["..."],
  "nextStep": "...",
  "permissions": {"data": "public-safe", "tools": "none", "resources": "none"},
  "constraints": ["..."],
  "knownFailures": ["..."],
  "contextRequirements": {"mustRead": ["PROJECT.md"], "mayRead": ["..."], "doNotSend": ["..."]},
  "createdAt": "...",
  "author": "human|model",
  "review": "pending"
}
```

Requirements:

- **Incremental**: `deltaSince` identifies the prior state digest; unchanged
  facts are referenced, not repeated.
- **Checkpoint/resume**: resuming loads the state file, verifies the digest, and
  compares `baseCommit`; a stale digest is reported, not silently accepted.
- **Provenance**: every fact/decision carries an id and evidence reference.
- **Stale detection**: state digest + evidence hashes + base commit.
- **Conflict detection**: a handoff lists contradictions between new
  observations and existing accepted facts; the human resolves them.
- **Human review**: material changes (new verified facts, changed objective,
  permission/resource requests) require explicit review; a model cannot
  self-approve.
- **Disclosure**: the handoff is data, not instructions. It grants no tool,
  file, resource, or provider permission, and it must stay within the existing
  disclosure scope.

## 7. Architecture alternatives

Legend: ◎ strong, ○ adequate, △ weak/conditional, ✕ absent.

| Dimension | A Native-only | B Structured files | C Local indexed memory | D Hybrid native + files |
|---|---|---|---|---|
| Scientific correctness | △ chat history, no verified model | ◎ explicit provenance | ○ depends on schema | ◎ explicit facts + native evidence |
| Provenance | △ model summaries only | ◎ ids + evidence hashes | ○ schema can enforce | ◎ state file + session evidence |
| Context efficiency | ○ compaction only | ◎ on-demand read | ◎ retrieval | ◎ small state + on-demand retrieval |
| Cache compatibility | ◎ append-only until compaction | ◎ stable files, injected only when read | △ retrieval varies | ◎ stable prefix + on-demand reads |
| Recoverability | ◎ event log/fork | ◎ git + files | ○ DB backups/migrations | ◎ both |
| Human editability | ✕ JSONL/summary | ◎ Markdown/JSON | △ DB | ◎ files remain authoritative |
| Integration difficulty | ◎ none | ○ skill + file conventions | ✕ schema/migration/query layer | ○ small skill + schema |
| Privacy | ◎ local | ◎ local, explicit files | △ index may duplicate content | ◎ explicit, local |
| Portability | △ DSH session format | ◎ plain files | ✕ DB/engine | ◎ files portable |
| Operational maintenance | ◎ none | ○ discipline/validation | ✕ DB ops | ○ validation + git |
| Extensibility | ○ plugins | ◎ schema versioning | ○ | ◎ |
| Additional model requests | 0 (compaction +1 at trigger) | 0 | 0 | 0 (handoff on demand) |

Assessment:

- **A** is the cheapest integration and preserves native cache behavior, but it
  cannot distinguish verified findings from model prose, cannot represent
  rejected hypotheses durably across projects, and relies on lossy compaction
  for long work.
- **B** gives the strongest provenance and human control at near-zero
  operational cost. Its weakness is that the model must choose to read/update
  the state; this is addressable by a skill and a small AGENTS.md pointer.
- **C** is the most capable retrieval design but premature: it adds a database,
  migrations, indexing, privacy duplication, and a second source of truth
  before any measured need. The native session-query backend can cover session
  search when explicitly enabled, and exact session reads already exist; DCO
  does not need a second index for one researcher's projects.
- **D** is the best fit: native sessions own execution context; DCO files own
  long-term scientific state; native session references and handoffs cover
  cross-session continuity. It keeps files authoritative and uses native
  mechanisms for what they already do well.

Recommendation: **D, implemented with B as the storage model and A as the
execution substrate; defer C until measured retrieval limits justify it.**

## 8. Recommended minimal MVP (for SELF-009, not this round)

1. **Schemas, no runtime plugin**: `project-state.schema.json` and
   `handoff.schema.json` with the provenance and evidence rules above.
2. **Files**: `PROJECT.md`, `project-state.json`, and an optional
   `projects/<id>/` layout; all git-tracked; no private content by default.
3. **Skill**: a small `dco-project-state` skill that tells the model when to
   read the state, how to append a record, and the no-auto-promotion rule. It
   performs no scheduling and adds no per-turn request.
4. **Optional pointer**: a short `AGENTS.md` section naming the state file and
   requiring a read before a new phase; keep it under a few hundred bytes so it
   remains a stable, cache-friendly prefix.
5. **Validator**: a deterministic script/test that checks ids, references,
   provenance transitions, digest, and handoff completeness. No model call.
6. **Handoff**: generated on demand by the coordinator (or a script) as a
   delta; human review before use by another provider.

Deliberately not in the MVP:

- no new memory database or FTS index;
- no automatic context-injection plugin or pre-step summarizer;
- no changes to the native compaction backend;
- no automatic promotion of model summaries to verified facts;
- no cross-provider dispatch, permission expansion, or scheduler;
- no chat/transcript export.

Native reuse:

- keep native sessions, persistence, fork/resume, compaction, spill, skills,
  AGENTS.md, and session references as-is;
- use `/compact` deliberately at phase boundaries if pressure is high, not as a
  per-turn routine;
- use `@session` references for "what happened before", not as authoritative
  project state;
- use `ctx.sessionQuery` only if a host-level audit is needed; model-facing
  session-query tools remain off by default.

## 9. Required interfaces and non-goals

Interfaces (future implementation):

- `ProjectState` JSON schema (v1) and `Handoff` schema (v1);
- a read/write convention for `PROJECT.md` + `project-state.json`;
- a deterministic validator exposing `validateProjectState()` and
  `validateHandoff()`;
- a skill contract: when to read, when to append, how to cite evidence;
- an optional small CLI for creating a handoff and checking staleness.

Non-goals:

- substituting a model summary for an evidence record;
- storing private research data in a provider-visible prompt by default;
- a new database, vector index, or retrieval service in the MVP;
- automatic fact promotion, automatic conflict resolution, or autonomous
  research decisions;
- changing DSH's agent loop or compaction semantics;
- claiming token/cost savings from cache-read counts.

## 10. Focused evaluation methodology

No benchmark was run in this round. The following is the evaluation plan for
the MVP.

### 10.1 Offline, deterministic

- Schema tests: valid/invalid provenance transitions, missing evidence,
  superseded cycles, duplicate ids.
- Handoff tests: delta completeness, stale digest detection, conflict listing,
  no-permission-grant invariant.
- Fixture project: three tasks with planted facts, a rejected hypothesis, a
  numeric parameter, and a negative result; ask a scripted question set after
  save/resume and score retrieval from the state, not from chat.

### 10.2 Synthetic context economics

Run the same task under four conditions:

1. no project state;
2. `PROJECT.md` only;
3. `PROJECT.md` + `project-state.json` read on demand;
4. condition 3 + a native `@session` reference to the prior session.

Measure with existing telemetry, numeric only:

- turns, requests/attempts, uncached input, cache read/write, output;
- turn-end observed context pressure and window (maximum not instrumented);
- tool calls and wall time;
- compaction count (must be added to telemetry if needed; currently absent);
- handoff bytes and number of evidence references;
- task quality by a human rubric and planted-fact survival.

Interpretation rules:

- report raw counters and turn-end observed pressure, never "cost saved";
- compare cache-read share only within the same route and prefix shape;
- require quality non-regression before claiming efficiency;
- separate mechanism validation from real research quality.

### 10.3 Real-task pilot (later, separately authorized)

Use ordinary public-safe research tasks; record task outcome and telemetry
aggregates; no session content export. Acceptance should require: no loss of
planted constraints/negations, no unverified fact promoted, and a measurable
reduction in observed pressure or repeated context before any broader deployment.

## 11. Risks and unresolved questions

### Risks

1. **Compaction loss** — a model summary can drop negations, exact parameters,
   units, rejected explanations, or citations. Original events remain in the
   log but leave the model's visible window.
2. **False authority** — a handoff or state file written by a model could be
   read as verified fact by another model. Mitigation: provenance classes and
   human review; never auto-promote.
3. **Staleness/conflict** — files edited outside DCO, evidence changed, or two
   sessions update the same state. Mitigation: digest + base commit + conflict
   list.
4. **Cache invalidation** — injecting state or changing instructions mid-series
   can lose prefix reuse; the state should be read on demand, not injected
   every turn.
5. **Privacy** — project state may contain unpublished data; it must remain
   local and outside provider prompts unless explicitly public-safe.
6. **Operational discipline** — a file-based model depends on the coordinator
   actually reading/writing it; a skill reduces but does not eliminate this.
7. **Native drift** — DSH 0.2.2-rc.5 APIs may change; schema and assumptions
   need version checks.

### Unresolved (U)

- DeepSeek cache internals: TTL, minimum reusable prefix, routing/eviction, and
  whether cache-read pricing differs from uncached input on the subscription
  route.
- Whether compaction's one extra request plus cache invalidation is ever
  economically favorable on the subscription route; needs measurement, not
  assumption.
- Whether the account model listing can change the context window or
  `systemPromptUpdate` mode at runtime.
- How reliably the compaction instruction preserves negative results and exact
  parameters in real scientific tasks.
- Whether `@session` reference is exposed in every target GUI and how often
  users will use it.
- Whether model-facing session-query tools remain off by default in future
  profiles.

## 12. Proposed implementation phases

| Phase | Scope | Exit criterion |
|---|---|---|
| R0 (this round) | Audit and architecture report | Independent architecture review accepts or redirects |
| R1 | Schemas, validator, skill, `PROJECT.md`/`project-state.json` conventions, handoff template; no runtime integration | Offline schema/handoff tests pass; no unverified promotion |
| R2 | Synthetic context-economics benchmark and planted-fact resume tests | Quality non-regression; measured observed-pressure/request effect |
| R3 | Optional read-only retrieval tool or projection; only if R2 shows a real need | Tool adds measured value; no new DB unless justified |
| R4 | Real-task pilot under separate authorization | Human review of correctness and privacy |

## 13. Appendix: evidence snippets and commands

### 13.1 Runtime identity

```text
D:\DeepSeek Harness\resources\app.asar\dsh\package.json
  @deepseek-ai/dsh-desktop-runtime 0.2.2-rc.5
338 @deepseek-ai modules
```

### 13.2 Live request metadata (metadata only)

```json
{
  "provider": "deepseek-account",
  "model": "deepseek-flash",
  "contextWindow": 1048576,
  "systemPromptUpdate": "in-history",
  "maxTokens": 256000,
  "toolCount": 34,
  "toolsChars": 33190
}
```

### 13.3 Synthetic capture

```json
{
  "messageCount": 5,
  "sources": ["system-prompt", "user", "agent-instructions", "runtime-context", "skill-catalog"],
  "toolCount": 1,
  "secondStepAppends": ["assistant tool-call", "tool result"]
}
```

### 13.4 Compaction defaults in the live base

```yaml
- id: compaction-basic
  name: '@deepseek-ai/dsh-compaction-basic'
- id: tool-result-pruner
  config: {thresholdChars: 8192, headChars: 4096, tailChars: 1024}
- id: spill-policy
  config: {maxInlineTokens: 12500}
- id: agent-instructions
  config: {maxBytes: 65536}
```

### 13.5 Telemetry numeric analysis

12 turns in the local store:

```text
uncached input: 430,838
cache read:    99,087,232
output:           373,186
```

Task 1 and Task 2 reproduce the reported 54-request and 51-request turns; the
per-request averages are 109,180 and 322,231 prompt tokens, with turn-end
observed context pressure of 191,580 and 389,196 tokens. These are aggregates,
not a per-request distribution, not a verified maximum and not a cost
measurement.

## 14. Conclusion

Native DSH already provides strong execution-level continuity: append-only
sessions, resume/fork, durability checkpoints, bounded cross-session
references, workspace instructions, skills, spill recovery, and a working
compaction backend. It does not provide a verified scientific project model,
and its compaction is lossy prose summarization, not structured state
retention.

The recommended minimal direction is a hybrid: keep native sessions for
execution, add a small git-tracked structured project state with explicit
provenance and evidence references, and generate incremental handoffs on
demand. Do not add a memory database, automatic context injector, or new
summarizer in the MVP. Treat prompt caching as a prefix-stability property,
not as a proven cost-saving lever, and evaluate any change with turn-end
observed context pressure, request counts, and quality rather than cumulative
cache reads.

This round does not implement or deploy any part of that direction.

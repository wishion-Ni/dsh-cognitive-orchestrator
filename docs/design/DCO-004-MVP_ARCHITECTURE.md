# DCO-004 — MVP architecture and acceptance plan

Status: proposed revision 2 (low-overhead adaptive operation), not accepted or implemented
Baseline: 7310e0b7825657216814c247336b021b783f3f26
Inputs: [prior art](../research/PRIOR_ART_REPORT.md), [reuse matrix](../research/COMPONENT_REUSE_MATRIX.md), [local audit](../research/ENVIRONMENT_AUDIT.md), [integration options](../research/INTEGRATION_OPTIONS.md), [joint acceptance](../evidence/DCO-002-003-ACCEPTANCE.md).

## 1. Topology and component boundary

DSH/DeepSeek remains the owner of the user interaction, ordinary tool use, task plan and final integration. A skill explains the collaboration policy; a deterministic controller validates and enforces it. A preset exposes only authorized tools; Workflow is optional composition, not a mandatory second scheduler.

Flow: request → DSH coordinator → router → policy gate → context packet → provider adapter → structured result/evidence → deterministic verification → independent review when warranted → coordinator accepts, revises, hands off or blocks. A model's PASS and successful exit are not acceptance. A fresh reviewer sees the pinned artifact and criteria, not the implementer's full conversation; blind review where practicable, independence limits documented. Review can recompute or test in scoped scratch, never alter the frozen reviewed artifact.

| Component | Proposed reuse/build | Initial boundary |
|---|---|---|
| DSH skill/preset/workflow | native, version checked | thin configuration and guidance, no production changes |
| Cognitive router | small custom pure rules | direct, consult, autonomous subtask, review, human handoff |
| Resource/policy gate | custom typed decisions; DSH-CC grant concepts | external execution denied by default |
| Context controller | compact versioned packets; references not entire logs | classification and size caps before dispatch |
| Provider interface | capability negotiation + mock | no real provider registered/enabled in offline MVP |
| Evidence/review | custom manifest, immutable revision IDs; VWA concepts | deterministic checks, provenance and acceptance record |
| Handoff | capability-based transfer of remaining subtask | no redundant execution or permission escalation |

## 2. Contract sketch (proposed TypeScript/JSON, not implementation)

Use a minimal TypeScript core targeting an explicitly verified Node runtime, JSON Schema or equivalent validation, deterministic tests and file-based local records. Prefer existing host services; no database/server framework required. Schema versions and opaque IDs decouple the core from model/provider. Dependency selection, license and transitive notice review precede any installation.

TaskPacket v1: taskId, parentId?, objective, contextSummary, facts[], assumptions[], constraints[], acceptanceCriteria[], inputArtifactRefs[], permittedEffects, permissionLevel, resourceRef (opaque, no secret), classification, requestedCapabilities[], budget, baselineRef.
Budget: maxDelegations, maxDepth, maxAttempts, deadlineMs, maxContextBytes, tokenLimit? (only if measurable/enforceable). ResourceGrant: host-issued id, ownerDomain, purpose, allowed provider/model, allowed roots/tools/effects, expiry, approved disclosure scope, verified auth/billing status, revocation state. Keep actual resource records private.
ProviderCapabilities: version, toolScopeEnforcement, structuredOutput, continuation, usageVisibility, cancellation, isolationEvidence, authRouteSupported. Unknown is explicit; no inference from provider name. Adapter exposes describe(), start(validatedPacket, grant, abortSignal), cancel(runId), status(runId); optional resume only when advertised and verified. No raw credentials in packets.
RunResult: runId, taskId, status, result, artifacts[], evidenceRefs[], limitations[], usage {source: reported|estimated|unknown, inputTokens?, outputTokens?, estimatedCost?, actualBilling?}, elapsedMs, stopReason, unresolvedEffects. A result can be technically complete but fail verification.
EvidenceManifest: artifactId, revision/sha256, originRef, classification, verification method/result, source/sanitized hash pair where authorized, redaction categories and review status. Raw evidence and source hashes remain private by default; publish only authorized fields. Reviewer output: PASS, CONDITIONAL_PASS, REVISE, REPLAN, BLOCKED + criteria results, defects, evidence and required action. Conditional pass never silently satisfies an unmet hard gate.
HandoffPacket: completed evidence refs, remaining subtask, missing capability, target capability requirements, authorized scope, budget remaining, idempotency key. Do not transfer authority merely by transferring context.

## 3. Low-overhead adaptive routing and resource economy

### 3.1 Fast path and lazy collaboration

Default adaptive; manual override and domain-specific workflows are optional. DSH's ordinary turn owns semantic reasoning: identify a concrete bottleneck and expected benefit while solving the task, without a separate model request, mandatory C0–C3 label, numeric scoring report, or second planner. For routine tasks do not call DCO tools, construct a TaskPacket, load extensive collaboration rules, run review, or create a DCO task-state record. Keep only a concise stable trigger instruction and the minimum needed tool declarations; measure their repeated input/cache impact. The ordinary DSH tool loop remains unchanged where possible. The design target is zero additional model requests on the direct path, not zero additional tokens. Exact activation/load behavior must be verified against the installed DSH version; if native tool/skill loading cannot provide a low-overhead fast path, report the gap before adding a runtime hook.

When a concrete bottleneck arises (complex reasoning/planning, conflicting evidence, stalled execution, invalidated plan, or required verification), the coordinator proposes a concise delegation in its existing turn. Use a single delegate action with a mode (consult, investigate/solve, critique) plus review, status and cancel actions where needed; no separate tool per cognitive role. P0–P4 are requested scopes, never model-issued grants. Mode names are not mandatory workflow phases. DeepSeek may proceed directly when the task is clear; proactive delegation is allowed for obviously difficult tasks, without first forcing a full cheaper-model attempt. For uncertain tasks use bounded exploration, then escalate only on material new evidence or a specific stalled objective.

The host derives identifiers, timestamps, hash references, effective grant, remaining budget, state transition and admission outcome. Reject unauthorized resource, disclosure, enforcement, stale state or exhausted budget before any adapter call. Model-facing minimum: objective, bottleneck/reason, necessary facts/assumptions, artifact refs, requested scope and acceptance criteria; omit unused optional fields. The full validated TaskPacket is a host-side contract, not text that must be copied into every prompt. No model calls for bookkeeping, schema validation, hashing, budget arithmetic, status lookup, or deterministic verification.

Use the smallest cognitively complete subtask: one specialist may inspect authorized evidence and perform tightly coupled reasoning/execution within the verified scope. Do not split ordinary operations into alternating model turns. Return conclusions, evidence, unresolved questions and changed task-state fields, not a duplicate report or complete transcript. Use artifact references and local deterministic extraction/aggregation for large files; direct access can still incur provider tokens and disclosure risk. Repeated delegation requires a changed objective/evidence, a targeted defect, or explicit override with remaining budget. An unchanged request must not trigger an automatic repeat. Maintain task memory lazily as evidence-linked deltas only after delegation; native session history remains host-owned.

### 3.2 Separate resource ledgers

Use a resource vector rather than adding tokens, dollars, quota percentages and seconds directly.

- Metered provider: observed billable input (cache hit/miss when actually reported), output and any separately billed reasoning units; apply the verified tariff only to nonoverlapping categories. Preserve raw provider fields and avoid double-counting reasoning already included in output. Distinguish reported usage, estimated monetary cost and actual billed amount.
- Subscription provider: record short-window (e.g. 5h) and weekly quota as distinct optional observations, with source, timestamp, units, reset time when available, confidence and other-use attribution limits. They are not a direct token conversion and may share the same invocation. Unknown/stale values remain unknown; never infer consumption from estimated API dollar cost or fixed call counts. No model request, credential reading, scraping of unsupported private interfaces or account switching to query/extend quota.
- Both: elapsed time, dispatch/attempt counts, context bytes, observed token totals, outcome and rework. Use an authorized private resource record, not publicly disclosed account details. No additional API spend is authorized. The resource model distinguishes ordinary authorized metered usage from new integration expenditure; any future spending policy or activation requires explicit applicable authorization under RESOURCE_POLICY.

Treat short-window and weekly quota opportunity cost as a scheduling signal, not a new entitlement. When reliably observable, assess both headroom and time to reset; preserve reserve for high-value review and anomalies. When quota telemetry is unavailable, use a conservative host-set invocation/time/context budget and manual user-provided observations if authorized; if billing or entitlement is unknown, fail closed regardless of quota. Never promise a hard token/quota cap unless enforceable by the selected provider. A cap on invocations is not a cap on actual billing. A low estimated cost does not override authorization. No quota-driven call solely to use expiring allowance.

### 3.3 Decision and stop rule

Choose the least costly feasible route that can reach the acceptance standard. Qualitatively compare expected quality gain and avoided work against delegation, packet assembly, duplicate context, result integration, and review cost. Do not run a model to numerically estimate that benefit. Complex tasks can warrant direct specialist consultation or autonomous cognitive execution when available, rather than a compulsory cheaper-model waterfall. Required independent review is reserved and cannot be dropped merely because the discretionary budget ran out; if review cannot be performed, record the incomplete acceptance and stop/hand off. For optional review, trigger only when expected benefit justifies cost. Stop once criteria are met; otherwise stop or hand off on exhausted budget, repeated no-progress, denial, cancellation or unresolvable evidence. Resolve disagreements using discriminating evidence and tests, not compulsory debate rounds.

Balanced provisional ceiling: up to two advisor activations and one revision cycle, depth one, within the total task budget including review; zero calls remains valid. A reserved review activation consumes the same total budget, not an extra allowance. A single larger authorized subtask may be more efficient than several small calls. Eco direct-first, Research evidence-driven, Critical required pinned independent review; profiles are defaults, not separate state machines or performance claims. No new optimization solver, learned router, quota dashboard, dedicated context-summary agent or separate workflow engine for M1.

### 3.4 Cost attribution and acceptance metrics

Count end-to-end work, including always-present prompt/tool schema tokens, routing reasoning, packet creation, cache effects, repeated context, provider messages, result integration, validation/review, telemetry queries, failures and rework. Maintain per-provider units; use a weighted scalar objective only after explicit calibration of monetary/quota/time weights. Quality floor, permissions, disclosure and resource authorization are constraints rather than soft costs. Prefer Pareto comparisons where units cannot be reconciled.

Define direct-path overhead relative to a paired unmodified DSH baseline using the same model/configuration, task and acceptance criteria: extra requests, extra input/output/reasoning usage where measurable, actual/estimated metered cost, wall time, quality and rework. Stable prompt/cache state must be controlled or separately reported (cold and warm). Measure prompt and tool-schema footprint without claiming it equals provider token usage; embedded semantic-routing reasoning is not separately identifiable. Use instrumented attributable components plus paired end-to-end differences, with uncertainty and no double counting. Separate genuine useful delegated work from bookkeeping/communication overhead. Report unknown when attribution is unavailable.

Provisional pilot targets, not measured results or contractual limits: zero extra routing requests on all paths; zero specialist calls on routine tasks; zero model calls for bookkeeping; median routine per-provider token increase at most 5% against native direct baseline (also report absolute increment, tail and short-task sensitivity); target attributable complex-task orchestration overhead below 10% of that provider's observed total when measurable. Do not aggregate distinct model token counts into a universal cost or infer quota from them. If overhead exceeds target, identify the source and simplify before adding features; do not weaken security or acceptance to hit a token target. Compare accepted-task quality, actual monetary spend, available quota deltas, latency, rework and human interventions against DeepSeek alone, Claude alone, human-selected collaboration and adaptive DCO. If a baseline cannot be authorized or measured, record it as unavailable rather than run it or invent values. Offline fixtures establish structural overhead (calls, bytes, state changes), not real token or quality savings.

## 4. Permissions and activation gates

P0 no tools (explicitly verified); P1 scoped evidence read; P2 scratch compute/write; P3 isolated project change; P4 task-bounded authorized production effects. Permission tier independent of model and reasoning effort. Each grant bound to task, roots, provider identity, expiry and external effects. Recheck at dispatch and execution; deny on missing/expired/revoked grant, unsafe inherited settings or unverified enforcement. No silent widening, destructive operations, network upload or credential access. A cwd, worktree, tool allowlist, permission callback and separate profile are not OS isolation. Reject P2–P4 real execution until scope-appropriate OS/process/file/network boundary verified; even P0/P1 require evidence of actual tool and disclosure restrictions.

B1 account/entitlement, B2 provider terms, B3 zero incremental charge, B4 organization authorization are fail-closed for live invocation; B5 confinement is a separate gate; B6 delivery handled by handoff. Official policy consulted 2026-12-01: [Claude Code Legal and Compliance](https://code.claude.com/docs/en/legal-and-compliance) distinguishes unmodified binary end-user sign-in and product/SDK authentication; [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) directs third-party SDK products to API keys absent approval. This does not establish personal orchestration entitlement or zero charges. Recheck actual use case and plan privately before activation; no collection or relaying of credentials. No API path enabled under current cost rule.

Windows: test profile via isolated state root/profile after permission to create it; no production inheritance or mutation. Native Windows ACL write confinement alone is not proof of read, network or Claude process-tree confinement. Compare supported OS isolation alternatives if needed; no installation authorized. Verify version-specific native bundle offline before any native adapter task; do not upgrade DSH merely to match upstream. Adapter receives no real account secrets.

## 5. Lifecycle and failure semantics

States: proposed → authorized → queued → running → completed/failed/cancelled/timed_out/blocked → verification → review → accepted/revision_requested. Only authorized coordinator acceptance changes authoritative state. No late result can commit after cancellation or grant expiry. Reserve budget atomically; idempotency key avoids duplicate dispatch/retry; retry only classified transient errors, within remaining budget. No retry for denial, unknown billing, data disclosure or non-quiescent process. On cancellation request stop, verify child tree quiescence; if unknown quarantine artifacts and block further dispatch. Do not treat timeout signal as termination proof. Persist sanitized events locally (JSON/JSONL) only if required for recovery, no raw model sessions. Separate transport success from task evidence and review. Mark stale revision reviews invalid for new content.

## 6. Architecture comparison and dependencies

A native-first is preferred on integration surface, existing lifecycle and fit with R01/R15. B full adapted bridge adds parser/resume features but dependencies, version and permission complexity. C custom CLI/SDK bridge adds control but requires robust process management/security and auth proof. Current evidence does not rank real runtime quality or cost; all real paths blocked. Minimal offline core plus mock is the only proposed initial implementation. Reference DSH-CC grants/VWA, PAL parsing, Superpowers workflow, bridge process controls; no upstream code copied, no license selected, no mandatory extra runtime. Resume and actual usage projection are future adapters; build them only if a measured need justifies cost.

## 7. Staged implementation proposal (new task IDs to be assigned after ADR approval)

M1 offline: minimal types/schema validation, lazy fast path and semantic-trigger contract, deterministic admission/policy, mock provider, bounded execution, evidence/handoff, resource ledger and structural overhead counters; no model network. No dedicated classifier, full scheduler, persistence service or quota UI. M2 host seam: version-matched DSH skill/preset/workflow and fake provider in isolated profile; installation/profile changes separately authorized, rollback/uninstall tested. M3 activation: provider choice and approval evidence; limited authorized smoke tests only after all applicable gates. M4 scientific/engineering benchmarks and progressive permission trials. These stages are proposed, not authorized to execute by this document.

## 8. Acceptance and benchmark plan

Offline fixtures: routine fast path with zero adapter invocations, zero separate routing calls and no DCO state creation; minimal packet and host-derived fields; stale/unknown quota without fabricated conversions; review reserve within total budget; unchanged request/no-progress suppression; no obligatory escalation; usage component double-count prevention; routine no-delegation; complex consult; high-coupling scope; invalid schema; absent capability; unknown auth/cost; prompt injection attempting permission expansion; sensitive artifact disclosure denial; expired/revoked grants; depth/budget exhaustion; duplicate dispatch; cancellation/late result; malformed/false success; pinned review mismatch; planted defect; partial failure handoff and no duplicate work; unknown usage; recovery from interrupted state. Assert denied requests never reach provider, no network/model calls, no unapproved filesystem writes, and no authoritative update without verifiable acceptance. Test Windows paths/junctions/hardlinks/UNC, child tree, environment inheritance, network and cleanup in a later separately authorized sandbox fixture; mock tests cannot prove real confinement.

Compare DeepSeek alone, Claude alone, human-selected collaboration and adaptive delegation on matched authorized tasks with human/deterministic reference, including numerical derivations, data analysis and engineering examples. Measure correctness/critical defects, completion, rework, elapsed time, manual intervention and provider-reported tokens where available, cost per accepted task only when meaningful. Use repeated matched runs, disclose missing usage and billing, set numerical targets after pilot. No real calls or claims of model performance in offline stage.

## 9. Requirement traceability

| Requirements | Design disposition |
|---|---|
| R01–R02 | DSH coordinator, embedded semantic trigger + deterministic admission; native direct fast path |
| R03–R04 | fail-closed resource/grant validation, no spend or credential handling |
| R05 | cognitive execution contract; real scoped execution deferred pending isolation |
| R06 | revision-pinned evidence, independent review |
| R07 | bounded depth/attempt/time, cancellation and quiescence |
| R08–R09 | no training/extraction/bypass, disclosure and classification gate |
| R10–R11 | lazy minimal packets, separate resource ledgers, measured/estimated/unknown usage, matched overhead baselines |
| R12–R13 | override/disable/stop/status, isolated profile and rollback |
| R14 | optional resume/persistence deferred |
| R15–R17 | independent runtime, resource ownership, portable versioned contracts |

DCO-004 acceptance requires owner-approved ADR, independent engineering review, consistent registry and explicit activation blockers. The proposal does not itself accept DCO-004 or authorize implementation.

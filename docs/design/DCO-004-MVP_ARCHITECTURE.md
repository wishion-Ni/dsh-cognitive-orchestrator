# DCO-004 — MVP architecture and acceptance plan

Status: proposed, not accepted or implemented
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

## 3. Routing and resource economy

Rules, not a trained router. First reject unavailable entitlement, disclosure, enforcement or budget; then choose direct DSH for routine tasks. For high reasoning complexity with low tool coupling, consult on plan/critique; for high coupling (e.g., numerical exploration over large local files), a scoped autonomous subtask is eligible only with verified permission and isolation. Independent review is triggered by consequential changes, failed tests, contradictions, scientific inference or high risk, not by every tool call. If a capability is absent, DSH continues within scope or requests human handoff; never switch accounts automatically.

Provisional Balanced defaults: at most two advisor activations and one revision cycle, delegation depth one; explicit per-task overrides within grant and remaining budget, no compulsory calls. Eco direct-first, Research adds evidence/review, Critical requires separate pinned review and stronger checks. These are tuning hypotheses, not token-efficiency claims. Complexity/risk/coupling/evidence/expected avoided rework determine route. Use bounded summaries, direct authorized evidence reads and no full transcript replication. Do not collect outputs as training targets. Track measured usage, elapsed time, rework and accepted-task cost; never equate subscription allowance with API spend or unknown usage with zero.

## 4. Permissions and activation gates

P0 no tools (explicitly verified); P1 scoped evidence read; P2 scratch compute/write; P3 isolated project change; P4 task-bounded authorized production effects. Permission tier independent of model and reasoning effort. Each grant bound to task, roots, provider identity, expiry and external effects. Recheck at dispatch and execution; deny on missing/expired/revoked grant, unsafe inherited settings or unverified enforcement. No silent widening, destructive operations, network upload or credential access. A cwd, worktree, tool allowlist, permission callback and separate profile are not OS isolation. Reject P2–P4 real execution until scope-appropriate OS/process/file/network boundary verified; even P0/P1 require evidence of actual tool and disclosure restrictions.

B1 account/entitlement, B2 provider terms, B3 zero incremental charge, B4 organization authorization are fail-closed for live invocation; B5 confinement is a separate gate; B6 delivery handled by handoff. Official policy consulted 2026-12-01: [Claude Code Legal and Compliance](https://code.claude.com/docs/en/legal-and-compliance) distinguishes unmodified binary end-user sign-in and product/SDK authentication; [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview) directs third-party SDK products to API keys absent approval. This does not establish personal orchestration entitlement or zero charges. Recheck actual use case and plan privately before activation; no collection or relaying of credentials. No API path enabled under current cost rule.

Windows: test profile via isolated state root/profile after permission to create it; no production inheritance or mutation. Native Windows ACL write confinement alone is not proof of read, network or Claude process-tree confinement. Compare supported OS isolation alternatives if needed; no installation authorized. Verify version-specific native bundle offline before any native adapter task; do not upgrade DSH merely to match upstream. Adapter receives no real account secrets.

## 5. Lifecycle and failure semantics

States: proposed → authorized → queued → running → completed/failed/cancelled/timed_out/blocked → verification → review → accepted/revision_requested. Only authorized coordinator acceptance changes authoritative state. No late result can commit after cancellation or grant expiry. Reserve budget atomically; idempotency key avoids duplicate dispatch/retry; retry only classified transient errors, within remaining budget. No retry for denial, unknown billing, data disclosure or non-quiescent process. On cancellation request stop, verify child tree quiescence; if unknown quarantine artifacts and block further dispatch. Do not treat timeout signal as termination proof. Persist sanitized events locally (JSON/JSONL) only if required for recovery, no raw model sessions. Separate transport success from task evidence and review. Mark stale revision reviews invalid for new content.

## 6. Architecture comparison and dependencies

A native-first is preferred on integration surface, existing lifecycle and fit with R01/R15. B full adapted bridge adds parser/resume features but dependencies, version and permission complexity. C custom CLI/SDK bridge adds control but requires robust process management/security and auth proof. Current evidence does not rank real runtime quality or cost; all real paths blocked. Minimal offline core plus mock is the only proposed initial implementation. Reference DSH-CC grants/VWA, PAL parsing, Superpowers workflow, bridge process controls; no upstream code copied, no license selected, no mandatory extra runtime. Resume and actual usage projection are future adapters; build them only if a measured need justifies cost.

## 7. Staged implementation proposal (new task IDs to be assigned after ADR approval)

M1 offline: types/schema validation, deterministic router/policy, mock provider, bounded execution and verification/evidence/handoff; no model network. M2 host seam: version-matched DSH skill/preset/workflow and fake provider in isolated profile; installation/profile changes separately authorized, rollback/uninstall tested. M3 activation: provider choice and approval evidence; limited authorized smoke tests only after all applicable gates. M4 scientific/engineering benchmarks and progressive permission trials. These stages are proposed, not authorized to execute by this document.

## 8. Acceptance and benchmark plan

Offline fixtures: routine no-delegation; complex consult; high-coupling scope; invalid schema; absent capability; unknown auth/cost; prompt injection attempting permission expansion; sensitive artifact disclosure denial; expired/revoked grants; depth/budget exhaustion; duplicate dispatch; cancellation/late result; malformed/false success; pinned review mismatch; planted defect; partial failure handoff and no duplicate work; unknown usage; recovery from interrupted state. Assert denied requests never reach provider, no network/model calls, no unapproved filesystem writes, and no authoritative update without verifiable acceptance. Test Windows paths/junctions/hardlinks/UNC, child tree, environment inheritance, network and cleanup in a later separately authorized sandbox fixture; mock tests cannot prove real confinement.

Compare DeepSeek alone, plan+execute, plan+independent review, adaptive delegation on matched authorized tasks with human/deterministic reference, including numerical derivations, data analysis and engineering examples. Measure correctness/critical defects, completion, rework, elapsed time, manual intervention and provider-reported tokens where available, cost per accepted task only when meaningful. Use repeated matched runs, disclose missing usage and billing, set numerical targets after pilot. No real calls or claims of model performance in offline stage.

## 9. Requirement traceability

| Requirements | Design disposition |
|---|---|
| R01–R02 | DSH coordinator, selective deterministic router |
| R03–R04 | fail-closed resource/grant validation, no spend or credential handling |
| R05 | cognitive execution contract; real scoped execution deferred pending isolation |
| R06 | revision-pinned evidence, independent review |
| R07 | bounded depth/attempt/time, cancellation and quiescence |
| R08–R09 | no training/extraction/bypass, disclosure and classification gate |
| R10–R11 | compact packet, measured/estimated/unknown usage |
| R12–R13 | override/disable/stop/status, isolated profile and rollback |
| R14 | optional resume/persistence deferred |
| R15–R17 | independent runtime, resource ownership, portable versioned contracts |

DCO-004 acceptance requires owner-approved ADR, independent engineering review, consistent registry and explicit activation blockers. The proposal does not itself accept DCO-004 or authorize implementation.

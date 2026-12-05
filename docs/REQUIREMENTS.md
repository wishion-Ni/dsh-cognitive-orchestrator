# Initial requirements (v0.1)

**ADR-0010 scoped applicability:** For eligible ordinary public, non-sensitive, no-tool P0 only, R16's economic prerequisite and applicable containment requirements use ADR-0010's current official economic-control evidence, applicable authority, defined responsibility and independently verified risk-proportionate trusted-host boundary in place of an absolute subscription zero-charge guarantee and unconditional full OS isolation. Scope-appropriate containment, controlled entry and the remaining gates remain mandatory. R03 and all other scopes, including existing private diagnostic exceptions, remain unchanged. This is policy design, not execution authority.

**ADR-0009 practical P0 amendment:** A separately authorized no-tool P0 can use a valid, exact-bound result with remote activity and incomplete usage honestly unknown, subject to ADR-0009's disclosure, persistence, local-close and scoped-recovery conditions. Unknown allocations remain reserved; no automatic retry or unauthorized spending. The reviewed offline reference remains intact, and this direction does not grant resource admission, ordinary release or execution authority. Registry acceptance is unchanged.

These are targets, not implemented features. Priorities are provisional until architecture review.

| ID | Priority | Requirement |
|---|---|---|
| R01 | Must | DeepSeek remains primary user-facing coordinator; Claude selectively consulted. |
| R02 | Must | Route based on cognitive complexity, risk, reasoning–execution coupling, evidence and marginal benefit. |
| R03 | Must | Use existing subscriptions only where authorized; no incremental API charges. |
| R04 | Must | Task-bounded permissions, no credential handling by models, no unauthorized external effects. |
| R05 | Must | Support cognitive execution in scoped scratch/worktree environments when warranted. |
| R06 | Must | Evidence-based independent review of pinned artifacts, with deterministic checks and explicit unresolved issues. |
| R07 | Must | Bound delegation depth, retries, time and invocation counts; observable failures and cancellation. |
| R08 | Must | No unauthorized training/distillation, credential extraction or restriction bypass. |
| R09 | Must | Local data classification and authorization before cloud inference or repository upload. |
| R10 | Should | Compact task packets, necessary source inspection, incremental context where supported. |
| R11 | Should | Usage/latency reporting with unknown values explicit; no estimated cost represented as actual billing. |
| R12 | Should | User override, disable advisor, stop task, inspect status and review evidence. |
| R13 | Should | Install/update/uninstall safely in a test profile before production. |
| R14 | Could | Session resume, durable state, richer UI, additional providers. |

## Acceptance metrics
Task correctness against human or deterministic ground truth, critical defect detection, completion rate, total measured model usage when available, wall time, rework, manual interventions, and cost per accepted task. Establish baseline with DeepSeek alone, compare planning/review and adaptive delegation on real authorized tasks. Do not use Claude output as training targets. Set thresholds after pilot measurements.

## Architecture gates
Phase −1 compares existing projects at pinned revisions, including licenses/security/maintenance. Phase 0 verifies installed DSH, model eligibility, supported auth, actual native plugin configuration, tool/session/usage APIs, safe test profile and permission isolation. ADR for MVP must reconcile both reports. If model entitlement or supported invocation is unresolved, continue offline mock testing only.

## Scope additions

**ADR-0008 single private P0 exception.** For that one separately authorized diagnostic only, R16's unconditional proof of zero incremental charges is replaced by the explicitly authorized, resource-bound B3 risk contract and B5 trusted-host boundary in [ADR-0008](decisions/ADR-0008.md). R03's no additional API charges, applicable organizational authority, entitlement and supported authentication remain mandatory. At ADR-0008 adoption the DCO-007 registry acceptance criteria and ordinary/P1–P4 gates remained unchanged; the later, separately scoped ADR-0010 amendments appear above. Neither adoption authorizes the diagnostic.

Authorized use of included subscription allowance is ordinary resource consumption, not an additional monetary charge. Optimize useful engineering outcomes within applicable resource constraints rather than unconditionally minimizing token use. This does not authorize deliberate exhaustion, extra charges, paid fallback, unauthorized organizational use or a real launch; engineering readiness, resource authorization and execution authorization remain distinct.

| ID | Priority | Requirement |
|---|---|---|
| R15 | Must | DCO runtime works independently of GPT/Codex; no mandatory cross-ecosystem calls. |
| R16 | Must | Track account/resource ownership and verified entitlement separately from model identity; enforce authorized purpose and zero incremental charges. |
| R17 | Should | Keep task and evidence contracts portable; defer GPT/Codex runtime adapters and cross-system routing. |

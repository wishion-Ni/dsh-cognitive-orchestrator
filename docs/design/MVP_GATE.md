# DCO-004 — Architecture selection gate

Requires accepted DCO-002 and DCO-003. Compare native preset+skill+subagent, adapted bridge, and minimal custom bridge on requirements R01–R14. Select smallest authorized option; explain any missing capability and mitigation, permission enforcement, context strategy, observability, safe cancellation and independent review. Define implementation scope, dependency/license decisions, benchmark and security acceptance tests. Record an ADR and update registry. Do not begin live integration if authentication or subscription scope is unresolved. Mock-provider implementation can be proposed as a separate offline task.

## Scope update
Evaluate R01–R17. GPT/Codex runtime adapters, unified account pooling, cross-system routing and unified UI are out of scope. A portable task/evidence contract is sufficient. Verify account resource policy before enabling real providers; offline mock development may proceed only under a separately accepted task.

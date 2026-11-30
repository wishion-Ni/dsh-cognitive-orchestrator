# Project charter v0.1

Accepted user decisions (2026-11-30): personal use first with possible future open source; existing subscriptions first and no additional API spending; ChatGPT + Codex + DSH hybrid development; autonomous execution within authorized scope.

## Mission
Deliver better accepted task outcomes per unit of resource consumption through selective, event-driven cooperation between DeepSeek and Claude. DeepSeek owns user communication, global coordination and routine production work. Claude may independently reason, inspect evidence, execute exploratory computations or complete scoped complex subtasks when reasoning and tools are tightly coupled. Independent review checks the actual artifacts and evidence; neither model is automatically authoritative.

## Non-goals
No second full agent runtime unless proven necessary; no always-on model debate; no compulsory read-only restriction for all Claude tasks; no unauthorized training, distillation, model extraction or circumvention; no additional API purchases; no formal software release during the initial investigation; no full GUI/database before a demonstrated need. Public development repository access is authorized under ADR-0003 and is distinct from a formal software release.

## Proposed defaults, subject to verification
Windows native DSH Desktop first; separate local development workspace and test profile; reusable provider interface where justified; Chinese discussion and English identifiers. Prioritize DSH native subagent, workflow and skill mechanisms; compare direct adoption, adaptation and small custom implementation.

The user selected a public GitHub repository on 2026-11-30, superseding the earlier private-repository default. Public visibility permits anyone to read repository contents; GitHub permissions control writes. Only content authorized and reviewed for public disclosure may be uploaded. See ADR-0003.

## Success
A minimal architecture demonstrates a legal, authorized end-to-end workflow, scoped permissions, reproducible evidence, reliable stop/rollback behavior and improvement in cost per independently accepted task on representative benchmarks. A blocked provider is a documented blocker, not permission to bypass policy.

## Dual-ecosystem scope (accepted 2026-11-30)
GPT + Codex and Claude + DSH operate independently for now. GPT/Codex develops and reviews DCO but is not a required DCO runtime dependency. Future cross-ecosystem integration is optional; preserve portable task/evidence interfaces without implementing speculative adapters. Personal and group resources are separate trust domains; their entitlement, quotas and authorization must be verified independently. A paid upgrade is not a prerequisite. See ADR-0002.

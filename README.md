# DSH Cognitive Orchestrator (DCO)

Phase −2 | Bootstrap v0.1.1 | 2026-11-30

DCO is a personal-first, potentially open-source extension for DeepSeek Harness (DSH), with DeepSeek as the user-facing coordinator and Claude as a selectively delegated reasoning, exploration and review agent. This repository contains planning and governance only; no working model integration is included.

## Start here
1. Read `docs/PROJECT_CHARTER.md`, `docs/REQUIREMENTS.md`, `AGENTS.md` and `tasks/registry.json`.
2. Follow `docs/operations/SETUP.md` to establish the user-selected public repository and an independent local workspace.
3. Add `docs/operations/CHATGPT_PROJECT_INSTRUCTIONS.md` to the new ChatGPT Project; move the existing discussion into it if desired.
4. Ask Codex to execute DCO-001. Do not begin implementation until the Phase −1 and Phase 0 gates are accepted.

## Sources of truth
`tasks/registry.json` is the canonical task status; `STATUS.md` is a derived summary. Approved decisions live in `docs/decisions/`. GitHub issues and chats are for discussion, not independent status tracking. Local evidence must be linked to a task, commit and environment; upload only sanitized, authorized material.

The development repository is public under ADR-0003. Review every commit or connector upload for public disclosure; only sanitized investigation reports may be included. The project remains personal-first and no open-source license has been chosen.

No API purchases, credential extraction, production configuration changes or third-party installation are authorized by this bootstrap.

## Scope update
GPT + Codex remains an independent working ecosystem and the principal development/review environment. DCO v1 targets Claude + DSH only. See ADR-0002 and `docs/operations/RESOURCE_POLICY.md`.

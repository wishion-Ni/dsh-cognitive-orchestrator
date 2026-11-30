# DCO-002 — Prior art and reuse assessment

After DCO-001 acceptance, inspect upstream source at pinned revisions and capture source links, license, maintenance, actual tests, version requirements and implementation boundaries. Initial candidates (not approved dependencies; verify existence and compatibility):
- DSH native: https://github.com/deepseek-ai/deepseek-harness ; https://github.com/Magica-Chen/dsh-preset-codex-claude ; https://github.com/LayneChai/superpowers-dsh ; https://github.com/dsh-cc/dsh-cc
- Bridges: https://github.com/BeehiveInnovations/pal-mcp-server ; https://github.com/crAK1644/orchestrator-mcp ; https://github.com/JoaoBerne/cli-bridge-mcp ; https://github.com/thomaswitt/mcp-agents
- Methodology: https://github.com/obra/superpowers ; https://github.com/lm-sys/RouteLLM ; https://www.anthropic.com/research/building-effective-agents

Classify each feature ADOPT/ADAPT/REFERENCE/BUILD/REJECT. Compare DSH native, adapted bridge, minimal custom bridge; include dynamic permission P0–P4, exploratory execution, real review isolation, context/usage/stop controls, session continuation, Windows, subscription auth, attack surface, licenses and maintenance. Do not install unreviewed projects or copy third-party code during this investigation. Keep clones untracked. Deliver `docs/research/PRIOR_ART_REPORT.md` and a component reuse matrix, linked from the task evidence. Acceptance requires a justified shortlist with pinned references and explicit unknowns, not claims based solely on README.

Evaluate account-specific authorization and portability of task/evidence contracts; do not require GPT/Codex runtime integration in MVP.

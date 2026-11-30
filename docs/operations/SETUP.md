# Phase −2 setup (Windows)

1. Create a ChatGPT Project named `DSH Cognitive Orchestrator`, optionally project-only memory for isolation. Move the existing discussion and add the project instructions. Upload only permitted materials; use a redacted version of the Claude local test report if sharing. GitHub remains canonical, not the chat.
2. Extract the bootstrap into a new local folder chosen for this project. Do not overwrite an existing repo or a dirty worktree. Prefer a location outside active OneDrive sync and DSH production directories.
3. The user selected the public repository `wishion-Ni/dsh-cognitive-orchestrator` on 2026-11-30; see ADR-0003. Review every upload for public disclosure. No open-source license has been selected. Enable access for ChatGPT/Codex only as needed.
4. Review files, run `python scripts/check_registry.py` (after registry edits, run `python scripts/check_registry.py --write-status` first). Python 3 is optional; if absent, Codex may inspect JSON and update STATUS manually with matching validation, without installing anything automatically. Initialize Git only in the intended new folder, commit on a task branch after review, and configure and synchronize the user-selected remote if permitted. A GitHub connector may create a remote task-branch commit after the same disclosure checks, but this does not prove that local Git is synchronized. Do not run bootstrap commands in an existing project.
5. Open this workspace in local Codex, not an older research project. Start with the handoff `docs/operations/CODEX_HANDOFF.md`. A new project-specific read-only review connection is optional; GitHub normally suffices for review of committed artifacts.
6. Keep DSH production untouched. Identify a supported way to create an isolated test profile in DCO-003; do not assume profile format or write changes in Phase −2. Keep local runtime logs, raw investigation reports and cloned investigation repos outside tracked source or in ignored `.local/`. Commit only sanitized and publicly authorized investigation reports.
7. Confirm the exact repository URL, baseline commit, local initialization status, and any blockers. Phase −2 passes only after DCO-001 is reviewed/accepted; then Phase −1 and Phase 0 can begin.

No credential export, API charges, package installation, DSH production mutation, or live Claude invocation is performed by this package. No new repository or ChatGPT Project is automatically created.

## v0.1.1 scope
Read ADR-0002 and RESOURCE_POLICY.md before initialization. The prior local Claude report is optional evidence and must be sanitized before upload. No live provider invocation is required for DCO-001.

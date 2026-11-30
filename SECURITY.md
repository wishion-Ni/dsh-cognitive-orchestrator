# Security and data handling

## Default boundary
Phase −2 is repository/bootstrap work only. Phase −1 is read-only source/license investigation in isolated directories; no unreviewed install scripts. Phase 0 starts with read-only environment inspection. Live model calls require verified authorization and no added API spend. No production configuration changes without user approval.

## Data handling
Never commit credentials, raw environment dumps, session histories, personal directories, unpublished research data or proprietary DSH/Claude account caches. Store sensitive material in an authorized local location; share a sanitized evidence summary or hash instead. The user-selected GitHub repository is public: anyone may read uploaded contents. Review every upload for public disclosure; repository visibility is not permission to disclose restricted information. Cloud inference may transmit selected files/tool output; confirm provider and organization permissions before use.

Commit only sanitized environment investigation reports. Raw reports, logs, session captures, local configuration, research data and group-only information belong outside the repository or in ignored local storage. Before each commit or connector upload inspect the complete candidate file list and contents, including changes to already-tracked files, and screen for secrets and identifiers without printing them. Exclude any item whose public classification is unknown. `.gitignore` is not a complete security control and does not apply retroactively to tracked files. See ADR-0003.

## Dynamic permissions (future capability, not implemented)
P0 no tools; P1 scoped read; P2 exploratory execution and scratch writes; P3 scoped writes in a branch/worktree; P4 task-bounded execution including explicitly authorized project writes. Model selection and permission level are independent. Do not treat a CLI allowlist, cwd or dontAsk as an OS sandbox. Test path escapes, Windows junctions, child processes and external actions before enabling risky operations. Review inputs remain version-pinned; diagnostics go elsewhere.

Report security defects privately; do not publish sensitive logs. No license chosen yet; verify obligations before copying third-party code or formally distributing software.

## Account domains
Personal and group resources are distinct trust and billing domains. Do not use Team resources for personal work without explicit organizational authorization. Do not silently switch accounts or enable overage. Unknown entitlement, authorization or billing behavior blocks live invocation. See `docs/operations/RESOURCE_POLICY.md`.

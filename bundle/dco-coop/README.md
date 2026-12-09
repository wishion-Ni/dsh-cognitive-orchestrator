# DCO cooperative consultation (v0.2)

Model-facing `dco_consult` tool for human-confirmed, one-shot Claude
consultation. The tool asks the exact live caller Session for approval through
DSH user questions; only `Approve` reaches the accepted Daily host. The verified
candidate is returned as the tool result so the same Agent can continue.

The bundle is not installed by this worktree. It is the v0.2 deployment
candidate and requires the existing Daily policy, canonical ledger, and owner
authorization.

Result status is structured. `completed` means one verified candidate was
published. `unavailable`, `declined`, `expired`, and pre-dispatch `cancelled`
mean no dispatch occurred. `unknown` means a dispatch may have occurred and the
outcome is not established; it carries `dispatchStarted: true` and must never be
described as “not executed.” No status is retried automatically.

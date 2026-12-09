# DCO operational telemetry (v0.3.2)

Independent host-only observational bundle. It subscribes to the committed
`session/event` feed, folds turn/tool usage and latency, stores privacy-reduced
records under `%LOCALAPPDATA%\DCO\telemetry`, and exposes `/dco stats` and
`/dco feedback` through the existing human `/dco` command when the Daily bundle
is loaded.

It does not call a provider, create a session, grant execution authority, alter
approvals/policy/allocation, touch the canonical ledger, or retain prompts,
candidates, tool arguments/results, credentials, absolute paths, or raw Session
dumps. Telemetry failures are swallowed and cannot block Fast Path or a
consultation.

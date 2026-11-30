# Resource policy

These are generic policy categories, not claims about a particular account or plan.

| Resource | Ownership | Runtime policy |
|---|---|---|
| GPT / Codex | Personal or organization | Independent development ecosystem; no DCO runtime dependency; verify authorization |
| DeepSeek / DSH | Personal or organization | Verify eligible models, supported access and usage limits |
| Claude individual | Personal | Verify plan and supported invocation; do not assume CLI entitlement or purchase authorization |
| Claude organization | Organization | Block DCO use pending explicit organizational permission, entitlement and supported authentication |
| API credits / keys | Any | No incremental charges or unapproved organizational credits |

Track resource identity, owner, purpose scope, entitlement, authentication route, usage visibility, billing policy and verification date in an authorized private location. Do not publish account-specific configuration, identifiers or secrets. Unknown authorization or possible additional charges means fail closed. No automatic account rotation or quota evasion. Do not assume subscription and API entitlement are interchangeable. Treat cloud inference as disclosure of selected content to a service provider; check research data policy. Mock providers are permitted for offline development. Actual resource activation requires supported authentication and explicit applicable authorization.

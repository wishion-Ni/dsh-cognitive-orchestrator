# Resource policy

**ADR-0009 practical-runtime scope:** The accepted consultation architecture separates engineering readiness, actual resource/organization authorization and per-execution authorization. Its bounded P0 result/recovery rules do not extend ADR-0008's private diagnostic monetary-risk exception to ordinary consultation. Any broader real use needs its own applicable economic and organizational authority; no intentional paid fallback, purchase, paid-route switch or additional API spending is authorized.

**Single private P0 exception (ADR-0008).** The owner has adopted the independently reviewed one-diagnostic policy in [ADR-0008](../decisions/ADR-0008.md); the earlier blanket rule that any possible additional charge denies is narrowed only for that diagnostic. Unknown applicable authorization still denies. Unverified incidental subscription-charge risk denies unless the exact applicable resource/organization policy explicitly accepts that uncertainty and assigns unexpected-charge responsibility; no intentional spending, paid continuation, purchase, API-key use or paid-route switch is permitted. Verified scope-appropriate P0 controls and all other gates remain required. A local limit is not a monetary cap. This adoption is not real resource admission, inference authorization or task acceptance. For all other work the original rule below remains in force.

**Subscription utilization:** Authorized consumption of existing included Claude Team allowance for useful development, debugging, testing, independent review and research-related engineering is normal resource use, not an additional monetary expenditure. Optimize useful outcomes within applicable resource constraints rather than minimizing tokens unconditionally; expiring unused allowance can support additional valuable work. This does not authorize deliberate exhaustion, extra charges, paid fallback, unauthorized organizational use or a real launch. Engineering readiness, resource authorization and authorization for each actual execution are separate decisions. Unknown actual billing or consumption remains unknown.

These are generic policy categories, not claims about a particular account or plan.

| Resource | Ownership | Runtime policy |
|---|---|---|
| GPT / Codex | Personal or organization | Independent development ecosystem; no DCO runtime dependency; verify authorization |
| DeepSeek / DSH | Personal or organization | Verify eligible models, supported access and usage limits |
| Claude individual | Personal | Verify plan and supported invocation; do not assume CLI entitlement or purchase authorization |
| Claude organization | Organization | Block DCO use pending explicit organizational permission, entitlement and supported authentication |
| API credits / keys | Any | No incremental charges or unapproved organizational credits |

Track resource identity, owner, purpose scope, entitlement, authentication route, usage visibility, billing policy and verification date in an authorized private location. Do not publish account-specific configuration, identifiers or secrets. Unknown authorization or possible additional charges means fail closed. No automatic account rotation or quota evasion. Do not assume subscription and API entitlement are interchangeable. Treat cloud inference as disclosure of selected content to a service provider; check research data policy. Mock providers are permitted for offline development. Actual resource activation requires supported authentication and explicit applicable authorization.

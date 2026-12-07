# DCO-MVP — gated future live procedure

**Not authorized or operationally ready now.** `REAL_MANUAL_ENABLED=false`; frozen historical bootstrap remains disabled. No instruction here grants authority, initializes a record or launches a provider. ADR-0011 is proposed only.

## Implemented boundary

The trusted host composition is `createManualDshComponents` in `src/dsh/manual-host.ts`. It must be mounted as the existing `dco_delegate` plugin and bound to the exact DSH agent by `bindAgent`; it calls the branded official backend, the module-private native launcher and existing managed publication. Model text cannot select executable, environment, credentials, argv or approval. A trusted application startup that mounts this composition is not supplied in this revision; the guarded test host uses a separately branded inert backend. Consequently there is no operational command to enable or smoke-test the real DSH route yet.

The trusted host verifier selects the existing Windows known-folder private root, requires reviewed ACL and configuration metadata, an exact scoped `manual-approval.json`, and an existing `manual-execution.sqlite`. The compact private approval binds the resource and grant digests, task/input, session, DSH configuration, coordinator route, exact executable/version/digest, model, argv and evidence digests, validity interval and operator attestations; see the exact keys and checks in `src/consult/manual-host.ts`. In particular `responseCompatibilityVerified` must represent actual separately established evidence. The verifier checks metadata rather than claiming independent organizational authentication. No sample approval is a real grant.

`ManualAttemptRecord(root,'create')` provisions the minimal record only in an already independently verified trusted root, after separate policy adoption and explicit authorization; existing state must never be replaced. The implementation permits only one retained attempt, including after restart, and has no release or recovery operation. It is not a historical ledger replacement. Do not run this initialization now.

## Required future sequence

1. Independent review of this revision, explicit owner adoption of ADR-0011 and separately authorized implementation/review of a trusted DSH startup and safe private evidence provisioning. These are engineering gaps, not proof of current resource authority.
2. Establish current applicable organization/resource authority, native subscription route, official disabled credits and residual-risk responsibilities. Independently verify executable signature/version/digest, effective tool/MCP/hook configuration, data retention, permitted recipients and current material conflicts. Preserve all historical unknowns and retained allocations. Do not collect or proxy credentials.
3. If actual official response compatibility is still unobserved, arrange a **separately reviewed, explicitly authorized, quarantined** first observation. This revision does not implement that observation workflow; do not set the attestation by assumption. Observe and review the actual supported framing before any DSH publication. Any such observation consumes its own authorization and is not an automatic retry.
4. For a later separately approved DSH consultation, prepare exact task/input, resource, grant, session, route, configuration and candidate-disclosure bindings; provision a new one-shot record only under the adopted policy after preserving existing historical state. Produce a current approval and configuration inventory through an independently reviewed trusted operator workflow.
5. Only after all above conditions and explicit live activation, a reviewed change may enable the code interlock and install the trusted host composition. Run exactly one operator-authorized public-safe pure-text manual consultation through the existing `dco_delegate`, and verify the bound authorized receipt and coordinator continuation. This revision does not supply an executable command for these steps.
6. For disablement, set `REAL_MANUAL_ENABLED=false` in a reviewed change, restart the trusted host and revoke current grants; cancel any active process using the host cancellation path. Keep the prior one-shot record and all unknown states. Stop on absent, stale or contradictory evidence, timeout, error or ambiguous outcome. There is no automatic redispatch, credit activation, account rotation or API fallback.

Quota, authentication, temporary failure and billing semantics of actual responses have not been observed. Unrecognized results remain unknown and retain the allocation. Local close is not proof of remote quiescence or zero billing. Candidate integration is not independent acceptance.

## Public documentation checked

- [CLI reference](https://code.claude.com/docs/en/cli-reference) describes print mode, JSON output and tool-selection options. Its `--tools` restriction does not alone remove MCP tools; hooks and effective configuration still require review.
- [Programmatic CLI use](https://code.claude.com/docs/en/headless) describes noninteractive use and notes that reported cost figures are estimates, not actual bills.
- [Team access](https://support.claude.com/en/articles/11845131-use-claude-code-with-your-team-or-enterprise-plan) describes Team access, subject to applicable authorization.
- [Team usage credits](https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans) explains that enabled credits can permit billed continuation beyond included limits.
- [Subscription versus API-credit usage](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) distinguishes signed-in plan use from API-key use.

These public descriptions are not evidence of the operator's current resource, version, entitlement, route or settings, and may change.

# DCO-MVP recovery — offline evidence

Baseline `3ae6252e2f53da0f0e2b835e817539a0127a4017`; frozen reference PR #7 `4abd9e67c2b97e0396b984adcbdb0290c1080184`. This is bounded synthetic preparation, **not a completed real adapter or DSH activation**. No real Provider, diagnostic CLI, account, credential, billing or private history was accessed.

## Transfer and tests

The reviewed R6 synthetic parser, synthetic usage parser, Windows fixture runner, fixed inert child and their two focused test files were copied from the frozen reference. All six copied Git blobs matched the source before tests. No prior source, task record, ADR or historical evidence was modified.

- Accepted baseline and final core/DSH unit/DCO-010/011/012 suite: **145/145 passed**, 0 failed or skipped.
- Transferred synthetic adapter and new mode/status tests: **21/21 passed**. These include an actual fixed inert subprocess, timeout, malformed output, nonzero exit, no automatic redispatch, quota-fence and explicit synthetic recovery.
- Transferred mocked process-event tests: **6/6 passed** with Node's existing experimental module-mock option.
- Existing DCO-010/011 and new MVP host fixtures passed serially under the existing network guard and disposable DSH 0.2.2-rc.5 profile. The new host fixture feeds a hand-authored synthetic observation into the copied parser, then the existing Mock controller and managed release path; it does not launch an official CLI inside DSH.
- Canonical checker: **12 tasks**, registry and STATUS consistent. All twelve original registry records remain unchanged.

| Guarded synthetic case | Coordinator requests | Controllers / Mock dispatches / receipts | First request / schema bytes |
|---|---:|---:|---:|
| Off direct | 1 | 0 / 0 / 0 | 2387 / 695 |
| Manual fixture | 2 | 1 / 1 / 1 | 3922 / 910 |
| Auto fixture | 2 | 1 / 1 / 1 | 3922 / 910 |
| Quota fixture fallback | 1 | 0 / 0 / 0 | 3922 / 910 |

These are local serialized bytes and scripted host requests, not real tokens, latency, quota or billing. The registered tool changes request/schema size even when no extra routing request is made. The quota, authentication, temporary-failure and billing-risk labels are driven by explicit synthetic fixture codes; no actual Claude error format or quota signal is claimed. Ambiguous timeout/contradictory process observations remain unknown and do not automatically retry. Unknown usage and billing remain unknown.

## Official source review

Public official documentation reviewed on 2026-12-07 describes [Claude Code CLI options](https://code.claude.com/docs/en/cli-reference), [programmatic use and estimated cost output](https://code.claude.com/docs/en/headless), [Team access](https://support.claude.com/en/articles/11845131-use-claude-code-with-your-team-or-enterprise-plan) and [Team usage credits](https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans). These do not establish current resource authority or account settings. In particular, current CLI documentation distinguishes built-in tool disabling from MCP denial, and Team credits can permit additional billed usage. No local CLI diagnostic was run.

## Unresolved delivery limitation

There is no real Claude-to-DSH dispatch or authorized real-result release in this branch. Existing core and DSH authority are synthetic-only, and the reviewed standalone official implementation is bound to a specific private diagnostic and ledger rather than the requested general DSH route. Importing it directly would not satisfy the no-new-ledger, existing-history and publication requirements. This Draft is therefore **partial**, intended for review of the governance proposal and offline integration evidence; it must not be treated as a ready-to-activate operational MVP. The future real seam, actual response compatibility, current resource authorization/economic controls, and a separate activation decision remain unresolved.

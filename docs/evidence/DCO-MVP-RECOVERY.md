# DCO-MVP recovery — offline evidence

> The following original evidence is historical. The R1 increment and remaining limitations are recorded below without revising the historical results.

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

## R1 — default-disabled official-process increment

Reviewed parent `8d52f87955e07c81fe3b7fcf32540d61ccc84f93`; [independent review](https://github.com/wishion-Ni/dsh-cognitive-orchestrator/pull/12#pullrequestreview-6215792356) accepted the earlier synthetic preparation only. Proposed ADR-0011 remains inoperative pending independent review and owner adoption.

The new trusted-host composition in `src/dsh/manual-host.ts` connects the existing managed tool/controller and publication authority to a branded official backend, `runOfficialManualProcess` and shared bounded capture. It creates the pinned native process with fixed argv, stdin, environment, working directory, cancellation and timeout controls. `REAL_MANUAL_ENABLED=false` denies issuance before host evidence access. No real subprocess was invoked. The composition is a host API; this revision does not install it into a production DSH startup. The guarded DSH fixture uses a separately branded inert backend and the same subprocess/capture primitive. It does not prove official-backend issuance, actual host startup wiring, real response compatibility or production authority.

The minimal SQLite one-shot record is a proposed narrow persistence exception. It binds resource, grant, task digest, attempt and result digest; intent is committed before dispatch and unknown usage retains the reservation. It has no automatic resolution: any existing record denies subsequent dispatch even after reopen. It neither reads nor migrates the historical private ledger. The trusted root is not silently replaced; historical and current exposure still require the proposed policy's independently reviewed factual and authority checks.

The official response boundary accepts only a restricted documented JSON success shape; it does not require the synthetic terminal fields and does not equate an estimated cost with billing. Actual output semantics remain unverified. The host approval also requires an independently established response-compatibility attestation; it must not be fabricated. No real CLI quota, authentication or error-text classifier has been validated. Unrecognized failures are unknown, retain the allocation, and cannot trigger automatic retry.

Verification on 2026-12-07:

- Combined core, managed publication, DCO-010/011/012, R6 adapter and R1 tests: **174 passed, 0 failed**. Separate process-event module-mock group: **6 passed**. Counts are groups, not a sum of distinct tests.
- Guarded installed DSH 0.2.2-rc.5 using only the fixed inert child: normal produced one dispatch and one authorized receipt; nonzero exit, hang/timeout, cancellation, invalid UTF-8 and pre-publication revocation each produced one dispatch, no receipt and a same-task coordinator continuation. Denied authority produced zero dispatch and zero receipts. All dispatched cases retained unknown usage and denied a second intent. A separate Node process reopening the inert record also denied duplicate intent.
- Existing guarded DCO-010/011 and post-dispatch failure host fixtures passed; the direct/off arm had zero expert dispatch. Existing direct registry bypass tests passed. Network was blocked by the test guard; this is not OS isolation.
- Development negative evidence: an initial cancellation fixture reached its assertion but teardown reported an active inert process; bounded cleanup was added and the case passed. An initial stale-candidate fixture revoked authority at the DSH result event, which occurs after publication, and correctly failed the no-receipt assertion. The revised fixture revokes after candidate parsing and before its revalidation/publication; the corrected rerun passed. These are test observations, not claims about real Claude failures.
- Canonical checker: **12 tasks, registry and STATUS consistent**. No task record was changed.

The fixed native CLI options and subscription usage are described by [the official CLI reference](https://code.claude.com/docs/en/cli-reference), [programmatic use documentation](https://code.claude.com/docs/en/headless), and [Team credits documentation](https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans). Version-specific effective configuration, native route, external resource authority and actual response remain separately unverified. No account, credentials, billing data, historical private records or real provider were accessed. `REAL_BOOTSTRAP_ENABLED` in the frozen PR #7 is unchanged.

Remaining implementation limits: the official path is deliberately disabled, its host approval/configuration provisioning and production DSH startup wiring are not implemented as an operator-ready workflow, and no separately authorized quarantined first-observation workflow is provided. Thus the host API and inert tests are reviewable engineering work, not an immediately executable live smoke test. The one-hour approval and cancellation logic has not been exercised against a real approved official capability.


## R1-COMPLETION — native startup and operator workflow

Baseline `6f944838eba06ed1e63af105d37b8b84cd9add1a`; [targeted independent review](https://github.com/wishion-Ni/dsh-cognitive-orchestrator/pull/12#pullrequestreview-6216872243) found the previous revision partial and did not authorize live use. This increment keeps that negative finding and all earlier results as historical evidence. ADR-0011 is still proposed, not adopted.

- The DSH 0.2.2-rc.5 native CLI can load the project plugin from an independently created private profile. The host binds the actual native Agent/Session and checks the approved coordinator route and effective handling context. The Manual profile exposes only the bounded delegate, Skill and working-directory tools; its separate lean Manual Skill does not modify the accepted offline Skill. Current recipient execution checks use DSH's `llm/stream` boundary and are distinct from candidate publication; this is a scoped host integration, not an OS network isolation claim.
- The private operator entry supports non-authorizing template, scope, input/argv/profile digest and validation commands; separately gated profile/evidence preparation, empty native Session creation, private observation, actual Manual DSH startup, status, archive, disable and explicit recovery. Real issuance is still blocked at the code interlock. No private record, actual account, credential, billing state, Claude inference or other live Provider operation was accessed.
- Observation and Manual use distinct approval modes and allocations. The isolated observation uses the same bounded native launcher, returns only finite framing labels and a digest to the private operator, and never enters DSH publication. A Manual approval requires an operator-reviewed observation of the required success framing from the same resource and executable. Neither framing nor local closure proves remote quiescence, effects, usage or billing.
- The existing minimal record now preserves multiple attempts rather than imposing a lifetime one-attempt limit. Each authorization, allocation and Attempt is unique; the resource remains fixed, unknown local closure blocks further dispatch, and a related unknown result blocks the same task. New distinct tasks require current authority and an explicitly permitted allocation. Unknown usage and all prior reservations remain retained. Older/unsupported record formats are refused read-only; no historical migration or record replacement is implemented.
- Explicit disable fences new host admission. Ctrl+C requests local cancellation; recovery requires current separately supported evidence, a new allocation, no unresolved local closure or related conflict, and operator confirmation. Unrecognized real outcomes remain `unknown`; the finite known-failure label is exercised with synthetic evidence only.
- The official process is bounded to 60 seconds plus up to one second cleanup. The Manual managed slot and publication lifetime allow up to five minutes for bounded synchronous verification and process work, capped by current grant/evidence expiry; synthetic defaults remain 30 seconds. There is no guarantee that every slow host verification completes before expiry.

### Offline verification

On 2026-12-07, using the installed DSH 0.2.2-rc.5 with a disposable state directory, preload network guard and fixed inert subprocess:

- Combined affected core, R6, DSH, DCO-010/011/012 and completion suite: **188 passed, 0 failed**. Separate mocked process-event suite: **6 passed**. These group counts are not summed as independent coverage.
- The actual native DSH CLI/profile/plugin lifecycle with a scripted coordinator and inert backend: success produced one expert dispatch, one bound publication and two coordinator requests; nonzero exit and timeout each produced one dispatch, no publication and same-task continuation. A profile-inspection run deliberately terminated with its expected sentinel before any scripted coordinator or expert request. The native CLI observed the separate Manual Skill catalog entry. The guarded test does not authenticate a real provider, prove OS isolation, or establish actual client retention.
- The shared managed DSH path covered denied authority, cancellation, malformed output, stale candidate, duplicate intent, and post-release recipient revocation. A distinct native persistence fixture created an empty Session without a model call and refused duplicate creation.
- Synthetic record tests covered two distinct authorizations/subprocesses sharing one record across reopen, duplicate authorization/allocation/attempt denial, unresolved local and related-task conflicts, retained unknown allocations, and read-only rejection of a version-1 record. Tests used only temporary state.
- Windows temporary-directory tests created a private ACL-protected profile and verified that re-creation is refused; no actual private profile was touched. A private pseudo-terminal test exercised the public-safe input-digest prompt without a provider call. Deterministic timer tests verified the managed slot survives the old 30-second boundary and remains bounded.
- `scripts/check_registry.py`: **12 tasks; registry and STATUS consistent**. The real interlock remains false, and the frozen PR #7 branch and historical bootstrap were not changed.

Development negative evidence is retained: the first native CLI run failed because the empty Session used a storage encoding different from the native profile; using the native default fixed it. A subsequent harness assertion ran before the native CLI's asynchronous task finished and produced a misleading zero exit; the harness now waits for a completion signal and fails explicitly on assertion errors. An initial native profile check correctly rejected an unexpected plan-mode tool; the profile disables it and the re-run passed. During the shared-host refactor, a cancellation fixture could exit while waiting on an unconnected test signal; it now receives the inert-start signal and has a completion watchdog. These are synthetic test failures and corrections, not observed real-provider incidents.

### Remaining limits

No actual Claude response, error/quota semantics, authentication route, client retention, economic control or organizational authority has been independently observed in this increment. Structural evidence checks do not authenticate operator statements. The exact actual DSH context must be inspected privately and bound before dispatch; a mismatch denies. The default-disabled real path and real native account integration cannot be validated end-to-end without the separately adopted policy, independently reviewed code, current applicable authorization and a future explicitly authorized observation and Manual operation. The first observation is not an automatic retry or ordinary-result release, and DCO-007–009 remain blocked.

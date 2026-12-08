# DCO-MVP — operator workflow for separately authorized Manual use

**Current state: Manual-only activation candidate, requiring independent review and separate actual setup and execution authorization.** `REAL_MANUAL_ENABLED=true` and `REAL_OBSERVATION_ENABLED=true` are code candidates; the existing retained disable marker continues to fence the actual host. Auto and historical bootstrap remain disabled. Adoption of ADR-0011 does not establish present entitlement, economic controls, allocation or permission to launch. See [LIVE-02 preparation](DCO-MVP-LIVE-02.md).

The existing DSH 0.2.2-rc.5 CLI loads `src/dsh/native-manual-plugin.ts` from a separate profile created by `src/consult/operator.ts`. The plugin binds one native Agent/Session and verifies the approved coordinator route, actual tools and permitted handling before managed DCO publication and subsequent coordinator calls. The Manual profile disables other forwarding tools and automatic retry. Off continues to use the existing DSH configuration and does not create a DCO controller. The native account integration remains DSH-owned; DCO does not request, extract or copy credentials.

The exact supported DSH 0.2.2-rc.5 native sign-in and non-inference account check for this isolated DSH_HOME have not been established offline. Before any Manual operation, the operator must identify and use an officially supported procedure for that exact profile under separate applicable authorization, and verify that the intended account route is effective; stop if that cannot be established. Do not assume an existing profile's login carries over or copy, extract, proxy or manipulate credentials. This instruction does not perform login or authorize a provider request.

This exact-request, separately authorized per-attempt Manual mode is a bounded initial smoke-test configuration, not frictionless daily or Auto use. Unknown real error and quota framing remains unknown; no automatic retry or deliberate quota exhaustion is supported. A naturally encountered failure may be examined later only under a separately authorized private observation boundary.

The examples use `$DcoNode` for an existing Node 24 executable and `$ObservationBundle` / `$ManualBundle` for operator-owned private UTF-8 files ending in `.dco-evidence.json`. Do not place those files, account details, private paths or responses in the repository. Commands marked future require the prerequisites above. Some observation commands were subsequently run under separately granted authority; this Manual preparation does not run these live commands.

## Observation candidate: current evidence and minimum procedure

The exact proposed public-safe input is `Calculate 17 × 19. Return only the integer result.` (mathematical answer 323). This is a framing observation, not a benchmark; the observation path does not disclose or publish the candidate answer. The native subscription route and exact model must be established from current evidence; prior account, entitlement, version, digest and credits observations are not current proof. The fixed host pins CLI 2.1.334 and its reviewed digest and will deny a mismatch, but that pin does not establish the installed identity today.

Before any authorization, establish: (1) current Team/resource authority for this exact public input, automation and applicable residual risks; (2) supported native subscription route and exact entitled model, without extracting or copying credentials; (3) applicable official-control or resource-user economic evidence against unauthorized paid continuation; (4) exact executable signature, version and digest and complete effective configuration, including managed sources; (5) effective no-tool/MCP/hook controls; (6) approved data processing, storage and client retention; (7) current local material-conflict assessment and applicable residual-overlap authority; and (8) one distinct, bounded observation allocation and exact execution scope. Unknown, stale or conflicting required evidence denies. Do not reuse old observation times or make affirmative flags from assumptions.

For offline planning only, use `template observation`, `input-digest`, `plan-argv <approved-model>`, and, after current evidence is gathered in an operator-owned draft, `plan-bundle`, `scope` and `validate`. The template is incomplete and not an approval. After the independently reviewed candidate and separate actual authorization, the minimal single-observation sequence is `prepare $ObservationBundle`, `check observation`, then `observe` in the private console; `prepare` may initialize the minimal execution record, so do not run it without separate authorization. The operator must enter the exact input and type the displayed confirmation. Do not repeat after an unknown outcome. Run `disable` and type `DISABLE MANUAL` to fence future launches; use Ctrl+C in the running console as well for active cancellation. Local cancellation does not prove remote termination.

## A. Offline planning and evidence validation

These commands do not launch a Provider or access the fixed private root. Use a private console and save the templates as UTF-8 without a BOM:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts status
& $DcoNode --no-warnings src/consult/operator.ts template observation
& $DcoNode --no-warnings src/consult/operator.ts template manual
& $DcoNode --no-warnings src/consult/operator.ts plan-argv '<approved-model>'
& $DcoNode --no-warnings src/consult/operator.ts profile-plan '<approved-dsh-provider>' '<approved-dsh-model>'
& $DcoNode --no-warnings src/consult/operator.ts plan-bundle $ObservationBundle
& $DcoNode --no-warnings src/consult/operator.ts scope $ObservationBundle
& $DcoNode --no-warnings src/consult/operator.ts validate $ObservationBundle
```

Templates are intentionally incomplete and all authorization flags start false. Fill each field only from applicable current evidence: the exact resource, authority and allocation, public-safe input, executable/version/digest, model, supported native subscription route, the selected economic evidence type, permitted recipients, retention and current material-conflict assessment. Each operator attestation needs a meaningful private summary, evidence-reference digest, the displayed exact scope digest and its actual observation time. No timestamp is refreshed merely by preparing a file. `validate` checks structure, freshness and bindings; it explicitly reports `verifiedExternally:false` and does not independently authenticate organizational evidence.

Economic evidence is a distinct approval object, included in the exact scope digest. Choose `official_control_verified` with `official_control_evidence` / `official_credits_disabled` and a current actual observation, or `owner_attested_quota_stop` with `resource_user` / `allowance_exhaustion_stops_without_extra_charge`. Both bind the resource digest, `native_team_subscription` route, source-reference digest, actual confirmation time, `ordinary_public_safe_p0` scope and limitations. Use null for unknown underlying observation time. Never describe a user assertion as proof of administrator settings or a zero-billing guarantee. The previous `creditsDisabled` bundle shape is refused; prepare a new non-authorizing draft, never migrate or replace a private execution record.

Owner evidence does not expire merely with an hour; all separate execution, allocation and other attestation freshness checks still apply. A known relevant resource, route, policy, economic-control or billing change, revocation or contradiction invalidates it. The trusted operator must immediately stop dispatch and use `disable` on discovering such a condition. The code rejects non-current evidence and revalidates the bound record; it does not monitor or independently discover external changes.

The configuration inventory in the bundle contains metadata only: entries identify reviewed settings/MCP files and applicable customization directories using `path, exists, size, mtimeMs, ctimeMs`; missing ancestors and documented inactive user/project directories use the additional fields accepted by `src/consult/config-evidence.ts`. Include the two separately sourced `windows-registry` and `server-managed` operator attestations and actual observation times. Do not read credential or authentication files to construct the inventory. The checker verifies listed metadata; the trusted operator remains responsible for complete effective-source coverage, managed hooks and no-tool controls.

For an observation bundle, the DSH executable/profile fields and `responseEvidenceDigest` are null and `responseCompatibilityVerified` is false. Its session/configuration digests identify the private observation context rather than a DSH Session. `input-digest` prompts in the private console for the exact public-safe observation text and prints only its digest:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts input-digest
```

For a non-authoritative sample of the exact context shape, the existing guarded fixture can be run against the installed DSH executable; it uses an inert backend and scripted coordinator, and intentionally exits its inspection before either model request. Replace the sample route with the independently verified intended route and treat all values as candidates until checked against the actual private profile:

```powershell
& .\scripts\run-dsh-offline.ps1 -DshExecutable $DshExecutable -HostScript 'tests/dsh-offline/native-cli-host.cjs' -R7SyntheticChild -R7FixtureMode inspect
```

For Manual, include the exact `controllerOptions`, `plannedRequest`, approved `dshSessionId` and candidate `expectedDshContext`. `plan-bundle` computes grant, input, session, profile, configuration, argument and implementation digests without granting authority. The exact request and approved input references must also be made available to the coordinator in the operator's public-safe task; a different model-proposed request is denied. Obtain the program and application-package SHA-256 from trusted local file metadata, without examining credentials. The CLI is pinned to 2.1.334 and the DSH version to 0.2.2-rc.5.

### Ordinary P0 configuration baseline after the 2026-12-08 amendment

The Manual template offers an incomplete official_client_observed server-managed source; its unknown/default fields and false execution flags cannot authorize a launch. Keep the original diagnostic observation time and source reference, including the actual reported remote status and any separately reported organization-policy status. Set Hook and destination coverage to unknown; neither a doctor report nor noTools asserts complete Hook or destination safety. A trusted operator must separately confirm applicable organization/resource authority and expressly accept the scoped residual uncertainty; known incompatibility, unauthorized paths or material conflict deny. The one-hour Registry and locally observable configuration checks remain.

For a new distinct Manual scope, retain each stable attestation's real observedAt, and record its separate current applicableAt and state. The latter confirms applicability to this exact scope and does not refresh the underlying observation. The official diagnostic has a maximum 24-hour age from its actual observation; applicableAt, the other current assertions and execution authorization remain bounded to one hour, with a distinct allocation bound to that authorization. Known changes, revocation or contradiction invalidate the relevant evidence. Old operator-attested external sources retain their previous one-hour rule and are never silently upgraded.

Prepare only after the implementation review and applicable execution authorization. Populate the fixed public-safe request, actual accepted response reference, a distinct Session identity, the real observed DSH context and current scope. plan-bundle reports the host-derived environment digest and a proposed officialClientObservationDigest without granting authority. First fill the actual diagnostic fields, including actual time and the digest of the retained sanitized operator evidence record; insert the reported environment, provenance and observation digests. The reference does not prove that a complete raw client transcript exists. Bind the source's input, recipient Session/context, implementation and argv fields to the matching approval fields. Complete the attestation observations and current applicability, then run plan-bundle again to compute the final configuration and attestation-set digests; insert them into the approval, compute scope, bind each attestation to that exact scope, and run validate. The attestation digest excludes only the separately checked scope field, avoiding a circular hash. A planner digest authenticates neither its input nor the organization. Missing, guessed or stale facts deny; the actual host independently recomputes the environment and checks local metadata.

The existing isolated DSH home, profiles, prior inspection Session, observation preparation and execution record must be retained. Do not rerun create-only setup/profile commands or recycle a Session. Any later archive/recover, new Session, allocation and Manual launch remain subject to their separate applicable authority and the existing operator checks; no action is authorized by this document.

## B. Future separately authorized isolated response observation

After independent review, separate authorization for actual record initialization, allocation and this single execution, and a complete current observation bundle (none granted by this preparation task):

```powershell
& $DcoNode --no-warnings src/consult/operator.ts prepare $ObservationBundle
& $DcoNode --no-warnings src/consult/operator.ts check observation
& $DcoNode --no-warnings src/consult/operator.ts observe
```

The private console requests the explicit phrase `OBSERVE PRIVATE RESPONSE` and the exact input. Ctrl+C requests cancellation. The capability is observation-only, uses the same fixed native process and durable one-shot intent, and returns bounded structural labels and a response digest to the private console. It never supplies candidate bytes to DSH or another model. A non-success, invalid or contradictory framing does not qualify as compatibility evidence. Local close, usage, billing, remote activity and effects remain distinct; unknowns and the allocation are retained. No automatic repetition occurs.

## C. Future response review and Manual preparation

Independently review the observed version-specific framing and data handling. Only after a successful observed framing and an explicit operator review may its private response digest be entered as the Manual bundle's `responseEvidenceDigest` and the corresponding attestation marked true. The runtime checks that the retained observation matches the same resource and pinned executable; a Boolean alone is insufficient.

Archive the completed observation preparation without deleting its attempt or allocation, then prepare a distinct Manual authorization and allocation:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts archive
& $DcoNode --no-warnings src/consult/operator.ts plan-bundle $ManualBundle
& $DcoNode --no-warnings src/consult/operator.ts scope $ManualBundle
& $DcoNode --no-warnings src/consult/operator.ts validate $ManualBundle
& $DcoNode --no-warnings src/consult/operator.ts prepare-profile $ManualBundle
& $DcoNode --no-warnings src/consult/operator.ts prepare $ManualBundle
& $DcoNode --no-warnings src/consult/operator.ts check manual
& $DcoNode --no-warnings src/consult/operator.ts seed-session
& $DcoNode --no-warnings src/consult/operator.ts inspect-profile
```

The profile is created only if absent, under the existing trusted private root; it never replaces the execution record or production DSH configuration. `seed-session` creates one empty exact Session using DSH native persistence, with no model call; duplicate identity is refused. The profile inspection aborts at native Agent creation before DCO binding or the intended coordinator request, and prints the observed `expectedDshContext` and its digest only to the private console. It is a configuration inspection, not a Claude consultation or release. Its actual service-level activity and native account behavior still require separate operator authorization and verification.

If the observed context differs from the candidate, stop. Archive the unconsumed preparation, update the exact context, scope and independently supported attestations, then validate and prepare again; retain the already-created Session and do not seed it a second time. Never turn a provisional context into an attested observation. The later real startup independently recomputes and compares the bound context; unknown tools, recipient services, route or changed profile deny.

## D. Future separately authorized DSH Manual consultation

With the reviewed current Manual bundle, matching profile and already seeded exact Session:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts check manual
& $DcoNode --no-warnings src/consult/operator.ts manual
```

The console requires `START MANUAL DSH` and an explicitly authorized public-safe coordinator task. Include the exact preapproved request and references in that task. The operator entry verifies the DSH executable and application package, profile files, implementation and Skill digests, current evidence and recipient envelope; it invokes the native DSH CLI without a shell. The existing `dco_delegate` stages exact candidate bytes and publishes once only under the bound authority. The coordinator may continue only through the checked route. This is independent of acceptance of any project result.

The minimal record is append-only at the attempt level. Each attempt consumes a unique authorization and allocation, and retains unknown usage. Only one locally unresolved execution is allowed; an unresolved related result blocks its task. A distinct, currently authorized consultation may append after observed local closure and a current material-conflict assessment. Creating a new record, root or resource alias to evade prior exposure is forbidden. Unsupported older record formats are denied read-only; no migration is performed.

## E. Disable, stop and recover

Ctrl+C in the running private console requests cancellation and bounded local cleanup. It does not prove all descendants or remote work stopped. To prevent further launches, use:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts disable
```

A disabled marker fences future host revalidation; an active operation must also be cancelled in its own console. After independent review of this recovery change, archive and recover are available only for an enabled mode: observation when `REAL_OBSERVATION_ENABLED=true`, or Manual when `REAL_MANUAL_ENABLED=true`. Archive checks the retained preparation's mode and preserves the exact evidence and all attempts; recovery validates a current separately authorized bundle, requires no active preparation, and rechecks the retained record before and after operator confirmation. It rejects unresolved local closure, reused committed authorization or allocation, and unresolved related results. With no committed attempt, the record does not itself show a consumed allocation; applicable authorization and current evidence remain necessary. Never delete the marker or replace the record to bypass these checks. For observation use `$ObservationBundle`; for separately authorized Manual use `$ManualBundle`:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts archive
& $DcoNode --no-warnings src/consult/operator.ts recover $ObservationBundle
```

Recovery does not launch, erase an attempt or release unknown usage. An incomplete local stop or ambiguous persistence remains blocked for separate review. Unknown actual Claude errors are reported as unknown; no quota polling, automatic retry, account rotation or paid fallback is implemented.

Remaining external facts include applicable current organization/resource authority and economic controls, supported native login and model entitlement, actual effective managed/user/project settings and client retention, current material-conflict assessment, the observed response and independent compatibility review, and separate observation execution authorization. No actual response compatibility or billing result has been established offline.

## Public documentation checked

- [CLI reference](https://code.claude.com/docs/en/cli-reference) describes print mode, JSON output and tool-selection options. Its `--tools` restriction does not alone remove MCP tools; hooks and effective configuration still require review.
- [Programmatic CLI use](https://code.claude.com/docs/en/headless) describes noninteractive use and notes that reported cost figures are estimates, not actual bills.
- [Team access](https://support.claude.com/en/articles/11845131-use-claude-code-with-your-team-or-enterprise-plan) describes Team access, subject to applicable authorization.
- [Team usage credits](https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans) explains that enabled credits can permit billed continuation beyond included limits.
- [Subscription versus API-credit usage](https://support.claude.com/en/articles/17154008-monthly-api-credits-for-max-ultra-and-team-plans) distinguishes signed-in plan use from API-key use.

These public descriptions are not evidence of the operator's current resource, version, entitlement, route or settings, and may change.

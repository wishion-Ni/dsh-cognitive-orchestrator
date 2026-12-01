# DCO-006 publication boundary: installed-host investigation

Status: **blocked; owner architecture decision required**. Reviewed repository revision `2db386360898b26f106f5326e5a72620318193e8` and interim review [6135372586](https://github.com/wishion-Ni/dsh-cognitive-orchestrator/pull/6#pullrequestreview-6135372586). Installed application file version: DSH `0.2.2-rc.5`. This is a bounded inspection of the specified installed components and their exposed interfaces, not a claim about every future DSH version.

## Conclusion

Neither a supported atomic publication authorization gate (A) nor a supported reference-only, per-disclosure resolver (B) was found in the inspected 0.2.2-rc.5 seams under the current prohibition on global runtime interception, modifying the installed host, and a host fork. **No fix is claimed.** Existing DCO synthetic candidate output is an experimental unsafe path: do not enable it for real data, and do not treat a normal second tool, a token alone, encryption or later deletion as a solution. The previous `post-at-result-*` tests intentionally reproduce a defect and are not safety assertions.

## Installed source and observed ordering

Paths below are package-relative sources read from the installed application; line numbers refer to the version and file hashes in the appendix. The inspection used the existing guarded, synthetic-only test launcher, with temporary state redirected to its unique child. It performed source reads only: no live Provider, authentication cache, production profile or additional dependency was used.

1. **Tool result:** `dsh-tools/src/pipeline.ts:270–294,334–425` awaits the tool body, performs post-execute, synchronously finalizes the content, and synchronously calls `tools/result` observers from `finish`. `ToolDefinition.projectContent` and `finalizeContent` (`dsh-tools/src/contracts.ts:41–62`) are tool-owned content transforms; they occur before those observers and before batch commit. They do not own the later Session append.
2. **Batch settlement:** `dsh-tools/src/batch.ts:138–147,252–267` awaits `pipeline.complete`, then calls `BatchSettlement.commit`, which appends the materialized tool result. The prior pinned synthetic host test demonstrates revocation/cancellation from `tools/result` before this later commit; revocation then leaves the candidate in the next scripted coordinator request, while cancellation leaves it in the committed event. That is a reproduced unsafe outcome, not a regression pass.
3. **Session:** `dsh-session/src/index.ts:801–870,966–985` snapshots and validates event data, synchronously pushes the event into the append-only log, then notifies `session/event` observers. Those observers are post-commit and their failures are contained; the public observer is not a precommit authorization hook. A message already legitimately disclosed to an observer cannot be retroactively undisclosed by later revocation. Subsequent commits or disclosures still require current authorization.
4. **Agent request and cancellation:** `dsh-agent-loop/src/agent.ts:192–200,289–318,445–497,620–657,661–749` shows cancellation aborts the active Agent phase, `agent/pre-step` acts on incoming step messages, and accepted messages are appended before `buildRequest` derives and freezes the Session surface. `agent/request` can change call configuration, not messages (`dsh-agent/src/runtime-types.ts:338–374`); it is also deprecated for new listeners. The checked signal does not itself revalidate DCO grants, immutable inputs, revision, audience, attempt identity or generation.
5. **Message projections:** `dsh-session/src/surface.ts:22–46,525–540` defines a pure durable-event interpreter that projects existing messages; `dsh-session/src/index.ts:1054–1109,1149–1168` caches frozen derived history by surface generation and registers projections for live creation, restore and fork. It is not a documented per-disclosure resolver with a current session-scoped grant, deadline and cancellation context. A projection cannot undo plaintext already accepted into the durable event or emitted to observers; mutating authorization independently does not itself invalidate that cache. Treating a stateful projection as a live permission oracle would conflict with its purity/replay contract and is not a verified solution.
6. **Adapter and retry:** `dsh-llm/src/index.ts:63–76,1003–1031,1083–1138,1183–1198` documents a frozen loop-built request and the `llm/stream` waterfall; the latter is a runtime interception hook, which the task prohibits introducing. Adapter preparation and iteration can contain asynchronous work, so a DCO check earlier in request construction is not proof of the instant a provider receives content. `dsh-agent-loop/src/agent.ts:445–496,547–569` rebuilds/retries the request after an error; every later disclosure needs a fresh policy decision, not just the first successful check.
7. **Compaction and replay:** `dsh-compaction-basic/src/region.ts:548–561` derives selected Session messages, and `summarizer.ts:109–163` sends those messages through `ctx.llm.stream` for summarization; `region.ts:210–240,491–508` records the summary/checkpoint. A safe ordinary Agent path alone does not mediate this separate disclosure. Replayed Session surfaces and previously frozen/cached messages likewise cannot be presumed newly authorized.

## Interfaces considered

| Interface | What it actually controls | Why it does not close the gate |
|---|---|---|
| Tool `execute`, disposal, `projectContent`, `finalizeContent` | Tool-owned execution and pre-observer content | Observer callbacks and the awaited batch-to-Session transition still follow; checks there cannot guard those later destinations. |
| `tools/result`, `session/event` | Notifications | `tools/result` receives already materialized content; `session/event` observes an already committed event. Neither is a supported atomic precommit authority gate. |
| Session message projection | Pure event-based surface interpretation | Event/history based and cached; it does not provide the required fresh authorization at every sink, and cannot erase an earlier event/observer disclosure. |
| `agent/pre-step`, `agent/request` | Step admission / configuration | Pre-step message content is committed to the Session; request hook is configuration-only. Neither guards the later adapter disclosure. |
| `llm/stream` | Waterfall around the full model call | Loop requests are frozen; introducing a global interception hook is explicitly outside authorized scope, and does not by itself prove transport, observers, retry and compaction safety. |
| Ordinary second read tool | Another model-visible tool result | It uses the same executor/observer/Session pipeline and moves the race; it may also require an additional model request. |

## Minimal decision for the owner

**Recommended direction for design review, not an implementation:** retain only opaque, non-authorizing references in ordinary tool results, observers, durable Session history and replay; keep candidate bodies in a bounded host-owned store. A reference must be bound to the trusted task and exact Agent/Session, logical and attempt IDs, candidate digest, grant, input hashes, revision, audience, expiry and generation, and possession alone must not confer access. Define cleanup, stale/duplicate/cross-Agent behavior, fail-closed restart semantics and retention. This requires a supported host-owned resolver, which was **not found** in the inspected seams.

The smallest upstream capability to request is a **host-controlled, non-reentrant publication/disclosure primitive**: it must bind a specific sink and exact reference, order revocation and disclosure under the same authority boundary, revalidate all listed bindings and cancellation immediately before granting that sink access, and avoid an intervening await or reentrant callback that can invalidate authority before that sink receives plaintext. It must cover tool observers/Session append as applicable, Agent request delivery to the selected adapter, retry/replay, and compaction summarization; recipient trust must be explicit. An accepted disclosure cannot be undone retroactively. A Session-only preappend hook would still leave later request/retry/compaction disclosures unguarded; a model-request hook alone would not protect Session or tool observers.

An alternative is a host implementation that serializes each authorized direct plaintext publication and revocation at **all** those sinks, while defining how already-authorized observers and persistent history are governed. Both options require an owner-approved architecture decision and independently verified host support. Do not patch the installed application, fork the host or install a global hook under DCO-006's current authorization.

## Cost and verification implications

A future host-native inline resolver could in principle keep the existing next model request count (zero added model round trips); checks, reference serialization and storage have real but **unmeasured** CPU/byte costs. Opaque reference bytes and repeated context/retry/compaction effects must be measured on the implemented host; no Token or billing benefit is established. A separate model-invoked read necessarily adds at least a tool invocation and normally another model request, and is unsafe if it returns plaintext through the unchanged ordinary tool pipeline. Upstream changes create version/compatibility and maintenance obligations; a local fork would have continuing rebase and security costs and is not authorized.

Required before reopening the gate: specify and approve the upstream boundary and exact recipient semantics; implement it only in an authorized host; then rerun the existing 54 core and all adapter/installed-host regressions plus synthetic sentinel checks for each revocation/cancellation/expiry/input/revision timing, observer, Session, request, retry, replay, compaction, cross-Agent/stale/duplicate reference and cleanup case. Preserve the earlier unsafe reproduction alongside new assertions; never assert a post-fix safety pass before observing it. The current evidence establishes no post-fix safety result.

## Installed source fingerprints

Reproduce the version check, guard self-test and source hashes with an existing DSH executable set in `$DshExe`:

```powershell
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/publication-source-hashes.cjs
```

The command reads only the listed installed package sources and does not start an Agent or register any provider. SHA-256 of exact packaged source bytes, to bind line references (no credential or user data):

| Installed package source | SHA-256 |
|---|---|
| `dsh-tools/src/pipeline.ts` | `498d6ca07667c545d38498cb9ddad77a4a49b8a8df24e8735d4da44e12130387` |
| `dsh-tools/src/batch.ts` | `5451e17f844cea8a56b8bf6dfadbf357d3081c4796d0b1046b761a82e4d8e355` |
| `dsh-tools/src/contracts.ts` | `bae0ec829e13e700b1d8b8125e832b5748afbf23a5be86655bbc6efb45cef201` |
| `dsh-session/src/index.ts` | `8941b4c7a45debf2443b0f937830f806130167e3ef53426833f7225dd5a8bb8f` |
| `dsh-session/src/surface.ts` | `b549e49ed9c0df3607b7e61391cc2d8eaba59ba2410930c83527b9091a8495e5` |
| `dsh-agent-loop/src/agent.ts` | `6fa6bd4c0ab2aaea988b92a3fd079fa38271f4b8065ec325a6ab09ec93eb13c8` |
| `dsh-agent/src/runtime-types.ts` | `2efd41d7b0e1c52d3b1cada23c4af63d9f6cd58f62812bdc9147bbfb282e3203` |
| `dsh-llm/src/index.ts` | `45f7d934bedb3d72474a384ba75dca7ea2ae4c4439c164b91c87da313ec8970f` |
| `dsh-compaction-basic/src/region.ts` | `295b53cc9e924f7cb2e843e0d0d296e89ead73da2aab9790282db30736e2e063` |
| `dsh-compaction-basic/src/summarizer.ts` | `4f16b70148ffc9042e51bba2b0a8f3b35da55fcaba28d0c8cbf36102c9eecc99` |
| `dsh-llm-retry/src/index.ts` | `3e16b7603771fcf4476d7e07ae1fd2715bb5bfd8fa7afe6bcb431f02aa149c8e` |

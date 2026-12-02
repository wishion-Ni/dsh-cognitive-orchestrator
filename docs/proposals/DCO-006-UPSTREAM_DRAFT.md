# Draft: host-controlled per-target disclosure of sensitive tool results

**Unpublished draft for owner and public-disclosure review. Do not submit as an issue or pull request without separate authorization.** This draft describes a general host capability; it does not depend on a particular application, account or model provider.

## Problem

A tool can create a result while a grant is valid, but a later observer, session append, request construction, retry or compaction can occur after the grant changes. Tool-local checks cannot make an arbitrary later consumer's handoff atomic with the grant decision. Some applications need an authorization decision for each specific destination, while ordinary session history and observers must never receive the protected body.

## Minimal synthetic reproduction

Using the actual host loop, a scripted offline model, synthetic grants and the literal string `SYNTHETIC_SENTINEL`:

1. Tool completes with a protected candidate while the synthetic grant is valid.
2. Register a normal result observer which invalidates that grant as result notification occurs.
3. Let batch settlement append and the next request be assembled.
4. Inspect observer input, session events, logs and assembled requests.

Current source ordering makes this a meaningful race: [the alpha pipeline materializes/finalizes and notifies](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/pipeline.ts#L455-L489), while [batch awaits completion before settlement](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/batch.ts#L138-L147). A prior local rc runtime reproduction is separately documented by its implementer; this alpha example is an illustrative source-based scenario, not a claimed alpha test run.

Expected for a protected result: untrusted observer and durable history never contain the sentinel; after revocation, no later sink receives it. Any observer that was already legitimately given plaintext before revocation has already seen it and cannot be made to unsee it. Successful authorized delivery should make useful content available to its intended consumer without a mandatory extra model request.

## Requested general capability

Allow a trusted host-owned producer to capture bounded candidate bytes and an immutable policy binding, and return a host-provenance opaque reference. Tool results, general event observers and durable history hold only safe status plus that reference. The host must never treat a model-authored or echoed string as a trusted reference, and possession of a reference alone conveys no permission. No model-accessible generic file read or ordinary second tool returning protected bytes should bypass the policy.

For each concrete sink, perform a final deterministic authorization check and a local trusted-sink acceptance as one serialized operation with cancellation, revocation and policy updates. The check must include authenticated origin and target, purpose, session, task and invocation identity, content digest, input/policy versions, expiry and publication generation. These fields should be generic host-provided context and policy bindings, not application-specific logic. An unknown, stale, ambiguous or unauthorized state fails closed. The host should expose a clear way to construct a request for a trusted consumer without exposing the bytes to unrestricted events, logs or cached session projections.

The local acceptance boundary must specify callback/reentrancy ordering and not yield between the last check and acceptance. It is not a guarantee of remote receipt, atomic network transmission, withdrawal of already-disclosed data, or external-effect rollback. If a downstream adapter or compactor cannot enforce its own disclosure boundary, it must receive safe placeholders.

## Lifecycle and compatibility

- Store is bounded by configured bytes, entry count and lifetime; over-capacity, invalid input or unavailable store fails closed. Untrusted output must not leak into overflow previews or error paths.
- Model-visible identifiers are not bearer permissions. Bind to agent/session, logical work and execution attempt, input and result digests, current grant, policy version, expiry, cancellation and generation. Revalidate on each target handoff.
- Duplicate delivery IDs must not duplicate local handoff; each retry is a separately authorized host intent. Replay of historical markers does not restore access. Forks inherit at most inert markers unless host policy explicitly provides fresh child-scoped authority.
- Compaction/summarization and derived output retain sensitivity; ordinary caches, events and logs contain no protected body. A missing qualified compaction target produces a safe placeholder.
- Invalidate and release on expiry, cancellation, revocation, failure and disposal. Conservatively reject unconsumed references after restart; do not promise physical memory erasure.
- Preserve ordinary tool and agent behavior when this capability is unused; make non-sensitive existing tools opt-in unchanged.

## Minimal offline test matrix

| Case | Required assertion |
| --- | --- |
| Valid complete and partial results | Only the authorized target receives correct body and remaining-work data, at its checked local handoff. |
| Revoke/cancel at observer, before append or before target | Sentinel absent from unauthorized observer, durable history, logs and target; no later handoff. |
| Reentrant invalidation during handoff | Specified serialization produces either denial or a previously authorized acceptance, never an unverified intermediate outcome. |
| Forged, model-echoed, expired, cross-session/agent, stale generation or changed input/version | Fail closed without exposing body. |
| Retry, duplicate, replay, fork and compaction | Each target and attempt is checked; no implicit inheritance or duplicate local delivery; derived output remains protected. |
| Limit, overflow, escaped and multibyte content; errors, disposal and restart | Bounded store, no preview/fallback leak, no stale access; safe cleanup and conservative restart. |
| Unprotected task | Existing tool results and requests work unchanged, with no unnecessary model or routing request. |

Tests must use the actual host and an offline scripted adapter, record the host version and inspect all relevant sinks. A policy mock alone cannot establish a host-level guarantee.

## Potential implementation areas and cost

The generic extension likely touches tool result representation and provenance, batch/session settlement, a bounded host-owned store, authorized request/adapter handoff, cancellation/expiry handling, compaction and tests. The exact API and module split require maintainer review. Existing [spill service](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/spill/spill/src/index.ts#L1-L12) is useful prior art for storage, but [current spill policy](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/spill/spill-policy/src/index.ts#L93-L130) may retain previews or inline content on failure and does not itself provide this security contract.

Compatibility and ongoing maintenance would include each sink, session replay, compaction and adapter changes, plus race and security regression testing. Record request counts, actual request/schema/reference bytes, store size and lifetime, per-handoff checks, cache effects and unknowns in reproducible offline benchmarks. No measured token or monetary savings are claimed.

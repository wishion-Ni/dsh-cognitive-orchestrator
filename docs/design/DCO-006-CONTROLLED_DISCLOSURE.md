# Controlled disclosure: proposed minimum host contract

**Draft only.** No implementation, host API availability, runtime behavior or security certification is asserted. This proposal is conditional on owner decision, upstream support and independent review. ADR-0004 remains in force and DCO-006 remains blocked. Prior evidence and the version-scoped upstream investigation are linked from [ADR-0005](../decisions/ADR-0005.md).

## 1. Security and trust boundary

The model supplies a delegation request only; it cannot mint grants, references, bindings or trusted target identities. The host accepts a candidate only after the existing DCO-005 control path permits it. Candidate content includes the answer, partial output, remaining-work text, manifest fields that reveal content, and any sensitive derived material. Tool results, ordinary observers, durable session events, logs and cached projections contain only reviewed safe status and a host-origin opaque marker. Even a digest or identifier can reveal information: expose only metadata classified safe for the intended audience.

The host stores the complete candidate in bounded host-controlled memory. The marker is an unguessable identifier (recommend at least 128 random bits), not a bearer authorization. A syntactically identical string made or copied by a model must not become a trusted record. Association with the genuine tool call, provenance and immutable binding must be maintained out of band by the host, not inferred by scanning message text. No ordinary model-accessible read/grep, second tool returning the body, plugin callback or log path may expose the store.

## 2. Illustrative types, not existing DSH APIs

```ts
type SafeRef = { kind: 'host-result-ref-v1'; id: string };
type TrustedTarget = { sinkId: string; purpose: string; agentId: string;
  sessionId: string; audience: string };
type Binding = {
  taskId: string; agentId: string; sessionId: string;
  logicalId: string; attemptId: string; candidateDigest: string;
  grantId: string; policyVersion: string; inputDigest: string;
  inputVersion: string; providerVersion: string; expiresAt: number;
  publicationGeneration: string; classification: string;
};
// Only the trusted host constructs authority, bindings, sinks and delivery IDs.
interface ProposedHostDisclosure {
  capture(authority: HostAuthority, bytes: Uint8Array, binding: Binding):
    { kind: 'stored'; ref: SafeRef } | { kind: 'unavailable' };
  deliver(authority: HostAuthority, ref: SafeRef, target: TrustedTarget,
    deliveryId: HostDeliveryId): { kind: 'accepted' | 'unavailable' };
  invalidate(authority: HostAuthority, reason: InvalidationReason): void;
}
```

HostAuthority, HostDeliveryId and InvalidationReason stand for host-internal typed objects, not model-supplied strings or an exposed public tool. The interface is illustrative: `deliver` must not return plaintext to arbitrary callers. Only an approved host-owned sink may accept it. Identifiers in the example stand for authenticated host identity, not user-provided display names. The host must associate `target` with a registered concrete consumer and purpose; trusted sinks must not forward plaintext to unauthorized observers, logs or caches.

For every delivery, check host provenance, task, agent and session identity, logical and attempt IDs, candidate digest and completeness, input digest and version, policy and adapter versions, live grant and scope, target and purpose, expiry, cancellation/revocation, current publication generation, and any consumption rules. Recompute or securely bind the candidate digest to canonical bytes; validate the current input, not just an old assertion. Missing authority, ambiguous identity, unknown policy, unverifiable input or clock, failed verification and unavailable sink all deny. Grant policy is host-authoritative; model labels cannot broaden it.

## 3. Linearization, delivery and revocation

The host serializes the final validation, delivery reservation and **local trusted-sink acceptance** with revocation, expiry, cancellation and publication-generation updates. There must be no asynchronous yield or untrusted or reentrant callback between validation and this local acceptance; any reentrant state change must be serialized with a specified order. A trusted sink must supply a bounded synchronous acceptance operation under that discipline, without logging or broadcasting plaintext. If this is impossible, the host must not claim this contract for that sink.

If revocation linearizes first, deliver only safe unavailable state. If sink acceptance linearizes first, that local disclosure was authorized and cannot be retrospectively undone. A trusted adapter's local acceptance is distinct from a remote provider receiving bytes. A later network write, observer, transport, compactor or other sink is an additional disclosure requiring its own enforceable boundary; no claim is made of cross-network atomicity, guaranteed remote receipt, remote recall, or rollback of external effects. If a downstream sink cannot enforce the check, do not send it the plaintext. Passing an object to an unrestricted callback is already disclosure.

The ordinary `tools/result` observer and durable session append get safe status/ref only. A coordinator request may receive the candidate in the existing next request assembly path **only** if the host and its actual adapter jointly provide the contract at the concrete sink boundary. An early tool finalizer, a cached session projection or a pre-request callback alone is insufficient. No claim is made that current DSH supports this.

## 4. Lifetime and repeated use

- Use explicit configurable per-result byte, total-byte, entry-count and lifetime limits; count complete serialized output including remaining text, metadata and JSON escaping. Reject on full capacity, oversize or store failure; do not fall back to inline plaintext. Eviction of a live record needs explicit policy, not silent success.
- A host-issued delivery ID identifies one intended local handoff. Duplicate consumption must not silently re-deliver; a retry requires a fresh authorized host intent and a fresh final check. This is in-process deduplication, not exactly-once external effects. A previously accepted disclosure remains accepted even if a later retry is denied.
- Retry and replay never obtain plaintext merely from a historical marker. Reauthorize each target and attempt. A fork inherits at most inert safe markers; a child cannot resolve the parent's binding. A future explicitly authorized child-specific rebinding would be a distinct design and check.
- Compaction and summarization receive safe placeholders unless a specific compaction sink independently qualifies and passes the same gate. Any output, summary, log or derivation influenced by restricted plaintext remains potentially sensitive and requires its own policy; authorization to one target does not declassify it for another.
- Invalidate on expiry, grant or policy change, input/version change, cancellation, generation change, error, uninstall or explicit cleanup as appropriate. Use monotonic elapsed time within the process as well as expiry policy; fail closed if clock or state is uncertain. Release memory promptly and remove indices; managed runtimes cannot promise physical erasure, swap elimination or forensic deletion.
- Restart loses volatile authority and rejects prior unconsumed references by default. Persisted safe markers may report unavailable; no automatic rehydration, cross-process recovery or plaintext persistence is assumed. Bind old references and old callbacks to their own generation so they cannot affect a new task.

## 5. Required verification before any adoption

With the actual isolated host and synthetic sentinel data, verify positive full and partial delivery and useful next-request content, then separately assert absence of the sentinel from unauthorized observers, durable events, logs, projections and requests. Exercise cancellation/revocation before finalization, at result observer time, between finalization and append, and immediately before each concrete sink; input/version changes, expiry, generation change and unknown state; cross-agent/session/fork refs; forged or model-echoed markers; duplicate consumption; retry, replay and compaction; stale callbacks; capacity, escaping and store failures; cleanup, disposal and restart. Interleave revocation with a synchronous sink, including reentrant callbacks. Assert both allowed orderings: a prior revocation blocks, while a prior authorized local acceptance is not falsely described as recalled.

The test must inspect actual sink boundaries and all relevant host outputs, not only a mock runtime or receipt. A mock may test deterministic policy and lifecycle but cannot demonstrate that a real host, adapter or transport implements the atomic handoff.

## 6. Cost and operational evidence plan

Ordinary tasks create no controller, candidate store, reference, router or extra request. Record B0 native, B1 enabled/no delegation and B2 one synthetic delegated result: request and tool-call counts; actual assembled prompt, catalog, schema, marker and result bytes; per-reference metadata and peak/live store bytes, retention and cleanup; per-delivery check time and counts; retry, compaction and cache effects; and measurement method and unknowns. Compare equivalent tools and tasks. No extra routing model call or mandatory second read turn is designed. Token savings, cost reduction and production performance are unmeasured and must not be asserted.

# DCO-007 offline durable coordination

This is a synthetic Mock-only implementation for review, not a real-provider gateway. Node 24.22.3 supplies experimental `node:sqlite` (SQLite 3.54.1). The installed DSH 0.2.2-rc.5 synthetic fixture reports Node 24.21.0 and SQLite 3.53.4. No dependency was installed.

## Ownership and recovery

The trusted launcher, not the model, chooses a stable private local root and whether the task is genuinely new (`create`) or is expected to exist (`resume`, the default). A durable catalog and separate SQLite lifetime writer lock cover that root. The current implementation intentionally allows one task/resource domain per trusted root: a different task, provider, resource, grant or configuration cannot create an alternate domain in that root to bypass an unresolved reservation. Reusing the task with changed binding is rejected; grant renewal and migration are not implemented.

For known existing work the host must always select `resume`; missing catalog, expected task directory, marker, ledger, row or corrupt state refuses recovery. Explicit `create` rejects an existing catalog entry, even when its ledger/marker are missing. A completely erased catalog, marker and task directory, or a new root supplied by a malicious or mistaken full-privilege launcher, cannot be distinguished from genuinely new work without an independent persistent owner registry. Therefore correctness depends on the trusted host pinning the root and lifecycle choice outside model control. This is **not** a claim that arbitrary filesystem deletion, host configuration replacement, power loss, network filesystems or hostile local processes are contained.

## Exact dispatch and settlement

The existing `OfflineController` performs normal authorization and allocates its actual logical/attempt IDs. A trusted synthetic journal receives that exact validated packet and commits the identity, authorization binding and budget reservation synchronously **before** `MockProvider.start`. No predicted core IDs or post-dispatch inference are used. The durable ledger stores request/input digests and identifiers only, not bodies, Session data or credentials. A per-controller synthetic UUID distinguishes process-local core IDs after restart.

- Authorization denial or journal failure before dispatch causes zero Mock dispatch.
- The Mock's explicit `sent:false` is the only path that settles a known not-sent attempt and refunds; failure to persist that fact keeps the attempt unknown and reserved. Generic errors are not evidence of non-dispatch.
- Complete reported/actual synthetic usage records input-plus-output once; reasoning is a subset of output. Missing or estimated usage remains unknown and reserved. Unknown/recovered intents block new dispatch and automatic retry.
- Durable settlement is committed before a candidate can be constructed by the core. On settlement failure, the core enters `unknown_in_flight`; no candidate may be released, integrated or accepted. Cancellation persistence failure still stops/fences the exact core attempt and does not refund.
- Durable review and retry are deliberately rejected. The review reserve remains unavailable to regular work; independent acceptance is unchanged and cannot be granted by the model.

An exact unresolved attempt may be reconciled only with a host-owned synthetic evidence verifier and, for an in-process Mock, the core's own quiescence check. Test evidence from a synthetic child exiting is **not** proof that a real external provider, remote operation or process tree has stopped. The verifier itself is trusted fixture code, not a real attestation. No exactly-once external effect, rollback, distributed fencing or real billing guarantee is claimed.

## Reproduction

Run the 153-test command in `docs/evidence/DCO-007.md`; run installed-host fixtures serially with the guarded `scripts/run-dsh-offline.ps1`. `durable-managed-host.cjs` reuses the accepted managed tool, release authority and scripted adapter, lazily constructing the durable controller only for delegation. It covers ordinary path, exact committed attempt, intent failure, settlement failure, cancelled attempt and retry denial. Its database is inside the existing disposable test state. It is not a production launcher and does not change the installed DSH application.

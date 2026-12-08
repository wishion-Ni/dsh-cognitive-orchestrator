# DCO-MVP recovery — bounded offline preparation

> Historical baseline below describes the earlier reviewed revision. R1 and R1-COMPLETION extend it with a default-disabled official-process boundary, native DSH startup and operator workflow; see the appended evidence and current runbook for scope and outstanding limits.

Baseline `3ae6252e2f53da0f0e2b835e817539a0127a4017`. This is a partial offline preparation, not a complete real Claude/DSH integration and not live-ready. DCO-007–009 remain blocked; existing task records and the admission HOLD remain unchanged.

## Reuse and provenance

The synthetic R6 adapter, usage parser, Windows process runner, fixed inert child and their focused tests were copied byte-for-byte from frozen PR #7 at `4abd9e67c2b97e0396b984adcbdb0290c1080184`; their Git blob identities were checked during transfer. They accept only a fixed synthetic executable/fixture and a bounded input; they cannot invoke official Claude. The response and usage contracts are deliberately synthetic and real version-specific compatibility remains unverified.

The existing DCO-005/006 controller, managed DSH tool and synthetic release authority are unchanged. The DCO-010/011 scripted Skill/host fixtures and DCO-012 evaluation contracts are unchanged. The new trusted-host test gate implements Off, Manual and Auto selection only for synthetic cases, with explicit status and quota suspension. Its fixture error codes are deliberately synthetic: no actual CLI quota or authentication message mapping is established.

The guarded DSH fixture composes the existing managed host with a hand-authored synthetic process observation parsed by the copied adapter. Its response enters the existing Mock controller and release boundary; this is not an official subprocess inside DSH. Separately, the copied R6 tests run the fixed inert child under bounded stdin/stdout/stderr, timeout and cancellation controls.

## Remaining implementation gap

Main's `OfflineController` constructs only `MockProvider`, and the accepted DSH publication path requires `SyntheticReleaseAuthority` with synthetic identity. The reviewed R6 runner is fixture-only; the reviewed official standalone path in PR #7 is tied to a fixed private diagnostic, its private host approval and ledger, and is not a general DSH adapter. It cannot be transferred as a general real provider without changing those authority and publication boundaries or bypassing the frozen historical state. This branch does neither.

Consequently no official CLI process is wired to DSH, real quota/authentication classification and response parsing are unverified, and the future smoke test is not executable from this branch. The shortest credible next step is independent review of the proposed P0 policy, followed by a separately scoped implementation/review of the exact official-process-to-existing-DSH authority and release seam under the adopted policy; no actual activation follows automatically. If preserving the accepted durable boundary conflicts with the no-new-ledger constraint, that conflict must be resolved explicitly, not hidden behind the synthetic gate.

See the [policy proposal](../decisions/ADR-0011.md), [future runbook](DCO-MVP-LIVE-RUNBOOK.md) and [evidence](../evidence/DCO-MVP-RECOVERY.md).

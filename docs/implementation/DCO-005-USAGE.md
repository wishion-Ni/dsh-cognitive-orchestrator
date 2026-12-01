
# DCO-005 offline core: run and scope

This is a synthetic in-process M1a/M1b reference implementation, not a DSH plugin, isolation boundary or live provider. It accepts only the built-in mock and synthetic data/recipient classifications. Constructor and host-control methods model trusted host operations; no model-facing transport exists in this task. Real host isolation, durable grant issuance and enforcement remain future gates.

## Runtime and tests

Node.js 24.22.3 was used. Node 24 executes erasable TypeScript syntax directly using its bundled type-stripping support. No TypeScript compiler/type checker is available here; **static type checking was not performed**. Runtime validators and executed tests enforce the implemented contracts. No dependencies, package manager, build step or installation are required.

From the repository root:

    node --version
    node --test tests/core.test.ts tests/network-guard.test.ts tests/remediation.test.ts tests/race.test.ts

Expected: Node v24.22.3 (or a separately verified compatible Node 24), 54 tests passed, zero failed or skipped, exit code 0. The network guard intercepts socket/DNS/fetch during a synthetic fixture; it is not an operating-system network boundary.

## Minimal programmatic flow

    import { OfflineController } from './src/delegate.ts';
    import { fixture } from './fixtures/synthetic.ts';

    const { options, request } = fixture();
    const controller = new OfflineController(options);
    const candidate = await controller.submit(request);
    const integrated = controller.integrate(candidate.logicalId);
    // integrated.accepted is false. Separate host review and acceptance are required.

routeOffline(false, factory, request) returns directly without creating a controller or provider. This is a structural fixture, not a measured DSH fast path. OfflineController supports only the built-in mock; the host selects a synthetic scenario. A model request cannot specify a grant, budget, provider or scenario.

The controller's single-process state is in memory. It reserves attempt/logical capacity, including a protected review slice, records host-generated logical/attempt IDs, and keeps ambiguous calls in unknown_in_flight. Unknown usage retains an uncertain reservation. Cancel, revoke, timeout and changed inputs fence later promotion; unknown quiescence blocks dispatch until explicit synthetic reconciliation. Reconciliation is only a simulation hook and does not prove that a real process stopped. Resume is refused. No external effect, exactly-once execution, automated rollback or real security boundary is promised.

Review requires a different synthetic reviewer, matching revision and criteria; an explicit host acceptance operation is required for an integrated candidate with pinned PASS. These APIs model authority separation in a trusted in-process test harness; no authentication or real independent reviewer is implemented.

Usage includes source, timestamp, coverage, input/output/reasoning and separately labelled estimated/actual amounts. Unknown values use null; reasoning is already part of output. No subscription quota or actual invoice is inferred. DSH contextBreakdown is heuristic and tokenMeter is a replay estimate; neither is a billing source.

Do not use this module for live dispatch. DCO-006 integration, provider authentication/terms/billing, Windows containment, durable dispatch/reconciliation, real model use and benchmarks remain separately gated.

## Review reserve and pinned candidate

A review-mode request is discretionary unless the trusted synthetic host explicitly authorizes the reserved slice for an already integrated candidate and the exact review request:

    const reviewRequest = { ...request, mode: 'review' };
    const reviewAuthorizationId =
      controller.authorizeRequiredReview(candidate.logicalId, reviewRequest);
    const control = {
      override: false, reason: '', retryLogicalId: null, reviewAuthorizationId
    };
    const reviewerRun = await controller.submit(reviewRequest, control);

Authorization is single-use and binds candidate logical/attempt IDs, artifact ID, SHA-256, revision, criteria and the normalized request. The mock receives a bounded, hash-checked snapshot of authorized synthetic inputs and the candidate text. The reviewer record must include the candidate's revision, logicalId, attemptId, artifactId, sha256, reviewer, criteria and verdict. A reviewer result for another candidate cannot authorize acceptance. The host and reviewer are synthetic trusted interfaces; this does not establish human authentication.

Synthetic reconciliation is permitted only for an already settled stopped/unknown run with confirmed mock quiescence. Running calls cannot be reconciled. Dispatch intent is recorded before the mock start; only an explicit before-send result releases unused counters, whereas an exception retains the reservation and blocks further dispatch. An active deadline timer keeps a standalone pending call alive until it settles or is stopped.

Only reported/actual complete token observations with both input and output can release the synthetic resource reservation. Partial, unknown or estimated measurements keep it. This tracks local synthetic reservations, not monetary caps, invoices, real subscription quota or external process effects.

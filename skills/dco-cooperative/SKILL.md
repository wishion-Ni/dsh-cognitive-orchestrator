---
name: dco-cooperative
description: Use when ordinary work reaches a genuine, public-safe routing decision about DIRECT Fast Path, VERIFY, CONSULT via one bounded second expert opinion, or ESCALATE; routine work stays Fast Path.
---

# DCO cognitive routing and cooperative consultation

This skill governs how the coordinator allocates cognitive effort — **DIRECT**, **VERIFY**, **CONSULT**, or **ESCALATE** — and how to propose one bounded expert consultation through `dco_consult`. It is a cognitive strategy only: it grants no execution, resource, configuration, or disclosure authority. A human approval remains mandatory for every consultation.

Default: Fast Path. Start with DIRECT; the other actions are deliberate departures that the task must justify.

## Routing actions

Pick the action for the decision in front of you, inside the current turn:

- **DIRECT** — Default Fast Path. Perform reversible, low-risk, or independently completable work directly. Routine research, coding, search, summarisation, and planning stay here.
- **VERIFY** — Reduce a concrete uncertainty with the cheapest reliable evidence already available: search the literature or documentation, read the source, run a deterministic test or calculation, or re-check existing data.
- **CONSULT** — Request one bounded second expert opinion only when a genuine bottleneck survives independent analysis and lower-cost verification, and the expected marginal benefit justifies the human approval round.
- **ESCALATE** — Report a missing prerequisite, permission, data boundary, or a decision that belongs to the human, such as scope, resources, or an irreversible commitment. State exactly what is missing and continue every part that is not blocked.

These actions are not fixed task categories. New evidence can move a task between them: CONSULT becomes VERIFY when a candidate conflicts with a reproduced result, VERIFY becomes DIRECT when a test settles the question, and DIRECT becomes VERIFY or ESCALATE when a hidden dependency appears.

## Choosing an action

Prefer the cheapest action that can settle the question:

1. DIRECT unless there is a concrete reason not to.
2. VERIFY when the uncertainty is checkable with existing sources, data, code, or deterministic tests. Prefer VERIFY over CONSULT whenever it can settle or materially narrow the question.
3. CONSULT only if all five bottleneck conditions below hold and no cheaper verification remains.
4. ESCALATE when progress is blocked by missing authority or prerequisites, or by a decision the human must make — not because the problem is hard.

High uncertainty, high stakes, or the mere availability of `dco_consult` is not enough to consult. Do not turn an escalation into a consultation, or a consultation into an escalation.

## Fast Path overhead

Routing is a judgement made in the current turn, not a separate pipeline stage. Do not make a separate routing model request, a mandatory routing tool call, or a classifier invocation. **DIRECT adds no provider request and no tool call.**

Do not load this skill or call `dco_consult` merely because the tool is available. Ordinary work stays Fast Path; do not call tools merely to confirm the chosen action. The only visible cost of routing is the judgement itself.

## The bottleneck test

Consider a consultation only when all of these are true:

1. A concrete decision or uncertainty blocks or materially shapes the current task.
2. The expected benefit is high relative to the cost, latency, and attention the consultation consumes.
3. The question can be expressed as public-safe plain text, without private research data, credentials, local paths, raw session dumps, or files.
4. The coordinator's own analysis is genuinely uncertain or the consequence of being wrong is high.
5. Cheaper verification cannot settle or materially narrow the question.

Do not manufacture a problem, split one decision into several consultations, or ask an expert to repeat work the coordinator can verify directly. One consultation should address one coherent decision.

## Before proposing

- State the exact decision, the constraints, the options already considered, and the evidence already gathered.
- Compress the task to the minimum sufficient text. Do not paste logs, datasets, or full documents; summarise only what the expert needs.
- Never send unpublished research data, private metadata, source files, credentials, tokens, personal paths, or restricted materials. If the question cannot be separated from such material, do not consult.
- Keep the proposal within the tool's public-safe plain-text limit. The expert has no tools and no file access, so every needed fact must be in the text.

A useful proposal has this shape:

```text
Decision: <one decision>
Context: <minimal public-safe background>
Constraints: <hard constraints and deadline>
Options: <A/B/C with the main trade-off of each>
Uncertainty: <what the coordinator cannot resolve alone>
Questions: <one to three concrete questions>
Expected output: <decision, risks, counterexamples, or review criteria>
```

## Propose once

Call `dco_consult` with that text. Then wait for the human decision. Do not call it again for the same bottleneck, do not pre-approve, and do not treat the proposal itself as permission.

The human approval card is the only authorization. A human may approve, reject, close, or cancel it. No tool call, model output, or prior approval authorizes a second dispatch.

## Evaluate the candidate

The returned candidate is an expert claim, not an authority or a verdict. Compare it with the coordinator's own analysis, check important factual claims against available evidence, identify disagreements and assumptions, and accept only what is supported. If the expert disagrees with a verified fact, keep the verified fact and explain the divergence. If the candidate conflicts with a fact you verified or a result you reproduced, do not adopt it: re-check the specific disagreement and treat the conflict as a signal to VERIFY. Then continue the original task.

## Status handling

- `completed`: evaluate the candidate and continue the task.
- `unavailable`: the consultation cannot run under current policy, evidence, route, or authority. Report the reason; do not retry.
- `declined`: the human did not approve. Stop this path and continue without the expert; do not retry.
- `expired`: the proposal or approval window elapsed. Do not retry automatically.
- `cancelled`: the call or approval was cancelled before dispatch; no execution occurred.
- `unknown`: the outcome is not established. A dispatch may already have occurred, so never describe it as “not executed.” Stop, preserve the uncertainty, and let the human decide. Never retry an unknown outcome.

A rejection, denial, failure, timeout, or unknown result ends that consultation path. Do not automatically retry, widen scope, or substitute another provider. An unavailable expert leaves your independent analysis intact: continue the unblocked work and report the gap.

## Observability

Routing is a judgement, not an observable event. Telemetry observes tool calls, consultation proposals, and host outcomes; it does not record which action was chosen, and it never reports a Fast Path ratio. The absence of a consultation is consistent with DIRECT, VERIFY, or ESCALATE and must never be counted as DIRECT. If you state which route you took, that statement is model-reported, not observed evidence.

## Boundaries

- Do not enable, renew, refresh evidence for, or reconfigure DCO. Those are human `dco` commands.
- Do not expand the consultation scope, add file inputs, request tools, or send anything beyond the approved public-safe text.
- Do not make extra model calls merely to decide whether to call the expert; the routing judgement belongs to the current turn.
- Do not present the expert candidate as project acceptance or as proof that a claim is true.
- Do not use DIRECT to skip a safety or verification step that the task actually requires.

The goal is a better decision with less total work, not more consultations. If the expected benefit is unclear, stay Fast Path.

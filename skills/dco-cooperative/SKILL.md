---
name: dco-cooperative
description: Use when ordinary work reaches a genuine, public-safe cognitive bottleneck where one bounded second expert opinion could change the plan; ordinary work stays Fast Path.
---

# DCO cooperative consultation

This skill governs whether and how to propose one bounded expert consultation through `dco_consult`. It is a cognitive strategy only: it grants no execution, resource, configuration, or disclosure authority. A human approval remains mandatory for every consultation.

## Default: Fast Path

Handle ordinary work directly with the coordinator. Do not load this skill or call `dco_consult` merely because the tool is available. Most tasks, including routine research, coding, search, summarisation, and planning, are Fast Path tasks.

## The bottleneck test

Consider a consultation only when all of these are true:

1. A concrete decision or uncertainty blocks or materially shapes the current task.
2. The expected benefit is high relative to the cost, latency, and attention the consultation consumes.
3. The question can be expressed as public-safe plain text, without private research data, credentials, local paths, raw session dumps, or files.
4. The coordinator's own analysis is genuinely uncertain or the consequence of being wrong is high.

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

The returned candidate is an expert claim, not an authority or a verdict. Compare it with the coordinator's own analysis, check important factual claims against available evidence, identify disagreements and assumptions, and accept only what is supported. If the expert disagrees with a verified fact, keep the verified fact and explain the divergence. Then continue the original task.

## Status handling

- `completed`: evaluate the candidate and continue the task.
- `unavailable`: the consultation cannot run under current policy, evidence, route, or authority. Report the reason; do not retry.
- `declined`: the human did not approve. Stop this path and continue without the expert; do not retry.
- `expired`: the proposal or approval window elapsed. Do not retry automatically.
- `cancelled`: the call or approval was cancelled before dispatch; no execution occurred.
- `unknown`: the outcome is not established. A dispatch may already have occurred, so never describe it as “not executed.” Stop, preserve the uncertainty, and let the human decide. Never retry an unknown outcome.

A rejection, denial, failure, timeout, or unknown result ends that consultation path. Do not automatically retry, widen scope, or substitute another provider.

## Boundaries

- Do not enable, renew, refresh evidence for, or reconfigure DCO. Those are human `dco` commands.
- Do not expand the consultation scope, add file inputs, request tools, or send anything beyond the approved public-safe text.
- Do not make extra model calls merely to decide whether to call the expert; the routing judgement belongs to the current turn.
- Do not present the expert candidate as project acceptance or as proof that a claim is true.

The goal is a better decision with less total work, not more consultations. If the expected benefit is unclear, stay Fast Path.

# DCO-003 — Integration options for DeepSeek–Claude collaboration

Status: evidence for DCO-004. **No architecture is selected here.** DCO-004 compares this report with
DCO-002 and records the decision; this document only characterises the paths that exist on the audited
machine and their cost, policy, permission and observability properties.

Companion: `docs/research/ENVIRONMENT_AUDIT.md`, `docs/research/environment_summary.json`.

## 1. What is being compared

"Integration" means: DeepSeek (through DSH) delegates a scoped piece of work to Claude, receives a
result, and can bound, observe and stop that work — without adding API spend or crediting a Claude
output as authoritative.

Five Claude-side paths were assessed, plus three DSH-side transport options that are relevant if DSH
is the party being driven rather than the driver.

The decisive constraints are not technical. On this machine, Claude Code runs, but **no Claude call is
authorized** until account scope, supported authentication and zero incremental charge are verified
(B1–B4 in the audit). Every path below is therefore technically describable and currently
**blocked for live use**.

## 2. Evaluation dimensions

| Dimension | Why it matters here |
|---|---|
| Integration depth | How much glue DCO must own and maintain |
| Continuation | Whether a child keeps context across calls |
| Permission enforcement | Whether P0–P4 can be enforced on native Windows |
| Cancellation | Whether the parent can reliably stop delegated work |
| Observability | Whether usage, cost and outcome can be recorded |
| Policy exposure | Whether the route is consistent with provider terms |
| Cost exposure | Whether it can create charges |
| Version fragility | Whether the path depends on a moving desktop payload |

## 3. Options

### A. DSH native external subagent — `@deepseek-ai/dsh-subagent-claude-code`

**What exists.** DSH has a first-class subagent seam with named providers. The official Claude Code
provider is published (`0.2.2-rc.5`, MIT) and depends on `@anthropic-ai/claude-agent-sdk@0.3.263`. It
is listed in the installed bundle catalog as an official, **not installed** bundle with a matching
install target. [O/D]

**How it would work.** Mount the bundle in a test profile; the model-facing delegation tool selects
the provider. DSH then owns admission, naming, capacity, lifecycle, parent notification and
cancellation; Claude Code owns its own permissions and tools. [D]

**Strengths.** Smallest added surface: no custom bridge process, no protocol design, result delivery
and cancellation follow the same contract as native children. It is the option most consistent with
`AGENTS.md`'s "prefer DSH-native features".

**Limits.** The provider is **one-shot**: no follow-up input, no cold resume, no continued child
session. DSH's external-provider semantics deliberately leave the permission system to the provider,
so DCO would not gain a unified permission model. Root-cause diagnosis also crosses a package DCO
does not own.

**State.** Not installed; authentication behaviour and policy fit unverified.

### B. Claude Code CLI as a subprocess

**What exists.** `claude.exe` 2.1.331 ships inside the desktop payload; `--version` and `--help` work
offline. The CLI documents `-p`, `--output-format json`, `--json-schema`, `--resume`, `--session-id`,
`--permission-mode`, `--allowedTools`, `--max-budget-usd`, `--mcp-config`, `--settings`, `--bare` and
`--add-dir`; this build lists all but `--max-turns` in help. [O/D]

**How it would work.** DSH (or a small tool) spawns `claude -p` with a task packet, captures JSON,
extracts `structured_output`, `session_id` and usage, and records the result. Continuation reuses
`--resume`. Cancellation uses SIGINT for a finished turn or SIGTERM (exit 143) for process stop.

**Strengths.** No new dependency beyond a binary that already exists; structured output and session
continuation are native; `--max-budget-usd` offers a client-side guard; the protocol is replaceable
later. This is the most portable and inspectable option.

**Limits.** DCO must implement process management, timeouts, output parsing, cancellation and
evidence capture itself. `--bare` drops the subscription login and needs an API key, so the "clean"
mode is the billable one. Native Windows runs commands unsandboxed. The binary path is inside a
desktop app payload and can change on update.

**State.** Runnable; not invoked; policy and billing blocked.

### C. Claude Agent SDK (TypeScript or Python)

**What exists.** The published SDK runs the Claude Code agent loop as a library and exposes hooks,
permission callbacks, sessions and message objects. The official docs govern it by Anthropic's
Commercial Terms and restrict third-party products from offering claude.ai login or rate limits
without approval. [D]

**How it would work.** A DSH plugin or sidecar imports the SDK, drives `query()`, applies a
`canUseTool` callback for per-call authorization, and records `total_cost_usd` / `modelUsage`.

**Strengths.** Best programmatic control: typed messages, in-process cancellation, structured output,
hooks, per-tool approval, and a natural place for the P0–P4 policy.

**Limits.** Heaviest dependency and version coupling; duplicates a runtime that DSH already provides;
same policy question as the CLI, stated even more directly by the SDK documentation.

**State.** Not installed; not evaluated beyond documentation.

### D. Claude wrapped as an MCP server

**What exists.** DSH has an MCP client bridge and manager, but **no MCP server is configured** and no
MCP tool is exposed to the running session. [O]

**How it would work.** A local MCP server exposes a `delegate`/`review` tool that internally calls the
CLI or SDK; DSH mounts it with `dsh-mcp-client`.

**Strengths.** Tool-shaped, discoverable by any MCP client, and separable from DSH's internals. A
useful escape hatch if DSH's subagent seam proves too narrow.

**Limits.** It adds a process and a protocol hop to reach the same CLI/SDK, without solving auth,
billing or Windows isolation. The DSH MCP bridge is also not a sandbox boundary.

**State.** Not implemented; no server exists.

### E. Anthropic Messages API directly

**What exists.** A stable, documented HTTP API with explicit token accounting. [D]

**How it would work.** A DSH provider calls the API with a task packet and tool results.

**Strengths.** Cleanest terms for automation, no desktop dependency, exact token accounting, full
control of tools and stops, and no ambiguity about subscription automation.

**Limits.** Per-token billing. It **violates R03 / zero-additional-charge** unless the user explicitly
authorizes spend. It also bypasses Claude Code's built-in tools and safety layer, so DCO would have to
rebuild tool execution and permissions.

**State.** Not attempted; not authorized.

### F. DSH-side transports (adjacent, not Claude paths)

DSH ships `headless`, `sdk-app`/`sdk-minimal` (stdio JSON-RPC) and `acp-app` bundles, all disabled. [O]

- `dsh --profile headless "<task>"` runs one task, prints the answer, supports `--json` NDJSON events,
  `--session-id` continuation, `--permission-mode`, `--approval-policy ask|never`, `--add-dir`, and
  exits 0/1. [D]
- The SDK and ACP profiles expose DSH over stdio JSON-RPC for another orchestrator.

These matter if the chosen topology is "another agent drives DSH" rather than "DSH drives Claude".
They do not by themselves provide a Claude delegate, and `headless` deliberately disables the saved
credential store and the DeepSeek account consumer, falling back to environment API keys. [D]

## 4. Comparison

| Dimension | A. native bundle | B. CLI subprocess | C. Agent SDK | D. MCP server | E. Messages API |
|---|---|---|---|---|---|
| Installed today | No | Yes | No | No | n/a |
| Added components | Bundle only | Process wrapper | Library + wrapper | Server + client | Provider adapter |
| Continuation | No (one-shot) | Yes (`--resume`) | Yes | Depends on server | Manual |
| Structured output | Provider-defined | Native JSON + schema | Native typed | Server-defined | Native JSON |
| Permission enforcement | Provider-owned | Flags, not OS sandbox | Callback, not OS sandbox | Server-owned | DCO-owned |
| Parent cancellation | DSH-managed | SIGINT/SIGTERM | `interrupt()` | Server-defined | HTTP abort |
| Usage observability | Provider result | JSON usage fields | SDK usage fields | Server-defined | Exact tokens |
| Policy exposure | Agent SDK terms | Subscription/Agent SDK | Commercial Terms | Inherited | Standard API terms |
| Cost exposure | Unverified | Unverified | Unverified | Unverified | Billable |
| Windows isolation | DSH write confinement + provider | CLI unsandboxed | SDK unsandboxed | Server-owned | DCO-owned |
| Version fragility | Pinned to 0.2.2-rc.5 | Desktop payload | SDK version | Own code | API version |

Legend: "unverified" means the account-specific answer is unknown (B1–B3), not that a cost is expected.

## 5. Cross-cutting findings

1. **The blocker is authorization, not plumbing.** Four of the five paths are implementable with
   existing pieces. None can be legally and financially exercised until B1–B4 clear. Building a
   bridge now would produce untestable code and pressure to "just try one call" — the exact failure
   mode `RESOURCE_POLICY.md` forbids.

2. **Native subagent is the smallest technical surface, not the smallest total risk.** It removes
   glue, but it is one-shot and delegates permissions outside DCO's control. The CLI path keeps
   continuation and structured output under DCO's own process management at the cost of that glue.

3. **Windows changes the security answer.** Claude Code runs commands unsandboxed on native Windows;
   DSH confines writes only. Any P2+ delegation needs a separate OS user, Windows Sandbox, container
   or VM, or an explicit decision to accept policy-level confinement only.

4. **Observability is real but not billing.** Both the CLI and SDK expose token counts and estimated
   cost. Those are client-side estimates; DCO must label them as such (R11) and never present them as
   actual billing.

5. **Subscription automation is the crux.** The Agent SDK documentation is explicit that third-party
   products may not offer claude.ai login or rate limits without approval, and points to API keys. A
   personal local tool may or may not fall inside that rule. This is a question for the user and, if
   needed, Anthropic — not something to infer from a successful `-p` run.

6. **MCP is a useful adapter, not a solution.** It relocates the same CLI/SDK call behind a tool
   interface and inherits every auth, billing and isolation property underneath.

## 6. Inputs DCO-004 should weigh

- If the user obtains a clear, written permission for personal subscription-funded non-interactive
  use: **A** is the most DSH-native minimal build; **B** is the most controllable and testable.
- If only API-key use is permitted: **E** is cleanest technically, but requires explicit authorization
  of spend, which contradicts the current accepted constraint.
- If organizational (Team) resources are proposed: stop; B4 applies and no design should assume them.
- Independent of choice: a test profile (`DSH_HOME` redirect plus `--profile`), a mock provider for
  offline development, and an OS-level boundary for P2+ are prerequisites, not options.

## 7. What would change this assessment

| Event | Effect |
|---|---|
| User states account owner and plan | Resolves B1; may narrow B2/B3 |
| Written permission for subscription automation | Unblocks A and B |
| Decision to use API-key billing with a cap | Unblocks E, changes cost ranking |
| WSL2 or Windows Sandbox enabled and verified | Makes P2–P4 enforceable for the CLI/SDK paths |
| `dsh-subagent-claude-code` installed in a test profile and inspected | Replaces provider assumptions with observed behaviour |
| DCO-002 recommends a different orchestration topology | Re-ranks A–F, especially the DSH-side transports |

No option is recommended as final. The audit's obligation is to make the trade-offs explicit and keep
live invocation blocked until the account questions are answered.

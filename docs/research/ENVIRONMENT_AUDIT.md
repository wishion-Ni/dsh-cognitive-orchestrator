# DCO-003 — Local capability and authorization audit

Status: draft for independent review. DCO-004 stays blocked until this report and DCO-002 are accepted.
Date: 2026-11-30
Baseline commit: `dd8f1fb525c486a617363c5961152e5b56ee7aed` (branch `main`, clean tree at start)
Scope: local DSH, DeepSeek and Claude capabilities only. No architecture is selected here.

## 1. Purpose

Establish verifiable engineering facts for a future DeepSeek–Claude collaboration: what is actually
installed, which extension mechanisms exist, how Claude Code can be driven non-interactively, what
account authorization and billing remain unknown, how well Windows isolates a delegated agent, and
whether an independent DSH test profile is feasible. The comparison of integration paths lives in
`docs/research/INTEGRATION_OPTIONS.md`. Third-party project survey is DCO-002 and is not repeated.

## 2. Method and evidence classes

Every statement carries one class:

| Tag | Meaning |
|---|---|
| **[O]** | Observed in this session on this machine: command output, file content, live tool inventory. |
| **[D]** | Documented claim from the installed DSH packages or the official Claude Code documentation, not exercised. |
| **[I]** | Inference drawn from observations, labelled as such. |
| **[U]** | Unknown or blocked; no attempt was made to resolve it by calling a provider. |

Constraints honoured: no credential was read, exported or decrypted; no Claude or other external
model was invoked; no API-key request was sent; no production DSH profile was modified; no package
was installed; no charge was created. The host session is excluded from the audit's external-call
count; account details are withheld. Public documentation was fetched read-only.

## 3. Environment at a glance

| Item | Value | Class |
|---|---|---|
| OS family / build | Windows, `10.0.26200`, x64 | [O] |
| Shell available to the agent | Windows PowerShell 5.1 (Desktop edition) | [O] |
| DSH distribution | Desktop app, `DeepSeek Harness.exe` | [O] |
| DSH app / CLI version | `0.2.2-rc.5` (file version and CLI package agree) | [O] |
| Bundled Electron | `44.7.0` | [O] |
| Bundled Node / pnpm | `24.21.0` / `11.28.5` | [O] |
| Bundled Python payload | `3.12.14` with numpy, pandas, python-docx, python-pptx, openpyxl, Pillow, lxml, XlsxWriter | [O] |
| Active DSH profile | `desktop` | [O] |
| Profile bundles | `@deepseek-ai/dsh-base`, `@deepseek-ai/dsh-web-app` | [O] |
| Mounted plugin entries | 205 (enabled and disabled rows) | [O] |
| Model route | provider `[REDACTED_ACCOUNT_ROUTE]`, model `deepseek-flash`, reasoning effort `high` | [O] |
| Claude Code | `2.1.331`, bundled inside the Claude desktop app payload, not on `PATH` | [O] |
| WSL | not installed | [O] |
| Windows Sandbox / Hyper-V isolation | not verified | [U] |
| Git remote access in this session | `git ls-remote` failed; authentication details withheld | [O] |

## 4. DSH installation and runtime

- The installation is a packaged Electron desktop application, not an npm or source checkout. The CLI
  package `@deepseek-ai/dsh@0.2.2-rc.5` is embedded in the application archive and reports the same
  version as the executable. [O]
- A launcher (`dsh` command shim in the application's runtime directory) boots a profile from
  `$DSH_HOME/profiles`. Its help exposes `--profile`, `--from-default-profile`, `--patch`,
  `--dump-config`, `--dump-config-schema` and a `plugin` subcommand; `dsh --help` exited 0 without
  starting a task. [O]
- The active profile is a small directory of four files: an empty `cordis.yml` root, a user
  `cordis.patch.yml`, a `package.json` listing the profile bundles, and a pnpm workspace file. The
  user patch layer overrides the default model route and several UI settings only. The profile has no
  third-party dependency: `dependencies` is empty. [O]
- The user patch layer is the only local production customization. It was read, not modified. [O]
- Sessions persist as JSONL with a SQLite-backed query projection; token metering, OpenTelemetry
  session telemetry and a product telemetry plugin are mounted. [O]

## 5. Extension mechanisms actually present

DSH composes everything as a Cordis plugin tree. A **profile** is an ordered stack of patch layers:
shipped **bundles**, then the user's `cordis.patch.yml`, then any `--patch` overlay. A **bundle** is a
package that contributes rows (plugin entries) and overrides. `cordis.yml` is the empty root that the
layers patch. This is the native extension mechanism; a plugin is not a separate "extension type". [O/D]

| Mechanism | Implementation present | State | Class |
|---|---|---|---|
| Bundle / plugin | `dsh-plugin-manager`, `dsh-plugin-market`, `dsh-agent-preset`, loader rows | active; plugin mutations require wider permission and were not attempted | [O] |
| Agent preset | `dsh-agent-preset-registry`; shipped `standard`, `ptc`, `minimal`, `cordis` presets | registry active, default `standard` | [O/D] |
| Skill | `dsh-skill` registry, `dsh-skill-office`; session catalog lists 6 skills | active | [O] |
| Workflow | `dsh-workflow-ptc`, `dsh-tool-workflow`, `dsh-ptc-runtime-node` | active in this session; ships JavaScript workflow scripts executed in a sandboxed Node process with `agent()`, `parallel()`, `pipeline()`, `phase()`, `log()` | [O/D] |
| MCP | `dsh-mcp-manager`, `dsh-mcp-client`, `dsh-mcp-resources` | manager active; no MCP server is configured and no MCP tool is exposed to this session | [O] |
| Subagent | `dsh-subagent` service with in-process `spawn` and `fork` backends, `dsh-agent-team` | active; names, depth and capacity are managed by the service | [O/D] |

### 5.1 Subagent semantics that constrain design

- In-process `spawn` and `fork` children are **continuable**: they hold durable sessions and accept
  later messages. External backends — ACP, DSH SDK, Codex, Claude Code — **execute exactly once** and
  reject follow-up input. [D]
- Delegation depth defaults to `1` and live children per tree default to `8`; capacity admission
  rejects with `ACTIVATION_LIMIT_REACHED` rather than queueing. [D]
- Every in-process child receives a fixed delegation scope at creation; it cannot widen its own
  permissions, and operations needing approval are rejected rather than escalated. [D]
- External children appear in the parent's catalog but keep their own permission system; the DSH
  manager owns their lifecycle, cancellation and result delivery, not their internal policy. [D]

### 5.2 Official Claude and Codex subagent bundles

The installed bundle catalog lists two **official but not installed** bundles:

| Bundle | Availability | Install target |
|---|---|---|
| `@deepseek-ai/dsh-subagent-claude-code` | `missing` | `@deepseek-ai/dsh-subagent-claude-code@0.2.2-rc.5` |
| `@deepseek-ai/dsh-subagent-codex` | `missing` | `@deepseek-ai/dsh-subagent-codex@0.2.2-rc.5` |

[O] for the catalog state. The Claude bundle is published on npm at `0.2.2-rc.5` under MIT, described
as a "one-shot Claude Code subagent provider over the official Agent SDK", and depends on
`@anthropic-ai/claude-agent-sdk@0.3.263`. [D, registry metadata] It is **not** installed here, so its
behaviour on this machine is [U].

## 6. Tool surface observed in this session

The running agent is exposed to the native tool set: filesystem read/write/edit, PowerShell with job
control, skills, todos, goal, schedule, subagents (spawn, fork, messaging, listing), workflow,
`web_search`/`web_fetch`, `plugin_manager`, `present`, `ask_user_question`, and workspace dependency
loading. [O]

Not exposed here: any MCP tool, any Cordis inspect tool, and the Claude/Codex subagent tools. [O]

This matters for DCO-004: a Claude delegate could today only be reached through an installed
extension, an external process, or a configured MCP server — none of which exists at present.

## 7. Claude Code: installation and non-interactive interface

### 7.1 Installation

- Claude Code is **not** installed as a standalone CLI on `PATH`. No `claude` command resolves. [O]
- A working `claude.exe` (`2.1.331 (Claude Code)`, exit 0 for `--version`) ships inside the Claude
  desktop application's data payload, alongside a per-version integrity marker. [O]
- The desktop application is installed through a Windows app package: aliases such as
  `claude-desktop.exe` exist in the per-user WindowsApps alias directory. [O]
- A user configuration directory exists (projects, sessions, plans, plugins store, daemon, and
  managed policy files), consistent with prior Claude Code use. Its contents, credentials and session
  transcripts were **not** read. [O]
- Consequence [I]: the CLI's lifetime is tied to the desktop application's payload. Removing or
  updating the app can remove or change the CLI; a DCO runtime must not assume a stable absolute path.

### 7.2 Non-interactive contract

The following is documented for Claude Code and partially confirmed against this build's `--help`
(309 lines, exit 0). Flags listed are documented; a flag absent from `--help` is not proof of absence.

| Capability | Documented mechanism | Confirmed in this build |
|---|---|---|
| One-shot execution | `claude -p "<task>"`, stdin piping, exit 0 success / non-zero failure | `--print` present [O] |
| Output shape | `--output-format text\|json\|stream-json`; `json` carries `result`, `session_id`, usage and `total_cost_usd` | present [O] |
| Schema-constrained output | `--json-schema` with `--output-format json`; result in `structured_output` | present [O] |
| Streaming input | `--input-format stream-json` | present [O] |
| Session continuation | `--continue`, `--resume <id\|name>`, `--session-id <uuid>` | present [O] |
| Permission control | `--permission-mode`, `--allowedTools`, `--disallowedTools`, `--tools`, `--permission-prompts none`, `--permission-prompt-tool` | first four present [O]; prompt flags [D] |
| Bounds | `--max-turns`, `--max-budget-usd` | `--max-budget-usd` present [O]; `--max-turns` [D] only |
| Isolation shortcuts | `--bare`, `--restricted`, `--add-dir`, `--worktree` | present [O] |
| Extension loading | `--mcp-config`, `--agents`, `--settings`, `--plugin-dir` | `--mcp-config`, `--agents`, `--settings` present [O] |
| Cancellation | SIGINT ends the turn; SIGTERM exits 143 and leaves the turn unfinished; SDK `interrupt()` | [D] |
| Usage visibility | per-step `usage`, per-model `modelUsage`, cumulative `total_cost_usd`; all client-side estimates | [D] |
| Credential isolation | `CLAUDE_CONFIG_DIR` gives an account its own settings, history and login | [D] |

Two consequences matter. First, structured output and session continuation are native, so a bridge
does not need to parse prose. Second, `--bare` explicitly does **not** read subscription OAuth
credentials and requires an API key, so "fast, clean, subscription-funded automation" is not a
combination the CLI offers.

## 8. Authorization domains, authentication and billing

### 8.1 Documented authentication routes

Claude Code supports: claude.ai subscription OAuth login (Pro, Max, Ultra, Team, Enterprise), Claude
Console account with or without an API key, Amazon Bedrock, Google Cloud's Agent Platform, Microsoft
Foundry, a self-hosted Claude apps gateway, Anthropic profiles / Workload Identity Federation, and
`apiKeyHelper`. Credential precedence is cloud provider, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`,
`apiKeyHelper`, `CLAUDE_CODE_OAUTH_TOKEN`, profile/federation, then subscription OAuth. [D]

On Windows, stored login material lives under the user profile's `.claude` directory and inherits
that directory's access controls. `claude setup-token` mints a long-lived OAuth token for scripts but
requires a paid subscription plan. [D]

### 8.2 What could be established locally, and what could not

| Question | Result | Class |
|---|---|---|
| Is a Claude CLI present and runnable? | Yes, `2.1.331`, version query exits 0 | [O] |
| Which account is signed in? | Not inspected; the account query was deliberately not run | [U] |
| Personal vs organization ownership of the signed-in resource | Not established | [U] |
| Plan tier / seat / included usage | Not established | [U] |
| Whether non-interactive delegation is permitted for that resource | Not established; policy analysis below | [U] |
| Whether the organization authorized DCO use | Not established; organization resource use remains blocked pending authorization | [U] |
| Expected incremental charge of a delegated run | Not established | [U] |
| Is overage or usage-credit spending possible on this account? | Not established | [U] |

A managed policy artifact exists in the configuration directory, but its presence alone does not
prove organization ownership, and its values are account state that must not be published. It was
therefore not used as an entitlement signal.

### 8.3 Policy constraint that makes this a blocker, not a detail

The official Agent SDK documentation states that, unless previously approved, Anthropic does not
allow third-party developers to offer claude.ai login or rate limits for their products, **including
agents built on the Claude Agent SDK**, and directs them to API-key authentication. The SDK is
governed by Anthropic's Commercial Terms. [D]

DCO is personal-first, and a local orchestrator is not obviously "a product offered to third
parties"; whether this constitutes permitted personal use, or requires API-key billing, is a
licensing question this audit cannot settle from local state. Because a wrong assumption could both
breach provider terms and create charges, the subscription path is recorded as **blocked**, not
assumed usable.

### 8.4 Cost implications

- Subscription usage is included within plan limits; exceeding them can draw on usage credits or
  overage, whose availability is account-specific. [D]
- API-key usage is billed per token. Any live delegation over an API key would violate the project's
  zero-additional-charge rule. [D/I]
- `total_cost_usd`, `costUSD` and per-model costs are client-side estimates built from a bundled price
  table and can drift from the actual bill. They are suitable for budgeting and telemetry, not for
  billing claims. [D]

## 9. Windows permission isolation

### 9.1 DSH on Windows

DSH's Windows backend confines **writes and deletes** of child processes to the workspace plus a
private temporary directory. It combines a capability-SID allow entry, a deny of the ambient
parent-directory delete right, and a Low integrity label that the lowered token must match, so one
granted root cannot reach another. Enforcement is reported as `full` or `partial`. [D]

The guarantee is explicitly partial: it is write-restricted only. A child that must also be
read-confined or network-restricted needs an additional read-side policy or an AppContainer
capability token. Hard links alias file objects, and files ACL'd by another AppContainer tool stay
unreadable. [D]

Observed corroboration in this session: [O]

- The session's file policy was `workspace-write`; writes inside the workspace succeeded, reads
  outside it succeeded, and an operation needing an ACL grant outside the policy required an explicit
  approval prompt.
- Sandbox provisioning initially failed with `SetNamedSecurityInfoW ... grantWrite(<workspace>)`,
  because the workspace directory's discretionary access control did not grant the signed-in user the
  right needed to add the sandbox's own entry. A single approved repair added a full-control allow
  entry for the signed-in user; re-reading showed the missing right present, and the confined
  operation then succeeded. No owner, deny entry or file content was changed.
- A read-only WMI query (`Win32_OperatingSystem`) was denied under the sandbox [O], which shows that
  the sandbox is not merely a write filter in this configuration.

### 9.2 Claude Code on Windows

Claude Code's built-in Bash sandbox runs on macOS, Linux and WSL2 only. **On native Windows, Claude
Code runs commands unsandboxed.** [D] The sandbox also covers shell commands only; built-in file and
web tools, MCP servers, hooks and other child processes run outside it. [D]

WSL is not installed on this machine [O], so the documented Windows sandbox route is currently
unavailable. Windows Sandbox, Hyper-V and container isolation were not verified [U].

### 9.3 Consequence for permission tiers

The `SECURITY.md` P0–P4 ladder cannot be enforced by Claude Code alone on native Windows. P0 (no
tools) and P1 (read) are expressible through tool allow/deny lists and a restricted working
directory, but they are policy-level, not OS-level. P2–P4 would need DSH's write confinement, a
separate OS user, a container or a VM. A CLI allowlist, `cwd` or `dontAsk` is not an OS sandbox — the
project already says this, and the local evidence supports it.

## 10. Independent test profile feasibility

### 10.1 DSH

Feasible in principle without touching the production profile: [D + I from observed launcher]

- `$DSH_HOME` selects the state root (profiles, sessions, credentials, storage). Redirecting it to an
  isolated directory moves the entire test instance away from production.
- `dsh --profile <name>` boots a named profile under `$DSH_HOME/profiles`.
- `dsh --from-default-profile <name>` materialises a custom profile from a shipped template.
- `--patch <file>` adds a per-invocation overlay without editing the profile.
- The shipped `headless`, `sdk-app`, `sdk-minimal` and `acp-app` bundles are present but disabled;
  they are templates for automation profiles rather than new runtimes.

Residual limit: a second DSH profile still runs as the same Windows user and shares the same kernel
and filesystem view. It isolates configuration, sessions and credentials, **not** the OS identity.

### 10.2 Claude Code

`CLAUDE_CONFIG_DIR` gives a separate settings, history and login directory per account, which is
sufficient to keep a test account/context apart from a personal one. [D] It is not an OS boundary
either. Stronger isolation requires a separate Windows user, Windows Sandbox, a container, or WSL2.

### 10.3 What was and was not done

No test profile was created. Creating one would write outside the workspace, and the audit is not
authorized to alter DSH state. The strategy above is a proposal for DCO-004, not an executed step.

## 11. Blockers

| ID | Blocker | Why it blocks | What would resolve it |
|---|---|---|---|
| B1 | Signed-in Claude account identity, ownership and plan are unknown | Entitlement, permitted purpose and billability cannot be established without an account query the audit is not authorized to perform | User states the account, its owner (personal vs organization) and plan, or explicitly authorizes a read-only `claude auth status` |
| B2 | Subscription-funded non-interactive delegation is not established as permitted | Agent SDK policy restricts offering claude.ai login/rate limits without approval; DCO cannot assume personal use is exempt | Explicit Anthropic permission, written confirmation of permitted personal use, or a decision to use API-key billing |
| B3 | Incremental charge cannot be ruled out | Subscription overage/usage credits are account-specific; API calls are billable | Verified plan limits and overage setting, or explicit user authorization of a bounded spend |
| B4 | Organization resource use blocked pending authorization | Separate trust and billing domain; authorization not established | Written organizational authorization plus a supported auth route |
| B5 | Native Windows isolation is insufficient for P2–P4 | Claude Code runs unsandboxed on native Windows; WSL absent | Separate OS user, Windows Sandbox/VM/container, or accept policy-only confinement |
| B6 | GitHub write capability unavailable in this session | `git ls-remote` failed; authentication details withheld | Owner-operated push, or connector-based upload after disclosure review |

B1–B4 are authorization blockers: per `RESOURCE_POLICY.md` and `AGENTS.md`, they fail closed and
prohibit live Claude invocation.

## 12. Unknowns

- Whether the installed desktop payload's CLI is the intended long-term integration point, or a
  temporary bundle.
- Whether `dsh-subagent-claude-code@0.2.2-rc.5` authenticates through the local Claude Code login or
  requires an API key; its Agent SDK dependency makes the policy question in B2 apply.
- Whether installing that bundle into a test profile is permitted and reproducible offline.
- Actual Claude Code sandbox support on this Windows build under WSL2 (WSL is absent).
- Windows Sandbox / Hyper-V availability and usability for delegated runs.
- Real token usage and latency of any future Claude delegation; no measurement exists.
- Whether the desktop app updates replace the bundled CLI version without notice.

## 13. Sanitization and limits of this report

Removed or generalized: user and machine names, account identifiers and e-mail addresses, absolute
personal paths, credential and session contents, raw tool output, and internal configuration values.
Paths appear as `$DSH_HOME`, `%USERPROFILE%`, `%LOCALAPPDATA%` or `<DSH_INSTALL_DIR>`. Raw command
output stays in the git-ignored local workspace and is not part of this repository.

This report does not prove: that any account is authorized, that any provider call is free, that a
future DSH or Claude version behaves the same, or that the proposed isolation is sufficient for
hostile input. Version-sensitive statements are pinned to DSH `0.2.2-rc.5` and Claude Code `2.1.331`.

# DCO-006 offline test usage

## Managed synthetic release path (independent review pending)

`synthetic-launcher.cjs` composes the separate managed tool and guarded scripted adapter in an isolated test Profile. It does not expose root, a provider, an arbitrary Session or a configuration loader to the model. The authority and receipt apply only to the fixture's synthetic Agent, Session, mock resource, fixed configuration, current directory and explicitly allowed processing targets. It is not a production launcher or a real-provider admission mechanism.

The owner has authorized the installed native retry plugin and supported test-event observations in this isolated synthetic fixture. `managed-retry.cjs` uses one retry and deterministic 1 ms backoff; the plugin and retry policy are part of the checked composition. Authorization failure is terminal. No real Provider or custom host interception is used.

```powershell
node --test tests/core.test.ts tests/network-guard.test.ts tests/remediation.test.ts tests/race.test.ts tests/dsh-offline/provider.test.ts tests/dsh-offline/publication.test.ts tests/dsh-offline/release-intermediate.test.ts tests/dsh-offline/authorization.test.ts tests/dsh-offline/managed-tool.test.ts
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-host.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-compaction.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-retry.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-publication-race.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-size-host.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-old-new.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-unmount.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-unmount-inflight.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/managed-overlap-host.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/lifecycle-source.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/release-fork-probe.cjs
python scripts/check_registry.py
```

The current nine-file Node suite has 128 passing tests. Managed host, retry and compaction fixtures cover successful and denied synthetic cases; the fork fixture intentionally reproduces the privileged-host negative case. Native unmount observed finalization once, not an omitted-finalizer path. The source/lifecycle and deterministic unit cleanup combination is submitted for independent assessment; it is not evidence that fatal interruption has been tested. See the latest DCO-006 evidence before interpreting these results. Do not use this path with real data or a real Provider.

## Partial bounded-release remediation (blocked)

The current regression command includes `release-intermediate.test.ts`: 86 tests were run after the readiness-only change (the previous 85 plus one new regression). The older 82-case command and measurements below are historical. New guarded probes `trust-model-entry.cjs` and `execution-adapter-probe.cjs` are bounded synthetic observations, not proof of the complete release or real-provider gates.

The public native registry Provider now denies direct starts before controller creation. Only the test harness is given the separate host-owned `toolProvider` capability. Its intermediate `result` contains safe status, not the body or remaining work. This is a local wiring convention, not proof that arbitrary plugins cannot acquire a capability. The historical standalone complete-JSON hash was not a release receipt. The legacy tool lacks the managed path's host-owned envelope and single-release transition and must not be used for real data.

An actual isolated-host synthetic probe demonstrates that native `sessions.fork` can copy the prior candidate into a child session; this was called by trusted test code with direct access to the host session service, not shown reachable by a model. The test profile currently has no enforced fork exclusion. A supported way to establish the required effective profile boundary and all other envelope paths remains unverified. See the latest evidence. The probe records an unmet gate, not a safety PASS. No host modification or runtime interception is authorized.

```powershell
node --test tests/core.test.ts tests/network-guard.test.ts tests/remediation.test.ts tests/race.test.ts tests/dsh-offline/provider.test.ts tests/dsh-offline/publication.test.ts tests/dsh-offline/release-intermediate.test.ts
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/release-fork-probe.cjs
python scripts/check_registry.py
```

The historical native-subagent B2 fixture now expects direct registry denial and zero Mock calls, instead of an unmediated successful delegation. The earlier native-tool observation remains in the evidence history. Current thin-tool scenarios are synthetic diagnostics, not an ADR-0006 release implementation.

**Blocked; do not deploy or use with a real provider.** The isolated synthetic profile exercises the preferred thin DCO native tool, but a later installed-host publication race remains open. `config/dco-offline-preset.yml` is a test-only Profile patch; it depends on the harness registering the exact `cordis:agent-preset`, `cordis:safe-workdir`, `cordis:safe-skill` and `cordis:dco-thin` builtins. It is not an installable production profile and must not be added to an existing profile.

The harness creates a temporary DSH home, initializes an empty-bundle profile with the installed Profile API, loads the patch through the installed Loader and Preset registry, and starts only the installed DSH components explicitly named by the tests. A scripted adapter is the only LLM registered; the DCO backend is the synthetic DCO-005 Mock. A disposable environment and preloaded guard reject network/process calls before component loading. See `DCO-006-ISOLATION.md`: this is not an OS sandbox or proof of safety for real providers.

Set `$DshExe` to the local DSH 0.2.2-rc.5 executable. With PowerShell 7, Node with built-in TypeScript stripping and an existing Python 3, run:

```powershell
node --test tests/core.test.ts tests/network-guard.test.ts tests/remediation.test.ts tests/race.test.ts tests/dsh-offline/provider.test.ts tests/dsh-offline/publication.test.ts
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/preset-probe.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/preset-agent.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/host-loop.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/cache-update.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/skill-compaction.cjs
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/usage-retry.cjs
python scripts/check_registry.py
```

The six-file command immediately above is the historical 82-case subset; the current command in the earlier section includes `release-intermediate.test.ts` and has 86 cases. The preset-agent probe deliberately reproduces the remaining post-finalization race in its `post-at-result-*` scenarios: successful completion of that probe means the defect was reproduced, not that publication is safe. It contains only synthetic data.

The historical legacy thin tool waits for the mock and returns no candidate text in its canonical value. After disposal it checks readiness without projecting plaintext; its DSH `finalizeContent` callback can still return a synthetic candidate or a `quarantined` status. This legacy path is not an ADR-0006-authorized release: its trusted handle has repeatable plaintext access. The newer managed fixture uses a separate status-only handle and a single-use authority as described above. Neither path bridges the later native async executor-to-session commit gap. No result is independently accepted by either tool.

For request comparison, B0 has no DCO, B1/B2 mount the native subagent only for comparison, T1/T2 mount the thin tool. These are separate isolated runs with one delegate at most. U0/Ufull and retry scenarios inject synthetic usage; missing coverage is unknown. Tool-history updates, heuristic breakdown and replay estimates are not provider cache billing or actual token savings.

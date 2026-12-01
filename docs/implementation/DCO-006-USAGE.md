# DCO-006 offline test usage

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

Expect 82 passing Node tests and a consistent nine-task registry. The preset-agent probe deliberately reproduces the remaining post-finalization race in its `post-at-result-*` scenarios: successful completion of that probe means the defect was reproduced, not that publication is safe. It contains only synthetic data.

The model-visible thin tool waits for the mock and returns no candidate text in its canonical value. After disposal it revalidates via the core; the installed DSH `finalizeContent` callback revalidates again after post-execute policy and emits either an authorized candidate or a `quarantined` status. The owner binds the exact Agent object once; a different parent cannot start the provider. These checks do not bridge the later async executor-to-session commit gap. No result is independently accepted by this tool. The bounded interface investigation and owner decision are documented in `docs/research/DCO-006-PUBLICATION_BOUNDARY.md`.

For request comparison, B0 has no DCO, B1/B2 mount the native subagent only for comparison, T1/T2 mount the thin tool. These are separate isolated runs with one delegate at most. U0/Ufull and retry scenarios inject synthetic usage; missing coverage is unknown. Tool-history updates, heuristic breakdown and replay estimates are not provider cache billing or actual token savings.

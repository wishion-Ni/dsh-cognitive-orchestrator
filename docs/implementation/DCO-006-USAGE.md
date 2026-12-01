# DCO-006 offline integration: experimental use

**Status: in progress; not an installable DSH Profile or a production integration.** The candidate preset is deliberately not installed: its complete effective plugin composition, replacement/merge semantics, Skill mounting, and safe full-profile bootstrap remain unverified. Do not use it with an existing profile or real provider. The tests below create an explicit, minimal Cordis composition from the installed DSH packages, not a full DSH application profile.

The host-owned factory must create an `OfflineController` using synthetic fixtures. The Cordis plugin registers exactly the `dco` synthetic provider, whose host-owned lazy controller is shared across starts; the native `dsh-tool-subagent` is configured as `dco_delegate`. The controller implements admission, budgets, fences and Mock dispatch. The adapter only accepts one JSON text block with the DCO-005 delegation request; no request can provide its own authority. Native `start` returns a one-shot result handle and `dispose`, not status or a resumable session. Successful and partial synthetic candidates expose bounded text, remaining work and a manifest after core revalidation; neither is acceptance or authorization to publish. Cancellation propagates conservatively; uncertain mock quiescence blocks disposal.

## Run the offline checks

Prerequisites: Windows PowerShell 7, existing DSH 0.2.2-rc.5, and a Node runtime with built-in TypeScript type stripping. No package installation is involved. Set `$DshExe` to the locally installed executable path without committing that path. From the project root:

```powershell
node --test tests/core.test.ts tests/network-guard.test.ts tests/remediation.test.ts tests/race.test.ts tests/dsh-offline/provider.test.ts
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/host-loop.cjs
python scripts/check_registry.py
```

If `python` is unavailable, use an existing Python 3 interpreter to run the final command. Expect 70 passing Node tests (54 existing, 16 additional), a native provider/tool registration record, compact B0/B1/B2/B3/B4/T1–T5/U0/Ufull records, and a consistent registry. The child process creates and rolls back its own transient state; see `DCO-006-ISOLATION.md`. Do not point the launcher at a production state directory. The test guard is not an OS security boundary, and this procedure does not test actual provider or account isolation.

B0 mounts the real DSH safe `working_directory` tool without DCO, B1 adds the native delegate but does not invoke it, B2 emits one synthetic valid tool call, and B3 emits a forged request. The scripted adapter is the only registered LLM provider. Request counts and bytes are specific to this composed test, installed version, temporary path, serialization, and synthetic fixture; they are not a token or monetary estimate. The DCO Skill is mounted in enabled scenarios; B4 explicitly loads its body. See the evidence document for tested and untested items.


## Remediation experiment and binding

The host must call the adapter's bindParent exactly once with the trusted Agent object before any activation. A different or absent parent is rejected before a controller is created; one bound parent uses a single shared OfflineController. This is an in-process object identity guarantee, not a distributed or OS security boundary. Successful and partial results are projected only after core authorization, input, baseline, attempt and generation checks; the returned synthetic candidate is not accepted. Cancellation fences that attempt without changing another attempt's generation.

The native background tool (B scenarios) and experimental thin waiting tool (T scenarios) are mounted in **separate** host compositions with the same provider, fixture, Skill and safe tools; they are never simultaneously registered. T1–T5 cover the thinner path. The shorter tool waits synchronously rather than producing the native background notice, and its Profile activation and all lifecycle cases are not verified. It is the provisional choice only; do not install it or infer complete equivalence.

To reproduce the isolated preset attempt:

```powershell
& ./scripts/run-dsh-offline.ps1 -DshExecutable $DshExe -HostScript tests/dsh-offline/preset-probe.cjs
```

On the tested installation the registry reports a broken row (`never started`); the test asserts and reports this blocker. This is a guarded registry attempt, not a working application Profile. U0 and Ufull inject no usage and complete synthetic usage respectively; the projections do not represent provider billing. In U0 a numeric projection starts at zero despite no sample, so coverage remains unknown. See DCO-006 evidence for boundaries.

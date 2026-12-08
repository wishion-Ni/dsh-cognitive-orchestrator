# LIVE-02-B — setup-only native DSH workflow

Status: candidate for targeted independent review. These instructions do not authorize real setup, account access, model execution, recovery, allocation or publication. The actual disable marker remains in place during implementation.

The setup scope is a canonical private dsh-setup.json under the fixed host-owned root. It binds DSH executable and application-package digests, current implementation, exact deepseek-account route/model, deterministic Manual profile, an empty session identity and a one-hour validity window. It has no expert allocation, expected context or Manual execution authority. Each state-changing entry requests human console confirmation. The host verifies the private root, required file ACLs, version, stable hashes, marker and absence of home/work overlays. Hash/version checks do not authenticate a publisher or establish entitlement: the operator must verify the official DSH distribution and applicable authority before confirming.


### Private-console command shapes

These commands are for a future separately authorized operator session, not this implementation task. PowerShell 7 is required for ArgumentList and the clean child environment. Stop on every error; do not rerun after an ambiguous result.

```powershell
$PrivateRoot = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'DCO\consult-private'
$SetupPath = Join-Path $PrivateRoot 'dsh-setup.json'
$SetupJson = & $DcoNode --no-warnings src/consult/operator.ts setup-template $DshExecutable deepseek-flash
if ($LASTEXITCODE -ne 0) { throw 'Setup template failed' }
$Bytes = [Text.UTF8Encoding]::new($false).GetBytes(($SetupJson -join ''))
$File = [IO.File]::Open($SetupPath,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
try { $File.Write($Bytes,0,$Bytes.Length); $File.Flush($true) } finally { $File.Dispose() }
& $DcoNode --no-warnings src/consult/operator.ts setup-profile
if ($LASTEXITCODE -ne 0) { throw 'Setup profile failed' }
```

After the human has checked the generated scope and confirmed setup-profile, the following starts the official Web profile only, using the same isolated home. It opens no browser automatically; its printed local URL contains a private login token and must never be posted or sent to an assistant. Use it only in the private browser. Do not send any prompt.

```powershell
$DshHome = Join-Path $PrivateRoot 'dsh-home'
$Work = Join-Path $PrivateRoot 'work'
$Temp = Join-Path $PrivateRoot 'temp'
$DshCli = Join-Path (Split-Path $DshExecutable -Parent) 'resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js'
$Start = [Diagnostics.ProcessStartInfo]::new()
$Start.FileName = $DshExecutable; $Start.UseShellExecute = $false; $Start.WorkingDirectory = $Work
$Start.Environment.Clear()
$Start.Environment['SystemRoot']='C:\Windows'; $Start.Environment['WINDIR']='C:\Windows'
$Start.Environment['PATH']='C:\Windows\System32'
foreach ($Name in @('DSH_HOME','HOME','USERPROFILE','APPDATA','LOCALAPPDATA')) { $Start.Environment[$Name]=$DshHome }
$Start.Environment['TEMP']=$Temp; $Start.Environment['TMP']=$Temp
$Start.Environment['ELECTRON_RUN_AS_NODE']='1'; $Start.Environment['DSH_TELEMETRY_DISABLED']='1'
foreach ($Item in @('--expose-internals',$DshCli,'--profile','web','--host','127.0.0.1','--no-open')) { $Start.ArgumentList.Add($Item) }
$WebProcess = [Diagnostics.Process]::Start($Start); $WebProcess.WaitForExit()
```

Close the owned Web process normally after sign-in and verify its local exit. Do not run subsequent commands concurrently with it. Only then continue:

```powershell
& $DcoNode --no-warnings src/consult/operator.ts setup-session
if ($LASTEXITCODE -ne 0) { throw 'Setup session failed' }
& $DcoNode --no-warnings src/consult/operator.ts setup-inspect
if ($LASTEXITCODE -ne 0) { throw 'Setup inspection failed' }
```

The Web command runs the native setup UI; unlike the subsequent guarded inspection entry it does not install the DCO inference fence. Do not submit prompts or invoke any model/tool. Web startup may perform account or catalog network activity, and its complete initialization behavior is not proven by the offline inspection test. Stop if applicable authorization does not cover that residual uncertainty.
## Future operator procedure — only after review and separate setup authorization

1. In the private console set $DcoNode to the existing Node 24 executable and $DshExecutable to the verified installed DSH 0.2.2-rc.5 executable. Set $PrivateRoot using the Windows LocalApplicationData known folder plus DCO/consult-private. Check the distribution signature and exact installation. The directory, existing disable marker and private work/temp subdirectories must exist.
2. Run operator.ts setup-template $DshExecutable deepseek-flash. It emits one private JSON proposal, not execution authority. Save the exact single-line JSON, UTF-8 without BOM, to dsh-setup.json in $PrivateRoot using create-new semantics; never overwrite an existing record. Review route, executable/package hashes, implementation, profile and expiry. Do not post its content or tokenized login URL.
3. Run operator.ts setup-profile and type PREPARE ISOLATED DSH SETUP. It uses the existing create-only profile creator; an existing DSH home or partial profile is retained and causes denial. It does not clear the disable marker.
4. With separately approved account/network setup, start the installed official Web profile with DSH_HOME, HOME, USERPROFILE, APPDATA and LOCALAPPDATA all set to the same private dsh-home; set TEMP and TMP to the existing private temp directory. Use the verified installation CLI with --profile web --host 127.0.0.1 --no-open. Start with a clean process environment equivalent to the Manual environment, without inherited auth, proxy, plugin or endpoint overrides. Open the printed local URL privately, perform official browser sign-in and only account/model availability checks; do not submit a model prompt. DSH manages its own credentials. Do not read, copy, export, proxy, alter or send credential values. Native sign-in, account/profile and model-catalog operations may contact DeepSeek even though they are not inference; account billing and authorization are separate facts.
5. Stop the owned Web service normally and verify its local closure before continuing. Do not terminate unrelated processes. If closure is uncertain, stop.
6. Run operator.ts setup-session and type CREATE SETUP SESSION; it creates the exact empty session once. A duplicate is denied and must not be replaced.
7. Run operator.ts setup-inspect and type INSPECT DSH SETUP. The installed native DSH process loads the same deterministic Manual profile, but a process-local fence is installed before DSH application startup at the pinned runtime and DeepSeek adapter request boundaries. The shared dco_delegate schema is registered with execution and publication denied; no official Claude capability/backend is created. The child has bounded output, a 30-second deadline, cancellation and observed-close checks. Only its private Agent/tool/provider/service/retention context is a candidate for the later bundle. No model availability, account authority, remote quiescence or complete OS containment is inferred. The pinned-version fence does not defend against a compromised trusted host or malicious equivalent-privilege process.
8. Construct a distinct final Manual bundle using the actual private context, a distinct final session identity, the retained observed response evidence, current resource/economic/configuration and recipient evidence, and a separately authorized allocation. The final host independently verifies existing bindings and recomputes actual context at startup. Setup authority never authorizes consultation or releases the marker. No automatic retry or paid fallback is permitted.

If setup authority expires or any step partially fails, stop for review; do not overwrite an existing home, profile, session or credential store. In the guarded native fixture, inspection appended five initialization events to its previously empty setup session, without a user-message or model call. It is therefore not described as still empty. For the later separately authorized consultation, use a distinct newly authorized final session identity and the existing create-only Manual seed-session after preparing its final bundle. Retain the inspection session and let actual Manual startup independently recheck the same context.

The separately authorized future consultation may use one expert call (60-second child deadline) and a five-minute operator cancellation boundary for the coordinator. The latter is a human stopping rule, not an implemented process deadline.

## Interrupted setup: host-folder binding correction

An authorized native Web setup was closed locally before the create-session entry returned its generic denial. The setup session root was observed empty; this does not establish that no other partial effects exist. The actual child did not expose a diagnostic reason. A separate read-only reproduction found that the existing Windows folder lookup returned different application-data locations when invoked inside the isolated DSH environment. The parent and isolated-child lookup were therefore inconsistent; this is a supported explanation, not a directly captured failure cause.

The Windows host-folder resolver now reads the current user's Windows User Shell Folders values without expanding arbitrary environment variables, substitutes the system-reported user profile for the supported USERPROFILE token, and denies missing, unresolved or non-absolute values. This does not change the DSH isolation environment or the private-root ACL checks. Folder configurations requiring other substitutions are unsupported and fail closed; this is not a general solution for every Windows redirection configuration.

The Windows inert regression compares the host and an isolated child with synthetic environment overrides. Its first development run failed due to a malformed Windows test-module URL; after correcting the test, it passed. The affected setup and inspection offline tests passed (8 tests including the folder regression). The registry checker passed with the bundled Python after the default Python command was unavailable. No actual setup session was retried, and no provider or model was called. The existing setup authority is bound to the prior implementation digest and cannot authorize this changed implementation; independent review and a newly bound authorization are required before resuming.

## Physical archive identity and bounded session deadline

The separately authorized read-only diagnosis reproduced an Electron child rejection before session creation: Electron's patched filesystem described the archive as a directory. The prior actual operation did not retain a child exit code or detailed failure, so its exact cause remains unknown. In the diagnostic child, physical-file access produced the approved archive digest and native ASAR modules loaded after the physical check. See Electron's [ASAR archive documentation](https://www.electronjs.org/docs/latest/tutorial/asar-archives).

The shared DSH archive identity operation selects the fixed resources/app.asar path from the host-owned executable and uses Electron's original-fs in Electron, or ordinary Node filesystem access otherwise. It retains physical regular-file, canonical path, symbolic-link, stable metadata, bounded-buffer, descriptor-close and SHA-256 checks. It does not change process.noAsar or let a request choose a filesystem implementation. Setup authority, Manual host and the setup template use the same operation. Both setup-session and final seed-session retain no-retry semantics and use a bounded 30-second child deadline. Only fixed, allowlisted failure categories leave the operator boundary; a failed result never establishes that no partial state exists.

The installed DSH 0.2.2-rc.5 Electron was exercised using a process-local network guard and disposable synthetic roots. The parent and Electron child computed matching physical archive digests; mismatch rejected before session creation; normal ASAR module loading worked after positive and negative identity checks. The actual setup-session child entry and the final Manual seed entry completed synthetic create/flush/close/cleanup, and duplicate attempts were rejected without changing retained session bytes. Latest observed child times were 1,201 ms for setup creation, 1,265 ms for its duplicate, 1,010 ms for final creation, and 935 ms for its duplicate. These fixtures replace private authority/root checks with synthetic authority, but perform the actual physical archive operation and native persistence lifecycle; they do not establish an end-to-end actual-host duration.

A guarded setup-inspection fixture completed in 1,763 ms, including its synthetic preparation; it also uses synthetic authority while exercising physical archive identity. During the prior separate read-only actual-environment diagnostic, the authorization stage alone took 9,130 and 9,884 ms and the combined pre-session probes took 9,624 and 10,394 ms. These separate samples support a 30-second bound with greater margin than 10 seconds, and do not demonstrate a hard upper bound or guarantee that real persistence/inspection completes within it. The inspection deadline remains 30 seconds. Timeout, output overflow, startup failure, nonzero exit, unexpected output and child identity/session categories have focused inert coverage, including retained synthetic partial state. Normal Claude's deadline and dispatch policy are unchanged.

The targeted Electron group passed six tests; a real Windows file-symlink case was skipped because file-link creation was unavailable, while a separate deterministic mock verified symlink rejection and metadata-change descriptor closure. Focused identity/setup/host/recovery tests passed 21, including the actual operator's allowlisted failure output; affected Manual process tests passed 23; the registry checker passed for all 12 tasks. An initial inspection fixture run incorrectly expected exit code zero even though the existing inspection contract also accepts its exact completion marker with code one; the test was corrected and rerun. No actual session, private authorization, account state, allocation, ledger or disable marker was changed during this correction. The prior setup authority is bound to the earlier implementation and needs separately authorized rebinding after independent review.

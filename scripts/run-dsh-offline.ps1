
param(
  [Parameter(Mandatory=$true)][string]$DshExecutable,
  [string]$HostScript = 'tests/dsh-offline/host-probe.cjs',
  [switch]$R7SyntheticChild,
  [ValidateSet('normal','hang','exit-nonzero','cancel','invalid-utf8','stale','denied','recipient','inspect')][string]$R7FixtureMode='normal'
)
$ErrorActionPreference = 'Stop'
$workspace = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
function Assert-NoReparseAncestors([string]$Path) {
  $current=[IO.Path]::GetFullPath($Path)
  while($current) {
    $item=Get-Item -LiteralPath $current -Force
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point in test state ancestry; refusing startup or cleanup.' }
    $parent=[IO.Directory]::GetParent($current)
    if($null -eq $parent) { break }; $current=$parent.FullName
  }
}
Assert-NoReparseAncestors $workspace
$hostPath = [IO.Path]::GetFullPath((Join-Path $workspace $HostScript))
$testPrefix = [IO.Path]::GetFullPath((Join-Path $workspace 'tests/dsh-offline')) + [IO.Path]::DirectorySeparatorChar
if (-not $hostPath.StartsWith($testPrefix,[StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $hostPath -PathType Leaf)) { throw 'Host test must be an existing DCO offline test.' }
$exe = [IO.Path]::GetFullPath($DshExecutable)
if ((Get-Item -LiteralPath $exe).VersionInfo.FileVersion -ne '0.2.2-rc.5') { throw 'Unsupported DSH executable version.' }
$asar = Join-Path (Split-Path $exe -Parent) 'resources/app.asar/dsh'
$guard = Join-Path $workspace 'tests/dsh-offline/network-guard.cjs'
if (-not (Test-Path -LiteralPath $guard -PathType Leaf)) { throw 'Offline guard missing.' }
if ($R7SyntheticChild -and $hostPath -notin @([IO.Path]::GetFullPath((Join-Path $workspace 'tests/dsh-offline/mvp-r1-inert-host.cjs')),[IO.Path]::GetFullPath((Join-Path $workspace 'tests/dsh-offline/native-cli-host.cjs')))) { throw 'Synthetic child restricted to the fixed fixtures.' }
$stateBase = [IO.Path]::GetFullPath((Join-Path $workspace '.dco006-test-state'))
[IO.Directory]::CreateDirectory($stateBase) | Out-Null
Assert-NoReparseAncestors $stateBase
$state = Join-Path $stateBase ('run-' + [guid]::NewGuid().ToString('N'))
New-Item -Path $state -ItemType Directory -ErrorAction Stop | Out-Null
Assert-NoReparseAncestors $state
try {
  $psi = [Diagnostics.ProcessStartInfo]::new()
  $psi.FileName=$exe; $psi.UseShellExecute=$false; $psi.CreateNoWindow=$true
  $psi.RedirectStandardOutput=$true; $psi.RedirectStandardError=$true; $psi.WorkingDirectory=$workspace
  $psi.Environment.Clear()
  $psi.Environment['ELECTRON_RUN_AS_NODE']='1'
  $psi.Environment['DSH_TELEMETRY_DISABLED']='1'
  if ($R7SyntheticChild) {
    $psi.Environment['DCO_R7_SYNTHETIC_CHILD']='1'
    $psi.Environment['DCO_R7_TEST_MODE']=$R7FixtureMode
  }
  $psi.Environment['SystemRoot']='C:\Windows'; $psi.Environment['WINDIR']='C:\Windows'
  foreach($name in @('DSH_HOME','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP')) { $psi.Environment[$name]=$state }
  $psi.Environment['DCO_ASAR_ROOT']=$asar
  foreach($arg in @('--expose-internals','--require',$guard,$hostPath)) { $psi.ArgumentList.Add($arg) }
  $process=[Diagnostics.Process]::Start($psi)
  $outTask=$process.StandardOutput.ReadToEndAsync(); $errTask=$process.StandardError.ReadToEndAsync()
  if(-not $process.WaitForExit(30000)){ $process.Kill(); $process.WaitForExit(); throw 'Offline host test timed out.' }
  $outTask.Result | Write-Output; $errTask.Result | Write-Output
  if($process.ExitCode -ne 0){
    $expectedInspection=$R7SyntheticChild -and $R7FixtureMode -eq 'inspect' -and $hostPath -eq [IO.Path]::GetFullPath((Join-Path $workspace 'tests/dsh-offline/native-cli-host.cjs')) -and $process.ExitCode -eq 1 -and $outTask.Result.Contains('"inspectionOnly":true') -and $errTask.Result.Contains('DCO_PROFILE_INSPECTION_COMPLETE')
    $expectedSetupInspection=$hostPath -eq [IO.Path]::GetFullPath((Join-Path $workspace 'tests/dsh-offline/setup-native-context.cjs')) -and $process.ExitCode -eq 1 -and $outTask.Result.Contains('"nativeProfile":true') -and $outTask.Result.Contains('"inferenceFenced":true') -and $errTask.Result.Contains('DCO_PROFILE_INSPECTION_COMPLETE')
    $expectedSetupEntry=$hostPath -eq [IO.Path]::GetFullPath((Join-Path $workspace 'tests/dsh-offline/setup-native-entry.cjs')) -and $process.ExitCode -eq 1 -and $outTask.Result.Contains('"actualInspectionEntry":true') -and $outTask.Result.Contains('"inferenceFenced":true') -and $errTask.Result.Contains('DCO_PROFILE_INSPECTION_COMPLETE')
    if(-not $expectedInspection -and -not $expectedSetupInspection -and -not $expectedSetupEntry){throw ('Offline host test failed with exit code '+$process.ExitCode)}
  }
} finally {
  Assert-NoReparseAncestors $state
  $actual=(Resolve-Path -LiteralPath $state).Path
  $base=(Resolve-Path -LiteralPath $stateBase).Path
  $parent=[IO.Path]::GetDirectoryName($actual)
  $item=Get-Item -LiteralPath $actual -Force
  if($parent -ne $base -or [IO.Path]::GetFileName($actual) -notmatch '^run-[a-f0-9]{32}$' -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unsafe rollback target; state was retained.' }
  $links=@(Get-ChildItem -LiteralPath $actual -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint })
  if($links.Count -ne 0) { throw 'Reparse point inside disposable state; state was retained.' }
  Remove-Item -LiteralPath $actual -Recurse -Force
}


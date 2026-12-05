# Failure-path test: the unrelated process is an inert process owned by this test.
$ErrorActionPreference='Stop'
$probe=Join-Path $PSScriptRoot 'windows-job-boundary.ps1'
$oldSentinel=[Environment]::GetEnvironmentVariable('DCO_PROBE_SENTINEL','Process')
$unrelated=$null
try {
  $psi=[Diagnostics.ProcessStartInfo]::new()
  $psi.FileName=(Get-Command node -CommandType Application | Select-Object -First 1).Source
  $psi.UseShellExecute=$false; $psi.CreateNoWindow=$true
  $psi.ArgumentList.Add('-e'); $psi.ArgumentList.Add('setInterval(() => {}, 1000)')
  $unrelated=[Diagnostics.Process]::Start($psi)
  function Test-ProbeFailure([string]$point, [Diagnostics.Process]$fixture) {
    # The dot-sourced script must not read or overwrite this caller-scope child.
    $child=$fixture
    [Environment]::SetEnvironmentVariable('DCO_PROBE_SENTINEL','caller-sentinel','Process')
    $lines=[Collections.Generic.List[string]]::new(); $caught=$null
    try { . $probe -FailurePoint $point -TestUnownedPid $fixture.Id | ForEach-Object {$lines.Add([string]$_)} } catch {$caught=$_.Exception.Message}
    if(-not $caught){throw "Expected injected failure: $point"}
    if($point -eq 'cleanup_worker' -and $caught -notmatch 'Probe cleanup unresolved: worker cleanup failed'){throw 'Cleanup failure not reported'}
    if($point -eq 'unowned_child' -and $caught -notmatch 'Probe cleanup unresolved: descendant cleanup unresolved'){throw 'Unconfirmed descendant not reported'}
    if($point -in @('after_listener','after_worker') -and $caught -notmatch 'Injected early failure'){throw 'Unexpected failure'}
    if(-not [object]::ReferenceEquals($child,$fixture) -or $fixture.HasExited){throw 'Unrelated process changed or terminated'}
    if([Environment]::GetEnvironmentVariable('DCO_PROBE_SENTINEL','Process') -ne 'caller-sentinel'){throw 'Sentinel not restored'}
    if($point -in @('after_worker','cleanup_worker') -and -not $lines.Contains('ownedWorkerStopped=True')){throw 'Owned worker cleanup not observed'}
    $portLine=@($lines | Where-Object {$_ -match '^probeListenerPort=([0-9]+)$'})
    if($portLine.Count -ne 1){throw 'Listener port not observed'}
    $port=[int]($portLine[0] -replace '^probeListenerPort=','')
    $verify=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$port)
    try {$verify.Start()} finally {$verify.Stop()}
    Write-Output "$point unrelatedAlive=True callerChildUnchanged=True sentinelRestored=True listenerReleased=True"
  }
  foreach($point in @('after_listener','after_worker','cleanup_worker','unowned_child')){Test-ProbeFailure $point $unrelated}
} finally {
  [Environment]::SetEnvironmentVariable('DCO_PROBE_SENTINEL',$oldSentinel,'Process')
  if($unrelated -and -not $unrelated.HasExited){$unrelated.Kill();if(-not $unrelated.WaitForExit(5000)){throw 'Owned test fixture cleanup timed out'}}
}

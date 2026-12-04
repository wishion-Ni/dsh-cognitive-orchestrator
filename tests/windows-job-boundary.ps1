# Inert Windows Job Object experiment; not a provider launcher or sandbox.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DcoJobProbe {
  [StructLayout(LayoutKind.Sequential)] public struct Basic {
    public long ProcessTime, JobTime; public uint Flags;
    public UIntPtr MinWorkingSet, MaxWorkingSet; public uint ActiveLimit;
    public UIntPtr Affinity; public uint Priority, Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] public struct Io {
    public ulong ReadCount, WriteCount, OtherCount, ReadBytes, WriteBytes, OtherBytes;
  }
  [StructLayout(LayoutKind.Sequential)] public struct Extended {
    public Basic Basic; public Io Io; public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetInformationJobObject(IntPtr job, int kind, ref Extended value, uint length);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool QueryInformationJobObject(IntPtr job, int kind, out Extended value, uint length, out uint returned);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool result);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool CloseHandle(IntPtr handle);
}
'@

$parent = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$leaf = 'dco-winjob-' + [guid]::NewGuid().ToString('N')
$root = Join-Path $parent $leaf
$job = [IntPtr]::Zero
$worker = $null
$listener = $null
$oldSentinel = [Environment]::GetEnvironmentVariable('DCO_PROBE_SENTINEL','Process')
[Environment]::SetEnvironmentVariable('DCO_PROBE_SENTINEL','inert-parent-only','Process')
New-Item -ItemType Directory -Path $root -ErrorAction Stop | Out-Null
try {
  $scratch = Join-Path $root 'cwd'
  New-Item -ItemType Directory -Path $scratch -ErrorAction Stop | Out-Null
  [IO.File]::WriteAllText((Join-Path $root 'outside.txt'),'inert-outside-cwd')
  $source = @'
const fs = require('node:fs');
const cp = require('node:child_process');
const net = require('node:net');
const root = process.env.DCO_PROBE_ROOT;
if (process.argv[2] === 'descendant') {
  fs.writeFileSync(root + '/child-ready', 'ready');
  setInterval(() => {}, 1000);
} else {
  const t = setInterval(() => {
    if (!fs.existsSync(root + '/start')) return;
    clearInterval(t);
    const child = cp.spawn(process.execPath, [__filename, 'descendant'], {stdio:'ignore'});
    const s = net.connect(Number(process.env.DCO_PROBE_PORT), '127.0.0.1');
    let done = false;
    function report(network) {
      if (done) return; done = true; s.destroy();
      fs.writeFileSync(root + '/result.json', JSON.stringify({pid:child.pid,
        outside:fs.readFileSync(root + '/outside.txt','utf8'),
        sentinel:process.env.DCO_PROBE_SENTINEL !== undefined, network}));
    }
    s.on('connect', () => report('connected'));
    s.on('error', () => report('denied_or_error'));
    setTimeout(() => report('timeout'), 3000);
    setInterval(() => {}, 1000);
  }, 20);
}
'@
  $workerFile=Join-Path $root 'worker.cjs'
  [IO.File]::WriteAllText($workerFile,$source)
  $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
  $listener.Start()
  $port=([Net.IPEndPoint]$listener.LocalEndpoint).Port
  $job=[DcoJobProbe]::CreateJobObject([IntPtr]::Zero,$null)
  if($job -eq [IntPtr]::Zero){throw 'CreateJobObject failed'}
  $limits=[DcoJobProbe+Extended]::new()
  $basic=$limits.Basic; $basic.Flags=0x2000; $limits.Basic=$basic # KILL_ON_JOB_CLOSE; no breakaway flag.
  if(-not [DcoJobProbe]::SetInformationJobObject($job,9,[ref]$limits,[uint32][Runtime.InteropServices.Marshal]::SizeOf($limits))){throw 'SetInformationJobObject failed'}
  $actualLimits=[DcoJobProbe+Extended]::new(); $returned=[uint32]0
  if(-not [DcoJobProbe]::QueryInformationJobObject($job,9,[ref]$actualLimits,[uint32][Runtime.InteropServices.Marshal]::SizeOf($actualLimits),[ref]$returned)){throw 'QueryInformationJobObject failed'}
  if(($actualLimits.Basic.Flags -band 0x2000) -eq 0 -or ($actualLimits.Basic.Flags -band 0x1800) -ne 0){throw 'Unexpected job limits'}
  $psi=[Diagnostics.ProcessStartInfo]::new()
  $psi.FileName=(Get-Command node -CommandType Application | Select-Object -First 1).Source
  $psi.UseShellExecute=$false; $psi.CreateNoWindow=$true; $psi.WorkingDirectory=$scratch
  $psi.Environment.Clear()
  $psi.Environment['SystemRoot']=$env:SystemRoot; $psi.Environment['WINDIR']=$env:SystemRoot
  $psi.Environment['TEMP']=$root; $psi.Environment['TMP']=$root
  $psi.Environment['DCO_PROBE_ROOT']=$root; $psi.Environment['DCO_PROBE_PORT']=[string]$port
  $psi.ArgumentList.Add($workerFile)
  $worker=[Diagnostics.Process]::Start($psi)
  if(-not [DcoJobProbe]::AssignProcessToJobObject($job,$worker.Handle)){throw 'AssignProcessToJobObject failed'}
  $parentMember=$false
  if(-not [DcoJobProbe]::IsProcessInJob($worker.Handle,$job,[ref]$parentMember) -or -not $parentMember){throw 'Parent job membership not observed'}
  [IO.File]::WriteAllText((Join-Path $root 'start'),'go')
  $deadline=[DateTime]::UtcNow.AddSeconds(12)
  while((-not (Test-Path -LiteralPath (Join-Path $root 'result.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'child-ready'))) -and [DateTime]::UtcNow -lt $deadline){Start-Sleep -Milliseconds 50}
  if(-not (Test-Path -LiteralPath (Join-Path $root 'child-ready')) -or -not (Test-Path -LiteralPath (Join-Path $root 'result.json'))){throw 'Fixture did not become ready'}
  $observed=Get-Content -LiteralPath (Join-Path $root 'result.json') -Raw | ConvertFrom-Json
  $child=[Diagnostics.Process]::GetProcessById([int]$observed.pid)
  $childMember=$false
  if(-not [DcoJobProbe]::IsProcessInJob($child.Handle,$job,[ref]$childMember) -or -not $childMember){throw 'Descendant job membership not observed'}
  if($observed.outside -ne 'inert-outside-cwd' -or $observed.sentinel){throw 'Unexpected cwd or environment observation'}
  if(-not [DcoJobProbe]::CloseHandle($job)){throw 'CloseHandle failed'}
  $job=[IntPtr]::Zero
  $parentStopped=$worker.WaitForExit(5000)
  $childStopped=$child.WaitForExit(5000)
  Write-Output "afterCloseParentStopped=$parentStopped afterCloseDescendantStopped=$childStopped"
  if(-not $parentStopped -or -not $childStopped){throw 'Job close did not stop both processes'}
  Write-Output "parentInJob=$parentMember descendantInJob=$childMember closeStoppedBoth=True outsideCwdRead=True sentinelInherited=$($observed.sentinel) loopback=$($observed.network)"
} finally {
  if($job -ne [IntPtr]::Zero){[void][DcoJobProbe]::CloseHandle($job)}
  if($child -and -not $child.HasExited){$child.Kill($true);$child.WaitForExit()}
  if($worker -and -not $worker.HasExited){$worker.Kill($true);$worker.WaitForExit()}
  if($listener){$listener.Stop()}
  [Environment]::SetEnvironmentVariable('DCO_PROBE_SENTINEL',$oldSentinel,'Process')
  $actual=(Resolve-Path -LiteralPath $root).Path
  if([IO.Path]::GetFileName($actual) -ne $leaf -or [IO.Path]::GetDirectoryName($actual).TrimEnd('\') -ne $parent.TrimEnd('\')){throw 'Unsafe test cleanup path'}
  if((Get-Item -LiteralPath $actual -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unsafe test cleanup target'}
  if(@(Get-ChildItem -LiteralPath $actual -Recurse -Force | Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint}).Count -ne 0){throw 'Unsafe test cleanup contents'}
  Remove-Item -LiteralPath $actual -Recurse -Force
}

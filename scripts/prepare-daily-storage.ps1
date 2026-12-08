<#
.SYNOPSIS
Prepare the private Daily storage directories without touching the canonical ledger.

.DESCRIPTION
Creates only consult-private/daily, daily/requests and daily/policies when -Apply is
provided, and applies a protected ACL limited to the current user, SYSTEM and the
local Administrators group. It never creates, copies, migrates, resets or opens
consult-private/manual-execution.sqlite or any Manual record.

Run without -Apply first. Stage C owner authorization is required for -Apply.
#>
[CmdletBinding()]
param(
  [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$consult = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'DCO\consult-private'
$daily = Join-Path $consult 'daily'
$requests = Join-Path $daily 'requests'
$policies = Join-Path $daily 'policies'
$ledger = Join-Path $consult 'manual-execution.sqlite'

if (-not (Test-Path -LiteralPath $consult -PathType Container)) {
  throw "Canonical consult-private root is missing: $consult. Prepare/repair it with the accepted Manual procedure first."
}
if (Test-Path -LiteralPath $ledger -PathType Leaf) {
  Write-Output "Canonical ledger present (read-only check only): $ledger"
} else {
  Write-Output "Canonical ledger absent. Daily installation must not create it; stop if this is unexpected."
}
$targets = @($daily, $requests, $policies)
if (-not $Apply) {
  Write-Output 'Dry run. Directories that would be created/ACL-protected:'
  foreach ($target in $targets) { Write-Output "  $target" }
  Write-Output 'Run again with -Apply only after Stage C owner authorization.'
  return
}

$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
$system = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$admins = [System.Security.Principal.SecurityIdentifier]::new('S-1-5-32-544')
foreach ($target in $targets) {
  if (-not (Test-Path -LiteralPath $target -PathType Container)) {
    New-Item -ItemType Directory -Path $target -ErrorAction Stop | Out-Null
  }
  $acl = Get-Acl -LiteralPath $target
  $acl.SetAccessRuleProtection($true, $true)
  foreach ($rule in @($acl.Access)) { [void]$acl.RemoveAccessRule($rule) }
  $inherit = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
  $propagate = [System.Security.AccessControl.PropagationFlags]'None'
  foreach ($sid in @($user, $system, $admins)) {
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', $inherit, $propagate, 'Allow')
    [void]$acl.AddAccessRule($rule)
  }
  Set-Acl -LiteralPath $target -AclObject $acl
  Write-Output "Prepared: $target"
}
Write-Output 'Daily storage prepared. Canonical ledger and Manual records were not modified.'

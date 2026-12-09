<#
.SYNOPSIS
Install the production dco-cooperative skill into a native DSH user skill root.

.DESCRIPTION
The DSH 0.2.2-rc.5 filesystem skill provider scans the user root
`<dshHome>/skills` without any profile bundle change. This script installs the
repository skill there as a directory junction by default, so edits in the
reviewed checkout remain visible. It does not install a bundle, edit the
profile package, enable DCO, renew a policy, or call a provider.

Run with -WhatIf first. This script is owner-driven; the repository never runs
it automatically.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$DshHome = (Join-Path $env:USERPROFILE '.dsh'),
  [string]$Source = '',
  [ValidateSet('Junction', 'Copy')]
  [string]$Mode = 'Junction',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
if (-not $Source) { $Source = Join-Path $PSScriptRoot '..\skills\dco-cooperative' }
$source = (Resolve-Path -LiteralPath $Source).Path
$skill = Join-Path $source 'SKILL.md'
if (-not (Test-Path -LiteralPath $skill -PathType Leaf)) {
  throw "SKILL.md not found at $skill"
}
$frontmatter = Get-Content -LiteralPath $skill -TotalCount 8 -Encoding utf8
if (-not ($frontmatter -match '^name:\s*dco-cooperative\s*$')) {
  throw "SKILL.md frontmatter does not declare name: dco-cooperative"
}
if (-not (Test-Path -LiteralPath $DshHome -PathType Container)) {
  throw "DSH home not found: $DshHome"
}
$skillsRoot = Join-Path $DshHome 'skills'
$target = Join-Path $skillsRoot 'dco-cooperative'

if (Test-Path -LiteralPath $target) {
  if (-not $Force) {
    throw "Target already exists: $target. Re-run with -Force to replace it, or remove it first."
  }
  if (-not $PSCmdlet.ShouldProcess($target, 'Replace existing skill target')) { return }
  Remove-Item -LiteralPath $target -Recurse -Force
}

if (-not (Test-Path -LiteralPath $skillsRoot -PathType Container)) {
  if (-not $PSCmdlet.ShouldProcess($skillsRoot, 'Create native DSH skills root')) { return }
  New-Item -ItemType Directory -Path $skillsRoot | Out-Null
}

if ($PSCmdlet.ShouldProcess($target, "Install dco-cooperative ($Mode)")) {
  if ($Mode -eq 'Junction') {
    New-Item -ItemType Junction -Path $target -Target $source | Out-Null
  } else {
    New-Item -ItemType Directory -Path $target | Out-Null
    Copy-Item -Path (Join-Path $source '*') -Destination $target -Recurse -Force
  }
}

Write-Output "installed: $target"
Write-Output "source:    $source"
Write-Output "mode:      $Mode"
Write-Output 'verify:    open a new DSH desktop session and confirm the skill catalog lists dco-cooperative.'
Write-Output 'boundary:  this only adds a native user skill; it does not enable Daily, renew a policy, or approve a consultation.'

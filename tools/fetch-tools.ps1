# Pobiera narzędzia dołączane do wersji Windows: smartctl (smartmontools).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'desktop\vendor\win'
New-Item -ItemType Directory -Force $out | Out-Null

$bin = "$env:ProgramFiles\smartmontools\bin"
if (-not (Test-Path "$bin\smartctl.exe")) { choco install smartmontools --version=7.5 -y --no-progress }
Copy-Item "$bin\smartctl.exe" $out -Force
Copy-Item "$bin\drivedb.h" $out -Force

Get-FileHash "$out\*.exe" | Format-Table Hash, Path -AutoSize

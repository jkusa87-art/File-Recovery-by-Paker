# 32-bitowe narzędzia do wydania dla starszych Windows (Windows 7): smartctl (smartmontools).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root 'desktop\vendor\win7'
New-Item -ItemType Directory -Force $out | Out-Null
$tmp = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid())
New-Item -ItemType Directory $tmp | Out-Null
function Is32($f) { $b = [IO.File]::ReadAllBytes($f); [BitConverter]::ToUInt16($b, [BitConverter]::ToInt32($b, 0x3c) + 4) -eq 0x14c }

gh release download RELEASE_7_5 -R smartmontools/smartmontools -p '*win32-setup.exe' -D $tmp
if ($LASTEXITCODE -ne 0) { throw 'smartmontools: brak instalatora' }
$setup = (Get-ChildItem $tmp -Filter *win32-setup.exe | Select-Object -First 1).FullName
Get-FileHash $setup | Format-List
7z x $setup "-o$tmp\s" -y | Out-Null
Get-ChildItem "$tmp\s" -Recurse -File | Where-Object { $_.Name -match '^(smartctl|drivedb)' } | ForEach-Object { Write-Host $_.FullName $_.Length }
$smart = Get-ChildItem "$tmp\s" -Recurse -File -Filter smartctl.exe | Where-Object { Is32 $_.FullName } | Select-Object -First 1
if (-not $smart) { throw 'smartmontools: brak 32-bitowego smartctl' }
Copy-Item $smart.FullName "$out\smartctl.exe" -Force
Copy-Item (Get-ChildItem "$tmp\s" -Recurse -File -Filter drivedb.h | Select-Object -First 1).FullName $out -Force

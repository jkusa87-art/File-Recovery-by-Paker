# Tworzy na maszynie testowej dyski VHD: N (NTFS), F (FAT32), X (exFAT) i R (partycja bez systemu plików).
$ErrorActionPreference = 'Stop'
fsutil behavior set DisableDeleteNotify 1 | Out-Host # bez TRIM: Windows po chwili wyczyściłby skasowane pliki także na dysku VHD
$cmd = @()
foreach ($d in @(@('N', 'ntfs'), @('F', 'fat32'), @('X', 'exfat'), @('R', ''))) {
  $f = Join-Path $env:RUNNER_TEMP ("paker-" + $d[0] + ".vhd")
  $cmd += "create vdisk file=`"$f`" maximum=256 type=fixed", "select vdisk file=`"$f`"", "attach vdisk", "create partition primary"
  if ($d[1]) { $cmd += "format fs=$($d[1]) quick label=TEST$($d[0])" }
  $cmd += "assign letter=$($d[0])"
}
$cmd | Set-Content -Encoding ascii "$env:RUNNER_TEMP\dp.txt"
diskpart /s "$env:RUNNER_TEMP\dp.txt"
if ($LASTEXITCODE -ne 0) { throw 'diskpart' }

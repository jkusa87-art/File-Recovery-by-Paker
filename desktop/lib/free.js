'use strict';
// Wolne miejsce na dysku z podanym folderem. Electron 22 (wydanie dla Windows 7) nie zna fs.statfs, więc pyta PowerShella.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const SCRIPT = "$ErrorActionPreference='Stop'; Add-Type -Name P -Namespace F -MemberDefinition '[DllImport(\"kernel32.dll\", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool GetDiskFreeSpaceExW(string p, out ulong a, out ulong t, out ulong f);'; $a=[uint64]0; $t=[uint64]0; $f=[uint64]0; if ([F.P]::GetDiskFreeSpaceExW($env:PAKER_DIR,[ref]$a,[ref]$t,[ref]$f)) { \"$a\" }";
async function freeSpace(dir) {
  if (fs.promises.statfs) { const s = await fs.promises.statfs(dir); return Number(s.bavail) * Number(s.bsize); }
  if (process.platform !== 'win32') return null;
  const exe = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((ok) => execFile(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')], { windowsHide: true, timeout: 30000, env: { ...process.env, PAKER_DIR: /[\\/]$/.test(dir) ? dir : dir + '\\' } }, (e, out) => { const n = Number(String(out).trim()); ok(!e && n > 0 ? n : null); }));
}
module.exports = { freeSpace, SCRIPT };

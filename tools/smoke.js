'use strict';
// Dołączony smartctl uruchamia się na prawdziwym Windows.
const { execFileSync } = require('child_process'), path = require('path');
const v = execFileSync(path.join(path.resolve(process.argv[2]), 'smartctl.exe'), ['--version'], { encoding: 'utf8' }).split('\n')[0]; if (!/smartctl 7\./.test(v)) throw new Error(v); console.log(v.trim());

#!/usr/bin/env node
// Puts a "Chiron" shortcut on the desktop that runs `npm start` in this folder.
// Run once with: npm run shortcut

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT } from '../server/config.js'

// `npm run shortcut:slides` makes a second shortcut, for the slides-only version.
const slides = process.argv.includes('--slides')
const NAME = slides ? 'Chiron Slides' : 'Chiron'
const RUN = slides ? 'npm run start:slides' : 'npm start'

if (process.platform === 'win32') {
  // Ask Windows where the desktop really is (it may live in OneDrive), then write a .lnk there.
  const q = (s) => `'${s.replace(/'/g, "''")}'`
  // The shortcut just opens Chiron. A tiny script runs the launcher with no window at all; the app
  // server then runs Claude Code hidden. If it can't start, the reason opens in Notepad.
  const vbs = path.join(ROOT, 'scripts', slides ? 'open-chiron-slides.vbs' : 'open-chiron.vbs')
  fs.writeFileSync(vbs, `Set sh = CreateObject("WScript.Shell")\r\nsh.CurrentDirectory = "${ROOT.replace(/"/g, '""')}"\r\nsh.Run "node scripts\\start.js --quiet${slides ? ' --slides' : ''}", 0, False\r\n`)
  const script = `
$desktop = [Environment]::GetFolderPath('Desktop')
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop '${NAME}.lnk'))
$link.TargetPath = (Join-Path $env:WINDIR 'System32\\wscript.exe')
$link.Arguments = ${q(`"${vbs}"`)}
$link.WorkingDirectory = ${q(ROOT)}
$link.Description = 'Start ${NAME}'
$link.Save()
Write-Output (Join-Path $desktop '${NAME}.lnk')`
  const out = execFileSync('powershell.exe', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8' })
  console.log(`Shortcut created: ${out.trim()}`)
} else {
  const desktop = path.join(os.homedir(), 'Desktop')
  const dir = fs.existsSync(desktop) ? desktop : ROOT
  const mac = process.platform === 'darwin'
  const file = path.join(dir, mac ? `${NAME}.command` : `${NAME.toLowerCase().replace(' ', '-')}.desktop`)
  const sh = (s) => `'${s.replace(/'/g, `'\\''`)}'`
  fs.writeFileSync(
    file,
    mac
      ? `#!/bin/sh\ncd ${sh(ROOT)} && ${RUN}\n`
      : `[Desktop Entry]\nType=Application\nName=${NAME}\nComment=Start ${NAME}\nPath=${ROOT}\nExec=${RUN}\nTerminal=false\n`,
  )
  fs.chmodSync(file, 0o755)
  console.log(`Shortcut created: ${file}`)
}

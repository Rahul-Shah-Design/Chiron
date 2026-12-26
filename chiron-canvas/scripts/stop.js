#!/usr/bin/env node
// Stops the app server.
import { execSync } from 'node:child_process'
if (process.argv.includes('--slides')) process.env.CHIRON_LAYOUT = 'slides'
const { PORT } = await import('../server/config.js')
try {
  if (process.platform === 'win32') {
    const out = execSync(`netstat -ano -p tcp | findstr LISTENING | findstr :${PORT}`, { encoding: 'utf8' })
    const pid = out.trim().split(/\s+/).at(-1)
    execSync(`taskkill /PID ${pid} /F`)
  } else execSync(`kill $(lsof -ti tcp:${PORT} -s tcp:listen)`, { shell: '/bin/sh' })
  console.log('Chiron stopped.')
} catch {
  console.log('Chiron was not running.')
}

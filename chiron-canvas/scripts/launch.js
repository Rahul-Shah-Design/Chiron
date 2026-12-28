#!/usr/bin/env node
// What the desktop shortcuts run (through launch.cmd). `--slides` opens the slides-only version.
// Installs and rebuilds first, so a click always runs the latest code, then does `npm start`.

import { spawnSync } from 'node:child_process'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'

const slides = process.argv.includes('--slides')
if (slides) process.env.CHIRON_LAYOUT = 'slides' // must be set before config.js picks the port
const { ROOT, PORT, URL_ } = await import('../server/config.js')
const NAME = slides ? 'Chiron Slides' : 'Chiron Studio'

const args = process.argv.slice(2)
const node = (script, extra = []) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', script), ...extra], { cwd: ROOT, stdio: 'inherit' })
const health = () => new Promise((done) => {
  http.get(`http://127.0.0.1:${PORT}/health`, (res) => {
    let body = ''
    res.on('data', (d) => (body += d)).on('end', () => done(body))
  }).on('error', () => done(null))
})

// Held while this window is open, so a second click doesn't start a second Chiron.
// The port is well away from 4747 to 4758, which the two versions of the app use.
const first = await new Promise((done) => {
  const lock = net.createServer()
  lock.once('error', () => done(false)).listen(PORT + 1000, '127.0.0.1', () => done(true))
})
if (!first) {
  console.log(`${NAME} is already open. Showing it in your browser.`)
  process.exit(node('start.js', ['--app-only', ...args]).status ?? 1)
}

const running = await health()
if (running !== null && !running.includes('"chiron":true')) {
  console.log(`Something else is using ${URL_}, probably the old Chiron Canvas in another Claude Code window.\nClose that window, then click the shortcut again.`)
  process.exit(1)
}

console.log(`Getting ${NAME} ready...`)
const install = spawnSync('npm install --no-audit --no-fund --loglevel=error', { cwd: ROOT, stdio: 'inherit', shell: true })
if (install.status !== 0) {
  console.log(`\nThe install or build failed, so ${NAME} was not started. The error is above.`)
  process.exit(1)
}

// The app server keeps running after Claude Code closes. Restart it so it isn't on old code.
if (running !== null) {
  node('stop.js', slides ? ['--slides'] : [])
  for (let i = 0; i < 25 && (await health()) !== null; i++) await new Promise((r) => setTimeout(r, 200))
}
process.exit(node('start.js', args).status ?? 1)

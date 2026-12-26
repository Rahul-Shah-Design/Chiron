#!/usr/bin/env node
// One command: starts the app server, opens the app in the browser,
// and runs Claude Code with the channel loaded. Works on Windows, macOS and Linux.

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
// `--slides` runs the slides-only version on its own port with its own data, so both can run at once.
if (process.argv.includes('--slides')) process.env.CHIRON_LAYOUT = 'slides'
const { ROOT, PORT, DEFAULT_PORT, DATA, LAYOUT } = await import('../server/config.js')
const name = LAYOUT === 'slides' ? 'Chiron (slides only)' : 'Chiron (one stream)'

const win = process.platform === 'win32'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Is a Chiron app server answering on this port, and which version is it? Never waits more than a second.
const health = (port) =>
  new Promise((done) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 1000 }, (res) => {
      let body = ''
      res.on('data', (d) => (body += d))
      res.on('end', () => {
        try {
          done(JSON.parse(body))
        } catch {
          done(null)
        }
      })
    })
    req.on('timeout', () => (req.destroy(), done(null)))
    req.on('error', () => done(null))
  })
const free = (port) =>
  new Promise((done) => {
    const s = net.createServer()
    s.once('error', () => done(false))
    s.once('listening', () => s.close(() => done(true)))
    s.listen(port, '127.0.0.1')
  })

// Find our app server, or a port to start it on. If the usual port is taken by something else on
// this computer, move up two at a time (the other version uses the ports in between).
// Three ways to run:
//   (default)     the app server runs Claude Code itself, hidden. No terminal needed. This window can close.
//   --terminal    the old way: Claude Code runs in this terminal and listens on a channel.
//   --app-only    the app server alone, with no Claude Code (home and review still work).
const terminal = process.argv.includes('--terminal')
const appOnly = process.argv.includes('--app-only')
const MODE = terminal || appOnly ? 'terminal' : 'background'
process.env.CHIRON_CLAUDE = MODE
// From the desktop shortcut there is no window to print to, so messages go to a log instead.
const quiet = process.argv.includes('--quiet')
if (quiet) {
  fs.mkdirSync(DATA, { recursive: true })
  const launchLog = path.join(DATA, 'launch.log')
  fs.writeFileSync(launchLog, '')
  console.log = (...a) => fs.appendFileSync(launchLog, a.join(' ') + '\n')
  process.on('exit', (code) => {
    if (code && win) spawn('notepad.exe', [launchLog], { detached: true, stdio: 'ignore' }).unref() // show why it didn't start
  })
}

console.log(`Starting ${name}...`)
let port = null
let running = false
for (const p of [...new Set([PORT, DEFAULT_PORT, ...[1, 2, 3, 4, 5].map((n) => DEFAULT_PORT + 2 * n)])]) {
  const h = await health(p)
  if (h?.chiron && (h.layout ?? 'stream') === LAYOUT) {
    port = p
    if ((h.claude ?? 'terminal') === MODE) running = true
    else {
      // It is running the other way (background or terminal). Stop it and start it this way.
      console.log(`  ${name} is already running the other way. Restarting it.`)
      process.env.CHIRON_PORT = String(p)
      spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'stop.js'), ...(LAYOUT === 'slides' ? ['--slides'] : [])], { stdio: 'ignore', env: process.env })
      for (let i = 0; i < 20 && !(await free(p)); i++) await sleep(250)
    }
    break
  }
  if (!h && (await free(p))) {
    port = p
    break
  }
  console.log(`  Port ${p} is in use by something else. Trying another.`)
}
if (!port) {
  console.log('Could not find a free port. Close whatever is using ports 4747 to 4758, or set CHIRON_PORT to a free one, and try again.')
  process.exit(1)
}
process.env.CHIRON_PORT = String(port)
const URL_ = `http://localhost:${port}`
fs.mkdirSync(DATA, { recursive: true })
fs.writeFileSync(path.join(DATA, '.port'), String(port))

if (!running) {
  // The app server is its own program, so it outlives this window. What it prints goes to a log.
  const logFile = path.join(DATA, 'app.log')
  const out = fs.openSync(logFile, 'w')
  spawn(process.execPath, [path.join(ROOT, 'server', 'app.js')], { detached: true, stdio: ['ignore', out, out], windowsHide: true, env: process.env }).unref()
  let ok = false
  for (let i = 0; i < 40 && !ok; i++) {
    await sleep(250)
    ok = !!(await health(port))?.chiron
  }
  if (!ok) {
    let why = ''
    try {
      why = fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-12).join('\n')
    } catch {}
    console.log(`\nThe app server did not start on port ${port}.\n${why ? `What it said:\n${why}` : `It printed nothing. Try running it directly to see why: node server/app.js`}\n`)
    process.exit(1)
  }
}

if (!process.argv.includes('--no-open')) {
  const [cmd, args] = win ? ['cmd', ['/c', 'start', '""', URL_]] : process.platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]]
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsVerbatimArguments: win }).on('error', () => console.log(`Open ${URL_} in your browser.`)).unref()
}

if (appOnly) {
  console.log(`${name} is running at ${URL_}. Home, review and past slides work without Claude Code.`)
  process.exit(0)
}

if (!terminal) {
  // The app server runs Claude Code itself, hidden, and stops it when you close the app's tab.
  console.log(`${name} is open at ${URL_}. There is nothing to do in this window, and you can close it.\nClosing the Chiron tab stops everything. Sleep doesn't. If something goes wrong, the app says so.`)
  process.exit(0)
}

console.log(`\n${name} is at ${URL_}. Claude Code is starting below.\nIt will ask you to confirm the development channel once. After that, everything happens in the app.\n`)
// The channel flag takes a list, so nothing may follow it: an opening prompt here would be read
// as another channel. CLAUDE.md and the channel server's own instructions tell Claude what to do.
const flags = ['--dangerously-load-development-channels', 'server:canvas']
const claude = win
  ? spawn(`claude ${flags.join(' ')}`, { cwd: ROOT, stdio: 'inherit', shell: true, env: process.env })
  : spawn('claude', flags, { cwd: ROOT, stdio: 'inherit', env: process.env })
claude.on('error', () => {
  console.log('Could not start Claude Code. Is it installed? See https://code.claude.com/docs')
  process.exit(1)
})
claude.on('exit', (code) => {
  console.log(`\nClaude Code has closed. The app is still running at ${URL_}. Stop it with: npm run stop${LAYOUT === 'slides' ? ':slides' : ''}`)
  process.exit(code ?? 0)
})

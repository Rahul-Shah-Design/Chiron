#!/usr/bin/env node
// The Chiron app server. Runs as its own program, so home, review and past slides
// work even when Claude Code is closed.
//   - serves the app page at http://localhost:4747
//   - /ws      the page's live link (only the app's own page may connect)
//   - /bridge  the tutor's link (only the local channel server, which holds the token)
// Listens on 127.0.0.1 only.

import http from 'node:http'
import { createRequire } from 'node:module'
const VERSION = createRequire(import.meta.url)('../package.json').version
import fs from 'node:fs'
import path from 'node:path'
import { WebSocketServer } from 'ws'
import { LAYOUT, CLAUDE, ROOT, PORT, DATA } from './config.js'
import { createRunner } from './claude.js'
import { createStore } from './store.js'
import { createStudio } from './studio.js'
import { runTool } from './tools.js'
import { createImages } from './images.js'

const DIST = path.join(ROOT, 'canvas', 'dist')
const log = (...a) => console.error('[chiron]', ...a)
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`])
// The page's own address, plus the Vite dev server when you run `npm run dev`.
const ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, 'http://localhost:5173', 'http://127.0.0.1:5173'])
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.mjs': 'text/javascript' }

const store = createStore(DATA)
const studio = createStudio(store, { log, layout: LAYOUT })
studio.images = createImages(DATA, log, path.join(ROOT, 'keys.json')) // real photos from open sources, kept in <data>/images

const server = http.createServer((req, res) => {
  if (!HOSTS.has(req.headers.host ?? '')) return res.writeHead(403).end('forbidden')
  if (req.method !== 'GET') return res.writeHead(405).end('GET only')
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
  if (urlPath === '/health') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ chiron: true, version: VERSION, layout: LAYOUT, claude: CLAUDE }))
  // A sourced photo on a slide.
  const im = /^\/image\/([a-f0-9]{12}\.(?:jpg|png))$/.exec(urlPath)
  if (im) {
    const f = studio.images.pathOf(im[1])
    if (!f || !fs.existsSync(f)) return res.writeHead(404).end('not found')
    return fs.createReadStream(f).pipe(res.writeHead(200, { 'Content-Type': MIME[path.extname(f)], 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' }))
  }
  // The recognition game, in its own frame on a recognize slide.
  const rg = /^\/recognize\/([\w-]+)\/([\w-]+)$/.exec(urlPath)
  if (rg) {
    const html = studio.recognizePage(rg[1], rg[2])
    if (!html) return res.writeHead(404).end('not found')
    return res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(html)
  }
  // A photo the learner attached, shown back in their own message.
  const ph = /^\/photo\/([\w-]+)\/([\w.-]+)$/.exec(urlPath)
  if (ph) {
    const f = store.photoPath(ph[1], ph[2])
    if (!f || !fs.existsSync(f)) return res.writeHead(404).end('not found')
    return fs.createReadStream(f).pipe(res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] ?? 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' }))
  }
  let file = path.normalize(path.join(DIST, urlPath === '/' ? 'index.html' : urlPath))
  if (!file.startsWith(DIST)) return res.writeHead(403).end('forbidden')
  if (!fs.existsSync(DIST)) {
    return res.writeHead(200, { 'Content-Type': MIME['.html'] }).end('<p>The app is not built yet. Run <code>npm run build</code> in the project folder, then reload.</p>')
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
  fs.createReadStream(file).pipe(res)
})

const pages = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 })
const bridge = new WebSocketServer({ noServer: true })

server.on('upgrade', (req, socket, head) => {
  const okHost = HOSTS.has(req.headers.host ?? '')
  const origin = req.headers.origin
  if (okHost && req.url === '/ws' && ORIGINS.has(origin)) {
    pages.handleUpgrade(req, socket, head, (ws) => pages.emit('connection', ws))
  } else if (okHost && req.url === '/bridge' && !origin && req.headers['x-chiron-token'] === store.token) {
    // Browsers always send Origin and can't read the token file, so this is a local program.
    bridge.handleUpgrade(req, socket, head, (ws) => bridge.emit('connection', ws))
  } else socket.destroy()
})

// ---------- the page ----------

const sockets = new Set()
const sendState = (ws) => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'state', ...studio.forBrowser(ws.course) }))
let scheduled = false
studio.on('state', () => {
  if (scheduled) return
  scheduled = true
  setImmediate(() => {
    scheduled = false
    sockets.forEach(sendState)
  })
})
const toAll = (msg) => sockets.forEach((ws) => ws.readyState === 1 && ws.send(JSON.stringify(msg)))
studio.on('fly', (f) => toAll({ type: 'fly', ...f }))
studio.on('note', (n) => toAll({ type: 'review_note', ...n }))
studio.on('open', (o) => toAll({ type: 'goto', ...o }))
studio.setSender((msg) => {
  const target = [...sockets].filter((ws) => ws.course === msg.course && ws.readyState === 1).at(-1)
  if (target) target.send(JSON.stringify(msg))
  return !!target
})

pages.on('connection', (ws) => {
  ws.course = null
  sockets.add(ws)
  sendState(ws)
  pageCame()
  ws.on('close', () => {
    sockets.delete(ws)
    pageLeft(ws.bye)
  })
  ws.on('message', (raw) => {
    let m
    try {
      m = JSON.parse(String(raw))
    } catch {
      return
    }
    if (m.type === 'bye') return void (ws.bye = true) // the tab is being closed on purpose
    if (m.type === 'open') ws.course = studio.course(m.course) ? m.course : null
    studio.handle(m)
    if (m.type === 'open') sendState(ws)
  })
})

// ---------- the tutor ----------
// One small interface: the app calls deliver(event), and the tutor calls tools.
// Tools always come in over /bridge, from the canvas MCP server that Claude Code starts.
// Events go out one of two ways:
//   background (default): written to the hidden Claude Code process this server runs (claude.js)
//   terminal (npm run terminal): pushed over /bridge and into a terminal session as channel events

const runner =
  CLAUDE === 'background'
    ? createRunner({ root: ROOT, data: DATA, port: PORT, layout: LAYOUT, log, onChange: (info) => studio.setClaude(info), onTurnEnd: () => studio.idle() })
    : null
studio.setClaude(runner ? runner.info() : { mode: 'terminal' })
studio.on('retry', () => runner?.retry())
runner?.setToolsConnected(() => bridge.clients.size > 0)

// How long Chiron takes to reply, written to timing.log in both modes so they can be compared.
const VISIBLE = new Set(['respond', 'say', 'show_slide', 'edit_slide', 'create_course', 'create_path'])
const waitingSince = new Map()
const timing = (line) => fs.appendFile(path.join(DATA, 'timing.log'), `${new Date().toISOString()} ${CLAUDE} ${line}\n`, () => {})
const startedAt = Date.now()
let firstReply = true

bridge.on('connection', (ws) => {
  log('tutor connected')
  const push = (event) => ws.readyState === 1 && ws.send(JSON.stringify({ type: 'push', event }))
  studio.setTutor(true, (event) => {
    waitingSince.set(event.n, { at: Date.now(), kind: event.kind })
    return runner ? runner.send(event) : push(event)
  })
  ws.on('message', async (raw) => {
    const m = JSON.parse(String(raw))
    if (m.type !== 'call') return
    let result
    try {
      const c = m.args?.course && studio.course(m.args.course)
      const s = c && m.args.slide ? studio.findSlide(c, m.args.slide) : null
      if (runner?.duplicate(m.name, !!s?.replied && !s.pending)) {
        // Claude restarted mid-turn and the event was sent again. The learner already has this reply.
        result = { ok: false, problem: 'You already replied to this answer before the restart, and the learner has that reply. Do not repeat it. Carry on with what was left.' }
      } else {
        result = await runTool(studio, m.name, m.args ?? {})
        if (result?.ok !== false) runner?.toolCalled(m.name)
      }
    } catch (err) {
      result = { ok: false, problem: String(err?.message ?? err) }
    }
    if (VISIBLE.has(m.name) && waitingSince.size) {
      const [n, first] = [...waitingSince.entries()][0]
      timing(`${first.kind} n=${n} -> ${m.name} in ${((Date.now() - first.at) / 1000).toFixed(1)}s${firstReply ? ` (first reply; ${((first.at - startedAt) / 1000).toFixed(1)}s after the app server started)` : ''}`)
      firstReply = false
      waitingSince.clear()
    }
    ws.send(JSON.stringify({ type: 'result', id: m.id, result }))
  })
  ws.on('close', () => {
    if (bridge.clients.size === 0) {
      log('tutor disconnected')
      studio.setTutor(false, null)
    }
  })
})

// In background mode, closing the Chiron tab closes everything. "Closing" means the page said so
// (it sends "bye" as the tab closes). A connection that just drops is NOT a close: that is the
// laptop sleeping, the browser putting a background tab to sleep, or the network blinking, and
// Chiron must still be here when they come back.
const GRACE = Number(process.env.CHIRON_CLOSE_GRACE_MS) || 20000 // long enough to survive a reload
const FORGOTTEN_MIN = Number(process.env.CHIRON_FORGOTTEN_MIN) || 8 * 60 // no page for this many awake minutes: stop
let closing = null
let alone = 0
const shutdown = () => {
  log('the app was closed: stopping Claude and exiting')
  runner?.stop()
  server.close()
  setTimeout(() => process.exit(0), 300)
}
function pageCame() {
  clearTimeout(closing)
  closing = null
  alone = 0
}
function pageLeft(saidBye) {
  if (!runner || sockets.size) return
  if (!saidBye) return log('the page went quiet without closing (sleep, a sleeping tab or the network): staying up')
  clearTimeout(closing)
  closing = setTimeout(() => sockets.size === 0 && shutdown(), GRACE)
}
if (runner) {
  // A tab that crashed, or was never opened, never says bye. Count minutes with no page, one tick at
  // a time: ticks don't run while the computer sleeps, so a night asleep counts as nothing.
  setInterval(() => {
    if (sockets.size) return (alone = 0)
    if (++alone >= FORGOTTEN_MIN) shutdown()
  }, 60_000).unref()
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => (runner.stop(), process.exit(0)))
  process.on('exit', () => runner.stop())
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    log(`port ${PORT} is already in use by another program.`)
    process.exit(1)
  }
  log(`could not listen on port ${PORT}: ${err.code ?? ''} ${err.message}`)
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => {
  log(`app at http://localhost:${PORT}  (data in ${DATA}, Claude Code: ${CLAUDE})`)
  runner?.start()
})

// Claude Code, running in the background. The app server starts one hidden Claude Code process
// and keeps it open, so the learner never needs a terminal:
//
//   claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode dontAsk
//          --allowedTools "mcp__canvas__*" WebSearch WebFetch
//
// - What the learner does goes in on stdin, one message per event, in the same
//   <channel source="canvas" ...> form the skill already expects.
// - Chiron still answers only through the canvas tools (the MCP server in .mcp.json).
// - Sign-in is the learner's own Claude plan. No API key is required or passed.
// - Nothing here skips permissions. dontAsk denies anything that would have asked, and the
//   allowed tools are the same three as in .claude/settings.json. A refused tool is written to
//   claude.log and the lesson carries on. (They are repeated on the command line because Claude
//   Code ignores a project's allow rules in this mode until the folder has been trusted once.)

import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ALLOWED = ['mcp__canvas__*', 'WebSearch', 'WebFetch'] // keep in step with .claude/settings.json
const VISIBLE = new Set(['respond', 'say', 'show_slide', 'edit_slide', 'create_course', 'create_path']) // tool calls the learner sees
const win = process.platform === 'win32'
const SIGN_IN = ['authentication_failed', 'oauth_org_not_allowed']
const LIMIT = ['rate_limit', 'billing_error', 'account_on_hold']

// Learner text is JSON inside the tag. Escaping < and > keeps the JSON identical in meaning and
// makes it impossible for anything typed in the app to close the tag or open a new one.
export function asChannelMessage(event) {
  const { kind, course, n, ...body } = event
  const safe = (v) => String(v).replace(/[^A-Za-z0-9_-]/g, '_')
  const json = JSON.stringify(body).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
  return `<channel source="canvas" kind="${safe(kind)}" course="${safe(course ?? 'home')}" n="${safe(n)}">\n${json}\n</channel>`
}

export function createRunner({ root, data, port, layout, log, onChange, onTurnEnd }) {
  const bin = process.env.CHIRON_CLAUDE_BIN ? process.env.CHIRON_CLAUDE_BIN.split(' ') : ['claude'] // overridden only by the tests
  const sessionFile = path.join(data, '.claude-session')
  const logFile = path.join(data, 'claude.log')
  const note = (...a) => {
    const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`
    try {
      fs.appendFileSync(logFile, line)
    } catch {}
  }

  let child = null
  let stopping = false
  let restarts = 0 // unplanned restarts since the last turn that finished cleanly
  let fresh = false // this process has no memory of earlier sessions
  let sawOutput = false
  let resumed = null
  let lastError = null
  let inflight = [] // events sent that no finished turn has covered yet
  let backlog = [] // events waiting for a process to send them to
  let resendWindow = false
  const info = { mode: 'background', state: 'starting', problem: null }
  const set = (state, problem = null) => {
    Object.assign(info, { state, problem })
    onChange({ ...info })
  }
  const problem = (kind, text, can_retry = true) => {
    note('problem', kind, text)
    set('problem', { kind, text, can_retry })
  }
  const readSession = () => {
    try {
      return JSON.parse(fs.readFileSync(sessionFile, 'utf8')).id || null
    } catch {
      return null
    }
  }
  const saveSession = (id) => {
    try {
      fs.writeFileSync(sessionFile, JSON.stringify({ id, saved: new Date().toISOString() }))
    } catch {}
  }
  // The learner signs in with their own Claude plan, so no API key is handed to Claude Code.
  const env = () => {
    const e = { ...process.env, CHIRON_LAYOUT: layout, CHIRON_PORT: String(port), CHIRON_DATA: data, CHIRON_CLAUDE: 'background' }
    delete e.ANTHROPIC_API_KEY
    delete e.ANTHROPIC_AUTH_TOKEN
    return e
  }
  const quote = (a) => (/[\s*"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)
  const run = (args, opts) =>
    win && bin.length === 1
      ? spawn([bin[0], ...args].map(quote).join(' '), { ...opts, shell: true, windowsHide: true }) // claude is a .cmd on Windows; no window
      : spawn(bin[0], [...bin.slice(1), ...args], { ...opts, windowsHide: true })

  // Is Claude Code installed and signed in? Asked before starting, so the app can say so plainly.
  const check = () =>
    new Promise((done) => {
      const p = run(['auth', 'status'], { cwd: root, env: env(), stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      let err = ''
      const timer = setTimeout(() => (p.kill(), done({ ok: true })), 20000) // don't hold the lesson up on a slow check
      p.stdout.on('data', (d) => (out += d))
      p.stderr.on('data', (d) => (err += d))
      p.on('error', () => (clearTimeout(timer), done({ ok: false, kind: 'not_installed' })))
      p.on('exit', (code) => {
        clearTimeout(timer)
        if (/not recognized|not found|ENOENT/i.test(err) || code === 127 || (win && code === 9009)) return done({ ok: false, kind: 'not_installed' })
        try {
          return done(JSON.parse(out).loggedIn === false ? { ok: false, kind: 'not_signed_in' } : { ok: true })
        } catch {
          return done({ ok: true }) // an older version without this command: let the real start decide
        }
      })
    })
  const TEXT = {
    not_installed: 'Claude Code isn’t installed on this computer, or isn’t on the PATH. Install it from https://code.claude.com, then try again.',
    not_signed_in: 'Claude Code isn’t signed in. Open a terminal, run “claude”, sign in with your Claude plan, close it, then try again.',
  }

  async function start({ thenResend = false } = {}) {
    if (child || stopping) return
    set('starting')
    const ok = await check()
    if (!ok.ok) return problem(ok.kind, TEXT[ok.kind])
    if (child || stopping) return
    resumed = readSession()
    fresh = !resumed
    sawOutput = false
    lastError = null
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', ...(resumed ? ['--resume', resumed] : []), '--allowedTools', ...ALLOWED]
    note('start', resumed ? `resuming ${resumed}` : 'new session')
    const p = (child = run(args, { cwd: root, env: env(), stdio: ['pipe', 'pipe', 'pipe'] }))
    let buf = ''
    let errText = ''
    p.stdout.on('data', (d) => {
      buf += d
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        try {
          handle(JSON.parse(line))
        } catch {
          note('stdout', line.slice(0, 300))
        }
      }
    })
    p.stderr.on('data', (d) => {
      errText = (errText + d).slice(-2000)
      note('stderr', String(d).trim().slice(0, 500))
    })
    p.stdin.on('error', () => {})
    p.on('error', () => {
      if (child === p) child = null
      problem('not_installed', TEXT.not_installed)
    })
    p.on('exit', (code) => {
      if (child !== p) return
      child = null
      note('exit', String(code))
      if (stopping) return
      if (resumed && !sawOutput && /no conversation|not found|session/i.test(errText)) {
        // The saved session can't be resumed. Start fresh; the first event tells Chiron to open the course again.
        note('could not resume, starting fresh')
        try {
          fs.unlinkSync(sessionFile)
        } catch {}
        return start({ thenResend: true })
      }
      if (/not recognized|command not found/i.test(errText)) return problem('not_installed', TEXT.not_installed)
      if (restarts < 1) {
        restarts++
        note('stopped unexpectedly, restarting once')
        return start({ thenResend: true })
      }
      problem('stopped', 'Claude stopped and didn’t come back after one restart. Your work is saved.')
    })
    set('ready')
    if (thenResend) resend()
    flush()
    // The canvas tools arrive through the MCP server Claude Code starts. If they never connect, say so.
    setTimeout(() => {
      if (child === p && !info.problem && !toolsConnected()) {
        problem('not_loaded', 'Claude Code started, but Chiron’s tools didn’t load. Check that .mcp.json is in the project folder. If Claude Code now runs in bare mode by default, this is the cause: tell Claude about it.')
      }
    }, 60000).unref()
  }

  let toolsConnected = () => true
  const write = (event) => {
    // A photo the learner attached goes to Claude as the picture itself, beside the event's text.
    let content = asChannelMessage(event)
    const file = event.photo?.attached && event.photo.file && event.course ? path.join(data, 'courses', event.course, 'photos', path.basename(event.photo.file)) : null
    if (file && fs.existsSync(file)) {
      const type = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }[path.extname(file)]
      content = [{ type: 'text', text: content }, { type: 'image', source: { type: 'base64', media_type: type, data: fs.readFileSync(file).toString('base64') } }]
    }
    child.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n')
    note('sent', event.kind, `n=${event.n}`, event.resent_after_restart ? 'resent' : '')
  }
  function flush() {
    if (!child) return
    for (const event of backlog.splice(0)) {
      const e = fresh ? { ...event, new_session: 'This is a new Claude Code session with no memory of earlier ones. Use the chiron-canvas skill. If this event is about a course, call open_course for it before you reply.' } : event
      fresh = false
      inflight.push({ event, replied: false })
      write(e)
    }
  }
  // After a restart: send again whatever Claude hadn't finished, saying whether a reply already went out.
  function resend() {
    const again = inflight.splice(0)
    if (!again.length) return
    resendWindow = true
    backlog.unshift(
      ...again.map(({ event, replied }) => ({
        ...event,
        resent_after_restart: replied
          ? 'Claude Code restarted while handling this. Your reply to it is ALREADY on the learner’s screen. Do not reply to it again. Call get_canvas to see where things stand, then finish only what was left, such as making the next slide.'
          : 'Claude Code restarted before this got a reply. Reply to it once, as usual.',
      })),
    )
  }

  function handle(m) {
    sawOutput = true
    if (m.session_id && m.session_id !== resumed) saveSession((resumed = m.session_id))
    if (m.type === 'system' && m.subtype === 'init') {
      const skills = m.skills ?? m.slash_commands ?? []
      const server = (m.mcp_servers ?? []).find((s) => s.name === 'canvas')
      const missing = [!skills.includes('chiron-canvas') && 'the chiron-canvas skill', (!server || ['failed', 'disabled'].includes(server.status)) && 'the canvas tools'].filter(Boolean)
      note('init', `version ${m.claude_code_version ?? '?'}`, `skill ${skills.includes('chiron-canvas')}`, `canvas ${server?.status ?? 'missing'}`, `slide-builder ${(m.agents ?? []).includes('slide-builder')}`)
      if (missing.length) problem('not_loaded', `Claude Code started without ${missing.join(' and ')}, so Chiron can’t teach. If Claude Code now runs in bare mode by default, this is the cause: tell Claude about it.`)
    } else if (m.type === 'system' && m.subtype === 'api_retry') {
      if (LIMIT.includes(m.error) || m.usage_limit) {
        const at = m.usage_limit?.resets_at ? ` It resets around ${new Date(m.usage_limit.resets_at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ''
        set(info.state, { kind: 'limit', text: `Your Claude plan has hit its limit, so Chiron is waiting.${at}`, can_retry: false })
      }
    } else if (m.type === 'system' && /permission/.test(m.subtype ?? '')) {
      denied([m])
    } else if (m.type === 'assistant' && m.error) {
      lastError = { error: m.error, text: (m.message?.content ?? []).map((c) => c.text ?? '').join(' ').slice(0, 300) }
    } else if (m.type === 'result') {
      denied(m.permission_denials ?? [])
      if (m.is_error) {
        const e = lastError?.error
        if (SIGN_IN.includes(e)) problem('not_signed_in', TEXT.not_signed_in)
        else if (LIMIT.includes(e)) problem('limit', 'Your Claude plan has hit its limit. Chiron will be back when it resets. Review and everything you’ve made still work.')
        else problem('error', `Claude ran into a problem: ${(lastError?.text || m.result || 'no details').slice(0, 200)}`)
      } else {
        restarts = 0
        if (info.problem && info.problem.kind !== 'not_loaded') set('ready')
      }
      lastError = null
      // Claude Code may have queued later events behind this turn. Those are still in progress.
      const queued = Math.min(inflight.length, m.queued_turn_count ?? 0)
      inflight = queued ? inflight.slice(-queued) : []
      if (!inflight.length) {
        resendWindow = false
        onTurnEnd()
      }
    }
  }
  // A refused tool is logged, never retried around, and never added to the allowed list.
  function denied(list) {
    for (const d of list) {
      const name = d.tool_name ?? d.tool ?? d.name ?? '?'
      note('tool refused', name, JSON.stringify(d.tool_input ?? d.input ?? {}).slice(0, 300))
      if (name === 'Skill') problem('not_loaded', 'Claude Code refused to load the chiron-canvas skill, so Chiron can’t teach. The allowed tools are unchanged: this needs your decision. See claude.log in the data folder.')
    }
  }

  function kill(p) {
    if (!p?.pid) return
    try {
      if (win) spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true })
      else p.kill('SIGTERM')
    } catch {}
  }

  return {
    info: () => ({ ...info }),
    start,
    setToolsConnected: (f) => (toolsConnected = f),
    // Called by the app for every event, in order.
    send(event) {
      backlog.push(event)
      if (child) flush()
      else if (!stopping && info.state !== 'starting' && info.problem?.kind !== 'stopped') start()
    },
    // The app tells the runner when Chiron's reply reached the learner, so a restart never repeats it.
    toolCalled(name) {
      if (VISIBLE.has(name)) for (const x of inflight) x.replied = true
    },
    // During a resend, a second respond to an answer that already has one is refused.
    duplicate: (name, alreadyReplied) => resendWindow && name === 'respond' && alreadyReplied,
    retry() {
      restarts = 0
      if (child) return
      start({ thenResend: true })
    },
    // Closing the app stops Claude. Nothing is left running.
    stop() {
      stopping = true
      const p = child
      child = null
      if (!p) return
      try {
        p.stdin.end()
      } catch {}
      kill(p)
    },
  }
}

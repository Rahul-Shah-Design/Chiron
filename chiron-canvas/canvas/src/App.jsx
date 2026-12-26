import { useCallback, useEffect, useRef, useState } from 'react'
import { useStudio } from './useStudio.js'
import Lesson, { CourseId } from './Lesson.jsx'
import SlidesLesson from './SlidesLesson.jsx'
import Home, { CardList } from './Home.jsx'
import Review, { startSession } from './Review.jsx'
import { Dots } from './bits.jsx'

export default function App() {
  const [route, setRoute] = useState({ view: 'home' })
  const [fly, setFly] = useState(null)
  const [session, setSession] = useState(null) // a flashcard review in progress
  const [settingsOpen, setSettingsOpen] = useState(false)
  const opener = useRef(null)
  const sendRef = useRef(null)
  const go = useCallback((r) => {
    setRoute(r)
    sendRef.current?.({ type: 'open', course: r.view === 'course' ? r.course : null })
  }, [])
  const { state, connected, send, linkFor } = useStudio({
    onFly: (f) => setFly({ ...f, key: Date.now() }),
    onGoto: (g) => go(g.course ? { view: 'course', course: g.course } : { view: 'path', path: g.path }),
  })
  sendRef.current = send
  // Flashcard counts depend on the time, so ask for a fresh copy when the page comes back into view
  // and at least once an hour.
  useEffect(() => {
    const ping = () => document.visibilityState === 'visible' && sendRef.current?.({ type: 'refresh' })
    document.addEventListener('visibilitychange', ping)
    const timer = setInterval(ping, 60 * 60 * 1000)
    return () => (document.removeEventListener('visibilitychange', ping), clearInterval(timer))
  }, [])
  const openSettings = useCallback(() => {
    opener.current = document.activeElement
    setSettingsOpen(true)
  }, [])
  const closeSettings = useCallback(() => {
    setSettingsOpen(false)
    opener.current?.focus?.()
  }, [])

  if (!state) {
    return (
      <main className="empty">
        <h1>Chiron</h1>
        <p>{connected ? 'Loading.' : 'Starting up. If this stays, open Chiron again from its shortcut.'}</p>
      </main>
    )
  }
  const { home, tutor, course } = state
  // Two versions run side by side for comparison. The app server says which one this is.
  const LessonView = state.layout === 'slides' ? SlidesLesson : Lesson
  document.title = state.layout === 'slides' ? 'Chiron · slides only' : 'Chiron · one stream'
  const inLesson = route.view === 'course' && !!course && course.id === route.course
  const review = (opts) => {
    setSession(startSession(home, opts))
    go({ view: 'review' })
  }

  return (
    <div className="app">
      {!connected && <p className="app-warn" role="status">Chiron has stopped. Open it again from its shortcut, or run <code>npm start</code> in the project folder.</p>}
      {connected && tutor.claude?.problem && (
        <p className="app-warn" role="alert">
          {tutor.claude.problem.text}{' '}
          {tutor.claude.problem.can_retry && <button type="button" className="quiet" onClick={() => send({ type: 'claude_retry' })}>Try again</button>}
        </p>
      )}
      {inLesson ? (
        <CourseId.Provider value={course.id}>
        <LessonView
          key={`${course.id}-${route.startAt ?? ''}`}
          course={route.project ? { ...course, last_view: { tab: 'project' } } : course}
          tutor={tutor}
          send={send}
          linkFor={linkFor}
          goHome={() => go({ view: 'home' })}
          openSettings={openSettings}
          startAt={route.startAt}
          back={route.fromReview && session ? { label: 'Back to your review', go: () => go({ view: 'review' }) } : null}
        />
        </CourseId.Provider>
      ) : route.view === 'review' && session ? (
        <Review home={home} send={send} session={session} setSession={setSession} go={go} tutor={tutor} />
      ) : route.view === 'cards' && home.courses.some((c) => c.id === route.course) ? (
        <CardList home={home} courseId={route.course} send={send} go={go} review={review} />
      ) : route.view === 'path' && home.paths.some((p) => p.id === route.path) ? (
        <PathView path={home.paths.find((p) => p.id === route.path)} home={home} send={send} go={go} tutor={tutor} />
      ) : (
        <Home home={home} tutor={tutor} send={send} go={go} review={review} openSettings={openSettings} />
      )}

      {settingsOpen && <Settings voice={home.settings.voice} send={send} onClose={closeSettings} />}
      {fly && <Fly key={fly.key} fly={fly} onDone={() => setFly(null)} />}
    </div>
  )
}

// How Chiron talks. A style is a preset of three dials. It is always the same Chiron.
const STYLES = {
  lively: ['Lively', 'Excited, warm and a bit nerdy', { energy: 5, humor: 4, detail: 2 }],
  dry: ['Dry', 'Quieter, with a deadpan joke now and then', { energy: 2, humor: 3, detail: 2 }],
  straight: ['Straight to the point', 'Just the teaching', { energy: 2, humor: 1, detail: 4 }],
}
const DIALS = [['energy', 'Energy', 'Calm', 'Excited'], ['humor', 'Humor', 'None', 'Plenty'], ['detail', 'Detail', 'Short', 'Thorough']]
// A window in the middle of the app, over everything, with the rest dimmed.
function Settings({ voice, send, onClose }) {
  const [local, setLocal] = useState(voice) // shown at once; the server copy follows
  const win = useRef(null)
  useEffect(() => {
    setLocal(voice)
  }, [voice.style, voice.energy, voice.humor, voice.detail])
  const set = (v) => {
    setLocal({ ...local, ...v })
    send({ type: 'settings', voice: { ...local, ...v } })
  }
  useEffect(() => {
    win.current?.querySelector('input:checked, input')?.focus()
    const key = (e) => {
      if (e.key === 'Escape') return onClose()
      if (e.key !== 'Tab') return
      // Keep Tab inside the window while it is open.
      const els = [...win.current.querySelectorAll('button, input')]
      const first = els[0]
      const last = els.at(-1)
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus())
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus())
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="settings-window" role="dialog" aria-modal="true" aria-labelledby="set-h" ref={win}>
        <header>
          <h2 id="set-h">How Chiron talks</h2>
          <button type="button" className="x" onClick={onClose} aria-label="Close settings">×</button>
        </header>
        <div className="settings-body">
          <fieldset className="styles">
            <legend className="sr-only">Style</legend>
            {Object.entries(STYLES).map(([k, [label, about, dials]]) => (
              <label key={k} className={local.style === k ? 'picked' : ''}>
                <input type="radio" name="style" checked={local.style === k} onChange={() => set({ style: k, ...dials })} />
                <span><strong>{label}</strong><span className="fine">{about}</span></span>
              </label>
            ))}
          </fieldset>
          {DIALS.map(([k, label, lo, hi]) => (
            <label key={k} className="dial">
              <span className="dial-name">{label}</span>
              <span className="dial-end">{lo}</span>
              <input type="range" min="1" max="5" step="1" value={local[k]} aria-label={`${label}, from ${lo} to ${hi}`} aria-valuetext={`${local[k]} of 5`} onChange={(e) => set({ style: 'custom', [k]: Number(e.target.value) })} />
              <span className="dial-end">{hi}</span>
            </label>
          ))}
          <p className="fine">You can also just tell Chiron: “less bubbly,” “be funnier,” “just the facts.”</p>
        </div>
        <footer><button type="button" className="primary" onClick={onClose}>Done</button></footer>
      </div>
    </div>
  )
}

// A piece moving into the takeaway tab or the flashcards button.
function Fly({ fly, onDone }) {
  const chip = useRef(null)
  useEffect(() => {
    const target = document.querySelector(`[data-fly="${fly.to}"]`)
    const el = chip.current
    if (!target || !el) return onDone()
    target.classList.add('landed')
    const off = setTimeout(() => target.classList.remove('landed'), 1600)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const t = setTimeout(onDone, 1200)
      return () => (clearTimeout(t), clearTimeout(off))
    }
    const a = el.getBoundingClientRect()
    const b = target.getBoundingClientRect()
    const anim = el.animate(
      [
        { transform: 'translate(0,0) scale(1)', opacity: 1 },
        { transform: `translate(${b.left + b.width / 2 - a.left - a.width / 2}px, ${b.top + b.height / 2 - a.top - a.height / 2}px) scale(0.35)`, opacity: 0.4 },
      ],
      { duration: 900, easing: 'ease-in', delay: 350 },
    )
    anim.onfinish = onDone
    return () => clearTimeout(off)
  }, [fly, onDone])
  return (
    <div ref={chip} className="fly" role="status">
      {fly.to === 'cards' ? 'New flashcard: ' : 'Added to your project: '}
      {fly.text}
    </div>
  )
}

// ---------- a learning path: map with arrows, and the same thing as a list ----------

function PathView({ path, home, send, go, tutor }) {
  const [asList, setAsList] = useState(false)
  const [adding, setAdding] = useState('')
  const op = (m) => send({ type: 'path', path: path.id, ...m })
  const entries = path.entries
  const depth = {}
  const d = (e, seen = []) => depth[e.id] ?? (depth[e.id] = seen.includes(e.id) ? 0 : Math.max(0, ...e.needs.map((n) => { const x = entries.find((y) => y.id === n); return x ? d(x, [...seen, e.id]) + 1 : 0 })))
  entries.forEach((e) => d(e))
  const cols = Math.max(0, ...Object.values(depth)) + 1
  const rows = [...Array(cols)].map((_, c) => entries.filter((e) => depth[e.id] === c))
  const pos = Object.fromEntries(rows.flatMap((col, c) => col.map((e, r) => [e.id, [30 + c * 250, 24 + r * 86]])))
  const height = 24 + Math.max(1, ...rows.map((r) => r.length)) * 86
  const label = (e) => (e.known ? 'Skipped' : e.done ? 'Done' : e.course ? 'In progress' : e.ready ? 'Ready' : 'Not started')
  const open = (e) => (e.course ? go({ view: 'course', course: e.course }) : send({ type: 'start_entry', path: path.id, entry: e.id }))
  const loose = home.courses.filter((c) => !c.path)

  return (
    <main className="path">
      <div className="home-top">
        <button type="button" className="brand" onClick={() => go({ view: 'home' })} aria-label="Chiron: go to home">Chiron</button>
        <button type="button" className="quiet" onClick={() => go({ view: 'home' })}>Back to home</button>
      </div>
      <header>
        <span className="kicker">Learning path</span>
        <h1>{path.title}</h1>
        {path.goal && <p>{path.goal}</p>}
        <p className="fine">Nothing is locked. “Ready” means what it builds on is done. Each course is planned in detail when you start it.</p>
        <button type="button" className="quiet" aria-pressed={asList} onClick={() => setAsList((v) => !v)}>{asList ? 'Show as a map' : 'Show as a list'}</button>
      </header>

      {!asList && (
        <div className="path-map">
          <svg viewBox={`0 0 ${cols * 250 + 20} ${height}`} style={{ width: Math.min(cols * 250 + 20, 1100) }} role="img" aria-label={`Map of ${entries.length} courses. ${entries.map((e) => `${e.title}${e.needs.length ? ` builds on ${e.needs.map((n) => entries.find((x) => x.id === n)?.title).join(' and ')}` : ''}`).join('. ')}.`}>
            <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#5b6270" /></marker></defs>
            {entries.flatMap((e) => e.needs.filter((n) => pos[n]).map((n) => (
              <path key={`${n}-${e.id}`} d={`M ${pos[n][0] + 200} ${pos[n][1] + 30} C ${pos[n][0] + 225} ${pos[n][1] + 30}, ${pos[e.id][0] - 25} ${pos[e.id][1] + 30}, ${pos[e.id][0]} ${pos[e.id][1] + 30}`} fill="none" stroke="#5b6270" strokeWidth="1.5" markerEnd="url(#arr)" />
            )))}
            {entries.map((e) => (
              <g key={e.id} transform={`translate(${pos[e.id][0]}, ${pos[e.id][1]})`}>
                <rect width="200" height="60" rx="8" className={`node${e.ready ? ' ready' : ''}${e.done ? ' done' : ''}`} />
                <text x="12" y="25" className="node-title">{e.title.length > 26 ? e.title.slice(0, 25) + '…' : e.title}</text>
                <text x="12" y="45" className="node-status">{label(e)}</text>
              </g>
            ))}
          </svg>
        </div>
      )}

      <ol className="path-list">
        {entries.map((e, i) => {
          const c = home.courses.find((x) => x.id === e.course)
          return (
            <li key={e.id} className={e.ready ? 'ready' : ''}>
              <div className="path-entry">
                <Rename value={e.title} label={`Name of course ${i + 1}`} onSave={(title) => op({ op: 'rename', entry: e.id, title })} />
                <span className={`badge${e.ready ? ' ready' : ''}`}>{label(e)}</span>
                {c && <Dots topics={c.topics} />}
                <button type="button" className="primary" disabled={!e.course && !tutor.connected} onClick={() => open(e)}>{e.course ? 'Open' : 'Start'}</button>
              </div>
              {e.summary && <p className="fine">{e.summary}</p>}
              {e.needs.length > 0 && <p className="fine">Builds on: {e.needs.map((n) => entries.find((x) => x.id === n)?.title).join(', ')}</p>}
              <div className="path-tools">
                <label><input type="checkbox" checked={e.known} onChange={(ev) => op({ op: 'known', entry: e.id, known: ev.target.checked })} /> I already know this</label>
                <button type="button" className="quiet" disabled={i === 0} onClick={() => op({ op: 'move', entry: e.id, by: -1 })}>Move up</button>
                <button type="button" className="quiet" disabled={i === entries.length - 1} onClick={() => op({ op: 'move', entry: e.id, by: 1 })}>Move down</button>
                <details>
                  <summary>Builds on…</summary>
                  {entries.filter((x) => x.id !== e.id).map((x) => (
                    <label key={x.id}><input type="checkbox" checked={e.needs.includes(x.id)} onChange={(ev) => op({ op: 'needs', entry: e.id, needs: ev.target.checked ? [...e.needs, x.id] : e.needs.filter((n) => n !== x.id) })} /> {x.title}</label>
                  ))}
                </details>
                <button type="button" className="quiet" onClick={() => window.confirm(`Remove “${e.title}” from this path?`) && op({ op: 'remove', entry: e.id })}>Remove</button>
              </div>
            </li>
          )
        })}
      </ol>
      <form className="path-add" onSubmit={(e) => { e.preventDefault(); op({ op: 'add', title: adding }); setAdding('') }}>
        <label htmlFor="padd">Add a course</label>
        <input id="padd" value={adding} onChange={(e) => setAdding(e.target.value)} placeholder="Course name" />
        <button type="submit" className="quiet" disabled={!adding.trim()}>Add</button>
        {loose.length > 0 && (
          <>
            <label htmlFor="pexist">or add one you’ve started</label>
            <select id="pexist" value="" onChange={(e) => e.target.value && op({ op: 'add_course', course: e.target.value })}>
              <option value="">Choose…</option>
              {loose.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </>
        )}
      </form>
      {!tutor.connected && <p className="offline" role="status">Chiron isn’t connected, so new courses can’t start right now. You can still edit the path and open courses you’ve begun.</p>}
    </main>
  )
}

function Rename({ value, label, onSave }) {
  const [v, setV] = useState(value)
  useEffect(() => {
    setV(value)
  }, [value])
  return <input className="rename" aria-label={label} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() && v !== value && onSave(v)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

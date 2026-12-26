// Flashcard review: one card at a time, filling the window. The dates come from the FSRS library
// on the app server. Works with Chiron closed. No streaks, no overdue counts, no guilt.
import { useEffect, useRef, useState } from 'react'
import { reducedMotion } from './parts.jsx'

const RATES = [['again', 'Forgot it'], ['hard', 'Hard'], ['good', 'Got it'], ['easy', 'Easy']]
const shuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1])
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

// When a card would come back, in words. The date itself is worked out by ts-fsrs on the server.
export function when(iso, rating) {
  const mins = (new Date(iso) - Date.now()) / 60000
  if (mins < 60) return rating === 'again' ? 'again in a bit' : `${Math.max(1, Math.round(mins))} min`
  if (mins < 60 * 24) return plural(Math.round(mins / 60), 'hour')
  return plural(Math.round(mins / 1440), 'day')
}

// A session is kept by the app shell, so leaving to look at a slide and coming back loses nothing.
export function startSession(home, { course = null, practice = false } = {}) {
  const pool = home.courses.filter((c) => !course || c.id === course).flatMap((c) => c.cards.filter((k) => practice || new Date(k.due) <= new Date()).map((k) => ({ course: c.id, id: k.id })))
  return { course, practice, queue: shuffle(pool), i: 0, total: pool.length, forgot: [], got: [], undo: null }
}

export default function Review({ home, send, session, setSession, go, tutor }) {
  const { queue, i, practice } = session
  const [flipped, setFlipped] = useState(!!session.resume)
  const [typed, setTyped] = useState('')
  // A typed answer Chiron is checking: { id, card, state: 'waiting' | 'done' | 'gave_up', note, suggested, suggested_back }.
  // The id ties a note to one showing of one card, so a late note never lands on another card.
  const [check, setCheck] = useState(null)
  const checkRef = useRef(null)
  checkRef.current = check
  useEffect(() => {
    const onNote = (e) => {
      const n = e.detail
      if (checkRef.current?.id === n.check && checkRef.current.state === 'waiting') setCheck({ ...checkRef.current, state: 'done', note: n.note, suggested: n.suggested, suggested_back: n.suggested_back })
    }
    window.addEventListener('chiron-review-note', onNote)
    return () => window.removeEventListener('chiron-review-note', onNote)
  }, [])
  // After 10 seconds with no note, carry on as a normal flip.
  useEffect(() => {
    if (check?.state !== 'waiting') return
    const t = setTimeout(() => setCheck((c) => (c?.id === check.id && c.state === 'waiting' ? { ...c, state: 'gave_up' } : c)), 10_000)
    return () => clearTimeout(t)
  }, [check?.id, check?.state])
  const back = useRef(null)
  const input = useRef(null)
  const at = queue[i]
  const course = at && home.courses.find((c) => c.id === at.course)
  const card = course?.cards.find((k) => k.id === at.id)
  const left = new Set(queue.slice(i).map((x) => x.id)).size
  const done = session.total - left

  const flip = (withCheck) => {
    // Checking flips the card right away. Rating works the whole time; the note is extra.
    if (withCheck && typed.trim() && tutor?.connected) {
      const id = `${at.id}-${Date.now()}`
      setCheck({ id, card: at.id, state: 'waiting' })
      send({ type: 'review_check', course: at.course, id: at.id, answer: typed.trim(), check: id })
    }
    setFlipped(true)
    setTimeout(() => back.current?.focus(), reducedMotion() ? 0 : 260)
  }
  const rate = (rating) => {
    send({ type: 'review', course: at.course, id: at.id, rating, practice })
    const again = rating === 'again'
    setSession({
      ...session,
      // Forgot it: the card goes to the end of this session and keeps coming back until they get it.
      queue: again ? [...queue, at] : queue,
      i: i + 1,
      forgot: again && !session.forgot.includes(at.id) ? [...session.forgot, at.id] : session.forgot,
      got: again ? session.got : [...session.got, at.id],
      undo: { ...session, undo: null, resume: false, card: at },
      resume: false,
    })
    setFlipped(false)
    setTyped('')
    setCheck(null) // a note still on its way belongs to that card, not the next one
  }
  const undo = () => {
    const u = session.undo
    send({ type: 'review_undo', course: u.card.course, id: u.card.id })
    const { card: _c, ...rest } = u
    setSession(rest)
    setFlipped(true)
  }
  useEffect(() => {
    if (!flipped) input.current?.focus()
  }, [i, flipped])
  useEffect(() => {
    const key = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !card) return
      const inBox = e.target === input.current
      if (!flipped && ((e.key === ' ' && (!inBox || !typed)) || (e.key === 'Enter' && inBox))) {
        e.preventDefault()
        flip(e.key === 'Enter')
      } else if (flipped && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        rate(RATES[Number(e.key) - 1][0])
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const last = home.courses.find((c) => c.id === (session.course ?? home.last_course))
  const bar = (
    <header className="rv-bar">
      <span className="rv-name">{practice ? 'Practice' : 'Review'}</span>
      <span className="rv-progress">
        <span className="rv-track" role="progressbar" aria-valuemin={0} aria-valuemax={session.total} aria-valuenow={done} aria-label="Cards done"><i style={{ width: `${session.total ? (done / session.total) * 100 : 100}%` }} /></span>
        <span>{left ? `${plural(left, 'card')} left` : 'Done'}</span>
      </span>
      {left > 0 ? <button type="button" className="quiet" onClick={() => go({ view: 'home' })}>Stop for now</button> : <span />}
    </header>
  )

  if (!card) {
    const n = session.total
    const f = session.forgot.length
    return (
      <main className="rv">
        {bar}
        <section className="rv-done">
          <h1>{n ? 'That’s all of them' : 'Nothing to review right now'}</h1>
          {n > 0 && <p>{plural(n, 'card')}. {f ? `You forgot ${f} at first, then got ${f === 1 ? 'it' : 'them'}.` : 'You remembered every one.'}</p>}
          {f > 0 && <p className="fine">Chiron will bring the tricky ones into your next lesson.</p>}
          <p className="rv-actions">
            <button type="button" className="primary" onClick={() => go({ view: 'home' })}>Back to home</button>
            {last && <button type="button" className="quiet" onClick={() => go({ view: 'course', course: last.id })}>Continue {last.title.split(' ')[0]}</button>}
            {session.undo && <button type="button" className="linkish" onClick={undo}>Undo the last one</button>}
          </p>
        </section>
      </main>
    )
  }

  return (
    <main className="rv">
      {bar}
      <section className="rv-stage">
        <div className={`rv-card${flipped ? ' flipped' : ''}`} key={`${at.id}-${i}`}>
          {!flipped ? (
            <div className="rv-face front">
              <span className="rv-course">{course.title}</span>
              <p className="rv-front">{card.front}</p>
              <span className="fine">Say it in your head, or type it below</span>
            </div>
          ) : (
            <div className="rv-face back" tabIndex={-1} ref={back} aria-live="polite">
              <span className="rv-course">{card.front}</span>
              <p className="rv-back">{card.back}</p>
              <hr />
              {typed.trim() && <p className="rv-typed"><strong>You typed:</strong> {typed}</p>}
              {check?.card === at.id && check.state === 'waiting' && <p className="rv-note waiting" role="status"><span className="dots3" aria-hidden="true"><i /><i /><i /></span>Chiron is checking your answer. You can rate it now.</p>}
              {check?.card === at.id && check.state === 'done' && (
                <div className="rv-note" role="status">
                  <p><strong>Chiron:</strong> {check.note}</p>
                  {check.suggested_back && (
                    <p className="rv-fix">
                      The back may be wrong. Suggested: “{check.suggested_back}”{' '}
                      <button type="button" className="linkish" onClick={() => { send({ type: 'card_edit', course: at.course, id: at.id, front: card.front, back: check.suggested_back }); setCheck({ ...check, suggested_back: null }) }}>Use this back</button>
                    </p>
                  )}
                </div>
              )}
              {card.source_slide && (
                <button type="button" className="linkish" onClick={() => { setSession({ ...session, resume: true }); go({ view: 'course', course: at.course, startAt: card.source_slide, fromReview: true }) }}>See the slide it came from</button>
              )}
            </div>
          )}
        </div>
        {!flipped ? (
          <form className="rv-answer" onSubmit={(e) => (e.preventDefault(), flip(true))}>
            <label className="sr-only" htmlFor="rv-in">Your answer (optional)</label>
            <input id="rv-in" ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Your answer (optional)" autoComplete="off" />
            {typed.trim() && tutor?.connected ? (
              <>
                <button type="submit" className="primary">Check my answer</button>
                <button type="button" className="linkish rv-just" onClick={() => flip(false)}>Just flip</button>
              </>
            ) : (
              <button type="submit" className="primary">Flip</button>
            )}
          </form>
        ) : (
          <>
            {practice && <p className="fine rv-practice">Practice: only Forgot it changes when you’ll see this again.</p>}
            <div className="rv-rate" role="group" aria-label="How did that go?">
              {RATES.map(([k, label], n) => {
                const sug = check?.card === at.id && check.state === 'done' && check.suggested === k
                return (
                  <button key={k} type="button" className={sug ? 'suggested' : undefined} onClick={() => rate(k)} aria-keyshortcuts={String(n + 1)}>
                    {sug && <em className="rv-sug">Suggested</em>}
                    <strong>{label}</strong>
                    {!practice && <span>{when(card.next[k], k)}</span>}
                  </button>
                )
              })}
            </div>
          </>
        )}
        <p className="fine rv-keys">
          Keyboard: Space to flip, 1 to 4 to choose
          {session.undo && !flipped && <> · <button type="button" className="linkish" onClick={undo}>Undo the last one</button></>}
        </p>
      </section>
    </main>
  )
}

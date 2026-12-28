// A quick drill. One situation in large text, two to four big buttons (or a short typed answer),
// right or wrong at once with a one-line reason. Dots for progress. No timer, points, lives or
// streaks. The app marks it; Chiron hears the results at the end.
import { Photo } from './parts.jsx'
import { useEffect, useRef, useState } from 'react'
import { Rich } from './bits.jsx'

const END = {
  all_right: 'All five right.',
  three_in_a_row: 'Three in a row. That’s the drill done.',
  ten_without_three_in_a_row: 'That’s ten. Chiron will try explaining it another way.',
  stopped_by_learner: 'Stopped.',
  ran_out_of_questions: 'That’s all of them.',
}

export default function DrillPage({ course, slide, send, connected, onClose }) {
  const d = slide.drill
  const [seen, setSeen] = useState(d.asked.length) // results the learner has moved past
  const [typed, setTyped] = useState('')
  const next = useRef(null)
  const stage = useRef(null)
  const last = d.asked.at(-1)
  const showing = d.asked.length > seen ? last : null // the answer just given, until they move on
  const q = showing ? null : d.current
  const buttons = q ? (d.options ?? q.choices) : null
  const answer = (a) => send({ type: 'drill_answer', course: course.id, slide: slide.id, answer: a })
  const on = () => {
    setSeen(d.asked.length)
    setTyped('')
  }
  useEffect(() => {
    if (showing) next.current?.focus()
    else stage.current?.focus()
  }, [showing?.id, q?.id])
  useEffect(() => {
    const key = (e) => {
      if (!buttons || e.ctrlKey || e.metaKey || e.altKey) return
      const i = Number(e.key) - 1
      if (i >= 0 && i < buttons.length) (e.preventDefault(), answer(buttons[i]))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const over = d.done && !showing

  return (
    <article className="drill" aria-label={`Quick drill: ${d.about}`}>
      <header>
        <h1>Quick drill</h1>
        <span className="qcount">{d.about}</span>
        <ol className="drill-dots" aria-label={`${d.asked.length} answered, ${d.asked.filter((x) => x.right).length} right`}>
          {d.asked.map((x, i) => <li key={i} className={x.right ? 'hit' : 'miss'}><span className="sr-only">{x.right ? 'right' : 'missed'}</span></li>)}
          {!d.done && <li className="now"><span className="sr-only">this one</span></li>}
        </ol>
        {!d.done && <button type="button" className="linkish push" onClick={() => send({ type: 'drill_stop', course: course.id, slide: slide.id })}>Stop</button>}
      </header>

      {q && (
        <div className="drill-stage">
          {q.photo && <Photo photo={q.photo} small />}
          <p className="drill-situation" tabIndex={-1} ref={stage}><Rich text={q.situation} as="span" /></p>
          {buttons ? (
            <div className="drill-buttons" role="group" aria-label="Your answer">
              {buttons.map((b, i) => <button key={b} type="button" onClick={() => answer(b)} aria-keyshortcuts={String(i + 1)}>{b}</button>)}
            </div>
          ) : (
            <form className="drill-typed" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) answer(typed.trim()) }}>
              <label className="sr-only" htmlFor="drill-in">Your answer</label>
              <input id="drill-in" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus placeholder="Your answer" />
              <button type="submit" className="primary" disabled={!typed.trim()}>Check</button>
            </form>
          )}
        </div>
      )}

      {showing && (
        <div className="drill-stage">
          {showing.photo && <Photo photo={showing.photo} small />}
          <p className="drill-situation was"><Rich text={showing.situation} as="span" /></p>
          <div className={`drill-result ${showing.right ? 'hit' : 'miss'}`} role="status">
            <strong>{showing.right ? '✓ Right.' : `✕ Not this time. It’s ${showing.answer}.`}</strong>
            <Rich text={showing.reason} as="span" />
          </div>
          <button type="button" className="primary" ref={next} onClick={on}>{d.done ? 'Finish' : 'Next'}</button>
        </div>
      )}

      {over && (
        <div className="drill-stage">
          <p className="drill-situation">{END[d.outcome] ?? 'Done.'}</p>
          <p className="fine" role="status">{slide.replied ? 'Chiron’s note is in the lesson.' : connected ? 'Chiron is taking a look.' : 'Saved. Chiron will see it when it’s back.'}</p>
          {onClose && <button type="button" className="primary" onClick={onClose}>Back to the lesson</button>}
        </div>
      )}
    </article>
  )
}

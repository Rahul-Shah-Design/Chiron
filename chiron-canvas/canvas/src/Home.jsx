// Home: what to learn next, where you left off, your other courses, and flashcards.
// Home and review work with Chiron closed. Status words (Learning, Got it, ...) live here only.
import { useEffect, useRef, useState } from 'react'
import { Rich, STATUS, away } from './bits.jsx'
import { PanelCard } from './Lesson.jsx'
import { plural } from './Review.jsx'

const EXAMPLES = ["Iceland's geology, for a trip in May", 'How to negotiate a salary', 'Enough statistics to read a research paper', 'How sourdough works']
const DONE = ['got_it', 'solid', 'skipped']

// "Friday", "later today", "tomorrow", or a date once it's more than a week out.
function dayOf(iso) {
  const d = new Date(iso)
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(new Date().setHours(0, 0, 0, 0))) / 86400000)
  if (days <= 0) return 'later today'
  if (days === 1) return 'tomorrow'
  if (days < 7) return `on ${d.toLocaleDateString(undefined, { weekday: 'long' })}`
  return `on ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`
}
const isDue = (k) => new Date(k.due) <= new Date()
const soonest = (cards) => cards.filter((k) => !isDue(k)).map((k) => k.due).sort()[0]

export default function Home({ home, tutor, send, go, review, openSettings }) {
  const [want, setWant] = useState('')
  const last = home.courses.find((c) => c.id === home.last_course) ?? home.courses[0]
  const empty = home.courses.length === 0 && home.paths.length === 0
  const others = home.courses.filter((c) => c !== last && !c.path)
  const all = home.courses.flatMap((c) => c.cards)
  const ready = all.filter(isDue).length
  const next = soonest(all)
  const withCards = home.courses.filter((c) => c.cards.length)
  // Sending opens the course page at once, with these words as its first message.
  const ask = (text) => {
    if (!text.trim()) return
    send({ type: 'start', text })
    setWant('')
  }
  // Words from a course that never got going come back into the box.
  useEffect(() => {
    if (home.draft) setWant((w) => w || home.draft)
  }, [home.draft])

  return (
    <main className={`home${empty ? ' empty-home' : ''}`}>
      <header className="home-top">
        <span className="brand">Chiron</span>
        <button type="button" className="linkish" onClick={openSettings}>Settings</button>
      </header>

      <section className="new" aria-labelledby="new-h">
        <h1 id="new-h">What do you want to learn?</h1>
        <form onSubmit={(e) => (e.preventDefault(), ask(want))}>
          <label className="sr-only" htmlFor="want">What do you want to learn?</label>
          <input id="want" value={want} onChange={(e) => setWant(e.target.value)} placeholder="A topic, a skill, or a big goal" autoComplete="off" />
          <button type="submit" className="primary" disabled={!want.trim()}>Start</button>
        </form>
        {!tutor.connected && (
          <p className="offline" role="status">
            {away(tutor)} {empty ? '' : 'Review and everything you’ve already done still work.'}
          </p>
        )}
        {empty && (
          <p className="examples">
            <span className="fine">For example:</span>
            {EXAMPLES.map((x) => <button key={x} type="button" className="quiet" onClick={() => setWant(x)}>{x}</button>)}
          </p>
        )}
      </section>

      {!empty && (
        <div className="home-cols">
          <div className="home-main">
            {last && (
              <section aria-labelledby="cont-h">
                <h2 id="cont-h">Pick up where you left off</h2>
                <div className="resume">
                  <div className="resume-head">
                    <div>
                      <strong>{last.title}</strong>
                      <span className="fine">{last.ended ? 'Finished' : last.next ? `Next: ${last.next}` : 'Ready to start'}</span>
                    </div>
                    <button type="button" className="primary" onClick={() => go({ view: 'course', course: last.id })}>Continue</button>
                  </div>
                  <ul className="resume-topics">
                    {last.topics.map((t, i) => {
                      const passed = last.ended || last.topics.slice(i + 1).some((x) => x.status !== 'not_started')
                      const step = t.status === 'learning' && passed ? (t.next_step ?? 'Try two more questions') : t.status === 'refresh' ? (t.next_step ?? null) : null
                      return (
                        <li key={t.id}>
                          <span>{t.title}</span>
                          <span className="st">{STATUS[t.status]}{step && <span className="step"> · {step}</span>}</span>
                        </li>
                      )
                    })}
                    {last.takeaway.title !== '' && (
                      <li><span>{last.takeaway.title ?? 'Your project'}</span><span className="st">Your project</span></li>
                    )}
                  </ul>
                </div>
              </section>
            )}
            {(others.length > 0 || home.paths.length > 0) && (
              <section aria-labelledby="oth-h">
                <h2 id="oth-h">Your other courses</h2>
                <div className="tiles">
                  {home.paths.map((p) => (
                    <button key={p.id} type="button" className="tile" onClick={() => go({ view: 'path', path: p.id })}>
                      <strong>{p.title}</strong>
                      <span className="fine">Learning path · {p.entries.filter((e) => e.done).length} of {plural(p.entries.length, 'course')} done</span>
                      <span className="tile-list">{p.entries.map((e) => <span key={e.id}>{e.title}</span>)}</span>
                    </button>
                  ))}
                  {others.map((c) => {
                    const done = c.topics.filter((t) => DONE.includes(t.status)).length
                    const made = c.takeaway.pages > 0 && c.takeaway.title
                    return (
                      <button key={c.id} type="button" className="tile" onClick={() => go({ view: 'course', course: c.id, project: c.ended && !!made })}>
                        <strong>{c.title}</strong>
                        <span className="fine">{c.ended ? (made ? `Finished. You made “${made}”` : 'Finished') : `${done} of ${plural(c.topics.length, 'topic')} done`}</span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )}
          </div>

          <section className="home-cards" aria-labelledby="fc-h">
            <h2 id="fc-h">Flashcards</h2>
            {all.length === 0 ? (
              <>
                <p className="cards-none">You’ll make cards as you learn.</p>
                <Fading home={home} send={send} go={go} />
              </>
            ) : (
              <>
                <div className="ready">
                  {ready > 0 ? (
                    <>
                      <strong>{ready} ready</strong>
                      <span>From all your courses, about {plural(Math.max(1, Math.round(ready * 0.6)), 'minute')}</span>
                      <button type="button" onClick={() => review({})}>Review now</button>
                    </>
                  ) : (
                    <>
                      <strong>All caught up</strong>
                      <span>{next ? `Next cards ${dayOf(next)}.` : 'Nothing is scheduled yet.'}</span>
                    </>
                  )}
                  <svg viewBox="0 0 60 44" aria-hidden="true"><rect x="16" y="2" width="40" height="28" rx="3" opacity=".35" /><rect x="9" y="8" width="40" height="28" rx="3" opacity=".6" /><rect x="2" y="14" width="40" height="28" rx="3" /><path d="M9 23h26M9 31h17" stroke="#24433f" strokeWidth="3" /></svg>
                </div>
                <Fading home={home} send={send} go={go} />
                <h3>By course</h3>
                <ul className="by-course">
                  {withCards.map((c) => {
                    const n = c.cards.filter(isDue).length
                    const nx = soonest(c.cards)
                    return (
                      <li key={c.id}>
                        <button type="button" className="by-name" onClick={() => go({ view: 'cards', course: c.id })}>
                          <strong>{c.title}</strong>
                          <span className="fine">{plural(c.cards.length, 'card')}, {n ? `${n} ready` : nx ? `next one ${dayOf(nx)}` : 'none scheduled'}</span>
                        </button>
                        <button type="button" className="quiet" onClick={() => review({ course: c.id, practice: n === 0 })} aria-label={n ? `Review ${n} ready cards from ${c.title}` : `Practice all cards from ${c.title}`}>{n ? `Review ${n}` : 'Practice'}</button>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  )
}

// What's fading: single ideas from every course, in three groups. No numbers, no percentages, no
// red and nothing to feel bad about. Clicking one opens its course, where Chiron asks one question
// or runs a quick drill. Getting it right moves it back to Fresh.
const GROUPS = [
  ['refresh', 'Time for a refresh'],
  ['fading', 'Starting to fade'],
  ['fresh', 'Fresh'],
]
const UNDER_REFRESH = 3 // matches shown_under_refresh in server/fading.js
function Fading({ home, send, go }) {
  const [only, setOnly] = useState('')
  const [all, setAll] = useState(false)
  const withIdeas = home.courses.filter((c) => c.ideas?.length)
  if (!withIdeas.length) return null
  const ideas = withIdeas.filter((c) => !only || c.id === only).flatMap((c) => c.ideas.map((i) => ({ ...i, course: c.id, course_title: c.title })))
  const refresh = (i) => {
    go({ view: 'course', course: i.course })
    send({ type: 'refresh_idea', course: i.course, idea: i.id })
  }
  return (
    <div className="knows">
      <div className="fading-top">
        <h3 id="fading-h">What you know</h3>
        {withIdeas.length > 1 && (
          <label>
            <span className="sr-only">Show ideas from</span>
            <select value={only} onChange={(e) => setOnly(e.target.value)}>
              <option value="">All courses</option>
              {withIdeas.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
        )}
      </div>
      {GROUPS.map(([g, label]) => {
        const list = ideas.filter((i) => i.group === g)
        if (!list.length) return null
        const shown = g === 'refresh' && !all ? list.slice(0, UNDER_REFRESH) : list
        return (
          <section key={g} className={`fade-group ${g}`} aria-label={label}>
            <h4>{label}</h4>
            <ul>
              {shown.map((i) => (
                <li key={`${i.course}-${i.id}`}>
                  <button type="button" onClick={() => refresh(i)} aria-label={`${i.name}, from ${i.course_title}. ${label}. Refresh it with one quick question.`}>
                    <span>{i.name}</span>
                    {!only && withIdeas.length > 1 && <span className="fine">{i.course_title}</span>}
                  </button>
                </li>
              ))}
            </ul>
            {g === 'refresh' && list.length > UNDER_REFRESH && (
              <button type="button" className="linkish" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'See all'}</button>
            )}
          </section>
        )
      })}
    </div>
  )
}

// One course's full set of cards: search, edit, delete, add one, or practice the whole set.
export function CardList({ home, courseId, send, go, review }) {
  const c = home.courses.find((x) => x.id === courseId)
  const [find, setFind] = useState('')
  const [adding, setAdding] = useState(null)
  if (!c) return null
  const n = c.cards.filter(isDue).length
  const shown = c.cards.filter((k) => !find.trim() || `${k.front} ${k.back}`.toLowerCase().includes(find.trim().toLowerCase())).slice().reverse()
  return (
    <main className="cardlist">
      <header className="home-top">
        <button type="button" className="brand" onClick={() => go({ view: 'home' })} aria-label="Chiron: go to home">Chiron</button>
        <button type="button" className="quiet" onClick={() => go({ view: 'home' })}>Back to home</button>
      </header>
      <h1>{c.title}</h1>
      <p className="fine">{plural(c.cards.length, 'card')}, {n ? `${n} ready` : 'none ready right now'}. Click a card to edit or delete it.</p>
      <div className="cardlist-tools">
        <label className="sr-only" htmlFor="cfind">Search these cards</label>
        <input id="cfind" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search these cards" />
        {n > 0 && <button type="button" className="primary" onClick={() => review({ course: c.id })}>Review {n}</button>}
        <button type="button" className="quiet" disabled={!c.cards.length} onClick={() => review({ course: c.id, practice: true })}>Practice the whole set</button>
        <button type="button" className="quiet" onClick={() => setAdding({ front: '', back: '' })}>+ Add a card</button>
      </div>
      {adding && (
        <form className="pcard editing add-card" onSubmit={(e) => { e.preventDefault(); if (adding.front.trim() && adding.back.trim()) { send({ type: 'card_new', course: c.id, ...adding }); setAdding(null) } }}>
          <label>Front<textarea rows={2} autoFocus value={adding.front} onChange={(e) => setAdding({ ...adding, front: e.target.value })} /></label>
          <label>Back<textarea rows={3} value={adding.back} onChange={(e) => setAdding({ ...adding, back: e.target.value })} /></label>
          <div className="actions">
            <button type="submit" className="primary" disabled={!adding.front.trim() || !adding.back.trim()}>Add</button>
            <button type="button" className="quiet" onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </form>
      )}
      <div className="cardlist-grid">
        {shown.map((k) => <PanelCard key={k.id} card={k} course={c.id} send={send} />)}
        {shown.length === 0 && <p className="fine">{c.cards.length ? 'No cards match that.' : 'No cards yet.'}</p>}
      </div>
    </main>
  )
}

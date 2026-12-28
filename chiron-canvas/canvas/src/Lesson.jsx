// A course on screen. Slides and conversation are one stream: a slide lands in the middle, the
// learner and Chiron talk right under it, and Next brings in the next slide below.
// Left: topics, with the current topic's slides by name. Bottom: the one message box.
// Right: flashcards. Nothing joins the stream unless the learner clicks Next.

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Attach, { pastedImage, shrink } from './Attach.jsx'
import { Rich, PLACE, KIND, parseViewBox, tint, away } from './bits.jsx'
import { READING, THINKING, MAKING, useWaitWords, Mini, useAskWords, locate, pictureWithPin, Pin, Visual, OrderList, srcDoc, reducedMotion, Skeleton } from './parts.jsx'
import Design, { DARK } from './Designs.jsx'
import QuestionPage from './QuestionPage.jsx'
import DrillPage from './DrillPage.jsx'
import RecognizePage from './RecognizePage.jsx'
import Takeaway from './Takeaway.jsx'

export const VERDICT = { right: ['Right', 'M4 10.5l4 4 8-9'], partly: ['Partly', 'M4 10h12'], not_yet: ['Not yet', 'M10 4v7M10 14.5v.5'] }
export const isPage = (s) => !!s?.quiz || !!s?.drill || !!s?.recognize // takes over the middle: a quiz, the starting questions, or a drill
export const pageDone = (s) => (s.quiz ? s.quiz.done : s.recognize ? !!s.recognize.reported : !!s.drill?.done)
export const isBig = (s) => s?.visual?.type === 'sim' || s?.visual?.type === 'interactive'
export const answered = (s) => s.questions.some((q) => q.attempts.some((a) => !a.skipped)) || !!s.card?.added || !!s.cardset?.cards.some((k) => k.state === 'added' || k.state === 'sent')
export const skipped = (s) => (s.cardset ? s.cardset.cards.every((k) => k.state === 'skipped') : s.drill ? s.drill.outcome === 'stopped_by_learner' && s.drill.asked.length === 0 : s.quiz ? s.quiz.skipped : s.card ? !!s.card.skipped && !s.card.added : s.questions.length > 0 && s.questions.every((q) => q.attempts.length > 0 && q.attempts.every((a) => a.skipped)))

export default function Lesson({ course, tutor, send, linkFor, goHome, openSettings, startAt, back }) {
  const slides = course.slides
  const tail = slides.at(-1) ?? null
  const hasProject = course.takeaway.title !== '' && course.topics.length > 0 // "" means the learner dropped it; no topics means not planned yet
  const [topic, setTopic] = useState(() => {
    const r = course.last_view
    const s = slides.find((x) => x.id === (startAt ?? r?.slide))
    if (!startAt && r?.tab === 'project') return 'project'
    return s?.topic ?? tail?.topic ?? course.current_topic ?? course.topics[0]?.id ?? null
  })
  // A course opens before its topics are planned. When they arrive, follow them.
  useEffect(() => {
    if (topic !== 'project' && !course.topics.some((t) => t.id === topic)) setTopic(tail?.topic ?? course.current_topic ?? course.topics[0]?.id ?? null)
  }, [course.topics.map((t) => t.id).join()])
  const [page, setPage] = useState(null) // an open question page (quiz or starting questions)
  const [focus, setFocus] = useState(null) // a sim taking over the middle
  const [panel, setPanel] = useState(() => window.innerWidth >= 1100)
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState(null) // a picture waiting to go with the next message
  const [speech, setSpeech] = useState(null) // the text in the box was spoken
  const [quote, setQuote] = useState(null) // words picked in the stream, to ask about
  const [spot, setSpot] = useState(null) // a spot picked on a picture, to ask about
  const [mode, setMode] = useState(null) // { slide, kind: 'ask' | 'pick' }
  const [staged, setStaged] = useState(null) // an order or a marked spot, waiting for Send
  const [pending, setPending] = useState(null) // 'answer' | 'chat' | 'next': dots the instant they act
  const [inView, setInView] = useState(tail?.id ?? null)
  const [unseen, setUnseen] = useState(false) // something new arrived below while they were reading above
  const [flash, setFlash] = useState(null)
  const [fresh, setFresh] = useState([]) // cards added since the last Next: marked "Just added"
  const scroller = useRef(null)
  const box = useRef(null)
  const known = useRef(new Set(course.cards.map((k) => k.id)))
  const left = useRef(new Set()) // pages and sims the learner stepped out of

  const busy = tutor.thinking?.scope === course.id
  const making = busy && !!tutor.thinking.making
  const reading = tutor.connected && (pending === 'answer' || pending === 'chat' || (busy && !making))
  const openQ = tail && !tail.quiz ? (tail.questions.find((q) => q.open) ?? null) : null
  const openCard = tail?.card && !tail.card.added && !tail.card.skipped ? tail.card : null
  const pageOpen = page && slides.find((s) => s.id === page)
  const focused = !pageOpen && focus && slides.find((s) => s.id === focus)
  const inTopic = slides.filter((s) => (s.topic ?? null) === topic)
  const onTail = topic === tail?.topic

  // Conversation belongs under a slide. Anything older or unattached goes under the first slide.
  const talk = useMemo(() => {
    const ids = new Set(slides.map((s) => s.id))
    const out = {}
    for (const m of course.chat) {
      const k = ids.has(m.slide) ? m.slide : '_' // said before any slide: it opens the course
      ;(out[k] ??= []).push(m)
    }
    return out
  }, [course.chat, slides])

  // ----- what takes over the middle -----
  useEffect(() => {
    if (!tail) return
    if (isPage(tail) && !pageDone(tail) && !left.current.has(tail.id)) setPage(tail.id)
    setFocus(isBig(tail) && !left.current.has(tail.id) ? tail.id : null)
  }, [tail?.id])

  // ----- scrolling: follow new things only if the learner is at the bottom -----
  const toEnd = useCallback((smooth = true) => {
    const el = scroller.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
    setUnseen(false)
  }, [])
  const toSlide = useCallback((id, smooth = true) => {
    const el = scroller.current?.querySelector(`[data-slide="${id}"]`)
    if (el) scroller.current.scrollTo({ top: el.offsetTop - 4, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
  }, [])
  const nearEnd = () => {
    const el = scroller.current
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140
  }
  const mine = useRef(false) // the learner just did something: follow the result
  const lastMsg = course.chat.at(-1)
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      const target = startAt ?? course.last_view?.slide
      if (target && target !== tail?.id && slides.some((s) => s.id === target)) toSlide(target, false)
      else toEnd(false)
      return
    }
    const follow = mine.current
    mine.current = false
    if (!onTail || pageOpen) return
    // If they have scrolled up to read something, don't pull them down. Offer a button instead.
    if (follow || nearEnd()) toEnd()
    else setUnseen(true)
  }, [lastMsg?.id, tail?.id, tail?.card?.back, tail?.card?.added])
  useEffect(() => {
    if (reading || pending === 'next') if (onTail && nearEnd()) toEnd()
  }, [reading, pending])
  // A new slide arrived because they clicked Next: go to its topic and to it.
  const prevTail = useRef(tail?.id)
  useEffect(() => {
    if (!tail || prevTail.current === tail.id) return
    prevTail.current = tail.id
    setPending(null)
    setStaged(null)
    setMode(null)
    setFresh([])
    if (tail.topic !== topic) setTopic(tail.topic)
    requestAnimationFrame(() => requestAnimationFrame(() => toSlide(tail.id)))
  }, [tail?.id])
  useEffect(() => {
    if (lastMsg?.from === 'chiron') setPending((p) => (p === 'next' ? p : null))
  }, [lastMsg?.id])
  useEffect(() => {
    if (!tutor.connected) setPending(null)
  }, [tutor.connected])
  const prevTopic = useRef(topic)
  useEffect(() => {
    if (prevTopic.current === topic) return
    prevTopic.current = topic
    requestAnimationFrame(() => (topic === tail?.topic ? toEnd(false) : scroller.current?.scrollTo({ top: 0 })))
  }, [topic])

  // Which slide is in view, for the list on the left and for Chiron.
  const onScroll = useCallback(() => {
    const el = scroller.current
    if (!el) return
    if (nearEnd()) setUnseen(false)
    let cur = null
    for (const sec of el.querySelectorAll('[data-slide]')) if (sec.offsetTop <= el.scrollTop + 120) cur = sec.dataset.slide
    setInView(cur ?? el.querySelector('[data-slide]')?.dataset.slide ?? null)
  }, [])
  useEffect(onScroll, [topic, slides.length, onScroll])
  useEffect(() => {
    const t = setTimeout(() => send({ type: 'view', course: course.id, tab: topic === 'project' ? 'project' : topic, slide: pageOpen?.id ?? focused?.id ?? (topic === 'project' ? null : inView) }), 250)
    return () => clearTimeout(t)
  }, [course.id, topic, inView, pageOpen?.id, focused?.id, send])

  // New cards are marked "Just added" until the next Next.
  useEffect(() => {
    const added = course.cards.filter((k) => !known.current.has(k.id)).map((k) => k.id)
    if (!added.length) return
    added.forEach((id) => known.current.add(id))
    setFresh((f) => [...f, ...added])
  }, [course.cards.length])
  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(null), 2500)
    return () => clearTimeout(t)
  }, [flash])

  // ----- the message box: the one place to type -----
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto' // grows with what is typed, up to five lines
    el.style.height = `${Math.min(el.scrollHeight + 2, 5 * 24 + 16)}px`
  }, [text, pageOpen?.id])
  const focusBox = () => setTimeout(() => box.current?.focus(), 30)
  const act = (kind) => {
    mine.current = true
    if (tutor.connected) setPending(kind)
    if (tail && topic !== (tail.topic ?? null) && topic !== 'project') setTopic(tail.topic ?? null)
  }
  async function sendBox() {
    const t = text.trim()
    if (spot) {
      if (!t) return
      send({ type: 'pin', course: course.id, slide: spot.slide, ...spot.loc, question: t, image: spot.image })
      setSpot(null)
      act('chat')
    } else if (staged && openQ) {
      send({ type: 'submit', course: course.id, slide: tail.id, answers: { [openQ.id]: { ...staged, text: t } } })
      setStaged(null)
      act('answer')
    } else if (t || photo) {
      send({ type: 'chat', course: course.id, text: t, ...(photo ? { photo } : {}), ...(speech ? { speech } : {}), ...(quote ? { quote: quote.text, quote_from: quote.from, quote_slide: quote.slide } : {}) })
      setQuote(null)
      const front = openCard?.own && !openCard.front
      if (!front) act(!quote && (openQ || openCard) ? 'answer' : 'chat')
      else mine.current = true
    } else return
    setText('')
    setPhoto(null)
    setSpeech(null)
  }
  const choose = (i) => {
    send({ type: 'submit', course: course.id, slide: tail.id, answers: { [openQ.id]: { choice_index: i, text: text.trim() } } })
    setText('')
    act('answer')
  }
  const askWords = (words, node) => {
    const sec = node?.closest?.('[data-slide]')
    setSpot(null)
    setQuote({ text: words.slice(0, 600), from: node?.closest?.('.reply') ? 'chat' : 'slide', slide: sec?.dataset.slide ?? null })
    focusBox()
  }
  const selection = useAskWords(scroller, pageOpen ? null : askWords)

  // ----- Next and Skip -----
  // Chiron says whether its last reply is waiting for an answer. While it is: a plain Skip, and Send
  // is the main button. When it isn't: a filled Next. Both always work. Nothing locks the learner in.
  const awaiting = !!tail && !isPage(tail) && (tail.awaiting ?? ((openQ && !openQ.attempts.length) || !!openCard))
  const waitingSlide = course.waiting_slides > 0
  const nextState = !tail ? 'wait' : isPage(tail) && !pageDone(tail) ? 'page' : waitingSlide ? 'go' : course.want_next || pending === 'next' ? 'coming' : 'go'
  const doNext = () => {
    if (nextState !== 'go') return
    left.current.add(tail.id)
    mine.current = true
    setFocus(null)
    if (!waitingSlide) setPending('next')
    if (topic === 'project') setTopic(tail.topic)
    send({ type: 'next', course: course.id })
  }
  const nextWords = useWaitWords(nextState === 'coming', MAKING, tutor.thinking?.since)

  const hint = spot
    ? 'Ask about this spot'
    : quote
      ? 'Ask about these words'
      : openCard
        ? openCard.own && !openCard.front
          ? 'Write the question for the front of your card'
          : 'Write the back in your own words'
        : staged
          ? 'Add a reason if you like, then Send'
          : openQ && !openQ.attempts.length
            ? openQ.type === 'number' ? 'Type a number, or ask anything' : 'Take a guess, or ask anything'
            : tail && (answered(tail) || talk[tail.id]?.length)
              ? 'Say something back, or ask anything'
              : 'Ask anything'

  // ----- left panel -----
  const order = course.topics
  const hereIdx = order.findIndex((t) => t.id === (tail?.topic ?? course.current_topic))
  const place = (t, i) => (t.status === 'skipped' ? 'skipped' : i === hereIdx ? 'here' : i < hereIdx ? 'done' : i === hereIdx + 1 ? 'next' : 'later')
  const openSlide = (s) => {
    if (isPage(s)) return setPage(s.id)
    setPage(null)
    setFocus(null)
    left.current.add(focus)
    if (topic !== s.topic) setTopic(s.topic)
    requestAnimationFrame(() => requestAnimationFrame(() => toSlide(s.id)))
  }
  const hidden = openQ ? (tail.hides_cards ?? []) : []
  const cards = course.cards.filter((k) => !hidden.includes(k.id)).slice().reverse()
  const showBox = !pageOpen
  const streamSlides = focused ? [focused] : inTopic

  return (
    <div className={`lesson${panel ? ' with-panel' : ''}`}>
      <nav className="side" aria-label="Course">
        <button type="button" className="brand" onClick={goHome} aria-label="Chiron: go to home">Chiron</button>
        <p className="course-name">{course.title}</p>
        <ol className="topics">
          {order.map((t, i) => {
            const p = place(t, i)
            const open = topic === t.id
            const mineS = slides.filter((s) => s.topic === t.id)
            return (
              <li key={t.id}>
                <button type="button" className={`topic p-${p}${open ? ' open' : ''}`} aria-expanded={open} onClick={() => (setPage(null), setFocus(null), setTopic(t.id))} title={`${t.title}: ${PLACE[p]}`}>
                  <span className="num" aria-hidden="true">{i + 1}</span>
                  <span className="topic-text">
                    <span className="topic-title">{t.title}</span>
                    <span className="topic-place">{PLACE[p]}</span>
                  </span>
                </button>
                {open && mineS.length > 0 && (
                  <ol className="slide-list">
                    {mineS.map((s) => {
                      const newest = s.id === tail?.id
                      const sk = skipped(s)
                      const done = !newest // ticked only once the learner has moved on from it
                      const viewing = pageOpen ? pageOpen.id === s.id : inView === s.id
                      const state = sk ? 'Skipped' : newest ? 'Newest' : 'Done'
                      return (
                        <li key={s.id}>
                          <button type="button" className={`slide-row${viewing ? ' viewing' : ''}`} aria-current={viewing ? 'true' : undefined} onClick={() => openSlide(s)}>
                            <span className={`dot${done && !sk ? ' done' : ''}`} aria-hidden="true">{isPage(s) && pageDone(s) && !sk && done ? '✓' : ''}</span>
                            <span className="slide-name">{s.name ?? KIND[s.kind]?.[0]}</span>
                            {sk && <span className="slide-skip" aria-hidden="true">Skipped</span>}
                            <span className="sr-only">, {state}{viewing ? ', in view' : ''}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </li>
            )
          })}
          {hasProject && (
            <li>
              <button type="button" className={`topic p-project${topic === 'project' ? ' open' : ''}`} data-fly="takeaway" onClick={() => (setPage(null), setFocus(null), setTopic('project'))} title={`${course.takeaway.title ?? 'Your project'}: your project`}>
                <span className="num" aria-hidden="true">{order.length + 1}</span>
                <span className="topic-text">
                  <span className="topic-title">{course.takeaway.title ?? 'Your project'}</span>
                  <span className="topic-place">Your project</span>
                </span>
              </button>
            </li>
          )}
        </ol>
        <div className="side-foot">
          <button type="button" className="side-settings" onClick={openSettings}>Settings</button>
        </div>
      </nav>

      <div className="middle">
        {pageOpen ? (
          pageOpen.recognize ? (
            <RecognizePage key={pageOpen.id} course={course} slide={pageOpen} send={send}
            onClose={() => {
              left.current.add(pageOpen.id)
              setPage(null)
              setTopic(pageOpen.topic)
              requestAnimationFrame(() => requestAnimationFrame(() => (pageOpen.id === tail?.id ? toEnd(false) : toSlide(pageOpen.id, false))))
            }}
            />
          ) : pageOpen.drill ? (
            <DrillPage key={pageOpen.id} course={course} slide={pageOpen} send={send} connected={tutor.connected}
            onClose={() => {
              left.current.add(pageOpen.id)
              setPage(null)
              setTopic(pageOpen.topic)
              requestAnimationFrame(() => requestAnimationFrame(() => (pageOpen.id === tail?.id ? toEnd(false) : toSlide(pageOpen.id, false))))
            }}
            />
          ) : (
          <QuestionPage
            key={pageOpen.id}
            course={course}
            slide={pageOpen}
            send={send}
            connected={tutor.connected}
            waiting={reading}
            onClose={() => {
              left.current.add(pageOpen.id)
              setPage(null)
              setTopic(pageOpen.topic)
              requestAnimationFrame(() => requestAnimationFrame(() => (pageOpen.id === tail?.id ? toEnd(false) : toSlide(pageOpen.id, false))))
            }}
            onFinished={() => act('answer')}
          />
          )
        ) : (
          <div className="stream" ref={scroller} onScroll={onScroll}>
            <div className="stream-inner">
              {back && <button type="button" className="quiet back-to" onClick={back.go}>← {back.label}</button>}
              {topic === 'project' && !focused ? (
                <Takeaway course={course} send={send} />
              ) : (
                <>
                  {focused && (
                    <button type="button" className="quiet back-to" onClick={() => { left.current.add(focused.id); setFocus(null); requestAnimationFrame(() => requestAnimationFrame(() => toSlide(focused.id, false))) }}>← Back to the lesson</button>
                  )}
                  {!focused && talk._?.length > 0 && (slides.length === 0 || (slides[0].topic ?? null) === topic) && (
                    <Opening msgs={talk._} slides={slides} onOffer={(msg, o) => { send({ type: 'offer', course: course.id, msg: msg.id, id: o.id }); act('next') }} reading={slides.length === 0 && reading} />
                  )}
                  {streamSlides.length === 0 && (
                    <div className="stream-empty">
                      {busy || pending || course.want_next ? (slides.length === 0 && reading ? null : <ComingSlide tutor={tutor} />) : talk._?.length ? null : <p>Nothing in this topic yet.</p>}
                    </div>
                  )}
                  {streamSlides.map((s) => (
                    <section key={s.id} data-slide={s.id} className="piece">
                      <SlideBlock
                        course={course}
                        slide={s}
                        isTail={s.id === tail?.id}
                        big={focused?.id === s.id}
                        send={send}
                        linkFor={linkFor}
                        mode={mode?.slide === s.id ? mode.kind : null}
                        setMode={(kind) => setMode(kind ? { slide: s.id, kind } : null)}
                        staged={s.id === tail?.id ? staged : null}
                        setStaged={setStaged}
                        onSpot={(loc, image) => { setQuote(null); setSpot({ slide: s.id, name: s.name ?? s.title, loc, image }); setMode(null); focusBox() }}
                        onChoose={choose}
                        onOpen={() => (isPage(s) ? setPage(s.id) : setFocus(s.id))}
                        flash={flash}
                        onPin={setFlash}
                        fresh={fresh}
                      />
                      {(talk[s.id] ?? []).filter((m) => !(s.card && m.from === 'learner' && m.text === s.card.back)).map((m) => (
                        <Message key={m.id} m={m} slides={slides} flash={flash} onPin={(n) => { const p = course.pins.find((x) => x.n === n); const sl = p && slides.find((x) => x.id === p.slide); if (sl) openSlide(sl); setFlash(n) }} onQuote={(id) => { const sl = slides.find((x) => x.id === id); if (sl) openSlide(sl) }} onShowOnSlide={() => { send({ type: 'show_on_slide', course: course.id, text: m.text }); act('next') }} onOffer={(msg, o) => { send({ type: 'offer', course: course.id, msg: msg.id, id: o.id }); act('next') }} />
                      ))}
                      {s.id === tail?.id && reading && <Wait words={pending === 'chat' || !(answered(s) || s.pending) ? THINKING : READING} />}
                      {s.id === tail?.id && nextState === 'coming' && <ComingSlide tutor={tutor} />}
                    </section>
                  ))}
                </>
              )}
            </div>
          </div>
        )}
        {selection}
        {unseen && showBox && (
          <button type="button" className="new-reply" onClick={() => toEnd()}>New reply ↓</button>
        )}

        {showBox && (
          <form
            className="box"
            onSubmit={(e) => {
              e.preventDefault()
              sendBox()
            }}
          >
            {!tutor.connected && <p className="box-note" role="status">{away(tutor)} What you send is saved and goes through when it’s back.</p>}
            {quote && (
              <div className="chip">
                <blockquote>{quote.text}</blockquote>
                <button type="button" className="linkish" onClick={() => setQuote(null)} aria-label="Remove the quoted words">Clear</button>
              </div>
            )}
            {spot && (
              <div className="chip">
                <span>Asking about a spot on “{spot.name}”</span>
                <button type="button" className="linkish" onClick={() => setSpot(null)} aria-label="Remove the spot">Clear</button>
              </div>
            )}
            {staged && openQ && (
              <div className="chip">
                <span>{staged.order ? 'Your order is ready to send.' : 'Your spot is marked and ready to send.'}</span>
                <button type="button" className="linkish" onClick={() => setStaged(null)}>Clear</button>
              </div>
            )}
            <Attach photo={photo} setPhoto={setPhoto} timings={!!tail?.speaking} onText={(words, sp) => { setText((x) => (x ? `${x} ${words}` : words)); setSpeech(sp); focusBox() }} />
            <div className="box-row">
              <label className="sr-only" htmlFor="message-box">Message Chiron</label>
              <textarea
                id="message-box"
                ref={box}
                rows={1}
                value={text}
                placeholder={hint}
                onChange={(e) => setText(e.target.value)}
                onPaste={async (e) => { const f = pastedImage(e); if (f) { e.preventDefault(); setPhoto(await shrink(f)) } }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    e.currentTarget.form.requestSubmit()
                  }
                }}
              />
              <button type="submit" className={awaiting ? 'primary' : 'send'} disabled={!(text.trim() || photo || (staged && openQ))}>Send</button>
              {topic !== 'project' || tail ? (
                nextState === 'coming' ? null : (
                  <button type="button" className={awaiting ? 'other' : 'other filled'} disabled={nextState !== 'go'} onClick={doNext}>
                    {awaiting ? 'Skip' : 'Next'}
                  </button>
                )
              ) : null}
            </div>
            {nextWords.late && nextState === 'coming' && tutor.connected && (
              <p className="box-note">This is taking a while. <button type="button" className="linkish" onClick={() => send({ type: 'resend' })}>Ask again</button></p>
            )}
          </form>
        )}
      </div>

      {panel ? (
        <aside className="panel" aria-label="Flashcards">
          <header data-fly="cards">
            <h2>Flashcards <span className="count">{course.cards.length}</span></h2>
            <button type="button" className="linkish add" disabled={!!openCard} onClick={() => { send({ type: 'new_card', course: course.id }); mine.current = true; setPage(null); setFocus(null); if (tail) setTopic(tail.topic); focusBox() }}>+ New card</button>
            <button type="button" className="linkish" onClick={() => setPanel(false)} aria-label="Hide flashcards">Hide</button>
          </header>
          <div className="panel-cards">
            {course.cards.length === 0 && <p className="fine">You’ll make cards as you learn. Each one is in your own words.</p>}
            {hidden.length > 0 && <p className="fine">{hidden.length === 1 ? 'One card is' : `${hidden.length} cards are`} hidden until you’ve answered this question.</p>}
            {cards.map((k) => <PanelCard key={k.id} card={k} course={course.id} send={send} fresh={fresh.includes(k.id)} />)}
          </div>
        </aside>
      ) : (
        <button type="button" className="panel-tab" data-fly="cards" onClick={() => setPanel(true)} aria-label={`Show flashcards. ${course.cards.length} cards.`}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="5" width="12" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M6 3.5h10a1.5 1.5 0 0 1 1.5 1.5v7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          {course.cards.length}
        </button>
      )}
    </div>
  )
}

// Dots exactly where the reply or the slide will appear. They start the moment the learner acts.
// What was said before the first slide: their request, and anything Chiron asked or offered.
export function Opening({ msgs, slides, onOffer, reading }) {
  return (
    <div className="opening between" role="log" aria-live="polite">
      {msgs.map((m) => <Message key={m.id} m={m} slides={slides} onPin={() => {}} onQuote={() => {}} onOffer={onOffer} />)}
      {reading && <Wait words={THINKING} />}
    </div>
  )
}

// The next slide, before it exists. They clicked Next, so they have moved on: this is where the
// slide will land, and it says what Chiron is doing.
export function ComingSlide({ tutor }) {
  const { text, late } = useWaitWords(true, MAKING, tutor.thinking?.since)
  return <Skeleton kind="slide" status={tutor.connected ? (tutor.status ?? text) : away(tutor)} late={tutor.connected && late} />
}

export function Wait({ words, since, status, landing }) {
  const { text, late } = useWaitWords(true, words, since)
  return (
    <p className={`wait-line${landing ? ' landing' : ''}`} role="status">
      <span className="dots3" aria-hidden="true"><i /><i /><i /></span>
      {late ? 'This is taking a while. It’s still working.' : (status ?? text)}
    </p>
  )
}

// ---------- one slide in the stream ----------

export function SlideBlock({ course, slide, isTail, big, send, linkFor, mode, setMode, staged, setStaged, onSpot, onChoose, onOpen, flash, onPin, fresh }) {
  const pic = useRef(null)
  const title = slide.title ?? slide.name
  const q = slide.quiz ? null : (slide.questions[0] ?? null)
  const pins = course.pins.filter((p) => p.slide === slide.id)

  // A question page or a sim that isn't open: one line in the stream that opens it again.
  if (slide.recognize) {
    const r = slide.recognize
    return (
      <button type="button" className="line" onClick={onOpen}>
        <span className={`line-mark${r.done ? ' done' : ''}`} aria-hidden="true">{r.done ? '✓' : '?'}</span>
        <strong>{r.title}</strong>
        <span>{r.done ? 'Done. Open it to review.' : r.reported ? 'Paused. Open it to carry on.' : 'Open it to play.'}</span>
      </button>
    )
  }
  if (slide.drill) {
    const d = slide.drill
    return (
      <button type="button" className="line" onClick={onOpen}>
        <span className={`line-mark${d.done ? ' done' : ''}`} aria-hidden="true">{d.done ? '✓' : '?'}</span>
        <strong>Quick drill: {d.about}</strong>
        <span>{d.done ? 'Done. Open it to look back.' : 'Carry on.'}</span>
      </button>
    )
  }
  if (isPage(slide)) {
    const n = Object.keys(slide.quiz.answers ?? {}).length
    const label = slide.kind === 'quiz' ? 'Quiz' : slide.opening ? 'Before we start' : 'Where you’re at'
    return (
      <button type="button" className="line" onClick={onOpen}>
        <span className={`line-mark${slide.quiz.done && !slide.quiz.skipped ? ' done' : ''}`} aria-hidden="true">{slide.quiz.done && !slide.quiz.skipped ? '✓' : '?'}</span>
        <strong>{label}</strong>
        <span>{slide.quiz.skipped ? 'Skipped' : slide.quiz.stopped ? 'Stopped. Your answers so far are kept.' : slide.quiz.done ? 'Finished. Open it to see your answers.' : n ? `${n} of ${slide.quiz.total} answered. Carry on.` : `${slide.quiz.total} questions. Open it.`}</span>
      </button>
    )
  }
  if (isBig(slide) && !big) {
    return (
      <button type="button" className="line" onClick={onOpen}>
        <span className="line-mark" aria-hidden="true">▶</span>
        <strong>{title}</strong>
        <span>Open it again</span>
      </button>
    )
  }

  const head = (
    <header className="piece-head">
      {slide.visual && !big && <Mini slide={slide} />}
      {slide.card && <span className="mini" aria-hidden="true"><svg viewBox="0 0 20 20" className="kind-icon"><rect x="3" y="5" width="14" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M6 8.5h8M6 11.5h5" stroke="currentColor" strokeWidth="1.6" /></svg></span>}
      <h2>{slide.card ? (slide.card.own ? 'Your own flashcard' : 'Make a flashcard') : title}</h2>
    </header>
  )
  if (slide.cardset) return <CardSet course={course} slide={slide} send={send} isTail={isTail} fresh={fresh} />
  if (slide.card) return <>{head}<CardSlide course={course} slide={slide} send={send} isTail={isTail} fresh={fresh} /></>

  const dark = slide.design && DARK.includes(slide.design.type)
  const [, , vw, vh] = slide.visual?.type === 'svg' ? parseViewBox(slide.visual.svg) : slide.visual?.type === 'frames' ? parseViewBox(slide.visual.frames[0].svg) : [0, 0, 4, 3]
  const wide = slide.visual && (big || slide.wide || vw / vh >= 2)
  const marks = [...(staged?.point ? [staged.point] : []), ...slide.questions.flatMap((x) => (x.open ? [] : x.attempts.slice(-1).filter((a) => a.point).map((a) => a.point)))]
  const unlocked = slide.questions.every((x) => x.attempts.length > 0) || !!slide.passed

  const place = (clientX, clientY) => {
    const loc = locate(pic.current, clientX, clientY)
    if (mode === 'pick') {
      if (loc.vx == null) return
      setStaged({ point: { x: loc.vx, y: loc.vy } })
      return setMode(null)
    }
    const n = (course.pins.at(-1)?.n ?? 0) + 1
    pictureWithPin(pic.current, slide, loc, n).then((image) => onSpot(loc, image))
  }

  const ask = q && (
    <Question slide={slide} q={q} isTail={isTail} dark={dark} staged={staged} setStaged={setStaged} onChoose={onChoose} onPick={() => setMode('pick')} />
  )
  const picture = slide.visual && (
    <div className={`pic${slide.visual.type === 'frames' ? ' has-controls' : ''}`} ref={pic} style={wide && !big && slide.visual.type === 'svg' ? { aspectRatio: `${vw} / ${vh}` } : undefined}>
      <Visual course={course.id} slide={slide} visual={slide.visual} pointer={slide.pointer} linkFor={linkFor} marks={marks} unlocked={unlocked} />
      {pins.map((p) => <Pin key={p.n} pin={p} frame={pic} flash={flash === p.n} onClick={() => onPin(p.n)} onMove={(loc) => send({ type: 'pin_move', course: course.id, n: p.n, ...loc })} />)}
      {!isBig(slide) && (
        <button type="button" className={`tool spot-tool${mode === 'ask' ? ' on' : ''}`} aria-pressed={mode === 'ask'} onClick={() => setMode(mode === 'ask' ? null : 'ask')} aria-label={mode === 'ask' ? 'Click a spot on the picture to ask about it, or press Escape' : 'Ask about a spot on this picture'} title="Ask about a spot on this picture">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14v9H9l-4 4v-4H3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
          {mode === 'ask' && 'Click a spot'}
        </button>
      )}
      {mode && <SpotLayer kind={mode} onPlace={place} onCancel={() => setMode(null)} frame={pic} />}
    </div>
  )

  return (
    <>
      {head}
      {slide.design ? (
        <article className={`slide text-slide${dark ? ' dark' : ''} t-${slide.design.type}`} aria-label={title} style={slide.design.type === 'new_word' ? { background: tint(slide.design.parts?.[0]?.color ?? 'blue', 18) } : undefined}>
          {slide.design.type === 'situation' && <p className="d-kicker">{slide.design.kicker ?? 'Picture this'}</p>}
          <Design d={slide.design} />
          {ask}
        </article>
      ) : slide.visual ? (
        <article className={`slide pic-slide${wide ? ' wide' : ''}${big ? ' big' : ''}`} aria-label={title}>
          {picture}
          <div className="words">
            {slide.text && <Rich text={slide.text} />}
            {ask}
          </div>
        </article>
      ) : (
        <article className="slide q-slide" aria-label={title}>
          {slide.text && <Rich text={slide.text} />}
          {ask}
        </article>
      )}
    </>
  )
}

// The question on a slide: under a thin line. Choices are buttons. Everything else is typed in
// the message box, so there is never a second place to type.
export function Question({ slide, q, isTail, dark, staged, setStaged, onChoose, onPick }) {
  const open = q.open && isTail
  const last = q.attempts.at(-1)
  const v = VERDICT[slide.verdict]
  return (
    <div className="ask">
      <p className="prompt">
        {q.label && <span className="kicker">{q.label}</span>}
        <Rich text={q.prompt} as="span" dark={dark} />
      </p>
      {q.visual?.type === 'svg' && (
        <figure className="q-visual"><iframe sandbox="" srcDoc={srcDoc(q.visual.svg)} title={q.visual.alt} tabIndex={-1} /></figure>
      )}
      {q.type === 'choice' && (
        <div className="choices" role="group" aria-label="Answers">
          {q.choices.map((c, i) => (
            <button key={i} type="button" className={`choice${last?.choice_index === i && !open ? ' picked' : ''}`} disabled={!open} aria-pressed={last?.choice_index === i && !open} onClick={() => onChoose(i)}>{c}</button>
          ))}
        </div>
      )}
      {q.type === 'order' && open && <OrderList items={staged?.order ?? q.items} onChange={(order) => setStaged({ order })} />}
      {q.type === 'order' && open && !staged && <button type="button" className="quiet" onClick={() => setStaged({ order: q.items })}>This order is right</button>}
      {q.type === 'point' && open && <button type="button" className="quiet" onClick={onPick}>{staged?.point ? 'Move the mark' : 'Mark the spot on the picture'}</button>}
      {last?.skipped && !open && <p className="fine">Skipped.</p>}
      {open && q.attempts.length > 0 && <p className="fine">Have another go.</p>}
      {!open && v && slide.replied && (
        <p className={`verdict v-${slide.verdict}`}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d={v[1]} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          {v[0]}
        </p>
      )}
    </div>
  )
}

// Click (or arrow keys and Enter) to choose a spot on a picture.
export function SpotLayer({ kind, onPlace, onCancel, frame }) {
  const [ghost, setGhost] = useState({ x: 50, y: 50 })
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onCancel])
  return (
    <div
      className="ask-layer"
      tabIndex={0}
      ref={(el) => el?.focus()}
      role="application"
      aria-label={kind === 'pick' ? 'Mark the spot on the picture. Move with the arrow keys, press Enter to mark it, Escape to cancel.' : 'Choose a spot to ask about. Move with the arrow keys, press Enter to choose it, Escape to cancel.'}
      onClick={(e) => onPlace(e.clientX, e.clientY)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 2
        const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key]
        if (move) {
          e.preventDefault()
          setGhost((g) => ({ x: Math.max(1, Math.min(99, g.x + move[0])), y: Math.max(1, Math.min(99, g.y + move[1])) }))
        } else if (e.key === 'Enter') {
          e.preventDefault()
          const r = frame.current.getBoundingClientRect()
          onPlace(r.left + (ghost.x / 100) * r.width, r.top + (ghost.y / 100) * r.height)
        }
      }}
    >
      <span className="pin ghost" style={{ left: `${ghost.x}%`, top: `${ghost.y}%` }} aria-hidden="true">{kind === 'pick' ? '✕' : '?'}</span>
    </div>
  )
}

// A set of two to four small flashcards on one slide. Each card has its own box: this is the one
// exception to the single message box, because the backs are separate answers sent together.
// Chiron replies once. Cards that are right are added; a card that needs a fix keeps their words
// in its box, with a short note.
export function CardSet({ course, slide, send, isTail, fresh = [] }) {
  const cards = slide.cardset.cards
  const [backs, setBacks] = useState(() => Object.fromEntries(cards.map((k) => [k.id, k.back ?? ''])))
  const editable = (k) => isTail && ['open', 'fix'].includes(k.state)
  const open = cards.filter(editable)
  const waiting = cards.some((k) => k.state === 'sent')
  const filled = open.filter((k) => backs[k.id]?.trim()).length
  const again = cards.some((k) => k.state === 'fix')
  const go = (e) => {
    e.preventDefault()
    if (filled) send({ type: 'cards_send', course: course.id, slide: slide.id, backs })
  }
  const STATE = { added: 'Added', skipped: 'Skipped', sent: 'Sent' }
  return (
    <form className="cardset" onSubmit={go} aria-label="Make flashcards">
      <header className="slide-head">
        <h2>Make {cards.length} flashcards</h2>
      </header>
      <p className="card-help">{open.length ? (again ? 'One more look at the ones below. The rest are added.' : 'One short sentence each, in your own words, without scrolling up. Leave any blank to skip it.') : waiting ? 'Chiron is reading your cards.' : 'Done.'}</p>
      <ol className="cardset-list">
        {cards.map((k, i) => (
          <li key={k.id} className={`flashcard small ${k.state}${k.added && fresh.includes(k.added) ? ' added-now' : ''}`}>
            <span className="kicker">Card {i + 1} of {cards.length}{STATE[k.state] ? <span className="card-state"> · {STATE[k.state]}</span> : null}</span>
            <p className="front" id={`${slide.id}-${k.id}-front`}>{k.front}</p>
            {k.state === 'fix' && k.note && <p className="card-note" role="status"><span className="sr-only">Chiron: </span>{k.note}</p>}
            {editable(k) ? (
              <textarea rows={2} value={backs[k.id] ?? ''} aria-labelledby={`${slide.id}-${k.id}-front`} placeholder="The back, in your words" onChange={(e) => setBacks({ ...backs, [k.id]: e.target.value })} />
            ) : k.split ? (
              <ul className="card-split" aria-label="Added as separate cards">{k.split.map((x, n) => <li key={n}><b>{x.front}</b><span>{x.back}</span></li>)}</ul>
            ) : (
              <p className="back">{k.back || <em className="blank">Left blank</em>}</p>
            )}
          </li>
        ))}
      </ol>
      {open.length > 0 && (
        <div className="cardset-foot">
          <button type="submit" className="primary" disabled={!filled}>Send my cards</button>
          <button type="button" className="linkish" onClick={() => send({ type: 'next', course: course.id })}>Skip these</button>
        </div>
      )}
    </form>
  )
}

// A flashcard being written in the stream. Chiron picks the idea; the back is the learner's words,
// typed in the message box. It is never filled in for them.
export function CardSlide({ course, slide, send, isTail, fresh }) {
  const c = slide.card
  const [editing, setEditing] = useState(false)
  const [front, setFront] = useState(c.front)
  const open = isTail && !c.added && !c.skipped
  return (
    <div className="card-piece">
      <p className="card-lead">
        {c.split ? `Added as ${c.split.length} cards.` : c.added ? 'Added to your flashcards.' : c.skipped ? 'Skipped.' : c.own ? (c.front ? 'Now write the back, in your own words.' : 'Write the question for the front, then the back.') : 'This one’s worth keeping. Write the back in one short sentence, in your own words, without scrolling up.'}
      </p>
      <div className={`flashcard${c.added && fresh.includes(c.added) ? ' added' : ''}`}>
        <span className="kicker">Flashcard</span>
        {editing ? (
          <form onSubmit={(e) => { e.preventDefault(); if (front.trim()) send({ type: 'card_front', course: course.id, slide: slide.id, front }); setEditing(false) }}>
            <label className="sr-only" htmlFor={`front-${slide.id}`}>Front of the card</label>
            <textarea id={`front-${slide.id}`} rows={2} value={front} autoFocus onChange={(e) => setFront(e.target.value)} />
            <button type="submit" className="quiet">Save</button>
          </form>
        ) : (
          <p className="front">
            {c.front || <em className="blank">The front: your question</em>}
            {open && c.front && <button type="button" className="linkish" onClick={() => (setFront(c.front), setEditing(true))}>Change</button>}
          </p>
        )}
        <hr />
        <p className="back" aria-live="polite">{c.back || <em className="blank">The back: your words, one short sentence</em>}</p>
      </div>
      {c.split && (
        <ul className="card-split" aria-label="Added as separate cards">
          {c.split.map((x, i) => <li key={i}><b>{x.front}</b><span>{x.back}</span></li>)}
        </ul>
      )}
    </div>
  )
}

// Talk in the stream. The learner's messages are small bubbles on the right. Chiron's replies are
// plain text on the left: never a card, a heading or a color, so a reply never looks like a slide.
// A photo the learner sent, shown back in their message.
const CourseId = createContext(null)
function PhotoIn({ m }) {
  const course = useContext(CourseId)
  return course ? <img className="said-photo" src={`/photo/${course}/${m.photo}`} alt="The photo you sent" /> : null
}
export { CourseId }

export function Message({ m, slides, flash, onPin, onQuote, onShowOnSlide, onOffer }) {
  if (m.from === 'learner') {
    if (m.kind === 'card_front') return null
    const from = m.quote_slide && slides.find((s) => s.id === m.quote_slide)
    return (
      <div className={`said${m.pin && flash === m.pin ? ' flash' : ''}`}>
        <span className="sr-only">You: </span>
        {m.quote && (
          <blockquote>
            {m.quote}
            {from && <button type="button" className="linkish" onClick={() => onQuote(from.id)}>From “{from.name ?? from.title}”</button>}
          </blockquote>
        )}
        {m.pin && <button type="button" className="pin inline" onClick={() => onPin(m.pin)} aria-label={`Show spot ${m.pin} on its picture`}>{m.pin}</button>}
        {m.photo && <PhotoIn m={m} />}
        {m.text.split('\n').map((line, i) => <p key={i}>{line}</p>)}
      </div>
    )
  }
  return (
    <div className="reply">
      <span className="reply-who">Chiron</span>
      <Rich text={m.text} />
      {m.picture?.svg && (
        <figure className="reply-pic" style={{ aspectRatio: (() => { const [, , w, h] = parseViewBox(m.picture.svg); return `${w} / ${h}` })() }}>
          <iframe sandbox="" srcDoc={srcDoc(m.picture.svg)} title={m.picture.alt} tabIndex={-1} />
        </figure>
      )}
      {m.offer_slide && <button type="button" className="quiet" onClick={onShowOnSlide}>Show me on a slide</button>}
      {m.offers?.length > 0 && (
        <div className="offers" role="group" aria-label="Choose one">
          {m.offers.map((o, i) => (
            <button key={o.id} type="button" className={`${i === 0 && !m.picked ? 'primary' : 'quiet'}${m.picked === o.id ? ' picked' : ''}`} disabled={!!m.picked || !onOffer} aria-pressed={m.picked === o.id} onClick={() => onOffer(m, o)}>{o.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}

// A card in the flashcards panel: both sides showing. Click it to edit or delete.
export function PanelCard({ card, course, send, fresh }) {
  const [edit, setEdit] = useState(null)
  if (edit) {
    return (
      <form className="pcard editing" onSubmit={(e) => { e.preventDefault(); send({ type: 'card_edit', course, id: card.id, ...edit }); setEdit(null) }}>
        <label>Front<textarea rows={2} value={edit.front} onChange={(e) => setEdit({ ...edit, front: e.target.value })} /></label>
        <label>Back<textarea rows={3} value={edit.back} onChange={(e) => setEdit({ ...edit, back: e.target.value })} /></label>
        <div className="actions">
          <button type="submit" className="primary">Save</button>
          <button type="button" className="quiet" onClick={() => setEdit(null)}>Cancel</button>
          <button type="button" className="linkish push" onClick={() => send({ type: 'card_delete', course, id: card.id })}>Delete</button>
        </div>
      </form>
    )
  }
  return (
    <button type="button" className={`pcard${fresh ? ' fresh' : ''}`} onClick={() => setEdit({ front: card.front, back: card.back })} aria-label={`Flashcard. Front: ${card.front}. Back: ${card.back}. Click to edit or delete.`}>
      {fresh && <span className="just">Just added</span>}
      <strong>{card.front}</strong>
      <span>{card.back}</span>
      {card.fixed && <span className="fine">Chiron fixed this: {card.fixed}</span>}
    </button>
  )
}

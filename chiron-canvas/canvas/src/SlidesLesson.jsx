// The slides-only version of a course, for comparing with the one-stream version.
// One slide at a time. Everything happens on the slide: the question, the learner's answer,
// Chiron's reply, and anything said back. There is no stream and no chat panel. A question that
// isn't about this slide goes in the small Ask Chiron bubble.
// The app server is the same: a new slide still appears only when the learner clicks Next.

import Attach from './Attach.jsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Rich, PLACE, KIND, parseViewBox, tint, away } from './bits.jsx'
import { READING, THINKING, MAKING, useWaitWords, Mini, useAskWords, locate, pictureWithPin, Pin, Visual } from './parts.jsx'
import Design, { DARK } from './Designs.jsx'
import QuestionPage from './QuestionPage.jsx'
import Takeaway from './Takeaway.jsx'
import { Question, SpotLayer, Message, Wait, ComingSlide, Opening, CardSet, PanelCard, isPage, pageDone, isBig, answered, skipped } from './Lesson.jsx'
import DrillPage from './DrillPage.jsx'
import RecognizePage from './RecognizePage.jsx'

export default function SlidesLesson({ course, tutor, send, linkFor, goHome, openSettings, startAt, back }) {
  const slides = course.slides
  // The lesson's place is not always the last slide: the learner can go back to an earlier slide and
  // ask for something there. `tail` is the slide the lesson is on, and `backTo` is the slide it was
  // left on while a side trip runs. Both stay open: the learner can still answer on either.
  const tail = slides.find((s) => s.id === course.live) ?? slides.at(-1) ?? null
  const backTo = slides.find((s) => s.id === course.back_to) ?? null
  const waitingList = course.waiting ?? []
  const hasProject = course.takeaway.title !== '' && course.topics.length > 0
  const [at, setAt] = useState(() => {
    const r = course.last_view
    if (!startAt && r?.tab === 'project') return 'project'
    return slides.find((x) => x.id === (startAt ?? r?.slide))?.id ?? tail?.id ?? null
  })
  const [panel, setPanel] = useState(() => window.innerWidth >= 1100)
  const [text, setText] = useState('')
  const [quote, setQuote] = useState(null)
  const [spot, setSpot] = useState(null)
  const [mode, setMode] = useState(null)
  const [staged, setStaged] = useState(null)
  const [pending, setPending] = useState(null) // 'answer' | 'chat' | 'bubble' | 'next'
  const [bubble, setBubble] = useState(false)
  const [seen, setSeen] = useState(() => course.chat.length)
  const [flash, setFlash] = useState(null)
  const [fresh, setFresh] = useState([])
  const known = useRef(new Set(course.cards.map((k) => k.id)))
  const box = useRef(null)
  const middle = useRef(null)

  const cur = at === 'project' ? null : (slides.find((s) => s.id === at) ?? tail)
  const onTail = !!cur && (cur.id === tail?.id || cur.id === backTo?.id) // an open slide: answers still count here
  const topicId = cur?.topic ?? tail?.topic ?? course.current_topic
  const inTopic = slides.filter((s) => s.topic === topicId)
  const busy = tutor.thinking?.scope === course.id
  const making = busy && !!tutor.thinking.making
  const lastMsg = course.chat.at(-1)
  const inBubble = pending === 'bubble' || (pending == null && lastMsg?.from === 'learner' && lastMsg.where === 'bubble')
  const reading = tutor.connected && (['answer', 'chat', 'bubble'].includes(pending) || (busy && !making))
  const openQ = onTail && !cur.quiz ? (cur.questions.find((q) => q.open) ?? null) : null
  const openCard = onTail && cur.card && !cur.card.added && !cur.card.skipped ? cur.card : null
  const makingCard = !!tail?.card && !tail.card.added && !tail.card.skipped
  const ids = new Set(slides.map((s) => s.id))
  const talkOn = (s) => course.chat.filter((m) => m.where !== 'bubble' && (m.slide === s.id || (!ids.has(m.slide) && s.id === slides[0]?.id)))
  const asides = course.chat.filter((m) => m.where === 'bubble')

  // A new slide arrives only because the learner clicked Next (or it is the first one): go to it.
  const prevTail = useRef(tail?.id)
  useEffect(() => {
    if (!tail || prevTail.current === tail.id) return
    prevTail.current = tail.id
    setPending(null)
    setStaged(null)
    setMode(null)
    setFresh([])
    setText('')
    setAt(tail.id)
    middle.current?.scrollTo({ top: 0 })
  }, [tail?.id])
  useEffect(() => {
    if (lastMsg?.from === 'chiron') setPending((p) => (p === 'next' ? p : null))
    if (bubble) setSeen(course.chat.length)
  }, [lastMsg?.id, bubble])
  useEffect(() => {
    if (!tutor.connected) setPending(null)
  }, [tutor.connected])
  useEffect(() => {
    const t = setTimeout(() => send({ type: 'view', course: course.id, tab: at === 'project' ? 'project' : topicId, slide: cur?.id ?? null }), 200)
    return () => clearTimeout(t)
  }, [course.id, at, cur?.id, topicId, send])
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
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, 5 * 24 + 16)}px`
  }, [text, cur?.id])

  const go = (id) => {
    setAt(id)
    setMode(null)
    setQuote(null)
    setSpot(null)
    middle.current?.scrollTo({ top: 0 })
  }
  const mine = useRef(false) // the learner just sent something: keep it and the reply in view
  const act = (kind) => {
    mine.current = true
    if (tutor.connected) setPending(kind)
  }
  // The conversation on a slide can grow past the window. Follow it to the newest words, unless the
  // learner has scrolled up to look at the slide, in which case leave them where they are.
  const lastOnSlide = cur ? talkOn(cur).at(-1)?.id : null
  useEffect(() => {
    const el = middle.current
    if (!el || !lastOnSlide) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 260
    if (mine.current || near) requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
    if (lastMsg?.from === 'chiron') mine.current = false
  }, [lastOnSlide, reading && !inBubble])

  // ----- typing on the slide -----
  function sendOnSlide() {
    const t = text.trim()
    if (!cur) return
    if (spot) {
      if (!t) return
      send({ type: 'pin', course: course.id, slide: spot.slide, ...spot.loc, question: t, image: spot.image })
      setSpot(null)
      act('chat')
    } else if (staged && openQ && onTail) {
      send({ type: 'submit', course: course.id, slide: cur.id, answers: { [openQ.id]: { ...staged, text: t } } })
      setStaged(null)
      act('answer')
    } else if (t || photo) {
      const maybeAnswer = onTail && openQ && !quote
      send({ type: 'chat', course: course.id, slide: cur.id, text: t, ...(photo ? { photo } : {}), ...(speech ? { speech } : {}), ...(quote ? { quote: quote.text, quote_from: quote.from, quote_slide: quote.slide } : {}) })
      setQuote(null)
      act(maybeAnswer ? 'answer' : 'chat')
    } else return
    setText('')
    setPhoto(null)
    setSpeech(null)
  }
  const choose = (i) => {
    send({ type: 'submit', course: course.id, slide: cur.id, answers: { [openQ.id]: { choice_index: i, text: text.trim() } } })
    setText('')
    act('answer')
  }
  const askWords = (words, node) => {
    setSpot(null)
    setQuote({ text: words.slice(0, 600), from: node?.closest?.('.reply') ? 'chat' : 'slide', slide: cur?.id ?? null })
    setTimeout(() => box.current?.focus(), 30)
  }
  const selection = useAskWords(middle, cur && !isPage(cur) ? askWords : null)

  // ----- Next and Skip -----
  // Chiron says whether its last reply is waiting for an answer. While it is: a plain Skip, and Send
  // is the main button. When it isn't: a filled Next. Both always work. Nothing locks the learner in.
  const awaiting = onTail && !isPage(cur) && (cur.awaiting ?? ((openQ && !openQ.attempts.length) || !!openCard))
  // What Next does depends on the slide it is clicked on:
  // a slide Chiron made is waiting straight after this one: open it (wherever the lesson was);
  // an earlier slide: step on through the slides already here;
  // a side trip with nothing more in it: go back to the slide the lesson was left on;
  // otherwise: ask Chiron for the next slide.
  const later = cur ? (slides[slides.indexOf(cur) + 1] ?? null) : null
  const waitingHere = !!cur && waitingList.some((w) => w.after === cur.id)
  const waitingElsewhere = waitingHere ? null : (waitingList.find((w) => w.after && w.after !== cur?.id) ?? null)
  const sideTrip = !!cur && !!backTo && cur.id === tail?.id
  const comingHere = !!cur && (course.want_next ? course.next_from === cur.id : pending === 'next' && onTail && !sideTrip)
  const nextState = !cur ? null : onTail && isPage(cur) && !pageDone(cur) ? null : waitingHere ? 'go' : comingHere ? 'coming' : 'go'
  const doNext = () => {
    if (nextState !== 'go') return
    if (!waitingHere && !onTail) return go((later ?? tail).id)
    if (!waitingHere && !sideTrip) setPending('next')
    send({ type: 'next', course: course.id, slide: cur.id })
  }
  const openWaiting = (w) => send({ type: 'next', course: course.id, slide: cur?.id, open: w.after })
  const backLabel = sideTrip && !waitingHere ? `Back to ${backTo.topic !== cur.topic ? (course.topics.find((t) => t.id === backTo.topic)?.title ?? 'the lesson') : `“${backTo.name ?? backTo.title ?? 'where you were'}”`}` : null
  // The next slide isn't made yet: they have still moved on. A placeholder stands where it will
  // land, and they can step back to the slide they came from.
  const nextWords = useWaitWords(nextState === 'coming', MAKING, tutor.thinking?.since)
  const [stay, setStay] = useState(false)
  const [photo, setPhoto] = useState(null)
  const [speech, setSpeech] = useState(null)
  useEffect(() => setStay(false), [tail?.id, nextState === 'coming'])
  const ahead = nextState === 'coming' && !stay
  const nextButton = nextState && (
    nextState === 'coming' ? (
      <button type="button" className="primary next" onClick={() => setStay(false)}>Next</button>
    ) : (
      <button type="button" className={awaiting ? 'other next' : 'primary next'} onClick={doNext}>
        {awaiting ? 'Skip' : (backLabel ?? 'Next')}
      </button>
    )
  )
  // Chiron is reading on the slide the learner last typed on, which may be an earlier one.
  const waitHere = reading && !inBubble && !!cur && (lastMsg?.from === 'learner' && lastMsg.slide ? lastMsg.slide === cur.id : onTail)

  const hint = spot
    ? 'Ask about this spot'
    : quote
      ? 'Ask about these words'
      : staged
        ? 'Add a reason if you like, then Send'
        : onTail && openQ && !openQ.attempts.length
          ? openQ.type === 'number' ? 'Type a number' : 'Your answer'
          : 'Say something back'

  // ----- left panel -----
  const order = course.topics
  const hereIdx = order.findIndex((t) => t.id === ((backTo ?? tail)?.topic ?? course.current_topic)) // a side trip doesn't move "You're here"
  const place = (t, i) => (t.status === 'skipped' ? 'skipped' : i === hereIdx ? 'here' : i < hereIdx ? 'done' : i === hereIdx + 1 ? 'next' : 'later')
  const hidden = [tail, backTo].flatMap((s) => (s && !s.quiz && s.questions.some((q) => q.open) ? (s.hides_cards ?? []) : []))
  const cards = course.cards.filter((k) => !hidden.includes(k.id)).slice().reverse()
  const unread = !bubble && course.chat.slice(seen).some((m) => m.where === 'bubble' && m.from === 'chiron')

  // The talk on a slide: the learner's words, Chiron's replies, the box to say something back, and Next.
  const talk = cur && (
    <>
      <div className="solo-talk" role="log" aria-live="polite">
        {talkOn(cur).filter((m) => !(cur.card && m.from === 'learner' && m.text === cur.card.back)).map((m) => (
          <Message key={m.id} m={m} slides={slides} flash={flash} onPin={setFlash} onQuote={(id) => ids.has(id) && go(id)} onShowOnSlide={() => { send({ type: 'show_on_slide', course: course.id, text: m.text }); act('next') }} onOffer={(msg, o) => { send({ type: 'offer', course: course.id, msg: msg.id, id: o.id }); act('next') }} />
        ))}
        {waitHere && <Wait words={pending === 'chat' || !onTail ? THINKING : READING} />}
      </div>
      <form className="solo-foot" onSubmit={(e) => (e.preventDefault(), sendOnSlide())}>
        {!tutor.connected && <p className="box-note" role="status">{away(tutor)} What you send is saved and goes through when it’s back.</p>}
        {quote && <div className="chip"><blockquote>{quote.text}</blockquote><button type="button" className="linkish" onClick={() => setQuote(null)} aria-label="Remove the quoted words">Clear</button></div>}
        {spot && <div className="chip"><span>Asking about a spot on the picture</span><button type="button" className="linkish" onClick={() => setSpot(null)}>Clear</button></div>}
        {staged && openQ && onTail && <div className="chip"><span>{staged.order ? 'Your order is ready to send.' : 'Your spot is marked and ready to send.'}</span><button type="button" className="linkish" onClick={() => setStaged(null)}>Clear</button></div>}
        {!(isPage(cur) && !pageDone(cur)) && (
          <>
          <Attach photo={photo} setPhoto={setPhoto} timings={!!cur.speaking && onTail} onText={(words, sp) => { setText((x) => (x ? `${x} ${words}` : words)); setSpeech(sp); setTimeout(() => box.current?.focus(), 30) }} />
          <div className="box-row">
            <label className="sr-only" htmlFor="slide-box">{hint}</label>
            <textarea id="slide-box" ref={box} rows={1} value={text} placeholder={hint} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form.requestSubmit() } }} />
            <button type="submit" className={awaiting ? 'primary send-main' : 'send'} disabled={!(text.trim() || photo || (staged && openQ && onTail))}>Send</button>
          </div>
          </>
        )}
        <div className="solo-next">
          {nextWords.late && nextState === 'coming' && tutor.connected && <button type="button" className="linkish" onClick={() => send({ type: 'resend' })}>Taking a while. Ask again</button>}
          {waitingElsewhere && nextState !== 'coming' && <button type="button" className="linkish slide-ready" onClick={() => openWaiting(waitingElsewhere)}>New slide ready</button>}
          {nextButton}
        </div>
      </form>
    </>
  )

  return (
    <div className={`lesson solo-lesson${panel ? ' with-panel' : ''}`}>
      <nav className="side" aria-label="Course">
        <button type="button" className="brand" onClick={goHome} aria-label="Chiron: go to home">Chiron</button>
        <p className="course-name">{course.title}</p>
        <ol className="topics">
          {order.map((t, i) => {
            const p = place(t, i)
            const mine = slides.filter((s) => s.topic === t.id)
            return (
              <li key={t.id}>
                <button type="button" className={`topic p-${p}${at !== 'project' && topicId === t.id ? ' open' : ''}`} aria-current={at !== 'project' && topicId === t.id ? 'true' : undefined} disabled={!mine.length} onClick={() => go((mine.find((s) => s.id === tail?.id || s.id === backTo?.id) ?? mine.at(-1)).id)} title={`${t.title}: ${PLACE[p]}`}>
                  <span className="num" aria-hidden="true">{i + 1}</span>
                  <span className="topic-text"><span className="topic-title">{t.title}</span><span className="topic-place">{PLACE[p]}</span></span>
                </button>
              </li>
            )
          })}
          {hasProject && (
            <li>
              <button type="button" className={`topic p-project${at === 'project' ? ' open' : ''}`} data-fly="takeaway" onClick={() => go('project')}>
                <span className="num" aria-hidden="true">{order.length + 1}</span>
                <span className="topic-text"><span className="topic-title">{course.takeaway.title ?? 'Your project'}</span><span className="topic-place">Your project</span></span>
              </button>
            </li>
          )}
        </ol>
        <div className="side-foot"><button type="button" className="side-settings" onClick={openSettings}>Settings</button></div>
      </nav>

      <div className="middle solo-middle" ref={middle}>
        <div className="solo-wrap">
          {back && <button type="button" className="quiet back-to" onClick={back.go}>← {back.label}</button>}
          {at === 'project' ? (
            <Takeaway course={course} send={send} />
          ) : !cur ? (
            <div className="solo solo-opening">
              <Opening msgs={course.chat.filter((m) => m.where !== 'bubble')} slides={slides} onOffer={(msg, o) => { send({ type: 'offer', course: course.id, msg: msg.id, id: o.id }); act('next') }} reading={reading} />
              {!reading && busy && <ComingSlide tutor={tutor} />}
              <form className="solo-foot" onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (!t) return; send({ type: 'chat', course: course.id, text: t }); setText(''); act('chat') }}>
                {!tutor.connected && <p className="box-note" role="status">{away(tutor)} What you send is saved and goes through when it’s back.</p>}
                <div className="box-row">
                  <label className="sr-only" htmlFor="open-box">Message Chiron</label>
                  <textarea id="open-box" rows={1} value={text} placeholder="Message Chiron" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form.requestSubmit() } }} />
                  <button type="submit" className="send" disabled={!text.trim()}>Send</button>
                </div>
              </form>
            </div>
          ) : (
            <>
              {ahead ? (
                <div className="solo solo-coming">
                  <ComingSlide tutor={tutor} />
                  <p className="coming-back"><button type="button" className="linkish" onClick={() => setStay(true)}>← Back to “{cur.name ?? cur.title ?? 'the last slide'}”</button></p>
                </div>
              ) : (
              <Solo
                key={cur.id}
                course={course}
                slide={cur}
                onTail={onTail}
                send={send}
                linkFor={linkFor}
                mode={mode}
                setMode={setMode}
                staged={onTail ? staged : null}
                setStaged={setStaged}
                onSpot={(loc, image) => { setQuote(null); setSpot({ slide: cur.id, loc, image }); setMode(null); setTimeout(() => box.current?.focus(), 30) }}
                onChoose={choose}
                flash={flash}
                onPin={setFlash}
                fresh={fresh}
                connected={tutor.connected}
                reading={reading && !inBubble}
                onCard={() => act('answer')}
                talk={talk}
              />
              )}
              <ol className="thumbs" aria-label="Slides in this topic">
                {inTopic.flatMap((s) => {
                  const sk = skipped(s)
                  const done = s.id !== tail?.id && s.id !== backTo?.id // ticked only once the learner has moved on from it
                  // A slide Chiron made that waits after a slide other than the one in view: shown as a
                  // blank thumbnail where it will land. Clicking it is the learner's Next for that slide.
                  const ready = s.id === cur.id ? [] : waitingList.filter((w) => w.after === s.id).slice(0, 1)
                  return [
                    <li key={s.id}>
                      <button type="button" className={`thumb${s.id === cur.id && !ahead ? ' current' : ''}`} aria-current={s.id === cur.id && !ahead ? 'true' : undefined} onClick={() => (setStay(true), go(s.id))} title={s.title ?? s.name}>
                        <Mini slide={s} />
                        <span className="thumb-name">{done && !sk && <span aria-hidden="true">✓ </span>}{s.name ?? KIND[s.kind]?.[0]}<span className="sr-only">{sk ? ', skipped' : done ? ', done' : ', where the lesson is'}</span></span>
                      </button>
                    </li>,
                    ...ready.map((w) => (
                      <li key={`${s.id}-ready`}>
                        <button type="button" className="thumb waiting-slide" onClick={() => openWaiting(w)} title="A new slide is ready here. Click to open it.">
                          <span className="mini"><span className="ready-plus" aria-hidden="true">+</span></span>
                          <span className="thumb-name">New slide</span>
                        </button>
                      </li>
                    )),
                  ]
                })}
                {(making || nextState === 'coming') && tutor.connected && (slides.find((s) => s.id === course.next_from) ?? tail)?.topic === topicId && !waitingList.length && (
                  <li>
                    <span className={`thumb placeholder${ahead ? ' current' : ''}`}>
                      <span className="mini"><span className="dots3" aria-hidden="true"><i /><i /><i /></span></span>
                      <span className="thumb-name">{tutor.status ?? 'Drawing next'}</span>
                    </span>
                  </li>
                )}
              </ol>
            </>
          )}
        </div>
        {selection}
      </div>

      {panel ? (
        <aside className="panel" aria-label="Flashcards">
          <header data-fly="cards">
            <h2>Flashcards <span className="count">{course.cards.length}</span></h2>
            <button type="button" className="linkish add" disabled={makingCard} onClick={() => send({ type: 'new_card', course: course.id })}>+ New card</button>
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

      <AskBubble
        open={bubble}
        setOpen={setBubble}
        unread={unread}
        messages={asides}
        slides={slides}
        waiting={reading && inBubble}
        connected={tutor.connected}
        onSend={(t) => { send({ type: 'chat', course: course.id, slide: cur?.id, where: 'bubble', text: t }); act('bubble') }}
        onShowOnSlide={(m) => { send({ type: 'show_on_slide', course: course.id, text: m.text }); setBubble(false); if (tail) go(tail.id); act('next') }}
        onOffer={(msg, o) => { send({ type: 'offer', course: course.id, msg: msg.id, id: o.id }); setBubble(false); if (tail) go(tail.id); act('next') }}
      />
    </div>
  )
}

// One slide, with its conversation on it.
function Solo({ course, slide, onTail, send, linkFor, mode, setMode, staged, setStaged, onSpot, onChoose, flash, onPin, fresh, connected, reading, onCard, talk }) {
  const pic = useRef(null)
  const title = slide.title ?? slide.name

  if (slide.recognize) {
    return (
      <article className="solo solo-page" aria-label={title}>
        <RecognizePage key={slide.id} course={course} slide={slide} send={send} />
        {slide.recognize.reported && <div className="solo-side">{talk}</div>}
      </article>
    )
  }
  if (slide.drill) {
    return (
      <article className="solo solo-page" aria-label={title}>
        <DrillPage key={slide.id} course={course} slide={slide} send={send} connected={connected} />
        {slide.drill.done && <div className="solo-side">{talk}</div>}
      </article>
    )
  }
  if (isPage(slide)) {
    return (
      <article className="solo solo-page" aria-label={title}>
        <QuestionPage key={slide.id} course={course} slide={slide} send={send} connected={connected} waiting={reading && !slide.replied} onFinished={onCard} />
        {slide.quiz.done && <div className="solo-side">{talk}</div>}
      </article>
    )
  }
  if (slide.cardset) return <article className="solo solo-cardset"><CardSet course={course} slide={slide} send={(m) => (send(m), onCard?.())} isTail={onTail} fresh={fresh} /><div className="solo-side">{talk}</div></article>
  if (slide.card) return <SoloCard course={course} slide={slide} onTail={onTail} send={send} fresh={fresh} onCard={onCard} talk={talk} />

  const q = slide.questions[0] ?? null
  const dark = slide.design && DARK.includes(slide.design.type)
  const ask = q && <Question slide={slide} q={q} isTail={onTail} dark={dark} staged={staged} setStaged={setStaged} onChoose={onChoose} onPick={() => setMode('pick')} />

  if (slide.design) {
    return (
      <>
        <h2 className="solo-title">{title}</h2>
        <article className="solo solo-text" aria-label={title}>
          <div className={`slide text-slide${dark ? ' dark' : ''} t-${slide.design.type}`} style={slide.design.type === 'new_word' ? { background: tint(slide.design.parts?.[0]?.color ?? 'blue', 18) } : undefined}>
            {slide.design.type === 'situation' && <p className="d-kicker">{slide.design.kicker ?? 'Picture this'}</p>}
            <Design d={slide.design} />
            {ask}
          </div>
          <div className="solo-side">{talk}</div>
        </article>
      </>
    )
  }

  const pins = course.pins.filter((p) => p.slide === slide.id)
  const [, , vw, vh] = slide.visual?.type === 'svg' ? parseViewBox(slide.visual.svg) : slide.visual?.type === 'frames' ? parseViewBox(slide.visual.frames[0].svg) : [0, 0, 4, 3]
  const wide = slide.visual && (isBig(slide) || slide.wide || vw / vh >= 2)
  const marks = [...(staged?.point ? [staged.point] : []), ...slide.questions.flatMap((x) => (x.open ? [] : x.attempts.slice(-1).filter((a) => a.point).map((a) => a.point)))]
  const place = (clientX, clientY) => {
    const loc = locate(pic.current, clientX, clientY)
    if (mode === 'pick') {
      if (loc.vx == null) return
      setStaged({ point: { x: loc.vx, y: loc.vy } })
      return setMode(null)
    }
    pictureWithPin(pic.current, slide, loc, (course.pins.at(-1)?.n ?? 0) + 1).then((image) => onSpot(loc, image))
  }
  return (
    <article className={`solo solo-pic${slide.visual ? '' : ' no-pic'}${wide ? ' wide' : ''}${isBig(slide) ? ' big' : ''}`} aria-label={title}>
      {slide.visual && (
        <div className={`pic${slide.visual.type === 'frames' ? ' has-controls' : ''}`} ref={pic} style={wide && !isBig(slide) && slide.visual.type === 'svg' ? { aspectRatio: `${vw} / ${vh}` } : undefined}>
          <Visual course={course.id} slide={slide} visual={slide.visual} pointer={slide.pointer} linkFor={linkFor} marks={marks} unlocked={slide.questions.every((x) => x.attempts.length > 0) || !!slide.passed} />
          {pins.map((p) => <Pin key={p.n} pin={p} frame={pic} flash={flash === p.n} onClick={() => onPin(p.n)} onMove={(loc) => send({ type: 'pin_move', course: course.id, n: p.n, ...loc })} />)}
          {!isBig(slide) && (
            <button type="button" className={`tool spot-tool${mode === 'ask' ? ' on' : ''}`} aria-pressed={mode === 'ask'} onClick={() => setMode(mode === 'ask' ? null : 'ask')} aria-label={mode === 'ask' ? 'Click a spot on the picture to ask about it, or press Escape' : 'Ask about a spot on this picture'} title="Ask about a spot on this picture">
              <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14v9H9l-4 4v-4H3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
              {mode === 'ask' && 'Click a spot'}
            </button>
          )}
          {mode && <SpotLayer kind={mode} onPlace={place} onCancel={() => setMode(null)} frame={pic} />}
        </div>
      )}
      <div className="solo-side">
        <h2>{title}</h2>
        {slide.text && <Rich text={slide.text} />}
        {ask}
        {talk}
      </div>
    </article>
  )
}

// Making a flashcard, on its own slide: the card on the left, Chiron on the right. The back is
// written in the slide's one message box, like every other answer.
function SoloCard({ course, slide, onTail, send, fresh, talk }) {
  const c = slide.card
  const open = onTail && !c.added && !c.skipped
  const [front, setFront] = useState(c.front)
  const [editing, setEditing] = useState(false)
  const saveFront = () => {
    if (front.trim() && front.trim() !== c.front) send({ type: 'card_front', course: course.id, slide: slide.id, front })
    setEditing(false)
  }
  return (
    <article className="solo solo-card" aria-label="Make a flashcard">
      <div className={`flashcard${c.added && fresh.includes(c.added) ? ' added' : ''}`}>
        <span className="card-label">Front</span>
        {editing && open ? (
          <>
            <label className="sr-only" htmlFor={`front-${slide.id}`}>Front of the card: your question</label>
            <textarea id={`front-${slide.id}`} rows={2} value={front} autoFocus placeholder="Your question" onChange={(e) => setFront(e.target.value)} onBlur={saveFront} />
          </>
        ) : (
          <>
            <p className="front">{c.front || <em className="blank">The front: your question</em>}</p>
            {open && c.front && <button type="button" className="linkish change" onClick={() => (setFront(c.front), setEditing(true))}>Change the question</button>}
          </>
        )}
        <hr />
        <span className="card-label">Back, in your own words</span>
        <p className="back" aria-live="polite">{c.back || <em className="blank">{open ? 'Write it in the box below, in one short sentence' : 'Left empty'}</em>}</p>
        {c.split && (
          <ul className="card-split" aria-label="Added as separate cards">
            {c.split.map((x, i) => <li key={i}><b>{x.front}</b><span>{x.back}</span></li>)}
          </ul>
        )}
      </div>
      <div className="solo-side">
        <h2>{c.own ? 'Your own flashcard' : 'Make a flashcard'}</h2>
        <p>{c.split ? `Added as ${c.split.length} cards, in your words.` : c.added ? 'Added to your flashcards, in your words.' : c.skipped ? 'Skipped.' : c.own ? (c.front ? 'Now write the back in the box below. Chiron will check it.' : 'Write the question for the front in the box below, then the back.') : 'This idea is worth keeping. Write the back in the box below, without looking.'}</p>
        {talk}
      </div>
    </article>
  )
}

// A question that isn't about this slide. Small, out of the way, and never where the lesson happens.
function AskBubble({ open, setOpen, unread, messages, slides, waiting, connected, onSend, onShowOnSlide, onOffer }) {
  const [text, setText] = useState('')
  const list = useRef(null)
  const input = useRef(null)
  useEffect(() => {
    if (open) list.current?.scrollTo(0, list.current.scrollHeight)
  }, [open, messages.length, waiting])
  useEffect(() => {
    if (!open) return
    input.current?.focus()
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open, setOpen])
  if (!open) {
    return (
      <button type="button" className="ask-fab" onClick={() => setOpen(true)}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14v9H9l-4 4v-4H3z" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" /></svg>
        Ask Chiron
        {unread && <span className="ask-dot"><span className="sr-only">New reply</span></span>}
      </button>
    )
  }
  return (
    <section className="ask-pop" role="dialog" aria-label="Ask Chiron">
      <header>
        <h2>Ask Chiron</h2>
        <button type="button" className="x" onClick={() => setOpen(false)} aria-label="Close">×</button>
      </header>
      <div className="ask-list" ref={list} role="log" aria-live="polite">
        {messages.length === 0 && !waiting && <p className="fine">For anything that isn’t about the slide in front of you. Talk about the slide on the slide.</p>}
        {messages.map((m) => <Message key={m.id} m={m} slides={slides} onPin={() => {}} onQuote={() => {}} onShowOnSlide={() => onShowOnSlide(m)} onOffer={onOffer} />)}
        {waiting && <Wait words={THINKING} />}
      </div>
      {!connected && <p className="box-note">Chiron isn’t connected. This will be sent when it is.</p>}
      <form className="box-row" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; onSend(text.trim()); setText('') }}>
        <label className="sr-only" htmlFor="ask-box">Ask anything</label>
        <input id="ask-box" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything" autoComplete="off" />
        <button type="submit" className="send" disabled={!text.trim()}>Send</button>
      </form>
    </section>
  )
}

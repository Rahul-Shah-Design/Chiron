// A question page: a quiz, or the starting questions ("Before we start", then "Where you're at").
// It takes over the middle of the app and shows one
// question at a time. Every question is already here, so Next is instant. Answers go to Chiron
// together when the learner clicks Finish. They can leave, look at any slide, and come back.
import { useEffect, useRef, useState } from 'react'
import { Rich } from './bits.jsx'
import { OrderList, srcDoc, READING, useWaitWords } from './parts.jsx'

const filled = (v) => v && (v.choice_index != null || v.text?.trim() || v.order)
const show = (a) => (a.not_sure ? 'Not sure' : a.skipped ? 'Skipped' : a.order ? a.order.join(' → ') : [a.choice, a.text].filter(Boolean).join('. '))

export default function QuestionPage({ course, slide, send, connected, waiting, onClose, onFinished }) {
  const quiz = slide.quiz
  const [index, setIndex] = useState(Math.min(quiz.index ?? 0, slide.questions.length - 1))
  const [answers, setAnswers] = useState(quiz.answers ?? {})
  const [why, setWhy] = useState({})
  const [sent, setSent] = useState(false)
  const heading = useRef(null)
  const n = quiz.total ?? slide.questions.length
  const q = slide.questions[Math.min(index, slide.questions.length - 1)]
  const starting = slide.kind === 'calibration'
  const name = !starting ? 'Quiz' : slide.opening ? 'Before we start' : 'Where you’re at'
  const save = (i, a) => send({ type: 'quiz_progress', course: course.id, slide: slide.id, index: i, answers: a })
  const latest = useRef({ index, answers })
  latest.current = { index, answers }
  useEffect(() => () => !quiz.done && save(latest.current.index, latest.current.answers), [quiz.done])
  useEffect(() => {
    heading.current?.focus()
  }, [index])
  const wait = useWaitWords(!!waiting, READING)

  if (quiz.done) {
    const marked = slide.questions.filter((x) => x.result)
    return (
      <article className="qpage done" aria-label={`${name}, finished`}>
        <header>
          <h1>{name}</h1>
          <span className="qcount">{quiz.skipped ? 'Skipped' : quiz.stopped ? 'Stopped' : 'Finished'}</span>
        </header>
        {quiz.skipped ? (
          <p>You skipped this one. Nothing was sent.</p>
        ) : quiz.stopped ? (
          <>
            <p>You asked to just be taught, so the questions stop here.{slide.questions.some((x) => x.attempts.length) ? ' What you had answered is kept:' : ''}</p>
            <ol className="qresults">
              {slide.questions.filter((x) => x.attempts.length).map((x) => (
                <li key={x.id}>
                  <Rich text={x.prompt} as="p" />
                  <p className="yours"><span className="who">You: </span>{show(x.attempts.at(-1))}</p>
                </li>
              ))}
            </ol>
            <p className="fine" role="status">
              {waiting ? (onClose ? <><span className="dots3" aria-hidden="true"><i /><i /><i /></span> {wait.text}</> : null) : slide.replied ? (onClose ? 'Chiron’s plan is in the lesson, right under this.' : 'Chiron’s plan is below.') : connected ? 'Sent to Chiron.' : 'Saved. It will be sent when Chiron is connected.'}
            </p>
          </>
        ) : (
          <>
            {marked.length > 0 && <p className="qsum">{marked.filter((x) => x.result === 'right').length} of {marked.length} right{marked.length < slide.questions.length ? ', plus the ones Chiron reads itself' : ''}.</p>}
            <ol className="qresults">
              {slide.questions.map((x) => (
                <li key={x.id}>
                  <Rich text={x.prompt} as="p" />
                  <p className="yours">
                    <span className="who">You: </span>{show(x.attempts.at(-1) ?? { skipped: true })}
                    {x.result && <span className={`mark ${x.result}`}>{x.result === 'right' ? '✓ Right' : '✕ Not this time'}</span>}
                  </p>
                </li>
              ))}
            </ol>
            <p className="fine" role="status">
              {waiting ? <><span className="dots3" aria-hidden="true"><i /><i /><i /></span> {wait.text}</> : slide.replied ? (onClose ? 'Chiron’s feedback is in the lesson, right under this.' : 'Chiron’s feedback is below.') : connected ? 'Sent to Chiron.' : 'Saved. It will be sent when Chiron is connected.'}
            </p>
          </>
        )}
        {onClose && <div className="qnav"><button type="button" className="primary" onClick={onClose}>Back to the lesson</button></div>}
      </article>
    )
  }

  const v = answers[q.id] ?? {}
  const set = (nv, quiet) => {
    const a = { ...answers, [q.id]: nv }
    setAnswers(a)
    if (!quiet) save(index, a)
  }
  const go = (i) => {
    setIndex(i)
    save(i, answers)
  }
  const last = index >= n - 1
  const finish = () => {
    setSent(true)
    send({ type: 'submit', course: course.id, slide: slide.id, answers: Object.fromEntries(slide.questions.map((x) => [x.id, answers[x.id] ?? (x.type === 'order' ? { order: x.items } : undefined)])) })
    onFinished()
  }
  const pic = q.visual?.type === 'svg'
  return (
    <form
      className="qpage"
      aria-label={name}
      onSubmit={(e) => {
        e.preventDefault()
        if (last) finish()
        else go(index + 1)
      }}
    >
      <header>
        <h1>{name}</h1>
        {n > 1 && <span className="qcount" aria-live="polite">{index + 1} of {n}</span>}
        {onClose && <button type="button" className="linkish push" onClick={onClose}>Back to the lesson</button>}
      </header>
      <div className={`qbody${pic ? ' with-pic' : ''}`}>
        {pic && <figure className="qpic"><iframe sandbox="" srcDoc={srcDoc(q.visual.svg)} title={q.visual.alt} tabIndex={-1} /></figure>}
        <div className="qmain">
          {starting && index === 0 && slide.text && <div className="qintro first"><span className="reply-who">Chiron</span><Rich text={slide.text} /></div>}
          <fieldset>
            <legend className="prompt" tabIndex={-1} ref={heading}>
              {q.label && <span className="kicker">{q.label}</span>}
              <Rich text={q.prompt} as="span" />
            </legend>
            {q.type === 'choice' && q.choices.map((c, i) => (
              <label key={i} className={`choice${v.choice_index === i ? ' picked' : ''}`}>
                <input type="radio" name={`${slide.id}-${q.id}`} checked={v.choice_index === i} onChange={() => set({ ...v, choice_index: i })} />
                <span>{c}</span>
              </label>
            ))}
          </fieldset>
          {q.type === 'order' && <OrderList items={v.order ?? q.items} onChange={(order) => set({ ...v, order })} />}
          {q.type === 'number' && (
            <label className="free"><span className="sr-only">Your answer, as a number</span><input inputMode="decimal" value={v.text ?? ''} placeholder="A number" onChange={(e) => set({ ...v, text: e.target.value }, true)} onBlur={() => save(index, answers)} /></label>
          )}
          {q.type === 'text' && (
            <label className="free"><span className="sr-only">Your answer</span><textarea rows={3} value={v.text ?? ''} placeholder="Type your answer" onChange={(e) => set({ ...v, text: e.target.value }, true)} onBlur={() => save(index, answers)} /></label>
          )}
          {q.type === 'choice' && q.free_text && (why[q.id] || v.text ? (
            <label className="free"><span>Why? (optional)</span><textarea rows={2} autoFocus={!!why[q.id]} value={v.text ?? ''} onChange={(e) => set({ ...v, text: e.target.value }, true)} onBlur={() => save(index, answers)} /></label>
          ) : (
            <button type="button" className="linkish why" onClick={() => setWhy({ ...why, [q.id]: true })}>Say why (optional)</button>
          ))}
          {!starting && index === 0 && slide.text && <div className="qintro"><span className="reply-who">Chiron</span><Rich text={slide.text} /></div>}
        </div>
      </div>
      <div className="qnav">
        {n > 1 && <button type="button" className="quiet" disabled={index === 0} onClick={() => go(index - 1)}>Back</button>}
        <button type="submit" className="primary" disabled={sent}>{sent ? 'Sent' : starting ? (filled(v) || q.type === 'order' ? (n === 1 ? 'Send' : last ? 'Finish' : 'Next') : 'Not sure') : last ? 'Finish' : filled(v) || q.type === 'order' ? 'Next' : 'Skip'}</button>
        <button type="button" className="linkish push" disabled={sent} onClick={() => { send(slide.kind === 'quiz' ? { type: 'quiz_skip', course: course.id, slide: slide.id } : { type: 'button', course: course.id, slide: slide.id, name: 'just_teach', answers }); if (starting) onFinished() }}>
          {slide.kind === 'quiz' ? 'Skip the quiz' : 'Just teach me'}
        </button>
      </div>
      <p className="fine">{slide.kind === 'quiz' ? 'No hints until you finish. ' : '“Not sure” is a fine answer. This is only to see where you’re at. '}You can leave and come back, and your answers stay.{!connected && ' Chiron isn’t connected, so they’ll be sent when it is.'}</p>
    </form>
  )
}

import { useEffect, useRef, useState } from 'react'

// The recognition game (by sight, by ear, exact match). It is one fixed page served by the app
// (server/recognize.html) and shown here in a frame, so the deck, which holds the answers, never
// reaches this page. The frame reports its place and its results, and those go on to the server.
export default function RecognizePage({ course, slide, send, onClose }) {
  const frame = useRef(null)
  const [height, setHeight] = useState(560)
  useEffect(() => {
    const on = (e) => {
      const d = e.data
      if (e.source !== frame.current?.contentWindow || e.origin !== window.location.origin || d?.source !== 'chiron-recognize') return
      if (d.kind === 'size') return setHeight(Math.max(320, Math.min(6000, Number(d.height) || 560)))
      send({ type: 'recognize', course: course.id, slide: slide.id, kind: d.kind, state: d.state, results: d.results, done: !!d.done, paused: !!d.paused, limit: !!d.limit })
    }
    window.addEventListener('message', on)
    return () => window.removeEventListener('message', on)
  }, [course.id, slide.id, send])
  return (
    <section className="rpage" aria-label={slide.recognize.title}>
      {onClose && <p className="rpage-top"><button type="button" className="linkish" onClick={onClose}>Back to the lesson</button></p>}
      <iframe ref={frame} className="rframe" style={{ height }} title={slide.recognize.title} src={`/recognize/${course.id}/${slide.id}`} />
    </section>
  )
}

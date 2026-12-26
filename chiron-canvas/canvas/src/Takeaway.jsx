// The takeaway: a project the learner builds during the course.
// It is a list of pages. Each page has a type, and each type is one entry in PAGE_TYPES,
// so a new type is one more entry here (and in the server's TYPES list).

import { useEffect, useRef, useState } from 'react'

function useSaved(value, save) {
  // Edit locally, save shortly after typing stops.
  const [local, setLocal] = useState(value)
  const timer = useRef(null)
  const dirty = useRef(false)
  useEffect(() => {
    if (!dirty.current) setLocal(value)
  }, [value])
  const set = (v) => {
    setLocal(v)
    dirty.current = true
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      dirty.current = false
      save(v)
    }, 500)
  }
  return [local, set]
}

function TextPage({ page, save }) {
  const [text, setText] = useSaved(page.content, save)
  return <textarea className="page-text" aria-label={page.title} value={text} onChange={(e) => setText(e.target.value)} placeholder="This fills in as you go, in your own words. You can write here any time." />
}

function HtmlPage({ page, save }) {
  const [src, setSrc] = useSaved(page.content, save)
  const [editing, setEditing] = useState(!page.content)
  return (
    <div className="page-split">
      <div className="page-bar">
        <button type="button" className="quiet" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>{editing ? 'Hide the code' : 'Edit the code'}</button>
      </div>
      {editing && <textarea className="page-code" aria-label="HTML source" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)} />}
      {/* Runs in a sandboxed frame: scripts work, but it can't reach the app or your files. */}
      <iframe className="page-frame" sandbox="allow-scripts" srcDoc={src} title={page.title} />
    </div>
  )
}

function CodePage({ page, save }) {
  const [src, setSrc] = useSaved(page.content, save)
  const [run, setRun] = useState(0)
  const [out, setOut] = useState([])
  const frame = useRef(null)
  useEffect(() => {
    const onMsg = (e) => e.source === frame.current?.contentWindow && e.data?.chironLog && setOut((o) => [...o.slice(-200), e.data.chironLog])
    window.addEventListener('message', onMsg)
    return () => window.removeEventListener('message', onMsg)
  }, [])
  const doc = `<!doctype html><script>const send=(t)=>parent.postMessage({chironLog:String(t)},'*');console.log=(...a)=>send(a.map(x=>typeof x==='object'?JSON.stringify(x):x).join(' '));window.onerror=(m)=>send('Error: '+m);<\/script><script>${src.replace(/<\/script/gi, '<\\/script')}<\/script>`
  return (
    <div className="page-split">
      <textarea className="page-code" aria-label="Code" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)} placeholder="// JavaScript. console.log shows below." />
      <div className="page-bar">
        <button type="button" className="primary" onClick={() => { setOut([]); setRun((r) => r + 1) }}>Run</button>
      </div>
      <pre className="page-out" aria-live="polite" aria-label="Output">{out.join('\n') || (run ? '(no output)' : '')}</pre>
      {run > 0 && <iframe key={run} ref={frame} className="sr-only" sandbox="allow-scripts" srcDoc={doc} title="Code runner" />}
    </div>
  )
}

function DrawingPage({ page, save }) {
  const strokes = Array.isArray(page.content) ? page.content : []
  const [live, setLive] = useState(null)
  const svg = useRef(null)
  const point = (e) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current.getScreenCTM().inverse())
    return [Math.round(p.x), Math.round(p.y)]
  }
  return (
    <div className="page-split">
      <div className="page-bar">
        <button type="button" className="quiet" disabled={!strokes.length} onClick={() => save(strokes.slice(0, -1))}>Undo</button>
        <button type="button" className="quiet" disabled={!strokes.length} onClick={() => save([])}>Clear</button>
      </div>
      <svg
        ref={svg}
        className="page-draw"
        viewBox="0 0 800 500"
        role="img"
        aria-label={`${page.title}: a drawing with ${strokes.length} strokes`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setLive([point(e)]) }}
        onPointerMove={(e) => live && setLive((l) => [...l, point(e)])}
        onPointerUp={() => { if (live?.length > 1) save([...strokes, live]); setLive(null) }}
      >
        {[...strokes, ...(live ? [live] : [])].map((s, i) => (
          <polyline key={i} points={s.map((p) => p.join(',')).join(' ')} fill="none" stroke="#1f2430" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </div>
  )
}

export const PAGE_TYPES = {
  text: { label: 'Writing', View: TextPage },
  html: { label: 'Web page', View: HtmlPage },
  code: { label: 'Code', View: CodePage },
  drawing: { label: 'Drawing', View: DrawingPage },
}

export default function Takeaway({ course, send }) {
  const t = course.takeaway
  const [pageId, setPageId] = useState(t.pages[0]?.id)
  const page = t.pages.find((p) => p.id === pageId) ?? t.pages[0]
  const op = (m) => send({ type: 'takeaway', course: course.id, ...m })
  const [title, setTitle] = useSaved(t.title ?? '', (v) => op({ op: 'title', title: v }))
  const View = page && PAGE_TYPES[page.type]?.View

  return (
    <article className="takeaway-page">
      <header>
        <label className="sr-only" htmlFor="tk-title">Project name</label>
        <input id="tk-title" className="tk-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name your project" />
        <p className="fine">Your project. It grows as the course goes, and you can edit it any time.</p>
      </header>
      <div className="tk-pages" role="tablist" aria-label="Pages">
        {t.pages.map((p) => (
          <button key={p.id} role="tab" type="button" aria-selected={p.id === page?.id} onClick={() => setPageId(p.id)}>
            {p.title} <span className="fine">{PAGE_TYPES[p.type]?.label}</span>
          </button>
        ))}
        <span className="tk-add">
          <label htmlFor="tk-add" className="fine">Add a page:</label>
          <select id="tk-add" value="" onChange={(e) => e.target.value && op({ op: 'add', page_type: e.target.value, title: PAGE_TYPES[e.target.value].label })}>
            <option value="">Choose…</option>
            {Object.entries(PAGE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </span>
      </div>
      {page ? (
        <section className="tk-page" key={page.id}>
          <div className="page-bar">
            <RenameField value={page.title} onSave={(v) => op({ op: 'rename', page: page.id, title: v })} />
            <button type="button" className="quiet" onClick={() => window.confirm(`Delete the page “${page.title}”?`) && op({ op: 'delete', page: page.id })}>Delete page</button>
          </div>
          {View ? <View page={page} save={(content) => op({ op: 'edit', page: page.id, content })} /> : <p>This page type isn’t supported here: {page.type}</p>}
        </section>
      ) : (
        <p className="fine tk-empty">Nothing here yet. Some slides will ask you to make the next piece, and it lands here.</p>
      )}
    </article>
  )
}

function RenameField({ value, onSave }) {
  const [v, setV] = useState(value)
  useEffect(() => {
    setV(value)
  }, [value])
  return <input className="rename" aria-label="Page name" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v.trim() && v !== value && onSave(v)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

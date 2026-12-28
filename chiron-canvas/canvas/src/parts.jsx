// Pieces shared by the lesson stream, question pages and the project: pictures, hands-on
// visuals, sims, pins, and the small waiting indicators.

import { useEffect, useMemo, useRef, useState } from 'react'
import { KindIcon, parseViewBox } from './bits.jsx'
import { interactives } from './interactives/index.js'
import catalog from './interactives/catalog.json'

export const typing = (el) => el && (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(el.tagName) || el.isContentEditable)
export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Words that change every ten seconds, so a long wait never looks stuck.
export const READING = ['Chiron is reading your answer', 'Thinking it through', 'Writing a reply', 'Still on it']
export const THINKING = ['Chiron is thinking', 'Thinking it through', 'Writing a reply', 'Still on it']
export const MAKING = ['Making the next slide', 'Drawing the picture', 'Checking the details', 'Nearly there']
export function useWaitWords(active, words, since) {
  const [, tick] = useState(0)
  const start = useRef(Date.now())
  useEffect(() => {
    if (!active) return
    start.current = since ?? Date.now()
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [active, since])
  const secs = (Date.now() - start.current) / 1000
  return { text: words[Math.min(words.length - 1, Math.floor(secs / 10))], late: secs > 75 }
}

export function WaitLine({ words, since }) {
  const { text } = useWaitWords(true, words, since)
  return (
    <p className="wait-line" role="status">
      <span className="dots3" aria-hidden="true"><i /><i /><i /></span>
      {text}
    </p>
  )
}

export function Mini({ slide }) {
  const src = useMemo(() => {
    const raw = slide.visual?.type === 'svg' ? slide.visual.svg : slide.visual?.type === 'frames' ? slide.visual.frames[0].svg : null
    if (!raw) return null
    const svg = /xmlns=/.test(raw) ? raw : raw.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }, [slide.visual])
  return <span className="mini">{src ? <img src={src} alt="" /> : <KindIcon kind={slide.kind} />}</span>
}

// Selecting words shows an "Ask about this" button beside them.
export function useAskWords(ref, onAsk) {
  const [spot, setSpot] = useState(null)
  useEffect(() => {
    if (!onAsk) return
    const check = () => {
      const sel = window.getSelection()
      const text = sel?.toString().trim()
      if (!text || !sel.rangeCount || !ref.current?.contains(sel.anchorNode) || !ref.current.contains(sel.focusNode)) return setSpot(null)
      const r = sel.getRangeAt(0).getBoundingClientRect()
      const node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement
      setSpot({ text, node, x: Math.min(window.innerWidth - 150, r.left), y: r.bottom + 6 })
    }
    document.addEventListener('selectionchange', check)
    return () => document.removeEventListener('selectionchange', check)
  }, [ref, onAsk])
  if (!spot || !onAsk) return null
  return (
    <button
      type="button"
      className="ask-words"
      style={{ left: spot.x, top: spot.y }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onAsk(spot.text, spot.node)
        window.getSelection()?.removeAllRanges()
        setSpot(null)
      }}
    >
      Ask about this
    </button>
  )
}

export function locate(frame, clientX, clientY) {
  const r = frame.getBoundingClientRect()
  const out = { x: ((clientX - r.left) / r.width) * 100, y: ((clientY - r.top) / r.height) * 100 }
  const svg = frame.querySelector('[data-coords]')
  const ctm = svg?.getScreenCTM()
  if (ctm) {
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse())
    const vb = svg.viewBox.baseVal
    if (p.x >= vb.x && p.x <= vb.x + vb.width && p.y >= vb.y && p.y <= vb.y + vb.height) Object.assign(out, { vx: p.x, vy: p.y })
  }
  const under = document.elementsFromPoint(clientX, clientY).filter((el) => frame.contains(el) && !el.closest('.ask-layer, .pin'))
  out.part = under.map((el) => el.closest('[data-part]')).find(Boolean)?.dataset.part
  const t = under.map((el) => el.closest('p, li, label, legend, h2, figcaption')).find(Boolean)
  if (!out.part && out.vx == null && t) out.near_text = t.innerText.slice(0, 200)
  return out
}

// A picture of the slide's visual with the pin drawn on it, for Chiron to look at.
export async function pictureWithPin(frame, slide, loc, n) {
  if (loc.vx == null || !slide.visual) return null
  try {
    let svg = slide.visual.type === 'svg' ? slide.visual.svg : new XMLSerializer().serializeToString(frame.querySelector('[data-coords]'))
    const [, , w, h] = parseViewBox(svg)
    const u = w / 800
    const W = 1000
    const H = Math.round((1000 * h) / w)
    const marker = `<g><circle cx="${loc.vx}" cy="${loc.vy}" r="${17 * u}" fill="#c2410c" stroke="#fff" stroke-width="${3 * u}"/><text x="${loc.vx}" y="${loc.vy + 6 * u}" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="${17 * u}" fill="#fff">${n}</text></g>`
    svg = svg.replace(/<\/svg>\s*$/, marker + '</svg>')
    svg = svg.replace(/<svg\b([^>]*)>/, (m, attrs) => `<svg${attrs.replace(/\s(width|height|class|style)\s*=\s*("[^"]*"|'[^']*')/g, '')} width="${W}" height="${H}"${/xmlns=/.test(attrs) ? '' : ' xmlns="http://www.w3.org/2000/svg"'}>`)
    const img = new Image()
    await new Promise((ok, no) => {
      img.onload = ok
      img.onerror = no
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    })
    const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H })
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, W, H)
    ctx.drawImage(img, 0, 0, W, H)
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

export function Pin({ pin, frame, flash, onClick, onMove }) {
  const [pos, setPos] = useState(null)
  const drag = useRef(null)
  const at = pos ?? pin
  return (
    <button
      type="button"
      className={`pin${flash ? ' flash' : ''}`}
      style={{ left: `${at.x}%`, top: `${at.y}%` }}
      aria-label={`Pin ${pin.n}. Open its question in chat. Drag to move.`}
      onPointerDown={(e) => {
        drag.current = { x: e.clientX, y: e.clientY, moved: false }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        if (Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) > 4) drag.current.moved = true
        if (drag.current.moved) {
          const r = frame.current.getBoundingClientRect()
          setPos({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 })
        }
      }}
      onPointerUp={(e) => {
        const d = drag.current
        drag.current = null
        if (d?.moved) {
          const { x, y, vx, vy } = locate(frame.current, e.clientX, e.clientY)
          onMove({ x, y, vx, vy })
          setTimeout(() => setPos(null), 300)
        }
      }}
      onClick={() => !pos && onClick()}
    >
      {pin.n}
    </button>
  )
}

// ---------- the picture or sim ----------

export const srcDoc = (svg) => `<!doctype html><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}svg{display:block;width:100%;height:100%}</style>${svg}`

// Spots the learner marked for a "tap where" question.
export function Marks({ marks, box }) {
  const u = box[2] / 800
  return marks.map((m, i) => (
    <g key={i} className="mark" transform={`translate(${m.x}, ${m.y})`}>
      <circle r={15 * u} style={{ strokeWidth: 3 * u }} />
      <path d={`M${-7 * u} ${-7 * u}L${7 * u} ${7 * u}M${7 * u} ${-7 * u}L${-7 * u} ${7 * u}`} style={{ strokeWidth: 3 * u }} />
    </g>
  ))
}

// Hands-on pieces built from drawn frames: step through, before and after, a switch, a slider.
export function Frames({ course, slide, visual, pointer, linkFor, marks, unlocked }) {
  const n = visual.frames.length
  const [i, setI] = useState(Math.min(n - 1, slide.sim?.frame ?? 0))
  const link = useMemo(() => linkFor(course, slide.id), [linkFor, course, slide.id])
  const locked = visual.locked_until_answer && !unlocked
  const frame = visual.frames[i]
  const box = parseViewBox(visual.frames[0].svg)
  const label = (k) => visual.frames[k].label ?? `${k + 1}`
  const state = (k) => ({ frame: k, showing: label(k), of: n })
  useEffect(() => link.register({ moveControl: (_c, v) => (setI(v), state(v)) }), [link])
  useEffect(() => {
    link.report(state(i))
  }, [i, link])
  const go = (k) => {
    if (locked || k === i || k < 0 || k >= n) return
    link.event({ kind: 'control_changed', control: 'frame', from: label(i), to: label(k) })
    setI(k)
  }
  const what = visual.control_label ?? 'View'
  return (
    <figure className="visual frames" style={{ '--below': '5.4rem' }}>
      <div className="frame-controls">
        {visual.mode === 'steps' && (
          <>
            <button type="button" className="quiet" disabled={locked || i === 0} onClick={() => go(i - 1)}>Back</button>
            <span className="fine" aria-live="polite">Step {i + 1} of {n}{frame.label ? `: ${frame.label}` : ''}</span>
            <button type="button" className="quiet" disabled={locked || i === n - 1} onClick={() => go(i + 1)}>Next step</button>
          </>
        )}
        {visual.mode === 'compare' && (
          <div className="seg" role="group" aria-label={what}>
            {visual.frames.map((f, k) => (
              <button key={k} type="button" aria-pressed={k === i} disabled={locked && k !== i} onClick={() => go(k)}>{label(k)}</button>
            ))}
          </div>
        )}
        {visual.mode === 'switch' && (
          <>
            <span id={`${slide.id}-sw`}>{what}</span>
            <button type="button" role="switch" aria-checked={i === 1} aria-labelledby={`${slide.id}-sw`} className="switch" disabled={locked} onClick={() => go(i === 1 ? 0 : 1)}>
              <span className="knob" />
              <span className="switch-text">{label(i)}</span>
            </button>
          </>
        )}
        {visual.mode === 'slider' && (
          <label className="frame-slider">
            <span>{what}: <strong>{label(i)}</strong></span>
            <input type="range" min="0" max={n - 1} step="1" value={i} disabled={locked} aria-valuetext={label(i)} onChange={(e) => go(Number(e.target.value))} />
          </label>
        )}
        {locked && <span className="fine">Answer first, then try it.</span>}
      </div>
      <div className="visual-frame" style={{ '--ar': box[2] / box[3] }}>
        <iframe sandbox="" srcDoc={srcDoc(frame.svg)} title={`${visual.alt} ${label(i)}`} tabIndex={-1} />
        <svg data-coords className="overlay" viewBox={box.join(' ')} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          {pointer?.x != null && <Ring x={pointer.x} y={pointer.y} r={pointer.r} label={pointer.label} box={box} />}
          <Marks marks={marks} box={box} />
        </svg>
      </div>
      <figcaption>{frame.caption ?? visual.caption ?? ''}</figcaption>
    </figure>
  )
}

// A sim Chiron wrote for this slide. It runs in a sandboxed frame: scripts work, but it has no
// network, and can't reach the app or the learner's files. A small bridge (window.chiron inside
// the frame) reports its state, so Chiron can still see what the learner did and move a control.
const SIM_HEAD = (saved) => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">
<style>html,body{margin:0;height:100%}body{box-sizing:border-box;padding:8px;display:flex;flex-direction:column;gap:8px;font:15px/1.4 system-ui,sans-serif;color:#1f2430;background:#fffdf9}svg{touch-action:none;user-select:none}button,input,select{font:inherit}:focus-visible{outline:3px solid #0f6b6b;outline-offset:2px}input[type=range]{accent-color:#0f6b6b;width:100%}</style>
<script>
const chiron=(()=>{const P=(t,m)=>parent.postMessage(Object.assign({chiron:t},m),'*');let onSet=null;
addEventListener('message',(e)=>{const d=e.data;if(d&&d.chiron==='set'&&onSet){try{onSet(d.control,d.value)}catch(err){P('error',{message:String(err)})}}});
addEventListener('error',(e)=>P('error',{message:e.message}));
return{saved:${JSON.stringify(saved ?? null).replace(/</g, '\\u003c')},ready(){P('ready')},report(state){P('state',{state})},changed(control,value){P('changed',{control,value})},onSet(fn){onSet=fn}}})();
</script>`

// A sourced photo. The credit and license are always shown, and link to where it came from.
export function Photo({ photo, alt, small }) {
  return (
    <figure className={small ? 'photo small' : 'visual photo'}>
      <img src={`/image/${photo.file}`} alt={alt ?? photo.alt ?? ''} />
      <figcaption className="photo-credit">
        Photo: {photo.credit}{photo.license ? `, ${photo.license}` : ''}.{' '}
        {photo.page && <a href={photo.page} target="_blank" rel="noopener noreferrer">Source<span className="sr-only"> (opens in a new tab)</span></a>}
      </figcaption>
    </figure>
  )
}

// A generic placeholder for content Chiron is still making. One look everywhere, so waiting always
// reads the same way: grey blocks that shimmer, and one line saying what is happening.
export function Skeleton({ kind = 'slide', status, late, children }) {
  return (
    <div className={`skel skel-${kind}`} role="status" aria-live="polite">
      {kind === 'slide' && <span className="skel-bar title" aria-hidden="true" />}
      {kind !== 'lines' && <span className="skel-block" aria-hidden="true" />}
      {kind !== 'picture' && (
        <>
          <span className="skel-bar" aria-hidden="true" />
          <span className="skel-bar short" aria-hidden="true" />
        </>
      )}
      <p className="skel-status">
        <span className="dots3" aria-hidden="true"><i /><i /><i /></span>
        {late ? 'This is taking a while. It’s still working.' : (status ?? 'Chiron is making this')}
      </p>
      {children}
    </div>
  )
}

export function Sim({ course, slide, visual, linkFor, unlocked }) {
  const frame = useRef(null)
  const last = useRef(slide.sim ?? null)
  const isReady = useRef(false) // survives the effect running again, so a working sim is never failed by mistake
  const [status, setStatus] = useState(slide.sim_failed ? 'failed' : 'loading')
  const [summary, setSummary] = useState(slide.sim?.summary ?? '')
  const [run, setRun] = useState(0)
  const [stale, setStale] = useState(false)
  const link = useMemo(() => linkFor(course, slide.id), [linkFor, course, slide.id])
  const doc = useMemo(() => SIM_HEAD(run === 0 ? slide.sim : null) + visual.html, [visual.html, run])
  const locked = visual.locked_until_answer && !unlocked

  useEffect(() => {
    if (status === 'failed' && run === 0) return
    let sentAt = 0
    const settle = {}
    const fail = (reason) => {
      // A slow start gets one more try before anyone is told. A script error is the sim's own fault: no retry.
      if (run === 0 && reason.startsWith('It never')) return setRun(1)
      setStatus('failed')
      link.event({ kind: 'sim_failed', reason })
    }
    const onMsg = (e) => {
      const d = e.data
      if (e.source !== frame.current?.contentWindow || !d || typeof d.chiron !== 'string') return
      if (d.chiron === 'ready') {
        isReady.current = true
        setStatus('ready')
      } else if (d.chiron === 'state' && d.state && typeof d.state === 'object') {
        last.current = d.state
        setSummary(String(d.state.summary ?? '').slice(0, 300))
        if (Date.now() - sentAt > 300) {
          sentAt = Date.now()
          link.report(d.state)
        }
      } else if (d.chiron === 'changed') {
        // One event per finished change, however many times the sim calls this while dragging.
        clearTimeout(settle[d.control])
        settle[d.control] = setTimeout(() => {
          link.report(last.current)
          link.event({ kind: 'control_changed', control: String(d.control).slice(0, 40), to: d.value, state: last.current })
        }, 700)
      } else if (d.chiron === 'error' && !isReady.current) fail(`Script error: ${String(d.message).slice(0, 160)}`)
      else if (d.chiron === 'error') link.event({ kind: 'sim_error', message: String(d.message).slice(0, 160) })
    }
    window.addEventListener('message', onMsg)
    const timer = setTimeout(() => !isReady.current && fail('It never called chiron.ready() within 5 seconds.'), 5000)
    const off = link.register({
      moveControl(control, value) {
        frame.current?.contentWindow?.postMessage({ chiron: 'set', control, value }, '*')
        return last.current
      },
    })
    return () => {
      window.removeEventListener('message', onMsg)
      clearTimeout(timer)
      Object.values(settle).forEach(clearTimeout)
      off()
    }
  }, [link, run])

  // Failed: Chiron has been told and fixes it in place. Until then, a placeholder, never a dead end.
  useEffect(() => {
    if (status !== 'failed') return
    const t = setTimeout(() => setStale(true), 60_000)
    return () => clearTimeout(t)
  }, [status])
  if (status === 'failed') {
    return (
      <figure className="visual sim-box failed">
        <Skeleton kind="picture" status={stale ? 'This one is taking a while to rebuild.' : 'That didn’t load. Chiron is rebuilding it here.'}>
          <p className="fine">It will show: {visual.alt}</p>
          {stale && <p className="fine">You can carry on without it, or ask Chiron for a picture instead.</p>}
        </Skeleton>
      </figure>
    )
  }
  return (
    <figure className="visual sim-box">
      <div className="sim-frame">
        <iframe key={run} ref={frame} sandbox="allow-scripts" srcDoc={doc} title={visual.alt} />
        {locked && <div className="sim-lock"><span>Predict first, then try it.</span></div>}
        {status === 'loading' && <div className="sim-loading"><Skeleton kind="picture" status="Loading the interactive" /></div>}
      </div>
      <figcaption>
        <span>{summary || visual.caption || visual.alt}</span>
        <button type="button" className="linkish" onClick={() => { setStatus('loading'); setRun((r) => r + 1) }}>Reset</button>
      </figcaption>
    </figure>
  )
}

export function Visual({ course, slide, visual, pointer, linkFor, marks = [], unlocked }) {
  // A real photo from an open source, with its credit.
  if (visual.type === 'photo') return <Photo photo={visual} alt={visual.alt} />
  // A sim Chiron changed in place starts again from scratch.
  if (visual.type === 'sim') return <Sim key={slide.edited ?? 'first'} course={course} slide={slide} visual={visual} linkFor={linkFor} unlocked={unlocked} />
  if (visual.type === 'interactive') return <Interactive course={course} slide={slide} visual={visual} pointer={pointer} linkFor={linkFor} />
  if (visual.type === 'frames') return <Frames course={course} slide={slide} visual={visual} pointer={pointer} linkFor={linkFor} marks={marks} unlocked={unlocked} />
  const [x, y, w, h] = parseViewBox(visual.svg)
  // Chiron's SVG goes in a sandboxed frame where scripts can't run. The ring is drawn on a layer above it.
  const html = `<!doctype html><style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}svg{display:block;width:100%;height:100%}</style>${visual.svg}`
  return (
    <figure className="visual">
      <div className="visual-frame" style={{ '--ar': w / h }}>
        <iframe sandbox="" srcDoc={html} title={visual.alt} tabIndex={-1} />
        <svg data-coords className="overlay" viewBox={`${x} ${y} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
          {pointer?.x != null && <Ring x={pointer.x} y={pointer.y} r={pointer.r} label={pointer.label} box={[x, y, w, h]} />}
          <Marks marks={marks} box={[x, y, w, h]} />
        </svg>
      </div>
      {visual.caption && <figcaption>{visual.caption}</figcaption>}
      {pointer?.label && <span className="sr-only" role="status">Chiron is pointing at: {pointer.label}</span>}
    </figure>
  )
}

// A ring on an exact spot, with its label kept fully inside the picture.
export function Ring({ x, y, r, label, box }) {
  const [bx, by, bw] = box
  const u = bw / 800
  const R = r ?? 34 * u
  const tw = label ? label.length * 8.4 * u + 22 * u : 0
  const lx = Math.max(bx + tw / 2 + 4 * u, Math.min(bx + bw - tw / 2 - 4 * u, x))
  const above = y - R - 30 * u > by
  const ly = above ? y - R - 14 * u : y + R + 28 * u
  return (
    <g className="ring-group">
      <circle cx={x} cy={y} r={R} className="ring pulse" style={{ strokeWidth: 4 * u }} />
      {label && (
        <>
          <rect x={lx - tw / 2} y={ly - 17 * u} width={tw} height={24 * u} rx={12 * u} className="ring-tag" />
          <text x={lx} y={ly} textAnchor="middle" className="ring-text" style={{ fontSize: 14 * u }}>{label}</text>
        </>
      )}
    </g>
  )
}

export function Interactive({ course, slide, visual, pointer, linkFor }) {
  const Component = interactives[visual.name]
  const spec = catalog[visual.name]
  const link = useMemo(() => linkFor(course, slide.id), [linkFor, course, slide.id])
  if (!Component) return <p>This interactive isn’t installed: {visual.name}</p>
  const modes = Object.fromEntries(Object.entries(spec.controls).map(([k, v]) => [k, visual.controls?.[k] ?? v.default_mode]))
  return (
    <div className="visual interactive">
      <Component id={`${course}/${slide.id}`} modes={modes} link={link} pointer={pointer} saved={slide.sim} />
    </div>
  )
}
export function OrderList({ items, onChange }) {
  const drag = useRef(null)
  const move = (from, to) => {
    if (to < 0 || to >= items.length || from === to) return
    const next = [...items]
    next.splice(to, 0, next.splice(from, 1)[0])
    onChange(next)
  }
  return (
    <ol className="order">
      {items.map((it, i) => (
        <li key={it} draggable onDragStart={() => (drag.current = i)} onDragOver={(e) => e.preventDefault()} onDrop={() => move(drag.current, i)}>
          <span className="order-n" aria-hidden="true">{i + 1}</span>
          <span className="order-text">{it}</span>
          <button type="button" className="tool" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move “${it}” up`}>↑</button>
          <button type="button" className="tool" disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move “${it}” down`}>↓</button>
        </li>
      ))}
    </ol>
  )
}

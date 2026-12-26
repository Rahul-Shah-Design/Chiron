// Why Iceland exists: two plates, a rift, magma, a hotspot and the island.
// A schematic model, not to scale. The one idea it carries:
// the plates move whether or not the hotspot is on. The hotspot only adds the extra magma
// that builds crust thick enough to stand above the sea.

import { useEffect, useRef, useState } from 'react'
import catalog from './catalog.json'

const SPEC = catalog['iceland-rift']
const C = SPEC.controls

const MYR_PER_SEC = 1.5 // model time: 1.5 million years per real second
const W = 800
const H = 440
const CX = W / 2
const SEA = 150
const SEABED = 200

// Model state lives outside React so switching tabs doesn't reset it.
const stores = new Map()
function storeFor(id, saved) {
  if (!stores.has(id)) {
    // Reopened after a restart: pick up where it was left.
    const hotspot = saved?.hotspot ?? C.hotspot.default
    const crust = saved ? Math.max(0, Math.min(1, ((saved.island_size_percent / 100) * 40 + 45) / 85)) : 1
    stores.set(id, { spreading: saved?.spreading ?? C.spreading.default, hotspot, crust: saved && !saved.island_above_sea ? Math.min(crust, 0.5) : crust, plume: hotspot ? 1 : 0, t: saved?.elapsed_million_years ?? 0, drift: 0 })
  }
  return stores.get(id)
}

function step(s, dtSec) {
  const dt = dtSec * MYR_PER_SEC
  s.t += dt
  s.drift += s.spreading * dtSec * 14 // px of plate travel, for the moving stripes
  // Thick crust builds while the hotspot feeds it. Without it, spreading carries the thick
  // crust away and it sinks, a little faster the faster the plates move.
  if (s.hotspot) s.crust += (1 - s.crust) * 0.25 * dt
  else s.crust -= s.crust * (0.02 + 0.06 * s.spreading) * dt
  s.crust = Math.max(0, Math.min(1, s.crust))
  s.plume += ((s.hotspot ? 1 : 0) - s.plume) * Math.min(1, dtSec * 3)
}

const peak = (s) => -45 + 85 * s.crust // px of island above sea level (negative: under water)

function report(s) {
  const h = peak(s)
  return {
    spreading: s.spreading,
    hotspot: s.hotspot,
    plates_moving: s.spreading > 0,
    island_size_percent: Math.max(0, Math.round((h / 40) * 100)),
    island_above_sea: h > 0,
    elapsed_million_years: Math.round(s.t * 10) / 10,
  }
}

// Where the ring goes for each part Chiron can point at.
function anchors(part, s) {
  const h = peak(s)
  switch (part) {
    case 'plates':
      return [[CX - 190 - (18 + s.spreading * 13) / 2, 262], [CX + 190 + (18 + s.spreading * 13) / 2, 262]]
    case 'rift':
      return [[CX, SEABED + 12]]
    case 'magma':
      return [[CX, 275]]
    case 'hotspot':
      return [[CX, 385]]
    case 'island':
      return [[CX, Math.min(SEABED - 12, SEA - h / 2)]]
    case 'sea_level':
      return [[110, SEA]]
    default:
      return []
  }
}

export default function IcelandRift({ id, modes, link, pointer, saved }) {
  const s = storeFor(id, saved)
  const [, redraw] = useState(0)
  const [flash, setFlash] = useState(null) // control Chiron just moved
  const settle = useRef({}) // control -> { from, timer }: one event per finished change
  const wasAbove = useRef(peak(s) > 0)
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

  // Run the model.
  useEffect(() => {
    let raf
    let last = performance.now()
    let lastReport = 0
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      step(s, dt)
      const above = peak(s) > 0
      if (above !== wasAbove.current) {
        wasAbove.current = above
        link.event({ kind: 'sim_milestone', name: above ? 'island_back_above_sea_level' : 'island_below_sea_level', state: report(s) })
      }
      if (now - lastReport > 300) {
        lastReport = now
        link.report(report(s))
      }
      redraw((n) => n + 1)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [s, link])

  // Let Chiron move the controls.
  useEffect(
    () =>
      link.register({
        moveControl(control, value) {
          s[control] = value
          setFlash(control)
          setTimeout(() => setFlash(null), 2500)
          return report(s)
        },
      }),
    [s, link],
  )

  // The learner moves a control. Chiron hears about it once, when they stop.
  function learnerSet(control, value) {
    if (modes[control] !== 'open' || s[control] === value) return
    const pending = settle.current[control] ?? { from: s[control] }
    clearTimeout(pending.timer)
    s[control] = value
    redraw((n) => n + 1) // so the slider shows the new value before the next key press
    pending.timer = setTimeout(() => {
      delete settle.current[control]
      if (pending.from !== s[control]) {
        link.event({ kind: 'control_changed', control, from: pending.from, to: s[control], state: report(s) })
      }
    }, 700)
    settle.current[control] = pending
  }

  // Back to how the sim starts: default controls, today's Iceland.
  function restart() {
    Object.assign(s, { spreading: C.spreading.default, hotspot: C.hotspot.default, crust: 1, plume: 1, t: 0 })
    wasAbove.current = true
  }

  // Dragging a plate outward speeds the spreading up.
  const drag = useRef(null)
  const plateDrag = (dir) =>
    modes.spreading !== 'open'
      ? {}
      : {
          style: { cursor: 'ew-resize' },
          onPointerDown(e) {
            drag.current = { x: e.clientX, start: s.spreading, dir }
            e.currentTarget.setPointerCapture(e.pointerId)
          },
          onPointerMove(e) {
            if (!drag.current) return
            const raw = drag.current.start + (drag.current.dir * (e.clientX - drag.current.x)) / 40
            learnerSet('spreading', Math.max(C.spreading.min, Math.min(C.spreading.max, Math.round(raw * 2) / 2)))
          },
          onPointerUp() {
            drag.current = null
          },
        }

  // ---------- drawing ----------
  const r = report(s)
  const h = peak(s)
  const g = 9 + s.spreading * 3.5 // half the width of the gap
  const moundW = 70 + 120 * s.crust
  const top = SEA - h
  const mound = `M ${CX - moundW} ${SEABED + 3} C ${CX - moundW * 0.45} ${SEABED}, ${CX - moundW * 0.35} ${top}, ${CX} ${top} C ${CX + moundW * 0.35} ${top}, ${CX + moundW * 0.45} ${SEABED}, ${CX + moundW} ${SEABED + 3} Z`
  const leftPlate = `0,${SEABED} ${CX - g},${SEABED + 4} ${CX - g - 8},${SEABED + 34} ${CX - 150},290 0,290`
  const rightPlate = `${W},${SEABED} ${CX + g},${SEABED + 4} ${CX + g + 8},${SEABED + 34} ${CX + 150},290 ${W},290`
  const stripes = [...Array(9)].map((_, k) => g + 14 + ((s.drift + k * 45) % 405)).filter((d) => CX + d + 8 < W)
  const arrow = 18 + s.spreading * 13
  const rings = !pointer ? [] : pointer.part ? anchors(pointer.part, s) : pointer.x != null ? [[pointer.x, pointer.y]] : []
  const tagW = pointer?.label ? pointer.label.length * 8.8 + 24 : 0
  const tagX = rings.length ? Math.max(tagW / 2 + 6, Math.min(W - tagW / 2 - 6, rings.at(-1)[0])) : 0
  const tagY = rings.length ? (rings.at(-1)[1] - 46 > 20 ? rings.at(-1)[1] - 46 : rings.at(-1)[1] + 58) : 0

  const describe =
    `${r.plates_moving ? `The two plates are moving apart at ${s.spreading} cm per year.` : 'The plates are not moving.'} ` +
    `The hotspot is ${s.hotspot ? 'on' : 'off'}. ` +
    (r.island_above_sea
      ? `The island stands above the sea at ${r.island_size_percent}% of its size today.`
      : 'The island has sunk below sea level.') +
    ` ${r.elapsed_million_years.toFixed(1)} million years have passed.`

  return (
    <div className="sim">
      <svg data-coords viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cross-section under Iceland. ${describe}`}>
        <defs>
          <linearGradient id="mantle" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e9b872" />
            <stop offset="1" stopColor="#d98a4a" />
          </linearGradient>
          <linearGradient id="plume" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor="#c2410c" />
            <stop offset="1" stopColor="#f97316" />
          </linearGradient>
          <clipPath id={`above-${id}`}>
            <rect x="0" y="0" width={W} height={SEA} />
          </clipPath>
        </defs>

        <rect x="0" y="0" width={W} height={SEA} fill="#eef4f8" />
        <rect x="0" y={SEABED - 4} width={W} height={H - SEABED + 4} fill="url(#mantle)" />

        {/* hotspot plume */}
        <g opacity={s.plume} data-part="hotspot">
          <path d={`M ${CX - 70} ${H} C ${CX - 60} 360, ${CX - 34} 320, ${CX - 22} 262 L ${CX + 22} 262 C ${CX + 34} 320, ${CX + 60} 360, ${CX + 70} ${H} Z`} fill="url(#plume)" />
        </g>
        <text x={CX + 84} y="398" className="sim-label">
          {s.hotspot ? 'Hotspot: a plume of extra-hot rock' : 'Hotspot: off'}
        </text>

        {/* magma rising into the gap */}
        <rect data-part="magma" x={CX - g} y={SEABED - 2} width={g * 2} height="96" fill={s.spreading > 0 || s.hotspot ? '#f97316' : '#d98a4a'} />
        <rect x={CX - g * (0.35 + 0.65 * s.plume)} y={SEABED - 2 - Math.max(0, h + 30) * s.plume} width={g * 2 * (0.35 + 0.65 * s.plume)} height={96 + Math.max(0, h + 30) * s.plume} fill="#fb923c" opacity={0.55 + 0.45 * s.plume} />

        {/* sea */}
        <rect data-part="sea" x="0" y={SEA} width={W} height={SEABED - SEA + 4} fill="#9cc7e0" />

        {/* plates */}
        <g data-part="plates" {...plateDrag(-1)}>
          <polygon points={leftPlate} fill="#6b7280" />
          {stripes.map((d, k) => (
            <line key={k} x1={CX - d} x2={CX - d - 6} y1={SEABED + 8} y2={286} stroke="#565d69" strokeWidth="3" />
          ))}
        </g>
        <g data-part="plates" {...plateDrag(1)}>
          <polygon points={rightPlate} fill="#6b7280" />
          {stripes.map((d, k) => (
            <line key={k} x1={CX + d} x2={CX + d + 6} y1={SEABED + 8} y2={286} stroke="#565d69" strokeWidth="3" />
          ))}
        </g>

        {/* the island: thick crust, land where it clears the sea */}
        <path data-part="island" d={mound} fill="#7c828d" />
        <path data-part="island" d={mound} fill="#5f7a4a" clipPath={`url(#above-${id})`} />
        <line x1={CX} x2={CX} y1={top + 2} y2={SEABED + 6} stroke="#fb923c" strokeWidth={Math.max(2, g * 0.5)} opacity={0.35 + 0.65 * s.plume} />
        {h > 4 && (
          <text x={CX} y={top - 10} textAnchor="middle" className="sim-label strong">
            Iceland
          </text>
        )}

        <line x1="0" x2={W} y1={SEA} y2={SEA} stroke="#3b6f8f" strokeWidth="1.5" strokeDasharray="6 5" />
        <text x="12" y={SEA - 8} className="sim-label">Sea level</text>

        {/* plate labels and motion arrows */}
        <text x="14" y="226" className="sim-label onplate">North American Plate</text>
        <text x={W - 14} y="226" textAnchor="end" className="sim-label onplate">Eurasian Plate</text>
        {s.spreading > 0 ? (
          <g stroke="#fff" strokeWidth="3" fill="#fff">
            <line x1={CX - 190} x2={CX - 190 - arrow} y1="262" y2="262" />
            <polygon points={`${CX - 190 - arrow - 10},262 ${CX - 190 - arrow},256 ${CX - 190 - arrow},268`} stroke="none" />
            <line x1={CX + 190} x2={CX + 190 + arrow} y1="262" y2="262" />
            <polygon points={`${CX + 190 + arrow + 10},262 ${CX + 190 + arrow},256 ${CX + 190 + arrow},268`} stroke="none" />
          </g>
        ) : (
          <>
            <text x={CX - 220} y="263" textAnchor="middle" className="sim-label onplate">not moving</text>
            <text x={CX + 220} y="263" textAnchor="middle" className="sim-label onplate">not moving</text>
          </>
        )}
        <text x={CX + g + 16} y="318" className="sim-label">Magma rising into the rift</text>

        {/* Chiron's pointer */}
        {rings.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="26" className={`ring${reduced ? '' : ' pulse'}`} />
        ))}
        {rings.length > 0 && pointer.label && (
          <g transform={`translate(${tagX}, ${tagY})`}>
            <rect x={-tagW / 2} y="-17" width={tagW} height="24" rx="12" className="ring-tag" />
            <text textAnchor="middle" y="0" className="ring-text">{pointer.label}</text>
          </g>
        )}
      </svg>

      <p className="sim-readout">{describe}</p>

      <div className="controls">
        {modes.spreading !== 'hidden' && (
          <label className={`control${flash === 'spreading' ? ' flash' : ''}`}>
            <span>
              {C.spreading.label}: <strong>{s.spreading} cm per year</strong>
            </span>
            <input
              type="range"
              min={C.spreading.min}
              max={C.spreading.max}
              step={C.spreading.step}
              value={s.spreading}
              disabled={modes.spreading === 'locked'}
              onChange={(e) => learnerSet('spreading', Number(e.target.value))}
            />
            <small>{modes.spreading === 'locked' ? 'Chiron is holding this one.' : 'Or drag a plate.'}</small>
          </label>
        )}
        {modes.hotspot !== 'hidden' && (
          <div className={`control${flash === 'hotspot' ? ' flash' : ''}`}>
            <span id={`${id}-hs`}>{C.hotspot.label}</span>
            <button
              type="button"
              role="switch"
              aria-checked={s.hotspot}
              aria-labelledby={`${id}-hs`}
              className="switch"
              disabled={modes.hotspot === 'locked'}
              onClick={() => learnerSet('hotspot', !s.hotspot)}
            >
              <span className="knob" />
              <span className="switch-text">{s.hotspot ? 'On' : 'Off'}</span>
            </button>
            <small>{flash === 'hotspot' ? 'Chiron just moved this.' : modes.hotspot === 'locked' ? 'Chiron is holding this one.' : ''}</small>
          </div>
        )}
        <button type="button" className="quiet" onClick={restart}>
          Reset
        </button>
      </div>
      <p className="fine">Schematic, not to scale. Time runs at about 1.5 million years a second.</p>
    </div>
  )
}

// The five text-slide designs. Chiron picks one and fills in the words; the app draws it.
// A slide must never look like a reply, so each of these is a full-width card with large type.
import { Rich, tone, tint } from './bits.jsx'

export const DARK = ['big_idea', 'situation']

export default function Design({ d }) {
  if (d.type === 'big_idea') {
    return (
      <div className="design d-big">
        <Rich text={d.headline} as="p" dark />
        {d.line && <p className="d-line">{d.line}</p>}
      </div>
    )
  }
  if (d.type === 'situation') {
    return (
      <div className="design d-situation">
        <Rich text={d.headline} as="p" dark />
        {d.alert?.text && (
          <div className="d-alert">
            {d.alert.label && <span className="d-alert-label">{d.alert.label}</span>}
            <span>{d.alert.text}</span>
          </div>
        )}
      </div>
    )
  }
  if (d.type === 'side_by_side') {
    return (
      <div className="design d-sides">
        {[d.left, d.right].map((side, i) => (
          <section key={i} style={{ background: tint(side.color ?? (i ? 'blue' : 'orange'), 20) }}>
            <h3 style={{ color: tone(side.color ?? (i ? 'blue' : 'orange')) }}>{side.heading}</h3>
            <dl>
              {side.rows.map((r, j) => (
                <div key={j}>
                  <dt>{r.label}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    )
  }
  if (d.type === 'steps') {
    return (
      <ol className="design d-steps">
        {d.steps.map((st, i) => (
          <li key={i}>
            <span className="d-num" style={{ color: tone(st.color) }} aria-hidden="true">{i + 1}</span>
            <strong style={{ color: tone(st.color) }}>{st.name}</strong>
            <span>{st.text}</span>
          </li>
        ))}
      </ol>
    )
  }
  // new_word
  const parts = d.parts?.length ? d.parts : null
  return (
    <div className="design d-word">
      <p className="d-term" lang="und">
        {parts ? parts.map((p, i) => <span key={i} style={{ color: tone(p.color ?? (i ? 'orange' : 'blue')) }}>{p.text}</span>) : d.word}
      </p>
      {d.say && <p className="d-say">Say it roughly like “{d.say}”</p>}
      {parts && (
        <dl className="d-parts">
          {parts.map((p, i) => (
            <div key={i} style={{ borderColor: tone(p.color ?? (i ? 'orange' : 'blue')) }}>
              <dt style={{ color: tone(p.color ?? (i ? 'orange' : 'blue')) }}>{p.text}</dt>
              <dd>{p.meaning}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="d-meaning">{d.meaning}</p>
    </div>
  )
}

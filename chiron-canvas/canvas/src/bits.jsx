// Small shared pieces: colored terms, status words and shapes, kind icons.
import palette from './palette.json'

// Color in place of bold: {orange:magma}. A light underline too, so it never rests on color alone.
export function Rich({ text, as: Tag = 'p', dark = false }) {
  if (!text) return null
  return String(text)
    .split(/\n\s*\n/)
    .map((para, i) => (
      <Tag key={i}>
        {para.split(/(\{[a-z]+:[^{}]+\}|\*\*[^*]+\*\*|\[[^\]\n]{1,80}\]\(https:\/\/[^\s)]{4,400}\))/).map((bit, j) => {
          // A link out, such as a video of a move: [label](https://...). https only, opened in a new tab.
          const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(bit)
          if (link) return <a key={j} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}<span className="sr-only"> (opens in a new tab)</span></a>
          const m = /^\{([a-z]+):([^{}]+)\}$/.exec(bit)
          if (m && palette[m[1]]) return <span key={j} className="term" style={{ color: dark ? palette[m[1]].fill : palette[m[1]].text }}>{m[2]}</span>
          if (m) return m[2]
          if (bit.startsWith('**') && bit.endsWith('**')) return <span key={j} className="term">{bit.slice(2, -2)}</span>
          return bit
        })}
      </Tag>
    ))
}

export const STATUS = {
  not_started: 'Not started',
  learning: 'Learning',
  got_it: 'Got it',
  solid: 'Solid',
  refresh: 'Time for a refresh',
  skipped: 'Skipped',
  shaky: 'Learning', // older saved data
  claimed: 'Skipped',
}

// Each status has its own shape as well as a color.
export function Glyph({ status, title }) {
  const s = status === 'shaky' ? 'learning' : status === 'claimed' ? 'skipped' : status
  return (
    <svg className={`glyph g-${s}`} viewBox="0 0 20 20" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {s === 'solid' && <circle cx="10" cy="10" r="9" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      <circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray={s === 'skipped' ? '2 2' : undefined} />
      {s === 'learning' && <path d="M10 4 A6 6 0 0 0 10 16 Z" fill="currentColor" />}
      {(s === 'got_it' || s === 'solid') && <circle cx="10" cy="10" r="6" fill="currentColor" />}
      {s === 'refresh' && <path d="M6.5 10 a3.5 3.5 0 1 1 1.2 2.6 M6.2 13.4 l1.4 -0.9 0.6 1.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
      {s === 'skipped' && <path d="M7.5 7.5 l3 2.5 -3 2.5 M11 7.5 l3 2.5 -3 2.5" fill="none" stroke="currentColor" strokeWidth="1.3" />}
    </svg>
  )
}

export function Dots({ topics }) {
  return (
    <span className="dots">
      {topics.map((t) => (
        <span key={t.id} className={t.due ? 'due' : ''} title={`${t.title}: ${STATUS[t.status]}${t.due ? ', cards due' : ''}`}>
          <Glyph status={t.status} title={`${t.title}: ${STATUS[t.status]}${t.due ? ', cards due' : ''}`} />
        </span>
      ))}
    </span>
  )
}

export const KIND = {
  explain: ['Explain', 'M4 5h12M4 10h12M4 15h8'],
  try: ['Try it', 'M5 4v12l10-6z'],
  question: ['Question', 'M7 7a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M10 15.5v.5'],
  make: ['Make', 'M4 16l2-6 8-6 2 2-6 8zM12 6l2 2'],
  calibration: ['Where you’re at', 'M4 15h3V9H4zM8.5 15h3V5h-3zM13 15h3v-4h-3z'],
  quiz: ['Quiz', 'M5 4h10v12H5zM7.5 8h5M7.5 11h5'],
  conversation: ['Conversation', 'M4 5h12v8H9l-3 3v-3H4z'],
}
export function KindIcon({ kind }) {
  return (
    <svg viewBox="0 0 20 20" className="kind-icon" aria-hidden="true">
      <path d={KIND[kind]?.[1] ?? KIND.explain[1]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export const parseViewBox = (svg) => {
  const m = /viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)/.exec(svg ?? '')
  return m ? m.slice(1, 5).map(Number) : [0, 0, 800, 500]
}

// Where a learner is in a lesson. Status words (Learning, Got it, ...) are for the home page only.
export const PLACE = { done: 'Done', here: 'You\u2019re here', next: 'Up next', later: 'Later', skipped: 'Skipped' }
export const tone = (name, dark) => (palette[name] ? (dark ? palette[name].fill : palette[name].text) : undefined)
export const tint = (name, pct = 16) => (palette[name] ? `color-mix(in srgb, ${palette[name].fill} ${pct}%, #fffdf9)` : undefined)

// Why Chiron isn't answering, in a few words. With Claude Code running in the background there is
// no terminal to send the learner to: it is either still starting, or the app shows what's wrong.
export const away = (tutor) =>
  tutor.claude?.mode === 'background'
    ? tutor.claude.problem
      ? 'Chiron isn’t available right now.'
      : 'Chiron is starting up.'
    : 'Chiron isn’t connected. Run npm run terminal in the project folder to connect it.'

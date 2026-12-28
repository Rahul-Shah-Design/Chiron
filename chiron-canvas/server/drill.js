// A quick drill: five questions on one idea, each answered with a tap or a few typed characters.
// Chiron writes every question, the spares and the one-line reasons before the first one appears.
// The app marks each answer itself, at once, and sends Chiron the results at the end.
//
// Five questions. If any are missed it keeps going until three in a row are right, up to ten in
// total. A missed question comes back two turns later as a new version. No timer, points or lives.

export const DRILL = { first: 5, in_a_row: 3, most: 10, comes_back_after: 2 }

const norm = (s) => String(s ?? '').toLowerCase().replace(/[\s.,;:!?'"’“”()-]+/g, ' ').trim()
const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

// What Chiron may send, checked before anything is shown. Returns a reason to refuse, or null.
export function checkDrill(d) {
  if (!d || !Array.isArray(d.questions)) return 'A drill slide needs drill: {about, questions, spares, options?}.'
  if (!d.about?.trim()) return 'drill.about: a few words naming what is being drilled, e.g. "Low and high gear".'
  const main = d.questions
  const spare = [...(d.spares ?? []), ...main.map((q) => q.again).filter(Boolean)]
  if (main.length !== DRILL.first) return `A drill has exactly ${DRILL.first} questions, plus spares. A single fact gets one question on a normal slide instead.`
  if (spare.length < DRILL.most - DRILL.first) return `Write at least ${DRILL.most - DRILL.first} more as spares or "again" versions, so a missed question can come back as a new version and the drill can run to ${DRILL.most}.`
  if (d.options && (d.options.length < 2 || d.options.length > 4)) return 'A sort drill has two to four options: the same big buttons on every question.'
  const all = [...main, ...spare]
  for (const q of all) {
    if (!q.situation?.trim() || !q.reason?.trim()) return 'Every drill question needs a situation and a one-line reason shown after they answer.'
    if (q.reason.split(/\s+/).length > 30) return `Keep each reason to one line: "${q.reason.slice(0, 40)}..."`
    if (d.options) {
      if (!d.options.includes(q.answer)) return `"${q.answer}" is not one of the options (${d.options.join(', ')}).`
      // The question must not hand over the answer: its name can't appear in the situation.
      if (norm(q.situation).includes(norm(q.answer))) return `This situation gives away its own answer ("${q.answer}"): "${q.situation.slice(0, 60)}"`
    } else if (q.choices) {
      if (q.choices.length < 2 || q.choices.length > 4 || !q.choices.includes(q.answer)) return 'A tapped question has two to four choices, and answer must be one of them.'
    } else if (!(q.accept?.length > 0)) return 'A typed drill question needs accept: every answer that counts as right. If the answers can\'t be listed, it is not a drill question.'
  }
  // With photos the words can repeat ("Which bird is this?"): then the pictures must differ.
  if (new Set(all.map((q) => norm(q.situation) + '|' + (q.photo?.file ?? q.photo ?? ''))).size !== all.length) return 'Two drill questions have the same situation. Each must be really different, not a rewording.'
  const answers = new Set(main.map((q) => norm(q.answer ?? q.accept?.[0])))
  if (answers.size < 2) return 'Every question has the same answer, so there is nothing to tell apart. That is not a drill.'
  return null
}

// The server's copy: the questions with their answers. None of this goes to the page.
export function makeDrill(d) {
  const strip = ({ again, ...q }, i, tag) => ({ ...q, id: `${tag}${i + 1}`, again: again ? { ...again, id: `${tag}${i + 1}b` } : null })
  const bank = { queue: d.questions.map((q, i) => strip(q, i, 'q')), spares: (d.spares ?? []).map((q, i) => strip(q, i, 's')), due: [], current: null }
  const state = { about: d.about.trim().slice(0, 60), options: d.options ?? null, asked: [], streak: 0, misses: 0, done: false, outcome: null, current: null }
  serve(state, bank)
  return { state, bank }
}
const forPage = (q, options) => ({ id: q.id, situation: q.situation, ...(q.photo ? { photo: q.photo } : {}), choices: options ? null : q.choices ? shuffle([...q.choices]) : null, typed: !options && !q.choices })
function serve(state, bank) {
  const turn = state.asked.length
  const i = bank.due.findIndex((x) => x.at <= turn)
  const q = i >= 0 ? bank.due.splice(i, 1)[0].q : (bank.queue.shift() ?? bank.due.shift()?.q ?? bank.spares.shift() ?? null)
  bank.current = q
  state.current = q ? forPage(q, state.options) : null
  return q
}

// Mark one answer. Returns what to tell the learner, and moves the drill on.
export function answerDrill(state, bank, given) {
  const q = bank.current
  if (!q || state.done) return null
  const right = q.accept ? q.accept.some((a) => norm(a) === norm(given)) : norm(given) === norm(q.answer)
  state.asked.push({ id: q.id, situation: q.situation, ...(q.photo ? { photo: q.photo } : {}), yours: String(given).slice(0, 200), right, answer: q.answer ?? q.accept[0], reason: q.reason })
  if (right) state.streak++
  else {
    state.streak = 0
    state.misses++
    const again = q.again ?? bank.spares.shift()
    if (again) bank.due.push({ at: state.asked.length - 1 + DRILL.comes_back_after, q: again }) // back two turns later, as a new version
  }
  const n = state.asked.length
  const end = n >= DRILL.first && state.misses === 0 ? 'all_right' : n >= DRILL.first && state.streak >= DRILL.in_a_row ? 'three_in_a_row' : n >= DRILL.most ? 'ten_without_three_in_a_row' : null
  if (end || !serve(state, bank)) finish(state, bank, end ?? 'ran_out_of_questions')
  return state.asked.at(-1)
}
export function finish(state, bank, outcome) {
  Object.assign(state, { done: true, outcome, current: null })
  bank.current = null
}

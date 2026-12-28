import fs from 'node:fs'
import { makeDrill, answerDrill, finish as finishDrill } from './drill.js'
import { page as recognizePageHtml } from './recognize.js'
import { groupOf } from './fading.js'
// The app's core: plain code, no model. Holds the courses, applies what the learner does
// and what Chiron's tools ask for, saves after every change, and tells the browser and
// the tutor about it. app.js wires it to HTTP and WebSockets. tools.js is Chiron's way in.

import { fsrs, createEmptyCard, Rating } from 'ts-fsrs'

const scheduler = fsrs()
const DONE = ['got_it', 'solid', 'skipped']
export const STATUSES = ['not_started', 'learning', 'got_it', 'solid', 'refresh', 'skipped']
export const KINDS = ['explain', 'try', 'question', 'make', 'calibration', 'quiz', 'conversation', 'card', 'drill', 'recognize']
export const DESIGNS = ['big_idea', 'side_by_side', 'steps', 'new_word', 'situation']

const now = () => new Date().toISOString()
// Today's date where the learner is (this computer's clock), as YYYY-MM-DD. CHIRON_TODAY overrides it for tests.
// The clock, in the learner's own time zone (this computer's). Tests move it with CHIRON_NOW, or
// with CHIRON_NOW_FILE (a file holding an ISO time), which can change while the app is running.
export const clock = () => {
  try {
    const t = process.env.CHIRON_NOW_FILE && fs.readFileSync(process.env.CHIRON_NOW_FILE, 'utf8').trim()
    if (t) return new Date(t)
  } catch {}
  return process.env.CHIRON_NOW ? new Date(process.env.CHIRON_NOW) : new Date()
}
const two = (n) => String(Math.trunc(Math.abs(n))).padStart(2, '0')
// "2026-12-24T17:45:03-05:00": local time with its offset, so there is nothing to convert.
export const localTime = (d = clock()) => {
  const off = -d.getTimezoneOffset()
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}${off < 0 ? '-' : '+'}${two(off / 60)}:${two(off % 60)}`
}
export const today = () => (/^\d{4}-\d\d-\d\d$/.test(process.env.CHIRON_TODAY ?? '') ? process.env.CHIRON_TODAY : localTime().slice(0, 10))
// How long ago, in plain words, so nobody has to subtract dates.
const ago = (iso) => {
  const mins = Math.max(0, Math.round((clock() - new Date(iso)) / 60000))
  return mins < 60 ? `${mins} min` : mins < 48 * 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${Math.round(mins / 1440)} days`
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'course'
const clip = (s, n) => (s == null ? s : String(s).slice(0, n))
const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  return list
}

export function createStudio(store, { log = () => {}, layout = 'stream' } = {}) {
  const slidesOnly = layout === 'slides' // one slide at a time, with its conversation on the slide
  const listeners = { state: new Set(), fly: new Set(), open: new Set(), retry: new Set(), note: new Set() }
  const checks = new Map() // typed answers in flashcard review that Chiron is looking at
  const events = [] // what the learner did, for the tutor
  let seq = 0
  let taken = 0 // last event handed over by get_learner_events
  let quiet = [] // small things (slider moves, edits) that ride along with the next real event
  const live = {} // "course/slide" -> interactive state as last reported by the browser
  const commands = new Map() // pending move_control calls
  let sendToBrowser = () => false // set by app.js
  const tutor = { connected: false, thinking: null, status: null, deliver: null, claude: { mode: 'terminal' } }
  const viewing = { course: null, slide: null, tab: null }

  store.app.settings ??= {}
  store.app.settings.voice ??= { style: 'lively', energy: 5, humor: 4, detail: 2 }
  const changed = () => listeners.state.forEach((f) => f())
  const course = (id) => store.courses.get(id)
  const need = (id) => {
    const c = course(id)
    if (!c) throw new Error(`No course "${id}". Courses: ${[...store.courses.keys()].join(', ') || 'none yet'}.`)
    return c
  }
  const findSlide = (c, id) => c.deck.slides.find((s) => s.id === id)
  const dueCards = (c) => c.cards.filter((k) => new Date(k.fsrs.due) <= clock())
  const asCard = (f) => ({ ...f, due: new Date(f.due), last_review: f.last_review ? new Date(f.last_review) : undefined })
  const plain = (x) => JSON.parse(JSON.stringify(x))
  // The stream: slides the learner has brought in with Next. A slide Chiron has made but the learner
  // has not asked for yet has shown === false and stays out of sight.
  const shownSlides = (c) => c.deck.slides.filter((x) => x.shown !== false)
  const shown = (c, id) => (id ? (shownSlides(c).find((x) => x.id === id) ?? null) : null)
  // Where the lesson is. In the stream that is always the newest slide. In slides only the learner can
  // go back to an earlier slide and ask for something there, so the lesson's place is kept by name:
  // deck.live is the slide the lesson is on, deck.back_to is the slide it left for a side trip, and
  // deck.at is the slide the learner last did something on (where a new slide goes).
  // A course saved before this has none of the three, and reads as before: the last slide.
  const tail = (c) => (slidesOnly && shown(c, c.deck.live)) || (shownSlides(c).at(-1) ?? null)
  const backTo = (c) => (slidesOnly && c.deck.back_to !== tail(c)?.id && shown(c, c.deck.back_to)) || null
  const isOpen = (c, s) => !!s && (s.id === tail(c)?.id || s.id === backTo(c)?.id) // the learner can still answer here
  const standingOn = (c) => (slidesOnly && shown(c, c.deck.at)) || tail(c)
  const stand = (c, id) => {
    if (slidesOnly && id && shown(c, id)) c.deck.at = id
  }
  // Slides Chiron has made that wait for Next: where each one sits, and nothing about what is on it.
  const waitingSlides = (c) =>
    c.deck.slides.flatMap((x, i, all) => {
      if (x.shown !== false) return []
      const before = all.slice(0, i).findLast((y) => y.shown !== false)
      return [{ after: before?.id ?? null, topic: x.topic ?? null }]
    })
  // What every event tells Chiron about where the learner is (slides only).
  function whereNow(c) {
    if (!slidesOnly || !tail(c)) return {}
    const on = standingOn(c)
    const lesson = tail(c)
    const back = backTo(c)
    const brief = (s) => ({ slide: s.id, name: s.name ?? s.title ?? null, topic: s.topic ?? null })
    return {
      where: {
        learner_is_on: brief(on),
        lesson_is_on: brief(lesson),
        ...(on.id !== lesson.id && on.id !== back?.id ? { learner_went_back: true } : {}),
        ...(back ? { side_trip: { left_the_lesson_at: brief(back), how: 'The learner went back for something and the lesson is waiting on that slide. When this side trip has nothing more to show, their Next button takes them back there by itself. Do not move the lesson on from here, and do not re-teach what is waiting.' } } : {}),
        ...(waitingSlides(c).length ? { slides_waiting_for_next: waitingSlides(c).map((w) => ({ after: w.after, topic: w.topic })) } : {}),
      },
    }
  }
  const isPage = (x) => x.kind === 'quiz' || x.kind === 'calibration'

  // ---------- the tutor ----------

  function emit(kind, courseId, payload = {}, { think = true } = {}) {
    // Two times with every event, in the learner's own time zone: now, and their last action in
    // this course (an answer, a message, Next or a review; not just having the page open).
    const last = courseId ? (store.courses.get(courseId)?.meta.last_action ?? null) : null
    const cw = courseId ? store.courses.get(courseId) : null
    const e = { n: ++seq, at: now(), today: today(), now: localTime(), last_action: last, ...(last ? { time_since_last_action: ago(last) } : {}), kind, course: courseId, ...payload, ...(cw ? whereNow(cw) : {}) }
    if (quiet.length) {
      e.since_last = quiet
      quiet = []
    }
    events.push(e)
    if (events.length > 100) events.shift()
    if (think) tutor.thinking = { since: Date.now(), scope: courseId ?? 'home', n: e.n }
    send(e)
    changed()
    return e
  }
  function send(e, extra = {}) {
    if (!tutor.connected || !tutor.deliver) return
    const { sent, ...out } = e
    tutor.deliver({ ...out, ...extra })
    e.sent = true
  }
  const heard = (scope) => {
    if (tutor.thinking && (!scope || tutor.thinking.scope === scope)) tutor.thinking = null
    tutor.status = null
  }

  // ---------- what the browser sees ----------

  function courseSummary(c) {
    const due = dueCards(c)
    return {
      id: c.meta.id,
      title: c.meta.title,
      goal: c.meta.goal,
      path: c.meta.path ?? null,
      ended: !!c.meta.ended,
      opened: c.meta.opened,
      topics: c.meta.topics.map((t) => ({ ...t, due: due.some((k) => k.topic === t.id) })),
      takeaway: { title: c.meta.takeaway.title, pages: c.meta.takeaway.pages.length },
      // What's fading: each idea with its group only. Never a number or a percentage.
      ideas: (c.meta.ideas ?? []).map((i) => ({ id: i.id, name: i.name, topic: i.topic, group: groupOf(i, c.cards, clock()) })).filter((i) => i.group),
      slides: c.deck.slides.length,
      due: due.length,
      next: tail(c)?.title ?? tail(c)?.name ?? null,
      // Enough of every card for review and practice to work with the tutor closed. The dates under
      // each rating come from the FSRS library, never from the page.
      cards: c.cards.map((k) => {
        const t = clock()
        const when = (r) => plain(scheduler.next(asCard(k.fsrs), t, r).card.due)
        return { id: k.id, topic: k.topic, front: k.front, back: k.back, due: k.fsrs.due, source_slide: k.source_slide ?? null, next: { again: when(Rating.Again), hard: when(Rating.Hard), good: when(Rating.Good), easy: when(Rating.Easy) } }
      }),
    }
  }
  function entryDone(e) {
    if (e.known) return true
    const c = e.course && course(e.course)
    return !!c && (c.meta.ended || (c.meta.topics.length > 0 && c.meta.topics.every((t) => DONE.includes(t.status))))
  }
  function home() {
    const all = [...store.courses.values()]
    return {
      courses: all.map(courseSummary),
      paths: store.app.paths.map((p) => ({
        ...p,
        entries: p.entries.map((e) => ({
          ...e,
          done: entryDone(e),
          ready: !entryDone(e) && e.needs.every((n) => entryDone(p.entries.find((x) => x.id === n) ?? { known: true })),
        })),
      })),
      last_course: store.app.last_course,
      settings: store.app.settings,
      // Only the conversation since the last request, so an old offer never lingers under the box.
      draft: store.app.home_draft ?? null, // words to put back in the box: a course they asked for that never got going
      due: all.flatMap((c) => dueCards(c).map((k) => ({ course: c.meta.id, id: k.id }))),
    }
  }
  function forBrowser(courseId) {
    const c = courseId && course(courseId)
    return {
      layout,
      home: home(),
      tutor: { connected: tutor.connected, thinking: tutor.thinking, status: tutor.status, claude: tutor.claude },
      course: c && {
        ...c.meta,
        notes: undefined, // Chiron's notes never go to the page
        review_unsent: undefined,
        slides: shownSlides(c).map(forPage),
        waiting_slides: c.deck.slides.length - shownSlides(c).length,
        // Slides only: where the lesson is, where it was left, and where a waiting slide will open.
        live: tail(c)?.id ?? null,
        back_to: backTo(c)?.id ?? null,
        next_from: c.meta.want_next ? (shown(c, c.meta.next_from)?.id ?? tail(c)?.id ?? null) : null,
        waiting: waitingSlides(c),
        pins: c.deck.pins,
        cards: c.cards,
        chat: c.chat,
        topics: courseSummary(c).topics,
      },
    }
  }

  // ---------- courses, maps, paths ----------

  // A course opened the moment they asked, before anything is planned. It has their words, no
  // topics, and is thrown away if they leave before answering anything.
  function startCourse(text, extra = {}) {
    let id = slug(text.split(/\s+/).slice(0, 6).join(' ')) || 'course'
    while (course(id)) id += '-2'
    const c = store.addCourse({ id, title: clip(text, 60), goal: null, created: now(), opened: now(), topics: [], current_topic: null, takeaway: { title: null, pages: [] }, notes: '', path: null, review_unsent: [], provisional: true, asked: text, want_next: true, ...extra })
    store.app.last_course = id
    store.saveApp()
    listeners.open.forEach((f) => f({ course: id }))
    return c
  }
  const engaged = (c) => c.chat.filter((m) => m.from === 'learner').length > 1 || c.chat.some((m) => m.picked) || c.deck.slides.some((s) => s.questions?.some((q) => q.attempts.length) || s.card?.back || s.cardset?.cards.some((k) => k.back) || s.drill?.asked?.length || s.quiz?.answers?.length)
  // They left a course before answering anything: don't keep it. Their words go back in the home box
  // if Chiron never got to reply.
  function dropUnstarted(exceptId) {
    for (const c of [...store.courses.values()]) {
      if (!c.meta.provisional || c.meta.id === exceptId || engaged(c)) continue
      if (!c.chat.some((m) => m.from === 'chiron') && !c.deck.slides.length) store.app.home_draft = c.meta.asked ?? null
      for (const p of store.app.paths) for (const e of p.entries) if (e.course === c.meta.id) delete e.course
      if (store.app.last_course === c.meta.id) store.app.last_course = null
      store.removeCourse(c.meta.id)
      log(`dropped the unstarted course ${c.meta.id}`)
    }
    store.saveApp()
  }
  // Planning a course that is already open: its id and everything in it stay.
  function planCourse(c, { title, goal, topics, takeaway_title, level }) {
    if (title) c.meta.title = clip(title, 80)
    if (goal) c.meta.goal = clip(goal, 300)
    if (takeaway_title) c.meta.takeaway.title = clip(takeaway_title, 80)
    if (level) c.meta.level = level
    if (topics?.length) {
      // Topics already learned keep their status. Only what is still ahead is replaced.
      const kept = c.meta.topics.filter((t) => !['not_started'].includes(t.status) || c.deck.slides.some((s) => s.topic === t.id))
      const fresh = topics.map((t) => ({ id: slug(t.id ?? t.title), title: clip(t.title ?? t.id, 60), status: 'not_started' })).filter((t) => !kept.some((k) => k.id === t.id))
      c.meta.topics = [...kept, ...fresh]
      if (!c.meta.current_topic || !c.meta.topics.some((t) => t.id === c.meta.current_topic)) c.meta.current_topic = c.meta.topics[0]?.id ?? null
      // Slides shown before there were topics (the starting questions) belong to the first one.
      for (const s of c.deck.slides) if (!s.topic) s.topic = c.meta.topics[0]?.id ?? null
      if (c.deck.slides.some((s) => s.shown !== false) && c.meta.topics[0]?.status === 'not_started') c.meta.topics[0].status = 'learning'
      for (const s of c.deck.drafts) if (!s.topic) s.topic = c.meta.topics[0]?.id ?? null
      store.save(c.meta.id, 'deck')
    }
    delete c.meta.provisional
    store.save(c.meta.id, 'meta')
    changed()
    return c
  }

  function createCourse({ title, goal, topics = [], takeaway_title, path, entry }) {
    let id = slug(title)
    while (course(id)) id += '-2'
    const c = store.addCourse({
      id,
      title: clip(title, 80),
      goal: clip(goal, 300) ?? null,
      created: now(),
      opened: now(),
      topics: topics.map((t) => ({ id: slug(t.id ?? t.title), title: clip(t.title ?? t.id, 60), status: 'not_started' })),
      current_topic: null,
      takeaway: { title: clip(takeaway_title, 80) ?? null, pages: [] },
      notes: '',
      path: path ?? null,
      review_unsent: [],
    })
    c.meta.current_topic = c.meta.topics[0]?.id ?? null
    if (path) {
      const p = store.app.paths.find((x) => x.id === path)
      const e = p?.entries.find((x) => x.id === entry)
      if (e) e.course = id
    }
    store.app.last_course = id
    store.save(id, 'meta')
    store.saveApp()
    listeners.open.forEach((f) => f({ course: id }))
    changed()
    return c
  }

  function updateMap(c, a) {
    const held = []
    for (const t of a.topics ?? []) {
      const id = slug(t.id)
      const old = c.meta.topics.find((x) => x.id === id)
      let status = t.status
      if (old && status === 'solid' && old.status !== 'solid') {
        // Solid takes at least a day: only on a later calendar day than the one the topic reached got_it.
        // A topic saved as got_it before this rule has no date, and is left free to move.
        const sameDay = old.status === 'got_it' ? old.got_it_on === today() : true
        if (sameDay) {
          status = 'got_it'
          held.push(id)
        }
      }
      if (old && status === 'got_it' && old.status !== 'got_it') old.got_it_on = today()
      if (old) Object.assign(old, { ...(t.title ? { title: clip(t.title, 60) } : {}), ...(status ? { status } : {}), ...(t.next_step !== undefined ? { next_step: clip(t.next_step, 60) || undefined } : {}) })
      else c.meta.topics.push({ id, title: clip(t.title ?? t.id, 60), status: t.status === 'solid' ? 'got_it' : (t.status ?? 'not_started'), ...(['got_it', 'solid'].includes(t.status) ? { got_it_on: today() } : {}) })
    }
    if (a.remove_topics?.length) c.meta.topics = c.meta.topics.filter((t) => !a.remove_topics.includes(t.id))
    if (a.current_topic && c.meta.topics.some((t) => t.id === a.current_topic)) c.meta.current_topic = a.current_topic
    if (a.title) c.meta.title = clip(a.title, 80)
    if (a.project_title !== undefined) c.meta.takeaway.title = clip(a.project_title, 80) || null
    if (typeof a.ended === 'boolean') c.meta.ended = a.ended
    if (!c.meta.current_topic) c.meta.current_topic = c.meta.topics[0]?.id ?? null
    store.save(c.meta.id, 'meta')
    changed()
    return { held }
  }

  function createPath({ title, goal, courses }) {
    let id = slug(title)
    while (store.app.paths.some((p) => p.id === id)) id += '-2'
    const entries = courses.map((e) => ({
      id: slug(e.id ?? e.title),
      title: clip(e.title, 80),
      summary: clip(e.summary, 300) ?? '',
      needs: (e.needs ?? []).map(slug),
      known: false,
      course: null,
    }))
    store.app.paths.push({ id, title: clip(title, 80), goal: clip(goal, 300) ?? null, created: now(), entries })
    store.app.home_draft = null
    store.saveApp()
    for (const c of store.courses.values()) if (c.meta.provisional && !c.meta.path) c.meta.became_path = id // the request became a path: the page it opened is dropped when they leave it
    listeners.open.forEach((f) => f({ path: id }))
    changed()
    return id
  }

  // The learner edits a path. No model involved.
  function editPath(pathId, op) {
    const p = store.app.paths.find((x) => x.id === pathId)
    if (!p) return
    const i = p.entries.findIndex((e) => e.id === op.entry)
    if (op.op === 'add' && op.title?.trim()) {
      let id = slug(op.title)
      while (p.entries.some((e) => e.id === id)) id += '-2'
      p.entries.push({ id, title: clip(op.title.trim(), 80), summary: '', needs: [], known: false, course: null })
    } else if (op.op === 'add_course' && course(op.course) && !p.entries.some((e) => e.course === op.course)) {
      const c = course(op.course)
      p.entries.push({ id: slug(c.meta.id), title: c.meta.title, summary: c.meta.goal ?? '', needs: [], known: false, course: c.meta.id })
      c.meta.path = p.id
      store.save(c.meta.id, 'meta')
    } else if (op.op === 'rename_path' && op.title?.trim()) p.title = clip(op.title.trim(), 80)
    else if (i < 0) return
    else if (op.op === 'remove') {
      p.entries.splice(i, 1)
      for (const e of p.entries) e.needs = e.needs.filter((n) => n !== op.entry)
    } else if (op.op === 'rename' && op.title?.trim()) p.entries[i].title = clip(op.title.trim(), 80)
    else if (op.op === 'known') p.entries[i].known = !!op.known
    else if (op.op === 'move') {
      const j = i + (op.by < 0 ? -1 : 1)
      if (p.entries[j]) [p.entries[i], p.entries[j]] = [p.entries[j], p.entries[i]]
    } else if (op.op === 'needs') {
      p.entries[i].needs = (op.needs ?? []).filter((n) => n !== op.entry && p.entries.some((e) => e.id === n))
    }
    quiet.push({ kind: 'path_edited', path: pathId, op: op.op, entry: op.entry })
    store.saveApp()
    changed()
  }

  // ---------- slides ----------

  // type: text (typed), choice, number, order (put in order), point (tap the spot on the picture).
  // correct / answer / target / the right order, and any prepared feedback, never leave the server.
  function makeQuestion(q, i) {
    const type = q.type ?? (q.choices?.length ? 'choice' : q.items?.length ? 'order' : q.target ? 'point' : q.answer != null ? 'number' : 'text')
    const items = type === 'order' ? (q.items ?? []).map((x) => clip(x, 120)) : null
    let shown = items && shuffle([...items])
    if (items?.length > 1) while (shown.join('|') === items.join('|')) shuffle(shown)
    return {
      id: q.id ?? `q${i + 1}`,
      type,
      prompt: clip(q.prompt, 600),
      label: clip(q.label, 40) ?? null,
      // The app shuffles the choices, so their order never depends on the model.
      choices: type === 'choice' ? shuffle((q.choices ?? []).map((x) => clip(x, 200))) : null,
      items: shown,
      free_text: type === 'text' ? true : type === 'choice' ? (q.free_text ?? false) : false,
      confidence: !!q.confidence,
      visual: q.visual ?? null,
      level: q.level ?? undefined,
      attempts: [],
      open: true,
      key: {
        correct: type === 'choice' ? (clip(q.correct, 200) ?? null) : null,
        answer: type === 'number' ? (q.answer ?? null) : null,
        tolerance: q.tolerance ?? 0,
        order: items,
        target: type === 'point' ? (q.target ?? null) : null,
        feedback: q.feedback ?? null,
      },
    }
  }
  // true, false, or null when the app can't tell (typed answers, or no key given).
  function check(q, a) {
    if (!a || a.skipped) return null
    const k = q.key ?? {}
    if (q.type === 'choice' && k.correct != null) return a.choice === k.correct
    if (q.type === 'number' && k.answer != null) {
      const v = parseFloat(String(a.text).replace(',', '.'))
      return Number.isFinite(v) && Math.abs(v - k.answer) <= (k.tolerance ?? 0) + 1e-9
    }
    if (q.type === 'order' && k.order) return (a.order ?? []).join('|') === k.order.join('|')
    if (q.type === 'point' && k.target) return !!a.point && Math.hypot(a.point.x - k.target.x, a.point.y - k.target.y) <= (k.target.r ?? 40)
    return null
  }
  const prepared = (q, a, ok) => q.key?.feedback?.[a.choice] ?? (ok ? q.key?.feedback?.right : q.key?.feedback?.wrong) ?? null
  // What the page may see of a slide: no keys, no prepared feedback, no quiz bank.
  const forPage = (sl) => ({
    ...sl,
    queue_for: undefined,
    history: undefined, // earlier versions of an edited slide are kept on disk, not sent
    drill_bank: undefined, // a drill's answers stay here on the server
    // The recognition game's deck holds its answers, so only its frame gets it (see recognizePage).
    recognize: sl.recognize ? { title: sl.recognize.deck.title, reported: sl.recognize.reported, done: sl.recognize.done } : undefined,
    pending: sl.pending ? { text: sl.pending.text } : undefined,
    // A finished quiz shows which ones the app could check, on its own page. The key itself never leaves.
    questions: sl.questions.map(({ key, ...q }) => (sl.quiz?.done && !sl.quiz.skipped && q.attempts.length ? { ...q, result: { true: 'right', false: 'wrong' }[check({ ...q, key }, q.attempts.at(-1))] ?? null } : q)),
    ...(sl.quiz ? { quiz: { ...sl.quiz, bank: undefined } } : {}),
  })

  // A slide joins the stream only when the learner clicks Next. The two exceptions are both the
  // learner's own doing: the very first slide of a course, and a slide they already clicked Next for.
  // Where a new slide goes. Stream: the end. Slides only: straight after the slide it follows, which
  // is the one Chiron names (after), else the one the learner clicked Next on and is waiting at, else
  // the one they last did something on. It lands past any slides already waiting there, so several
  // made in a row keep their order. A slide for a different topic than the one it follows joins the
  // end of its own topic instead, so each topic's slides stay together.
  function placeFor(c, slide, after) {
    if (!slidesOnly) return { index: c.deck.slides.length, follows: null }
    const all = c.deck.slides
    let follows = after ?? (c.meta.want_next ? shown(c, c.meta.next_from) : null) ?? standingOn(c)
    if (follows && !after && slide.topic && follows.topic && follows.topic !== slide.topic) {
      follows = all.findLast((x) => x.topic === slide.topic) ?? all.at(-1)
    }
    let i = follows ? all.indexOf(follows) + 1 : all.length
    while (all[i] && all[i].shown === false) i++
    return { index: i, follows: follows ?? null }
  }
  function addToTimeline(c, slide, after) {
    slide.created = now()
    slide.shown = false
    const first = !tail(c)
    const { index, follows } = placeFor(c, slide, after)
    c.deck.slides.splice(index, 0, slide)
    // Before a course is planned they are still answering the starting questions: each lands by itself.
    if (first || c.meta.want_next || c.meta.provisional) reveal(c, slide)
    store.save(c.meta.id, 'deck')
    return follows
  }
  // `from` is the slide the learner clicked Next on, when a click is what brought this slide in.
  function reveal(c, slide, from = null) {
    const was = tail(c)
    const back = backTo(c)
    slide.shown = true
    slide.shown_at = now()
    if (slidesOnly) {
      if (was && was.id !== slide.id) {
        const before = c.deck.slides.slice(0, c.deck.slides.indexOf(slide)).findLast((x) => x.shown !== false)
        // They carried on from the slide the lesson was left on: the side trip is over.
        if (from && back && from.id === back.id) delete c.deck.back_to
        // The lesson moves somewhere other than straight on from where it was, or leaves a question
        // there that they never got to answer or skip: remember where it was, so they can go back.
        else if (!back && (from ? from.id !== was.id : before?.id !== was.id || (!was.quiz && was.questions.some((q) => q.open && !q.attempts.length)))) c.deck.back_to = was.id
      }
      c.deck.live = slide.id
      c.deck.at = slide.id
      if (c.deck.back_to === slide.id) delete c.deck.back_to
    }
    delete c.meta.next_from
    // Is Chiron waiting for an answer here? It decides which button is the main one: Skip or Next.
    slide.awaiting = !slide.quiz && !slide.drill && !slide.recognize && (slide.questions.some((q) => q.open) || (!!slide.card && !slide.card.added) || !!slide.cardset)
    // The next starting page is the reply to the one before it.
    if (slide.kind === 'calibration') for (const x of c.deck.slides) if (x.kind === 'calibration' && x !== slide && x.quiz?.done) x.replied = true
    c.meta.want_next = false
    const topic = c.meta.topics.find((t) => t.id === slide.topic)
    if (topic) {
      // A side trip into an earlier topic doesn't move the course's place.
      if (!backTo(c)) c.meta.current_topic = topic.id
      if (topic.status === 'not_started') topic.status = 'learning'
    }
    store.save(c.meta.id, 'meta')
    store.save(c.meta.id, 'deck')
  }

  // Speaking practice: pace and long pauses, worked out from word timings. Words and times only.
  function speechStats(sp) {
    const words = sp.words.filter((w) => w && typeof w.text === 'string' && Number.isFinite(w.start) && Number.isFinite(w.end)).slice(0, 2000)
    if (words.length < 3) return {}
    const seconds = Math.max(1, words.at(-1).end - words[0].start)
    const pauses = []
    for (let i = 1; i < words.length; i++) {
      const gap = words[i].start - words[i - 1].end
      if (gap >= 1.5) pauses.push({ after: words[i - 1].text.trim(), before: words[i].text.trim(), seconds: Math.round(gap * 10) / 10 })
    }
    return {
      speaking_practice: {
        seconds: Math.round(seconds),
        words: words.length,
        words_per_minute: Math.round((words.length / seconds) * 60),
        long_pauses: pauses.slice(0, 12),
        note: 'Pace: about 130 to 160 words a minute is a comfortable speaking pace. A pause of 1.5 seconds or more is listed. Comment on pace and pauses only if one of them is the thing most worth fixing.',
      },
    }
  }

  // ----- ideas: what the home page's "what's fading" is built from -----
  const ideaOf = (c, id) => (c.meta.ideas ?? []).find((i) => i.id === id)
  // They got it right without help: it is Fresh again.
  function ideaRight(c, id) {
    const i = id && ideaOf(c, id)
    if (!i) return
    i.last_right = localTime()
    store.save(c.meta.id, 'meta')
  }
  // Chiron saves ideas with its notes. Statuses already saved are only changed by what Chiron sends.
  function saveIdeas(c, list) {
    c.meta.ideas ??= []
    const held = []
    for (const x of list) {
      const id = String(x.id ?? x.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
      if (!id) continue
      let i = ideaOf(c, id)
      if (!i) c.meta.ideas.push((i = { id, name: clip(x.name ?? id, 80), topic: x.topic ?? c.meta.current_topic ?? null, status: 'learning', last_right: null, cards: [] }))
      if (x.name) i.name = clip(x.name, 80)
      if (x.topic) i.topic = x.topic
      if (STATUSES.includes(x.status) && x.status !== i.status) {
        // Solid takes at least a day, for an idea as for a topic.
        if (x.status === 'solid' && !(i.status === 'got_it' && i.got_it_on && i.got_it_on !== today())) {
          held.push(i.name)
          if (i.status !== 'got_it') Object.assign(i, { status: 'got_it', got_it_on: today() })
        } else {
          if (x.status === 'got_it') i.got_it_on = today()
          i.status = x.status
        }
      }
      if (x.last_right) i.last_right = x.last_right === 'now' ? localTime() : (isNaN(new Date(x.last_right)) ? i.last_right : x.last_right)
      if (Array.isArray(x.cards)) i.cards = [...new Set([...i.cards, ...x.cards.filter((k) => c.cards.some((y) => y.id === k))])]
    }
    store.save(c.meta.id, 'meta')
    return { held }
  }

  function makeSlide(c, a) {
    if (a.idea && c.meta && !ideaOf(c, a.idea)) throw new Error(`No idea "${a.idea}" is saved for this course. Save it first with save_notes ideas.`)
    const id = `s${++c.deck.n}`
    const page = isPage(a)
    const questions = page ? [makeQuestion(a.questions[0], 0)] : (a.questions ?? []).map(makeQuestion)
    return {
      id,
      topic: a.topic,
      kind: a.kind,
      ...(a.idea ? { idea: a.idea } : {}),
      ...(a.speaking ? { speaking: true } : {}), // speaking practice: spoken answers carry word timings
      name: clip(a.name ?? (a.kind === 'card' ? 'Your card' : a.kind === 'quiz' ? 'Quiz' : a.kind === 'drill' ? 'Quick drill' : a.kind === 'recognize' ? (a.recognize?.title ?? 'Recognize') : a.title), 22) ?? null, // shown in the slide list under its topic
      label: clip(a.label, 40) ?? null,
      title: clip(a.title, 100) ?? null,
      ...(a.kind === 'calibration' && a.opening ? { opening: true } : {}), // "Before we start": the one open question; the rest are "Where you're at"
      wide: !!a.wide,
      text: clip(a.text, 1200) ?? null,
      visual: a.visual ?? null,
      design: a.design ?? null, // one of the five text designs; the app draws it
      questions,
      thread: [],
      hides_cards: a.hides_cards ?? [],
      pointer: null,
      created: now(),
      // A quiz keeps its whole bank here on the server, with an easier and a harder version of each
      // question. The page gets one question at a time, picked from how the last one went.
      ...(page ? { quiz: { index: 0, answers: {}, done: false, skipped: false, total: a.questions.length, bank: a.questions } } : {}),
      // A flashcard the learner writes in the stream. The back is always their words.
      ...(a.kind === 'card' && a.cards ? { cardset: { cards: a.cards.map((k, i) => ({ id: `c${i + 1}`, front: clip(k.front, 400), back: '', tries: 0, state: 'open', note: null, added: null })) } } : {}),
      ...(a.kind === 'card' && !a.cards ? { card: { front: clip(a.card_front, 400) ?? '', back: '', tries: 0, added: null, own: !!a.own, about: a.card_about ?? null,  } } : {}),
      ...(a.kind === 'drill' ? (({ state, bank }) => ({ drill: state, drill_bank: bank }))(makeDrill(a.drill)) : {}),
      ...(a.kind === 'recognize' ? { recognize: { deck: a.recognize, state: null, reported: false, done: false, results: null } } : {}),
      ...(a.queue_for ? { queue_for: a.queue_for } : {}),
    }
  }

  function showSlide(c, a) {
    let slide
    if (a.from_draft) {
      const i = c.deck.drafts.findIndex((d) => d.id === a.from_draft)
      if (i < 0) throw new Error(`No draft "${a.from_draft}". Drafts: ${c.deck.drafts.map((d) => d.id).join(', ') || 'none'}.`)
      slide = c.deck.drafts.splice(i, 1)[0]
      const after = slide.queue_for?.after
      if (after) c.deck.drafts = c.deck.drafts.filter((d) => d.queue_for?.after !== after)
      // The tutor can change a draft on the way out.
      const over = makeSlide({ deck: { n: 0 } }, { ...slide, ...a, kind: a.kind ?? slide.kind, topic: a.topic ?? slide.topic })
      for (const k of ['kind', 'name', 'label', 'title', 'text', 'visual', 'design', 'wide', 'hides_cards']) if (a[k] !== undefined) slide[k] = over[k]
      if (a.questions) slide.questions = over.questions
      delete slide.queue_for
    } else {
      slide = makeSlide(c, a)
    }
    if (a.clear_queue) c.deck.drafts = []
    if (a.drop_drafts?.length) c.deck.drafts = c.deck.drafts.filter((d) => !a.drop_drafts.includes(d.id))
    if (a.draft) {
      c.deck.drafts.push(slide)
      store.save(c.meta.id, 'deck')
      return { slide, draft: true }
    }
    const follows = addToTimeline(c, slide, a.after ? findSlide(c, a.after) : null)
    heard(c.meta.id)
    changed()
    return { slide, draft: false, shown: slide.shown, follows }
  }

  // A typed message that might be an answer waits on the slide until Chiron says which it was.
  // respond means "that was their answer" (or their card): it is recorded. say means it was not.
  function commitPending(c, slide) {
    const p = slide.pending
    if (!p) return
    delete slide.pending
    const m = c.chat.find((x) => x.id === p.msg)
    if (m) m.kind = 'answer'
    if (slide.card) return
    const q = slide.questions.find((x) => x.open)
    if (!q) return
    q.attempts.push({ skipped: false, choice_index: null, choice: null, text: p.text, confidence: null, at: now() })
    q.open = false
  }
  function dropPending(c) {
    const s = [tail(c), backTo(c)].find((x) => x?.pending)
    if (!s?.pending) return
    if (s.card) Object.assign(s.card, { back: s.pending.prev ?? '', tries: Math.max(0, s.card.tries - 1) })
    delete s.pending
    store.save(c.meta.id, 'deck')
  }

  function respond(c, slide, { text, retry, verdict, making_next, picture, expects_answer, offers, split, cards }) {
    c.meta.talk_at = { slide: slide.id, bubble: false }
    c.chat.push({ id: `m${++seq}`, from: 'chiron', kind: 'feedback', slide: slide.id, text: clip(text, 1500), at: now(), ...(picture ? { picture } : {}), ...(offers?.length ? { offers: offers.slice(0, 6).map((o) => ({ id: String(o.id).slice(0, 30), label: String(o.label).slice(0, 40) })) } : {}) })
    if (slide.cardset && cards?.length) {
      // One reply for the whole set. A card that is right is added as written; one that needs a fix
      // comes back with their words still in its box and a short note.
      const made = []
      for (const v of cards) {
        const k = slide.cardset.cards.find((x) => x.id === v.id)
        if (!k || k.state !== 'sent') continue
        if (v.split?.length) {
          for (const x of v.split) made.push(api.addCard(c, { front: x.front, back: x.back, topic: slide.topic, source_slide: slide.id }))
          Object.assign(k, { state: 'added', split: v.split.map((x) => ({ front: clip(x.front, 400), back: clip(x.back, 400) })), note: null })
        } else if (v.verdict === 'right') {
          const card = api.addCard(c, { front: k.front, back: k.back, topic: slide.topic, source_slide: slide.id })
          made.push(card)
          Object.assign(k, { state: 'added', added: card.id, note: null })
        } else Object.assign(k, { state: 'fix', note: clip(v.note, 200) ?? 'Not quite. Have another look.' })
      }
      const i = slide.idea && ideaOf(c, slide.idea)
      if (i) i.cards = [...new Set([...i.cards, ...made.map((x) => x.id)])]
      const open = slide.cardset.cards.some((k) => k.state === 'fix')
      verdict = open ? 'not_yet' : 'right'
      expects_answer = open
      making_next = false
    }
    if (slide.card && !slide.card.added && split?.length) {
      // They wrote more than one point and chose to split it: one small card for each, in their words.
      const made = split.map((x) => api.addCard(c, { front: x.front, back: x.back, topic: slide.topic, source_slide: slide.card.about ?? slide.id }))
      slide.card.added = made[0].id
      slide.card.split = split.map((x) => ({ front: clip(x.front, 400), back: clip(x.back, 400) }))
      verdict = 'right'
    } else if (slide.card && !slide.card.added && verdict === 'right' && slide.card.back.trim()) {
      // Right: the card goes into the panel by itself, in the learner's words.
      const k = api.addCard(c, { front: slide.card.front, back: slide.card.back, topic: slide.topic, source_slide: slide.card.about ?? slide.id })
      slide.card.added = k.id
    }
    if (slide.card?.added && slide.idea) {
      const i = ideaOf(c, slide.idea)
      const ids = c.cards.filter((k) => k.id === slide.card.added || (slide.card.split && k.source_slide === (slide.card.about ?? slide.id))).map((k) => k.id)
      if (i) i.cards = [...new Set([...i.cards, ...ids])]
    }
    // Right on the first try, with no help: the idea is Fresh again.
    if (verdict === 'right' && !slide.card && !slide.had_help && slide.questions.every((q) => q.attempts.length <= 1)) ideaRight(c, slide.idea)
    if (retry || (verdict && verdict !== 'right')) slide.had_help = true
    if (slide.card) making_next = false
    // Chiron marks each reply. Without a mark: a second try or an unfinished card is waiting, anything else is not.
    slide.awaiting = slide.card?.added ? false : (expects_answer ?? (retry ? true : slide.card ? true : false))
    if (slide.awaiting) making_next = false
    slide.verdict = verdict ?? slide.verdict ?? null
    if (verdict && !retry) c.meta.streak = verdict === 'right' ? (c.meta.streak ?? 0) + 1 : 0
    slide.replied = true // the Next button may appear now
    if (retry) for (const q of slide.questions) if (retry === true || retry.includes(q.id)) q.open = true
    store.save(c.meta.id, 'deck')
    store.save(c.meta.id, 'chat')
    heard(c.meta.id)
    // Unless Chiron says otherwise, the next slide is on its way: the Next button shows it is being made.
    // The next slide is on its way only if none is waiting already.
    if (!retry && making_next !== false && !c.deck.slides.some((x) => x.shown === false)) tutor.thinking = { since: Date.now(), scope: c.meta.id, making: true }
    changed()
  }

  // ---------- what the learner does (messages from the browser) ----------

  const answerOut = (q) => {
    const a = q.attempts.at(-1)
    const ok = check(q, a)
    return {
      question: q.id,
      prompt: q.prompt,
      ...(q.level ? { level: q.level } : {}),
      ...(a.not_sure ? { not_sure: true } : a.skipped ? { skipped: true } : { choice: a.choice ?? undefined, text: a.text || undefined, order: a.order ?? undefined, point: a.point ?? undefined, confidence: a.confidence || undefined }),
      ...(ok === null ? {} : { app_checked: ok ? 'right' : 'wrong' }),
      attempt: q.attempts.length,
    }
  }
  const say1 = (a) => (a.not_sure ? 'Not sure' : a.skipped ? 'Skipped' : a.order ? a.order.join(' → ') : a.point ? 'Marked a spot on the picture' : [a.choice, a.text].filter(Boolean).join('. '))

  const fromBrowser = {
    open(m) {
      const c = m.course && course(m.course)
      viewing.course = c ? c.meta.id : null
      dropUnstarted(c?.meta.id)
      if (!c) return changed()
      c.meta.opened = now()
      store.app.last_course = c.meta.id
      store.save(c.meta.id, 'meta')
      store.saveApp()
      // Review results go to Chiron the next time the course opens. Not worth a "thinking" spinner.
      const review = tutor.connected ? c.meta.review_unsent.splice(0) : []
      if (review.length) store.save(c.meta.id, 'meta')
      emit('course_opened', c.meta.id, { layout, title: c.meta.title, slides: c.deck.slides.length, voice: store.app.settings.voice, ...(review.length ? { review_results: review } : {}) }, { think: false })
    },
    view(m) {
      Object.assign(viewing, { course: m.course ?? null, slide: m.slide ?? null, tab: m.tab ?? null })
      const c = m.course && course(m.course)
      if (c && (c.meta.last_view?.slide !== m.slide || c.meta.last_view?.tab !== m.tab)) {
        c.meta.last_view = { tab: m.tab ?? null, slide: m.slide ?? null }
        store.save(c.meta.id, 'meta')
        store.save(c.meta.id, 'deck') // also keeps where any interactive was left
      }
    },
    submit(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s) return
      stand(c, s.id)
      const answered = []
      for (const q of s.questions) {
        const a = m.answers?.[q.id]
        if (!q.open) continue
        if (!a && !m.skip && !s.quiz) continue
        const order = q.type === 'order' && Array.isArray(a?.order) ? a.order.map(String).filter((x) => q.items.includes(x)) : null
        const point = q.type === 'point' && Number.isFinite(a?.point?.x) && Number.isFinite(a?.point?.y) ? { x: Math.round(a.point.x), y: Math.round(a.point.y) } : null
        const skipped = !a || a.skipped || (a.choice_index == null && !a.text?.trim() && !order && !point)
        q.attempts.push({
          skipped,
          ...(skipped && s.kind === 'calibration' ? { not_sure: true } : {}), // on the starting questions the button says "Not sure", and that is an answer
          choice_index: Number.isInteger(a?.choice_index) ? a.choice_index : null,
          choice: Number.isInteger(a?.choice_index) ? (q.choices?.[a.choice_index] ?? null) : null,
          text: clip(a?.text?.trim(), 4000) ?? '',
          ...(order ? { order } : {}),
          ...(point ? { point } : {}),
          confidence: ['sure', 'not sure', 'guessing'].includes(a?.confidence) ? a.confidence : null,
          at: now(),
        })
        q.open = false
        answered.push(answerOut(q))
      }
      if (!answered.length) return
      if (s.quiz) s.quiz.done = true
      s.replied = false
      delete s.pending
      s.awaiting = false // answered: Chiron's reply says whether it wants more
      const said = s.quiz
        ? s.kind === 'quiz' ? 'Finished the quiz.' : s.questions.length === 1 ? say1(s.questions[0].attempts.at(-1)) : 'Answered the questions.'
        : s.questions.filter((q) => answered.some((x) => x.question === q.id)).map((q) => say1(q.attempts.at(-1))).join('\n')
      c.chat.push({ id: `m${++seq}`, from: 'learner', kind: 'answer', slide: s.id, text: said, at: now() })
      store.save(c.meta.id, 'chat')
      store.save(c.meta.id, 'deck')
      const kind = s.kind === 'quiz' ? 'quiz_submitted' : s.kind === 'calibration' ? 'calibration_submitted' : 'answer_submitted'
      // The queue is a head start, never a reply. The app checks what it can and tells Chiron which
      // prepared feedback and which prepared slide fit this answer. Chiron always reads the answer
      // and replies itself, then shows the prepared slide, changes it, or makes another.
      const q = s.questions.length === 1 && kind === 'answer_submitted' ? s.questions[0] : null
      const a = q?.attempts.at(-1)
      const ok = q ? check(q, a) : null
      if (ok !== null) c.meta.streak = ok ? (c.meta.streak ?? 0) + 1 : 0
      const mine = c.deck.drafts.filter((d) => d.queue_for?.after === s.id)
      const fits =
        ok === null
          ? null
          : (ok && c.meta.streak >= 2 && mine.find((d) => d.queue_for.on === 'right' && d.queue_for.level === 'harder')) ||
            mine.find((d) => d.queue_for.on === (ok ? 'right' : 'wrong') && (ok ? d.queue_for.level !== 'harder' : true)) ||
            mine.find((d) => d.queue_for.on === (ok ? 'right' : 'wrong')) ||
            mine.find((d) => d.queue_for.on === 'any')
      const head_start =
        ok === null && !mine.length
          ? null
          : {
              ...(ok !== null ? { your_prepared_feedback: prepared(q, a, ok) ?? undefined, right_in_a_row: c.meta.streak } : {}),
              ...(fits ? { prepared_slide_that_fits: { id: fits.id, name: fits.name, title: fits.title } } : {}),
              other_prepared_slides: mine.filter((d) => d !== fits).map((d) => ({ id: d.id, name: d.name, for: d.queue_for.on })),
              how: 'These are your own drafts, made before you saw the answer. Read what the learner actually wrote, then respond in your own words (reuse or adjust the prepared feedback). Then show a prepared slide with from_draft, changing whatever their answer calls for, or make a new one.',
            }
      store.save(c.meta.id, 'meta')
      emit(kind, c.meta.id, { slide: s.id, slide_kind: s.kind, title: s.title, answers: answered, ...(s.kind === 'calibration' ? { stage: s.opening ? 'before_we_start' : 'where_youre_at' } : {}), ...(s.kind === 'quiz' ? { app_checked: { right: answered.filter((x) => x.app_checked === 'right').length, of: answered.filter((x) => x.app_checked).length } } : {}), ...(head_start ? { head_start } : {}) })
    },
    quiz_progress(m) {
      const s = course(m.course) && findSlide(course(m.course), m.slide)
      if (!s?.quiz || s.quiz.done) return
      Object.assign(s.quiz, { index: m.index ?? 0, answers: m.answers ?? {} })
      // Moving past the last question shown so far: bring out the next one, easier or harder
      // depending on how this one went. No feedback until the end.
      const bank = s.quiz.bank ?? []
      if ((m.index ?? 0) >= s.questions.length && s.questions.length < bank.length) {
        const last = s.questions.at(-1)
        const a = m.answers?.[last.id]
        const ok = a ? check(last, { ...a, choice: Number.isInteger(a.choice_index) ? last.choices?.[a.choice_index] : null }) : null
        const next = bank[s.questions.length]
        const variant = ok === true && next.harder ? { ...next.harder, level: 'harder' } : ok === false && next.easier ? { ...next.easier, level: 'easier' } : { ...next, level: next.easier || next.harder ? 'standard' : undefined }
        s.questions.push(makeQuestion({ ...variant, id: `q${s.questions.length + 1}` }, s.questions.length))
      }
      store.save(m.course, 'deck')
    },
    quiz_skip(m) {
      const s = course(m.course) && findSlide(course(m.course), m.slide)
      if (!s?.quiz || s.quiz.done) return
      Object.assign(s.quiz, { done: true, skipped: true })
      s.replied = true
      for (const q of s.questions) q.open = false
      store.save(m.course, 'deck')
      emit('quiz_skipped', m.course, { slide: s.id })
    },
    button(m) {
      // "Just teach me" on a starting question. It stops the questions and keeps every answer so far:
      // the ones on this page that they had filled in, and the ones on earlier pages.
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s || s.pressed || s.kind !== 'calibration' || s.quiz?.done || !['just_teach', 'just_start'].includes(m.name)) return
      s.pressed = 'just_teach'
      for (const q of s.questions) {
        const a = m.answers?.[q.id]
        const order = q.type === 'order' && Array.isArray(a?.order) ? a.order.map(String).filter((x) => q.items.includes(x)) : null
        if (q.open && a && (Number.isInteger(a.choice_index) || a.text?.trim() || order)) {
          q.attempts.push({ skipped: false, choice_index: Number.isInteger(a.choice_index) ? a.choice_index : null, choice: Number.isInteger(a.choice_index) ? (q.choices?.[a.choice_index] ?? null) : null, text: clip(a.text?.trim(), 4000) ?? '', ...(order ? { order } : {}), confidence: null, at: now() })
        }
        q.open = false
      }
      Object.assign(s.quiz, { done: true, stopped: true, answers: m.answers ?? s.quiz.answers })
      s.replied = false
      s.awaiting = false
      c.chat.push({ id: `m${++seq}`, from: 'learner', kind: 'answer', slide: s.id, text: 'Just teach me.', at: now() })
      store.save(c.meta.id, 'chat')
      store.save(c.meta.id, 'deck')
      const kept = c.deck.slides.filter((x) => x.kind === 'calibration').flatMap((x) => x.questions.filter((q) => q.attempts.length).map(answerOut))
      emit('just_teach_me', c.meta.id, {
        slide: s.id,
        answers_so_far: kept,
        how: 'They pressed "Just teach me". Ask no more starting questions. Plan from the answers kept here (none means start from the beginning). Reply on this slide starting "Got it. Here\'s the plan.", then create_course so the topics show. This course is explain-first from now on: save "Explain first: yes" in the notes.',
      })
    },
    next(m) {
      // Next (or Skip, before an answer). Brings in the slide that is waiting, or asks Chiron for one.
      // Nothing else ever adds a slide to the stream.
      // Slides only: the click says which slide it was made on (slide), because the learner may have
      // gone back. A waiting slide opens from the slide it follows; `open` names that slide when the
      // learner opened it from somewhere else ("New slide ready").
      const c = course(m.course)
      if (!c) return
      const lesson = tail(c)
      const s = (slidesOnly && shown(c, m.slide)) || lesson
      const opener = (slidesOnly && m.open && shown(c, m.open)) || s
      const direct = opener === s
      let skipped = false
      if (s && direct && isOpen(c, s)) {
        for (const q of s.questions) {
          if (q.open && !q.attempts.length && !s.quiz) {
            q.attempts.push({ skipped: true, choice_index: null, choice: null, text: '', confidence: null, at: now() })
            skipped = true
          }
          if (!s.quiz) q.open = false
        }
        if (s.card && !s.card.added && !s.card.skipped) s.card.skipped = skipped = true
        // A set of cards: "Skip these" (or Next) skips every card still open.
        for (const k of s.cardset?.cards ?? []) if (['open', 'fix'].includes(k.state)) (k.state = 'skipped'), (skipped = true)
        delete s.pending
        s.passed = true
        s.awaiting = false
        store.save(c.meta.id, 'deck')
      }
      if (s) stand(c, s.id)
      const after = opener ? c.deck.slides[c.deck.slides.indexOf(opener) + 1] : null
      const waiting = slidesOnly ? (after?.shown === false ? after : null) : c.deck.slides.find((x) => x.shown === false)
      if (waiting) {
        reveal(c, waiting, direct ? s : null) // opened from somewhere else: not a Next on the slide it follows
        quiet.push({ kind: 'clicked_next', from: s?.id, now_on: waiting.id, ...(skipped ? { skipped_without_answering: s.id } : {}) })
        return
      }
      if (slidesOnly) {
        if (!direct) return // that slide is already open
        const back = backTo(c)
        if (back && s.id === lesson.id) {
          // A side trip with nothing more in it: back to the slide the lesson was left on. Nothing new is asked for.
          Object.assign(c.deck, { live: back.id, at: back.id })
          delete c.deck.back_to
          store.save(c.meta.id, 'deck')
          quiet.push({ kind: 'back_from_side_trip', from: s.id, now_on: back.id, ...(skipped ? { skipped_without_answering: s.id } : {}), note: 'They are back on the slide the lesson was left on. It is as they left it: an open question there is still open.' })
          return
        }
        if (!isOpen(c, s)) return // an earlier slide: the page steps through those itself
        if (back && s.id === back.id) {
          // They carried on from where the lesson was left, without finishing the side trip.
          Object.assign(c.deck, { live: back.id })
          delete c.deck.back_to
          store.save(c.meta.id, 'deck')
        }
      }
      c.meta.want_next = true
      c.meta.next_from = s?.id ?? null
      store.save(c.meta.id, 'meta')
      const busy = tutor.thinking?.scope === c.meta.id
      if (busy && !skipped) return void (tutor.thinking.making = true) // already on its way
      emit('next', c.meta.id, { slide: s?.id, slide_title: s?.title, ...(skipped ? { skipped_without_answering: true } : {}), how: 'The learner is waiting for the next slide. It appears as soon as you show it.' })
      if (tutor.thinking) tutor.thinking.making = true
    },
    settings(m) {
      const v = m.voice ?? {}
      const n = (x, d) => (Number.isInteger(x) && x >= 1 && x <= 5 ? x : d)
      const old = store.app.settings.voice
      store.app.settings.voice = { style: ['lively', 'dry', 'straight', 'custom'].includes(v.style) ? v.style : old.style, energy: n(v.energy, old.energy), humor: n(v.humor, old.humor), detail: n(v.detail, old.detail) }
      store.saveApp()
      emit('style_changed', viewing.course, { voice: store.app.settings.voice, how: 'Change how you sound from now on, without commenting on it. Save it in the learner file.' }, { think: false })
    },
    reply(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s || !m.text?.trim()) return
      s.thread.push({ from: 'learner', text: clip(m.text.trim(), 4000), at: now() })
      store.save(c.meta.id, 'deck')
      emit('slide_reply', c.meta.id, { slide: s.id, slide_kind: s.kind, title: s.title, text: s.thread.at(-1).text })
    },
    // A set of flashcards on one slide: every box is sent together. A blank card is skipped.
    cards_send(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s?.cardset || !isOpen(c, s)) return
      stand(c, s.id)
      const sent = []
      for (const k of s.cardset.cards) {
        if (!['open', 'fix'].includes(k.state)) continue
        const text = clip(String(m.backs?.[k.id] ?? '').trim(), 1200)
        if (!text) {
          k.state = 'skipped'
          continue
        }
        Object.assign(k, { back: text, state: 'sent', tries: k.tries + 1, note: null })
        sent.push({ id: k.id, front: k.front, what_they_wrote: text, try: k.tries })
      }
      s.awaiting = false
      store.save(c.meta.id, 'deck')
      if (!sent.length) return emit('next', c.meta.id, { skipped: s.id, slide: s.id, how: 'They left every card blank. Say nothing about it and carry on.' })
      emit('flashcards_written', c.meta.id, {
        slide: s.id,
        cards: sent,
        how: 'Reply ONCE for the whole set: respond on this slide with cards: [{id, verdict: "right"} or {id, verdict: "fix", note}] for every card listed here, and one short line of text. A card that is right is added exactly as they wrote it. Only the ones that need a fix come back to them, with their words still in the box and your note above it: one short sentence that says what is wrong or missing and never gives the answer. If a back makes more than one point, offer to split it (offers split / keep) and on split send {id, split: [{front, back}, ...]} built from their own words.',
      })
    },
    // "What do you want to learn?": the course page opens at once, with their words as the first message.
    start(m) {
      const text = clip(String(m.text ?? '').trim(), 2000)
      if (!text) return
      dropUnstarted()
      store.app.home_draft = null
      const c = startCourse(text)
      c.chat.push({ id: `m${++seq}`, from: 'learner', kind: 'request', text, at: now() })
      store.save(c.meta.id, 'chat')
      emit('new_course_request', c.meta.id, { text, how: 'The course page is already open and shows their words. Everything you do goes there: pass this course id to every tool. Read references/start.md. When the course is planned, call create_course with course set to this id: that fills in the title and topics of this same course.' })
    },
    chat(m) {
      if (!m.text?.trim()) return
      const c = m.course && course(m.course)
      if (typeof m.text !== 'string' || (!m.text.trim() && !m.photo)) return
      const text = clip(m.text.trim(), 4000) ?? ''
      // Stream: everything typed goes to the end of the stream, under the newest slide.
      // Slides only: it stays on the slide it was typed on, or in the Ask Chiron bubble.
      const newest = c ? tail(c) : null
      const typedOn = c && slidesOnly ? (shownSlides(c).find((x) => x.id === m.slide) ?? newest) : newest
      const bubble = !!c && slidesOnly && m.where === 'bubble'
      const s = c && isOpen(c, typedOn) && !bubble && m.as !== 'talk' ? typedOn : null // only here can it be an answer
      if (c) c.meta.talk_at = { slide: typedOn?.id ?? null, bubble }
      if (c && typedOn) stand(c, typedOn.id)
      const msg = { id: `m${++seq}`, from: 'learner', text, at: now(), ...(m.new_course ? { kind: 'request' } : {}), ...(typedOn ? { slide: typedOn.id } : {}), ...(bubble ? { where: 'bubble' } : {}), ...(m.quote ? { quote: clip(m.quote, 600), quote_slide: m.quote_slide ?? null } : {}) }
      if (!c) return // there is no chat on the home page
      const extra = {}
      // A photo with the message: hand positions, a pose, a drawing, finished work. The picture itself goes to Claude.
      const photo = m.photo ? store.savePhoto(c.meta.id, msg.id, m.photo) : null
      if (photo) {
        msg.photo = photo
        const seen = tutor.claude?.mode === 'background'
        extra.photo = seen ? { file: photo, attached: true, how: 'The picture is attached to this message: look at it. Say what you can see and what you can\'t tell from one still. If it is too dark, blurred or cropped to judge, say so and ask for another.' } : { attached: false, how: 'They attached a photo, but in this mode it cannot reach you. Say plainly that you can\'t see it here, and ask them to describe it.' }
      }
      // Spoken, turned into text on their computer. Timings come only during speaking practice.
      if (m.speech && typeof m.speech === 'object') {
        msg.spoken = true
        const sp = m.speech
        extra.spoken = {
          how: 'They said this aloud and their computer turned it into text, which they could edit. You have the words only: never claim to judge accent, tone, confidence or emotion. Mishearings are possible, so don\'t correct odd words as if they chose them.',
          ...(typedOn?.speaking && Array.isArray(sp.words) ? speechStats(sp) : {}),
        }
      }
      c.chat.push(msg)
      store.save(c.meta.id, 'chat')
      // Both layouts: the back is written in the one message box.
      const card = s?.card && !s.card.added && !s.card.skipped ? s.card : null
      const q = s && !s.quiz && !m.quote ? s.questions.find((x) => x.open) : null
      if (card && !m.quote) {
        if (card.own && !card.front) {
          // Their own card: the first thing they write is the front. Nothing for Chiron to check yet.
          card.front = clip(text, 400)
          msg.kind = 'card_front'
          store.save(c.meta.id, 'deck')
          store.save(c.meta.id, 'chat')
          return
        }
        s.pending = { text, msg: msg.id, prev: card.back }
        card.back = clip(text, 1200)
        card.tries++
        extra.flashcard_being_written = { slide: s.id, front: card.front, what_they_wrote: card.back, try: card.tries, their_own_card: card.own || undefined }
        extra.how = 'Their words are showing on the card. If this is the back of the card, call respond on this slide: verdict "right" adds the card as written; otherwise say what is wrong or missing and ask one question that helps them fix it (after two tries, offer wording they can use or change). If it is a question or something else, call say and the card goes back to how it was.'
        store.save(c.meta.id, 'deck')
      } else if (q) {
        const num = q.type === 'number' && /^[-+]?[\d.,]+\s*\S{0,6}$/.test(text)
        if (num) {
          // A number typed for a number question is plainly the answer.
          c.chat.pop()
          return fromBrowser.submit({ course: c.meta.id, slide: s.id, answers: { [q.id]: { text } } })
        }
        s.pending = { text, msg: msg.id }
        extra.open_question = { slide: s.id, question: q.id, prompt: q.prompt, type: q.type, ...(q.choices ? { choices: q.choices } : {}) }
        extra.how = 'They typed this while that question is open. Work out whether it is their answer, a question, or a request. If it is their answer, or you cannot tell, call respond on that slide: the app records it as their answer. Respond to any question inside it too. If it is clearly not an answer, call say, and the question stays open.'
        store.save(c.meta.id, 'deck')
      }
      emit('chat_message', c.meta.id, {
        text: msg.text,
        ...(msg.quote ? { about_these_words: msg.quote, quoted_from: m.quote_from === 'chat' ? 'one of your replies' : 'a slide', quoted_from_slide: msg.quote_slide } : {}),
        ...(c ? { newest_slide: newest?.id ?? null, ...(slidesOnly ? (bubble ? { typed_in: 'the Ask Chiron bubble', while_viewing_slide: typedOn?.id ?? null } : { typed_on_slide: typedOn?.id ?? null }) : { looking_at: viewing.slide }) } : { where: 'home', layout }),
        ...extra,
      })
    },
    // A quick drill: the app marks each tap itself, at once. Chiron hears about it only at the end.
    drill_answer(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s?.drill || s.drill.done || !s.drill_bank) return
      if (!answerDrill(s.drill, s.drill_bank, m.answer)) return
      store.save(c.meta.id, 'deck')
      if (s.drill.done) drillDone(c, s)
    },
    // The recognition game runs in its own frame and reports here: its place after every answer, and
    // a plain-words report whenever the learner pauses, hits the limit or finishes. Chiron hears each new report.
    recognize(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s?.recognize) return
      stand(c, s.id)
      if (m.state && typeof m.state === 'object' && JSON.stringify(m.state).length < 300000) s.recognize.state = m.state
      if (m.kind === 'report' && typeof m.results === 'string') {
        const text = m.results.slice(0, 6000)
        const fresh = s.recognize.results !== text
        Object.assign(s.recognize, { results: text, reported: true, done: !!m.done })
        Object.assign(s, { awaiting: false })
        if (fresh) {
          s.replied = false
          emit('recognize_report', c.meta.id, {
            slide: s.id, title: s.recognize.deck.title, finished: !!m.done, paused: !!m.paused && !m.limit, at_limit: !!m.limit, results: text,
            how: backTo(c) ? 'One or two sentences on what you saw (respond on this slide, making_next: false). They came back for this: their Next button takes them back to the lesson. Statuses come straight from the results.' : 'One or two sentences on what you saw (respond on this slide). Statuses come straight from the results: got it only where it says so, solid only where it says "right again on a later day". For a pair under "Mixed up", check their note against your tell. references/recognize.md.',
          })
        }
      }
      store.save(c.meta.id, 'deck')
    },
    drill_stop(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s?.drill || s.drill.done) return
      finishDrill(s.drill, s.drill_bank ?? {}, 'stopped_by_learner')
      store.save(c.meta.id, 'deck')
      drillDone(c, s)
    },
    // A button under one of Chiron's replies: "Quick drill, 5 questions", "Skip", "Explain it another way"...
    offer(m) {
      const c = course(m.course)
      const msg = c?.chat.find((x) => x.id === m.msg)
      const o = msg?.offers?.find((x) => x.id === m.id)
      if (!o || msg.picked) return
      msg.picked = o.id
      const onCard = ['split', 'keep'].includes(o.id) && (findSlide(c, msg.slide)?.card || findSlide(c, msg.slide)?.cardset) // a choice about the card in front of them: nothing new is on its way
      if (!onCard) c.meta.want_next = true // they asked for something: whatever Chiron shows next lands without another click
      if (!onCard) c.meta.next_from = shown(c, msg.slide)?.id ?? standingOn(c)?.id ?? null
      stand(c, msg.slide)
      store.save(c.meta.id, 'chat')
      store.save(c.meta.id, 'meta')
      emit('offer_picked', c.meta.id, { picked: o.id, label: o.label, slide: msg.slide ?? null, how: onCard ? (o.id === 'split' ? 'respond on the card slide with split: two or three {front, back}, each back one of their points in their own words.' : 'respond on the card slide with verdict right: the card is added as they wrote it.') : ['skip', 'keep_going'].includes(o.id) ? 'Move on with no comment about it. Show the next slide.' : 'They are waiting for it. What you show next appears at once.' })
      if (tutor.thinking) tutor.thinking.making = true
    },
    // Home page, "what's fading": they clicked an idea to refresh it. Chiron shows one question or a quick drill.
    refresh_idea(m) {
      const c = course(m.course)
      const i = c && ideaOf(c, m.idea)
      if (!i) return
      c.meta.want_next = true // what Chiron shows lands without another click
      c.meta.next_from = tail(c)?.id ?? null
      store.save(c.meta.id, 'meta')
      emit('refresh_idea', c.meta.id, { idea: i.id, name: i.name, topic: i.topic, status: i.status, last_right: i.last_right, has_cards: i.cards.length > 0, how: 'They picked this idea on the home page to refresh it. Show one new question on it, or a quick drill if it is facts, names or sorting (references/drill.md), tagged with idea. No welcome and no lead-in. Right on the first try, or a finished drill, moves it back to Fresh by itself.' })
      if (tutor.thinking) tutor.thinking.making = true
    },
    // The page asks for a fresh copy: when it comes back into view, and once an hour. Flashcard counts depend on the time.
    refresh() {},
    claude_retry() {
      listeners.retry.forEach((f) => f())
    },
    new_card(m) {
      // "+ New card" in the flashcards panel: a blank card in the stream, both sides theirs.
      const c = course(m.course)
      if (!c) return
      const s = tail(c)
      if (s?.card && !s.card.added && !s.card.skipped) return
      const slide = makeSlide(c, { kind: 'card', topic: c.meta.current_topic ?? c.meta.topics[0]?.id, own: true })
      slide.created = now()
      // Straight after the slide the lesson is on, and the lesson moves to it.
      c.deck.slides.splice(s ? c.deck.slides.indexOf(s) + 1 : c.deck.slides.length, 0, slide)
      slide.shown = true
      slide.shown_at = now()
      slide.awaiting = true
      if (slidesOnly) Object.assign(c.deck, { live: slide.id, at: slide.id })
      store.save(c.meta.id, 'deck')
    },
    card_front(m) {
      const s = course(m.course) && findSlide(course(m.course), m.slide)
      if (!s?.card || s.card.added || !m.front?.trim()) return
      s.card.front = clip(m.front.trim(), 400)
      store.save(m.course, 'deck')
      quiet.push({ kind: 'card_front_changed_by_learner', slide: s.id, front: s.card.front })
    },
    pin(m) {
      const c = course(m.course)
      const s = c && findSlide(c, m.slide)
      if (!s || !m.question?.trim()) return
      stand(c, s.id)
      const n = (c.deck.pins.at(-1)?.n ?? 0) + 1
      const pin = { n, slide: s.id, x: m.x, y: m.y, vx: m.vx ?? null, vy: m.vy ?? null, part: clip(m.part, 60) ?? null }
      c.deck.pins.push(pin)
      c.chat.push({ id: `m${++seq}`, from: 'learner', text: clip(m.question.trim(), 2000), at: now(), pin: n, pin_slide: s.id, slide: slidesOnly ? s.id : (tail(c)?.id ?? s.id) })
      c.meta.talk_at = { slide: slidesOnly ? s.id : (tail(c)?.id ?? s.id), bubble: false }
      const image = store.savePinImage(c.meta.id, n, m.image)
      store.save(c.meta.id, 'deck')
      store.save(c.meta.id, 'chat')
      emit('pin_question', c.meta.id, {
        pin: n,
        question: c.chat.at(-1).text,
        slide: s.id,
        slide_title: s.title,
        position_on_slide_percent: { x: Math.round(m.x), y: Math.round(m.y) },
        ...(pin.vx != null ? { position_in_picture: { x: Math.round(pin.vx), y: Math.round(pin.vy) }, note: 'position_in_picture uses the viewBox units of the SVG you drew, or of the interactive.' } : {}),
        ...(pin.part ? { named_part: pin.part } : {}),
        ...(m.near_text ? { text_under_click: clip(m.near_text, 200) } : {}),
        ...(image ? { picture_with_pin: image, how: 'Read that image file to see the slide picture with the pin marked on it.' } : {}),
      })
    },
    pin_move(m) {
      const pin = course(m.course)?.deck.pins.find((p) => p.n === m.n)
      if (!pin) return
      Object.assign(pin, { x: m.x, y: m.y, vx: m.vx ?? null, vy: m.vy ?? null })
      store.save(m.course, 'deck')
      changed()
    },
    show_on_slide(m) {
      emit('show_on_slide', m.course, { about_message: m.text })
    },
    resend() {
      const last = events.at(-1)
      if (!last) return
      tutor.thinking = { since: Date.now(), scope: last.course ?? 'home', n: last.n }
      send(last, { resent: true })
    },
    sim_state(m) {
      live[`${m.course}/${m.slide}`] = m.state
      const s = course(m.course) && findSlide(course(m.course), m.slide)
      if (s) s.sim = m.state // kept with the slide, written to disk at the next save
    },
    sim_event(m) {
      // A sim that failed to load is never silent: Chiron is told at once, so it can replace the slide.
      if (m.event?.kind === 'sim_failed') {
        const sl = course(m.course) && findSlide(course(m.course), m.slide)
        if (!sl || sl.sim_failed) return
        sl.sim_failed = clip(m.event.reason, 200) ?? 'It did not load.'
        log(`sim failed on slide ${sl.id} (${sl.name ?? sl.title}): ${sl.sim_failed}`)
        store.save(m.course, 'deck')
        emit('sim_failed', m.course, { slide: sl.id, name: sl.name, reason: sl.sim_failed, how: 'The learner sees "Chiron is rebuilding this" in place of the sim. Fix it in place with edit_slide on this slide: a corrected sim, or a picture if the sim cannot be fixed. Never a new slide: that would wait behind Next. If it fails a second time, use a picture or a built hands-on piece (frames).', failed_before: sl.sim_fails ?? 0 }, { think: false })
        return
      }
      quiet.push({ kind: m.event?.kind, slide: m.slide, ...m.event })
      if (quiet.length > 20) quiet.shift()
      if (course(m.course)) store.save(m.course, 'deck')
    },
    ack(m) {
      const p = commands.get(m.id)
      if (!p) return
      clearTimeout(p.timer)
      commands.delete(m.id)
      if (m.state) live[`${m.course}/${m.slide}`] = m.state
      p.resolve(m)
    },
    card_edit(m) {
      const k = course(m.course)?.cards.find((x) => x.id === m.id)
      if (!k) return
      if (typeof m.front === 'string') k.front = clip(m.front, 400)
      if (typeof m.back === 'string') k.back = clip(m.back, 1200)
      delete k.fixed
      store.save(m.course, 'cards')
      quiet.push({ kind: 'card_edited_by_learner', card: k.id, back: k.back })
      changed()
    },
    card_delete(m) {
      const c = course(m.course)
      if (!c) return
      c.cards = c.cards.filter((x) => x.id !== m.id)
      store.save(m.course, 'cards')
      quiet.push({ kind: 'card_deleted_by_learner', card: m.id })
      changed()
    },
    // Flashcard review: they typed an answer and asked for it to be checked. The card has already
    // flipped; Chiron's note arrives under it when ready, and only on that card.
    review_check(m) {
      const c = course(m.course)
      const k = c?.cards.find((x) => x.id === m.id)
      const answer = clip(String(m.answer ?? '').trim(), 1200)
      if (!k || !answer || !m.check || !tutor.connected) return
      checks.set(String(m.check), { course: c.meta.id, card: k.id, at: Date.now() })
      emit('review_answer', c.meta.id, {
        check: String(m.check),
        card: k.id,
        front: k.front,
        back: k.back,
        their_answer: answer,
        course_title: c.meta.title,
        how: 'They typed this in flashcard review and are looking at the flipped card now. Reply within a few seconds with say: course, review_check set to this check id, text (the note, one or two sentences, no question), and suggested (again, hard, good or easy). Grade by meaning, and by what is true, not only by what the back says. If the back itself is wrong, say so and put a corrected back in suggested_back. Never rate for them. If they missed, add it to this course\'s notes with save_notes afterwards. No slide, no other reply.',
      }, { think: false })
    },
    review(m) {
      const c = course(m.course)
      const k = c?.cards.find((x) => x.id === m.id)
      const rating = { again: Rating.Again, hard: Rating.Hard, good: Rating.Good, easy: Rating.Easy }[m.rating]
      if (!k || !rating) return
      k.undo = { fsrs: plain(k.fsrs), unsent: c.meta.review_unsent.length }
      if (m.practice) {
        // Practice never pushes a card further away. Forgetting one only makes it ready today.
        if (m.rating === 'again') k.fsrs.due = now()
      } else {
        // The FSRS library works out the next date. Nothing else does.
        k.fsrs = plain(scheduler.next(asCard(k.fsrs), clock(), rating).card)
      }
      if (!m.practice || m.rating === 'again') c.meta.review_unsent.push({ card: k.id, topic: k.topic, front: k.front, rating: m.rating, ...(m.practice ? { practice: true } : {}), at: now() })
      store.save(m.course, 'cards')
      store.save(m.course, 'meta')
    },
    review_undo(m) {
      const c = course(m.course)
      const k = c?.cards.find((x) => x.id === m.id)
      if (!k?.undo) return
      k.fsrs = k.undo.fsrs
      c.meta.review_unsent.length = Math.min(c.meta.review_unsent.length, k.undo.unsent)
      delete k.undo
      store.save(m.course, 'cards')
      store.save(m.course, 'meta')
    },
    card_new(m) {
      // A card added from the course's card list on the home page. Both sides are the learner's.
      const c = course(m.course)
      if (!c || !m.front?.trim() || !m.back?.trim()) return
      api.addCard(c, { front: m.front.trim(), back: m.back.trim(), quiet: true })
      quiet.push({ kind: 'card_added_by_learner', front: clip(m.front.trim(), 400) })
    },
    takeaway(m) {
      const c = course(m.course)
      if (!c) return
      const t = c.meta.takeaway
      const page = t.pages.find((p) => p.id === m.page)
      if (m.op === 'add' && TYPES.includes(m.page_type)) {
        t.pages.push({ id: `p${Date.now().toString(36)}`, type: m.page_type, title: clip(m.title, 60) || 'New page', content: m.page_type === 'drawing' ? [] : '', learner_edited: true })
      } else if (m.op === 'title' && m.title?.trim()) t.title = clip(m.title.trim(), 80)
      else if (!page) return
      else if (m.op === 'edit') Object.assign(page, { content: m.content, learner_edited: true })
      else if (m.op === 'rename' && m.title?.trim()) page.title = clip(m.title.trim(), 60)
      else if (m.op === 'delete') t.pages = t.pages.filter((p) => p !== page)
      store.save(m.course, 'meta')
      if (!quiet.some((q) => q.kind === 'takeaway_edited_by_learner' && q.page === m.page)) quiet.push({ kind: 'takeaway_edited_by_learner', page: m.page, op: m.op })
      changed()
    },
    path(m) {
      editPath(m.path, m)
    },
    start_entry(m) {
      const p = store.app.paths.find((x) => x.id === m.path)
      const e = p?.entries.find((x) => x.id === m.entry)
      if (!e) return
      dropUnstarted()
      const c = startCourse(e.title, { path: p.id })
      e.course = c.meta.id
      store.saveApp()
      c.chat.push({ id: `m${++seq}`, from: 'learner', kind: 'request', text: `Start “${e.title}”`, at: now() })
      store.save(c.meta.id, 'chat')
      emit('start_path_course', c.meta.id, {
        path: p.id,
        path_title: p.title,
        path_goal: p.goal,
        entry: e.id,
        title: e.title,
        summary: e.summary,
        ready: e.needs.every((n) => entryDone(p.entries.find((x) => x.id === n) ?? { known: true })),
        how: 'The course page is already open. Pass this course id to every tool. Calibrate as references/start.md says, then call create_course with course set to this id to fill in its title and topics.',
      })
    },
  }
  function drillDone(c, s) {
    const d = s.drill
    stand(c, s.id)
    s.awaiting = false
    s.replied = false
    if (['all_right', 'three_in_a_row'].includes(d.outcome)) ideaRight(c, s.idea)
    emit('drill_finished', c.meta.id, {
      slide: s.id,
      about: d.about,
      ...(s.idea ? { idea: s.idea } : {}),
      outcome: d.outcome,
      right: d.asked.filter((x) => x.right).length,
      asked: d.asked.map((x) => ({ situation: x.situation, they_said: x.yours, right: x.right })),
      how: d.outcome === 'ten_without_three_in_a_row' ? 'Ten questions without three right in a row. One sentence on what you saw, then offer to explain it another way.' : backTo(c) ? 'One sentence about what you saw (respond on this slide, making_next: false). They came back for this drill: their Next button now takes them back to where the lesson was left, so show nothing new unless they ask. A drill can earn got_it, never solid.' : 'One sentence about what you saw (respond on this slide), then on to the next idea. A drill can earn got_it, never solid.',
    })
  }
  const TYPES = ['text', 'html', 'code', 'drawing']
  const SILENT = new Set(['sim_state', 'sim_event', 'view', 'ack'])
  const ACTIONS = new Set(['recognize', 'cards_send', 'submit', 'chat', 'next', 'review', 'drill_answer', 'drill_stop', 'offer', 'pin', 'button', 'quiz_skip', 'show_on_slide', 'new_card'])

  // Change a slide that is already on the page. The earlier version is kept, so nothing is lost.
  function editSlide(c, s, changes) {
    s.history ??= []
    s.history.push({ at: now(), ...Object.fromEntries(Object.keys(changes).map((k) => [k, s[k] ?? null])) })
    if (s.history.length > 5) s.history.shift()
    let moved_lesson = null
    const { question, ...rest } = changes
    if (question) {
      // The new question is open and can be answered where it is. If the learner had gone back to
      // this slide, the lesson comes here for it and remembers the slide it was left on.
      s.history.at(-1).questions = s.questions
      delete s.history.at(-1).question
      s.questions = [makeQuestion(question, 0)]
      Object.assign(s, { awaiting: true, replied: false })
      delete s.passed
      if (slidesOnly && !isOpen(c, s)) {
        const was = tail(c)
        if (!backTo(c) && was) c.deck.back_to = moved_lesson = was.id
        else moved_lesson = backTo(c)?.id ?? null
        Object.assign(c.deck, { live: s.id, at: s.id })
      }
    }
    for (const [k, v] of Object.entries(rest)) s[k] = k === 'title' ? clip(v, 100) : k === 'name' ? clip(v, 22) : v
    if (changes.visual) {
      s.sim_fails = (s.sim_fails ?? 0) + (s.sim_failed ? 1 : 0)
      delete s.sim_failed
      delete s.sim
    }
    s.edited = now()
    store.save(c.meta.id, 'deck')
    changed()
    return { moved_lesson }
  }

  const api = {
    layout,
    editSlide,
    saveIdeas,
    ideaOf,
    store,
    tutor,
    viewing,
    course,
    need,
    findSlide,
    forBrowser,
    home,
    on: (what, f) => (listeners[what].add(f), () => listeners[what].delete(f)),
    changed,
    heard,
    emit,
    setSender: (f) => (sendToBrowser = f),
    fly: (to, text) => listeners.fly.forEach((f) => f({ to, text: clip(text, 80) })),
    // Chiron's note on a typed review answer. It goes to the review card only, never into a course's conversation.
    reviewNote(check, { text, suggested, suggested_back }) {
      const k = checks.get(String(check))
      if (!k) return false
      checks.delete(String(check))
      listeners.note.forEach((f) => f({ check: String(check), course: k.course, card: k.card, note: clip(text, 400), suggested: ['again', 'hard', 'good', 'easy'].includes(suggested) ? suggested : null, suggested_back: clip(suggested_back, 400) ?? null, late: Date.now() - k.at > 10_000 }))
      return true
    },

    handle(m) {
      try {
        fromBrowser[m.type]?.(m)
        // Remember when they last did something in this course. It is saved, so it survives a restart.
        const c = ACTIONS.has(m.type) && m.course ? course(m.course) : null
        if (c) {
          c.meta.last_action = localTime()
          store.save(c.meta.id, 'meta')
        }
      } catch (err) {
        log('browser message failed:', m.type, err.message)
      }
      if (!SILENT.has(m.type)) changed()
    },

    // How Claude Code is running, and any problem with it the learner should know about.
    setClaude(info) {
      tutor.claude = info
      changed()
    },
    // Claude finished its turn. Nothing more is coming for the last event, so stop showing that it's working.
    idle() {
      if (!tutor.thinking && !tutor.status) return
      tutor.thinking = null
      tutor.status = null
      changed()
    },
    setTutor(connected, deliver) {
      tutor.connected = connected
      tutor.deliver = deliver
      if (connected) for (const e of events) if (e.n > taken && !e.sent) send(e, { queued_while_disconnected: true })
      if (!connected) tutor.thinking = null
      changed()
    },
    takeEvents() {
      const out = events.filter((e) => e.n > taken).map(({ sent, ...e }) => e)
      taken = seq
      return out
    },

    // ----- used by tools.js -----
    createCourse,
    planCourse,
    createPath,
    updateMap,
    showSlide,
    // The game page for one recognize slide, with its deck and the learner's saved place in it.
    recognizePage(courseId, slideId) {
      const c = store.courses.get(courseId)
      const s = c?.deck.slides.find((x) => x.id === slideId && x.shown !== false)
      return s?.recognize ? recognizePageHtml(s.recognize.deck, `${courseId}/${slideId}`, s.recognize.state) : null
    },
    placeFor,
    isOpen,
    backTo,
    standingOn,
    shown,
    respond,
    commitPending,
    tail,
    shownSlides,
    check,
    TYPES,
    liveState: (courseId, slideId) => live[`${courseId}/${slideId}`] ?? null,
    say(scope, msg) {
      const c = scope !== 'home' && course(scope)
      // Slides only: the reply appears where the learner last typed, on that slide or in the bubble.
      const at = c && slidesOnly && c.meta.talk_at?.slide && findSlide(c, c.meta.talk_at.slide) ? c.meta.talk_at : null
      const m = { id: `m${++seq}`, from: 'chiron', at: now(), ...(at ? { slide: at.slide, ...(at.bubble ? { where: 'bubble' } : {}) } : c && tail(c) ? { slide: tail(c).id } : {}), ...msg }
      if (c) {
        dropPending(c) // a typed message Chiron answered with say was not an answer
        const on = findSlide(c, m.slide)
        if (on && isOpen(c, on) && typeof msg.expects_answer === 'boolean') on.awaiting = msg.expects_answer
        delete m.expects_answer
        store.save(c.meta.id, 'deck')
        c.chat.push(m)
        store.save(c.meta.id, 'chat')
      } else return
      heard(c.meta.id)
      changed()
    },
    command(courseId, slideId, cmd) {
      const id = `c${++seq}`
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          commands.delete(id)
          resolve({ ok: false, error: 'The app did not answer. That slide may not be on screen.' })
        }, 4000)
        commands.set(id, { resolve, timer })
        if (!sendToBrowser({ type: 'cmd', id, course: courseId, slide: slideId, ...cmd })) {
          clearTimeout(timer)
          commands.delete(id)
          resolve({ ok: false, error: 'The app is not open in a browser.' })
        }
      })
    },
    addCard(c, a) {
      const card = createEmptyCard(clock())
      const tomorrow = new Date(Date.now() + 24 * 3600 * 1000)
      const k = { id: `k${Date.now().toString(36)}${c.cards.length}`, topic: a.topic ?? c.meta.current_topic, front: clip(a.front, 400), back: clip(a.back, 1200), source_slide: a.source_slide ?? null, created: now(), fsrs: JSON.parse(JSON.stringify({ ...card, due: tomorrow })) }
      c.cards.push(k)
      store.save(c.meta.id, 'cards')
      if (!a.quiet) this.fly('cards', k.front)
      changed()
      return k
    },
    takeReview(c) {
      const out = c.meta.review_unsent
      c.meta.review_unsent = []
      if (out.length) store.save(c.meta.id, 'meta')
      return out
    },
    setStatus(text) {
      tutor.status = clip(text, 80)
      changed()
    },
    dueCards,
  }
  return api
}

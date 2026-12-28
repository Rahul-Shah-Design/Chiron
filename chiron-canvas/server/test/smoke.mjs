// Smoke test, no browser and no Claude needed. Run with: npm test
// Starts the channel server the way Claude Code does (it starts the app server itself),
// stands in for the page with a bare WebSocket, and checks the paths that matter:
// a slide joins the stream only when the learner clicks Next, typed messages become answers only
// when the tutor says so, quiz answers arrive only at the end, the learner writes their own cards,
// courses stay separate, review works with the tutor closed, and everything survives a restart.

import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import WebSocket from 'ws'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const PORT = 4791
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'chiron-test-'))
process.env.CHIRON_TODAY = '2030-01-01' // the app's idea of today, so the test can move to the next day
const NOW_FILE = path.join(DATA, 'test-now.txt') // empty until the test moves the clock
const env = { ...process.env, CHIRON_PORT: String(PORT), CHIRON_DATA: DATA, CHIRON_NOW_FILE: NOW_FILE, CHIRON_IMAGES_FAKE: '1' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const portFree = () => new Promise((r) => {
  const s = net.createServer().once('error', () => r(false)).once('listening', () => s.close(() => r(true))).listen(PORT, '127.0.0.1')
})
const stopApp = async () => {
  try {
    if (process.platform === 'win32') {
      const pid = execSync(`netstat -ano -p tcp | findstr LISTENING | findstr :${PORT}`, { encoding: 'utf8' }).trim().split(/\s+/).at(-1)
      execSync(`taskkill /PID ${pid} /F`)
    } else execSync(`kill $(lsof -ti tcp:${PORT} -s tcp:listen)`, { shell: '/bin/sh', stdio: 'ignore' })
  } catch {}
  for (let i = 0; i < 50 && !(await portFree()); i++) await wait(100)
}
await stopApp() // in case an earlier run left one behind

async function tutor() {
  const events = []
  const client = new Client({ name: 'stand-in-tutor', version: '0' })
  client.fallbackNotificationHandler = async (n) => {
    if (n.method === 'notifications/claude/channel') events.push({ ...n.params.meta, body: JSON.parse(n.params.content) })
  }
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['server/channel.js'], cwd: root, env, stderr: 'ignore' }))
  const call = async (name, args = {}) => {
    const res = await client.callTool({ name, arguments: args })
    const out = JSON.parse(res.content[0].text)
    const pics = res.content.filter((x) => x.type === 'image')
    if (pics.length) out.pictures_for_claude = pics.map((x) => x.mimeType)
    await wait(40) // the page's copy of the state follows a moment later
    return out
  }
  const next = async (kind) => {
    for (let i = 0; i < 60; i++) {
      const at = events.findIndex((e) => e.kind === kind)
      if (at >= 0) return events.splice(at, 1)[0]
      await wait(50)
    }
    throw new Error(`no ${kind} event arrived`)
  }
  for (let i = 0; i < 60 && (await call('get_canvas')).ok === false; i++) await wait(200) // the app is starting
  return { client, call, next, events }
}

async function page() {
  let state = null
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`, { origin: `http://localhost:${PORT}` })
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw))
    if (m.type === 'state') state = m
  })
  await new Promise((r) => ws.once('open', r))
  await wait(100)
  return { ws, send: (m) => ws.send(JSON.stringify(m)), state: () => state, close: () => ws.close() }
}

let t = await tutor()
assert.equal((await t.client.listTools()).tools.length, 17)

// Only the app's own page may connect, and only the channel server may use the bridge.
for (const [url, opts] of [
  [`ws://127.0.0.1:${PORT}/ws`, { origin: 'https://evil.example' }],
  [`ws://127.0.0.1:${PORT}/bridge`, {}],
  [`ws://127.0.0.1:${PORT}/bridge`, { origin: `http://localhost:${PORT}`, headers: { 'x-chiron-token': 'guess' } }],
]) {
  await new Promise((r) => new WebSocket(url, opts).once('error', r))
}

let p = await page()
assert.equal(p.state().tutor.connected, true)
const C = () => p.state().course
const slideOf = (id) => C().slides.find((x) => x.id === id)
const store0 = (id) => p.state().home.courses.find((c) => c.id === id)
const svg = '<svg viewBox="0 0 480 360"><rect width="480" height="360" fill="#eee"/></svg>'
const pic = { type: 'svg', svg, alt: 'a picture' }

// "What do you want to learn?" opens a course page at once, with their words as its first message.
p.send({ type: 'start', text: 'What is a geyser?' })
const quick = await t.next('new_course_request')
assert.equal(quick.body.text, 'What is a geyser?')
await wait(150)
assert.ok(store0(quick.course), 'the course exists before Chiron has done anything')
assert.equal(p.state().home.chat, undefined, 'there is no chat on the home page')
assert.match((await t.call('say', { course: 'home', text: 'x' })).problem, /no chat on the home page/)
// A quick question: answered there, with an offer to make it a course. They leave: it is not kept.
p.send({ type: 'open', course: quick.course })
await t.next('course_opened')
await t.call('say', { course: quick.course, text: 'Water heated underground until it bursts out.', offers: [{ id: 'make_course', label: 'Make this a course' }], expects_answer: false })
p.send({ type: 'open' })
await wait(150)
assert.equal(store0(quick.course), undefined, 'a course they left before answering anything is not kept')
// A real request: starting questions come before the topics are planned.
p.send({ type: 'start', text: 'Iceland' })
const req = await t.next('new_course_request')
const A = req.course
assert.equal(A, 'iceland')
p.send({ type: 'open', course: A })
await t.next('course_opened')
await wait(150)
assert.deepEqual(C().topics, [], 'topics stay empty until they are planned')
assert.equal(C().chat[0].text, 'Iceland', 'their words are the first message')

// Before we start: one open question, alone on its page. The topics are still unplanned.
assert.match((await t.call('show_slide', { course: A, kind: 'calibration', opening: true, name: 'Before we start', questions: [{ prompt: 'Which?', choices: ['a', 'b'] }] })).problem, /one open question, typed/)
assert.match((await t.call('show_slide', { course: A, kind: 'calibration', name: 'x', questions: [{ prompt: 'a', harder: { prompt: 'b' } }, { prompt: 'c' }] })).problem, /one version each/)
const open1 = await t.call('show_slide', { course: A, kind: 'calibration', opening: true, name: 'Before we start', questions: [{ prompt: 'What do you already know about Iceland, and what do you want to be able to do with it? "Nothing" is a fine answer.' }] })
assert.equal(C().slides.length, 1, 'the first slide of a course shows without a click')
assert.equal(slideOf(open1.slide).opening, true, 'the page knows this is the opening question')
assert.equal(slideOf(open1.slide).quiz.total, 1)
p.send({ type: 'submit', course: A, slide: open1.slide, answers: { q1: { text: 'I know it has volcanoes. I want to plan a trip.' } } })
const openEvent = await t.next('calibration_submitted')
assert.equal(openEvent.body.stage, 'before_we_start')
assert.equal(openEvent.body.answers[0].text, 'I know it has volcanoes. I want to plan a trip.')
assert.equal(C().chat.at(-1).text, 'I know it has volcanoes. I want to plan a trip.', 'their own words show in the conversation')
// Where you're at: a question page. One question at a time, answers sent together at Finish.
const cal = await t.call('show_slide', { course: A, kind: 'calibration', name: 'Where you are', text: 'Cool, here are a few questions so I can see where you’re at.', questions: [{ prompt: 'Why a line?' }, { prompt: 'Which?', choices: ['a', 'b'], correct: 'a' }] })
assert.equal(C().slides.length, 2, 'starting pages land by themselves while the course is unplanned')
assert.equal(slideOf(open1.slide).replied, true, 'the next starting page is the reply to the one before')
assert.ok(!slideOf(cal.slide).opening)
assert.equal(slideOf(cal.slide).questions.length, 1, 'the page holds one question at a time')
p.send({ type: 'quiz_progress', course: A, slide: cal.slide, index: 1, answers: { q1: { text: 'they push the land apart' } } })
await wait(150)
assert.equal(slideOf(cal.slide).questions.length, 2)
assert.equal(t.events.length, 0, 'nothing reaches the tutor before Finish')
p.send({ type: 'submit', course: A, slide: cal.slide, answers: { q1: { text: 'they push the land apart' } } })
const calEvent = await t.next('calibration_submitted')
assert.equal(calEvent.body.stage, 'where_youre_at')
assert.equal(calEvent.body.answers[0].text, 'they push the land apart')
assert.equal(calEvent.body.answers[1].not_sure, true, 'a starting question left empty is "Not sure", not a skip')
assert.equal(calEvent.body.answers[1].skipped, undefined)
assert.ok(p.state().tutor.thinking, 'the page shows Chiron reading as soon as they finish')
await t.call('respond', { course: A, slide: cal.slide, text: 'Good start.', making_next: false })
// Now the course is planned, on the page they are already on. Its id and what is on it stay.
const planned = await t.call('create_course', { course: A, title: 'Iceland', takeaway_title: 'Make your trip guide', level: 'some_background', topics: [{ title: 'Why it exists' }, { title: 'Volcanoes' }] })
assert.equal(planned.course, A)
assert.equal(planned.level, 'some_background')
assert.deepEqual(C().topics.map((x) => x.id), ['why-it-exists', 'volcanoes'])
assert.equal(slideOf(cal.slide).topic, 'why-it-exists', 'the starting questions join the first topic')
assert.equal(C().topics[0].status, 'learning', 'a topic turns to Learning with its first slide')
assert.equal((await t.call('open_course', { course: A })).level, 'some_background', 'the level is saved with the course')

// Never move on by itself: a new slide stays out of the stream until the learner clicks Next.
assert.match((await t.call('show_slide', { course: A, kind: 'explain', name: 'Bare', text: 'Only words.' })).problem, /picture or one of the five/)
const q = await t.call('show_slide', { course: A, kind: 'explain', name: 'Plates stop', title: 'If the plates stopped', text: 'Two plates.', visual: pic, questions: [{ prompt: 'What if the plates stopped?' }] })
assert.match(q.note, /when the learner clicks Next/)
await wait(100)
assert.equal(C().slides.length, 2, 'the new slide is not in the stream')
assert.equal(C().waiting_slides, 1)
assert.ok(!JSON.stringify(C()).includes('If the plates stopped'), 'and none of it is on the page')
p.send({ type: 'next', course: A })
await wait(150)
assert.equal(C().slides.at(-1).id, q.slide, 'Next brings it in')
assert.equal(t.events.length, 0, 'bringing in a waiting slide needs nothing from the tutor')

// One message box. Typed words while a question is open go to Chiron, who says whether they were the answer.
p.send({ type: 'chat', course: A, text: 'wait, what is a plate?' })
const asked = await t.next('chat_message')
const got0 = asked
assert.equal(asked.body.open_question.slide, q.slide)
await t.call('say', { course: A, text: 'A slab of crust.' })
assert.equal(slideOf(q.slide).questions[0].open, true, 'answered with say: it was a question, and the slide question stays open')
assert.equal(slideOf(q.slide).questions[0].attempts.length, 0)
p.send({ type: 'chat', course: A, text: 'it keeps erupting' })
await t.next('chat_message')
assert.equal(slideOf(q.slide).awaiting, true, 'a new question is waiting for an answer: the button says Skip')
await t.call('respond', { course: A, slide: q.slide, text: 'What opens the gap?', retry: true, expects_answer: true })
assert.equal(slideOf(q.slide).awaiting, true, 'a second try is still waiting: Skip')
assert.equal(slideOf(q.slide).questions[0].attempts[0].text, 'it keeps erupting', 'answered with respond: recorded as their answer')
assert.equal(C().chat.at(-2).kind, 'answer')
p.send({ type: 'chat', course: A, text: 'nothing rises' })
await t.next('chat_message')
await t.call('respond', { course: A, slide: q.slide, text: 'Yes, the gap closes.', verdict: 'right', expects_answer: false, picture: { svg, alt: 'the gap' } })
assert.equal(slideOf(q.slide).awaiting, false, 'answered right and nothing more asked: the button turns into Next')
assert.equal(slideOf(q.slide).questions[0].attempts.length, 2)
assert.equal(slideOf(q.slide).verdict, 'right')
assert.ok(C().chat.at(-1).picture, 'a reply can carry one small picture')
assert.ok(C().chat.slice(-6).every((m) => m.slide === q.slide), 'the conversation sits under the newest slide')
assert.equal(p.state().tutor.thinking.making, true, 'the Next button shows the next slide is being made')
p.send({ type: 'chat', course: A, text: 'so the hotspot is separate?', quote: 'the gap closes', quote_from: 'chat', quote_slide: q.slide })
assert.equal((await t.next('chat_message')).body.about_these_words, 'the gap closes')
await t.call('say', { course: A, text: 'Yes. Which one makes the land wider?', expects_answer: true })
assert.equal(slideOf(q.slide).awaiting, true, 'a reply that ends by asking something is marked by Chiron, not guessed from a question mark')
await t.call('say', { course: A, text: 'Good?', expects_answer: false })
assert.equal(slideOf(q.slide).awaiting, false)
assert.equal(got0.body.today, process.env.CHIRON_TODAY, 'every event carries today\'s local date')
assert.match(got0.body.now, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/, 'every event carries the time now, in the learner\'s time zone')
assert.match(got0.body.last_action, /^\d{4}-\d\d-\d\dT/, 'and the time of their last action in this course')
assert.equal((await t.call('respond', { course: A, slide: 's99', text: 'x' })).ok, false, 'a call that cannot be shown is refused')

// Next with nothing waiting asks Chiron, and the slide then lands by itself (they already clicked).
p.send({ type: 'next', course: A })
await t.next('next')
assert.equal(C().want_next, true)
// Text-only slides use one of five designs, with rules the app enforces.
const big = { type: 'big_idea', headline: 'Iceland is a {blue:crack} that keeps opening' }
assert.match((await t.call('show_slide', { course: A, kind: 'explain', name: 'Too long', design: { type: 'big_idea', headline: 'word '.repeat(50) } })).problem, /45 or fewer/)
const d1 = await t.call('show_slide', { course: A, kind: 'explain', name: 'The crack', design: big, questions: [{ prompt: 'Why both?', choices: ['Plates', 'Hotspot', 'Both'], correct: 'Both', feedback: { right: 'KEY-right', wrong: 'KEY-wrong' } }] })
await wait(100)
assert.equal(C().slides.at(-1).id, d1.slide, 'it lands at once because Next was already clicked')
assert.match((await t.call('show_slide', { course: A, kind: 'explain', name: 'Again', design: big })).problem, /twice in a row/)
assert.match((await t.call('show_slide', { course: A, kind: 'explain', name: 'Too many', design: { type: 'steps', steps: [{ name: 'a', text: 'b' }, { name: 'c', text: 'd' }] }, questions: [{ prompt: 'one' }, { prompt: 'two' }] })).problem, /at most one question/)

// The queue is a head start, never a reply. Keys and drafts never reach the page.
await t.call('show_slide', { course: A, kind: 'explain', name: 'Onward', text: 'KEY-next idea', visual: pic, draft: true, queue_for: { after: d1.slide, on: 'right' } })
const second = await t.call('show_slide', { course: A, kind: 'explain', name: 'Second look', text: 'KEY-second look', visual: pic, draft: true, queue_for: { after: d1.slide, on: 'wrong' } })
await wait(100)
assert.ok(!JSON.stringify(p.state()).includes('KEY-') && !JSON.stringify(p.state()).includes('"correct"'), 'no answer key or draft on the page')
const shown = slideOf(d1.slide).questions[0].choices
p.send({ type: 'submit', course: A, slide: d1.slide, answers: { q1: { choice_index: shown.indexOf('Plates'), text: 'because of the ridge' } } })
const got = await t.next('answer_submitted')
assert.equal(got.body.answers[0].app_checked, 'wrong')
assert.equal(got.body.answers[0].text, 'because of the ridge', 'a reason typed before picking comes with the choice')
assert.equal(got.body.head_start.prepared_slide_that_fits.id, second.draft)
assert.equal(got.body.head_start.your_prepared_feedback, 'KEY-wrong')
assert.equal(C().chat.at(-1).from, 'learner', 'the app wrote no reply by itself')
await t.call('respond', { course: A, slide: d1.slide, text: 'The ridge is half of it.', verdict: 'partly' })
const used = await t.call('show_slide', { course: A, from_draft: second.draft, text: 'Tweaked for what they wrote.' })
assert.deepEqual(used.drafts_left, [], 'showing one prepared slide retires the others for that answer')
assert.equal(C().slides.at(-1).id, d1.slide, 'and it still waits for Next')
p.send({ type: 'next', course: A })
await wait(150)
assert.equal(C().slides.at(-1).text, 'Tweaked for what they wrote.')

// Skip: one click moves on, and Chiron is told the question was skipped.
p.send({ type: 'next', course: A })
await t.next('next')
const sk = await t.call('show_slide', { course: A, kind: 'question', name: 'A number', questions: [{ type: 'number', prompt: 'How many plates?', answer: 2 }] })
p.send({ type: 'next', course: A })
const skipped = await t.next('next')
assert.equal(skipped.body.skipped_without_answering, true)
assert.equal(slideOf(sk.slide).questions[0].attempts[0].skipped, true)
const num = await t.call('show_slide', { course: A, kind: 'question', name: 'Again', questions: [{ type: 'number', prompt: 'How many plates?', answer: 2 }] })
p.send({ type: 'chat', course: A, text: '2' })
assert.equal((await t.next('answer_submitted')).body.answers[0].app_checked, 'right', 'a number typed for a number question is the answer')
await t.call('respond', { course: A, slide: num.slide, text: 'Two.', verdict: 'right', making_next: false })

// A flashcard: Chiron picks the idea, the learner writes the back, and their next try replaces it.
const cs = await t.call('show_slide', { course: A, kind: 'card', card_front: 'Why is Iceland there?', card_about: q.slide })
p.send({ type: 'next', course: A })
await wait(150)
assert.equal(C().slides.at(-1).card.back, '', 'the back starts empty')
p.send({ type: 'chat', course: A, text: 'A hotspot' })
const w1 = await t.next('chat_message')
assert.equal(w1.body.flashcard_being_written.what_they_wrote, 'A hotspot')
assert.equal(slideOf(cs.slide).card.back, 'A hotspot', 'their words show on the card')
await t.call('respond', { course: A, slide: cs.slide, text: 'Half of it. What else is under Iceland?', verdict: 'partly' })
assert.equal(C().cards.length, 0)
p.send({ type: 'chat', course: A, text: 'how do I spell it?' })
await t.next('chat_message')
await t.call('say', { course: A, text: 'H-o-t-s-p-o-t.' })
assert.equal(slideOf(cs.slide).card.back, 'A hotspot', 'a question leaves the card alone')
p.send({ type: 'chat', course: A, text: 'A ridge and a hotspot in the same place' })
await t.next('chat_message')
await t.call('respond', { course: A, slide: cs.slide, text: 'That is it.', verdict: 'right' })
await wait(100)
assert.deepEqual(C().cards.map((k) => [k.front, k.back, k.source_slide]), [['Why is Iceland there?', 'A ridge and a hotspot in the same place', q.slide]], 'right: the card is added as they wrote it')
p.send({ type: 'new_card', course: A })
await wait(100)
p.send({ type: 'chat', course: A, text: 'What pulls Iceland apart?' })
await wait(100)
assert.equal(C().slides.at(-1).card.front, 'What pulls Iceland apart?', 'their own card: the first thing typed is the front')
assert.equal(t.events.length, 0)
p.send({ type: 'next', course: A }) // skips their own card and asks for a slide
await t.next('next')

// Slider movement is never pushed. It rides along with the next real event.
const sim = await t.call('show_slide', { course: A, topic: 'volcanoes', kind: 'try', name: 'Try it', visual: { type: 'interactive', name: 'iceland-rift' }, questions: [{ prompt: 'Predict', choices: ['x', 'y'] }] })
p.send({ type: 'sim_event', course: A, slide: sim.slide, event: { kind: 'control_changed', control: 'spreading', from: 2, to: 4 } })
await wait(200)
assert.equal(t.events.length, 0)
p.send({ type: 'submit', course: A, slide: sim.slide, answers: { q1: { choice_index: 0 } } })
assert.ok((await t.next('answer_submitted')).body.since_last.some((e) => e.to === 4))
await t.call('respond', { course: A, slide: sim.slide, text: 'Watch the gap.', making_next: false })

// A quiz is its own page: nothing reaches the tutor until Finish, and no feedback before then.
const quiz = await t.call('show_slide', { course: A, topic: 'volcanoes', kind: 'quiz', questions: [{ prompt: 'one' }, { prompt: 'two', choices: ['a', 'b'], correct: 'b' }, { prompt: 'three' }, { prompt: 'four' }] })
p.send({ type: 'next', course: A })
await wait(150)
assert.equal(C().slides.at(-1).name, 'Quiz')
assert.equal(C().slides.at(-1).questions.length, 1, 'the page holds only the first quiz question')
for (const index of [1, 2, 3]) p.send({ type: 'quiz_progress', course: A, slide: quiz.slide, index, answers: { q1: { text: 'first' } } })
await wait(200)
assert.equal(C().slides.at(-1).questions.length, 4)
assert.equal(t.events.length, 0)
assert.equal((await t.call('respond', { course: A, slide: quiz.slide, text: 'hint' })).ok, false)
const two = slideOf(quiz.slide).questions[1].choices
p.send({ type: 'submit', course: A, slide: quiz.slide, answers: { q1: { text: 'first' }, q2: { choice_index: two.indexOf('b') } } })
assert.deepEqual((await t.next('quiz_submitted')).body.answers.map((a) => a.skipped ?? false), [false, false, true, true])
assert.deepEqual(slideOf(quiz.slide).questions.map((x) => x.result ?? null), [null, 'right', null, null], 'results show on the quiz page once it is finished')
assert.ok(!JSON.stringify(p.state()).includes('"correct"'))
await t.call('respond', { course: A, slide: quiz.slide, text: 'One right. Let us look at the rest.', making_next: false })

// A quick drill: the app marks it, a miss comes back two turns later, and it stops at ten.
const dq = (situation, answer, extra = {}) => ({ situation, answer, reason: `because ${answer}`, ...extra })
const drillIn = { about: 'Low and high gear', options: ['Low gear', 'High gear'], questions: [dq('Starting up a steep hill', 'Low gear', { again: dq('Pulling away with a heavy trailer', 'Low gear') }), dq('Cruising on the motorway', 'High gear'), dq('Crawling in a car park', 'Low gear'), dq('Overtaking at speed on a flat road', 'High gear'), dq('Setting off from a stop', 'Low gear')], spares: [dq('Coasting along at 100 km/h', 'High gear'), dq('Creeping down an icy lane', 'Low gear'), dq('A long flat straight', 'High gear'), dq('First few metres from the kerb', 'Low gear'), dq('Steady at top speed', 'High gear')] }
assert.match((await t.call('show_slide', { course: A, kind: 'drill', drill: { ...drillIn, questions: drillIn.questions.slice(0, 1) } })).problem, /exactly 5/, 'a single fact is not a drill')
assert.match((await t.call('show_slide', { course: A, kind: 'drill', drill: { ...drillIn, questions: [dq('Which is low gear on a hill?', 'Low gear'), ...drillIn.questions.slice(1)] } })).problem, /gives away its own answer/)
await t.call('say', { course: A, text: 'Want to lock those names in?', offers: [{ id: 'drill', label: 'Quick drill, 5 questions' }, { id: 'skip', label: 'Skip' }] })
const offer = C().chat.at(-1)
p.send({ type: 'offer', course: A, msg: offer.id, id: 'drill' })
assert.equal((await t.next('offer_picked')).body.picked, 'drill')
const dr = await t.call('show_slide', { course: A, kind: 'drill', drill: drillIn })
assert.equal(C().slides.at(-1).id, dr.slide, 'they asked for it, so it appears without another click')
assert.ok(!JSON.stringify(C().slides.at(-1)).includes('because') && !JSON.stringify(p.state()).includes('drill_bank'), 'the answers and reasons are not on the page')
const D = () => slideOf(dr.slide).drill
const tap = async (wrong) => {
  const sit = D().current.situation
  const right = [...drillIn.questions, ...drillIn.spares, drillIn.questions[0].again].find((x) => x.situation === sit).answer
  p.send({ type: 'drill_answer', course: A, slide: dr.slide, answer: wrong ? (right === 'Low gear' ? 'High gear' : 'Low gear') : right })
  await wait(60)
  return sit
}
const first = await tap(true)
assert.equal(D().asked[0].right, false)
assert.equal(D().asked[0].reason, 'because Low gear', 'the reason shows once they have answered')
await tap(false)
assert.equal(await tap(false), 'Pulling away with a heavy trailer', 'the missed one comes back two turns later as a new version')
assert.equal(first, 'Starting up a steep hill')
for (let i = 0; i < 7; i++) await tap(i % 2 === 0) // keep swapping: never three in a row
assert.equal(D().asked.length, 10, 'it stops at ten')
assert.equal(D().outcome, 'ten_without_three_in_a_row')
assert.equal(t.events.length, 1, 'Chiron hears nothing until the end')
const fin = await t.next('drill_finished')
assert.equal(fin.body.asked.length, 10)
await t.call('respond', { course: A, slide: dr.slide, text: 'The hill ones landed. Want it another way?', making_next: false })

// Chiron can change a slide that is already on the page, in place. A broken sim is fixed where it is.
{
  const shown = C().slides.filter((x) => x.visual && !x.quiz && !x.drill && !x.card).at(-1)
  const n = C().slides.length
  assert.match((await t.call('edit_slide', { course: A, slide: shown.id })).problem, /Nothing to change/)
  assert.match((await t.call('edit_slide', { course: A, slide: dr.slide, title: 'x' })).problem, /cannot be edited/)
  assert.match((await t.call('edit_slide', { course: A, slide: shown.id, visual: { type: 'sim', html: '<p>no script</p>', alt: 'x' } })).problem, /chiron.ready/, 'an edit goes through the same checks')
  p.send({ type: 'sim_event', course: A, slide: shown.id, event: { kind: 'sim_failed', reason: 'Script error: x is not defined' } })
  const sf = await t.next('sim_failed')
  assert.match(sf.body.how, /edit_slide/)
  assert.equal(slideOf(shown.id).sim_failed, 'Script error: x is not defined')
  const ed = await t.call('edit_slide', { course: A, slide: shown.id, title: 'Fixed', visual: { type: 'svg', svg, alt: 'the fixed picture' } })
  await wait(100)
  assert.equal(ed.ok, true, JSON.stringify(ed) + JSON.stringify(shown.visual).slice(0, 80))
  assert.equal(C().slides.length, n, 'no new slide')
  assert.equal(slideOf(shown.id).visual.alt, 'the fixed picture')
  assert.equal(slideOf(shown.id).title, 'Fixed')
  assert.equal(slideOf(shown.id).sim_failed, undefined, 'the failure is cleared')
  assert.equal(slideOf(shown.id).history, undefined, 'the earlier version stays on the server')
  assert.equal(JSON.parse(fs.readFileSync(path.join(DATA, 'courses', A, 'slides.json'), 'utf8')).slides.find((x) => x.id === shown.id).history.length, 1, 'and is kept')
}

// Real photos: Chiron asks for candidates, sees them, and uses one by id. The credit travels with it.
{
  assert.match((await t.call('show_slide', { course: A, kind: 'explain', name: 'x', title: 'x', text: 'x', visual: { type: 'photo', image: 'nope', alt: 'a bird' } })).problem, /find_images first/)
  assert.match((await t.call('find_images', { query: 'cardinal', source: 'flickr' })).problem, /one of inaturalist, nasa, met, commons, openverse/)
  const found = await t.call('find_images', { query: 'cardinal bluejay', source: 'inaturalist' })
  assert.equal(found.candidates.length, 2)
  // The registry: every source is one file, is offered by the tool, and has a row in the skill.
  {
    const { REGISTRY } = await import('../sources/index.js')
    const skill = fs.readFileSync(new URL('../../.claude/skills/chiron-canvas/references/slides.md', import.meta.url), 'utf8')
    const doc = fs.readFileSync(new URL('../../docs/image-sources.md', import.meta.url), 'utf8')
    const tool = (await t.client.listTools()).tools.find((x) => x.name === 'find_images')
    for (const src of REGISTRY) {
      for (const f of ['id', 'name', 'covers', 'query', 'trust', 'licenses', 'checked', 'search']) assert.ok(src[f], `${src.id} is missing ${f}`)
      assert.ok(tool.inputSchema.properties.source.enum.includes(src.id))
      assert.ok(skill.includes(`\`${src.id}\``), `${src.id} has no row in slides.md`)
      assert.ok(doc.includes(src.name), `${src.name} is not in docs/image-sources.md`)
    }
  }
  assert.deepEqual(found.pictures_for_claude, ['image/png', 'image/png'], 'the pictures themselves reach Claude as pictures')
  assert.equal(found._images, undefined)
  assert.equal(found.candidates[0].data, undefined)
  const shown = C().slides.filter((x) => x.visual && !x.quiz && !x.drill && !x.card && !x.cardset).at(-1)
  assert.match((await t.call('edit_slide', { course: A, slide: shown.id, visual: { type: 'photo', image: found.candidates[0].id } })).problem, /needs alt/)
  await t.call('edit_slide', { course: A, slide: shown.id, visual: { type: 'photo', image: found.candidates[0].id, alt: 'a red bird with a crest' } })
  const v = slideOf(shown.id).visual
  assert.deepEqual([v.type, v.credit, v.license], ['photo', '© A Tester', 'CC-BY'], 'the credit and license are saved with the slide')
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/image/${v.file}`)).headers.get('content-type'), 'image/png')
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/image/..%2Findex.json`)).headers.get('content-type')?.includes('json'), false)
}

// "Just teach me" on the second starting question: the questions stop and every answer so far is kept.
{
  p.send({ type: 'start', text: 'Knots' })
  const K = (await t.next('new_course_request')).course
  p.send({ type: 'open', course: K })
  await t.next('course_opened')
  const KC = () => p.state().course
  const k1 = await t.call('show_slide', { course: K, kind: 'calibration', opening: true, name: 'Before we start', questions: [{ prompt: 'What do you already know about knots?' }] })
  p.send({ type: 'submit', course: K, slide: k1.slide, answers: { q1: { text: 'I can tie a bowline' } } })
  await t.next('calibration_submitted')
  const k2 = await t.call('show_slide', { course: K, kind: 'calibration', name: 'Where you are', questions: [{ prompt: 'Which holds under load?', choices: ['Bowline', 'Granny'], correct: 'Bowline' }, { prompt: 'When does a bowline fail?' }, { prompt: 'Third' }] })
  const pick = KC().slides.at(-1).questions[0].choices.indexOf('Bowline')
  p.send({ type: 'quiz_progress', course: K, slide: k2.slide, index: 1, answers: { q1: { choice_index: pick } } })
  await wait(120)
  p.send({ type: 'button', course: K, slide: k2.slide, name: 'just_teach', answers: { q1: { choice_index: pick } } })
  const jt = await t.next('just_teach_me')
  assert.deepEqual(jt.body.answers_so_far.map((x) => x.text ?? x.choice), ['I can tie a bowline', 'Bowline'], 'the opening answer and the one on this page are both kept')
  assert.match(jt.body.how, /Explain first: yes/)
  const page2 = KC().slides.at(-1)
  assert.equal(page2.quiz.done, true)
  assert.equal(page2.quiz.stopped, true)
  assert.equal(page2.quiz.skipped, false, 'stopping is not skipping: the answers count')
  assert.equal(page2.questions[0].attempts.at(-1).choice, 'Bowline')
  assert.equal(page2.questions[1].attempts.length, 0, 'the question they stopped on is left unanswered, not marked')
  assert.equal(KC().chat.at(-1).text, 'Just teach me.')
  p.send({ type: 'button', course: K, slide: k2.slide, name: 'just_teach' })
  await wait(120)
  assert.equal(t.events.length, 0, 'a second press does nothing')
  assert.equal((await t.call('respond', { course: K, slide: k2.slide, text: 'Got it. Here’s the plan.', making_next: false })).ok, true, 'Chiron can reply on the page they stopped on')
  await t.call('create_course', { course: K, title: 'Knots', level: 'some_background', topics: [{ title: 'Hitches' }] })
  // The recognition game: Chiron supplies a deck, the app runs it in its own frame and reports back.
  const pA = await t.call('find_images', { query: 'ca cb cc cd ce', source: 'inaturalist', count: 12 })
  const pB = await t.call('find_images', { query: 'ta tb tc td', source: 'inaturalist', count: 12 })
  assert.equal(pA.candidates.length, 5, 'find_images can return more than six for the game')
  const [a1, ...aRest] = pA.candidates.map((x) => x.id), bAll = pB.candidates.map((x) => x.id)
  const deck = { title: 'Two knots', kind: 'sight', groups: [['bowline', 'sheet']], items: [{ id: 'bowline', name: 'Bowline', photos: [a1, ...aRest], spots: { [a1]: [0.4, 0.5] } }, { id: 'sheet', name: 'Sheet bend', photos: bAll }], pairs: [{ a: 'bowline', b: 'sheet', tell: 'The loop.', a_is: 'A fixed loop', b_is: 'No loop' }] }
  assert.match((await t.call('show_slide', { course: K, kind: 'recognize', recognize: { ...deck, groups: [['bowline'], ['sheet']] } })).problem, /Start with two/)
  assert.match((await t.call('show_slide', { course: K, kind: 'recognize', recognize: { ...deck, pairs: [] } })).problem, /need a pair with a tell/)
  assert.match((await t.call('show_slide', { course: K, kind: 'recognize', recognize: { ...deck, items: [deck.items[0], { ...deck.items[1], photos: ['nope'] }] } })).problem, /no picture "nope"/)
  assert.match((await t.call('show_slide', { course: K, kind: 'recognize', text: 'Robins have red chests.', recognize: deck })).problem, /holds only the game/)
  const rs = await t.call('show_slide', { course: K, kind: 'recognize', recognize: deck })
  assert.ok(rs.slide, JSON.stringify(rs))
  p.send({ type: 'next', course: K })
  await wait(150)
  const onPage = KC().slides.at(-1)
  assert.deepEqual(onPage.recognize, { title: 'Two knots', reported: false, done: false }, 'the deck, which holds the answers, never goes to the lesson page')
  assert.ok(!JSON.stringify(KC()).includes('Sheet bend'), 'no item names anywhere in the page state')
  const got = await fetch(`http://localhost:${PORT}/recognize/${K}/${rs.slide}`)
  const html = await got.text()
  assert.equal(got.status, 200)
  assert.ok(html.includes('"name":"Sheet bend"') && html.includes('/image/') && html.includes('SAVED=null'), 'the game frame gets the deck with its pictures')
  assert.equal((await fetch(`http://localhost:${PORT}/recognize/${K}/nope`)).status, 404)
  assert.match((await t.call('respond', { course: K, slide: rs.slide, text: 'x' })).problem, /still running/)
  p.send({ type: 'recognize', course: K, slide: rs.slide, kind: 'state', state: { v: 2, q: 3, inPlay: ['bowline', 'sheet'] } })
  await wait(120)
  assert.equal(t.events.length, 0, 'answers inside the game are not sent to Chiron one by one')
  assert.ok((await (await fetch(`http://localhost:${PORT}/recognize/${K}/${rs.slide}`)).text()).includes('SAVED={"v":2,"q":3'), 'their place in the game is saved and handed back')
  p.send({ type: 'recognize', course: K, slide: rs.slide, kind: 'report', done: true, results: 'Recognize results: Two knots\n- Bowline: still learning', state: { v: 2, q: 9, done: true } })
  const rep = await t.next('recognize_report')
  assert.equal(rep.body.finished, true)
  assert.match(rep.body.results, /Bowline: still learning/)
  p.send({ type: 'recognize', course: K, slide: rs.slide, kind: 'report', done: true, results: 'Recognize results: Two knots\n- Bowline: still learning', state: { v: 2, q: 9, done: true } })
  await wait(120)
  assert.equal(t.events.length, 0, 'the same report is not sent twice')
  assert.equal((await t.call('respond', { course: K, slide: rs.slide, text: 'Both still new, which is right for two in play.', making_next: false })).ok, true)
  assert.match((await t.call('edit_slide', { course: K, slide: rs.slide, title: 'x' })).problem, /cannot be edited/)
  p.send({ type: 'open', course: A })
  await t.next('course_opened')
  await wait(100)
}

// Small flashcards: two to four on one slide, each with its own box, sent together.
{
  const set = (cards) => t.call('show_slide', { course: A, kind: 'card', cards })
  assert.match((await set([{ front: 'Only one?' }])).problem, /2 to 4 cards/)
  assert.match((await set([{ front: Array(30).fill('word').join(' ') }, { front: 'B?' }])).problem, /25 words/, 'a long front is refused')
  p.send({ type: 'next', course: A })
  await t.next('next')
  const ks = await set([{ front: 'What does the hotspot do?' }, { front: 'Why is there so much ash?' }, { front: 'What marks a divergent boundary?' }])
  assert.equal(C().slides.at(-1).id, ks.slide)
  assert.deepEqual(slideOf(ks.slide).cardset.cards.map((k) => k.state), ['open', 'open', 'open'])
  assert.match((await set([{ front: 'A?' }, { front: 'B?' }])).problem, /two flashcard slides in a row/)
  // They fill two and leave one blank. One event for the set; the blank one is skipped.
  const before = C().cards.length
  p.send({ type: 'cards_send', course: A, slide: ks.slide, backs: { c1: 'It feeds magma up from below and it stays put while the plates move', c2: 'Because of the wind', c3: '  ' } })
  const w = await t.next('flashcards_written')
  assert.deepEqual(w.body.cards.map((k) => k.id), ['c1', 'c2'])
  assert.deepEqual(slideOf(ks.slide).cardset.cards.map((k) => k.state), ['sent', 'sent', 'skipped'])
  // One reply for the set. Every sent card must be covered; a fix needs a note.
  assert.match((await t.call('respond', { course: A, slide: ks.slide, text: 'x', cards: [{ id: 'c1', verdict: 'right' }] })).problem, /Missing: c2/)
  assert.match((await t.call('respond', { course: A, slide: ks.slide, text: 'x', cards: [{ id: 'c1', verdict: 'right' }, { id: 'c2', verdict: 'fix' }] })).problem, /needs a note/)
  await t.call('respond', { course: A, slide: ks.slide, text: 'One is in. One more look at the ash card.', cards: [{ id: 'c1', verdict: 'right' }, { id: 'c2', verdict: 'fix', note: 'Think about what the magma meets on its way up.' }] })
  assert.equal(C().cards.length, before + 1, 'the right card is added as written')
  const back = slideOf(ks.slide).cardset.cards
  assert.deepEqual(back.map((k) => k.state), ['added', 'fix', 'skipped'], 'only the card that needs a fix comes back')
  assert.equal(back[1].back, 'Because of the wind', 'with their words still there')
  assert.match(back[1].note, /magma meets/)
  // Second try, two points on one card: split in their own words.
  p.send({ type: 'cards_send', course: A, slide: ks.slide, backs: { c2: 'Meltwater shatters the magma and the ice traps the heat' } })
  await t.next('flashcards_written')
  assert.match((await t.call('respond', { course: A, slide: ks.slide, text: 'x', cards: [{ id: 'c2', split: [{ front: 'Why ash?', back: 'Rapid quenching fragments the melt.' }, { front: 'And the ice?', back: 'the ice traps the heat' }] }] })).problem, /their words/)
  await t.call('respond', { course: A, slide: ks.slide, text: 'Split in two.', cards: [{ id: 'c2', split: [{ front: 'Why ash?', back: 'Meltwater shatters the magma' }, { front: 'And the ice?', back: 'the ice traps the heat' }] }] })
  assert.equal(C().cards.length, before + 3)
  assert.equal(slideOf(ks.slide).awaiting, false, 'nothing left to fix: Next is the main button')
  // "Skip these" skips a whole set.
  await t.call('show_slide', { course: A, kind: 'explain', name: 'Onward', title: 'Onward', text: 'Something new.', visual: pic })
  p.send({ type: 'next', course: A })
  await wait(100)
  const k2 = await set([{ front: 'A?' }, { front: 'B?' }])
  p.send({ type: 'next', course: A })
  await wait(150)
  p.send({ type: 'next', course: A })
  await t.next('next')
  void k2
  // Take the new cards out again, so the review checks below still have the one card.
  for (const k of C().cards.slice(before)) p.send({ type: 'card_delete', course: A, id: k.id })
  await wait(150)
  assert.equal(C().cards.length, before)
}

// A custom sim is refused, with a reason, if it breaks the rules.
const trySim = (html) => t.call('show_slide', { course: A, kind: 'try', name: 'Sim', visual: { type: 'sim', html, alt: 'a sim' }, draft: true })
const good = '<input id="a" type="range"><script>chiron.report({ summary: "x" }); chiron.ready()</script>'
assert.equal((await trySim(good)).ok, true)
assert.match((await trySim(good.replace('chiron.ready()', ''))).problem, /chiron.ready/)
assert.match((await trySim(good.replace('chiron.ready()', 'fetch("/x"); chiron.ready()'))).problem, /network/)
assert.match((await trySim('<script src="https://example.com/x.js"></script>' + good)).problem, /elsewhere/)
assert.match((await trySim(good.replace('chiron.ready()', 'chiron.ready(('))).problem, /syntax error/)

// Project and notes.
await t.call('save_notes', { course: A, notes: 'next-time note: start with the hotspot', learner: 'Prefers to be asked.' })
assert.ok(!JSON.stringify(p.state()).includes('next-time note'), 'notes never go to the page')
await t.call('takeaway', { course: A, action: 'append', content: 'Two plates pull apart.' })
p.send({ type: 'takeaway', course: A, op: 'edit', page: C().takeaway.pages[0].id, content: 'My own words.' })
await wait(100)
assert.match((await t.call('takeaway', { course: A, action: 'update_page', page: C().takeaway.pages[0].id, content: 'x' })).problem, /Ask them/)
// Solid takes at least a day.
const topicA = () => p.state().home.courses.find((c) => c.id === A).topics[0]
await t.call('update_map', { course: A, topics: [{ id: 'why-it-exists', status: 'got_it' }] })
const sameDay = await t.call('update_map', { course: A, topics: [{ id: 'why-it-exists', status: 'solid' }] })
assert.equal(topicA().status, 'got_it', 'right again on the same day: it stays got_it')
assert.match(sameDay.note, /later calendar day/)
await t.call('update_map', { course: A, topics: [{ id: 'why-it-exists', next_step: 'Try two more questions' }] })
assert.equal(p.state().home.courses[0].topics[0].next_step, 'Try two more questions')
const total = C().slides.length

// A second course stays separate.
const B = (await t.call('create_course', { title: 'Knife skills', topics: [{ title: 'Grip' }] })).course
await t.call('show_slide', { course: B, kind: 'explain', name: 'Grip', text: 'Pinch the blade.', visual: pic })
await t.call('say', { course: B, text: 'Ask away.' })
p.send({ type: 'open', course: B })
await wait(150)
assert.deepEqual([C().slides.length, C().cards.length, C().chat.length], [1, 0, 1])
p.send({ type: 'open', course: A })
await wait(150)
assert.deepEqual([C().slides.length, C().cards.length], [total, 1])

// With Claude Code closed: review and practice still work.
await t.client.close()
await wait(400)
assert.equal(p.state().tutor.connected, false)
const cardsFile = path.join(DATA, 'courses', A, 'cards.json')
const onDisk = () => JSON.parse(fs.readFileSync(cardsFile, 'utf8'))[0].fsrs
const card = C().cards[0].id
const mine = () => p.state().home.courses.find((c) => c.id === A).cards[0]
assert.ok(new Date(mine().next.easy) > new Date(mine().next.again), 'the dates under each rating come from the app server')
p.send({ type: 'review', course: A, id: card, rating: 'good' })
await wait(200)
assert.equal(onDisk().reps, 1, 'the FSRS library scheduled the card')
const due = onDisk().due
p.send({ type: 'review', course: A, id: card, rating: 'easy', practice: true })
await wait(150)
assert.equal(onDisk().due, due, 'practice never pushes a card further away')
p.send({ type: 'review', course: A, id: card, rating: 'again', practice: true })
await wait(150)
assert.ok(new Date(onDisk().due) <= new Date(), 'forgetting it in practice makes it ready today')
assert.equal(p.state().home.due.length, 1)
p.send({ type: 'review_undo', course: A, id: card })
await wait(150)
assert.equal(onDisk().due, due, 'one undo puts the last rating back')
p.send({ type: 'settings', voice: { style: 'dry', energy: 2, humor: 3, detail: 2 } })
await wait(200)
assert.ok(fs.existsSync(cardsFile + '.bak'), 'a backup is kept before overwriting')

// Restart the app server: everything saved is still there.
p.close()
await stopApp()
env.CHIRON_TODAY = '2030-01-02'
t = await tutor()
const opened = await t.call('open_course', { course: A })
assert.equal(opened.slides.length, total)
assert.equal(opened.slides[2].questions[0].attempts.length, 2)
assert.equal(opened.your_notes, 'next-time note: start with the hotspot')
assert.equal(opened.review_results_since_last_time[0].rating, 'good')
assert.equal(opened.learner_file, 'Prefers to be asked.')
assert.equal(opened.voice.style, 'dry', 'the voice setting is saved')
assert.equal(opened.today, '2030-01-02', 'the restarted app runs on the next day')
assert.match(opened.last_action, /^\d{4}-\d\d-\d\dT/, 'the last action is saved across a restart')
// A photo with a message is saved with the course and shown back; a spoken answer says so.
{
  const p = await page()
  p.send({ type: 'open', course: A })
  await t.next('course_opened')
  await wait(100)
  const C = () => p.state().course
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  p.send({ type: 'chat', course: A, text: 'Is my grip right?', photo: PNG })
  const ph = await t.next('chat_message')
  assert.equal(ph.body.photo.attached, false, 'in the terminal mode the picture cannot reach Chiron, and it is told so')
  const sent = C().chat.at(-1)
  assert.match(sent.photo, /^m\d+\.png$/)
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/photo/${A}/${sent.photo}`)).headers.get('content-type'), 'image/png')
  assert.doesNotMatch(await (await fetch(`http://127.0.0.1:${PORT}/photo/${A}/..%2Fcourse.json`)).text(), /"topics"/, 'the photo address cannot reach other files')
  assert.equal((await fetch(`http://127.0.0.1:${PORT}/photo/${A}/nope.png`)).status, 404)
  p.send({ type: 'chat', course: A, text: '', photo: 'data:text/html;base64,PGI+' })
  await wait(100)
  assert.equal(C().chat.at(-1).id, sent.id, 'something that is not a picture is not accepted')
  await t.call('say', { course: A, text: 'I can\'t see photos here.', expects_answer: false })
  // Spoken: words only. Timings are used only on a speaking-practice slide.
  p.send({ type: 'chat', course: A, text: 'so the plates pull apart', speech: { spoken: true, words: [{ text: 'so', start: 0, end: 0.2 }, { text: 'the', start: 0.3, end: 0.4 }, { text: 'plates', start: 2.4, end: 2.9 }] } })
  const sp = await t.next('chat_message')
  assert.match(sp.body.spoken.how, /never claim to judge accent/)
  assert.equal(sp.body.spoken.speaking_practice, undefined, 'no timings outside speaking practice')
  await t.call('say', { course: A, text: 'Yes.', expects_answer: false })
  p.close()
}

// A typed answer in review: Chiron's note goes to that card only, with a suggested rating.
{
  const pr = await page()
  const notes = []
  pr.ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.type === 'review_note') notes.push(m) })
  const k = pr.state().home.courses.find((c) => c.id === A).cards[0]
  pr.send({ type: 'review_check', course: A, id: k.id, answer: 'a plume of hot rock under the plate', check: 'chk-1' })
  const ev = await t.next('review_answer')
  assert.equal(ev.body.their_answer, 'a plume of hot rock under the plate')
  assert.equal(ev.body.front, k.front)
  assert.match((await t.call('say', { course: A, review_check: 'chk-1', text: 'Yes.', suggested: 'great' })).problem, /again, hard, good or easy/)
  const chatBefore = C().chat.length
  await t.call('say', { course: A, review_check: 'chk-1', text: 'Right, in your own words.', suggested: 'good' })
  await wait(100)
  assert.deepEqual(notes.map((n) => [n.check, n.card, n.suggested]), [['chk-1', k.id, 'good']])
  assert.equal(C().chat.length, chatBefore, 'the note is not added to the course conversation')
  assert.match((await t.call('say', { course: A, review_check: 'chk-1', text: 'again', suggested: 'good' })).problem, /no longer waiting/)
  pr.close()
}

// What's fading: ideas saved as data, grouped for the home page, refreshed by one right answer.
{
  const p3 = await page()
  const set = (iso) => fs.writeFileSync(NOW_FILE, iso)
  const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString()
  assert.match(String(opened.ideas_missing), /Fill them in/, 'an older course asks for its ideas once')
  const saved = await t.call('save_notes', { course: A, ideas: [
    { id: 'hotspot', name: 'Why the hotspot matters', topic: 'why-it-exists', status: 'solid', last_right: 'now' },
    { id: 'ash', name: 'Ice and ash', topic: 'why-it-exists', status: 'got_it', last_right: 'now' },
    { id: 'ridge', name: 'The ridge', topic: 'why-it-exists', status: 'learning' },
  ] })
  assert.equal(saved.ideas.find((i) => i.id === 'hotspot').status, 'got_it', 'an idea cannot be solid on the day it was got')
  const groups = () => Object.fromEntries(p3.state().home.courses.find((c) => c.id === A).ideas.map((i) => [i.id, i.group]))
  const look = async () => (p3.send({ type: 'refresh' }), await wait(150), groups())
  assert.deepEqual(await look(), { hotspot: 'fresh', ash: 'fresh' }, 'learning ideas are left out')
  assert.equal(JSON.stringify(p3.state().home.courses.find((c) => c.id === A).ideas).includes('last_right'), false, 'no dates or numbers reach the page')
  set(days(3)); assert.equal((await look()).ash, 'fading', 'got it: starting to fade after two days')
  set(days(8)); assert.equal((await look()).ash, 'refresh', 'and time for a refresh after seven')
  // Click it on the home page: Chiron hears, shows one question, and a right first answer makes it Fresh.
  p3.send({ type: 'open', course: A })
  await t.next('course_opened')
  p3.send({ type: 'refresh_idea', course: A, idea: 'ash' })
  const ev = await t.next('refresh_idea')
  assert.equal(ev.body.name, 'Ice and ash')
  assert.match((await t.call('show_slide', { course: A, kind: 'question', name: 'x', idea: 'nope', questions: [{ id: 'a', prompt: 'Why ash?', type: 'text' }] })).problem, /No idea/)
  const rq = await t.call('show_slide', { course: A, kind: 'question', name: 'Ash again', title: 'Ash again', idea: 'ash', questions: [{ id: 'a', prompt: 'Why so much ash under ice?', type: 'text' }] })
  await wait(100)
  assert.equal(p3.state().course.slides.at(-1).id, rq.slide, 'the question lands without another click')
  p3.send({ type: 'chat', course: A, text: 'Meltwater shatters the magma' })
  await t.next('chat_message')
  await t.call('respond', { course: A, slide: rq.slide, text: 'Yes.', verdict: 'right', expects_answer: false })
  assert.equal((await look()).ash, 'fresh', 'right on the first try: back to Fresh')
  set('')
  p3.close()
}
// Move the clock to tomorrow morning: the event says so, and the last action has not moved.
{
  const p2 = await page()
  p2.send({ type: 'chat', course: A, text: 'ok' }) // an action, at the real time
  await t.next('chat_message')
  const lastAct = (await t.call('open_course', { course: A })).last_action
  const tomorrow = new Date(Date.now() + 14 * 3600 * 1000)
  fs.writeFileSync(NOW_FILE, tomorrow.toISOString())
  p2.send({ type: 'open', course: A })
  const back = await t.next('course_opened')
  assert.equal(back.body.last_action, lastAct, 'opening the page is not an action')
  assert.ok(new Date(back.body.now) - new Date(back.body.last_action) > 13 * 3600 * 1000, 'now has moved on by a night')
  assert.match(back.body.time_since_last_action, /^1[34] h/, 'the gap is given in plain words')
  fs.writeFileSync(NOW_FILE, '')
  p2.close()
}
await t.call('update_map', { course: A, topics: [{ id: 'why-it-exists', status: 'solid' }] })
assert.equal((await t.call('open_course', { course: A })).course.topics[0].status, 'solid', 'right again on a later day: it becomes solid')

await t.client.close()
await stopApp()
fs.rmSync(DATA, { recursive: true, force: true })
console.log('smoke test passed')
process.exit(0)

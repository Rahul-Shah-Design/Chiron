// Slides-only layout: going back, side trips and editing a slide in place. Run with: npm test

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
const PORT = 4793
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'chiron-slides-test-'))
process.env.CHIRON_TODAY = '2030-01-01' // the app's idea of today, so the test can move to the next day
const NOW_FILE = path.join(DATA, 'test-now.txt') // empty until the test moves the clock
const env = { ...process.env, CHIRON_PORT: String(PORT), CHIRON_DATA: DATA, CHIRON_NOW_FILE: NOW_FILE, CHIRON_IMAGES_FAKE: '1', CHIRON_LAYOUT: 'slides' }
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


// Slides only: the learner can go back to an earlier slide and ask for something there.
// What this checks: a new slide lands straight after the slide they are on, their Next opens it from
// there, the lesson remembers the slide it was left on and Next takes them back to it, nothing they
// had not answered is skipped on the way, Chiron is told where they are with every event, and a
// question can be put on a slide that is already showing but never over an answer.

const t = await tutor()
const p = await page()
const C = () => p.state().course
const ids = () => C().slides.map((x) => x.id)
const slideOf = (id) => C().slides.find((x) => x.id === id)
const svg = '<svg viewBox="0 0 480 360"><rect width="480" height="360" fill="#eee"/></svg>'
const pic = { type: 'svg', svg, alt: 'a picture' }
const quietFor = async (ms = 250) => {
  await wait(ms)
  return t.events.splice(0)
}

p.send({ type: 'start', text: 'Trees' })
const A = (await t.next('new_course_request')).course
p.send({ type: 'open', course: A })
await t.next('course_opened')
const cal = await t.call('show_slide', { course: A, kind: 'calibration', name: 'Start', text: 'Quick ones.', questions: [{ prompt: 'Why?' }, { prompt: 'Which?', choices: ['a', 'b'], correct: 'a' }] })
p.send({ type: 'submit', course: A, slide: cal.slide, answers: { q1: { text: 'x' } } })
await t.next('calibration_submitted')
await t.call('respond', { course: A, slide: cal.slide, text: 'Good.', making_next: false })
await t.call('create_course', { course: A, title: 'Trees', takeaway_title: 'Walk checklist', topics: [{ title: 'Twigs' }, { title: 'Evergreens' }] })

// A normal run: each slide follows the one before, and Next on the newest slide opens it.
const s2 = await t.call('show_slide', { course: A, kind: 'explain', name: 'Paired', title: 'Paired or staggered', text: 'Two patterns.', visual: pic })
assert.equal(s2.follows, cal.slide)
assert.deepEqual(C().waiting, [{ after: cal.slide, topic: 'twigs' }], 'the page knows where a waiting slide sits, and nothing else about it')
p.send({ type: 'next', course: A, slide: cal.slide })
await wait(150)
assert.equal(C().live, s2.slide)
const s3 = await t.call('show_slide', { course: A, kind: 'question', name: 'Messier twig', title: 'A messier twig', visual: pic, questions: [{ prompt: 'Could this be a maple?', choices: ['Yes', 'No'], correct: 'No' }] })
p.send({ type: 'next', course: A, slide: s2.slide })
await wait(150)
p.send({ type: 'submit', course: A, slide: s3.slide, answers: { q1: { choice_index: slideOf(s3.slide).questions[0].choices.indexOf('No') } } })
await t.next('answer_submitted')
await t.call('respond', { course: A, slide: s3.slide, text: 'Right.', verdict: 'right', expects_answer: false })
const s4 = await t.call('show_slide', { course: A, topic: 'evergreens', kind: 'explain', name: 'Count needles', title: 'Count the needles', text: 'Bundles.', visual: pic, questions: [{ prompt: 'How many needles in a white pine bundle?' }] })
p.send({ type: 'next', course: A, slide: s3.slide })
await wait(150)
assert.equal(C().live, s4.slide)
assert.equal(C().current_topic, 'evergreens')
assert.equal(C().back_to, null)
await quietFor()

// They go back to an earlier slide in the first topic and ask for a drill there.
p.send({ type: 'view', course: A, tab: 'twigs', slide: s2.slide })
p.send({ type: 'chat', course: A, slide: s2.slide, text: 'Can we drill more of these?' })
const asked = await t.next('chat_message')
assert.equal(asked.body.where.learner_is_on.slide, s2.slide, 'every event says which slide the learner is on')
assert.equal(asked.body.where.lesson_is_on.slide, s4.slide, 'and which slide the lesson is on')
assert.equal(asked.body.where.learner_went_back, true)
assert.equal(asked.body.open_question, undefined, 'typing on an earlier slide is never taken as an answer to the open question elsewhere')
const dq = (situation, answer) => ({ situation, answer, reason: `because ${answer}` })
const drillIn = { about: 'Opposite or staggered', options: ['Opposite', 'Staggered'], questions: [dq('Maple', 'Opposite'), dq('Oak', 'Staggered'), dq('Ash', 'Opposite'), dq('Birch', 'Staggered'), dq('Dogwood', 'Opposite')], spares: [dq('Beech', 'Staggered'), dq('Elm', 'Staggered'), dq('Cherry', 'Staggered'), dq('Hickory', 'Staggered'), dq('Willow', 'Staggered')] }
const dr = await t.call('show_slide', { course: A, kind: 'drill', drill: drillIn })
assert.equal(dr.follows, s2.slide, 'the new slide follows the slide they asked on')
assert.match(dr.note, /their Next button there opens it/)
assert.deepEqual(C().waiting, [{ after: s2.slide, topic: 'twigs' }], 'in that slide\'s topic')
assert.equal(C().live, s4.slide, 'the lesson has not moved yet')
// Next on some other earlier slide is the page's business: nothing changes and nothing is asked of Chiron.
p.send({ type: 'next', course: A, slide: cal.slide })
assert.deepEqual(await quietFor(), [])
assert.equal(C().live, s4.slide)
// Next on the slide they asked on opens it, right there.
p.send({ type: 'next', course: A, slide: s2.slide })
await wait(150)
assert.deepEqual(ids(), [cal.slide, s2.slide, dr.slide, s3.slide, s4.slide], 'it sits straight after the slide they were on')
assert.equal(C().live, dr.slide)
assert.equal(C().back_to, s4.slide, 'the lesson remembers the slide it was left on')
assert.equal(C().current_topic, 'evergreens', 'a side trip does not move the course\'s place')
assert.equal(slideOf(s4.slide).questions[0].open, true, 'the question they had not answered is still open')
assert.equal(slideOf(s4.slide).questions[0].attempts.length, 0, 'and was not skipped')
assert.deepEqual(await quietFor(), [], 'opening a waiting slide needs nothing from Chiron')

// The drill runs; Chiron is told this is a side trip.
for (let i = 0; i < 5 && !slideOf(dr.slide).drill.done; i++) {
  const sit = slideOf(dr.slide).drill.current.situation
  p.send({ type: 'drill_answer', course: A, slide: dr.slide, answer: [...drillIn.questions, ...drillIn.spares].find((x) => x.situation === sit).answer })
  await wait(80)
}
const fin = await t.next('drill_finished')
assert.equal(fin.body.outcome, 'all_right')
assert.equal(fin.body.where.side_trip.left_the_lesson_at.slide, s4.slide, 'Chiron is told the lesson is waiting elsewhere')
assert.match(fin.body.how, /takes them back/)
await t.call('respond', { course: A, slide: dr.slide, text: 'All five.', making_next: false, expects_answer: false })
// With nothing more waiting, Next on the side trip goes back to where the lesson was left. No new slide is asked for.
p.send({ type: 'next', course: A, slide: dr.slide })
await wait(150)
assert.equal(C().live, s4.slide, 'back on the slide the lesson was left on')
assert.equal(C().back_to, null)
assert.equal(C().want_next, false)
assert.deepEqual(await quietFor(), [], 'going back asks nothing of Chiron')
// And the question there can still be answered.
p.send({ type: 'chat', course: A, slide: s4.slide, text: 'Five' })
const ans = await t.next('chat_message')
assert.equal(ans.body.open_question.slide, s4.slide)
assert.equal(ans.body.since_last.at(-1).kind, 'back_from_side_trip', 'Chiron hears about the trip back with the next thing that happens')
assert.equal(ans.body.where.side_trip, undefined)
await t.call('respond', { course: A, slide: s4.slide, text: 'Yes, five.', verdict: 'right', expects_answer: false, making_next: false })
assert.equal(slideOf(s4.slide).questions[0].attempts.at(-1).text, 'Five')

// A slide made for an earlier slide while the learner is somewhere else: Next there does not open
// it, but "New slide ready" does, and the slide they were on is left as it was.
const extra = await t.call('show_slide', { course: A, after: s2.slide, kind: 'explain', name: 'MAD', title: 'MAD', text: 'Maple, ash, dogwood.', visual: pic })
assert.equal(extra.follows, s2.slide)
assert.match(extra.note, /New slide ready/, 'Chiron is told the learner is not on that slide, so "click Next" would be wrong')
assert.deepEqual(C().waiting, [{ after: s2.slide, topic: 'twigs' }])
p.send({ type: 'next', course: A, slide: s4.slide, open: s2.slide })
await wait(150)
assert.deepEqual(ids(), [cal.slide, s2.slide, extra.slide, dr.slide, s3.slide, s4.slide])
assert.equal(C().live, extra.slide)
assert.equal(C().back_to, s4.slide)
assert.ok(!slideOf(s4.slide).passed, 'the slide they opened it from was not passed or skipped')
// Carrying on from the slide the lesson was left on ends the side trip and asks for the next slide there.
p.send({ type: 'next', course: A, slide: s4.slide })
const nx = await t.next('next')
assert.equal(nx.body.slide, s4.slide)
assert.equal(C().live, s4.slide)
assert.equal(C().back_to, null)
assert.equal(C().next_from, s4.slide)
const s5 = await t.call('show_slide', { course: A, kind: 'explain', name: 'Flat needles', title: 'Flat needles', text: 'Hemlock and fir.', visual: pic })
assert.equal(s5.follows, s4.slide, 'the slide they are waiting for follows the slide they clicked Next on')
assert.equal(C().live, s5.slide, 'and lands at once')
assert.equal(ids().at(-1), s5.slide)
await quietFor()

// Changing a slide where it is. A question can go on a slide that has none, on any slide they have seen.
assert.match((await t.call('edit_slide', { course: A, slide: s3.slide, question: { prompt: 'Again?' } })).problem, /already answered or skipped/, 'what the learner did is never changed')
assert.match((await t.call('edit_slide', { course: A, slide: dr.slide, question: { prompt: 'x' } })).problem, /cannot be edited/)
assert.match((await t.call('edit_slide', { course: A, slide: s2.slide, question: { prompt: 'Which?', choices: ['a', 'b'], correct: 'c' } })).problem, /exact text of one of the choices/)
p.send({ type: 'view', course: A, tab: 'twigs', slide: s2.slide })
p.send({ type: 'chat', course: A, slide: s2.slide, text: 'Ask me one about this picture' })
await t.next('chat_message')
const ed = await t.call('edit_slide', { course: A, slide: s2.slide, question: { prompt: 'Which side is opposite?', choices: ['Left', 'Right'], correct: 'Left' } })
assert.equal(ed.ok, true)
assert.match(ed.answer, /takes them back/)
assert.equal(slideOf(s2.slide).questions[0].open, true)
assert.equal(C().live, s2.slide, 'the lesson comes to the slide the question was put on')
assert.equal(C().back_to, s5.slide)
assert.equal(slideOf(s2.slide).questions[0].correct, undefined, 'the key stays off the page')
p.send({ type: 'submit', course: A, slide: s2.slide, answers: { q1: { choice_index: slideOf(s2.slide).questions[0].choices.indexOf('Left') } } })
const a2 = await t.next('answer_submitted')
assert.equal(a2.body.slide, s2.slide)
await t.call('respond', { course: A, slide: s2.slide, text: 'Yes.', verdict: 'right', expects_answer: false, making_next: false })
assert.match((await t.call('edit_slide', { course: A, slide: s2.slide, question: { prompt: 'Another?' } })).problem, /already answered or skipped/)
p.send({ type: 'next', course: A, slide: s2.slide })
await wait(150)
assert.equal(C().live, s5.slide, 'Next takes them back')
// A question nobody has answered can be replaced.
const s6 = await t.call('show_slide', { course: A, kind: 'question', name: 'Fir or hemlock', title: 'Fir or hemlock', visual: pic, questions: [{ prompt: 'Wich one?' }] })
p.send({ type: 'next', course: A, slide: s5.slide })
await wait(150)
assert.equal((await t.call('edit_slide', { course: A, slide: s6.slide, question: { prompt: 'Which one?' } })).ok, true)
assert.equal(slideOf(s6.slide).questions[0].prompt, 'Which one?')
assert.equal(C().live, s6.slide)
assert.equal(C().back_to, null, 'fixing the question on the slide the lesson is on moves nothing')
const kept = JSON.parse(fs.readFileSync(path.join(DATA, 'courses', A, 'slides.json'), 'utf8')).slides.find((x) => x.id === s6.slide)
assert.equal(kept.history.at(-1).questions[0].prompt, 'Wich one?', 'the earlier version is kept')

// All of it survives a restart.
await t.client.close()
await stopApp()
const t2 = await tutor()
const p2 = await page()
p2.send({ type: 'open', course: A })
await wait(300)
assert.equal(p2.state().course.live, s6.slide)
assert.deepEqual(p2.state().course.slides.map((x) => x.id), [cal.slide, s2.slide, extra.slide, dr.slide, s3.slide, s4.slide, s5.slide, s6.slide])

await t2.client.close()
await stopApp()
fs.rmSync(DATA, { recursive: true, force: true })
console.log('slides-only test passed')
process.exit(0)

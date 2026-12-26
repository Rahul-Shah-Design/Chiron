// Saved data. Everything lives in one folder on this computer:
//   data/learner.md                what carries across courses
//   data/app.json                  paths, home chat, last course
//   data/courses/<id>/course.json  map, statuses, takeaway, Chiron's notes
//   data/courses/<id>/slides.json  slides with answers, drafts, pins
//   data/courses/<id>/cards.json   flashcards and their review schedule
//   data/courses/<id>/chat.json    that course's chat
// Every write keeps the previous version beside it as .bak.

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export function createStore(dir) {
  const coursesDir = path.join(dir, 'courses')
  fs.mkdirSync(coursesDir, { recursive: true })

  function readJSON(file, fallback) {
    for (const f of [file, file + '.bak']) {
      try {
        return JSON.parse(fs.readFileSync(f, 'utf8'))
      } catch {}
    }
    return fallback
  }
  function writeFile(file, text) {
    const tmp = file + '.tmp'
    fs.writeFileSync(tmp, text)
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak')
    fs.renameSync(tmp, file)
  }
  const writeJSON = (file, data) => writeFile(file, JSON.stringify(data, null, 1))

  const app = readJSON(path.join(dir, 'app.json'), { paths: [], home_chat: [], last_course: null })
  const courses = new Map()
  for (const id of fs.readdirSync(coursesDir)) {
    const d = path.join(coursesDir, id)
    const meta = readJSON(path.join(d, 'course.json'), null)
    if (!meta) continue
    courses.set(id, {
      meta,
      deck: readJSON(path.join(d, 'slides.json'), { slides: [], drafts: [], pins: [], n: 0 }),
      cards: readJSON(path.join(d, 'cards.json'), []),
      chat: readJSON(path.join(d, 'chat.json'), []),
    })
  }

  // The channel server proves it is ours with this token. Web pages can't read it.
  const tokenFile = path.join(dir, '.bridge-token')
  if (!fs.existsSync(tokenFile)) fs.writeFileSync(tokenFile, crypto.randomBytes(24).toString('hex'))

  return {
    dir,
    app,
    courses,
    token: fs.readFileSync(tokenFile, 'utf8').trim(),
    courseDir: (id) => path.join(coursesDir, id),
    saveApp: () => writeJSON(path.join(dir, 'app.json'), app),
    // part: 'meta' | 'deck' | 'cards' | 'chat'
    save(id, part) {
      const c = courses.get(id)
      const file = { meta: 'course.json', deck: 'slides.json', cards: 'cards.json', chat: 'chat.json' }[part]
      fs.mkdirSync(path.join(coursesDir, id), { recursive: true })
      writeJSON(path.join(coursesDir, id, file), c[part])
    },
    removeCourse(id) {
      courses.delete(id)
      fs.rmSync(path.join(coursesDir, id), { recursive: true, force: true })
    },
    addCourse(meta) {
      courses.set(meta.id, { meta, deck: { slides: [], drafts: [], pins: [], n: 0 }, cards: [], chat: [] })
      for (const part of ['meta', 'deck', 'cards', 'chat']) this.save(meta.id, part)
      return courses.get(meta.id)
    },
    readLearner: () => {
      try {
        return fs.readFileSync(path.join(dir, 'learner.md'), 'utf8')
      } catch {
        return ''
      }
    },
    writeLearner: (text) => writeFile(path.join(dir, 'learner.md'), text),
    // A photo the learner attached to a message. Kept with the course; returns its file name.
    savePhoto(id, name, dataUrl) {
      const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl ?? '')
      if (!m || m[2].length > 6_000_000) return null
      const d = path.join(coursesDir, id, 'photos')
      fs.mkdirSync(d, { recursive: true })
      const file = `${name}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`
      fs.writeFileSync(path.join(d, file), Buffer.from(m[2], 'base64'))
      return file
    },
    photoPath: (id, file) => (/^[\w-]+\.(jpg|png|webp)$/.test(file) && courses.has(id) ? path.join(coursesDir, id, 'photos', file) : null),
    savePinImage(id, n, dataUrl) {
      const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl ?? '')
      if (!m) return null
      const d = path.join(coursesDir, id, 'pins')
      fs.mkdirSync(d, { recursive: true })
      const file = path.join(d, `pin-${n}.png`)
      fs.writeFileSync(file, Buffer.from(m[1], 'base64'))
      return file
    },
  }
}

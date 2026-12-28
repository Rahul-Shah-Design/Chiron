// Real photos for slides. Chiron asks a source for candidates, looks at them, and picks one; the
// app keeps the file and shows it with its credit. The sources themselves are in ./sources/, one
// file each, with their own license rules.

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { REGISTRY, SOURCES, sourceOf } from './sources/index.js'

export { SOURCES }
export const IMAGES = {
  per_search: 6,
  width: 640, // big enough to judge and to show; small enough to send six at once
  max_bytes: 900_000,
  timeout_ms: 9000,
}
// Sites such as Wikimedia ask automated tools to say who they are and how to reach them, and are
// stricter with ones that don't. A contact address in keys.json ("contact") is added here.
const AGENT = 'ChironStudio/1 (a personal learning app on one computer'

export function createImages(dataDir, log = () => {}, keysFile = null) {
  const dir = path.join(dataDir, 'images')
  const indexFile = path.join(dir, 'index.json')
  fs.mkdirSync(dir, { recursive: true })
  let index = {}
  try {
    index = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  } catch {}
  const saveIndex = () => fs.writeFileSync(indexFile, JSON.stringify(index, null, 1))
  // Keys for the sources that need one, read fresh each time so adding one needs no restart.
  const keys = () => {
    try {
      return JSON.parse(fs.readFileSync(keysFile, 'utf8'))
    } catch {
      return {}
    }
  }

  const agent = () => `${AGENT}${keys().contact ? `; ${String(keys().contact).slice(0, 80)}` : ''})`
  const get = async (url, as = 'json', headers = {}) => {
    const host = new URL(url).host
    const r = await fetch(url, { headers: { 'User-Agent': agent(), ...headers }, signal: AbortSignal.timeout(IMAGES.timeout_ms) })
    if (r.status === 429) throw new Error(`${host} is limiting requests right now`)
    if (!r.ok) throw new Error(`${host} answered ${r.status}`)
    if (as !== 'json') return Buffer.from(await r.arrayBuffer())
    const text = await r.text()
    try {
      return JSON.parse(text)
    } catch {
      // Some services answer a refusal in plain words with a normal status.
      throw new Error(/too many requests|rate limit/i.test(text) ? `${host} is limiting requests right now` : `${host} did not answer with data`)
    }
  }
  const post = async (url, form) => {
    const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': agent(), 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(IMAGES.timeout_ms) })
    if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`)
    return r.json()
  }

  return {
    // Which sources can be used right now, for the tool's description and its refusals.
    sources: () => REGISTRY.map((s) => ({ id: s.id, name: s.name, covers: s.covers, query: s.query, trust: s.trust, ready: !s.key || !!keys()[s.key] })),
    // Candidates for Chiron to look at. Each is downloaded and kept, so the one it picks is the
    // one the learner sees.
    async search({ query, source, count }) {
      const want = Math.max(1, Math.min(12, Number(count) || IMAGES.per_search)) // six for a slide; up to twelve when choosing a set for the recognition game
      const src = sourceOf(source)
      if (process.env.CHIRON_IMAGES_FAKE) {
        // For the tests: no network, one tiny picture per word of the query.
        const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
        return query.split(/\s+/).map((w) => {
          const id = crypto.createHash('sha1').update(`${source}:${w}`).digest('hex').slice(0, 12)
          fs.writeFileSync(path.join(dir, `${id}.png`), Buffer.from(png, 'base64'))
          index[id] = { file: `${id}.png`, title: w, credit: '© A Tester', license: 'CC-BY', page: 'https://example.org/x', source: src.name, query }
          saveIndex()
          return { id, ...index[id], identified: 'test', data: png, mimeType: 'image/png' }
        })
      }
      const key = src.key ? keys()[src.key] : null
      if (src.key && !key) throw new Error(`${src.name} needs a free key that hasn't been added (see README, "Sourced photos")`)
      const found = (await src.search(query, { get, post, log, key, limit: want, width: IMAGES.width })).slice(0, want * 2)
      const out = []
      for (const c of found) {
        if (out.length >= want) break
        try {
          const id = crypto.createHash('sha1').update(c.url).digest('hex').slice(0, 12)
          if (!index[id]) {
            const bytes = await get(c.url, 'bytes', c.headers)
            if (bytes.length > IMAGES.max_bytes) continue
            const png = bytes[0] === 0x89 && bytes[1] === 0x50
            if (!png && !(bytes[0] === 0xff && bytes[1] === 0xd8)) continue // only real JPEG and PNG files are kept
            const file = `${id}.${png ? 'png' : 'jpg'}`
            fs.writeFileSync(path.join(dir, file), bytes)
            index[id] = { file, title: c.title, credit: c.credit, license: c.license, page: c.page, source: src.name, query, found: new Date().toISOString() }
          }
          const { file } = index[id]
          out.push({ id, title: c.title, credit: c.credit, license: c.license, page: c.page, source: src.name, identified: c.note, data: fs.readFileSync(path.join(dir, file)).toString('base64'), mimeType: file.endsWith('.png') ? 'image/png' : 'image/jpeg' })
        } catch (err) {
          log(`image skipped: ${err.message}`)
        }
      }
      saveIndex()
      return out
    },
    get: (id) => index[id] ?? null,
    pathOf: (file) => (/^[a-f0-9]{12}\.(jpg|png)$/.test(file) ? path.join(dir, file) : null),
  }
}

// The recognition game: by sight, by ear and exact match. The game itself is one fixed page,
// server/recognize.html, shared with the teachme skill. Chiron supplies a deck; this file checks
// the deck, turns picture ids into the files the page loads, and serves the page with the deck and
// the learner's saved place in it. The deck never goes to the lesson page, only into the game's frame.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'recognize.html')

// Returns { deck } ready for the page, or { problems }. `image(id)` gives a found picture, or null.
export function prepareDeck(input, image) {
  const problems = []
  const warnings = []
  const d = input && typeof input === 'object' ? input : {}
  const exact = d.kind === 'exact'
  const items = Array.isArray(d.items) ? d.items : []
  const ids = items.map((x) => x?.id)
  const known = Array.isArray(d.known) ? d.known : []
  const groups = Array.isArray(d.groups) ? d.groups : []
  const flat = groups.flat()
  if (items.length < 2) problems.push('recognize.items needs at least two things to tell apart.')
  if (new Set(ids).size !== ids.length || ids.some((x) => !/^[a-z0-9-]{1,30}$/.test(x ?? ''))) problems.push('Each item needs its own id: lowercase letters, digits and hyphens.')
  for (const i of ids) if (!flat.includes(i) && !known.includes(i)) problems.push(`${i} is in no group and not in known.`)
  for (const i of [...flat, ...known]) if (!ids.includes(i)) problems.push(`${i} is named in groups or known but is not an item.`)
  if (flat.some((i) => known.includes(i))) problems.push('An item in known must not also be in a group: known ones skip their introduction.')
  if (groups.length && known.length < 2 && groups[0].length !== 2) problems.push('Start with two: the first group must hold exactly two items.')
  for (const g of groups) if (g.length > 2) problems.push(`Group ${JSON.stringify(g)} has more than two. Three look-alikes come in as the easiest two, then the third.`)
  const out = items.map((it) => {
    const media = []
    for (const id of it.photos ?? []) {
      const im = image(id)
      if (!im) { problems.push(`${it.id}: no picture "${id}". Use ids from find_images.`); continue }
      media.push({ file: `/image/${im.file}`, credit: `${im.credit}${/CC|public/i.test(im.credit) ? '' : ` (${im.license})`} · ${im.source}`, link: im.page, ...(it.spots?.[id] ? { spot: it.spots[id] } : {}), ...(it.photo_notes?.[id] ? { note: String(it.photo_notes[id]).slice(0, 80) } : {}) })
    }
    const lab = Math.max(1, Math.min(2, it.labeled ?? 1))
    if (!exact) {
      if (media.length - lab < 3) problems.push(`${it.id}: ${media.length} photos. By sight needs the labeled ${lab === 1 ? 'one' : 'two'} plus at least three new ones, better eight or more.`)
      else if (media.length - lab < 8) warnings.push(`${it.id}: examples will repeat after ${media.length - lab} questions.`)
    } else if (!media.length && !it.beeps) problems.push(`${it.id}: an exact-match item needs a photo or beeps.`)
    if (it.beeps && !/^[.\- ]+$/.test(it.beeps)) problems.push(`${it.id}: beeps is dots, dashes and spaces only.`)
    if (it.like && !ids.includes(it.like)) problems.push(`${it.id}: like names ${it.like}, which is not an item.`)
    if (!it.name?.trim()) problems.push(`${it.id}: needs a name.`)
    const s = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined)
    return { id: it.id, name: s(it.name, 40), like: it.like, labeled: lab, fact: s(it.fact, 140), say: s(it.say, 140), beeps: it.beeps, show: s(it.show, 12), media }
  })
  const pairs = (Array.isArray(d.pairs) ? d.pairs : []).map((p) => ({ a: p.a, b: p.b, tell: String(p.tell ?? '').slice(0, 160), a_is: p.a_is ? String(p.a_is).slice(0, 60) : undefined, b_is: p.b_is ? String(p.b_is).slice(0, 60) : undefined }))
  for (const p of pairs) if (!ids.includes(p.a) || !ids.includes(p.b) || !p.tell) problems.push(`A pair needs a, b (item ids) and tell. Got ${JSON.stringify(p)}.`)
  if (!exact) for (const g of groups) if (g.length === 2 && !pairs.some((p) => [p.a, p.b].sort().join() === [...g].sort().join())) problems.push(`${g.join(' and ')} come in together as look-alikes, so they need a pair with a tell: the one difference that settles it.`)
  if (problems.length) return { problems }
  return { warnings, deck: { title: String(d.title ?? 'Recognize').slice(0, 60), kind: exact ? 'exact' : 'sight', prompt: d.prompt ? String(d.prompt).slice(0, 60) : undefined, known, explain_first: !!d.explain_first, groups, items: out, pairs } }
}

export function page(deck, id, state) {
  const safe = (v) => JSON.stringify(v ?? null).replace(/</g, '\\u003c')
  return fs.readFileSync(TEMPLATE, 'utf8').replace('/*DECK*/null', safe({ ...deck, id, host: true })).replace('/*STATE*/null', safe(state)).replace('<title>Recognize</title>', `<title>${String(deck.title).replace(/[<&]/g, '')}</title>`)
}

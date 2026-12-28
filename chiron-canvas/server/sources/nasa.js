// NASA Image and Video Library: space, spaceflight, aeronautics, Earth from orbit.
export default {
  id: 'nasa',
  name: 'NASA Image and Video Library',
  covers: 'Space and spaceflight: planets, moons, galaxies, telescopes, spacecraft, rockets, launches, astronauts, Earth from orbit, aeronautics.',
  query: 'Plain search words, the object or mission by name ("Saturn rings", "Apollo 11 lunar module").',
  trust: 'High. Captions are NASA\'s own. Many pictures are false-color, composites or artist\'s concepts: read the title, and say so on the slide when it is one.',
  // NASA's own work is generally not under copyright. The search gives no license field, so
  // anything that mentions a copyright is left out (some pictures come from partners).
  licenses: 'NASA media usage guidelines: generally not under copyright',
  key: null,
  checked: '2026-12-26',

  async search(query, { get, limit }) {
    const d = await get(`https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=${limit * 3}`)
    return (d.collection?.items ?? [])
      .map((i) => ({ x: i.data?.[0], links: (i.links ?? []).filter((l) => l.render === 'image' || /\.(jpg|png)$/i.test(l.href)).map((l) => l.href) }))
      .filter(({ x, links }) => x?.nasa_id && links.length && !/©|copyright|\(c\)|all rights reserved/i.test(`${x.description ?? ''} ${x.photographer ?? ''} ${x.secondary_creator ?? ''}`))
      .map(({ x, links }) => ({
        url: links.find((h) => /~medium\./.test(h)) ?? links.find((h) => /~small\./.test(h)) ?? links.find((h) => /~thumb\./.test(h)) ?? links[0],
        title: String(x.title).slice(0, 120),
        credit: (x.photographer || x.secondary_creator || `NASA${x.center ? `/${x.center}` : ''}`).slice(0, 120),
        license: 'NASA (generally public domain)',
        page: `https://images.nasa.gov/details/${encodeURIComponent(x.nasa_id)}`,
        note: 'NASA caption. May be false color, a composite or an artist\'s concept: check the title',
      }))
      .filter((c) => !/~orig\./.test(c.url)) // an original can be huge; skip a picture that has nothing smaller
  },
}

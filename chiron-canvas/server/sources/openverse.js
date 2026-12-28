// Openverse: a search across many open collections at once (Flickr, museums, Commons and more).
// The catch-all, for when the dedicated source and Commons have nothing good.
//
// It needs a free key. Without one Openverse allows 10 searches a day, shared by everyone on the
// same network (measured 2026-12-26), which is too few to rely on. See README, "Sourced photos".
let token = null

export default {
  id: 'openverse',
  name: 'Openverse',
  covers: 'A wide net over many open collections, mostly Flickr photos: everyday things, places, events, objects. Use it after the dedicated source and Commons.',
  query: 'Two or three plain search words.',
  trust: 'Low. Titles and tags come from whoever posted the picture. Judge the picture yourself.',
  licenses: ['cc0', 'pdm', 'by', 'by-sa', 'by-nc', 'by-nc-sa'], // "nc": remove before Chiron is shared or sold. No "nd" (no-derivatives) licenses.
  key: 'openverse', // keys.json: { "openverse": { "client_id": "...", "client_secret": "..." } }
  checked: '2026-12-26', // run live with a registered key: token exchange, search and thumbnails all work

  async search(query, { get, limit, key, post }) {
    if (!token || token.until < Date.now()) {
      const t = await post('https://api.openverse.org/v1/auth_tokens/token/', { grant_type: 'client_credentials', client_id: key.client_id, client_secret: key.client_secret })
      token = { value: t.access_token, until: Date.now() + Math.max(60, (t.expires_in ?? 3600) - 120) * 1000 }
    }
    const d = await get(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&license=${this.licenses.join(',')}&page_size=${limit * 2}&mature=false`, 'json', { Authorization: `Bearer ${token.value}` })
    return (d.results ?? [])
      .filter((r) => r.thumbnail && r.foreign_landing_url)
      .map((r) => ({
        url: r.thumbnail,
        headers: { Authorization: `Bearer ${token.value}` },
        title: String(r.title ?? 'Untitled').slice(0, 120),
        credit: (r.creator || r.source || 'Unknown').slice(0, 120),
        license: `${r.license === 'pdm' ? 'Public domain' : `CC ${String(r.license).toUpperCase()}`}${r.license_version ? ` ${r.license_version}` : ''}`,
        page: r.foreign_landing_url,
        note: `from ${r.source ?? 'an open collection'}, labelled by whoever posted it: look closely`,
      }))
  },
}

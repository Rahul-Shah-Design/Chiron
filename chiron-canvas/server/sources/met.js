// The Metropolitan Museum of Art, Open Access: art and historical objects.
export default {
  id: 'met',
  name: 'The Met Open Access',
  covers: 'Art and made objects up to the early 1900s: paintings, prints, sculpture, ceramics, textiles, armor, musical instruments, ancient and world art. Little modern art (still in copyright).',
  query: 'The artist, the work or the kind of object ("Hokusai wave", "Greek red-figure vase").',
  trust: 'High for what the object is: these are the museum\'s catalog records. The search is loose, so check that the title and maker are the ones you meant.',
  licenses: 'CC0, public-domain works only', // the search is limited to isPublicDomain
  key: null,
  checked: '2026-12-26', // search moved to /v1.1 on 2026-10-01

  async search(query, { get, limit, log }) {
    const ids = (await get(`https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&isPublicDomain=true&q=${encodeURIComponent(query)}`)).objectIDs ?? []
    const objects = await Promise.all(
      ids.slice(0, limit * 2).map((id) => get(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`).catch((err) => (log(`Met object ${id}: ${err.message}`), null))),
    )
    return objects
      .filter((o) => o?.isPublicDomain && o.primaryImageSmall)
      .map((o) => ({
        url: o.primaryImageSmall,
        title: [o.title, o.artistDisplayName, o.objectDate].filter(Boolean).join(', ').slice(0, 140),
        credit: 'The Metropolitan Museum of Art',
        license: 'CC0',
        page: o.objectURL,
        note: 'museum catalog record',
      }))
  },
}

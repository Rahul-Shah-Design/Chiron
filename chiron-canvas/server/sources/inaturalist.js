// iNaturalist: living things.
const credit = (a) => a?.replace(/^\(c\)\s*/, '© ').replace(/,?\s*(some|no) rights reserved.*$/i, '').slice(0, 120) || 'iNaturalist'

export default {
  id: 'inaturalist',
  name: 'iNaturalist',
  covers: 'Anything alive: birds, insects, plants, fungi, mammals, fish, reptiles.',
  query: 'A species, by scientific name if you know it ("Cardinalis cardinalis"), or a common name.',
  trust: 'High. The first pictures were chosen by curators to represent the species; the rest are observations whose identification other people confirmed. Still look: some show an odd individual, two species, or a strange setting.',
  // "nc" licenses allow non-commercial use only. Fine for a personal learning tool. Remove them
  // before Chiron is shared or sold.
  licenses: ['cc0', 'cc-by', 'cc-by-sa', 'cc-by-nc', 'cc-by-nc-sa'],
  key: null,
  checked: '2026-12-26',

  async search(query, { get, limit, log }) {
    // First the photos the curators chose for the species: usually clear, field-guide views.
    let curated = []
    try {
      const t = (await get(`https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(query)}&per_page=1`)).results?.[0]
      const full = t && (await get(`https://api.inaturalist.org/v1/taxa/${t.id}`)).results?.[0]
      curated = (full?.taxon_photos ?? [])
        .map((x) => x.photo)
        .filter((p) => p?.medium_url && this.licenses.includes(p.license_code))
        .map((p) => ({
          url: p.medium_url,
          title: `${full.preferred_common_name ?? full.name} (${full.name})`,
          credit: credit(p.attribution),
          license: p.license_code.toUpperCase(),
          page: `https://www.inaturalist.org/photos/${p.id}`,
          note: 'chosen by iNaturalist curators to represent this species',
        }))
    } catch (err) {
      log(`iNaturalist species photos: ${err.message}`)
    }
    if (curated.length >= limit) return curated
    // Then well-liked research-grade observations, to give a choice.
    const d = await get(`https://api.inaturalist.org/v1/observations?taxon_name=${encodeURIComponent(query)}&quality_grade=research&photos=true&photo_license=${this.licenses.join(',')}&per_page=${limit * 2}&order_by=votes`)
    return d.results
      .filter((o) => o.photos?.[0]?.url && o.taxon)
      .map((o) => ({
        url: o.photos[0].url.replace(/\/square\.(\w+)$/, '/medium.$1'),
        title: `${o.taxon.preferred_common_name ?? o.taxon.name} (${o.taxon.name})`,
        credit: credit(o.photos[0].attribution),
        license: (o.photos[0].license_code ?? '').toUpperCase(),
        page: o.uri,
        note: 'research grade: the identification was confirmed by other people',
      }))
      .reduce((all, c) => (all.some((x) => x.url === c.url) ? all : [...all, c]), curated)
  },
}

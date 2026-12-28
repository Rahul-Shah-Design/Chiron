// Wikimedia Commons: the general source. For most subjects there is no better open one.
const strip = (html) => String(html ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120)

export default {
  id: 'commons',
  name: 'Wikimedia Commons',
  covers: 'Everything without a source of its own: places, buildings, vehicles, tools, food, rocks and minerals, historical photos, public-domain anatomy plates.',
  query: 'Two or three plain search words, not a sentence ("granite rock", "Hagia Sophia interior").',
  trust: 'Low. Titles and descriptions are written by whoever uploaded the file and are checked by nobody. Similar names bring back the wrong thing (a search for one Hagia Sophia returns two others). Judge the picture yourself and read the title.',
  licenses: /^(cc0|public domain|pd\b|cc[ -]by(-sa)?[ -]\d)/i, // no non-commercial or no-derivatives licenses exist on Commons
  key: null,
  checked: '2026-12-26',

  async search(query, { get, limit, width }) {
    const d = await get(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&gsrnamespace=6&gsrlimit=${limit * 5}&prop=imageinfo&iiprop=url%7Cextmetadata%7Cmime&iiurlwidth=${width}&format=json`)
    if (d.error) throw new Error(`Wikimedia Commons: ${String(d.error.info ?? d.error.code).slice(0, 100)}`)
    return Object.values(d.query?.pages ?? {})
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((p) => ({ p, i: p.imageinfo?.[0], m: p.imageinfo?.[0]?.extmetadata ?? {} }))
      .filter(({ i, m }) => i?.thumburl && /^image\/(jpeg|png)$/.test(i.mime) && this.licenses.test(m.LicenseShortName?.value ?? ''))
      .map(({ p, i, m }) => ({
        url: i.thumburl,
        title: p.title.replace(/^File:/, '').replace(/\.\w+$/, '').slice(0, 120),
        credit: strip(m.Artist?.value) || 'Wikimedia Commons',
        license: m.LicenseShortName.value,
        page: i.descriptionurl,
        note: 'labelled by the uploader, not checked by anyone: look closely',
      }))
  },
}

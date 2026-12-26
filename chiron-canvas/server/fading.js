// What's fading. Every number for the home page's Fresh / Starting to fade / Time for a refresh
// groups lives here, and nowhere else.
import { fsrs } from 'ts-fsrs'

export const FADING = {
  // An idea with flashcards: the chance of remembering its weakest card, from ts-fsrs.
  cards: { fresh: 0.9, fading: 0.7 }, // 90% or more: Fresh. 70 to 90%: Starting to fade. Lower: Time for a refresh.
  // An idea without flashcards: days since they last got it right without help.
  days: {
    got_it: { fresh: 2, fading: 7 }, // Fresh up to 2 days, Starting to fade up to 7, then Time for a refresh
    solid: { fresh: 14, fading: 45 },
  },
  shown_under_refresh: 3, // the rest are behind "See all"
}
export const GROUPS = ['fresh', 'fading', 'refresh']

const scheduler = fsrs()
const DAY = 86_400_000

// idea: { status, last_right, cards: [ids] }. cards: the course's cards. Returns a group, or null
// when the idea is left out ("learning", or nothing to go on yet).
export function groupOf(idea, cards, now = new Date()) {
  const rule = FADING.days[idea.status]
  if (idea.status === 'refresh') return 'refresh'
  if (!rule) return null
  const right = idea.last_right ? new Date(idea.last_right) : null
  const reviewed = (idea.cards ?? []).map((id) => cards.find((k) => k.id === id)).filter((k) => k?.fsrs?.last_review)
  if (reviewed.length) {
    const weakest = reviewed.map((k) => ({ k, r: scheduler.get_retrievability({ ...k.fsrs, due: new Date(k.fsrs.due), last_review: new Date(k.fsrs.last_review) }, now, false) })).sort((a, b) => a.r - b.r)[0]
    // Right without help more recently than that card was last reviewed: go by that instead.
    if (!(right && right > new Date(weakest.k.fsrs.last_review))) return weakest.r >= FADING.cards.fresh ? 'fresh' : weakest.r >= FADING.cards.fading ? 'fading' : 'refresh'
  }
  if (!right) return null
  const days = (now - right) / DAY
  return days <= rule.fresh ? 'fresh' : days <= rule.fading ? 'fading' : 'refresh'
}

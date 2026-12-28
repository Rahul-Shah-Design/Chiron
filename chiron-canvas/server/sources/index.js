// The registry of image sources. One file per source. Each says what it covers, how to search it,
// which licenses pass, and how far its labels can be trusted. The order here is the order Chiron
// is told to try them in: the dedicated sources first, then the general one, then the wide net.
//
// To add a source: write a file like the others, add it here, add its row to "Which source" in
// .claude/skills/chiron-canvas/references/slides.md, and note it in docs/image-sources.md. Check
// its license terms yourself first. A source that can't say what license each picture has doesn't
// belong here.

import inaturalist from './inaturalist.js'
import nasa from './nasa.js'
import met from './met.js'
import commons from './commons.js'
import openverse from './openverse.js'

export const REGISTRY = [inaturalist, nasa, met, commons, openverse]
export const SOURCES = REGISTRY.map((s) => s.id)
export const sourceOf = (id) => REGISTRY.find((s) => s.id === id)

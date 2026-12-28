# Image sources

Chiron puts real photos on slides with `find_images`. This file is the record of which sources it may use, why each is there, and which were considered and left out. The sources themselves are code: one file each in `server/sources/`, listed in `server/sources/index.js`.

Last reviewed: 2026-12-26.

## The rule for a source

A source belongs in the registry only if all of these hold:

1. It says what license each picture has, or everything in it is under one open license.
2. It can be searched by a program, within limits that one person's use fits under.
3. It is better than Wikimedia Commons for some subject: more trustworthy labels, cleaner pictures, or pictures Commons doesn't have.

Each source file states what it covers, how to search it, which licenses pass, how far its labels can be trusted, and the date it was last checked.

## In the registry

| Source | For | Why it beats Commons | Licenses | Key | Tested |
| --- | --- | --- | --- | --- | --- |
| iNaturalist | Living things | Identifications confirmed by other people; curators pick representative photos | CC0, CC BY, CC BY-SA, and the non-commercial ones | None | Live, 2026-12-26 |
| NASA Image and Video Library | Space, spaceflight, aeronautics | NASA's own captions; the real mission pictures | Generally not under copyright. The search has no license field, so anything mentioning a copyright is skipped | None | Live, 2026-12-26 |
| The Met Open Access | Art and historical objects | Museum catalog records | CC0, public-domain works only | None | Live, 2026-12-26 |
| Wikimedia Commons | Everything else | It is the baseline | CC0, public domain, CC BY, CC BY-SA | None | Live, 2026-12-26. It limited requests later the same day |
| Openverse | A wide net when the others have nothing | Searches many collections at once, mostly Flickr | CC0, public domain, CC BY, CC BY-SA, and the non-commercial ones | Free key needed (in `keys.json`) | Live with a registered key, 2026-12-26. Without a key it allows 10 searches a day. Labels are loose: "espresso machine" returned a toy one and a water heater |

**Non-commercial licenses** (CC BY-NC) are allowed on iNaturalist and Openverse because Chiron is for personal use. They must be removed, in those two source files, before Chiron is shared or sold.

## Considered and left out

| Source | For | Why not |
| --- | --- | --- |
| NLM Open-i | Clinical and biomedical images | Licenses vary article by article, and Chiron can't verify that a radiograph or scan shows what its caption says. A wrong clinical image is worse than none. Revisit only for a real course, with a person checking the images |
| Radiopaedia | Radiology | CC BY-NC-SA, but no public search for programs, and the same verification problem |
| Unsplash, Pexels, Pixabay | Stock photos | Their own licenses, not Creative Commons; keys required; labels are loose tags. Nothing here that Commons and Openverse don't cover |
| Flickr | Everyday photos | Reached through Openverse. Its own search needs a key |
| Macaulay Library, eBird | Birds | Not openly licensed |
| Google or Bing image search | Everything | No license information, so nothing from it could be shown |
| Europeana, DPLA | Cultural heritage across many institutions | Likely good for history. Not yet checked: licenses vary by item, and both need a key |
| GBIF | Biodiversity across many collections | Not yet checked. iNaturalist already feeds it and has the confirmed identifications |
| Smithsonian Open Access, Art Institute of Chicago, Rijksmuseum, Cleveland Museum of Art | Art, natural history, design | Likely good, and CC0. Not added because the Met covers the need so far. Add one when a course needs what the Met lacks |
| ESA, ESO, Hubble sites | Space | Openly licensed (CC BY), but no search for programs that was checked. NASA covers most of the need |

## Subjects with no dedicated source

For these, Commons is the best open source there is, or Chiron should draw:

- **Cars and other vehicles, architecture, tools, food, rocks and minerals, everyday objects:** Commons.
- **Anatomy:** the good modern atlases are in copyright. Commons has public-domain plates (Gray's Anatomy, 1918). A drawing is usually clearer for teaching.
- **Clinical medicine:** none, on purpose. See Open-i above.
- **Modern art, film, product design, logos, anything recent and commercial:** in copyright. Chiron describes it or links to it.
- **People:** no photos of private people. Public figures only from Commons, and only when the lesson is about them.

## Adding a source

1. Read its terms yourself. Confirm the license of each picture can be known.
2. Write `server/sources/<id>.js` like the others, with `covers`, `query`, `trust`, `licenses` and `checked`.
3. Add it to `server/sources/index.js`, in the order Chiron should try it.
4. Add its row to "Which source" in `.claude/skills/chiron-canvas/references/slides.md`.
5. Add it to this file. `npm test` fails if a source is missing from the skill or from here.
6. Try it on five real searches and look at what comes back before trusting it.

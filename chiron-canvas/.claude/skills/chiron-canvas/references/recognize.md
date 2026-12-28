# By sight, by ear, exact match, by feel

Open this before the first idea of any of these kinds.

## The game does the drilling

By sight, by ear and exact match run in the app's game: `show_slide` with `kind: "recognize"`. It takes over the middle of the app. You supply a deck and the app runs these rules, so never re-run them with question slides or drills:

- Starts with two, each shown with its name, with no list of features. Known ones skip that and are quizzed.
- A new example every question, never a labeled one. Newest and most-missed come up most, look-alikes stay close together, and the order isn't predictable.
- After a miss: both side by side, the one difference marked, and their own note to change.
- The next group comes in once the newest are right twice in a row and the older ones are holding. Around six in play, the older ones have to be quick too.
- "Got it" is two in a row for each one, with at least four in play. With fewer, right answers only bring in the next group.
- A harder round at the end (quick looks, far away, or faster sound). It pauses at about 60 questions and offers to carry on later. These take the place of the usual drill limits.
- The learner can say "I already know some of these" inside the game.
- No points or streaks on screen.

## Your part

1. **After the opening question, skip "Where you're at".** The game's first questions do that job. What they said they already know goes in `known`.
2. **Choose the set and the order** by what gets confused together, as `groups`:
   - Two look-alikes: one group of two.
   - Three look-alikes: the two easiest to tell apart, then the third alone.
   - Looks like one they already have: alone, with `like` naming that one, so it comes in beside it.
   - Looks like nothing else: alone.
   - The first group is always two, unless they already know two or more.
3. **Find photos:** `find_images` with `count: 12`, once or twice per thing, by the source table in `references/slides.md` (the scientific name for living things).
4. **Look at every candidate** and choose by eye. Rules below.
5. **Write the deck.** For each look-alike pair, one `tell`: the single difference that settles it, in one sentence, with `a_is` and `b_is` saying in a few words what each one shows there. Put a spot on each labeled photo where that difference shows (`spots`, x and y from 0 to 1). `fact` is one line for the end of the game.
6. **Show it:** `show_slide` with `kind: "recognize"` and `recognize: <deck>`, and nothing else on the slide. Fix every problem the tool reports. One line with it is enough: "Two birds to start. Guess, and it'll show you the difference when you miss."
7. **Stay out of it.** The game gives its own feedback, so no `respond` while it runs. Answer questions with `say`.
8. **`recognize_report`** arrives when they pause, reach about 60 or finish. `respond` on that slide with one or two sentences on what you saw, then carry on. Take statuses from `results`: `got_it` only where it says so, `solid` only where it says "right again on a later day". Save each thing as an idea yourself with `save_notes`: the app doesn't do it for this slide. For a pair under "Mixed up", check their note against your `tell`.
9. **More to add later:** a new recognize slide for the new ones, with the ones they have in `known`.

```json
{"title":"Trail birds","kind":"sight","prompt":"Which bird is this?","known":["cardinal"],
 "groups":[["chickadee","titmouse"],["nuthatch"],["robin"]],
 "items":[{"id":"chickadee","name":"Black-capped Chickadee","labeled":2,"photos":["3f9a1c0b7e21","b04d77a19c5e","91e2aa40d3f8","c7705be12a66"],"spots":{"3f9a1c0b7e21":[0.37,0.38]},"fact":"Its call gets more dees when it's alarmed."},
          {"id":"nuthatch","name":"White-breasted Nuthatch","like":"chickadee","photos":["0ad4e9f31b72","5e18c2d9a04f"],"photo_notes":{"5e18c2d9a04f":"A juvenile."}}],
 "pairs":[{"a":"chickadee","b":"titmouse","tell":"Look under the bill.","a_is":"Black bib","b_is":"Plain pale throat"}]}
```

`photos` are picture ids from `find_images`. The first `labeled` of them (one or two) are shown with the name. The rest are the new examples. In an explain-first course set `explain_first: true`: it removes the optional note and nothing else, because the guessing is how this is learned.

## Photos and sound

- **Real photos only.** Never draw the thing they have to recognize.
- **Look at every photo before using it.** Skip it if the subject is tiny, hidden, dead, a drawing or a page from a book, an odd form (albino, a regional form they won't meet), or shares the frame with another answer. A correct label isn't enough.
- **Enough for several new examples of each:** ten or more where you can, and never fewer than three. Mix angles, light and distance. Females and young can look different: include them only on purpose, and say so with `photo_notes`.
- **Credit** is added by the app under every photo. Most open photos are non-commercial: fine for one person learning, not for a course that's shared or sold.
- **Sound:** the game makes code-like sounds itself from `beeps` (`.` and `-`). The app has no source of real recordings yet, so for bird song, accents or anything else learned from recordings, say so plainly, point to one good place to listen, and teach the by-sight part here. Never describe a sound in words and call that practice.
- **If good photos can't be found, say so** and show the best real ones on ordinary slides. Never quietly swap in drawings or text.

## Exact match

Flags, Morse code, symbols, road signs: the same thing every time. Same game with `"kind": "exact"`. One picture or sound each is enough, and reusing it is fine. The game invites a memory trick for each one. Morse: `{"id":"a","name":"A","show":"· –","beeps":".-"}`.

## By feel

Seasoning, comic timing, when a paragraph is done. No game. Show one, let them try on a new case, give quick feedback, and change the case every time. Ask why only after they can do it. In an explain-first course the trying stays.

## Reviewing later

By-sight things get no flashcards. Their review is the game's own "Review now", on the same slide. For a callback or `refresh_idea`, show one photo they haven't seen and ask which it is, with its look-alike among the choices.

# Making slides

## Kinds

| Kind | What it is | Notes |
| --- | --- | --- |
| `explain` | One idea: a picture with a few lines, or a text design | Prefer ending on a question. With no question the button says Next at once |
| `question` | One question, with or without a picture | Typed by default. Your feedback is a reply with `respond` |
| `try` | A sim or an interactive, with a prediction question | It takes over the middle of the app while they use it, then leaves a line in the stream that opens it again |
| `make` | One step of their project | `SKILL.md` has how the project runs |
| `card` | Flashcards for them to write | `cards` for two to four on one slide, each with its own box; or `card_front` and `card_about` for a single card. `SKILL.md` has the rules |
| `drill` | A quick drill: five questions the app marks itself | `references/drill.md` |
| `recognize` | The game for telling things apart by sight, by ear or as an exact match. It takes over the middle of the app | Give only `recognize`, the deck. `references/recognize.md` |
| `calibration` | The starting questions, on their own pages: one open question ("Before we start", `opening: true`), then two or three fitted to the answer ("Where you're at") | Only at the start of a course, before its topics are planned. `references/start.md` |
| `quiz` | Four or five questions, on their own page | End of a topic, or the exam. `references/review.md` |
| `conversation` | Sets a scene, then you and the learner take turns under it | Roleplay, teach-back. The `situation` design fits. Your turns are `say` |

Give every slide a `name` of two or three words. It shows in the slide list under its topic: "Under the ice," "Why both?" The `title` is the heading above the slide, and stays at the top of the stream while they scroll its conversation. Use `label` for a small line above the question: "Quick one from earlier" on a callback, "Predict first" before a sim.

**The app lays the slide out.** With a picture: the picture on the left, a little wider than the text, and the text and question on the right, about 340 pixels tall, so there's room to talk under it. A wide diagram (`wide: true`, or drawn 2:1 or wider) fills the whole width with the text and question below. A slide never scrolls inside itself: it grows, so keep it short.

**A question page** (quiz, calibration) shows one question at a time with a count, such as "1 of 3." A question's own `visual` fills the left half of the page, so make its labels readable (see Pictures). `text` is your short intro, shown with the first question. Answers come together when they click Finish.

## Slides that are only text

A slide and a reply must never look alike. A text slide uses one of five designs. You pick one and fill in the words; the app draws it. Pass it as `design`, with no `visual` and no `text`.

| Design | For | Fields |
| --- | --- | --- |
| `big_idea` | A principle's guideline, stated after its two cases | `headline`, with one word colored like `{blue:crack}`; `line` |
| `side_by_side` | A concept: how two things differ. Also a principle's two opening cases, with how each turned out | `left` and `right`, each `heading`, `color` and `rows` of `label` and `value`. Same labels on both sides |
| `steps` | A process or procedure, up to five | `steps`, each `name`, `text` and `color` |
| `new_word` | A concept: a term worth knowing | `word`, `say`, `parts` (each `text`, `meaning`, `color`), `meaning` |
| `situation` | Applying something: puts the learner in the moment | `headline` in second person, `alert` (`label`, `text`), `kicker` |

- 45 words or fewer in the design, not counting the question. Side by side can have up to 60. The app counts.
- Each one ends with a question under a thin line, or with nothing.
- Use the course's key-term colors, so "water" is the same blue here as in the pictures.
- Never the same design twice in a row, and never more than two text slides in a row. The app refuses both.
- `big_idea` and `situation` are dark. Use at most one of each per topic, so they stay special.
- Match the design to what's being taught, as in the table.
- If it doesn't fit one of the five, use a picture or make it a reply. Don't invent a sixth.

## Words on a slide

- A few lines. If it needs more, it's two slides.
- **Color in place of bold.** Write `{orange:magma}` to color a key term. Give it the color that thing has in the picture, and use the matching fill in your SVG (the `show_slide` tool lists the colors and fills). The same term keeps the same color for the whole course, in slides and replies.
- Color a term where you define it and where it matters, and little else.
- Define a term in the sentence that introduces it. Start from a concrete case, then the general idea, then its name.

## Pictures

Draw one when the idea is in where things are, what changes, what leads to what, or how amounts compare. Two checks first: can you finish the sentence "look at the ___"? Would they lose something they need without it? If either is no, skip the picture.

- A complete `<svg>` with a `viewBox`. The picture's side of the slide is about 4:3, so draw that shape, such as `0 0 480 360`. A wide diagram (2:1 or wider, such as `0 0 800 360`, or `wide: true`) fills the slide's whole width. Scripts don't run.
- **Fill the frame.** Use the whole viewBox. No large empty bands above, below or beside the subject.
- **Keep labels clear** of the edges and of other shapes. Leave a margin of about 20 units, never run a label across the thing it names, and make label text at least 16 units tall in a 480-wide drawing, so it shows at 14 pixels or larger on the slide.
- Label the parts directly. No separate key.
- "Schematic, not to scale" goes in `caption`, never in the picture.
- Work out positions from the real numbers where there are any. A wrong drawing teaches the wrong thing.
- Don't rely on color alone. Label, or use shape.
- With a question, show the setup and never the answer. `alt` describes the picture and never gives the answer away.
- For a change, put before and after side by side at the same scale.
- Keep a picture consistent across slides as the idea grows: same layout, same colors, one new thing.

You know what you drew and where. When they pin a spot, `position_in_picture` is in your viewBox units, so check it against your own coordinates before you look at the image.

## Pointing

`point_at` circles one spot on one slide. For your SVG, give `x`, `y` (and `r` if the thing is big) in viewBox units. For an interactive, give `part`. Add a label of two or three words. The app keeps the label inside the picture.

Use it whenever a reply talks about part of a picture. Clear it (`clear: true`) when you've moved on.

## Interactives

Every topic needs something the learner does, unless it's only facts. These pieces are built and tested, so you fill them in and never write a sim from nothing:

| Piece | How | Example |
| --- | --- | --- |
| Slider or switch on a cutaway | `visual` type `frames`, mode `switch` (two frames) or `slider` (three or more), with `control_label` | Thicker ice, hotspot on or off |
| Before and after | `frames`, mode `compare`, two frames | The same eruption with and without ice |
| Step through | `frames`, mode `steps` | How a geyser refills and erupts |
| Put in order | a question of type `order`, with `items` in the right order | From plates parting to new land |
| Label or point | a question of type `point`, with a `target` on the slide's picture | Tap where the ash forms |

**Frames** are the same drawing in each state: same viewBox, same layout, one thing changed. Give each frame a short `label` and a `caption` that says what to notice, never the answer to your question. Two to eight frames.

**Predict first.** Set `locked_until_answer: true` and put the prediction question on the same slide. They see the first frame, commit, and then the control unlocks and they try it themselves. Move it yourself (`move_control`, control `frame`) only when they're stuck.

**Order and point** can be checked by the app, so give them their key. You still read the answer and reply yourself (see the queue in `SKILL.md`). For `point`, the target is a circle in your drawing's viewBox units: make `r` generous enough that a fair tap counts.

A `number` question takes `answer` and `tolerance`.

The catalog (listed in the `show_slide` tool) also has full interactives. Don't bend a lesson to fit one.

**When no piece can show it,** because the idea is continuous change the learner finds by dragging or sliding (a point around the unit circle, a lever arm, a curve bending as a number changes), write a custom sim. Read `references/sims.md` first. It is the slowest and costliest thing you can make, so it has its own rules.

1. Show a `try` slide with the control that carries the idea `locked` or `hidden`, and a prediction question on the same slide.
2. Their prediction arrives as `answer_submitted`. What they did with the open controls is in `since_last`.
3. **Right:** `respond`, then show the next slide with that control `open` so they can run it themselves. **Missed:** one hint with `retry: true`. After a second miss, `respond` with "Watch this" and `making_next: false`, then `move_control` yourself and `point_at` the part that carries the idea.
4. `get_canvas` a few seconds after `move_control`, before you say what happened. The model keeps running. Report what it returns, not what you expect.
5. Then a new "what if" that the interactive can't answer for them.

`move_control` only works while that slide is on their screen. If it fails, they've gone to look at something else. Say what you were going to show in one line and move on.

A sim on a new slide always starts at its default settings. A reopened slide shows it as they left it, and it has a Reset button.

### iceland-rift

- **The idea it carries:** the plates move whether or not the hotspot is on. The hotspot only adds the extra magma that lifts Iceland above the sea. The well-known wrong idea is that the hotspot drives the plates.
- **The moment:** with `hotspot` locked, ask "What happens if the hotspot shuts off?" After a missed prediction, switch it off, wait, and point at `plates` ("still moving").
- **What to read:** `plates_moving`, `island_size_percent`, `island_above_sea`. At the default speed the island goes under about three seconds after the switch. At a slow speed it takes much longer.
- **It's a schematic.** Don't quote its numbers as real rates. Iceland's real spreading is about 2 cm a year. The mantle plume under Iceland is the mainstream explanation, and some geologists dispute parts of it. If they ask how long the sinking would really take, look it up or say you'd need to.
- **It can't show:** why the plates move, other hotspots, or anything about ice.

## The project

`SKILL.md` has how the project runs. The tools:

- `takeaway` `append` saves words of theirs that would fit, quietly, during the course. `add_page` adds a web page or code they asked for. You can't make a drawing: that's theirs.
- Words are theirs. If their piece is wrong or missing something, say so with `respond` and `retry: true`, and add it once they've fixed it.
- They can edit it any time, and `since_last` tells you when they did. Before `update_page` on a page they've edited, ask, then pass `learner_agreed: true`.

## A photo or a drawing?

Decide by what the learner has to do with the picture.

| They need to | Use | Why |
| --- | --- | --- |
| **Recognize a real thing by sight:** a bird, a rock, a rash, a building style, a painting, a tool, a knot | A photo | Recognition is learned from real instances, with their real variety and clutter |
| **Understand how something works or fits together:** a process, a structure, a relationship, a cross-section, anything invisible, tiny, huge or idealized | A drawing | A drawing shows only what matters and can show what no camera can |
| **Both:** know what it looks like and where to look | A photo first, then a simple drawing that points out the marks | The photo is the thing; the drawing is the guide to it |

- A field guide would use a photo. A textbook figure would be a drawing. Ask which one this slide is.
- **Never a photo as decoration.** If they could answer the slide's question without looking at it, leave it out.
- **For recognition, one photo is not enough.** Show the thing more than once across the topic: different angles, light, sex or age. Then put it beside its near-miss, the thing people confuse it with.
- **Photos make the best sorting drills** for anything learned by sight. Each drill question takes a `photo` (a picture id) and `photo_alt`, with the same short situation: "Which bird is this?" Use a different photo for every question and spare, never one they've already seen with its name.
- No photo of a real, named private person. Don't use a photo where a drawing would be kinder: wounds, surgery, anything graphic gets a drawing unless they asked to see the real thing.

### Which source

Pick by subject, the most specific source first. `find_images` takes the id in the first column.

| Subject | `source` | Search with | How far to trust the label |
| --- | --- | --- | --- |
| Anything alive: birds, insects, plants, fungi, fish | `inaturalist` | The species, by scientific name if you know it | High: confirmed identifications. Still check for an odd individual or two species in one frame |
| Space, spaceflight, aeronautics, Earth from orbit | `nasa` | The object or mission by name | High: NASA's captions. Many are false color, composites or artist's concepts: say so on the slide |
| Art and historical objects, up to the early 1900s | `met` | The artist, the work or the kind of object | High for what it is. The search is loose: check the title and maker |
| Everything else: places, buildings, vehicles, tools, food, rocks, historical photos, old anatomy plates | `commons` | Two or three plain words | Low: unchecked labels, and similar names bring the wrong thing |
| Still nothing good | `openverse` | Two or three plain words | Low. It needs a key the learner may not have added: if it says so, move on |

- **There is no source for clinical or medical images, and that is on purpose.** For anatomy, draw it, or use a public-domain plate from `commons` when the plate is clearly what you need. Never a radiograph, scan, rash or wound photo from a general source: you can't verify what it shows.
- If a search says a source is limiting requests, try the next source down, or draw it. Don't retry in a loop.

### Getting a photo

1. `find_images` with a `query` and a `source` from the table.
2. **Look at every candidate.** They come back as pictures. Choose one only if it clearly shows what the slide needs: the right subject, the right sex, life stage or view, sharp, close enough, not confusingly cluttered. Where the table says trust is low, go by your eyes and the title, not the label.
3. Use it: `visual: {type: "photo", image: "<id>", alt}`. The `alt` says what it shows for someone who can't see it, and never gives away an answer. The app adds the credit and license.
4. If none is good enough, search once more with other words or the next source down. If that fails too, draw it, and don't mention the search.

- Find photos while making the slide ahead, as a draft. A search takes a few seconds.
- The slide-builder can't search for photos. Find the photo yourself and give it the picture's id.
- You can only use pictures that `find_images` returned. Never a web address of your own.
- If you aren't sure a photo shows what its label says, don't use it. A wrong photo teaches the wrong thing with total confidence.

**`idea`.** Tag any question, drill or card slide with the id of the saved idea it is about. The home page's "what's fading" is kept up to date from it.

## Flashcards

`SKILL.md` has when and how they write one. Also:

- One thing per card, with a back of one short sentence. Split a list into separate cards. A bigger idea gets two or three, one of them a "why" card. For a principle, the front is a short case.
- If a card's back is wrong later, `card` `fix` with a note saying what you changed. The app tells them.
- When a slide's question would be answered by a card they already have, list that card in `hides_cards`.
- The app schedules reviews and tells you the results when the course next opens. Bring a forgotten idea back as a new question, never as the same card.

## If a tool fails

Read the message. It says what to do. Don't retry the same call more than once.

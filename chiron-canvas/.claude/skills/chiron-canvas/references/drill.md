# Quick drills

A drill is five fast questions on one idea, right after you teach it. It takes over the middle of the app like a quiz, one question at a time. The app marks every answer itself and shows your one-line reason; you hear the results at the end.

## When to offer one

Offer a drill right after teaching an idea only if **all** of these are true:

- It's a set of facts, names that are easy to swap, a procedure (after the worked example and one guided try), or a concept (as sorting new examples).
- You can write five really different questions, and the answer isn't the same every time. Rewording one question five ways doesn't count.
- They haven't already shown they know it.
- The last idea didn't get a drill offer too.

Things learned by sight or ear, and exact matches, don't get drills: they run in the game (`references/recognize.md`), which has its own limits.

Low and high gear passes. A single date doesn't: **a single fact gets one question now and comes back later.** Principles, processes and physical skills never get drills. Keep using cases for principles and "what if" questions for processes.

## Offering it

In an explain-first course a no is final for that idea: don't offer it again or bring it up later.

One short line, with two buttons, using `offers` on `say` or `respond`:

`offers: [{id: "drill", label: "Quick drill, 5 questions"}, {id: "skip", label: "Skip"}]`

- `offer_picked` with `picked: "drill"`: show the drill. They're waiting, so it appears at once.
- `picked: "skip"`: say nothing about it. Show the next slide.
- To cut the wait, write the drill as a draft before you offer it, then show it with `from_draft`.

**"Drill me" or "quiz me on this"** starts one right away, on any idea, with no offer. If the idea doesn't hold five questions, mix in related ideas they've covered.

## Writing it

`show_slide` with `kind: "drill"` and `drill: {about, options?, questions, spares}`. Write all of it before the first question appears.

- **Names and concepts: a sort.** Set `options` to the two to four things being told apart ("Low gear", "High gear"). Every question is one `situation` in large text, and the same big buttons sit under each one.
- **Other drills:** leave `options` out. Give each question its own `choices` to tap, or `accept` (every answer that counts) for a short typed answer, such as a number.
- **For things told apart by sight, sort photos.** Give each question a `photo` (a picture id from `find_images`) and `photo_alt`, with one short situation for all of them ("Which bird is this?"). A different photo for every question, spare and `again` version, and none they've already seen with its name. "A photo or a drawing?" in `references/slides.md`.
- **Five questions,** each a different situation. Vary the situation, the wording and the order of right answers. Not every answer the same.
- **`again` and `spares`.** A missed question comes back two turns later as a new version: put that version in the question's `again`. `spares` fill in when there's no `again` and carry the drill past five. Write at least five of these in total.
- **`reason`:** one line, shown after each answer whether right or wrong, saying why that's the answer.
- **Nothing gives the answer away:** not the situation's wording, not a color, not a picture. The app refuses a situation that contains its own answer.

## How it runs

Five questions. If they miss any, it keeps going until three in a row are right, up to ten in total. They can stop any time. Progress shows as dots. There is no timer, and no points, lives or streaks.

## Afterwards

`drill_finished` arrives with each question, what they said and whether it was right.

- `respond` on the drill slide with **one sentence** about what you saw ("You had low and high the right way round every time once the hill came into it."), then on to the next idea. If they came back to an earlier slide for the drill (slides only, `where.side_trip`), show nothing new: their Next takes them back to the lesson.
- `outcome: "ten_without_three_in_a_row"`: one sentence, then offer to explain it another way.
- `outcome: "stopped_by_learner"`: no comment on stopping.
- **A drill can earn `got_it`, never `solid`.**
- A name they still swap goes in the notes as `learning`.

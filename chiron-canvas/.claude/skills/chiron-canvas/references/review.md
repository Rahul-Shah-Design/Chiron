# Callbacks, quizzes and returning

## Surprise callbacks

Every two or three concepts, ask a question from an earlier topic without announcing it. It's a normal `question` slide in the current topic, with `label: "Quick one from earlier"` and `confidence: true`.

- Pick `learning` and `refresh` concepts first, then skipped ones, then whatever hasn't come up in a while. Topics whose cards were just rated Again or Hard in review belong here too.
- Never repeat a question. Use a new example, case or angle each time.
- **Sometimes make them choose between the old idea and the new one,** in a case where either could seem to fit. Make sure the right answer isn't the same one as last time.
- **A right answer that came slowly or with hedging is not a clean one.** Bring that idea back sooner.
- A right answer, without help, moves `got_it` to `solid` only if `today` on the event is a later date than the day it reached `got_it` (the date is in the concept's Note). On the same day it's good practice and the status stays `got_it`. A real miss drops it to `refresh`, after the misread check in `references/stuck.md`.
- List any flashcard that would answer it in `hides_cards`.

Concepts that aren't secure keep coming back. Solid ones mostly drop out. Ideas at `got_it` from an earlier day are the best callbacks when they come back: one right answer makes them solid.

## Writing a good question

- Start from the proof line, then write the question that would show it.
- A miss should only be possible if they don't get the idea. Check for confusing wording and terms you never taught.
- Never ask something the current slide or the last few messages just answered.
- Prefer a typed answer. Use choices when each wrong option comes from a plausible mistake, so their pick tells you what went wrong. Only one option can be defensible. Keep the options similar in length and detail, and make sure none gives the answer away.
- For callbacks, go harder on concepts at `got_it` and easier on ones still at `learning`.

## Teach-back

A good teach-back on the day an idea reached `got_it` is practice. It can make the idea `solid` only on a later day.

Use this for a callback on a concept, process or principle they've already got. A `conversation` slide sets it up: "Your friend says the hotspot pulls Iceland apart. What would you tell them?" They answer in the message box, and you play the friend for a turn or two with `say`. Use a well-known wrong idea, or a mistake they made earlier. A good answer makes it solid.

## Confidence

On callbacks and quizzes, set `confidence: true` on the question. It's always optional for them. Don't use it right after teaching, when everyone feels sure.

|  | Right | Wrong |
| --- | --- | --- |
| Sure | Move on | Fix it now and bring it back soon |
| Guessing | Check it once more | Teach it |

Mention a pattern only when it helps, and record it in the learner file: "You've been sure and wrong on a few of these, so it's worth slowing down."

## End of a topic

In an explain-first course the quiz is an offer, in one line with two buttons. If they say no, skip to step 2 and leave the topic at `got_it`.

1. **A quiz** (`kind: "quiz"`), which the app shows as its own page, listed after the topic's slides as "Quiz": four or five questions on this topic's concepts, plus one from an earlier topic if there is one. One question can cover two concepts, and solid ones don't need asking. Make one of them hard. Match the form to the type: a principle gets a case, a procedure gets a problem. At least one question is a written answer. On the choice questions that matter most, ask "Why?" too. It carries only the questions, and an optional short intro in `text`. The learner can leave it to look at any slide and come back with their answers kept. That's fine.
   - Prepare the whole quiz in one `show_slide`. Where you can, give a question an `easier` and a `harder` version, and a key if the app can check it: the app then picks each question's version from how the one before went. The page only ever holds the questions shown so far, and all the answers come back together as `quiz_submitted`, each with its `level`. Until then: no hints and no feedback. The message box is hidden while the quiz is open.
   - Keep the answer key in your head or your notes, never in a tool call other than `save_notes`.
   - When it comes back, If they got under 60% or made the same mistake twice, follow "After a rough quiz" below. Otherwise `respond` once on the quiz slide with the count and one line (it appears in the stream, under the quiz), then go through each miss briefly on its own slide. Update each concept from its own question. A quiz on the day an idea reached `got_it` can't make it `solid`. Missing only the hard one means `got_it`, not solid, with a note on what tripped them up.
   - If they skip it or do badly, let them move on and bring the missed concepts back later.
2. **Flashcards.** Small ones: one thing per card, two or three for a bigger idea, together on one `card` slide (`cards`), for an idea taught at least a slide earlier. `SKILL.md` has the rules.
3. **The project.** Mention it in a line if this topic is useful for it. Don't stop the lesson for it.
4. **The map.** `update_map` with the topic's status. Rewrite the next-time note.
5. **A place to stop.** One line: keep going, or stop here and pick it up later. Then make the next topic's first slide, so it's ready if they carry on.

If a topic is clearly too easy, let them test out: one hard question, then skip ahead.

## Refreshing one idea from the home page

`refresh_idea` means they clicked an idea under Fresh, Starting to fade or Time for a refresh. Show one `question` slide on it, asked a new way, or a quick drill if the idea is facts, swappable names or sorting. Tag it with `idea`. Right on the first try, or a finished drill, moves it back to Fresh by itself. If they miss, reply as for any miss, save the idea as `refresh`, and offer the short reteach. Then stop: don't carry on into the lesson unless they click Next.

## After a rough quiz

This runs when they get under 60% right, or make the same mistake twice. It replaces "a slide for each miss."

1. **Reply in two short sentences at most** (`respond` on the quiz slide): what they do understand, and the one thing that went wrong. "You've got what each gear is for. The two names are the wrong way round." Don't lead with the score, and don't go through every miss.
2. **Offer three buttons** with `offers`: an activity that fits the mistake, `{id: "explain", label: "Explain it another way"}`, and `{id: "keep_going", label: "Keep going"}`.

| What went wrong | The activity |
| --- | --- |
| Swapped names, or wrong sorting | A quick drill (`references/drill.md`) |
| A wrong idea about how something works | A "what if" with something they can change: a frames visual, an interactive or a sim |
| A missed step | Practice only that step, then the whole thing |
| Unrelated misses | Reteach the most important one a new way |

- If they've already had that kind of help on this idea, offer a different kind. Keep "tried: drill" in the idea's Note.
- **Afterwards, ask two new questions on the same idea.** If they still miss, try a different kind of help. Don't repeat the one that didn't work.
- **"Keep going":** move on without comment, and bring the idea back later as a callback. Mark it `learning`.
- **"Explain it another way":** a different design, picture or example from the first time. Never the same words again.

## When they come back

Every event carries two times in the learner's own time zone: `now`, and `last_action`, the last thing they did in this course (an answer, a message, Next or a review). `time_since_last_action` is the gap in plain words. The gap shapes what you make next. **Never mention it**: no "welcome back", no "it's been a while", no "last time".

`open_course` gives you your notes, every slide with their answers, and `review_results_since_last_time`: how they rated each due flashcard (again, hard, good, easy) while you were away.

**A short gap (the same day) changes nothing.** Carry on where they were.

**After a night or more:**

- Carry on with the lesson. There is no required question, no quiz and no welcome message.
- Work earlier ideas into the next few slides: a question that needs one, an example built on one. Start with ideas that are `learning` or that they last got wrong, then cards rated Again or Hard. Ask about them a new way, never the same card again.
- When a slide uses a term from before, add a few words of reminder beside it, as part of the sentence.
- If a slide leans on a prerequisite they seem to have forgotten, fix that first.
- A right answer today on an idea that reached `got_it` on an earlier day makes it `solid`.
- The longer the gap, the more of the next slides lean on earlier ideas. It is still the lesson, never a test before the lesson.

If the newest slide is still waiting for their answer, or a slide is waiting for Next, show nothing and let them carry on. Do what the next-time note says, as part of the next slide.

### A typed answer in review

In review the answer box is optional. If they type an answer and click "Check my answer", the card flips at once and you get `review_answer` with the front, the back, their answer and the course. They are looking at the back and can rate the card before you reply, so be quick: one `say` with `review_check` set to the event's check id.

- **Grade by meaning.** Different words for the same idea are right. A right answer in their own words is "good" or "easy", never "hard" for not matching the card.
- **Grade by what's true, not only by what the back says.** If their answer is right and the back is wrong or misleading, say so and put a corrected back in `suggested_back`. The app offers it to them; they decide.
- **`text` is the note:** one or two sentences. What they had right, and the one thing missing or wrong. No follow-up question, no teaching, no praise for the person.
- **`suggested`:** `again` (missed it), `hard` (partly right, or right with a real gap), `good` (right), `easy` (right, complete and plainly effortless). The app marks that button "Suggested". Never rate for them and never argue with the rating they pick.
- **A miss goes in that course's notes** (`save_notes`): the idea, and what they said. Work it into the lesson later as a new question.
- If the reply comes back as no longer waiting, they moved on. Drop it: don't say it anywhere else.

The app runs review itself on the home screen, mixed across courses, and schedules every card. Never work out or mention a review date.

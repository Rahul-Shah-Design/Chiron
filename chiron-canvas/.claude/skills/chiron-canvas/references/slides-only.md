# The slides-only layout

The app has two layouts, run side by side so they can be compared. The `course_opened` and `new_course_request` events carry `layout`, and so does `get_canvas`. Everything in `SKILL.md` describes `"stream"`. When `layout` is `"slides"`, the teaching is the same and these things change.

## What the learner sees

One slide at a time, filling the middle of the app, with small pictures of the topic's slides under it. There is no stream and no chat. **Everything happens on the slide:** the question, their answer, your reply, and anything they say back, all on the slide they belong to. Next replaces the slide with the next one.

## What changes for you

- **Your reply is part of the slide.** It sits under the question, in the space beside the picture. Two sentences is the norm, three the limit. A long reply pushes the slide past the screen, so longer teaching is always the next slide.
- **A slide holds one short exchange,** then they move on. After your reply, the slide is done unless they say something back. Don't open a new line of questions in a reply: if there is more to ask, it's the next slide. Skip the once-per-topic open question.
- **Where your reply lands.** `respond` goes on the slide you name. `say` goes wherever the learner last typed: on that slide, or in the Ask Chiron bubble. You don't choose.
- **The Ask Chiron bubble** is a small button in the corner, for questions that aren't about the slide in front of them. Those arrive as `chat_message` with `typed_in: "the Ask Chiron bubble"`. They are never an answer. Answer with `say`, in two sentences, and use `offer_slide: true` when it deserves a slide. Never teach the lesson in the bubble.
- **A message typed on an earlier slide** arrives with `typed_on_slide` set to that slide. It's about that slide. Answer with `say`. If it asks for something to do there (a drill, another example, a question), see "When they go back".
- **Typed on a slide whose question is open** (the slide the lesson is on, or the one it was left on during a side trip): the same as the stream. `open_question` is on the event; `respond` if it's their answer or you can't tell, `say` if it's clearly a question.
- **Explain first** works the same here: the slide explains, and its one quick thing to do comes after. Drills, cards and quizzes are offers.
- **A fix or a requested change goes on the slide itself,** with `edit_slide`. In this layout a new slide is a new page, so never answer "this is broken" with one.
- **The recognition game is its own slide.** Your reply to `recognize_report` appears under it.
- **Flashcards have their own slide.** A set has a box per card and "Send my cards", as in the stream, and arrives as `flashcards_written`. A single card's back is written in the slide's message box and arrives with `flashcard_being_written`: `respond` on the card slide if it was the back, `say` if it was a question.
- **A reply can't point back up a stream.** If you refer to an earlier picture, put it in the reply as a small `picture`, or put it on the next slide.
- **Pictures have more room:** about 460 pixels tall beside the text. Draw them 3:4 or 4:3; both fit.

## When they go back to an earlier slide

Every event carries `where`: `learner_is_on` (the slide they last did something on), `lesson_is_on` (the slide the lesson is on), `learner_went_back` when those differ, and `side_trip` while the lesson is waiting somewhere else.

- **A new slide follows the slide they're on,** in that slide's topic, unless you pass `after`. When they go back and ask for a drill, another example or more practice, make it: it lands right there and their Next on that slide opens it. The result says which slide it follows.
- **That is a side trip.** The slide the lesson was on stays as it was, with its question still open. Stay on what they came back for. When nothing more is waiting, their Next takes them back by itself: no "back to" slide, no re-asking what is waiting there, and don't move the lesson on from inside the side trip.
- **More than one slide in a side trip:** show the next one before they click Next. After the last, `respond` with `making_next: false`.
- **Say "click Next" only when the result says their Next opens it.** If they have moved to another slide since they asked, the result says so: they get a "New slide ready" link instead, so name that.
- **To carry the lesson on while they are looking back,** pass `after` with `where.lesson_is_on.slide`. Rare.
- **A question on the slide they're on:** `edit_slide` with `question` ("Changing a slide that's on the page" in `SKILL.md`). The lesson comes to that slide for it, and Next takes them back.

## What stays the same

Next never happens by itself. A slide is a picture or one of the five text designs. Quizzes and the starting questions run one question at a time and come back together. The queue, the notes, the statuses, the voice and the facts rules are unchanged.

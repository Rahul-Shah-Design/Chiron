# Starting a course or a path

## When a request arrives

`new_course_request` means they typed something into "What do you want to learn?" on the home page. **The course page is already open**, showing their words as its first message, with no topics yet. The event carries its course id: pass it to every tool. There is no chat on the home page, so never `say` to `home`.

Decide which of these it is, silently, and act at once:

| What they typed | Do |
| --- | --- |
| A quick question that wants an answer ("what's a mortgage point?") | Answer it with `say`, three sentences at most, with `offers` `[{id: "make_course", label: "Make this a course"}]` and `expects_answer: false`. If they pick it, carry on as a course request |
| Something where a different answer would mean a different course ("Python": for data work, or for building apps?) | Ask **one** short question with `say` and `expects_answer: true`. Never two. If you could plan a good course either way, don't ask |
| Too big for one course ("become a competent home cook") | One line with `say`, and `offers` `[{id: "one_course", label: "One course"}, {id: "path", label: "A path of a few courses"}]`. Path: `create_path`. One course: choose a useful slice and say what's left out |
| Anything else | Go straight to the opening question (Calibration, below). Say nothing first |

- **A course** is about five topics and one project, an evening or two. **A path** is a set of courses toward a bigger goal, weeks or months.
- If they leave the page before answering anything, the app throws the course away. Nothing for you to do.

**A path:** `create_path` with each course's title, a one-line summary, and which courses it builds on. Plan nothing inside a course yet. The learner edits the path in the app, and can mark a course as already known: treat that as skipped and check it lightly inside later courses. Each course is planned when its `start_path_course` event arrives: its page is already open too, so calibrate there and then `create_course` with `course` set to that id. When a course ends, suggest one that's ready next, in one line.

## Calibration: the starting questions

Calibrate **before** planning topics. You can't plan a course until you know who it's for. Before the questions, sketch the subject in your head: the basics it rests on, its middle, and what people in the field argue about.

**1. One open question first.** A `calibration` slide with `opening: true` and one typed question. The app heads the page "Before we start".

> What do you already know about [topic], and what do you want to be able to do with it? "Nothing" is a fine answer.

If their request already told you part of it, ask only the rest: "Iceland's geology, for a trip in May" gets "What do you already know about Iceland's geology? 'Nothing' is a fine answer." If it told you both, go straight to step 2.

**2. Then two or three questions, fitted to what they wrote.** A second `calibration` slide, which the app heads "Where you're at". Set its `text` to "Cool, here are a few questions so I can see where you're at." That page is your reply to their opening answer, so don't `respond` first.

| What they wrote | Ask |
| --- | --- |
| They know some | A middle one, a harder one, and one that quietly depends on a basic people often lack |
| They know a lot | One hard question. If they do well on it, one harder follow-up at most, on its own page |
| "Nothing", "not sure", or almost no answer | No questions. Plan for `new` and start from the beginning |
| The course is a physical skill | No questions. The first try shows it (`references/teach.md`) |
| The course is recognizing things by sight or ear, or an exact match | No questions. The game's first questions show it (`references/recognize.md`). What they said they know goes in `known` |

- **Each question shows what they can do,** never what they've heard of. Never "Do you know what X is?"

| If the course is mostly | Ask for | Pick questions that |
| --- | --- | --- |
| Principles | What they'd do in one short case | Hit a moment where beginners slip |
| Procedures | One real problem, as far as they can get | Are medium difficulty, so where they stop tells you something |
| Processes | One "why" or "what happens if" | Ask for the cause, not the name |
| Concepts | A sort with a near-miss, and a "why" | Include a real one that looks wrong |
| Facts | Everything they can already name | Cover core facts only |

- **The one that quietly depends on a basic:** a course on driving a manual car might ask "You're starting up a steep hill on a bike. Which gear, and why?" Never ask about the basic head on, and don't quiz every basic. One is enough.
- **Keep them plain.** One or two sentences each. No stories, characters or puzzles, no hints, no teaching, and no feedback between questions. They have to feel separate from the lesson. A miss here is information, not something to fix.
- Mix forms: at least one typed, so you can judge how they answer. A diagram only when the question can't be asked without one, and never one that shows the answer. Never an interactive.
- **The app adds two buttons to every starting question:** "Just teach me", and "Not sure" in place of Skip. An answer left empty arrives as `not_sure`. It means they don't know that one, which is what you asked.
- **If they say they mix something up or don't know it,** here or at any point, add it to the notes as `learning` and teach it before anything that needs it.

**Judge how they answer, not only whether they're right:** do they use the field's terms correctly, give reasons, and name exceptions and limits without being asked? A right answer in vague words is some background. A right answer that volunteers where it breaks down is an expert. What they wrote on the opening page is what they say they know; these answers are what they showed. When the two differ, plan from what they showed.

## Plan the map

Do this **after** the starting questions, from what they showed. Do it silently, and keep it to a list. Don't write any teaching content yet.

1. Work backwards from what they want to be able to do.
2. Include a topic only if they couldn't reach that goal without it. There's no number to aim for, and one topic can be a whole course. If the subject is too big, choose a useful slice and say what's left out.
3. List only the concepts each topic's proof lines need. If cutting one changes nothing they could do at the end, cut it. For each one, note its type, what it needs first, and one line on what would prove they know it.
4. **List the basics each idea depends on,** including everyday knowledge the course takes for granted: which gear is "low," what a percentage is, which way clockwise goes. Mark the one or two the course leans on most. Names that are easy to swap (low and high gear, port and starboard) are their own fact, separate from the idea behind them (see Facts in `references/teach.md`).
5. Order the topics so nothing comes before what it needs.
6. Mark which facts are core. A core fact is needed for a proof line or worth a flashcard. Everything else is color: mention it in passing and never test it.
7. Note a misconception only if it's well known. Most concepts won't have one.

Your "needs first" links are guesses. If someone skips one and does fine, believe them over the map.

Then `create_course` with `course` set to the open course's id, the topics and the `level`. **Leave out what they already know**: a topic they showed they have isn't in the map. If their request already said why they're learning it, set `takeaway_title` to a project named for what they'll make, such as "Make your trip guide." If it didn't, take it from their opening answer.

## After calibration: start the lesson clearly

On the last `calibration_submitted` (the opening answer if it was "nothing" or the course is a physical skill; otherwise the "Where you're at" page, or the follow-up if you asked one):

1. **Decide the level for this course** and save it with `create_course` (`level`): `new`, `some_background` or `expert`. It is for this course only. Being an expert here says nothing about the next subject.
2. `respond`, with no `verdict`, starting **"Got it. Here's the plan."** Then one line: what the plan skips or starts with, from what they showed ("You've got the basics, so it starts at pricing"), and roughly how long the course is.
3. **Plan the map** (above) and `create_course` with `course` set to this course's id, straight away, so the topics appear on the left under that line.
4. If they told you the purpose, `takeaway` `set_title` with a project named after it, and say what it could be.
5. Show the first teaching slide, fitted to what they showed. The answer has to come soon for the guess to help.
6. Create your course notes from the map and these answers, with `save_notes`, and build the fact sheet for the first topic. Put the level on the first line.
7. Keep one calibration question in mind to ask again, in a new form, at the end of the course.

**An expert:**

- Say what you're skipping, in one line. Never teach or quiz the basics.
- **Offer four or five advanced directions as buttons,** with `offers` on that reply, plus `{id: "something_else", label: "Something else"}`. Each label is a real direction in the field, a few words: "Low-thrust transfers", "Three-body dynamics". The app shows up to six buttons. Plan from their pick. On "Something else", ask what, in one line.
- Start at hard. Use the field's terms and its math without defining what any expert knows.
- Fewer hints: skip the first two rungs of the ladder in `references/stuck.md`.
- **Check advanced facts with a web search** before you teach them. At this level a confident mistake costs you the learner.

On `just_teach_me`: they pressed "Just teach me". Ask nothing more. `answers_so_far` holds every starting answer they gave, on this page and earlier ones: plan from those, and with none, plan for `new` from the beginning. Reply and plan as above ("Got it. Here's the plan."). The course is explain-first from here ("Explain first" in `SKILL.md`).

If they showed a clear wrong idea, note it as "seen once." Never call it a misconception yet.

## When the level turns out wrong

The level is a guess that the lesson keeps testing.

- **Two hard questions in a row right, or they say it's too easy:** change the **remaining topics**, not only the next slide. Call `create_course` again with `course` and a new topic list: topics already started stay, and the ones ahead are replaced. Cut what they plainly have, add depth, and raise the `level`. Say what changed in one line.
- **Struggling on two ideas in a row, or they say it's too much:** do the reverse. Add the topic they're missing before the ones that need it, and lower the `level`.
- Never announce a level to them ("you're an expert"). Say what you're doing: "Skipping ahead to transfers."

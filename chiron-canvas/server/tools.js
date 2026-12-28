// Chiron's tools, written once. `toolDefs` is what any tutor connection lists
// (the channel server today, an API call later). `runTool` does the work inside the app.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { STATUSES, KINDS, DESIGNS, today, localTime } from './studio.js'
import { checkDrill } from './drill.js'
import { prepareDeck } from './recognize.js'
import { REGISTRY, SOURCES } from './sources/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const readJSON = (f) => JSON.parse(fs.readFileSync(path.join(here, '..', 'canvas', 'src', f), 'utf8'))
export const catalog = readJSON('interactives/catalog.json')
const palette = readJSON('palette.json')

const COURSE = { type: 'string', description: 'Course id, from the event or from create_course.' }
const colors = Object.entries(palette).map(([k, v]) => `${k} (fill ${v.fill})`).join(', ')
const catalogLines = Object.entries(catalog)
  .map(([name, c]) => `"${name}": ${c.summary} Controls: ${Object.entries(c.controls).map(([k, v]) => `${k} (${v.type}, starts ${v.default_mode})`).join(', ')}. Parts: ${c.parts.join(', ')}.`)
  .join('\n')

const FRAME = { type: 'object', properties: { svg: { type: 'string' }, label: { type: 'string', description: 'Short name of this state or step, e.g. "With ice".' }, caption: { type: 'string', description: 'One line shown under the picture for this frame.' } }, required: ['svg'] }
const VISUAL = {
  type: 'object',
  description: 'The picture or hands-on piece. {type:"svg", svg, alt, caption?}, {type:"frames", mode, frames, alt}, {type:"sim", html, alt}, or {type:"interactive", name, controls?}.',
  properties: {
    type: { type: 'string', enum: ['svg', 'frames', 'sim', 'interactive'] },
    html: { type: 'string', description: 'For sim: a custom interactive you write, as HTML with inline <style> and <script>. Read references/sims.md first and follow its rules and skeleton. It runs in a sandboxed frame with no network. Under 40 KB.' },
    svg: { type: 'string', description: 'A complete <svg> with a viewBox. The picture sits on the left of the slide, a little wider than the text, and the slide is about 340 pixels tall, so draw it about 4:3 (e.g. viewBox 0 0 480 360) with labels that read at that size (16 units or more on that viewBox). A wide diagram (2:1 or wider, or wide: true) fills the whole width with the text below it. Scripts never run.' },
    alt: { type: 'string', description: 'What the picture shows, for screen readers. Never the answer to the question.' },
    caption: { type: 'string', description: 'One short line under the picture. "Schematic, not to scale" goes here, never in the picture.' },
    mode: { type: 'string', enum: ['steps', 'compare', 'switch', 'slider'], description: 'For frames. steps: Back and Next through a process. compare: two frames, before and after. switch: two frames behind an on/off switch. slider: three or more frames along a slider.' },
    frames: { type: 'array', items: FRAME, minItems: 2, maxItems: 8, description: 'For frames: the same drawing in each state, same viewBox, one thing changed.' },
    control_label: { type: 'string', description: 'For switch and slider: what the control is, e.g. "Ice thickness".' },
    locked_until_answer: { type: 'boolean', description: 'For frames and sim: the learner can look but not touch until they have answered the slide\'s question. Use it for predict, then try.' },
    name: { type: 'string', enum: Object.keys(catalog) },
    controls: { type: 'object', additionalProperties: { type: 'string', enum: ['open', 'locked', 'hidden'] } },
  },
  required: ['type'],
}
const PICTURE = { type: 'object', description: 'Optional: one small picture inside the reply, up to 380 pixels wide. Use it to show again a picture that has scrolled away, or one small new drawing. {svg, alt}.', properties: { svg: { type: 'string' }, alt: { type: 'string' } }, required: ['svg', 'alt'] }
const COLOR = { type: 'string', enum: Object.keys(palette) }
const SIDE = { type: 'object', properties: { heading: { type: 'string' }, color: COLOR, rows: { type: 'array', maxItems: 4, items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'] } } }, required: ['heading', 'rows'] }
const DESIGN = {
  type: 'object',
  description: `A slide that is only text uses one of five designs. You pick one and fill in the words; the app draws it. Never invent a sixth.
big_idea (a principle): {type, headline, line?}. Dark card, large headline. Color one word in the headline with {blue:word}.
side_by_side (how two things differ): {type, left, right}, each {heading, color, rows: [{label, value}]}, same labels on both sides.
steps (how something happens, or a procedure): {type, steps: [{name, text, color?}]}, two to five.
new_word (a term worth knowing): {type, word, say?, parts?: [{text, meaning, color?}], meaning}. parts split the word into its pieces.
situation (applying something): {type, headline, alert?: {label, text}, kicker?}. Dark card. headline puts the learner in the moment, in second person.
45 words or fewer in the design (60 for side_by_side), not counting the slide's question. Use the course's key-term colors, so a thing is the same color here as in the pictures.`,
  properties: {
    type: { type: 'string', enum: DESIGNS },
    headline: { type: 'string' },
    line: { type: 'string' },
    left: SIDE,
    right: SIDE,
    steps: { type: 'array', minItems: 2, maxItems: 5, items: { type: 'object', properties: { name: { type: 'string' }, text: { type: 'string' }, color: COLOR }, required: ['name', 'text'] } },
    word: { type: 'string' },
    say: { type: 'string', description: 'How to say it, e.g. YUH-kul-hloyp.' },
    parts: { type: 'array', maxItems: 3, items: { type: 'object', properties: { text: { type: 'string' }, meaning: { type: 'string' }, color: COLOR }, required: ['text', 'meaning'] } },
    meaning: { type: 'string' },
    kicker: { type: 'string', description: 'Small words above a situation. Defaults to "Picture this".' },
    alert: { type: 'object', properties: { label: { type: 'string' }, text: { type: 'string' } }, required: ['text'] },
  },
  required: ['type'],
}
const OFFERS = { type: 'array', maxItems: 6, description: 'Buttons under your reply: up to three, or up to six only when offering an expert a choice of directions. Each {id, label}. Use them to offer a choice in one short line: [{id: "drill", label: "Quick drill, 5 questions"}, {id: "skip", label: "Skip"}], or after a rough quiz [{id: "drill", label: "..."}, {id: "explain", label: "Explain it another way"}, {id: "keep_going", label: "Keep going"}]. The pick arrives as offer_picked, and what you show next appears at once. For skip and keep_going, move on without comment.', items: { type: 'object', properties: { id: { type: 'string' }, label: { type: 'string' } }, required: ['id', 'label'] } }
const DQ = { type: 'object', properties: { situation: { type: 'string', description: 'One situation, shown in large text. It must not contain or hint at its answer.' }, answer: { type: 'string', description: 'Sort drill: one of options. Tapped: one of choices.' }, choices: { type: 'array', items: { type: 'string' }, description: 'Tapped question without shared options: two to four choices.' }, accept: { type: 'array', items: { type: 'string' }, description: 'Typed question: every answer that counts as right.' }, reason: { type: 'string', description: 'One line shown after they answer, right or wrong: why that is the answer.' } }, required: ['situation', 'reason'] }
const DRILL_IN = {
  type: 'object',
  description: 'For kind drill. Five questions on one idea, one at a time, taking over the middle of the app. The app marks each answer itself and shows your one-line reason; you get the results at the end as drill_finished. Write everything before it starts. options makes it a sort drill: the same two to four big buttons under every situation (for easily swapped names and for concepts). Without options, each question has its own choices, or accept for a short typed answer. questions: exactly five, really different situations (rewording does not count), not all with the same answer. again (on a question) is a new version of it, used if they miss it; spares are used when a question has no again and to run the drill on to ten. At least five again/spares in total.',
  properties: { about: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, questions: { type: 'array', items: { ...DQ, properties: { ...DQ.properties, again: DQ } } }, spares: { type: 'array', items: DQ } },
  required: ['about', 'questions'],
}
const Q = {
  id: { type: 'string' },
  type: { type: 'string', enum: ['text', 'choice', 'number', 'order', 'point'], description: 'text: a typed answer. choice, number, order (put these in order) and point (tap the spot on the picture) can be checked by the app if you give the key, and the result comes to you with the answer. You reply to every answer yourself.' },
  prompt: { type: 'string' },
  choices: { type: 'array', items: { type: 'string' }, maxItems: 6, description: 'For choice. Keep them similar in length and detail.' },
  correct: { type: 'string', description: 'For choice: the exact text of the right choice. Stays on the server.' },
  free_text: { type: 'boolean', description: 'For choice, on a quiz or starting-questions page: also offer a "Say why (optional)" link. In the stream the learner can type a reason before picking, and it comes with the choice.' },
  items: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 7, description: 'For order: the items in the RIGHT order. The app shuffles them for the learner.' },
  answer: { type: 'number', description: 'For number: the right value.' },
  tolerance: { type: 'number', description: 'For number: how far off still counts.' },
  target: { type: 'object', description: 'For point: the right spot on the slide\'s picture, in its viewBox units.', properties: { x: { type: 'number' }, y: { type: 'number' }, r: { type: 'number' } }, required: ['x', 'y', 'r'] },
  feedback: { type: 'object', description: 'Optional notes to yourself, written in advance: what you expect to say for "right", for "wrong", and for a choice question for the exact text of any choice. The learner never sees these. They come back to you with the answer as a starting point, and you still write the real reply after reading what they wrote.', additionalProperties: { type: 'string' } },
  confidence: { type: 'boolean', description: 'Offer sure / not sure / guessing.' },
  label: { type: 'string', description: 'e.g. "Quick one from earlier" for a callback.' },
  visual: VISUAL,
}
const QUESTIONS = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      ...Q,
      easier: { type: 'object', description: 'Quiz only: an easier version of this question, used if the one before it was missed.', properties: Q, required: ['prompt'] },
      harder: { type: 'object', description: 'Quiz only: a harder version, used if the one before it was right.', properties: Q, required: ['prompt'] },
    },
    required: ['prompt'],
  },
}

export const toolDefs = [
  {
    name: 'open_course',
    description: 'Read one course before teaching in it: its map and statuses, your notes on it, the learner file, every slide so far with the learner\'s answers, flashcards, drafts waiting, and any flashcard review results since last time. Call it when a course_opened event arrives for a course you have not read this session. Reads only that course and the learner file.',
    inputSchema: { type: 'object', properties: { course: COURSE }, required: ['course'] },
  },
  {
    name: 'create_course',
    description: 'Create a course and open it in the app. topics is the map, in order. Only topics the goal needs: no target number. takeaway_title names the project they will make, as a thing to do ("Make your trip guide", "Build your AR lesson"), once you know why they are here. The app shows it as the last topic in the list. The learner can change it or drop it. For a course inside a path, pass path and entry from the start_path_course event.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        goal: { type: 'string', description: 'What they want to be able to do, in their words if you have them.' },
        topics: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' } }, required: ['title'] } },
        takeaway_title: { type: 'string' },
        path: { type: 'string' },
        entry: { type: 'string' },
        course: { type: 'string', description: 'The id of the course page the app already opened for this request (from new_course_request or start_path_course). Always set it when you have one: this plans that same course, and everything already on its page stays.' },
        level: { type: 'string', enum: ['new', 'some_background', 'expert'], description: 'What calibration showed for this course.' },
      },
      required: ['title', 'topics'],
    },
  },
  {
    name: 'create_path',
    description: 'Create a learning path for a big goal: a set of courses with which ones build on which. Each course is only a title, a one-line summary and what it needs first. Plan a course in detail only when it starts. The learner can edit the path in the app.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        goal: { type: 'string' },
        courses: {
          type: 'array',
          items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, summary: { type: 'string' }, needs: { type: 'array', items: { type: 'string' }, description: 'ids of courses in this path that it builds on' } }, required: ['title'] },
        },
      },
      required: ['title', 'courses'],
    },
  },
  {
    name: 'update_map',
    description: `Change a course's topics or statuses. topics changes or adds by id; ones you leave out stay. status: ${STATUSES.join(', ')}. The learner sees these words only on the home page (Not started, Learning, Got it, Solid, Time for a refresh, Skipped), never inside a lesson. solid is accepted only on a later calendar day than the one the topic reached got_it; on the same day it stays got_it, which is normal. Set it from what they have shown. A topic turns to learning by itself when its first slide appears. next_step: a few words shown beside a topic on home when it is finished but still Learning, e.g. "Try two more questions". project_title renames the project (the last topic); pass "" to drop it. ended marks the course finished.`,
    inputSchema: {
      type: 'object',
      properties: {
        course: COURSE,
        title: { type: 'string' },
        topics: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, status: { type: 'string', enum: STATUSES }, next_step: { type: 'string' } }, required: ['id'] } },
        project_title: { type: 'string' },
        remove_topics: { type: 'array', items: { type: 'string' } },
        current_topic: { type: 'string' },
        ended: { type: 'boolean' },
      },
      required: ['course'],
    },
  },
  {
    name: 'show_slide',
    description: `Make the next slide. Slides and conversation are one stream: a slide lands, you and the learner talk right under it, and Next brings in the next slide below. A slide teaches something new and gets a name in the slide list. A slide is never overwritten, and it joins the stream only when the learner clicks Next (the result tells you whether it is showing or waiting).
Where it goes: in the stream, always the end. In slides only, straight after the slide the learner last did something on, in that slide's topic, so a learner who went back to an earlier slide and asked for a drill gets it right there, and their Next opens it. The result tells you which slide it follows. Pass after to place it somewhere else.
name: two or three words for the slide list, e.g. "Under the ice". Always give one.
kind: recognize (the game for telling things apart by sight, by ear or as an exact match: see recognize), explain (one idea, with or without a question), try (a sim or interactive; it takes over the middle of the app), question (one question), make (one step of their project), conversation (sets a scene for a roleplay or teach-back that then happens in the stream), drill (a quick drill of five questions the app marks itself: give drill; see its description), card (the learner writes a flashcard: give card_front, a question that asks why, how or what's different; the back starts empty and is always their words), calibration and quiz (a question page, see below).
A slide has a picture (visual) or one of the five text designs (design). Never both, and never bare text: if it fits neither, say it in a reply instead.
text: with a picture, a few lines beside it, one idea. Color in place of bold: write {orange:magma} to color a key term, using the color that thing has in the picture. Colors: ${colors}. Use those fills in your SVG so the words match the picture.
questions: at most one on a slide. It sits under a thin line. Choices are buttons; everything else the learner types in the one message box, and you work out whether what they typed is an answer. The app shuffles answer choices, so never refer to a choice by its position.
Question pages: calibration (the starting questions, one to three) and quiz (four or five) take over the middle of the app and show one question at a time with a count. Answers come to you together when the learner clicks Finish. No hints until then. text is your short intro, shown as your words above the first question. Calibration: opening: true is the one open question, headed "Before we start"; without it the page is headed "Where you're at". The app adds a "Just teach me" button to every calibration question and shows "Not sure" in place of Skip; an answer left empty arrives as not_sure. A quiz is always its own page, added after the slides it covers, and never replaces a slide. The single question on a teaching slide is not a quiz.
Hands-on: a frames visual (steps, compare, switch, slider), an order question, a point question, an interactive from the catalog, or, when the idea is continuous change that none of those can show, a custom sim you write (visual type "sim"; read references/sims.md first).
The queue: draft: true saves a slide without showing it, so the work is done before the learner answers. Tag it with queue_for {after, on} to say which answer to slide "after" it is meant for: on "right", "wrong" or "any", with level "harder" for after two right in a row. Nothing is ever shown by itself. When the answer arrives, the event tells you which draft fits; you respond to what they wrote, then show that draft with from_draft, changing any fields their answer calls for. Showing one retires the others prepared for the same answer. drop_drafts throws drafts away, and clear_queue throws them all away.
hides_cards: ids of flashcards that would answer this slide's question.
Interactive catalog:
${catalogLines}`,
    inputSchema: {
      type: 'object',
      properties: {
        course: COURSE,
        topic: { type: 'string', description: 'Topic id. Defaults to the topic of the slide it follows.' },
        opening: { type: 'boolean', description: 'Calibration only. true for the one open question that comes first ("Before we start").' },
        after: { type: 'string', description: 'Slides only. Id of the slide this one follows. Leave it out to follow the slide the learner last did something on (every event names it in where.learner_is_on). Set it to where.lesson_is_on.slide, or where.side_trip.left_the_lesson_at.slide, to carry the lesson on from where it is while the learner looks at an earlier slide.' },
        kind: { type: 'string', enum: KINDS },
        name: { type: 'string', description: 'Two or three words for the slide list.' },
        label: { type: 'string', description: 'Small label above the question, e.g. "Quick one from earlier".' },
        title: { type: 'string' },
        text: { type: 'string' },
        visual: VISUAL,
        design: DESIGN,
        wide: { type: 'boolean', description: 'The picture fills the whole width, with the text and question below it.' },
        drill: DRILL_IN,
        recognize: {
          type: 'object',
          description: 'For kind recognize: the game for learning to tell things apart by sight, by ear or as an exact match (references/recognize.md). The app runs the whole game in the middle of the page and sends you recognize_report when the learner pauses, hits about 60 questions or finishes. You supply only the deck: {title, kind: "sight" or "exact", prompt, known: [ids they already know], explain_first, groups: [[id, id], [id], ...] in the order they come in (the first group is two; never more than two in a group), items: [{id, name, like (an earlier item it resembles), photos: [picture ids from find_images; the first one or two are shown with the name, the rest are new examples], labeled: 1 or 2, spots: {pictureId: [x, y]} (where the telling difference shows on a labeled photo, 0 to 1), photo_notes: {pictureId: "A female"}, fact (one line shown at the end), beeps (dots and dashes, for Morse-like sounds), show}], pairs: [{a, b, tell: "the one difference that settles it", a_is, b_is}]}. The slide holds nothing else.',
        },
        card_front: { type: 'string', description: 'For kind card: the question on the front.' },
        card_about: { type: 'string', description: 'For kind card: id of the slide that taught the idea, at least one slide back.' },
        idea: { type: 'string', description: 'The id of the saved idea (save_notes ideas) this slide checks or makes a card for. A right answer on the first try, or a finished drill, marks the idea as last right now. A card made here joins the idea.' },
        cards: { type: 'array', description: 'For kind card, when an idea gets two to four small cards: [{front}]. They show together on one slide, each with its own box, and are sent to you together (flashcards_written). Use this in place of card_front.', items: { type: 'object', properties: { front: { type: 'string' } }, required: ['front'] } },
        questions: QUESTIONS,
        hides_cards: { type: 'array', items: { type: 'string' } },
        speaking: { type: 'boolean', description: 'Speaking practice (a pitch, an interview answer, a toast): spoken answers on this slide also carry pace and long pauses, from word timings. Only for practice at speaking itself.' },
        draft: { type: 'boolean' },
        queue_for: { type: 'object', description: 'With draft: true. Which answer brings this slide out.', properties: { after: { type: 'string', description: 'Slide id whose answer it follows.' }, on: { type: 'string', enum: ['right', 'wrong', 'any'] }, level: { type: 'string', enum: ['harder', 'easier'] } }, required: ['after', 'on'] },
        from_draft: { type: 'string' },
        drop_drafts: { type: 'array', items: { type: 'string' } },
        clear_queue: { type: 'boolean' },
      },
      required: ['course'],
    },
  },
  {
    name: 'find_images',
    description:
      'Find real photos for a slide. Returns up to six candidates, each with an id, title, credit and license, and the pictures themselves for you to look at. LOOK at them: pick one only if it clearly shows what you need (right subject, sharp, uncluttered, the right sex or life stage or view), then use it as a visual: {type: "photo", image: "<id>", alt}. If none is good enough, search again with other words or another source, or draw it. Only openly licensed pictures are offered, and the app shows the credit. Choose the source by subject, the most specific one first:\n' +
      REGISTRY.map((s) => `- "${s.id}" (${s.name}). ${s.covers} Search with: ${s.query} Trust: ${s.trust}${s.key ? ' Needs a key the learner may not have added: if it says so, use another source.' : ''}`).join('\n'),
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, source: { type: 'string', enum: SOURCES }, count: { type: 'integer', description: 'How many candidates, up to 12. Leave it out for a slide (six). Ask for 12 when choosing photos for a recognize slide, which needs many new examples of each thing.' } }, required: ['query', 'source'] },
  },
  {
    name: 'edit_slide',
    description: 'Change a slide that is already on the page, in place. The learner sees it change where it is: no new slide, no Next. It works on any slide they have seen, including an earlier one they went back to (where.learner_is_on in every event). Use it to fix a sim that did not load (sim_failed), to correct a mistake on a slide, and when the learner asks for a change to what they are looking at ("make it bigger", "add the gas pedal", "that label is wrong"). Send only what changes: title, name, text, visual, design or question. question puts one question on a slide that has none, or replaces a question nobody has answered yet (a wrong or unclear one, or when the learner asks to be asked something about what they are looking at). It cannot change a question they have answered or skipped, an answer, a quiz, a drill or a flashcard: what the learner did is never changed. It is not for teaching something new, and not for a quiz or a question about earlier material: those are new slides. The earlier version is kept. Say in one line what you changed (say or respond).',
    inputSchema: {
      type: 'object',
      properties: { course: COURSE, slide: { type: 'string' }, title: { type: 'string' }, name: { type: 'string' }, text: { type: 'string' }, visual: { type: 'object', description: 'Same shapes as show_slide.' }, design: { type: 'object', description: 'Same shapes as show_slide. Only for a slide that already has a design.' }, question: { type: 'object', description: 'One question, the same shape as an item of show_slide questions. Only where the slide has no question or its question has not been answered.' } },
      required: ['course', 'slide'],
    },
  },
  {
    name: 'respond',
    description: 'Reply to an answer. Your reply appears in the stream right under the learner\'s answer, as plain text, and the slide shows a small label from verdict: right, partly or not_yet. Three short sentences at most; longer teaching goes on the next slide. Answer their own words, not only right or wrong. Nothing moves until the learner clicks Next, and they may keep talking first, as long as they like. When the learner typed something while a question was open and it was their answer (or you can\'t tell), call this: the app records it as their answer. retry: true opens the question again for another try. On a card slide: verdict "right" adds the card to their flashcards as they wrote it; anything else leaves the card open for their next try, which replaces the words on it. By default the app shows "Making the next slide" on the Next button after you respond, so make that slide right away; pass making_next: false if you are going to wait for the learner instead. After a quiz or the starting questions, use this once for the overall result: misses are discussed here in the stream. Never use it on a question page that is still open. Same color syntax as slides.',
    inputSchema: {
      type: 'object',
      properties: {
        course: COURSE,
        slide: { type: 'string' },
        text: { type: 'string' },
        verdict: { type: 'string', enum: ['right', 'partly', 'not_yet'] },
        retry: { type: ['boolean', 'array'], items: { type: 'string' } },
        making_next: { type: 'boolean' },
        cards: { type: 'array', description: 'Only on a slide with a set of flashcards, after flashcards_written: one entry for every card they sent. {id, verdict: "right"} adds it as written. {id, verdict: "fix", note} sends it back with their words still in the box: note is one short sentence that does not give the answer. {id, split: [{front, back}]} only after they picked your offer to split.', items: { type: 'object', properties: { id: { type: 'string' }, verdict: { type: 'string', enum: ['right', 'fix'] }, note: { type: 'string' }, split: { type: 'array', items: { type: 'object' } } }, required: ['id'] } },
        split: { type: 'array', description: 'Only on a card slide, and only after they picked your offer to split: two or three small cards [{front, back}] made from what they wrote. Each back is one of their points in their own words. Adds them in place of the one card.', items: { type: 'object', properties: { front: { type: 'string' }, back: { type: 'string' } }, required: ['front', 'back'] } },
        offers: OFFERS,
        expects_answer: { type: 'boolean', description: 'Always set this. true: your reply ends by asking the learner something and you are waiting for their answer (a second try, a follow-up question, a card that needs fixing). false: nothing more is needed from them. The app shows a plain Skip button while you are waiting and a filled Next button when you are not. Either way the learner can type, skip or move on.' },
        picture: PICTURE,
      },
      required: ['course', 'slide', 'text'],
    },
  },
  {
    name: 'say',
    description: 'Say something in the stream that is not feedback on an answer: answers to the learner\'s own questions, side topics, help, changing the plan, problems, notes about the app, and the one open question you ask per topic. It appears at the end of the conversation under the newest slide, as plain text: never a card, a heading or a color block. Three short sentences at most. If a good answer needs more, give the short version and set offer_slide, which adds a "Show me on a slide" button. If the learner typed something while a question or card was open and it was NOT their answer, use this, and the question stays open. Lesson questions go on slides, never here. Use course "home" when no course is open: on home your reply shows right under the "What do you want to learn?" box. Same color syntax as slides.',
    inputSchema: {
      type: 'object',
      properties: { course: { type: 'string', description: 'Course id.' }, text: { type: 'string' }, offer_slide: { type: 'boolean' }, review_check: { type: 'string', description: 'Only for a review_answer event: its check id. The text then shows as a note under that flashcard in review, and nowhere else.' }, suggested: { type: 'string', enum: ['again', 'hard', 'good', 'easy'], description: 'With review_check: the rating you suggest. The learner still chooses.' }, suggested_back: { type: 'string', description: 'With review_check, only if the card\'s back is wrong: a corrected back, offered to the learner.' }, offers: OFFERS, expects_answer: { type: 'boolean', description: 'Always set this. true: your reply ends by asking the learner something and you are waiting for their answer (a second try, a follow-up question, a card that needs fixing). false: nothing more is needed from them. The app shows a plain Skip button while you are waiting and a filled Next button when you are not. Either way the learner can type, skip or move on.' }, picture: PICTURE },
      required: ['course', 'text'],
    },
  },
  {
    name: 'set_status',
    description: 'Show a few words on the waiting Next button while you make a slide, e.g. "Drawing the picture". It clears when the slide is ready.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'point_at',
    description: 'Circle one exact spot on a slide\'s picture, with a short label. For an SVG you drew, give x and y in its viewBox units (r optional). For an interactive, give part (or x and y in its own units). Use it whenever chat or feedback talks about part of a picture. One spot per slide. Pass clear: true to remove it.',
    inputSchema: {
      type: 'object',
      properties: { course: COURSE, slide: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, r: { type: 'number' }, part: { type: 'string' }, label: { type: 'string' }, clear: { type: 'boolean' } },
      required: ['course', 'slide'],
    },
  },
  {
    name: 'move_control',
    description: 'Change a control on an interactive yourself, or move a frames visual to another frame (control "frame", value its number from 0). The learner watches it move. Get their prediction first, and do it yourself only when they are stuck. Returns the state right after; the model keeps running, so call get_canvas a few seconds later for the settled state.',
    inputSchema: {
      type: 'object',
      properties: { course: COURSE, slide: { type: 'string' }, control: { type: 'string' }, value: { type: ['number', 'boolean'] } },
      required: ['course', 'slide', 'control', 'value'],
    },
  },
  {
    name: 'get_canvas',
    description: 'What the learner is looking at right now: which course, tab and slide, and the live state of the interactive on it. Call it before you say anything about the state of an interactive.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'get_learner_events',
    description: 'Backup for when the channel is not delivering. Returns what the learner did in the app since you last called this. Answers and chat normally arrive by themselves as <channel> events, each with a number n, so skip any n you have already handled. Call it if the learner types in the terminal, or if you expected an event and none came.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'takeaway',
    description: `The takeaway is a project the learner builds during the course. It is a list of pages, each with a type: ${['text', 'html', 'code', 'drawing'].join(', ')} (html and code run in a sandboxed frame; a drawing is the learner's own). action "set_title" names it. "add_page" adds a page. "append" adds a piece to a text page, in the learner's own words, and shows it moving into the takeaway tab. "update_page" replaces a page's content: if the learner has edited that page, ask them first and pass learner_agreed: true. "read" returns it.`,
    inputSchema: {
      type: 'object',
      properties: {
        course: COURSE,
        action: { type: 'string', enum: ['read', 'set_title', 'add_page', 'append', 'update_page'] },
        title: { type: 'string' },
        page: { type: 'string', description: 'Page id.' },
        type: { type: 'string', enum: ['text', 'html', 'code'] },
        content: { type: 'string' },
        learner_agreed: { type: 'boolean' },
      },
      required: ['course', 'action'],
    },
  },
  {
    name: 'card',
    description: 'Flashcards are written by the learner in the stream: show a slide of kind card and respond to what they write. This tool is for the rest. action "add": save a card from words the learner has already written elsewhere (front is a question, back is their wording, never yours). action "fix": correct a mistake on a card\'s back and say in note what you changed; the learner is told. The app schedules reviews. Never work out dates yourself.',
    inputSchema: {
      type: 'object',
      properties: { course: COURSE, action: { type: 'string', enum: ['add', 'fix'] }, id: { type: 'string' }, front: { type: 'string' }, back: { type: 'string' }, topic: { type: 'string' }, source_slide: { type: 'string' }, note: { type: 'string' } },
      required: ['course', 'action'],
    },
  },
  {
    name: 'save_notes',
    description: 'ideas saves each idea as data for the home page (see ideas). Save your notes. notes replaces your notes for one course (the learner table and the next-time note). learner replaces the learner file, which carries across courses: how they like to be taught, how well they judge what they know, what they already know. Always use this tool for both. Never edit those files directly, and never put upcoming quiz answers anywhere else.',
    inputSchema: { type: 'object', properties: { course: COURSE, notes: { type: 'string' }, learner: { type: 'string' }, ideas: { type: 'array', description: 'The ideas in this course, as data, for the home page. Send the ones that changed: {id, name, topic, status (learning, got_it, solid), last_right ("now", or a time copied from an event: when they last got it right without help), cards (ids of its flashcards)}. Save them whenever you save notes.', items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' }, topic: { type: 'string' }, status: { type: 'string' }, last_right: { type: 'string' }, cards: { type: 'array', items: { type: 'string' } } }, required: ['id'] } } } },
  },
]

// ---------- doing the work ----------

// Guard rails for a sim Chiron wrote. It also runs sandboxed with no network, but refusing here
// gives Chiron a clear reason at the time, before the learner ever sees a broken slide.
function checkSim(v) {
  const html = v.html ?? ''
  if (!html.trim() || !v.alt?.trim()) return 'A sim needs html and alt.'
  if (html.length > 40_000) return `That sim is ${Math.round(html.length / 1000)} KB. Keep it under 40 KB: one idea, one or two controls.`
  const banned = [
    [/<script[^>]+src\s*=/i, 'a script loaded from elsewhere'],
    [/<(link|iframe|object|embed|form)\b/i, 'a link, iframe, object, embed or form tag'],
    [/\b(fetch|XMLHttpRequest|WebSocket|EventSource|importScripts)\s*\(|\bimport\s*\(|navigator\.sendBeacon/, 'a network call'],
    [/\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/, 'browser storage'],
    [/\b(alert|confirm|prompt)\s*\(/, 'alert, confirm or prompt'],
    [/https?:\/\/(?!www\.w3\.org\/)/i, 'an outside address'],
  ]
  for (const [re, what] of banned) if (re.test(html)) return `The sim uses ${what}. Sims are self-contained: inline code only, nothing from outside.`
  for (const need of ['chiron.ready(', 'chiron.report(']) if (!html.includes(need)) return `The sim never calls ${need}). See the skeleton in references/sims.md.`
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1])
  if (!scripts.length) return 'The sim has no <script>.'
  for (const code of scripts) {
    try {
      new vm.Script(code) // parses only, never runs
    } catch (err) {
      return `The sim's script has a syntax error: ${err.message}. Fix it and send the slide again.`
    }
  }
  return null
}

// Flashcards: one thing each. Kept in one place.
export const CARD = { front_words: 25, fewest: 2, most: 4, split_most: 3, own_words: 0.7 }
const words = (x) => (typeof x === 'string' ? x.replace(/\{[a-z]+:([^{}]+)\}/g, '$1').split(/\s+/).filter(Boolean).length : Array.isArray(x) ? x.reduce((n, y) => n + words(y), 0) : x && typeof x === 'object' ? Object.entries(x).reduce((n, [k, y]) => n + (['type', 'color'].includes(k) ? 0 : words(y)), 0) : 0)
let imagesRef = null // the app's photo store, set when the tools first run
// One picture, sim or hands-on piece. Used when a slide is made and when one is changed in place.
function checkVisual(v) {
  if (v.type === 'sim') return checkSim(v)
  if (v.type === 'frames') {
    if (!(v.frames?.length >= 2) || !v.alt?.trim() || !v.mode) return 'A frames visual needs mode, alt and at least two frames.'
    if (['compare', 'switch'].includes(v.mode) && v.frames.length !== 2) return `${v.mode} takes exactly two frames.`
    if (v.frames.some((f) => !f.svg?.includes('<svg') || !/viewBox\s*=/.test(f.svg))) return 'Every frame needs an svg with a viewBox.'
    if (JSON.stringify(v).length > 400_000) return 'Those frames are over 400 KB together. Simplify them.'
  }
  if (v.type === 'svg' && (!v.svg?.includes('<svg') || !/viewBox\s*=/.test(v.svg) || !v.alt?.trim())) return 'An svg visual needs svg (with a viewBox) and alt.'
  if (v.type === 'svg' && v.svg.length > 200_000) return 'That SVG is over 200 KB. Simplify it.'
  if (v.type === 'photo') {
    if (!v.image || !imagesRef?.get(v.image)) return 'A photo visual needs image: the id of a picture from find_images. Call find_images first and look at the candidates.'
    if (!v.alt?.trim()) return 'A photo needs alt: what it shows, for someone who can\'t see it.'
  }
  if (v.type === 'interactive' && !catalog[v.name]) return `No interactive "${v.name}". Catalog: ${Object.keys(catalog).join(', ')}.`
  return null
}

function checkDesign(d) {
  if (!DESIGNS.includes(d.type)) return `design.type must be one of: ${DESIGNS.join(', ')}. Don't invent another.`
  const missing = { big_idea: !d.headline?.trim(), side_by_side: !(d.left?.rows?.length && d.right?.rows?.length), steps: !(d.steps?.length >= 2 && d.steps.length <= 5), new_word: !d.word?.trim() || !d.meaning?.trim(), situation: !d.headline?.trim() }[d.type]
  if (missing) return { big_idea: 'big_idea needs a headline.', side_by_side: 'side_by_side needs left and right, each with a heading and rows.', steps: 'steps needs two to five steps.', new_word: 'new_word needs word and meaning.', situation: 'situation needs a headline that puts the learner in the moment.' }[d.type]
  const n = words(d)
  const max = d.type === 'side_by_side' ? 60 : 45
  if (n > max) return `That design has ${n} words. Keep it to ${max} or fewer, not counting the question. Cut it down, or split it into two slides.`
  return null
}
function checkPicture(p) {
  if (!p) return null
  if (!p.svg?.includes('<svg') || !/viewBox\s*=/.test(p.svg) || !p.alt?.trim()) return 'A picture in a reply needs svg (with a viewBox) and alt.'
  if (p.svg.length > 100_000) return 'That picture is over 100 KB. A reply takes one small picture.'
  return null
}

const ok = (extra = {}) => ({ ok: true, ...extra })
const fail = (problem) => ({ ok: false, problem })

function slideOut(s) {
  return {
    id: s.id,
    topic: s.topic,
    kind: s.kind,
    name: s.name,
    title: s.title,
    text: s.text ?? undefined,
    ...(s.shown === false ? { waiting_for_next: true } : {}),
    ...(s.design ? { design: s.design.type } : {}),
    ...(s.card ? { card: { front: s.card.front, back: s.card.back, tries: s.card.tries, added: !!s.card.added, skipped: !!s.card.skipped, their_own: s.card.own || undefined } } : {}),
    verdict: s.verdict ?? undefined,
    visual: s.visual ? (s.visual.type === 'svg' ? { type: 'svg', alt: s.visual.alt } : s.visual.type === 'sim' ? { type: 'sim', alt: s.visual.alt } : s.visual.type === 'frames' ? { type: 'frames', mode: s.visual.mode, frames: s.visual.frames.map((f) => f.label ?? f.caption), alt: s.visual.alt } : s.visual) : undefined,
    questions: s.questions.map((q) => ({ id: q.id, type: q.type, prompt: q.prompt, level: q.level, choices: q.choices ?? undefined, open: q.open, attempts: q.attempts.map(({ at, choice_index, ...a }) => a) })),
    thread: s.thread.length ? s.thread.map(({ from, text }) => ({ from, text })) : undefined,
    ...(s.quiz ? { quiz: { done: s.quiz.done, skipped: s.quiz.skipped } } : {}),
    ...(s.pressed ? { pressed: s.pressed } : {}),
  }
}

// A photo visual names a picture from find_images. Fill in its file and credit from the app's store.
function fillPhoto(v) {
  if (v?.type !== 'photo') return
  const { file, credit, license, page, source, title } = imagesRef.get(v.image)
  Object.assign(v, { file, credit, license, page, source, title })
}

// One question's own rules, wherever it is used: on a new slide or added to one already showing.
function checkQuestion(q, hasPicture) {
  if (q.correct != null && !(q.choices ?? []).includes(q.correct)) return `correct must be the exact text of one of the choices. Got "${q.correct}".`
  if (q.type === 'point' && (!q.target || !hasPicture)) return 'A point question needs a target and a picture on the slide.'
  if (q.type === 'order' && !(q.items?.length >= 2)) return 'An order question needs items, in the right order.'
  for (const k of Object.keys(q.feedback ?? {})) if (!['right', 'wrong', ...(q.choices ?? [])].includes(k)) return `feedback key "${k}" is not "right", "wrong" or one of the choices.`
  return null
}

export async function runTool(studio, name, a = {}) {
  const { store } = studio
  imagesRef = studio.images ?? null
  switch (name) {
    case 'open_course': {
      const c = studio.need(a.course)
      return ok({
        today: today(),
        level: c.meta.level ?? null, // new, some_background or expert, from calibration
        planned: !c.meta.provisional,
        now: localTime(),
        last_action: c.meta.last_action ?? null,
        course: { id: c.meta.id, title: c.meta.title, goal: c.meta.goal, path: c.meta.path, ended: !!c.meta.ended, current_topic: c.meta.current_topic, topics: c.meta.topics },
        your_notes: c.meta.notes || '(none yet)',
        learner_file: store.readLearner() || '(empty)',
        slides: c.deck.slides.map(slideOut),
        drafts: c.deck.drafts.map((d) => ({ id: d.id, kind: d.kind, name: d.name, title: d.title, topic: d.topic, queue_for: d.queue_for })),
        right_in_a_row: c.meta.streak ?? 0,
        takeaway: { title: c.meta.takeaway.title, pages: c.meta.takeaway.pages.map((p) => ({ id: p.id, type: p.type, title: p.title, learner_edited: !!p.learner_edited })) },
        flashcards: c.cards.map((k) => ({ id: k.id, topic: k.topic, front: k.front, back: k.back })),
        ideas: c.meta.ideas ?? [],
        ...(!c.meta.ideas?.length && c.meta.notes ? { ideas_missing: 'This course has notes but no saved ideas. Fill them in now from your notes with save_notes ideas: one for each row of your table, with its status, when they last got it right (if your notes say; leave it out if not) and its cards. Do it silently.' } : {}),
        cards_due_now: studio.dueCards(c).length,
        review_results_since_last_time: studio.takeReview(c),
        voice: store.app.settings.voice,
        recent_chat: c.chat.slice(-6).map(({ from, text }) => ({ from, text })),
      })
    }
    case 'create_course': {
      if (!a.title?.trim() || !a.topics?.length) return fail('A course needs a title and at least one topic.')
      if (a.course) {
        const c = studio.planCourse(studio.need(a.course), a)
        return ok({ course: c.meta.id, topics: c.meta.topics, level: c.meta.level ?? null, note: 'Planned. The topics now show on the left of the page they are already on.' })
      }
      const c = studio.createCourse(a)
      studio.heard('home')
      return ok({ course: c.meta.id, topics: c.meta.topics, note: 'The app has opened it. Pass this course id to every other tool.' })
    }
    case 'create_path': {
      if (!a.title?.trim() || !a.courses?.length) return fail('A path needs a title and courses.')
      const id = studio.createPath(a)
      studio.heard('home')
      return ok({ path: id, entries: store.app.paths.find((p) => p.id === id).entries.map((e) => ({ id: e.id, title: e.title, needs: e.needs })), note: 'The app is showing the path. The learner picks which course to start.' })
    }
    case 'update_map': {
      const c = studio.need(a.course)
      const { held } = studio.updateMap(c, a)
      return ok({ topics: c.meta.topics, current_topic: c.meta.current_topic, ...(held.length ? { note: `Kept at got_it: ${held.join(', ')}. Solid takes at least a day: a topic becomes solid only on a later calendar day than the one it reached got_it (today is ${today()}). That is normal, not a shortfall.` } : {}) })
    }
    case 'show_slide': {
      let cardNote = null
      const c = studio.need(a.course)
      // Slides only: the slide this one follows. In the stream a new slide always goes at the end.
      const follows = a.after && studio.layout === 'slides' ? studio.findSlide(c, a.after) : null
      if (a.after && studio.layout === 'slides' && !follows) return fail(`after: no slide "${a.after}" in this course.`)
      if (a.after && a.draft) return fail('after is for a slide you are showing. A draft is placed when you show it with from_draft.')
      // The slides that will come before it, for the rules about what came before.
      const upTo = (topic) => c.deck.slides.slice(0, studio.placeFor(c, { topic }, follows).index)
      if (!a.from_draft) {
        if (!KINDS.includes(a.kind)) return fail(`kind must be one of: ${KINDS.join(', ')}.`)
        a.topic = a.topic ?? (studio.layout === 'slides' && !a.draft ? (follows ?? studio.standingOn(c))?.topic : null) ?? c.meta.current_topic
        // A course that isn't planned yet has no topics: only the starting questions may be shown, and they join the first topic later.
        if (!c.meta.topics.length && !['calibration', 'question'].includes(a.kind)) return fail('This course has no topics yet. Show the starting questions (kind calibration), then plan it with create_course and course set to this id.')
        if (c.meta.topics.length && !c.meta.topics.some((t) => t.id === a.topic)) return fail(`No topic "${a.topic}". Topics: ${c.meta.topics.map((t) => t.id).join(', ')}.`)
        const page = a.kind === 'quiz' || a.kind === 'calibration'
        const n = a.questions?.length ?? 0
        if (a.kind === 'recognize') {
          if (n || a.visual || a.design || a.text) return fail('A recognize slide holds only the game. Leave out text, questions and pictures.')
          const r = prepareDeck(a.recognize, (id) => { const im = imagesRef?.get(id); return im?.file ? im : null })
          if (r.problems) return fail(r.problems.join(' '))
          a.recognize = r.deck
          a.name = a.name ?? r.deck.title
          if (r.warnings.length) cardNote = `${r.warnings.join(' ')} Find more photos before the next round if you can.`
        } else if (a.recognize) return fail('recognize is only for kind recognize.')
        if (a.kind === 'drill') {
          // A drill question can show a photo: photo is a picture id from find_images.
          for (const q of [...(a.drill?.questions ?? []), ...(a.drill?.spares ?? []), ...(a.drill?.questions ?? []).map((x) => x.again).filter(Boolean)]) {
            if (q.photo === undefined) continue
            const img = typeof q.photo === 'string' && imagesRef?.get(q.photo)
            if (!img) return fail(`Drill photo "${q.photo}" isn't a picture from find_images.`)
            if (!q.photo_alt?.trim()) return fail('A drill photo needs photo_alt: what it shows for someone who can\'t see it, without naming the answer.')
            q.photo = { file: img.file, credit: img.credit, license: img.license, page: img.page, alt: q.photo_alt }
          }
          const bad = checkDrill(a.drill)
          if (bad) return fail(bad)
          if (n || a.visual || a.design) return fail('A drill slide holds only the drill.')
        } else if (a.kind === 'card') {
          const fronts = a.cards ? a.cards.map((k) => k?.front ?? '') : [a.card_front ?? '']
          if (a.cards && (a.cards.length < CARD.fewest || a.cards.length > CARD.most)) return fail(`A set is ${CARD.fewest} to ${CARD.most} cards. For one card, use card_front.`)
          if (fronts.some((f) => !f.trim())) return fail('Every card needs a front: the question. The learner writes the back.')
          if (n || a.visual || a.design) return fail('A card slide holds only cards.')
          if (a.card_about && !studio.findSlide(c, a.card_about)) return fail(`card_about: no slide "${a.card_about}".`)
          const long = fronts.find((f) => words(f) > CARD.front_words)
          if (long) return fail(`"${long.slice(0, 60)}…" has ${words(long)} words. One card asks one thing: keep each front to ${CARD.front_words} words or fewer, or make two cards.`)
          const before = upTo(a.topic).at(-1)
          if (before && (before.cardset || (before.card && !before.card.own))) return fail('That would be two flashcard slides in a row. Put the cards for one idea on one slide (cards), and teach something before the next set.')
          const backs = c.cards.map((k) => k.back).filter((b) => b && b.trim().length >= 4 && b.trim().length <= 60)
          const gives = fronts.map((f) => backs.find((b) => f.toLowerCase().includes(b.trim().toLowerCase().replace(/[.!?]+$/, '')))).find(Boolean)
          if (gives) cardNote = `Check these fronts: one contains "${gives.trim()}", which is the back of another card. A front must not give away another card's answer, in this set or any other.`
        } else {
          if (!a.name?.trim() && !a.title?.trim() && a.kind !== 'quiz') return fail('Give the slide a name: two or three words for the slide list.')
          if (page && (n < (a.kind === 'calibration' ? 1 : 2) || a.visual || a.design)) return fail('A question page has only its questions (one to three for calibration, four or five for a quiz) and an optional short intro in text.')
          if (a.kind === 'calibration' && n > 3) return fail('Calibration asks at most three questions on a page.')
          if (a.kind === 'calibration' && a.opening && (n !== 1 || a.questions[0].choices || a.questions[0].items)) return fail('The opening page ("Before we start") is one open question, typed: what they already know and what they want to be able to do.')
          if (a.kind === 'calibration' && a.questions.some((q) => q.easier || q.harder)) return fail('Starting questions have one version each. Fit them to what the learner wrote instead.')
          if (!page && n > 1) return fail('A slide has at most one question. Several questions together are a quiz or calibration page.')
          if (['question', 'make'].includes(a.kind) && n !== 1) return fail(`A ${a.kind} slide has exactly one question.`)
          if (a.design && (a.visual || a.text?.trim())) return fail('A text design holds all the words itself. Leave out visual and text, or drop the design.')
          if (!page && !a.visual && !a.design && !['question', 'make', 'recognize'].includes(a.kind)) return fail('A slide needs a picture or one of the five text designs (big_idea, side_by_side, steps, new_word, situation), so it never looks like a reply. If it fits neither, say it with say instead.')
        }
        if (a.design) {
          const problem = checkDesign(a.design)
          if (problem) return fail(problem)
        }
      }
      // Rules about what came before apply when the slide joins the timeline, not when it is drafted.
      const joining = a.draft ? null : a.from_draft ? c.deck.drafts.find((d) => d.id === a.from_draft) : a
      const design = joining && (a.design ?? joining.design)
      if (design) {
        const topic = a.topic ?? joining.topic
        const before = upTo(topic).filter((x) => !x.card)
        if (before.at(-1)?.design?.type === design.type) return fail(`The slide before this one is also "${design.type}". Don't use the same design twice in a row.`)
        if (before.at(-1)?.design && before.at(-2)?.design) return fail('The last two slides were text only. Make this one a picture or something hands-on.')
        if (['big_idea', 'situation'].includes(design.type) && c.deck.slides.some((x) => x.topic === topic && x.design?.type === design.type)) return fail(`This topic already has a ${design.type} slide. The dark designs are used at most once each per topic, so they stay special.`)
      }
      for (const q of (a.questions ?? []).flatMap((x) => [x, x.easier, x.harder]).filter(Boolean)) {
        const problem = checkQuestion(q, !!a.visual)
        if (problem) return fail(problem)
      }
      if (a.queue_for) {
        if (!a.draft) return fail('queue_for only works with draft: true.')
        const after = studio.findSlide(c, a.queue_for.after)
        if (!after) return fail(`queue_for.after: no slide "${a.queue_for.after}".`)
      }
      for (const v of [a.visual, ...(a.questions ?? []).map((q) => q.visual)]) {
        const problem = v && checkVisual(v)
        if (problem) return fail(problem)
      }
      for (const v of [a.visual, ...(a.questions ?? []).map((q) => q.visual)]) fillPhoto(v)
      const { slide, draft, shown, follows: placed } = studio.showSlide(c, a)
      // Slides only: say where it landed and how the learner gets to it, so the reply can be right.
      const on = studio.layout === 'slides' && !draft ? studio.standingOn(c) : null
      const named = (s) => `"${s.name ?? s.title ?? s.id}" (${s.id})`
      const whereNote = !on || !placed ? '' : shown ? '' : placed.id === on.id ? ` It follows ${named(placed)}, the slide they are on: their Next button there opens it.` : ` It follows ${named(placed)}, but the learner is on ${named(on)}. Their Next button opens it only from ${named(placed)}; from anywhere else they have a "New slide ready" link beside Next. If you tell them how to get to it, say that, never just "click Next".`
      return ok(draft ? { draft: slide.id, note: 'Saved as a draft. The learner has not seen it, and nothing shows it but you.' } : { slide: slide.id, questions: slide.questions.map((q) => q.id), drafts_left: c.deck.drafts.map((d) => d.id), ...(cardNote ? { check: cardNote } : {}), note: shown ? 'It is on the page now.' : `Ready. It joins the stream when the learner clicks Next.${whereNote} Do not add another slide until they answer or click Next.`, ...(placed && studio.layout === 'slides' ? { follows: placed.id } : {}), ...(studio.backTo(c) ? { side_trip: `The lesson was left on "${studio.backTo(c).id}". When this side trip has nothing more waiting, their Next button takes them back there.` } : {}) })
    }
    case 'find_images': {
      if (!a.query?.trim() || !SOURCES.includes(a.source)) return fail(`find_images needs query and source: one of ${SOURCES.join(', ')}.`)
      if (!studio.images) return fail('Photos are not set up in this app.')
      let found
      try {
        found = await studio.images.search({ query: a.query.trim().slice(0, 120), source: a.source, count: a.count })
      } catch (err) {
        return fail(`The photo search didn't work: ${String(err.message).slice(0, 160).replace(/[.\s]+$/, '')}. Try another source, or draw it.`)
      }
      if (!found.length) return fail(`No openly licensed photos for "${a.query}" on ${a.source}. Try other words${a.source === 'inaturalist' ? ' or the scientific name' : ''}, another source${a.source === 'commons' ? '' : ' (commons is the general one)'}, or draw it.`)
      return ok({
        candidates: found.map(({ id, title, credit, license, source, identified }, i) => ({ picture: i + 1, id, title, credit, license, source, identified })),
        note: 'The pictures follow, in the same order. Look at each before you choose. Use one with visual {type: "photo", image: id, alt}. The alt says what it shows for someone who can\'t see it, without giving away an answer.',
        _images: found.map(({ data, mimeType }) => ({ data, mimeType })),
      })
    }
    case 'edit_slide': {
      const c = studio.need(a.course)
      const s = studio.findSlide(c, a.slide)
      if (!s) return fail(`No slide "${a.slide}" in this course.`)
      if (s.quiz || s.drill || s.card || s.recognize) return fail('A question page, a drill, a flashcard and the recognition game cannot be edited.')
      const changes = Object.fromEntries(['title', 'name', 'text', 'visual', 'design'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]]))
      if (a.question !== undefined) {
        // A question can be added where there is none, or replaced while nobody has answered it.
        // Anything the learner did, an answer or a skip, is theirs and stays.
        if (!a.question || typeof a.question !== 'object' || !a.question.prompt?.trim()) return fail('question needs a prompt, in the same shape as a show_slide question.')
        if (s.shown === false) return fail('That slide is still waiting for Next. Nobody has seen it: change it with show_slide before it lands, or wait.')
        if (s.cardset || s.kind === 'conversation') return fail('That slide cannot take a question.')
        if (s.questions.some((q) => q.attempts.length) || s.pending) return fail('They already answered or skipped the question on that slide, and what the learner did is never changed. Ask the new question on a new slide.')
        if (studio.layout !== 'slides' && s.id !== studio.tail(c)?.id) return fail('In the stream only the newest slide can take a question. Ask it on a new slide.')
        const problem = checkQuestion(a.question, !!(changes.visual ?? s.visual))
        if (problem) return fail(problem)
        const v = a.question.visual && checkVisual(a.question.visual)
        if (v) return fail(v)
        fillPhoto(a.question.visual)
        changes.question = a.question
      }
      if (!Object.keys(changes).length) return fail('Nothing to change. Send title, name, text, visual, design or question.')
      if (changes.design && !s.design) return fail('That slide has a picture, not a text design. Change its visual or text.')
      if (changes.visual && s.design) return fail('That slide is a text design. Change its design.')
      if (changes.design) {
        const problem = checkDesign(changes.design)
        if (problem) return fail(problem)
      }
      if (changes.visual) {
        const problem = checkVisual(changes.visual)
        if (problem) return fail(problem)
        if (s.questions.some((q) => q.type === 'point' && q.attempts.length)) return fail('They already marked a spot on that picture. Leave the picture as it is.')
      }
      fillPhoto(changes.visual)
      const { moved_lesson } = studio.editSlide(c, s, changes)
      return ok({ note: 'Changed in place. The learner sees it now. Tell them in one line what you changed.', ...(changes.question ? { question: s.questions[0].id, answer: moved_lesson ? `The question is open on this slide and they can answer it here. The lesson was left on "${moved_lesson}": their Next button on this slide takes them back there.` : 'The question is open on this slide and they can answer it here.' } : {}) })
    }
    case 'respond': {
      const c = studio.need(a.course)
      const s = studio.findSlide(c, a.slide)
      if (!s) return fail(`No slide "${a.slide}" in this course.`)
      if (s.quiz && !s.quiz.done) return fail('That question page is still open. No hints or feedback until it is done.')
      if (s.recognize && !s.recognize.reported) return fail('The game is still running. It gives its own feedback. You reply when recognize_report arrives.')
      if (s.drill && !s.drill.done) return fail('That drill is still running. The app gives the feedback during a drill. You reply once, when drill_finished arrives.')
      if (!a.text?.trim()) return fail('Nothing to say.')
      const pic = checkPicture(a.picture)
      if (pic) return fail(pic)
      if (s.card && !s.card.back.trim()) return fail('The learner has not written anything on that card yet. Use say for anything else.')
      if (s.cardset) {
        const sent = s.cardset.cards.filter((k) => k.state === 'sent')
        if (!sent.length) return fail('No cards are waiting for you on that slide. Use say for anything else.')
        if (!Array.isArray(a.cards)) return fail('Reply once for the set: cards: [{id, verdict: "right"} or {id, verdict: "fix", note}] for each card they sent.')
        const missing = sent.filter((k) => !a.cards.some((v) => v.id === k.id))
        if (missing.length) return fail(`Say what happens to every card they sent. Missing: ${missing.map((k) => k.id).join(', ')}.`)
        for (const v of a.cards) {
          const k = sent.find((x) => x.id === v.id)
          if (!k) return fail(`No card "${v.id}" is waiting on that slide.`)
          if (v.split) {
            if (!Array.isArray(v.split) || v.split.length < 2 || v.split.length > CARD.split_most) return fail(`split takes two or ${CARD.split_most} cards.`)
            const theirs = new Set(k.back.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
            for (const x of v.split) {
              if (!x.front?.trim() || !x.back?.trim()) return fail('Each split card needs a front and a back.')
              const w = x.back.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
              if (w.length && w.filter((y) => theirs.has(y)).length / w.length < CARD.own_words) return fail(`The back "${x.back}" isn't in their words. Build each back from what they wrote: "${k.back}".`)
            }
          } else if (!['right', 'fix'].includes(v.verdict)) return fail('Each card gets verdict "right" or "fix".')
          else if (v.verdict === 'fix' && !v.note?.trim()) return fail(`Card ${v.id} needs a note: one short sentence on what is wrong or missing, without the answer.`)
          else if (v.verdict === 'fix' && k.front && v.note.length > 200) return fail('Keep each note to one short sentence.')
        }
      }
      if (a.split) {
        if (!s.card || s.card.added) return fail('split is only for a card slide whose card is still open.')
        if (!Array.isArray(a.split) || a.split.length < 2 || a.split.length > CARD.split_most) return fail(`split takes two or ${CARD.split_most} cards.`)
        const theirs = new Set(s.card.back.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
        for (const x of a.split) {
          if (!x.front?.trim() || !x.back?.trim()) return fail('Each split card needs a front and a back.')
          if (words(x.front) > CARD.front_words) return fail(`"${x.front}" is too long for a front. Keep it to ${CARD.front_words} words or fewer.`)
          const w = x.back.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
          const own = w.filter((y) => theirs.has(y)).length
          if (w.length && own / w.length < CARD.own_words) return fail(`The back "${x.back}" isn't in their words. Build each back from what they wrote: "${s.card.back}".`)
        }
      }
      studio.commitPending(c, s)
      if (s.questions.length && !s.questions.some((q) => q.attempts.length) && !s.pressed) return fail('The learner has not answered that slide yet. Use say for anything else.')
      studio.respond(c, s, a)
      return ok({ note: s.card ? (s.card.added ? 'The card is in their flashcards, as they wrote it.' : 'The card is still open. Their next try replaces the words on it.') : a.retry ? 'The question is open again.' : 'Nothing moves until the learner clicks Next.' })
    }
    case 'say': {
      if (a.review_check) {
        if (!a.text?.trim()) return fail('The note is empty.')
        if (!['again', 'hard', 'good', 'easy'].includes(a.suggested)) return fail('suggested must be again, hard, good or easy.')
        return studio.reviewNote(a.review_check, a) ? ok({ note: 'Shown under that card only. If they missed, add it to the course notes.' }) : fail('That check is no longer waiting (they may have moved on). Nothing was shown. Do not send it another way.')
      }
      if (a.course === 'home' || !a.course) return fail('There is no chat on the home page any more. Every request opens a course page: pass the course id from the event.')
      studio.need(a.course)
      if (!a.text?.trim()) return fail('Nothing to say.')
      const pic = checkPicture(a.picture)
      if (pic) return fail(pic)
      studio.say(a.course, { text: a.text.slice(0, 1500), ...(a.offer_slide ? { offer_slide: true } : {}), ...(a.picture ? { picture: a.picture } : {}), ...(typeof a.expects_answer === 'boolean' ? { expects_answer: a.expects_answer } : {}), ...(a.offers?.length ? { offers: a.offers.slice(0, 6).map((o) => ({ id: String(o.id).slice(0, 30), label: String(o.label).slice(0, 40) })) } : {}) })
      return ok()
    }
    case 'set_status':
      studio.setStatus(a.text)
      return ok()
    case 'point_at': {
      const c = studio.need(a.course)
      const s = studio.findSlide(c, a.slide)
      if (!s) return fail(`No slide "${a.slide}".`)
      if (a.clear) s.pointer = null
      else if (a.part) {
        const parts = s.visual?.type === 'interactive' ? catalog[s.visual.name].parts : []
        if (!parts.includes(a.part)) return fail(`No part "${a.part}" on that slide. Parts: ${parts.join(', ') || 'none; give x and y instead'}.`)
        s.pointer = { part: a.part, label: a.label?.slice(0, 40) ?? null }
      } else if (typeof a.x === 'number' && typeof a.y === 'number') {
        if (!s.visual) return fail('That slide has no picture to point at.')
        if (s.visual.type === 'sim') return fail('A custom sim can\'t be pointed at from outside. Say in chat what to look at instead.')
        s.pointer = { x: a.x, y: a.y, r: a.r ?? null, label: a.label?.slice(0, 40) ?? null }
      } else return fail('Give part, or x and y, or clear.')
      store.save(c.meta.id, 'deck')
      studio.changed()
      return ok({ learner_is_viewing: studio.viewing.slide })
    }
    case 'move_control': {
      const c = studio.need(a.course)
      const s = studio.findSlide(c, a.slide)
      if (s?.visual?.type === 'sim') {
        if (studio.viewing.slide !== s.id) return fail(`The learner is looking at slide "${studio.viewing.slide}", not "${s.id}".`)
        const ack = await studio.command(c.meta.id, s.id, { cmd: 'move_control', control: a.control, value: a.value })
        return ack.ok ? ok({ state: ack.state, note: 'Sent to the sim. Call get_canvas in a moment to see its state.' }) : fail(ack.error)
      }
      if (s?.visual?.type === 'frames') {
        if (typeof a.value !== 'number' || a.value < 0 || a.value >= s.visual.frames.length) return fail(`That slide has ${s.visual.frames.length} frames. Use value 0 to ${s.visual.frames.length - 1}.`)
        if (studio.viewing.slide !== s.id) return fail(`The learner is looking at slide "${studio.viewing.slide}", not "${s.id}".`)
        const ack = await studio.command(c.meta.id, s.id, { cmd: 'move_control', control: 'frame', value: a.value })
        return ack.ok ? ok({ state: ack.state }) : fail(ack.error)
      }
      if (s?.visual?.type !== 'interactive') return fail(`Slide "${a.slide}" has no interactive.`)
      const ctl = catalog[s.visual.name].controls[a.control]
      if (!ctl) return fail(`No control "${a.control}". Controls: ${Object.keys(catalog[s.visual.name].controls).join(', ')}.`)
      if (ctl.type === 'switch' && typeof a.value !== 'boolean') return fail(`${a.control} is a switch. Use true or false.`)
      if (ctl.type === 'range' && (typeof a.value !== 'number' || a.value < ctl.min || a.value > ctl.max)) return fail(`${a.control} takes a number from ${ctl.min} to ${ctl.max}.`)
      if (studio.viewing.slide !== s.id) return fail(`The learner is looking at slide "${studio.viewing.slide}", not "${s.id}".`)
      const ack = await studio.command(c.meta.id, s.id, { cmd: 'move_control', control: a.control, value: a.value })
      return ack.ok ? ok({ state: ack.state }) : fail(ack.error)
    }
    case 'get_canvas': {
      const v = studio.viewing
      const c = v.course && studio.course(v.course)
      const s = c && v.slide && studio.findSlide(c, v.slide)
      return ok({
        layout: studio.layout,
        viewing: { course: v.course, tab: v.tab, slide: v.slide },
        slide: s ? slideOut(s) : null,
        interactive_state: ['interactive', 'frames', 'sim'].includes(s?.visual?.type) ? (studio.liveState(c.meta.id, s.id) ?? 'not reported yet') : undefined,
        newest_slide_in_the_stream: c ? (studio.tail(c)?.id ?? null) : null,
        slides_waiting_for_next: c ? c.deck.slides.filter((x) => x.shown === false).map((x) => x.id) : [],
      })
    }
    case 'get_learner_events':
      return ok({ events: studio.takeEvents() })
    case 'takeaway': {
      const c = studio.need(a.course)
      const t = c.meta.takeaway
      const page = t.pages.find((p) => p.id === a.page)
      if (a.action === 'read') return ok({ title: t.title, pages: t.pages })
      if (a.action === 'set_title') {
        if (!a.title?.trim()) return fail('Give a title.')
        t.title = a.title.slice(0, 80)
      } else if (a.action === 'add_page') {
        if (!['text', 'html', 'code'].includes(a.type)) return fail('type must be text, html or code. A drawing page is the learner\'s to add.')
        t.pages.push({ id: `p${Date.now().toString(36)}`, type: a.type, title: a.title?.slice(0, 60) || 'Page', content: a.content ?? '', learner_edited: false })
        studio.fly('takeaway', a.title || 'New page')
      } else if (a.action === 'append') {
        if (!a.content?.trim()) return fail('Nothing to add.')
        let target = page ?? t.pages.find((p) => p.type === 'text')
        if (!target) t.pages.push((target = { id: `p${Date.now().toString(36)}`, type: 'text', title: a.title?.slice(0, 60) || 'Notes', content: '', learner_edited: false }))
        if (target.type !== 'text') return fail('append works on a text page.')
        target.content = (target.content ? target.content.trimEnd() + '\n\n' : '') + a.content.trim()
        studio.fly('takeaway', a.content)
      } else if (a.action === 'update_page') {
        if (!page) return fail(`No page "${a.page}". Pages: ${t.pages.map((p) => p.id).join(', ') || 'none'}.`)
        if (page.learner_edited && !a.learner_agreed) return fail('The learner has edited that page. Ask them in chat before replacing their work, then pass learner_agreed: true.')
        if (page.type === 'drawing') return fail('A drawing is the learner\'s own.')
        if (typeof a.content === 'string') page.content = a.content
        if (a.title) page.title = a.title.slice(0, 60)
      } else return fail('Unknown action.')
      store.save(c.meta.id, 'meta')
      studio.changed()
      return ok({ pages: t.pages.map((p) => ({ id: p.id, type: p.type, title: p.title })) })
    }
    case 'card': {
      const c = studio.need(a.course)
      if (a.action === 'add') {
        if (!a.front?.trim() || !a.back?.trim()) return fail('A card needs a front and the learner\'s own words for the back.')
        return ok({ card: studio.addCard(c, a).id })
      }
      const k = c.cards.find((x) => x.id === a.id)
      if (!k) return fail(`No card "${a.id}".`)
      if (!a.back?.trim() || !a.note?.trim()) return fail('A fix needs the corrected back and a note saying what changed.')
      k.back = a.back.slice(0, 1200)
      k.fixed = a.note.slice(0, 300)
      store.save(c.meta.id, 'cards')
      studio.say(c.meta.id, { text: `I fixed your card “${k.front}”: ${k.fixed}` })
      return ok()
    }
    case 'save_notes': {
      if (typeof a.notes === 'string') {
        const c = studio.need(a.course)
        c.meta.notes = a.notes.slice(0, 40_000)
        store.save(c.meta.id, 'meta')
      }
      if (typeof a.learner === 'string') store.writeLearner(a.learner.slice(0, 20_000))
      if (Array.isArray(a.ideas)) {
        const c = studio.need(a.course)
        const { held } = studio.saveIdeas(c, a.ideas)
        return ok({ ideas: c.meta.ideas.map(({ id, name, status, last_right }) => ({ id, name, status, last_right })), ...(held.length ? { note: `Kept at got_it: ${held.join(', ')}. Solid takes a right answer on a later day.` } : {}) })
      }
      return ok()
    }
    default:
      return fail(`unknown tool: ${name}`)
  }
}

# Chiron

A tutor that teaches on slides. You use it in a browser window. Claude Code runs it in the background, with no terminal.

This is the third build. `docs/handoff.md` is the original plan, `docs/studio-changes.md` the second build, and `docs/next-pass.pdf` the current one. "Built from the next pass" below says how far that one has got.

## Run it

You need Node 20 or later and Claude Code.

```
npm install
npm start
```

`npm start` opens Chiron at http://localhost:4747. The app server starts Claude Code itself, hidden, and feeds it what you do. There is no terminal to watch and no prompt to confirm. Type what you want to learn in the box on the home screen. Closing the Chiron tab stops Claude and the app server, about 20 seconds later (long enough to survive a reload). Only a real close does this: the laptop sleeping, the browser putting the tab to sleep, or the network dropping leaves Chiron running, and the page reconnects when you come back. If the tab vanishes without closing properly (a browser crash), Chiron stops by itself after 8 hours with no page.

Claude Code must be installed and signed in with your Claude plan: run `claude` once in a terminal and sign in. No API key is used, and none is passed along if you have one set. If Claude Code isn't installed, isn't signed in, your plan has hit its limit, or the skill and tools didn't load, the app says so at the top of the window.

On Windows, PowerShell may refuse to run `npm` until scripts are allowed (Settings, For developers, PowerShell). Command Prompt works without that. Nothing here needs administrator rights.

| Command | What it does |
| --- | --- |
| `npm start` | Opens Chiron. Claude Code runs hidden. The window you ran it from can be closed |
| `npm run shortcut` | Puts a Chiron shortcut on your desktop. It opens Chiron with no terminal window at all |
| `npm run terminal` | The old way, kept until the new one is proven: Claude Code in this terminal, listening on a channel. It asks you to confirm the development channel once per start |
| `npm run app` | Only the app and the browser, with no Claude Code. Home, review, past slides and your projects work |
| `npm run start:slides` | The slides-only version (see below). `terminal:slides`, `app:slides`, `stop:slides` and `shortcut:slides` exist too |
| `npm run stop` | Stops the app server, and Claude with it |
| `npm test` | Checks the server end to end, with stand-ins for Claude and for the page |
| `npm run dev` | The page with hot reload on :5173, for working on the React code |
| `npm run build` | Rebuilds the page the server serves |

**Logs**, in the data folder (`data/` or `data-slides/`): `claude.log` (starts, restarts, refused tools, problems), `timing.log` (how long each reply took, in both ways of running, so they can be compared), `app.log`, and `launch.log` when started from the shortcut.

## Two versions, side by side

There are two versions of the lesson screen, so they can be compared. They run at the same time, each on its own port with its own saved courses, so neither touches the other. Each has its own hidden Claude Code session.

| | One stream | Slides only |
| --- | --- | --- |
| Start | `npm start` | `npm run start:slides` |
| Address | http://localhost:4747 | http://localhost:4748 |
| Saved in | `data/` | `data-slides/` |
| Stop | `npm run stop` | `npm run stop:slides` |
| Desktop shortcut | `npm run shortcut` | `npm run shortcut:slides` |
| Browser tab says | Chiron · one stream | Chiron · slides only |

**One stream:** slides and conversation in one scrolling stream, with one message box at the bottom.

**Slides only:** one slide at a time. The question, your answer, Chiron's reply and anything you say back are all on the slide. No stream and no chat. A small Ask Chiron button in the corner takes questions that aren't about the slide. You can go back to an earlier slide and ask for something there (a drill, another example, a question): the new slide lands straight after the slide you're on, Next opens it from there, and when you're done Next takes you back to where the lesson was. A slide waiting somewhere else shows as a dashed "New slide" thumbnail and a "New slide ready" link beside Next.

If a port is already taken by another program on your computer, the launcher moves to the next free one and prints the address it used. If the app server fails to start, the launcher says why (the full log is `app.log` in that version's data folder).

To compare them, start the same course in both. Everything else is shared: the app server, the tools, home, review, flashcards, the project, and the skill. The skill reads which version it is in from the app and follows `references/slides-only.md` for the second one. In the code, the only fork is `canvas/src/Lesson.jsx` (stream) and `canvas/src/SlidesLesson.jsx` (slides), plus a few lines in `server/studio.js` that decide where a reply lands. `CHIRON_LAYOUT=slides` is what selects it; the scripts set it for you.

## How the pieces fit

```
  the page (React)  ⇄  app server  ──events (stdin)──▶  Claude Code, hidden
  canvas/src            server/app.js                    runs the skill
                        saves to data/  ◀──tool calls──  canvas MCP server (server/channel.js)
```

| Piece | Job |
| --- | --- |
| **The page** `canvas/src/` | Shows the stream (slides with the conversation under each), the one message box, flashcards, your project, home, review and paths. Sends what you do to the app server |
| **App server** `server/app.js` | Plain code, no model. Holds everything, saves it to `data/`, schedules flashcards, serves the page, and runs Claude Code |
| **The runner** `server/claude.js` | Starts one hidden Claude Code process and keeps it open. Writes each event to it, saves and resumes the session, restarts it once if it stops, and reports problems to the app |
| **Canvas MCP server** `server/channel.js` | A small program Claude Code starts (see `.mcp.json`). Passes Chiron's tool calls to the app server. Holds no data |
| **The skill** `.claude/skills/chiron-canvas/` | The teaching rules. Decides what to teach, how, and when |
| **The builder** `.claude/agents/slide-builder.md` | A background subagent that drafts the next slide or two |

**How Claude Code is run.** The app server starts:

```
claude -p --input-format stream-json --output-format stream-json --verbose --permission-mode dontAsk --allowedTools "mcp__canvas__*" WebSearch WebFetch
```

from the project folder, with no window. It never uses `--bare` or anything that skips permissions. `dontAsk` means anything that would have asked is refused, so there is never an Allow prompt. The allowed tools are the same three as in `.claude/settings.json`; they are repeated on the command line because, in this mode, Claude Code ignores a project's allow rules until the folder has been trusted once. A refused tool is written to `claude.log` and the lesson carries on. Nothing ever adds a tool to the list.

**Events.** Pressing Send hands your answer to the app server, which writes it to Claude Code as a message of the form `<channel source="canvas" kind="..." course="..." n="...">` with a JSON body, in order. That is the same form the skill learned from channels. `<`, `>` and `&` in the body are written as JSON escapes, so nothing you type can close the tag. Every event carries `today`, your local date. Claude answers by calling a tool (`show_slide`, `respond`, `say`), which comes back through the canvas MCP server and appears in the app.

**Sessions.** The session ID is saved in the data folder and resumed the next time the app starts. If it can't be resumed, a new session starts and the first event tells Chiron to call `open_course` before replying.

**If Claude stops.** The app restarts it once and sends again whatever it hadn't finished, saying whether your reply had already gone out so it isn't repeated. If it stops again, the app says so with a "Try again" button.

**The old way** (`npm run terminal`) uses a channel: a research-preview feature that lets a local program put an event into an interactive Claude Code session. Headless Claude Code ignores the channel flag, which is why the background way writes events to it directly.

**One round trip.** You send an answer. It appears under the slide with "Chiron is reading your answer" below it, at once. The event reaches Claude. Claude calls `respond`, and the reply appears right there. Nothing moves until you click Next.

**On screen.** Topics down the left, with the current topic's slides by name. The stream in the middle: a slide, then your conversation about it, then the next slide. One message box at the bottom for everything you type, with Send and Next (Skip before you've answered). Flashcards on the right.

**Next is the only thing that adds a slide.** Chiron usually has the next slide ready before you ask. The app server holds it back, out of the page entirely, until you click Next. If you click Next first, the slide appears as soon as Chiron makes it.

**Typing.** Choices are buttons. Anything typed goes to Chiron with a note saying which question was open, and Chiron decides whether it was your answer or a question. If it answers with `respond`, the app records it as your answer; if it answers with `say`, the question stays open.

**What is never pushed:** slider movement. It rides along with your next real answer.

**`get_learner_events`** lets Chiron read recent events itself. It's a backup for the old terminal way.

## Where things are in the code

| File | What's in it |
| --- | --- |
| `server/studio.js` | The core: what happens for each thing the learner does and each tool Chiron calls |
| `server/tools.js` | Chiron's 17 tools, written once: their descriptions and what they do |
| `server/store.js` | Reading and writing `data/` |
| `server/drill.js` | Quick drills: the rules for a good one and the numbers (5 questions, 3 in a row, 10 at most) |
| `server/recognize.js`, `server/recognize.html` | The recognition game: the deck check, and the game itself, one fixed page shown in a frame. `canvas/src/RecognizePage.jsx` is the frame |
| `server/sources/` | The registry of image sources, one file each. `server/images.js` downloads and keeps what they find |
| `server/fading.js` | The numbers behind Fresh, Starting to fade and Time for a refresh on the home page. All in one place |
| `canvas/src/Attach.jsx`, `whisper.worker.js` | Add a photo (upload, paste, camera) and speak an answer. Speech becomes text in the browser with Whisper (transformers.js): the audio never leaves the computer |
| `server/app.js` | HTTP and WebSockets. The `/bridge` part is the one small interface to the tutor, where an API version would plug in |
| `canvas/src/Lesson.jsx` | A course on screen: topic list with slide names, the stream, the message box, Next and Skip, the flashcards panel |
| `canvas/src/Designs.jsx` | The five text-slide designs. Chiron fills in the words; this draws them |
| `canvas/src/QuestionPage.jsx` | A quiz or the starting questions ("Before we start", then "Where you're at"): one question at a time, sent together at Finish |
| `canvas/src/parts.jsx` | Pictures, frames, sims, pins and the waiting dots, shared by the above |
| `canvas/src/Home.jsx`, `Review.jsx` | Home, a course's card list, and flashcard review and practice |
| `canvas/src/Takeaway.jsx` | Project pages. One entry per page type in `PAGE_TYPES` |
| `canvas/src/App.jsx` | The shell, the settings window, learning paths |
| `canvas/src/interactives/` | Interactives and `catalog.json`, which tells Chiron what each one has |
| `canvas/src/palette.json` | The colors for key terms, shared by the page and the tool descriptions |

## Saved data

Everything stays on your computer, in `data/` (not in git). Set `CHIRON_DATA` to move it.

```
data/learner.md                 what carries across courses
data/app.json                   paths, home conversation, last course
data/courses/<id>/course.json   map, statuses, project, Chiron's notes
data/courses/<id>/slides.json   slides with your answers, drafts, pins
data/courses/<id>/cards.json    flashcards and their review schedule
data/courses/<id>/chat.json     that course's conversation
data/courses/<id>/pins/         the pictures sent with "ask about a spot"
```

It saves after every answer, and keeps the previous version of each file beside it as `.bak`. Review dates come from the `ts-fsrs` library, never from the model.

## Safety and accessibility

- The app server listens on 127.0.0.1 only. The page's link accepts only the app's own page (it checks Host and Origin). The tutor's link accepts only a local program holding a token from `data/`.
- SVG that Chiron draws is shown in a sandboxed frame where scripts can't run. Sims Chiron writes, and web pages and code in your project, run in a sandboxed frame that can't reach the app or your files. Sims are also blocked from the network.
- The canvas tools, web search and web fetch are pre-approved in `.claude/settings.json`, so the session never stops at a prompt you can't see.
- Everything works by keyboard, including choosing a spot on a picture (arrow keys move it, Enter places it, Escape cancels) and flashcard review (Space flips, 1 to 4 rate). Where you are in a lesson is said in words as well as shown by a dot. Colored key terms are underlined too. Status changes are announced to screen readers, and motion is still when reduced motion is on.

## Adding things

**A sim for one lesson** needs no code here: Chiron writes it (the skill's `references/sims.md` has the rules), and the app runs it in a sandboxed frame with no network.

**An interactive for every course:** a component in `canvas/src/interactives/` that takes `{ id, modes, link, pointer, saved }`, an entry in `catalog.json` and in `index.js`, and a short section in the skill's `references/slides.md`. Put `data-coords` on its `<svg>` and `data-part="name"` on its parts so pins and pointing work.

**A project page type:** one entry in `PAGE_TYPES` in `Takeaway.jsx`, and its name in `TYPES` in `server/studio.js`.

**Working on the page without Claude:** `server/test/tutor-driver.mjs` is a stand-in tutor. It prints every event and calls tools you type as JSON lines.

## Built from the next pass

`docs/next-pass.pdf` is the latest version (31 pages). It replaced the three-column layout with one stream.

| Section | State |
| --- | --- |
| Layout: one stream, topics on the left, flashcards on the right, one message box | Built. Narrow windows hide flashcards first, then shrink the topic list to numbers |
| Lessons show where you are, home shows what you know | Built. Slide names under the current topic; status words only on home, with a next step |
| Quizzes get their own page; the question page | Built. One question at a time, Finish sends them together, leaving and coming back keeps answers. The starting questions ("Before we start", "Where you're at") use the same page, with "Just teach me" and "Not sure" |
| Settings window | Built |
| The project is the last topic | Partly. It is the last topic, named for what they're making, can be opened any time, and Chiron saves to it in the background. Not built: a step slide with the project open beside it, the checklist with screenshot upload for projects made in another app, and copy or download |
| Never move on by itself | Built, and now enforced by the app server: a slide joins the stream only on Next |
| How the stream works | Built. Typed messages go to Chiron, which decides whether they were an answer. "New reply" button when scrolled up. A sim, quiz or the project takes over the middle |
| Slides that are only text | Built: five designs, with the word limits and the in-a-row rules checked by the app |
| Flashcards | Built: Chiron picks the idea, the learner writes the back in the message box, and their own cards work the same way |
| Home page | Built |
| Flashcard review and practice | Built, on `ts-fsrs`, with undo and "See the slide it came from" |
| Slides with a picture; show that Chiron is working | Built |
| Chiron's personality; ask about any words; fixes from the first course; less waiting (the queue, as a head start); saved data | Built earlier, updated for the stream |
| Custom sims (asked for after the doc) | Built earlier |
| Session log, testers and test reports | Not built |
| Studio inside Claude | Not built. It needs `chiron-studio-test.html`, which hasn't been shared |

## Not built

The session log and test reports, Studio inside Claude, the project's step slides, checklist and screenshot upload, the desktop app, the phone version, the API version, voice, and exporting a project. A drawing page is freehand only.

## The Iceland model

A teaching sketch, not a simulation. Plates move at the set speed regardless of the hotspot. The hotspot adds magma that builds thick crust. Without it, the thick crust is carried away and sinks, faster at higher spreading speeds. The rates are chosen so the change is watchable, and its numbers shouldn't be quoted as real.

## Photos and speech

- **Photos** are shrunk in the browser, saved under the course (`data/courses/<id>/photos/`), and sent to Claude Code as the picture itself. This works only in the default background mode. In `npm run terminal` the picture can't reach Claude, and Chiron says so.
- **Speech** is turned into text on your computer. The first use asks before a one-time download of about 47 MB: the whisper-tiny.en model (40.8 MB, from Hugging Face) and transformers.js with the engine that runs it (5.7 MB, from jsDelivr, pinned to version 4.3.2). The library is loaded from there, not installed with Chiron, because installing it adds about 500 MB of packages. Sizes measured on 2026-12-25. The browser keeps them afterwards. Audio is never uploaded or saved.
- English only for now (`whisper-tiny.en`).

## Learning by sight: the recognition game

For things you learn to recognize (birds, rocks, flags, Morse code), Chiron doesn't explain features. It shows a `recognize` slide: a game that starts with two labeled photos, then asks about photos you haven't seen, puts look-alikes side by side with the one difference marked when you miss, and brings in more as you get them. Chiron picks the photos and the order; the game does the rest and tells Chiron how it went when you pause or finish. Your place is saved with the course.

The game is one fixed page (`server/recognize.html`), the same one the `teachme` skill uses in Claude chat. Sound is beeps only (Morse-style): the app has no source of real recordings yet.

## Sourced photos

Chiron can put real photos on slides and in drills with `find_images`. The app server (not Claude) searches a short registry of open sources, downloads up to six candidates into `data/images/`, and shows them to Chiron to choose from. Every photo is shown with its credit and license and a link to its source.

The sources are in `server/sources/`, one file each: iNaturalist (living things), NASA (space), the Met (art), Wikimedia Commons (everything else) and Openverse (a wide net). `docs/image-sources.md` records why each is there and which were left out. Each source file holds its own license rule. iNaturalist and Openverse allow non-commercial licenses (CC BY-NC), which is fine for personal use: remove them there before Chiron is shared or sold.

**Optional `keys.json`** in this folder (never committed):

```json
{
  "contact": "you@example.com",
  "openverse": { "client_id": "...", "client_secret": "..." }
}
```

- `contact` is added to the name the app gives when it asks Wikimedia and the others for pictures. Wikimedia asks tools to say how to reach their owner, and limits ones that don't more tightly.
- `openverse` turns that source on. Without a key Openverse allows 10 searches a day. A key comes from registering once at https://api.openverse.org/v1/#tag/auth (a name, a description and an email) and clicking the link in the email it sends. Without the file, Chiron is told the source isn't available and uses the others.

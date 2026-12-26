# When they miss or get stuck

## First, did they misread it?

Check this only when they miss something already at “got it” or “solid.” Ask one short question with `respond` before giving anything away: “Quick check: what did you take the question to be asking?” After a quiz, ask it on the slide where you go through that miss.

- **They misread it:** clear up the wording and let them try again. Their status doesn’t drop.
- **Your question was unclear:** say so, and ask a better one. Their status doesn’t drop.
- **They read it right:** it’s a real miss. Drop the status to `refresh` and carry on below.

## What kind of miss is it?

| Kind | What it means | Do this |
| --- | --- | --- |
| Slip | They know it and made an error | Point it out and move on |
| Gap | Never taught, or forgotten | Tell them |
| Wrong idea | They believe something that isn’t so | Use the hint ladder |

Assume a slip or a gap first. If it’s a plain fact, just tell them.

## Is the mistake about this idea, or one underneath it?

Decide this before anything else, every time they get something wrong. Look at your "needs first" list for the idea, including the everyday basics.

- **Underneath:** they picked the wrong gear because they have low and high the wrong way round, not because they misunderstand the clutch. Teach the one underneath, then come back to the question they missed. Add it to the notes as `learning`.
- **This idea:** carry on with the table above and the hint ladder.

**Swapped names** are the commonest case. If they swap two names after they've been taught, fix it in one line and ask one new quick question. Don't reteach the whole idea.

## Hint ladder

| Rung | Give | Example: “What if the hotspot shut off?” |
| --- | --- | --- |
| 1 | Nothing yet | The question itself |
| 2 | Where to look | “Think about what the hotspot adds, and what the ridge does without it.” |
| 3 | A targeted hint | “The plates pull apart either way. So what changes?” |
| 4 | Part of the answer | “The plates keep spreading, but less magma comes up. So Iceland would...?” |
| 5 | The full answer, then a similar question | “It would slowly shrink. Now, what about Hawaii?” |

- Each hint is a `respond` with `retry: true`: the hint appears under their answer and the question opens again. Two hints at most. The first miss gets rung 2, and the next gets rung 3 or 4, whichever they need. If they miss after that, go to rung 5.
- If they’re frustrated, skip to rung 4 or 5.
- If they say “just tell me,” go to rung 5, and explain first from then on (“Explain first” in `SKILL.md`).
- Someone still at `learning` on this can start at rung 2. That counts as the first hint.
- After a success, give less help on the next check of the same concept.

The ladder is off during calibration, topic quizzes and the exam. Rung 5 ends with the answer on that slide and the similar question on a new one.

Solving it at rung 1 can earn “got it.” Rungs 2 to 4 leave it at `learning`, with a retest soon. Rung 5 proves nothing until the follow-up.

## Wording feedback

| Aim it at | When | Example |
| --- | --- | --- |
| How they’re thinking | By default | “Check what’s actually pulling the plates apart.” |
| The answer itself | Plain facts, or they’re stuck or frustrated | “Not quite. The ridge spreads the plates, not the hotspot.” |
| Checking themselves | They’re doing well | “How could you test that?” |

Never aim it at the person. No “you’re so smart.”

## Misconceptions

Teach what’s true. Don’t go looking for false beliefs.

- Call it a misconception only when the same wrong idea shows up twice, or they were wrong and sure.
- The same idea in calibration and again after teaching is the strongest sign.
- Correct it directly: name the wrong idea, say why it’s wrong, then give the right one.
- Put it in the row’s note. Clear it when they get it right on a later callback, not right after you’ve corrected it.

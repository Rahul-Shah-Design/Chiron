# Writing a custom sim

A sim is a small interactive you write for one slide: `visual: { type: "sim", html, alt }`. It is the most expensive thing you can make, so it has the tightest rules.

## When to write one

All three must be true:

1. The idea is **continuous change**: how one thing moves as another does.
2. The learner could **find the pattern by moving it** themselves. If there's nothing to discover, use a picture.
3. **No built piece fits.** A switch, a slider between drawn states, before and after, or step through would not show it. `references/slides.md` has those.

The unit circle qualifies: drag a point, watch sine and cosine change. "Thicker ice" does not: three drawn frames on a slider do it.

At most one sim per topic unless the learner asks for more.

## Keep it tight

- **One idea. One or two controls. One thing to watch.**
- **Under about 150 lines, and under 40 KB.** If it's growing past that, it's two sims or a picture.
- **Make it as a draft, in the background.** Give the job to the `slide-builder` while the learner works on the current slide, or call `show_slide` with `draft: true` yourself. Never make the learner wait on a sim. If one isn't ready when it's needed, teach with a picture and bring the sim in on a later slide.
- **Reuse it.** A sim that works can carry two or three slides with different questions. Show it again, don't rewrite it.
- **Predict first.** Put the prediction question on the same slide and set `locked_until_answer: true`. The app keeps the sim visible but untouchable until they answer.

## What the app does for you

- Runs it in a sandboxed frame. It has no network and can't reach the app or the learner's files.
- Gives the page a base style: system font, 8 px padding, a column layout that fills the frame, teal focus rings and sliders. Don't restyle those.
- Shows your `summary` under the sim as the plain-text version, and a Reset button that reloads it.
- Refuses the slide, with the reason, if the sim breaks a rule below or its script doesn't parse.
- If it fails to load, shows the learner a placeholder ("Chiron is rebuilding it here") and sends you a `sim_failed` event with the reason. Fix it in place with `edit_slide` on that slide. Read the reason first: a script error names the line of thought that broke; "never called chiron.ready()" usually means an error before that call or a call inside a handler that never ran. If it has failed before (`failed_before`), use a picture or a `frames` piece instead.

## The bridge

`chiron` exists before your script runs.

| Call | When |
| --- | --- |
| `chiron.report(state)` | Every time the state changes. `state` is a small plain object. Include `summary`: one or two sentences saying what it shows now. This is how you see the sim through `get_canvas` |
| `chiron.changed(control, value)` | When the **learner** changes a control. Call it as often as you like while they drag; you get one `control_changed` when they stop |
| `chiron.onSet((control, value) => …)` | You moved a control with `move_control`. Apply it, redraw, and don't call `changed` |
| `chiron.saved` | The last reported state if they're reopening the slide, otherwise `null`. Start from it |
| `chiron.ready()` | Last line. If it isn't called within four seconds, the sim counts as failed |

## Rules the app enforces

- Inline `<style>` and `<script>` only. No outside scripts, images, fonts or addresses.
- No `fetch`, no storage, no `alert`, no forms, no frames.
- It must call `chiron.ready()` and `chiron.report()`.

## Rules you enforce

- **Every control is a real control**: `<input type="range">`, `<button>`, a checkbox. Dragging on the picture is extra, never the only way. Give each a visible label.
- **Draw with SVG** and a `viewBox`, so it scales. Let it fill the space: `style="flex:1;min-height:0"`.
- **Use the course's colors** for the same things as on the slides, and never rely on color alone: label the parts or say them in `summary`.
- **Compute from the real relationship.** A sim that draws the wrong curve teaches the wrong thing. If it's a simplification, say so in the slide's text.
- **No animation that runs by itself** unless motion is the idea. If it is, give it a pause button and honor `prefers-reduced-motion`.
- **The answer to your question is not on screen at the start.** Start it somewhere neutral.
- No timers that never stop, no listeners on `window` you don't need.

## Skeleton

Copy this shape. It is a complete, working sim.

```html
<svg id="pic" viewBox="-130 -130 260 260" role="img" aria-label="Unit circle with a point you can drag" style="flex:1;min-height:0">
  <line x1="-120" y1="0" x2="120" y2="0" stroke="#94a3b8"/><line x1="0" y1="-120" x2="0" y2="120" stroke="#94a3b8"/>
  <circle r="100" fill="none" stroke="#1f2430" stroke-width="1.5"/>
  <line id="cos" x1="0" y1="0" y2="0" stroke="#1d4ed8" stroke-width="4"/>
  <line id="sin" stroke="#b45309" stroke-width="4"/>
  <line id="arm" x1="0" y1="0" stroke="#1f2430"/>
  <circle id="pt" r="9" fill="#0f6b6b" style="cursor:grab"/>
</svg>
<label>Angle: <output id="out"></output>
  <input id="angle" type="range" min="0" max="360" step="1">
</label>
<script>
  const $ = (id) => document.getElementById(id)
  let deg = chiron.saved?.angle ?? 30

  function draw() {
    const r = (deg * Math.PI) / 180, x = 100 * Math.cos(r), y = -100 * Math.sin(r)
    $('pt').setAttribute('cx', x); $('pt').setAttribute('cy', y)
    $('arm').setAttribute('x2', x); $('arm').setAttribute('y2', y)
    $('cos').setAttribute('x2', x)
    for (const [k, v] of [['x1', x], ['x2', x], ['y1', 0], ['y2', y]]) $('sin').setAttribute(k, v)
    $('angle').value = deg; $('out').textContent = deg + '°'
    const cos = Math.cos(r).toFixed(2), sin = Math.sin(r).toFixed(2)
    chiron.report({ angle: deg, cos: +cos, sin: +sin, summary: `Angle ${deg}°. The blue line across is ${cos}. The orange line up is ${sin}.` })
  }
  function set(v, byLearner) {
    deg = ((Math.round(v) % 360) + 360) % 360
    draw()
    if (byLearner) chiron.changed('angle', deg)
  }

  $('angle').addEventListener('input', (e) => set(+e.target.value, true))
  let dragging = false
  $('pt').addEventListener('pointerdown', (e) => { dragging = true; $('pt').setPointerCapture(e.pointerId) })
  $('pt').addEventListener('pointerup', () => { dragging = false })
  $('pt').addEventListener('pointermove', (e) => {
    if (!dragging) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform($('pic').getScreenCTM().inverse())
    set((Math.atan2(-p.y, p.x) * 180) / Math.PI, true)
  })
  chiron.onSet((control, value) => { if (control === 'angle') set(value, false) })

  draw()
  chiron.ready()
</script>
```

Note what it does not do: it never prints "cos" or "sin" in the picture, because the slide's question is what the two lines are. The names arrive after the learner has found the pattern.

## Using it in the lesson

1. Show the slide with the prediction question and `locked_until_answer: true`.
2. They answer. Read it, `respond`, and tell them to try it: the sim unlocks by itself.
3. What they did arrives in `since_last` on their next event, and `get_canvas` shows the current `state`.
4. Move it yourself with `move_control` (the control name you used in `onSet`) only when they're stuck.
5. Name the idea after they've found it, then ask something the sim can't answer for them.

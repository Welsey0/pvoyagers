# Pocket Voyagers!
Summon voyagers to wander around your screen, or open Studio to animate and customize them!
<p>
  <img src="docs/studio.png" alt="A preview of Studio" height="180"/>
  <img src="docs/freeroam.png" alt="A couple voyagers hanging out" height="180"/>
</p>
<p>
  <img src="docs/onionskin.png" alt="Demo of the Onion Skin feature" height="180"/>
  <img src="docs/posingdemo.png" alt="An example of a cool pose" height="180"/>
</p>

## Demo Page
Visit the [demo page](https://welsey0.github.io/pvoyagers) to see Pocket Voyagers in action and try out the Studio!

## Setup
pvoyagers.js uses ES stuff so it needs to be imported as a module (it won't work if you just open index.html). You can set up a simple server for testing by just running `npx serve .` (if you have npm installed) in the repo root and going to localhost:3000.

Example of how to put it on a page

```html
<script type="module">
  import { summonVoyagers } from './pvoyagers.js';
  summonVoyagers(4);
</script>
```

Everything is also attached to window, so you can run commands straight from the browser console.

## Commands

- summonVoyagers(count = 1, theme, options = {}): Spawns voyagers. Cycles through themes if none is given.
- setVoyagerBounds(target): Confines all voyagers to an element on the page
- setVoyagerDebug(enabled): Draw a box and some information on each voyager.
- clearVoyagers(): Removes all voyagers from the screen.

## Individual Voyager Controls
Each individual voyager is an object in a list so they can be controlled individually or in groups.

- v.setPose(nameOrDef): Hold a pose until told to do otherwise.
- v.resumeBehavior(): Clears the pose and lets the voyager decide what to do again.
- v.setExpression(nameOrDef, frames = 0): Sets a facial expression (optionally for a set number of frames).
- v.setEyes(left, right = left, frames = 0): Sets individual eye shapes.
- v.setFace(parts = {}, frames = 0): Merges individual face parts onto the current expression: `eyes`, `brows`, `mouth`, `size`, `eyeWidth`, `eyeStroke`, `browRaise`.
- v.setBrows(brows, frames = 0) / v.setMouth(mouth, frames = 0): Shorthand for individual face parts.
- v.setBounds(target): Sets boundaries for a specific voyager.
- v.setDebug(enabled): Toggles debug info for a specific voyager.
- v.destroy(): Removes this specific voyager.

## Options & Presets
Voyagers have various customizable options, you can use built in presets or build your own.

- Themes (VOYAGER_THEMES): `body`, `accent` (hands/feet tips), `eyeTop`/`eyeMid` (optional)/`eyeBottom`, `tail`, `star`
- Poses (VOYAGER_POSES)
- Expressions (VOYAGER_EXPRESSIONS): may set `eyes`, `brows`, `mouth`, `size`, `eyeWidth`, `eyeStroke`, `browRaise`
- Eye Shapes (VOYAGER_EYE_SHAPES): any point list works, including custom sculpted ones
- Brows (VOYAGER_BROWS) and Mouths (VOYAGER_MOUTHS): point lists, empty means hidden

Consult the presets, studio, and files for more information and examples on how these things work.

### AI Disclosure
Google AI Mode and Qwen4-35B-A3B were used during the development of this project. AI usage is consistant with Level 3 on the [REAL Rating System](https://www.realgoodai.org/real-rating).
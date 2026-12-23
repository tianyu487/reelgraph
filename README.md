# ReelGraph

**English** | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | [한국어](README.ko.md) | [Español](README.es.md) | [Français](README.fr.md) | [Deutsch](README.de.md)

[![CI](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml/badge.svg)](https://github.com/tianyu487/reelgraph/actions/workflows/ci.yml)

**Write videos in code, adjust them on a canvas, and neither side overwrites the other.**

ReelGraph is an open-source code-to-video editor: visual components and the timeline are still written in code (by you or by AI),
and on top of that there is a canvas where you can freely place text, images, videos, audio, subtitles and component nodes. Drag something to a new position, change a line of copy or adjust a duration on the canvas,
without going back to rewrite the prompt, and without losing it the next time the code is regenerated.

> Current version 0.8: both the video-editing and the paper-figure pipelines are usable. See [CHANGELOG.md](CHANGELOG.md) (in Chinese) for what changed, and "Current limitations" at the end for what is not implemented yet.

![Flow canvas](docs/flow.png)

## What problem it solves

In programmatic rendering (Remotion, Motion Canvas and the like), the picture is determined precisely by code, which suits AI generation. But if you want to move a title 40
pixels to the right, you can only edit the code, or change the prompt and generate again, and regenerating often changes other things along with it.

Node canvases (LibTV and the like) let you build the flow by hand and adjust as you go, but underneath it is AI generating the picture, and the result is never fully under control.

ReelGraph connects the two: **rendering stays programmatic and deterministic frame by frame; adjustment is manual and WYSIWYG.**

## Core design: code layer + canvas layer

```
video.tsx          ─┐  Code layer: components, assets, scenes, timeline. Can be rewritten wholesale at any time
components/        ─┘
                              ╲
                               merge (by element id, field by field)  ──▶  preview / export MP4
                              ╱
canvas.json        ───  Canvas layer: records only the fields you changed by hand
```

The canvas layer is a [JSON Merge Patch](https://www.rfc-editor.org/rfc/rfc7396) against the code layer.
When you drag the title to a new position, `canvas.json` gains only these lines:

```json
{ "scenes": { "intro": { "layers": { "title": { "x": 180, "y": 260 } } } } }
```

This gives a few predictable rules:

| Situation | Result |
| --- | --- |
| The code was rewritten; you changed a field by hand and the code's value did not change | Your value is kept |
| The code changed a value you adjusted by hand (e.g. the AI changed the amplitude from 3 cm to 4 cm, while you had set it to 2.5 cm) | The editor asks "Which one should stay?"; until you choose, the picture keeps using your value |
| The code was rewritten and you never touched a field | It follows the new code |
| You added nodes, layers or scenes on the canvas | They live entirely in the canvas layer and are unaffected by code rewrites |
| The code deleted an element you had adjusted | Those adjustments are "set aside" and you are told; they do not affect the video, and they come back automatically when the element returns with its old id |
| You want to drop an adjustment | Click ↺ next to the field in the properties panel, or revert it entry by entry in "Edits" |

So that it can notice "the code changed a value you adjusted", `canvas.json` also records, for each manual adjustment, the value the code had at that moment (`$codeAtEdit`).
This is only a record and does not affect the picture.

So the only convention is: **keep the ids of elements in the code stable.**

## Quick start

Requires Node.js 20.19+ or 22.12+. Exporting MP4 also requires Chrome (or Chromium / Edge) and FFmpeg installed on the machine.

Create a new video project:

```bash
npm create reelgraph@latest my-video
cd my-video
npm install
npm run dev        # opens the editor, by default at http://localhost:5173
```

> Both packages are published on npm from 0.8.0. If npm does not find them yet, run from source as described in "Contributing" below,
> or create a project from packages built with `npm pack` (see the scaffold job in `.github/workflows/ci.yml`).

The project folder contains only your own things:

```
my-video/
  video.tsx       code layer entry point
  components/     code components
  assets/         images, videos, audio, subtitle files (create as needed)
  canvas.json     canvas layer (written by the editor; worth keeping under version control)
  AGENTS.md       project rules for AI coding assistants
  package.json    depends on reelgraph; upgrading the editor means upgrading this dependency
```

Commands available in the project:

```bash
npm run dev        # open the editor
npm run render     # export out/video.mp4 and out/video.srt (or click "Export MP4" in the editor)
npm run bake       # write manual canvas adjustments back into video.tsx (see "Baking" below)
npm run check      # check the project: every scene can be drawn and every diagram check passes (run after AI edits the code)
npm run build      # build an online demo as a single HTML file (no local file access; adjustments are kept in the browser)
npm run typecheck
```

They are all shorthands for the `reelgraph` command; you can also run `npx reelgraph <command>` directly,
use `--project <dir>` to point at another project folder, and `npx reelgraph --help` to see all options.
Options for `render`: `--out path`, `--scale 2` (double resolution), `--crf 18` (quality; lower is better).
To export a few frames as images (cover, preview images): `npx reelgraph still --frames 0,90,300`; the images are written to `stills/`.
If the browser or FFmpeg cannot be found, set them with the environment variables `CHROME_PATH` and `FFMPEG_PATH`.

## The editor's four views

Interface language: the **EN / 中** button at the top right switches between English and Chinese, and the choice is remembered (Chinese by default). Text in diagrams and videos is not affected; it is shown in the language written in the code (English by default). Check results and error messages are currently only in Chinese.

**Flow** — the node canvas. Assets (text, images, videos, audio, subtitles, code components), scenes and the output are all nodes you can place freely.

- Asset → scene: draw a connection and the asset becomes a layer in that scene. One asset can be connected to several scenes; change it once and all of them update.
- Scene → scene → output: sets the playback order. Scenes not connected to the output are drafts: they stay on the canvas but are not rendered, and swapping one connection puts them into the video.
- Audio or subtitles → output: music, narration or subtitles running through the whole video, unaffected by scene changes. Connected to a scene, they belong only to that scene.
- Click the connection between two scenes to set a transition (Fade, Fade to black, Push, Wipe, Zoom). The connection is labelled with the transition type.
- The top right of each node shows where it comes from: `code`, `code · edited`, `added on canvas`.

**Stage** — WYSIWYG editing of one scene.

- Drag to move (snaps to the frame edges and centre lines; hold Alt to turn this off), drag the handles to resize, drag the dot at the top to rotate (Shift snaps to 15°).
- When a full-frame background layer is selected it is drawn on top (so you can reach its handles), but a click still selects the layer under the pointer that lies above it; press and drag to move the background.
- Multiple selection: Shift-click, or drag a box from an empty area (including over a full-frame background layer). Selected layers are dragged, nudged, duplicated and deleted together.
  The corners of the selection box scale the whole group proportionally (about the opposite corner, text included), and the dot at the top rotates it as a whole (Shift snaps to 15°).
- Align: left, centre, right, top, middle, bottom. With one layer selected it aligns to the frame; with several they align to each other; with three or more they can be distributed evenly horizontally or vertically.
- Group: Ctrl/⌘+G groups, Ctrl/⌘+Shift+G ungroups. Clicking any layer in a group selects the whole group; Alt-click selects a single layer.
- Lock: the lock icon on a timeline row, or Ctrl/⌘+Shift+L. A locked layer cannot be clicked, dragged or deleted on the stage, and its timing cannot be changed on the timeline; it can still be edited in the properties panel.
- Timeline at the bottom: drag a bar to change when it appears, drag its ends to trim its duration, click the ruler to seek. Sounds are on the timeline too; they just have no box on the stage.
- Keyframes: set a keyframe on a layer in the properties panel, move the playhead elsewhere, then simply drag, resize or rotate the layer, and a keyframe is added at the current frame automatically.
  The diamonds on the timeline can be clicked to seek and dragged left and right to change their time; the dashed line on the stage is the layer's motion path.
- During playback, video and sound follow the playhead: you hear this scene's sound and the whole-video music at this point.
- Properties panel on the right: text content, font size and colour, enter and exit animations, component parameters, and for video and audio the start position, volume and fade in/out.
- Shortcuts: Space plays, arrow keys nudge (Shift ×10), `,` `.` step one frame, Delete deletes, Ctrl/⌘+D duplicates, Ctrl/⌘+A selects all (except full-frame background layers), Esc clears the selection, Ctrl/⌘+Z undoes.

![Stage editing](docs/stage.png)

![Video layers and music](docs/media.png)

![Keyframes](docs/keyframes.png)

![Multiple selection and alignment](docs/multi.png)

**Preview** — plays the whole video from start to finish, with sound. The picture is drawn by exactly the same code as the export.

**Edits** — lists every manual adjustment: the value in the code, the value on the canvas, one-click revert, and the raw `canvas.json`. You can also bake the adjustments into the code from here.

![Edits](docs/record.png)

## Writing videos in code

`video.tsx` is plain TypeScript: you can compute times, loop over data and import components:

```tsx
import { component, defineVideo, layer, scene, text } from 'reelgraph';
import { BarChart } from './components/BarChart';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);

export default defineVideo({
  width: 1280, height: 720, fps: FPS,
  components: { BarChart },

  assets: {
    title: text('用代码写视频'),
    chart: component('BarChart', { data: [{ label: 'A', value: 86 }] }),
  },

  scenes: {
    intro: scene({
      duration: sec(3),
      background: '#0e1116',
      layers: {
        title: layer('title', { x: 96, y: 200, w: 1088, h: 120, style: { fontSize: 92 }, enter: 'fadeUp' }),
        chart: layer('chart', { x: 96, y: 360, w: 720, h: 300, start: sec(0.5) }),
      },
    }),
  },

  sequence: ['intro'],
});
```

Components are ordinary React components, and the only clock is `useFrame()`:

```tsx
import { interpolate, easing, useFrame } from 'reelgraph';

export function Bar({ value = 50 }: { value?: number }) {
  const { frame } = useFrame(); // counts from the frame the layer appears on
  const t = interpolate(frame, [0, 24], [0, 1], easing.outCubic);
  return <div style={{ width: `${value * t}%`, height: 40, background: '#3dd6c4' }} />;
}
```

**One hard rule: each frame's picture may depend only on the frame number.** Do not use `setTimeout`, CSS animations/transitions, `Date.now()`
or `Math.random()`. Export takes a screenshot frame by frame; it is not a real-time screen recording. Only if you follow this rule do the preview and the video match frame by frame.

The data model has five concepts in total:

- **asset**: the content itself. Six kinds: `text`, `image`, `video`, `audio`, `captions`, `component`.
- **layer**: one placement of an asset in a scene: position, size, rotation, when it appears, animation, style. Audio layers have only timing, no position.
- **scene**: a stretch of picture with a duration, containing a number of layers.
- **sequence**: the playback order of the scenes.
- **track**: sound or subtitles running through the whole video, timed relative to the whole video.

### Fonts

ReelGraph ships two font families, so exports do not depend on what is installed on the computer:

- `fonts.sans`: Source Han Sans (Noto Sans SC), Chinese and Latin, weights 100–900. Text without a specified font uses it by default.
- `fonts.mono`: JetBrains Mono, suited to numbers and code; Chinese characters in it fall back to Source Han Sans.

```tsx
import { fonts } from 'reelgraph';
layer('price', { /* … */ style: { fontFamily: fonts.mono } });
// in a component: <div style={{ font: `700 28px ${fonts.mono}` }}>
```

Before each frame is exported, export waits for the font files that frame's text needs to finish loading. Repeated exports on the same machine are pixel-identical.
On Linux, the export browser fixes how text is smoothed (greyscale anti-aliasing, no hinting) instead of following the system settings,
so the same Chrome version exports pixel-identical results on different Linux machines. Chrome on Mac and Windows each use their own text rasterisation:
glyphs, layout and line breaks are the same, but the anti-aliasing of text edges may differ slightly.
If you give text a font that is installed only on your computer, it may look different on another machine, so prefer `fonts.*`.
Both font families are under the SIL Open Font License.

### Subtitles

```tsx
import { captions, track } from 'reelgraph';
import srt from './assets/talk.srt?raw';      // you can also read .srt / .vtt files directly

assets: {
  subs: captions([
    { start: 0.4, end: 2.8, text: '第一句' },    // times are in seconds
    { start: 3.4, end: 6.2, text: '第二句' },
  ]),
  talk: captions(srt),
},
tracks: {
  // subtitles running through the whole video. x y w h is the display area (bottom of the frame by default), style is the text style
  subs: track('subs', { style: { fontSize: 28 } }),
},
```

- Subtitles can be either a whole-video track (connected to "Output") or a layer in a scene (moving with the scene, draggable, keyframeable).
- In the editor you can change the time and text of each line, add a line at the playhead, and import SRT / VTT; the display area of whole-video subtitles can be dragged directly on the stage.
- On the timeline each subtitle line is a coloured block: drag it to move it, drag its ends to change the start or end time (snapping to frames), click it to move the playhead to that line.
- On export, subtitles are burned into the picture, and a `.srt` with the same name is also written next to the video (times converted to the final video's timeline) for players and platforms.
- Lines you edited by hand are kept one by one by their "start time": after the AI regenerates the subtitles, the lines you changed are still your version.

![Subtitles](docs/subtitles.png)

### Keyframes and transitions

```tsx
scenes: {
  intro: scene({ duration: sec(3), layers: {
    logo: layer('logo', {
      x: 96, y: 250, w: 224, h: 88,
      // keys are frame numbers, counted from the frame the layer appears on; write only the properties that change
      keyframes: {
        0: { x: 96, scale: 1 },
        [sec(1)]: { x: 400, scale: 1.3, ease: 'outBack' },   // ease: how this keyframe is reached
        [sec(2)]: { opacity: 0.2 },
      },
    }),
  } }),
  next: scene({
    duration: sec(4),
    transition: { type: 'fade', duration: sec(0.5) },   // how this scene takes over from the previous one
    layers: { /* … */ },
  }),
},
```

- Keyframeable properties: `x` `y` `w` `h` `rotation` `opacity` `scale`. Each property changes only between the keyframes that mention it;
  properties no keyframe mentions keep the layer's own value.
- Easing `ease`: `inOutCubic` (default), `outCubic`, `inCubic`, `linear`, `outBack`, `hold` (jumps only when the point is reached), and more.
- Transition types: `fade` `fadeBlack` `slideLeft` `slideRight` `slideUp` `slideDown` `wipe` `zoom`.
- **Both scenes play at the same time during a transition**, so the video becomes shorter by the transition's duration; the scene's sounds move earlier along with the scene.
  The overlap is at most half of the shorter of the two scenes. A transition on the first scene has no effect.
- Keyframes are stored keyed by frame number, so manual adjustments are kept per keyframe and per property: if you dragged the position at 1 second
  and the code later changes its scale, both take effect.

### Video and audio

```tsx
import { audio, audioLayer, layer, track, video } from 'reelgraph';
import clip from './assets/clip.mp4';
import voice from './assets/voice.mp3';
import music from './assets/music.mp3';

assets: {
  clip: video(clip),
  voice: audio(voice),
  music: audio(music),
},
scenes: {
  demo: scene({
    duration: sec(6),
    layers: {
      // a video is a layer on the stage; media is in seconds
      clip: layer('clip', { x: 96, y: 120, w: 1088, h: 480, media: { from: 2, volume: 0.3 } }),
      // a sound heard only in this scene
      voice: audioLayer('voice', { start: sec(0.5), fadeOut: 0.3 }),
    },
  }),
},
// sound running through the whole video
tracks: {
  music: track('music', { volume: 0.5, fadeIn: 1.5, fadeOut: 2 }),
},
```

In the preview, video and sound are driven by the playhead: during playback they run freely and are pulled back when they drift; when paused or scrubbing they stop on the exact frame.
On export, the picture is seeked into place frame by frame before each screenshot; sound does not go through the browser: FFmpeg trims, fades and mixes it according to the same timetable and muxes it into the MP4.

Which formats work depends on what the export browser can decode: MP4 (H.264/AAC) and WebM both work in Chrome;
Chromium without patented codecs can only use WebM. Do not write `<video>` / `<audio>` directly in your own components:
they will not stay in sync with the timeline, and their sound will not reach the video.

### Automatic voice-over from subtitles

`npx reelgraph voiceover` sends each subtitle line of the video to a speech synthesis service, generates an MP3 clip, and places it at the moment that subtitle line starts.
Alibaba Cloud Model Studio (CosyVoice / Qwen-Audio-TTS) and OpenAI (`gpt-4o-mini-tts`) are supported; set them in the project's `.env.local` (already in `.gitignore`):

```bash
# Alibaba Cloud Model Studio: the workspace address; any form the console gives works (including one with /compatible-mode/v1)
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com
# or OpenAI: OPENAI_API_KEY=sk-...
REELGRAPH_TTS_VOICE=longanyang          # optional: voice (default longanyang / coral)
REELGRAPH_TTS_MODEL=cosyvoice-v3-flash  # optional: model
REELGRAPH_TTS_RATE=1.0                  # optional: speaking rate
REELGRAPH_TTS_INSTRUCTION=平稳清晰的讲解语气   # optional: tone (here "a calm, clear explanatory tone")
```

```bash
npx reelgraph voiceover --dry-run   # list the lines to synthesise and their character counts, without calling the service
npx reelgraph voiceover             # generate the voice-over under voiceover/
```

Then hook it up in `video.tsx`:

```tsx
import { voiceAssets, voiceTracks } from './voiceover/voiceover';
assets: { ...voiceAssets, /* … */ },
tracks: { ...voiceTracks, /* … */ },
```

- Each line in `voiceover/script.json` has a `say`: the text actually spoken, equal to the subtitle by default. Change numbers and symbols into how they are read (“0.355(11)” → “zero point three five five, uncertainty zero point zero one one”) and run it again; only the changed lines are synthesised again.
- Synthesised lines are cached in `voiceover/clips/` by their text and voice settings, so you never pay twice.
- When a line's voice-over is longer than the gap to the next subtitle line, the command lists which line and by how much, and exits with code 1: lengthen the picture, move the subtitle later or shorten `say`.
- After changing subtitles or scene durations, `npx reelgraph check` warns that the voice-over no longer lines up; just run `voiceover` again.
- The voice-over is synthetic speech; when publishing, it is advisable to say so at the end of the video or in its description.

## Parametric diagrams (paper figures)

`reelgraph/diagram` describes scientific schematics with data: physical quantities carry units and geometric relations are computed from expressions. The same description can be exported as
SVG / PDF / PNG for submission, and can also be placed in a video as an asset and animated over time `t`. Text in diagrams and videos is English by default (the language of journals); switch to Chinese or another language when needed. For the complete workflow from data to paper figure to explainer video, see `examples/showcase` (a dose–response experiment, with demo steps); for a video introducing every feature, see `examples/tour` (the video itself was made with ReelGraph). Complete examples are in `examples/figures` (spring oscillator, damped oscillation curve + CSV data points, forces on an inclined plane, inclined track with photogates, large-angle pendulum (differential equation), damped oscillation fit, and data plots: Bode plot, histogram, decay with confidence band, heat map and equipotential lines of an electric dipole's potential, and a four-panel figure).

```ts
import { attached, diagram, frame, ground, param, rect, spring } from 'reelgraph/diagram';

export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },          // size of the figure
  alt: '水平弹簧振子……',                                 // accessibility description, written into the SVG/PDF
  params: {
    k: param(20, 'N/m', { min: 1, max: 100, label: '劲度系数' }),
    m: param(0.5, 'kg'),
    A: param(3, 'cm', { show: 'cm' }),
  },
  derived: { omega: 'sqrt(k / m)', T: { expr: '2 * pi / omega', unit: 's' }, x: 'A * cos(omega * t)' },
  frames: { lab: frame({ origin: [12, 33], scale: '1 cm = 7 mm', yUp: true }) }, // physical coordinates → page mm
  objects: {
    floor: ground({ frame: 'lab', from: [0, 0], to: ['14 cm', 0] }),
    block: rect({ frame: 'lab', center: ['6 cm + x', '1 cm'], size: ['2 cm', '2 cm'] }),
    spring: spring({ frame: 'lab', from: [0, '1 cm'], to: 'block.left', coils: 9, diameter: '0.8 cm' }),
  },
  checks: [attached('spring.end', 'block.left')],
});
```

Precision rules (see the design document for details):

- **Dimensions are checked at compile time**: in `'6 cm + x'`, `x` must be a length; writing a bare number (other than 0) where a length is needed is an error that names the object and the field.
  All errors are reported at once before drawing; a figure that is "roughly right" is never drawn.
- **Curves are sampled adaptively** and deviate from the true curve by no more than 0.01 mm; they break at discontinuities and at values outside the domain instead of being joined into a false line.
- **CSV data is kept point by point**: `csv(text, { columns: { t: 's', x: 'cm' } })` parses strictly; any cell that is not a number, or a wrong number of columns, is reported with its line number in the file;
  the tests convert every drawn point back into physical quantities and compare them one by one with the original data.
- **Checks**: `holds('L0 - A > 1 cm')`, `attached`, `inside` (stays within the frame), `noOverlap` (labels do not overlap). They do not run only on the current picture:
  - **Over the whole time span**: checks that depend on `t` are checked over the whole time the diagram is shown. Besides uniform sampling, the moment with the smallest margin between each pair of samples is searched for,
    so failures shorter than the sampling interval are found too, and the failure time is given to within 1 ms.
  - **Over the whole parameter range**: checks run over the parameters' min–max range, including the current values, the corners of the range, and 64 random sets from a fixed seed,
    with the same result every time. A failure reports the exact parameter combination, e.g. "With spring rest length L0 = 4.0 cm and amplitude A = 5.0 cm: the spring is compressed through itself".
    Every parameter that appears in a check must have a min–max.
- **Points on a path**: `pointOn('rail', 's')` places a point at fraction s of the outline length of another object (line, polyline, rectangle, circle, arc, ground, curve).
- **Repetition**: `repeat({ of: line({...}), count: 'n', step: ['gap', 0] })`. Count and spacing remain parameters; anchors are `name` and `name_k`.
- **Strobe figures**: `snapshots: { at: ['0 s', 'T/4', 'T/2'] }` overlays these moments in one picture on static export, earlier ones fainter, with objects that do not move drawn only once.
- In text, `{T in s:.2f}` inserts a value (rounded, minus sign as U+2212, a thin space between number and unit); `$…$` is a TeX formula (MathJax).

### Numerical simulation: differential equations and parameter fitting

```ts
odes: {
  swing: ode({
    init: { theta: 'theta0', omega: '0 rad/s' },
    rates: { theta: 'omega', omega: '-g / L * sin(theta)' },   // no small-angle approximation
    to: '4.2 s',
    events: { T: { when: 'omega', direction: 'down' } },       // the moment ω turns from positive to negative = the period
  }),
},
fits: {
  damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)',
              params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }),
},
```

- **Ordinary differential equations**: Dormand–Prince 5(4), default rtol = 1e-10; state values at any time are interpolated from the dense output; event times are found with Brent's root finding.
  Every diagram containing a differential equation automatically gets one more check: it is computed again with a tenth of the tolerance, and the figure may not differ by more than 0.01 mm.
  A step size shrinking below the time resolution, a rate that is not a finite number, t outside the solution interval, or an event that never happens are all reported with their location, and no approximate figure is drawn.
  `plot({ fn: 'theta', var: 't', range })` draws the solution as a curve over time.
- **Parameter fitting**: Levenberg–Marquardt (solving the damped equations with Householder QR, without forming JᵀJ); on the NIST StRD lower- and average-difficulty datasets
  it reaches the certified values (at least 6 significant digits) from both starting points. When it does not converge or a parameter cannot be determined (the data cannot tell them apart), it reports an error rather than giving an uncertainty that looks small.
  When a σ column is given, uncertainties are computed from σ; when not, they are scaled by the reduced χ² (the same two conventions as SciPy's `absolute_sigma`), and `{damp:method}` states on the figure which one was used (in English; for Chinese figures use `{damp:method_zh}`).
  `{gamma in 1/s:u}` is written as `0.452(7) 1/s` (the uncertainty keeps 1–2 digits by the Particle Data Group's rule).
  `plot({ fit: 'damp' })` draws the fitted curve, `points({ …, residual: 'damp' })` draws residuals, `points({ …, yerr: 'dx' })` draws error bars.
- **Special functions**: `ellipk(m)`, `ellipe(m)` (parameter m = k²), `besselj0`, `besselj1`, `fresnelc`, `fresnels`,
  compared with 50-digit mpmath reference values: relative error ≤ 1e-12 (for Bessel functions near their zeros, absolute error ≤ 1e-15).

### Data plots

```ts
frames: {
  gain: frame({ box: [14, 5, 58, 42], x: { range: ['10 Hz', '1e5 Hz'], log: true }, y: { range: [1e-3, 2], log: true } }),
  phase: frame({ box: [14, 5, 58, 42], x: { range: ['10 Hz', '1e5 Hz'], log: true }, y: { range: ['-100 deg', '0 deg'] } }),
},
objects: {
  gainAxes: axes({ frame: 'gain', x: { unit: 'Hz', title: '频率 / Hz' }, y: { title: '$|H|$' } }),
  phaseAxes: axes({ frame: 'phase', y: { unit: 'deg', ticks: '20 deg', side: 'right', title: '相位 / °' } }),
  mag: plot({ frame: 'gain', var: 'f', fn: '1 / sqrt(1 + (2 * pi * f * R * C)^2)' }),
  key: legend({ at: ['17 mm', '29 mm'], entries: [{ of: 'mag', text: '幅值' }] }),
}
```

- **Data coordinate systems**: `frame({ box, x: { range, log? }, y: { range, log? } })`; data is drawn inside the box. Put another coordinate system on the same box and
  write `side: 'right'` on its `axes`, and you have a second y axis on the right. Positions on a log axis differ from an independent log10 calculation by no more than 1e-9 mm (checked by tests);
  major ticks are at integer powers of 10 and minor ticks at 2…9 times; for less than one decade, at 1, 2 and 5 times.
- **Data is never silently clipped**: data points, error bands or bars falling outside the coordinate range, or ≤ 0 on a log axis, are errors that name the object and the row;
  only function curves (`plot`, function error bands, contour lines) are cut at the box edge.
- **Legends**: `legend({ at, entries: [{ of, text }] })`; each entry must correspond to a drawn object, and the sample's colour, line width, dashes and marker match the object.
- **Error bands** `band` (data columns lo/hi, or two functions), **bar charts** `bars` (optionally with error bars), **histograms** `histogram`
  (bins `[a, b)`, the last bin includes its right end; values outside the bins are an error that gives how many; with `density: true` the total area is 1; the counts are checked bin by bin in the tests).
- **Heat maps** `heatmap` (functions or regular grid data) + **colour bars** `colorbar` + **contour lines** `contour`: each cell's colour is the colour-map entry for the value at its centre
  (the colour maps viridis, cividis, magma, coolwarm and gray are taken from matplotlib); values outside `range` are an error that gives the actual minimum and maximum,
  so the colour bar always covers every value in the figure; contour lines are found with marching squares, projected onto the level set along the gradient, and refined until they differ from the true curve by no more than 0.01 mm.

- **Multi-panel figures**: `panels({ box, rows, cols, gap })` computes all panels' boxes at once; the left and right edges of the same column and the top and bottom edges of the same row align exactly;
  `x: { same: 'a' }` makes a panel share another panel's axis (same range, log setting and breaks); inner panels with `labels: false` drop repeated tick numbers;
  `panelLabels` writes a, b, c left-aligned per column and on one baseline per row (8 pt bold lowercase by default, as Nature requires; the journal presets check this).
- **Fit confidence bands**: `band({ fit: 'damp', level: 0.95 })`, with width k·√(gᵀCg) (g is the model's derivative with respect to the parameters, C the covariance);
  without σ, k is the t-distribution quantile with ν degrees of freedom; with σ, the normal-distribution quantile; you can also write `sigma: 1` directly.
  The t and normal quantiles are implemented in ReelGraph and differ from 50-digit mpmath references by no more than 1e-12; the confidence band of a straight-line fit is checked point by point against the closed-form solution.
- **Box plots**: quartiles use linear interpolation (the same as the numpy and R defaults), whiskers follow Tukey's 1.5 times the interquartile range, and the rest are drawn as outliers;
  groups come from a text column, and every group must be listed or it is an error, so no data is silently left out. The axis `categories` writes the group names at 1, 2, ….
- **Broken axes**: `y: { range: [0, 100], breaks: [[15, 80]] }`; all segments have the same scale, and slashes are drawn on both sides of the break;
  data falling in the break is an error, and bars and connecting lines that cross the break are cut exactly on both sides.

Export:

```bash
npx reelgraph figure                      # export every diagram in the project: figures/<id>.svg and .pdf
npx reelgraph figure oscillator --format svg,pdf,png --dpi 600 --strict
```

- **SVG**: text and formulas are converted to outlines and look the same on any computer.
- **PDF**: pure vector; body text is **kept as text** (the bundled fonts are embedded as TrueType subsets, so it can be copied and searched; Nature and other journals ask that text not be converted to outlines),
  and formulas are outlines. The page is exactly the size of the figure.
- **PNG**: output at `--dpi`, with the resolution written in the file; pixel size = millimetres ÷ 25.4 × dpi.
- Set a journal preset such as `preset: 'nature-single'`, and export checks the width, maximum height, font sizes, number of distinct font sizes, line widths and panel letters. Available:
  Nature (89 / 120–136 / 183 mm; panel letters 8 pt bold lowercase), Science (per the 2025 figure guidelines: 90 / 183 mm, text 6–9 pt, at most 3 font sizes,
  panel letters 10 pt bold uppercase; the older three-column 57 / 121 / 184 mm is `science-legacy-1/2/3`), Cell (85 / 114 / 174 mm, text 6–8 pt,
  line widths 0.5–1.5 pt, uppercase panel letters), Elsevier (90 / 140 / 190 mm), IEEE (88.9 / 182 mm); the values and their sources are in `src/core/diagram/presets.ts`.
- Latin text and Greek letters in figures use Arimo by default (an open-source font with exactly the same character widths as Arial), and Chinese uses Source Han Sans (Noto Sans SC). All three journals ask for Arial or
  a similar standard sans-serif such as Helvetica; the font name embedded in the PDF is not "Arial", so if the editorial office strictly requires that font name, it has to be replaced in layout software.
  You can also switch to the serif Source Serif 4, Carlito (metric-compatible with Calibri) or Source Sans 3 (`style.family`; see method overview figures below, under "Schematics: flowcharts and timelines").
  With `--strict`, if any check fails (including checks over the whole parameter range), no files are written.

Every figure also gets two automatic reviews (borrowing the approach of two open-source skills, nature-figure and scientific-visualization, reimplemented on ReelGraph's geometry):

- **Text collisions** (a check; failing it is a failure): text crossed by another object's lines, overlapping other text, or extending beyond the canvas. Text that really should sit on a line
  (for example written along a dimension line) gets `overlap: true` on that object.
- **Colours** (advice, not a failure): text with a contrast against a white background below WCAG's 4.5:1; two data series told apart only by colour whose lightness differs by ΔL* < 10 in greyscale,
  or by ΔE < 10 under a Machado 2009 simulation of red–green colour blindness. Series already told apart by dashes or different markers are not flagged.

Handing the numbers in a diagram to an external program (for example a Manim animation):

```bash
npx reelgraph values pendulum --at 1 --out manim/pendulum.json   # each quantity's SI value, value in its display unit, unit and name
```

Put the MP4 that Manim renders into a scene as a `video()` asset; it uses the same set of numbers as the diagram.

### Layout: automatic multi-panel layout

Multi-panel figures do not need the position of each plot box computed by hand. Write a grid and assign coordinate systems to cells with `cell`:

```ts
layout: { cols: [2.6, 1, 1.5], rows: [1, 1], gap: [4, 4],
          cells: { a: [0, 0, 2, 1], b: [0, 1], c: [1, 1], d: [0, 2, 2, 1] } },   // [row, column, row span, column span]
frames: {
  whole: imageFrame(nuclei, { cell: 'a' }),
  quant: frame({ cell: 'd', x: { range: [...] }, y: { range: [...] } }),
}
```

ReelGraph first lays out with estimated margins; once fonts are loaded it measures what each cell draws outside its data area (tick numbers, axis titles, colour bars, panel letters),
and lays out again until nothing changes. What gets aligned is the data area itself: the left and right edges of plot boxes in the same column align exactly, the top and bottom edges in the same row align, and cells with equal weights
get data areas of the same size; a column holding only images gets its width from the row height and the image's aspect ratio, so the image fills the cell exactly. When things do not fit, it reports an error saying how much space the labels need.
The y-axis titles of a column and the x-axis titles of a row are also aligned to the same position. See `examples/figures/panels.ts` and `micrograph.ts` for examples.

### Names beside curves and callout arrows

`directLabels` writes names at the ends of curves (in the curve's colour); names crowded together are pushed apart in order and given leader lines, and can replace a legend;
`callout` draws a note with an arrow, by default searching eight directions (lengthening the arrow if none fit) for the first position that does not cover lines or text.
See `examples/figures/kinetics.ts` for an example.

### Selecting rows, grouping and markers

Data in the same table no longer has to be split into several files: `where` selects rows by a text column (group name) or by an interval of a numeric column (with units, both ends included), and works for scatter plots, line plots,
bands, bars, box plots, significance and fits; `by` draws scatter points, lines, bands or bars as several series by group, one colour per group, with lines kept separate per group; a legend entry
`{ of: 'pts' }` lists all the groups. Box plots can use a different outline and fill colour per group, and scatter points can take colours from a colour map by value (`colorBy`), with a colour bar.
Markers include circle, square, diamond, upward and downward triangles, star (filled markers have equal areas), cross and plus; `edge` adds an outline, and `fill: 'none'` gives hollow markers.
Axis titles can break lines with `\n`, `hidden: true` leaves out a whole axis, and legends can have titles. See `examples/replicas` for examples.

### Text, insets and panel letters

Writing `<i>E. coli</i>` in text makes it italic (species and gene names, using Arimo Italic); characters such as ‰ that the bundled Latin font lacks are taken from Source Han Sans automatically.
Tick numbers can be grouped by thousands: write `format: ','` on the axis, or put a comma before the format (`',.0f'` → 12,500). When category names are too long, `rotate: 45` slants them, and
`groups` draws grouping brackets under the categories with group names. An inset is a coordinate system placed inside another coordinate system's box: `frame({ inset: { in: 'a', box: [left, top, width, height] } })`,
where the four numbers are fractions of the parent box; `imageFrame(img, { inset })` takes its height from the image's aspect ratio. `panelLabels` can set each panel's letter with `letters` (e.g. a, b, c, f, g), and
`colorbar({ frame, of })` without a box is placed to the right of that coordinate system and counted in the grid layout. See `examples/replicas` for examples.

### Plot elements, units and confidence intervals

Scatter points can have horizontal error bars (`xerr`); `summary` draws mean ± SD / SEM / 95% CI, or median and interquartile range, over the scatter points; `band` with only `hi` is the area under a curve;
`span` shades a whole x (or y) interval; `step` on `dataLine` draws a step line; the legend entry option `with` draws a line and a marker together; `directLabels` can also label data lines.
An endpoint of a `line` in a plot coordinate system that lies outside the box is an error (`clip: true` clips it to the box). New units include %, ‰, ppm, mrad, counts, ka/Ma, mAh and others,
and can be written with spaces as journals do (`mA cm^-2`); `degC` is an absolute temperature, and temperature differences (tick spacing, error columns) must be written in K. Expressions have `step`, `if`, `piecewise` and hyperbolic functions.
Fit parameters can be written as confidence intervals: `{k in unit:ci}` → “47.2 (95% CI 46.1 to 48.7)”, using the t quantile for the fit's degrees of freedom.
When an inset covers data of the coordinate system it sits in, the automatic check fails; colour advice compares only series in the same panel or the same legend.

### Formula fonts, tables, integrals and facets

`$…$` formulas are set in the body font by default (Arial-style italic symbols, upright digits and `\mathrm`, as journals do); `\frac`, `\sqrt` and the like are still handed to TeX;
`style.math: 'tex'` sets everything in TeX. `table` draws a table inside the figure; every cell is a placeholder taken from the model, numeric columns are aligned on the decimal point, and there are only three horizontal rules;
`{x in V:#.2f}` writes only the number, without the unit. Expressions can contain `integral(f, x, a, b)`, and `integrals` integrates tabulated curves (and the product of two curves) exactly.
`facets` writes repeated panels once (one panel per group, numbered `key·group`); `brace` draws curly or square bracket annotations; panel letters can point directly at coordinate systems.

### Maps, gradients and 3-D schematics

Map coordinate systems support five projections: equirectangular, Robinson, Mollweide, Albers equal-area and Lambert azimuthal equal-area (checked point by point against PROJ); longitude and latitude are the data coordinates.
`geo` draws Natural Earth country borders and coastlines (bundled with the package, 1:110m and 1:50m, public domain) or your own GeoJSON, and can fill by data (with a warning for projections that are not equal-area); `graticule` draws the latitude–longitude grid.
Schematic objects can use linear gradients; objects that represent data may not. The colour map turbo is new; jet can be used only with `acknowledge: 'rainbow'`.
`scene3d` draws isometric exploded views: boxes (optionally with holes), cylinders, cones and discs, with exact outlines and occlusion decided along the line of sight; the explosion offset can be a parameter,
and the parts can be checked for contact and for not overlapping once separated. See `examples/figures/explode.ts` for an example.

### Schematics: flowcharts and timelines

`node` is a box sized to its text (rounded, square-cornered, ellipse or capsule), which can be placed right next to another box with `after` / `below` and so on;
`connector` connects from one box's outline to another box's outline, as a straight line, `elbow` (one horizontal line when side by side, otherwise two right-angle turns) or `corner` (one turn, entering from the top or bottom).
Timelines are drawn in a coordinate system whose x axis is time (units such as `d` and `week` can be used): `intervals` draws treatment phases, `events` marks moments such as dosing or sampling,
and overlapping labels are automatically staggered onto another row; times outside the time axis are an error. See `examples/figures/protocol.ts` for an example.

Method overview figures should not all look alike: `look('latex')`, `'office'`, `'bold'`, `'blocks'`, `'bands'`, `'mono'` and `'sketch'` are each a style
(font, font size, line width, box shape, colour scheme); pick one to suit the paper's field and write it into `style`, taking fill colours from its `palette`; `style.defaults` can further change defaults by object type.
`style: { family: 'serif' }` uses a serif font (Source Serif 4, with formulas in TeX), `'carlito'` uses Carlito, metric-compatible with Calibri, and `'sourcesans'` uses Source Sans 3 (of the same kind as Illustrator's default Myriad); the latter two set formulas in their own italics.
Photos, video frames and renderings in flowcharts go into nodes: `node({ image: 'name', width })`; while there is no image yet, `placeholder: 'photo'` holds the place and `check` reminds you to replace it. `stages` lays a background colour under whole columns by stage on the bottom layer and writes the stage names at the bottom,
and can replace dashed grouping frames. `check` points out the parts of a figure that look machine-generated: credits inside the figure, too many explanatory phrases, too many dashed frames, font sizes without hierarchy.

### Icons (Bioicons)

`npx reelgraph icons search mouse` searches [Bioicons](https://bioicons.com) for icons; `npx reelgraph icons add <name>`
saves the SVG to the project's `icons/`, records in `icons/icons.json` the licence, author, source and the extent of the coloured parts (`crop`, trimming the surrounding blank space),
and prints the code that declares it. In a figure, place it with `icon({ icon, at, width, text })`; it can follow another icon or box with `after`, and be joined with `connector`.
Icons are rewritten from a whitelist before use: style sheets are merged into the elements, ids are renamed, and references may only point inside the icon; icons containing text, bitmaps, filters or external links are rejected.
Of the 2503 CC0 / CC BY / MIT / BSD icons in Bioicons, the 2132 usable ones were compared pixel by pixel in Chrome before and after cleaning: 2131 are identical and 1 differs by at most 1/255.
CC BY, MIT and BSD icons require attribution: `{icons:credit}` writes the credits in the format Bioicons requires, and export warns when it is missing; share-alike (CC BY-SA) icons are not added by default.
See `examples/figures/workflow.ts` for an example.

### Significance marks

`significance` runs pairwise tests on the same data shown in the figure (Welch / Student / paired t-test, Mann–Whitney U, Wilcoxon signed-rank test), with optional Bonferroni,
Holm or BH correction, and draws brackets above the data with the exact P value (or stars). P values are compared with scipy's results, with relative error below 1e-10.
When a bracket does not fit, it reports an error giving the y upper limit at which it would fit; `{sig:method}` writes the method used (in English; for Chinese figures use `{sig:method_zh}`).
When a test cannot be done here (mixed models, post-hoc tests in R), `p` can read P values from a table exported by another program, and `method` must then state the method;
every row of the table must correspond to a drawn bracket. When a box plot also shows all data points, write `outliers: false` so outliers are not drawn twice (export points this out).
See `examples/figures/stats.ts` for an example.

### Microscopy images and photos

Diagrams can contain raster images (PNG, JPEG, TIFF, including 16-bit and floating point):

```ts
import dapiTif from './images/nuclei.tif?inline';
const dapi = image(dapiTif, { pixelSize: '0.2 um' });          // must match the ImageJ calibration in the file
frames: { a: imageFrame(dapi, { at: [5, 6], width: 56 }) }      // height follows the image's aspect ratio; region selects a part
objects: {
  pic: picture({ frame: 'a', channels: [{ image: 'dapi', color: 'blue', range: [100, 2600] }] }),
  bar: scaleBar({ frame: 'a', length: '20 um' }),              // exact length computed from the pixel size
  box: zoom({ frame: 'a', to: ['b', 'c'] }),                    // box and connecting lines for a magnified region
}
```

The image coordinate system is in µm (or pixels) with y pointing down, so labels and arrows land directly on the corresponding pixels. The display range is only a linear mapping, uniform over the whole image.
Non-proportional stretching, going beyond the image, or a pixel size that disagrees with the file's calibration are errors; export warns about images below 300 ppi and about text with too little contrast
against the pixels beneath it. See `examples/figures/micrograph.ts` for an example.

### A skill for AI assistants

Projects ship the `reelgraph-figure` skill (`.claude/skills/` for Claude Code, `.agents/skills/` for Codex and others), which explains the workflow for drawing scientific figures:
first write a one-sentence conclusion and what each panel does, choose a preset for the journal, read and correctly fix each check message, export PDF, and how to connect Manim. The editor's AI panel
(built-in model, Claude Code, Codex) uses it in every case. `CLAUDE.md` holds only the line `@AGENTS.md`, so that Claude Code reads the same instructions.
The skill's source is in the repository's `skills/`; after editing it, run `node scripts/sync-skills.mjs` to sync it to the template and the examples.

### Diagram animation

When a diagram is placed in a video, the layer decides which stretch of the diagram's time is shown, and at what speed:

```ts
layer('oscillator', {
  x: 40, y: 20, w: 1200, h: 680,
  time: { from: 0, speed: 0.5 },          // t = from + speed × frame number / fps: half-speed slow motion
  keyframes: {                             // parameters can be keyframed too (in the parameter's own unit), with the same easing
    0: { params: { A: 0 } },
    60: { params: { A: 0.03 }, ease: 'outCubic' },
  },
})
```

- Any frame of the video is geometrically identical to the static export at the same moment t. Tests compare the path data frame by frame, and compare a frame of the encoded MP4 pixel by pixel with the static figure at the same moment.
- Values in keyframes must lie within the parameter's range. Checks over the whole time span use the value the keyframes give at each moment.
- Parameters controlled by keyframes are marked "keyframes" in the Diagram view, show the value at the current moment, and cannot be dragged.

### Editing diagrams in the editor

Double-click a diagram layer in "Stage", or a diagram asset in "Flow", to enter the "Diagram" view:

- **Direct dragging**: the result of a drag is **a new value solved for one parameter**; what is written to the canvas layer is the parameter, not coordinates, so an expression such as `L0 + x + 1 cm` is not turned into a number.
  For example, drag the mass block and the amplitude A follows. If an object depends on several parameters, the first drag asks which one to change and remembers the answer; you can also specify it in code with `drag: 'A'`.
  - Solving: linear relations are solved exactly; for non-linear relations the solution closest to the current value is taken, so dragging is continuous and never jumps to another branch.
  - The result snaps to the parameter's `step` and stays within min–max.
  - If a check holds when the drag starts and would fail as you drag further, the drag stops where it still just holds and says which check stopped it; hold Alt to go past it.
  - When the position at the current moment does not depend on this parameter (for example cos(ωt + φ) = 0), nothing is changed and you are told to pick another moment.
  - Objects that depend on no parameter (such as a label with fixed coordinates) have their coordinate numbers changed directly when dragged, keeping their units, to within 0.01 mm.
- **Parameters panel**: each parameter has an input box and a slider, edited in its display unit (e.g. cm). Parameters changed by hand show the value in the code and can be reverted in one click.
- **Object panel**: select an object to edit its expressions directly. While an expression is half-written and temporarily invalid, the picture keeps its last valid state and lists the errors and their positions.
- **Checks panel**: lists three levels of checks: at the current moment, over the whole time span, and over the whole parameter range. Click a failing entry and the canvas jumps to the moment of the failure, with the objects involved outlined in red;
  failures within the parameter range can be previewed with that parameter set (without changing the parameters) or adopted in one click.
- **Export**: the view's "Export SVG / PDF / PNG" button gives the same result as `reelgraph figure`, writing the files into `figures/`.

## Baking: writing the canvas layer back into code

Keeping the canvas layer around for good is fine; it is part of the design. But when you want the code to become the single source of truth again (for a hand-over, for code review,
or because adjustments have piled up too much):

```bash
npm run bake -- --dry-run   # only show what would happen
npm run bake                # write
```

Or click "Bake into code" in the editor's "Edits". It will:

1. Find `defineVideo({...})` and, following object literals and calls such as `scene()` and `layer()`, locate the source position of each adjustment.
2. Where it can locate one, **change only that one value** and leave the rest of the file untouched (the `x: 96` next to `duration: sec(4)` becomes `x: 183`).
3. Where it is blocked by a shared constant, a key known only at run time and so on, rewrite the whole layer or asset it belongs to, keeping the original wording for the parts that did not change.
4. Whatever really cannot be written (for example scenes generated with `.map()`) stays as it is in `canvas.json`, and you are told why.

**The video is guaranteed not to change**: after writing, the new code is evaluated again, and "the difference between the new code and the original video" becomes the new `canvas.json`.
So even if some rewrite is not ideal, the worst outcome is that that one place was not baked. Node positions on the flow canvas have no counterpart in code and always stay in the canvas layer.

Baking rewrites source files, so commit to git first and look at `git diff` afterwards.

![Baking](docs/bake.png)

## Working with AI

The code layer is written for AI. The two ways of working can be mixed:

**The AI assistant in the editor.** Click "AI assistant" at the top right and describe the change in a sentence, for example "change the opening title to New Product Launch and make it a bit bigger".
The AI edits `video.tsx` and `components/` directly, then checks automatically: it loads the code and draws every scene once. If that fails, the problems go back to the AI to fix
(at most three rounds); once it passes, the editor refreshes once and stays on the same scene, frame and selected layers.

For diagrams the automatic check is stricter. When you ask the AI in a sentence to draw "a spring oscillator and generate a simple harmonic motion animation", all three levels of checks below must pass before the AI is done:

- checks at static moments;
- checks over the whole range of every parameter;
- checks over the whole time span in the video (following the layer's speed and keyframes).

On failure, the exact parameter combination or moment goes to the AI, for example "with L0 = 4.0 cm and A = 5.0 cm, the spring is compressed through itself", so that it narrows the range or changes the figure.

- Messages carry what you are looking at (view, scene, selected layers, playhead), so you can say "this title" or "make the selected layer slide in from the left".
- Under each change you see which files it changed and "Undo this change", which restores everything to how it was before the change in one click. You can stop a change at any time while it is in progress.
- The AI can only change code files in the project, not `canvas.json`, `package.json` or `.env`, so your manual adjustments are never overwritten by it.
- The conversation is stored on the local dev server, so refreshing the page does not lose it; it is cleared when `reelgraph dev` restarts.

Configuring a model: create `.env.local` in the project folder (already in `.gitignore`, so it is not committed), write one of the two options below into it, then restart `npm run dev`.

```bash
# Claude
ANTHROPIC_API_KEY=sk-ant-...
# REELGRAPH_AI_MODEL=claude-sonnet-5-5      optional; this is the default

# or any OpenAI-compatible API: OpenAI, DeepSeek, Qwen, Kimi, a local model server…
OPENAI_API_KEY=sk-...
OPENAI_BASE_URL=https://api.deepseek.com/v1
REELGRAPH_AI_MODEL=deepseek-chat
```

Environment variables of the same names work too. When both keys are present Claude is used by default; `REELGRAPH_AI_PROVIDER=openai` switches to the other.
The key is used only on your computer by `reelgraph dev` and is never sent to the browser; the model needs to support tool calling (function calling).
The single-file demo build has no AI assistant.

**Using Claude Code or Codex on your computer, with no separate API key.** Under the panel's title you can choose "Who edits": "API", "Claude Code on this computer" or "Codex on this computer".
With either of the latter two, `reelgraph dev` starts the `claude` (`claude -p`) or `codex` (`codex exec`) already installed and signed in on your computer, in the project folder,
and hands it your words and the editor state; usage counts against the account or plan it is signed in to, and ReelGraph never touches the account or tokens.

- It edits the files directly; when it finishes, ReelGraph compares which files changed and runs the same checks; if they fail, the problems go back to it in the same conversation (at most three rounds), and then the editor refreshes.
  Undo, stop and continuing the conversation all work as with the API.
- Claude Code is only allowed to read and write files and run `npx reelgraph check`, and is forbidden to change `canvas.json`, `package.json` and so on;
  Codex runs in the `workspace-write` sandbox (it can only write the project folder, with no network). If those files are changed anyway, they are restored when it finishes, and your manual adjustments in the editor are unaffected.
- When no API key is configured, the panel defaults to whichever program it finds; the choice is saved in the project's `.reelgraph/ai.json`.
- Whether a plan may be used for such calls depends on each vendor's terms at the time (both Anthropic and OpenAI have changed how non-interactive use is billed); check again before distributing this to others.

**External AI coding assistants** (Claude Code, Codex, Cursor and others used directly in a terminal):

1. Have the AI generate or modify `video.tsx` and `components/` following the conventions in the project's [`AGENTS.md`](examples/demo/AGENTS.md).
   AGENTS.md requires it to run `npx reelgraph check` after every change (the same checks as the panel's automatic check) and fix things until it passes.
2. The editor refreshes automatically on save. Adjust whatever you are not happy with directly on the canvas.
3. Later, have the AI change content, add scenes or swap components; as long as the ids stay the same, your adjustments are kept as they are.

`AGENTS.md` sets out the rules the AI must follow: stable ids, no changes to `canvas.json`, pictures depending only on the frame number. The AI assistant in the editor follows the same rules.

## Why a renderer of its own instead of building directly on Remotion

- **Remotion**: mature and also based on React, but it is source-available rather than under an open-source licence; according to its
  [licence notes](https://www.remotion.dev/docs/license), it is free for individuals and companies of up to 3 people, and larger organisations need to buy a company licence.
  As a required dependency of an open-source product, it would pass that condition on to every user.
- **Motion Canvas / Revideo** (MIT): animations are described in order with generator functions and drawn onto a Canvas,
  which makes it hard to map "an element was dragged on the canvas" back to a particular field.
- **HyperFrames** (Apache-2.0): HTML + data attributes describe timing; the idea is close, and it is an export target worth building.

WYSIWYG editing needs "the picture is a pure function of the frame number and the properties", which declarative React components satisfy exactly. So this uses a very thin
runtime of its own (`packages/reelgraph/src/core`): it draws with React in the browser, and on export takes screenshots frame by frame in headless Chrome and has FFmpeg encode and mix the audio,
on the same principle as the frameworks above. The data model is separate from the rendering layer, so adapters that export to Remotion / HyperFrames can be added later.

Dependencies are all under permissive licences: React, React Flow, Zustand, Vite (MIT), puppeteer-core (Apache-2.0).

## Contributing

This repository is a monorepo managed with npm workspaces:

```
packages/reelgraph/          editor and runtime, i.e. the npm package reelgraph
  bin/reelgraph.mjs            command line: dev / render / still / bake / build
  src/core/                    runtime: data types, merge logic, animation functions, drawing (what user code gets from import 'reelgraph')
  src/editor/                  editor: flow canvas, stage editing, timeline, properties panel
  src/render/                  the page used for export
  scripts/                     Vite config, export, baking, local read/write endpoints on the dev server
  tests/                       unit tests; tests/visual/ holds the visual regression tests and golden images
  e2e/                         browser tests of the editor (Playwright)
packages/create-reelgraph/   the new-project script and template used by npm create reelgraph
examples/demo/               the sample video, also the project opened during development
examples/showcase/           complete demo: one dose–response experiment → paper figure + explainer video (steps in its README)
examples/tour/               feature tour video, itself made with ReelGraph (storyboard in its README)
```

```bash
npm install          # at the repository root, installs all packages at once
npm run dev          # open examples/demo in the editor
npm test             # unit tests
npm run typecheck    # type checks for all packages
npm run test:visual  # visual regression tests: render key frames of the example and compare them pixel by pixel with the golden images
npm run test:e2e     # browser tests: really operate the editor in Chrome
npm run render       # export the sample video
npm run build:demo   # build the example's single-file demo
```

**Visual regression tests** take one frame from the middle of each scene and the midpoint of each transition, 11 frames in all, and compare them with the golden images in `packages/reelgraph/tests/visual/golden/`.
The comparison averages over 4×4 pixel blocks and fails if more than 0.5% of the blocks differ, writing the actual, expected and diff images to `test-results/visual/`.
When you mean to change the picture, look at the new frames first, then run `npm run test:visual -- --update` to update the golden images and commit them with the change.
The golden images are generated on Linux; Linux machines with the same Chrome version give pixel-identical results. Mac, Windows or a different Chrome version differ slightly at text edges, which mostly cancels out in the block averages. Moving the title by 3 pixels (about 1.1% of the blocks) or a wrong transition opacity (about 4.9%) both fail.

**Browser tests** drive the locally installed Google Chrome with Playwright, covering connections and transitions on the flow canvas,
dragging, resizing and keyframes on the stage, multiple selection, alignment, grouping and locking, subtitle dragging and SRT import, baking into code, the editor staying in place after code changes,
and the AI assistant (with `e2e/mock-model.mjs` simulating an OpenAI-compatible model API, so no real key is needed).
The tests operate on a temporary copy of the example project and never change `examples/demo`.

Every push to `main` and every pull request runs type checks, unit tests and the build on GitHub Actions,
exports the sample video in full and checks the result (the MP4 and SRT can be downloaded from that run's page), runs the visual regression tests and the browser tests
(on failure the diff images and the Playwright report can be downloaded too),
and packs both packages and creates a new project outside the repository, to confirm that what users get can be installed, checked and exported.

Releasing a new version: first change the `version` of both packages to the same new version number and commit, then push a tag with the same name,
for example `git tag v0.5.1 && git push origin v0.5.1`. `.github/workflows/release.yml` runs the checks and publishes both packages to npm
(through npm trusted publishing: no token is stored; each package names this repository and `release.yml` as its trusted publisher on npmjs.com, allowed to stage only). Each staged version then needs a maintainer's approval with two-factor authentication under Staged Packages on npmjs.com.

## Current limitations

The current version is deliberately kept small and complete; the following are not implemented yet:

- Looping and speed changes for video and audio; the timeline has no waveforms or thumbnail strips.
- Subtitles have no speech recognition or word-by-word highlighting; you write or import them yourself.
- Mixing has no automatic loudness control: several overlapping sounds may clip, so you need to lower the volumes yourself.
- Keyframes have only straight-line motion and preset easings: no curved paths or custom Bézier curves; text styles such as font size and colour cannot be keyframed.
- Only the built-in transitions are available and they cannot be customised in code; there is no fade in or out at the start and end of the whole video.
- No custom guides; groups can only be scaled proportionally, not stretched in one direction.
- Baking only understands structures written out directly in `defineVideo({...})`; scenes and layers generated with loops or functions cannot be written and stay in the canvas layer.
- Export runs only locally; there is no cloud or distributed rendering. Characters the bundled fonts lack, such as emoji, still use system fonts.
- The AI assistant cannot see the picture (it does not read screenshots), and cannot add asset files such as images or videos; it can only use assets already in the project.
- Diagrams: formulas set by TeX (`\frac`, `\mathcal` and so on) are outlines in the PDF and cannot be copied; simple formulas set in the body font are text.
  Parameter graphs (node graphs of dependencies) are not done yet; `holds` checks are judged only at the sampled moments (geometric checks search for the smallest margin).
- Method overview figures: there are no diamond decision boxes or "upper and lower halves" combined trapezoids; side residual connections of vertically stacked blocks need hand-written polylines; authors' small images can only be placed very small
  under the 300 ppi requirement. Overview figures generated from text descriptions are still often recognised in blind tests (the most common reasons being a layout that is too regular and too much explanatory text),
  and need the authors to adjust them further to their own habits.

## License

[MIT](LICENSE). Third-party content bundled or depended on, such as fonts, map data and icons, and their licences are listed in [THIRD_PARTY.md](THIRD_PARTY.md).

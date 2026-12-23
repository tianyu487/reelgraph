# Instructions for AI coding agents

This folder is a ReelGraph project. A video is defined by two layers:

- **Code layer** — `video.tsx` and `components/`. You write and rewrite this.
- **Canvas layer** — `canvas.json`. The user's manual adjustments, made in the visual
  editor. It is a JSON Merge Patch applied on top of the code layer, keyed by element id.

The user adjusts things by hand so they do not have to re-prompt you for small changes.
Your job is to change the code layer without destroying those adjustments.

## Rules

1. **Keep ids stable.** Asset ids, scene ids and layer ids are the keys the canvas layer
   attaches to. When you edit or regenerate `video.tsx`, reuse the existing ids for
   elements that are conceptually the same. Renaming an id detaches the user's adjustments
   from it. Only introduce a new id for a genuinely new element.

2. **Do not edit `canvas.json`** unless the user explicitly asks you to (for example
   "bake my canvas changes into the code"). Never delete it or reset it.

3. **Read `canvas.json` before large rewrites.** It tells you what the user cares
   about. If they moved `scenes.intro.layers.title`, they have opinions about that title.
   Values there override yours, so do not fight them by restructuring around the same field.

4. **Frames are pure.** A component may depend only on its props and on `useFrame()`.
   No `setTimeout`, `setInterval`, `requestAnimationFrame`, CSS `animation` or `transition`,
   `Date.now()`, or `Math.random()`. The exporter screenshots frame by frame; anything
   time-based that is not derived from the frame number will be wrong in the export.

5. **The document must be JSON.** Everything passed to `defineVideo` except `components`
   has to survive `JSON.stringify`: no functions, no JSX, no `undefined` inside arrays.
   Put behaviour in components and pass data to them through `component(name, props)`.

6. **Use the bundled fonts.** Text without a `fontFamily` already uses `fonts.sans`. When you
   set a font, use `fonts.sans` or `fonts.mono` from 'reelgraph' (in components:
   ``font: `700 28px ${fonts.mono}` ``). A system font name such as `Menlo` or `PingFang SC`
   renders differently, or not at all, on another machine.

7. **Register every component** you reference in `components: { ... }` of `defineVideo`.
   Give props sensible defaults so a component still renders with `{}`.

## API (import from `reelgraph`)

```ts
defineVideo({ name?, width, height, fps, components?, assets, scenes, sequence, tracks? })

text(value, { label? })                 // asset
image(src, { label? })                  // asset; src may be an imported file URL
video(src, { label? })                  // asset; its picture is a layer, its sound joins the mix
audio(src, { label? })                  // asset; sound only
captions(lines | srtText, { label? })   // asset: subtitles. lines = [{ start, end, text }] in SECONDS,
                                        // or the text of an .srt/.vtt file (import x from './a.srt?raw')
component(name, props?, { label? })     // asset rendered by a registered React component

scene({ label?, duration, background?, transition?, layers: { [layerId]: Layer } })
                              // transition: { type, duration? (frames, default 15) } = how this scene
                              // takes over from the previous one. type: 'fade' | 'fadeBlack' | 'slideLeft'
                              // | 'slideRight' | 'slideUp' | 'slideDown' | 'wipe' | 'zoom'
layer(assetId, {
  x, y, w, h,                 // video pixels
  rotation?, opacity?, scale?, z?,   // scale: around the box centre; z: higher is in front
  start?, duration?,          // frames, relative to the scene; no duration = until scene end
  enter?, exit?, animFrames?, // 'fade' | 'fadeUp' | 'fadeDown' | 'scale' | 'slideLeft' | 'slideRight'
  style?,                     // fontSize, color, fontWeight, align, valign, lineHeight,
                              // letterSpacing, fontFamily, fit, background, radius, padding
  media?,                     // video layers only: { from?, volume?, fadeIn?, fadeOut? }
  keyframes?,                 // { [frame]: { x?, y?, w?, h?, rotation?, opacity?, scale?, ease? } }
  group?, locked?,            // editing aids set from the canvas; they do not change the picture.
                              // Keep them if they are there; do not add them yourself.
})

// Keyframes. Keys are frame numbers counted from when the layer appears. Mention only the
// properties that change; each one is interpolated between the keyframes that mention it.
// `ease` describes the move INTO that keyframe: 'inOutCubic' (default) | 'outCubic' | 'inCubic'
// | 'linear' | 'inQuad' | 'outQuad' | 'inOutQuad' | 'outBack' | 'hold'.
//   keyframes: { 0: { x: 96 }, [sec(1)]: { x: 400, ease: 'outBack' } }

// Sound. Media options are in SECONDS: from (offset into the file), volume (0..1), fadeIn, fadeOut.
audioLayer(assetId, { start?, duration?, from?, volume?, fadeIn?, fadeOut? })
                              // a sound inside one scene; goes in that scene's `layers`
track(assetId, { start?, duration?, from?, volume?, fadeIn?, fadeOut?, x?, y?, w?, h?, style? })
                              // a sound or subtitles over the whole video; goes in `tracks`,
                              // start/duration are frames of the whole video.
                              // For a captions asset, x y w h is the area (default: along the bottom)
                              // and style is the text style. A captions asset can also be a layer in a scene.

useFrame()   // { frame, fps, duration, width, height, videoWidth, videoHeight }
             // frame counts from the moment the layer appears; width/height are the layer box
interpolate(frame, [in0, in1], [out0, out1], easing?)
easing.{linear,inQuad,outQuad,inOutQuad,outCubic,inOutCubic,outBack}
spring({ frame, fps, stiffness?, damping?, mass? })   // 0 → 1
```

Media files: import them (`import clip from './assets/clip.mp4'`) or use a URL. Do not put
`<video>` or `<audio>` elements inside your own components: they would not be synchronised
with the timeline or included in the exported sound. Use `video()` / `audio()` assets instead.
Music that should continue across scene cuts must be a `track`, not an `audioLayer`.

A spoken voice-over is generated from the subtitles, never typed as audio by hand: `npx reelgraph voiceover`
(text-to-speech from Alibaba Cloud Model Studio or OpenAI; keys in `.env.local`, which you never read or print)
writes `voiceover/voiceover.ts`; spread its `voiceAssets` into `assets` and `voiceTracks` into `tracks`. What is
spoken is the `say` field of `voiceover/script.json` (numbers and symbols written as they are read). After changing
subtitles or scene lengths run it again; `check` warns when the voice-over no longer matches the subtitles. Never edit
the generated `voiceover.ts`.

Timing with transitions: during a transition both scenes play at once, so the finished video
is shorter than the sum of its scenes by the transition lengths. Do not add up scene durations
to place a `track`; leave its `duration` out to run until the end.

When you change an animation, keep the frame keys of existing keyframes where you can: the
user's manual edits are stored per keyframe (by frame number) and per property.

`sequence` lists scene ids in playback order. Scenes left out are drafts: visible on the
canvas, not rendered.

## Diagrams for papers (`reelgraph/diagram`)

Scientific figures are data, not code: `diagram({...})` from `reelgraph/diagram`, used as an asset
(`assets: { fig }`, `layer('fig', box)`) and exported with `npx reelgraph figure`. Do not draw
figures with your own SVG or components: the diagram engine checks units and geometry, yours would not.

A complete small diagram (a file `figs/decay.ts`, registered as `assets: { decay }`):

```ts
import { axes, csv, diagram, fit, frame, label, plot, points } from 'reelgraph/diagram';
import raw from '../data/decay.csv?raw';

export const decay = diagram({
  label: 'Decay',                                   // its name in the editor
  size: { width: 89, height: 60, unit: 'mm' },      // the page; in a video it is scaled to fit the layer box
  style: { textSize: 7 },                           // default 9 pt; axis numbers, titles and legends are 1 pt smaller
  alt: 'Signal against time with an exponential fit.',
  data: { run: csv(raw, { columns: { t: 's', y: 'mV', sy: 'mV' }, source: 'measured 2026-01-12' }) },
  fits: { f: fit({ data: 'run', x: 't', y: 'y', sigma: 'sy', model: 'A * exp(-t / tau)', params: { A: '5 mV', tau: '2 s' } }) },
  frames: { p: frame({ box: [14, 4, 71, 44], x: { range: [0, '10 s'] }, y: { range: [0, '6 mV'] } }) },
  objects: {
    ax: axes({ frame: 'p', x: { unit: 's', title: 'Time (s)' }, y: { unit: 'mV', title: 'Signal (mV)' } }),
    pts: points({ frame: 'p', data: 'run', x: 't', y: 'y', yerr: 'sy', fill: 'blue' }),
    curve: plot({ frame: 'p', fit: 'f', stroke: 'orange' }),
    result: label({ frame: 'p', at: ['9.5 s', '5.5 mV'], text: 'τ = {tau in s:u}', anchor: 'end' }),
    note: label({ at: ['14 mm', '57 mm'], text: '{f:method_en}', size: 6, anchor: 'start' }),  // a point on the page
  },
});
```

More complete examples (maps, 3-D, multi-panel, tables): https://github.com/tianyu487/reelgraph/tree/main/examples/figures .

- Every length, time, force… carries a unit: `'2 cm'`, `'9.8 m/s^2'`, `'30 deg'`. A bare number is
  an error except 0. On the page (no `frame`) points and lengths are written with `mm` (`at: ['14 mm', '57 mm']`);
  only `size`, a frame's `box` / `origin` / `gap` and a node's or icon's `width` / `height` are bare numbers in mm.
  Multiplication is explicit (`2 * x`). Natural log is `ln`, base 10 `log10`. An axis `title` is printed as written:
  include the unit yourself. Colours must exist (palette names, CSS names, `#rrggbb`); `stroke` colours lines and
  arrows, `color` text.
- `params: { k: param(20, 'N/m', { min, max, label }) }`, `derived: { omega: 'sqrt(k / m)' }`;
  `t` is the time in seconds (the video's time; `at` sets it for the exported figure).
- `frames: { lab: frame({ origin: [x_mm, y_mm], scale: '1 cm = 7 mm', yUp: true }) }`. With
  `frame: 'lab'` an object's points are physical coordinates in that frame.
- Points are `[x, y]`, an anchor `'block.left'` (`center`, `left`, `right`, `top`, `bottom`,
  `start`, `end`, …) or `pointOn('rail', 's')` (fraction s of the outline of another object).
  Connect things through anchors and pointOn rather than repeating coordinates.
- Objects: `line`, `arrow`, `polyline`, `polygon`, `rect`, `circle`, `arc`, `spring`, `ground`,
  `guide`, `dimension`, `vector` (with `scale: '1 N = 1 mm'`), `angleMark`, `label`, `axes`, `plot`
  (`fn` an expression of `var`), `points` and `dataLine` (from `data`), and
  `repeat({ of: shape, count: 'n', step: [dx, dy] })` for evenly spaced copies (anchors `name`, `name_k`;
  `step` in the units of the copied shape's frame: axis units in a plot frame, `mm` on the page).
  `label` is placed by its left end unless you write `anchor: 'middle'` or `'end'`.
  Never generate objects with loops or `.map()`: write them out, or use `repeat`.
- Data: `data: { run: csv(raw, { columns: { t: 's', x: 'cm' }, source: '…' }) }` with
  `import raw from './data/file.csv?raw'`. Never type measured values into code by hand and never
  invent data; if data is illustrative, say so in `source` and in the figure.
- Language: all text in figures and videos (labels, axis titles, legends, captions, subtitles, `text(...)` assets) is
  English by default, as journals publish in English. Write it in another language only when the user asks for it.
- Text: `{T in s:.2f}` inserts a value (`{k in s^-1}` prints `s⁻¹`); `$…$` is TeX. Superscripts and subscripts
  can be typed in plain text (`µm²`, `s⁻¹`, `H₂O`): they are set as smaller raised or lowered characters. Colours: `blue`, `orange`, `green`, `red`,
  `purple`, `sky`, `yellow`, `gray`, `black` (Okabe–Ito, readable with colour blindness).
- `checks: [attached('spring.end', 'block.left'), holds('L0 - A > 1 cm', 'why'), inside([...]), noOverlap([...])]`.
  Add checks for the physical conditions the figure assumes. A failing check means the figure is
  wrong: fix the parameters or the drawing, never remove the check to silence it.
- Checks are run over the whole time the diagram is shown and over every parameter's min–max
  (the editor and `reelgraph figure` both do). Give every parameter a check depends on a `min`
  and `max` that the figure is really valid for; if the range scan reports a combination, narrow
  the range or fix the figure. Physical constants that must not change get `fixed: true`.
- `param(value, unit, …)` values and ranges are literals (edits made in the editor are kept in `canvas.json` on top of
  the code — `check`, `figure` and `render` all use them — until they are baked into the code);
  anything computed goes in `derived`. `drag: 'A'` on an object says which parameter dragging it changes.
- `snapshots: { at: ['0 s', 'T/4', 'T/2'] }` makes the static export a strobe figure of those moments.
- Differential equations: `odes: { swing: ode({ init: { theta: 'theta0', omega: '0 rad/s' }, rates:
  { theta: 'omega', omega: '-g/L * sin(theta)' }, to: '5 s', events: { T: { when: 'omega', direction: 'down' } } }) }`.
  The states (`theta`, `omega`) are quantities that depend on `t`; an event is the time an expression
  crosses zero (`occurrence: n` for the n-th, `stop: true` to end there). Rates may read parameters,
  constant derived quantities, `t` and the states, not other time-dependent quantities. Units are checked
  (a rate is its state per second). Plot a solution over time with `plot({ fn: 'theta', var: 't', range })`.
  Never use a closed-form or small-angle formula in place of the equation unless the figure says it is
  an approximation. Every ODE figure gets an automatic check: solved again at a tenth of the tolerance,
  the drawing must not move by more than 0.01 mm.
- Fits: `fits: { damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma*t)',
  params: { A: '2 cm', gamma: '0.5 s^-1' } }) }`. The fitted parameters, `damp_chi2`, `damp_dof` and
  `damp_redchi2` become quantities. Draw the curve with `plot({ fit: 'damp' })`, residuals with
  `points({ …, residual: 'damp' })`, error bars with `points({ …, yerr: 'dx' })`. Write results with
  `{gamma in 1/s:u}` (value and uncertainty, e.g. 0.452(7)) and say how the uncertainty was obtained
  with `{damp:method}`. Never type fitted numbers into labels. A fit that does not converge or cannot
  determine its parameters is an error: change the model or the starting values (`starts: [...]`), do
  not hide it.
- Data plots: `frames: { p: frame({ box: [left, top, width, height] (mm), x: { range: ['1 Hz', '1e5 Hz'], log: true },
  y: { range: [0, '5 V'] } }) }` is a plot frame: data inside the box, `axes({ frame: 'p', x: { unit, title },
  y: { unit, ticks, minor, side: 'right', title } })` draws its box, ticks and labels (log axes put majors
  at powers of 10, write no `ticks` there). A second frame over the same box with `side: 'right'` is a twin
  axis. Data must lie inside the range: a row outside it, or ≤ 0 on a log axis, is an error naming the row;
  widen the range or check the data, never select rows (`where`) to hide it. Curves (`plot`) are cut at the box.
  Also: `legend({ at, entries: [{ of: 'curve', text: '…' }] })` (every entry an object that is drawn; the
  samples copy its style), `band({ data, x, lo, hi })` or `band({ var, fn: ['lower', 'upper'] })`,
  `bars({ data, x, y, width, yerr? })` (`stack: 'name'` piles bars of objects with that name in the order written;
  with `by`, `dodge: true` sets the groups side by side; `horizontal: true` lays bars, box plots and summaries along
  x, with `x` still the position column), `histogram({ data, column, bins: { from, to, width }, density? })`
  (every value must fall in a bin; y is a count, or 1/x with `density`), `heatmap({ fn: 'f(x, y)', range,
  colormap })` or `heatmap({ data, x, y, z, range })` (a regular grid; values outside `range` are an error),
  `colorbar({ of: 'map', box, ticks, title, format: '.1f' })` (numbers in the range's unit unless `unit` is
  given) and `contour({ fn, levels })` or `contour({ data, x, y, z, levels })` (a gridded table). Colour maps: `viridis`
  (default), `cividis`, `magma`, `plasma`, `inferno`, `coolwarm` (diverging, for values around 0), `gray`, `hot`,
  ColorBrewer `Greens`, `Blues`, `Reds`, `Oranges`, `Purples`, `Greys`, `YlOrRd`, `YlGnBu`, `BrBG`, `RdBu`, `PiYG`,
  `PuOr`, `PRGn`, `RdYlBu`; any with `_r` reversed; or `colormap: { colors: ['white', '#00aa00'] }` of your own.
  `steps: 8` makes discrete colours; `extend: 'max'` lets values beyond the range take the end colour (the colour bar
  shows a triangle). Heat maps: `labels: { format: '.2f' }` writes each cell's value; `missing: '#dddddd'` (with
  `step: [dx, dy]` for a data grid) paints cells that have no row instead of failing.
- Selecting and grouping rows: keep one table per file and select rather than split files.
  `where: { group: 'ctrl' }` (a text column: a name or a list) or `where: { week: ['-104 week', '0 week'] }`
  (a numeric column: inclusive bounds with units, null for none) on any object that reads data, and on `fit`.
  `points({ …, by: 'group', groups: ['ctrl', 'drug'], colors: { ctrl: 'blue', drug: 'red' } })` draws one series
  per group (also `dataLine` — a line per group, never joined across groups —, `band`, `bars`); every group in
  the data must be listed (select the others away with `where`). A legend entry `{ of: 'pts' }` lists all its
  groups, `{ of: 'pts', group: 'ctrl', text }` one. Box plots: `colors` and `fills` per group.
  `points({ …, colorBy: { column: 'c4', range: [0, 100], colormap } })` colours each marker by its value
  (outside the range is an error) and `colorbar({ of: 'pts', box })` shows the scale.
- Markers: `marker: 'circle' | 'square' | 'diamond' | 'triangle' | 'triangleDown' | 'star' | 'cross' | 'plus'`
  (filled shapes have equal areas at one size); `edge: 'black'` outlines them, `fill: 'none'` with an edge gives
  open markers. Axis titles take '\n' for a second line. `x: { hidden: true }` draws nothing of an axis (still a
  panel for letters). `legend({ …, title })` puts a heading on the first row; `columns: 3` or `direction: 'row'`
  (one row; `anchor: 'middle'` centres it on `at`) lay out many entries, `markerSize` enlarges tiny point samples. For bars, box plots, nodes and
  icons `width` is a size: their line width is `lineWidth`. `markers: { ctrl: 'circle', drug: 'triangle' }` with `by`
  gives each group its marker; `marker: 'rect'` with `markerAspect`; `legend({ …, background: 'white', border })`.
- More plot elements: `yerr: ['down', 'up']` (and `xerr`) for asymmetric error bars; stacked bars pile negative
  values downwards; `bars({ …, labels: {} })` writes each value (`position: 'inside'`), `hatch: '/'`;
  `histogram({ …, horizontal: true })`; `boxplot({ …, whiskerDash: '2 1' })`. Axes: `x: { reverse: true }` (log too);
  `ticks: [0, 0.42, 1]` or `[{ at: 0, text: 'Γ' }, …]`; `tickStart` with a step; a second scale on the other side,
  `axes({ frame, x: { side: 'top', scale: { fn: 'c / x' }, unit: 'nm' } })`; `dB`, `dBm`, `dBc` are numbers as
  written (no conversion to ratios); an axis whose range is in dB takes only dB columns (a `%` column there, or a dB
  column on a plain axis, is an error: 10 % would land at 0.1 dB). `pie({ at, r, data, column, by, groups, fills, labels: { show: 'percent' } })`,
  `pies({ frame, data, x, y, parts, fills, r | sizeBy })` for proportions at points. `survival({ frame, data, time,
  event, by, groups, colors })` draws Kaplan–Meier curves and runs the log-rank test (`{km:p}` in text).
  `letters({ …, adjust: 'holm' })` writes compact letters (groups sharing one do not differ); `groupText({ …, y,
  text: 'n = {n}' })` writes counts or means per group; `significance({ …, rotate: 90 })` turns long P values.
  `stats: { peak: { data, column, stat: 'max' } }` (also min, mean, median, sd, n, sum, argmax/argmin with `at`) makes
  a quantity for text and expressions: never type a maximum or a count by hand.
- Text, insets and letters: `<i>E. coli</i>` sets a run in italic (species and gene names), `<b>Ours</b>` in bold,
  `<color red>+3.2</color>` in a colour, `<u>…</u>` underlined, `<mark yellow>…</mark>` on a coloured background (tags
  must pair and nest; they carry across '\n'). ✗ ✘ ✕ ❌ ✔ ✅ ❄ 🔥 ⚙ ⚡ 🔒 🔓 ⋮ ► ⏵ ⏸ ☐ ☑ ☒ ⟶ ☺ ☹ ⓪ are drawn from outlines
  of their own (the fonts lack them) in the text colour; Roman numerals Ⅰ–Ⅻ are set as letters.
  `label({ …, background: 'white' })` puts a colour under the text (text on a line or an arrow).
  `label` and category names take '\n' for more lines; `label({ …, rotate: 90 })` turns text counter-clockwise.
  A label of several lines is centred on `at` vertically unless `baseline: 'top'` (first line's top at `at`) or
  `'bottom'` is given. `directLabels({ …, gap: 3 })` moves names away from the curve ends when they meet the box edge.
  Units take SI prefixes (`µM`, `nT`, `MW`, `fF`), `M` is mol/L, `sr` the steradian, and a unit may start with a power
  of ten for scaled columns (`'10^-10 A m^2'`).
  Tick numbers group thousands with `format: ','` on a plot axis (keeps the step's decimals) or a leading comma
  (`',.0f'` → 12,500), in placeholders too. Long category names: `x: { categories, rotate: 45 }` (each label ends
  at its tick; 90 reads upwards); `groups: [{ text: 'Treated', from: 'Low', to: 'High' }]` draws a bracket under
  those categories with the name below it. An inset is a frame inside another frame's box:
  `frame({ inset: { in: 'a', box: [0.6, 0.05, 0.35, 0.4] }, x, y })` (left, top, width, height as fractions of
  `a`'s box from its top left) or `imageFrame(img, { inset: { in: 'a', box: [0.6, 0.05, 0.3] } })` (height from
  the image); it needs empty room (it has no background). `panelLabels({ of, letters: ['a', 'b', 'f'] })` gives
  each panel its letter (for a figure whose other panels are elsewhere). `colorbar({ frame: 'g', of: 'map' })`
  without a box sits right of that frame (`gap` 2 mm, `barWidth` 3 mm, full height) and its cell makes room.
- Plot elements: `points({ …, xerr: 'col' })` horizontal error bars; `summary({ frame, data, column, by, groups, width,
  stat: 'mean-sd' | 'mean-sem' | 'mean-ci95' | 'median-iqr' })` marks over a strip plot (say which in the caption;
  `bars: true` with `fills` makes it a bar chart computed from the rows — never type means into a table);
  `band({ data, x, hi })` without `lo` is the area down to `base` (default 0); `span({ frame, x: [a, b] })` (or `y`)
  shades an interval over the whole box; `dataLine({ …, step: 'mid' | 'pre' | 'post' })` for binned data;
  `dataLine({ …, upto: '2 s * t / 1 s' })` draws the line only up to that x, so it grows in a video (x sorted). A `line` in a
  plot frame must stay inside the box (`clip: true` cuts a reference line to it). Legend `{ of: 'pts', with: 'line' }`
  draws the line under the marker; `directLabels` names data lines too (a `by` line: one name per group).
  Timelines: `events({ …, side: 'below' })`; `intervals` items take `row` (0, 1, … downwards, `rowGap` mm) and a name
  that does not fit goes to the right of its bar (`textAt`).
- Units and expressions: `%`, `‰`, `ppm`, `mrad`, `counts`, `yr`/`ka`/`Ma`/`Ga` (Julian year), `mAh`, `Wh`; units may be
  written with spaces as journals do ('mA cm^-2'). `degC` is an absolute temperature (20 °C = 293.15 K): fine as a
  value, a range, a column or axis unit, never inside a compound unit, and tick steps and error columns (differences)
  are written in K. `step(x)` (1/2 at 0), `if(c, a, b)`, `piecewise(c1, v1, …, else)`, `sinh`/`cosh`/`tanh` and inverses.
  A fitted value with its 95% confidence interval: `{k in unit:ci}` ('ci99', 'b' brackets, 'r' the range only,
  'v' the value at the interval's rounding): Student's t with the fit's degrees of freedom when the uncertainties are
  scaled by the residuals (no `sigma`), the normal quantile when `sigma` is given (as for bands). Without `sigma`,
  `<fit>_chi2` is the residual sum of squares and `<fit>_redchi2` the residual variance (they carry y's unit squared),
  not a χ². `{f:method}` writes how the uncertainties were obtained in English, `{f:method_zh}` in Chinese (also
  `{sig:method}` and `{sig:method_zh}` for a `significance` object; `method_en` is the same as `method`). `{k in µM:#u}` is the value with its uncertainty without the unit
  (for a table whose header has it). A quantity declared in `deg` or `%` prints in that unit (`{theta:.1f}` → 25.0°).
- Automatic checks also fail when an inset covers data of the frame it is in; colour warnings only compare series
  in the same plot area or legend.
- Formulas `$…$` are set in the text font by default (italic symbols, upright digits and `\mathrm{}`, Greek lower
  case italic, TeX spacing, `\frac` in text style and `\sqrt` with Arimo's radical, ≤ ≈ ∞ ⊕ ⊗ ⊙ ∀ ⇒ ‖·‖ ∼ ⊆ ∃ ∘ ∪ ⟨⟩ ↦
  ≜ ⌊⌋ and the like from Arimo, Noto Sans SC and Noto Sans Math, `\mathcal`/`\mathbb`/`\mathfrak` letters, `*`, `x_1^*`,
  `\hat`/`\tilde`/`\bar` (and `\widehat` etc. over one letter), `\sum`/`\prod`/`\int`, `\boldsymbol`/`\bm`, and
  `\left…\right` around a single line); `\left` around a fraction, `\Big`, `\mathtt`, wide accents over several
  letters and the like fall back to TeX; `style: { math: 'tex' }` always uses TeX. `brace({ from, to, side: 'left', text: 'dorsal' })` draws a curly (or `shape: 'bracket'`) brace beside a
  vertical or horizontal stretch with its text. `panelLabels({ of: ['timeline', 'axB'] })` may name a frame
  (a schematic or timeline panel needs no hidden axes for its letter).
  `vector({ …, textAt: 'left' | 'right' })` puts its text beside the shaft instead of beyond the tip.
- Tables: `table({ frame, at, header, rows, swatches })`: every cell is a template (`{x in V:#.2f}`: '#' prints the
  number without its unit, for a column whose header names it), numeric columns align on the decimal point, rules
  in the journal style; a typed number in a numeric column is an error. `groups: [{ text: 'Device A', columns: [2, 3] }]`
  adds a row above the header with a short rule under each group. Placeholder units may have spaces: `{J in mA cm^-2:.2f}`.
- Integrals: `integral(f, x, a, b)` in any expression (x is local to f); `integrals: { name: { data, x, y, times?, from?,
  to? } }` integrates tabulated curves exactly (straight lines through the rows), also the product of two curves.
- Repeated panels: `facets: { panel: { groups, cells, frame, vars, fits, objects, over } }` writes the panel once;
  each group gets frame `panel·g`, objects `key·g`, fits `key_g`; `[[name]]` fills in a var, `[[group]]`, `[[@key]]`;
  `over` patches one group's copy (the editor writes manual changes of a panel there; `over: { objects: { e: { g2: null } } }`
  leaves object e out of group g2's panel); `panelLabels({ of: ['Ax'] })`
  names every group's axes, a legend entry `{ of: 'pts', text: 'wave [[group]]' }` becomes one entry per group.
  A facet's `frame` may be a map (`{ projection, lon, lat }`, a group's own extent in `over.frame`); give
  `panelLabels` the frames (`['m·w', 'm·e']`). A plot frame without `x`/`y` ranges is an error naming the missing range.
- Maps: `frame({ cell, projection: { name: 'laea' | 'albers' | 'robinson' | 'mollweide' | 'equirectangular' }, lon: [w, e],
  lat: [s, n] })` (longitude/latitude in deg are the data coordinates); `geo({ frame, source: 'natural-earth:countries'
  (':50m'), select: ['KEN'] })` draws outlines (Natural Earth, public domain: credit it in the caption), or a choropleth
  with `data`, `key` (ISO code column), `value`, `range`, `colormap` — use an equal-area projection for that;
  `graticule({ frame, step: 30, labels: true })` (degree labels where the lines leave the map; crowded ones are
  thinned and noted), `mapScale({ frame, at: ['-9 deg', '44.5 deg'], length: '500 km' })` (true along the parallel
  through `at`; the check notes how much the scale changes over the map — say in the caption where it holds), and
  `{map:projection}` in any text writes frame `map`'s projection and parameters for the caption.
  Your own GeoJSON goes in `geodata: { name: json }`; see `map.ts` in https://github.com/tianyu487/reelgraph/tree/main/examples/figures .
- Gradients (schematics only): `rect({ …, fill: { gradient: ['#2166ac', '#b2182b'], space: 'object' } })`, or on a
  line/arrow's `stroke` with `from`/`to` points; points, bars, bands, heat maps refuse them (values go through a colour
  map). Colour maps: viridis, cividis, magma, coolwarm, gray, turbo; jet only with `acknowledge: 'rainbow'`.
- 3-D schematics: `scene3d({ origin, scale: '1 cm = 10 mm', view: 'isometric', parts: { name: { shape: 'box' |
  'cylinder' | 'cone' | 'disc', …, color, explode: [dx, dy, dz] } }, lines })` with `touch3d`, `apart3d`, `inside3d`
  checks (`apart3d(scene, parts, 'k >= 0.9')` checks only while exploded); see `explode.ts` in https://github.com/tianyu487/reelgraph/tree/main/examples/figures . In `isometric`, lengths along x, y and z are drawn at 0.8165 × the scale
  (+x to the lower left, +y to the lower right, z up); circles keep their true major axis. A cylinder's or cone's `at` is
  the centre of its start face, a disc's `at` its centre. `touch3d(scene, a, b, tolerance?)` tests the assembled state;
  `apart3d` tests that the parts do not overlap on the page. A line moves with a part's explode offset when it
  names it (`lines: { l: { points, part: 'name' } }`); `marks` are fixed points: write the offset into their coordinates. A box
  turns about any direction (`rotate: { axis: [1, 1, 0], angle: '30 deg' }`, or a list applied in order), a cylinder,
  cone or disc may point along `[x, y, z]`; a line with `layer: 'depth'` is hidden where a solid is in front of it.
  Solids must not intersect; a part cannot sit inside a hole yet, and there are no 3-D data plots.
  Ball-and-stick models: `{ shape: 'sphere', at, radius }` (a shaded disc with a highlight) and `{ shape: 'bond', from,
  to, radius }` between two spheres, surface to surface (the spheres take no `explode`).
- `arc({ …, r: '4 mm' })` (like a circle) is round on the page in any frame; an axis with `ticks: []` and a title sets
  the title just off the box. When an image or map does not fill its cell, the export suggests the page height that
  does, after laying the figure out again at that height (labels thinned differently can change it).
- Multi-panel figures: a grid `layout: { cols: [2, 1], rows: [1.6, 1], gap: [6, 5], cells: { a: [0, 0], b: [0, 1],
  c: [1, 0, 1, 2] } }` ([row, col] or [row, col, rows spanned, cols spanned]) and frames placed by `cell`
  instead of `box`: `frame({ cell: 'a', x: …, y: … })`, `imageFrame(img, { cell: 'b', region })`. The layout
  measures the tick labels, titles and panel letters around each panel and lines up the data areas: every
  axes box of a column has the same left and right edge, of a row the same top and bottom, and equal weights
  give equal boxes; a column holding only images is as wide as the images need at their rows' height, so
  they fill their cells. Place legends and labels in a panel's frame (`legend({ frame: 'a', at: [...] })`) so
  they move with it; anything on the page frame is not laid out. If the page is too small the error says how
  much room the labels need; if an image cannot fill its cell, the export suggests the page height that fits.
  `frame({ …, x: { same: 'a' } })` reuses another frame's axis; `axes({ …, x: { labels: false } })` hides the
  numbers and title of an inner panel; `panelLabels({ of: ['axA', 'axB', …] })` writes a, b, c (8 pt bold,
  Nature's rule; `format: '(a)'` or `'A'` for other journals), aligned by column and row. Do not place panel
  letters with `label`. (`panels({ box, rows, cols, gap })` still gives fixed boxes for hand placement.)
  Axis titles of a column (row) are put at one distance from their boxes, so they line up too.
- Naming curves: prefer `directLabels({ frame, entries: [{ of: 'fast', text: '…' }, …] })` to a legend when
  the curves end apart: each name sits just past its curve's end in the curve's colour; names that would
  collide are spread apart in order, with a thin leader line. Pointing at something:
  `callout({ frame, to: [x, y] or an anchor, text: '…' })` draws the note with an arrow; `dir: 'auto'` (default)
  takes the first of eight directions (and then longer arrows) where note and arrow cross no line or text drawn
  before it, so declare callouts after the curves and labels they must avoid. Give `dir: 'ne'` etc. to fix it.
- Schematics: flowcharts are `node({ at: [x, y] or after/before/below/above: 'other', gap, text: 'line 1\nline 2',
  shape: 'round' | 'rect' | 'ellipse' | 'pill' | 'circle' | 'trapezoid' | 'cylinder' | 'arrow' })` (sized to its text;
  anchors center, left, right, top, bottom, corners; `origin: 'bottomLeft'` puts that corner at `at`; with `after`
  etc. `align: 'top'` lines up tops and `step` sets the distance between centres instead of `gap`). `circle` is an
  operator node (⊕), `trapezoid` an encoder or decoder (`taper: 'right' | 'left' | 'up' | 'down'`, `narrow: 0.6`),
  `cylinder` a database, `arrow` a block arrow; `stack: 3` draws two copies behind it (N layers; write '×N' with a
  label at 'k.right + 2 mm'); `depth: 4` draws it as a block (a feature map or tensor, top and side behind).
  `connector({ from: 'a', to: 'b', route, arrow, text, dash })` joins outline to outline (an end may also be any
  object drawn before it — a label, rect, brace, table — or a plot frame's name; `from` and `to` the same box draw a
  loop on its `side`):
  `route` 'straight' (default; `shift: 1.2` moves it to the right of its direction, so a pair one each way with the
  same shift runs side by side), 'elbow' (level where the boxes share some height — `shift` moves that line the same
  way —, else turns twice, `via: 0.3` of the way; 'c.right' to 'd.right' loops out), 'corner' (one bend into
  the target's top or bottom), 'curve' (an S-curve out of the facing sides, or `bend: 5` mm for one bow), 'over' /
  'under' (a skip or residual connection out of the tops, `clearance` mm above every box in its way, into the other's
  top; a panel holding both ends is not in the way; `level: 'aux.top + 2 mm'` runs it at that height instead), 'auto' (square turns round every box drawn before it, `margin` mm
  off them (default 2), with as few bends as it can and a lane of its own beside earlier connectors: for crowded
  figures, instead of hand-written polylines). `to: ['e1', 'e2', 'e3']` fans out from one trunk, elbowed by
  default, splitting `via` of the way, towards where the targets all lie (or `from: [...]` fans in); entries may be
  anchors (`'tk.top2'`), but two entries one of which is an anchor (`to: ['b.left', 'a.center']`) are one point, not a
  fan: for two anchors write two connectors. `text` may have '\n', `textAt: 0.3` (of the length) and `textSide:
  'below'` place it.
  `polyline({ points, arrow: 'end' })` takes arrow heads. Any anchor can be moved: 'a.right + 2 mm' (out of that
  side; '- 2 mm' in), 'a.topRight + (1 mm, -2 mm)' (page mm, y down). A point can take its x from one anchor and its
  y from another: `['b.left', 'a.center']` (or mix an anchor with a coordinate: `['a.right', 30]`), so a line stays
  level with a box when the boxes move.
  `group({ members: ['enc', 'dec'], text: 'Vision encoder', textAt: 'topLeft', padding: 3, fill })` boxes other
  objects (groups too), drawn beneath them, gray dashed by default (`dash: false` solid); connectors reach it.
  `arrange({ items: ['a', 'b', 'c', 'd'], cols: 2, at, gap: [4, 3] })` is a grid (items row by row, columns as wide
  as their widest item, rows as tall as their tallest, centred on `at` or its `origin`; `align: 'left'` in the cells).
  `hull` has anchors on its outline (center, left, …, topLeft…) and connectors end on it. `key({ …, columns: 2 })`
  spreads the entries over columns; an entry's `dash: true` dashes its swatch.
  `arrange({ items: ['a', 'b', 'c'], at, origin: 'left', gap: 6 | step, dir: 'row' | 'column', align })` places
  nodes and icons evenly (they must not be placed otherwise) and has a box's anchors around them (`place: 'all'`
  puts the row's centre on `at`).
  `tokens({ at, items: ['[CLS]', 'The', { text: '[MASK]', fill: 'orange' }] })` or `tokens({ at, count: 6, text:
  'x_{#}', ellipsis: 4 })` draws a token row (`dir: 'column'`, `box: [w, h]`, `gap`, `fills`, `stack: 3` copies behind,
  `depth` blocks; anchors `c0`, `top0`, `bottom0`, `topLeft0`, `bottomRight0`, … per box: a `brace` from 'tk.bottomLeft1'
  to 'tk.bottomRight3' spans boxes 1–3). `matrix({ at, rows: ['1000', '1100'], colors: { 1: 'blue', 0: '#eeeeee' },
  cell: 3 })` draws a mask or grid of categories (`values` lists, `text: true`, `rowLabels`, `colLabels`, `depth`,
  `highlight: ['r1c2']`; anchors `r0c0`, …, `topLeft{j}`/`topRight{j}` along the top, `leftTop{i}`/`leftBottom{i}`, …).
  `brace({ …, upright: true })` writes a side brace's text level. `ellipse({ center, rx, ry, rotate })`; a circle's or
  ellipse's radius in mm is a page length in any frame. `sparkline({ at, size: [w, h], fn: 'exp(-3 * x) * sin(14 * x)' })`
  (x from 0 to 1; or `values`, `kind: 'bars' | 'area'`) is an illustrative signal or distribution — real data goes in a
  plot frame. `neurons({ at, sizes: [3, 5, 2], gap, step })` draws a fully connected network (anchors `l1n0`, …).
  `axes({ …, x: { ticks: [], title } })` draws an axis with a title and no numbers.
  `panel({ at, width, height, title: '<b>Stage 1</b>', headerFill })` is a stage's background (written before its
  contents; anchors `bodyTopLeft`, `bodyCenter`, … below the title, `padding` in). `expand({ from: 'roi', to: 'zoomed' })`
  joins a region's corners to the panel showing it enlarged (gray dashed). `key({ at, entries: [{ swatch: 'box' |
  'circle' | 'line' | 'dash' | 'arrow', fill, text }] })` is a legend for a schematic. `scatter({ points, marker, size })`
  an illustrative point cloud, `hull({ of: names | points: [...], padding })` a rounded outline round a cluster (drawn
  beneath). `graph({ nodes: { a: [x, y], … }, edges: [['a', 'b']], directed, r })` and `molecule({ atoms: { C1: { at, el:
  'C' } }, bonds: [['C1', 'O1', 2]], labels })` (CPK colours, covalent radii) draw networks and ball-and-stick molecules.
  `matrix({ values, colormap: 'viridis', range: [0, 1] })` colours numbers through a colour map; `origin` takes the
  nine points. `arrange({ …, place: 'all' })` centres the whole row on `at` and may mix nodes with labels, matrices,
  tokens and sparklines (a formula: `$W$ =`, a matrix, `$x$`). Text to a width: `label({ …, maxWidth: 30 })` breaks
  lines at spaces (`fit: 'shrink'` sets it smaller instead, not below 5 pt); `node({ width: 30, wrap: true })`.
  `repeat({ of, count: 8, around: [x, y], angle: '45 deg' })` turns copies about a point (anchors `name_k`).
  A fill `{ gradient: ['#ffffff', 'blue'], space: 'object', shape: 'radial' }` shades from the centre out.
  Also: sparkline anchors `peak`, `trough`, `start`, `end`, `at0`…`at10`, `bar{k}`; brace `start`/`end`; group
  `padding: [top, right, bottom, left]`; connector `loopSize`, `shift` on 'corner', `fan: true` (two anchors as a fan).
  A schematic repeated per panel (the same block for each stage) is a `facets` entry whose frame has x and y ranges:
  objects name each other with `[[@key]]` (`connector({ from: '[[@a]]', to: '[[@b]]' })`), text varies with `vars`.
  Chain nodes with `after` or `arrange` rather than typing coordinates (`after`/`below` may follow a node, icon, group,
  tokens, matrix, rect, panel, circle, ellipse, sparkline, neurons, scatter, graph or molecule). `panelLabels({ of: ['p1',
  'p2'] })` also names schematic `panel`, `group` or `rect` objects. A side anchor sets how an elbow leaves it ('a.right'
  goes right first, turning at `via`); a connector of no length is an error; arrow heads take the line's `opacity`.
  A token column skips with ⋮. `rect({ rotate: '45 deg' })` needs the unit (a bare number is refused: it would be radians).
  Connector text with `textSide` moves out on that side until it clears a slanted or curved route; `route: 'over'` in a
  panel's frame steps over the boxes in that panel only. `expand` joins facing corners, or the outer tangents when those
  would cut a box (and is tangent to a circle). Timelines go in a frame whose x is time (`x: { range: ['0 week', '24 week'] }`;
  units `s`, `min`, `h`, `d`, `week`, no months or years): `intervals({ frame, items: [{ from, to, text, fill }] })`
  draws periods (text inside when it fits), `events({ frame, items: [{ at, text }] })` marks moments (labels that
  would overlap go up a row). A time outside the axis is an error.
- Icons (mice, organs, lab equipment, cells) come from Bioicons: `npx reelgraph icons search mouse`, then
  `npx reelgraph icons add Mouse --author Ben-Murrell` saves `icons/mouse.svg`, records its licence, author,
  source and the inked area (`crop`) in `icons/icons.json`, and prints the declaration:
  `import mouseSvg from './icons/mouse.svg?raw'`, `icons: { mouse: svgIcon(mouseSvg, { title, license, author,
  source, crop }) }`. Draw it with `icon({ icon: 'mouse', at: [x, y], origin: 'bottomLeft', width: 20, text: 'name' })`
  (or `after: 'other', gap, align: 'bottom'` to chain; `text` goes under it). `connector` joins icons like nodes.
  Built-in line icons need no declaration or credit: `icon({ icon: 'database', stroke: 'blue', … })` with database,
  document, image, text, chat, user, users, robot, model, layers, network, brain, gear, search, lightbulb, globe, cloud,
  server, chart, code, camera, video, audio, microphone, table, folder, check, cross, warning, star, snowflake, fire,
  lock, filter, clock, tag, link, eye, play, target, tool, web, phone, car, arm, molecule, dna; `fill: '#9ec5fe'` paints
  their closed shapes (a solid, clip-art look).
  Never draw an icon yourself, copy SVG from elsewhere, or change `license`/`author`: they are what the credit says.
  An icon with text, bitmaps or filters is refused (choose another). CC BY, MIT and BSD icons need a credit:
  put the line `reelgraph figure` suggests in the paper's figure caption, not inside the figure (`{icons:credit}`
  writes it, for a caption kept with the figure); prefer CC0.
- Fit confidence band: `band({ fit: 'damp', level: 0.95 })` (Student t with the fit's degrees of
  freedom when no σ column was given, the normal quantile when it was) or `sigma: 1` (±1σ).
  Say in the figure or caption which one it is.
- Box plots: text columns hold group names (`columns: { group: 'text', v: 'mg' }`);
  `boxplot({ data, column: 'v', by: 'group', groups: ['ctrl', 'drug'], width: 0.5 })` with
  `axes({ x: { categories: ['对照', '处理'] } })` on x range [0.5, n + 0.5]. Quartiles are numpy's
  default (linear), whiskers Tukey's 1.5 IQR (`whisker: 'range'` for min–max); every group must be listed.
- Significance between groups: `significance({ frame, data, column, by, groups, pairs: [['ctrl', 'low'], …],
  test: 'welch' | 'student' | 'paired' or 'wilcoxon' (signed-rank; both with `paired: 'subject'`) | 'mannwhitney', adjust: 'holm' | 'bonferroni' |
  'bh' | 'none' (required for more than one pair), show: 'p' | 'stars' })` runs the tests on the same rows the
  box plot or points show and draws brackets above the data, stacked, inside the box; if there is no room the
  error says what y maximum would fit. Exact P values ('P = 0.013', 'P < 0.001') are the default, as Nature asks.
  Never type P values or stars by hand. Say the method in the figure or caption with `{sig:method}`
  ('two-sided Welch's t-test, Holm correction'; `{sig:method_zh}` in Chinese); `{sig:p1}`… give the (adjusted) P values in the order of `pairs`.
  When the test cannot run here (a mixed model, a post-hoc test from R), read its P values from a table:
  `p: { data: 'pv', a: 'group1', b: 'group2', p: 'p' }` (a CSV exported by that program, one row per pair drawn)
  with `method: '线性混合模型（R lme4），Tukey 校正'`, instead of `test`. Never copy P values into code or the CSV by hand.
  Box plot with every value drawn as `points`: give the box plot `outliers: false`, or each outlier appears twice.
- Broken axes: `y: { range: [0, 100], breaks: [[15, 80]] }` (linear axes only). A data value inside
  a break is an error; bars and lines crossing it are cut at both edges of the gap.
- Images (micrographs, photographs, renderings): `import cellsTif from './images/cells.tif?inline'` (PNG, JPEG
  or TIFF, 8/16-bit or float; TIFF stacks with `page`), `images: { cells: image(cellsTif, { pixelSize: '0.2 um',
  source: '…' }) }` (an ImageJ calibration in the file must agree), and a frame for each panel:
  `frames: { a: imageFrame(cells, { at: [x, y], width: 56 }) }` (mm; the height follows the image; `region:
  ['120 um', '60 um', '174 um', '100.5 um']` shows a part). In that frame coordinates are µm from the image's
  top left (pixels without pixelSize), so labels and arrows sit on the right pixels. `picture({ frame: 'a',
  image: 'cells', range: [lo, hi] })` draws it; for fluorescence `channels: [{ image: 'dapi', color: 'blue',
  range: [100, 2600] }, { image: 'actin', color: 'green', range: [100, 1900] }]` (pure colours, added; display
  ranges are linear, in stored values, the same for the whole image: never adjust one region). `scaleBar({ frame:
  'a', length: '20 um' })` is exactly that long and labelled as written; `zoom({ frame: 'a', to: ['b', 'c'] })`
  outlines the region shown by frames b and c and joins it to them. `panelLabels` takes pictures too. Export
  audits: below 300 pixels per inch, and text whose contrast with the pixels under it is below 3:1, are reported.
- Special functions in expressions: `ellipk(m)`, `ellipe(m)` (parameter m = k²), `besselj0`, `besselj1`,
  `fresnelc`, `fresnels`.
- In a video, a diagram layer shows diagram time `t = from + speed × frame / fps`:
  `layer('osc', { ...box, time: { from: 0, speed: 0.5 } })` (speed 0.5 = half speed; default
  from the diagram's `at`, speed 1). Parameters can be animated with the layer's keyframes, in
  each parameter's own unit: `keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.03 }, ease: 'outCubic' } }`.
  Keyframed values must stay inside the parameter's min–max (outside is an error). The layer's time must stay inside
  what the diagram can draw (an ODE's `to`, the axis ranges): the check tries every moment, and `render` stops on a
  frame that cannot be drawn. A diagram layer paints its whole page (white by default): to stack diagram layers (a
  figure that builds up), give the upper ones `style: { background: 'transparent' }`. To mark the current state on a
  curve, draw it from the model: a `points`-like dot is `circle({ center: 'stem.end', r: '1 mm' })` on the page at the
  end of a `line` in the plot frame from `['t', 0]` to `['t', 'theta']`, or a vertical `line` at `t`.
  `$…$` formulas work inside diagrams only, not in `text(...)` assets.
- After you change code, the project check (`npx reelgraph check`) runs every diagram's checks at its
  static time, over every parameter range and over the time each layer shows it (with its speed and
  keyframes). It reports failures with the parameter values or the time; fix the ranges or the figure.
- `preset: 'nature-single'` (also `nature-1.5`, `nature-double`, `science-1/2` (Science's 2025 guide),
  `science-legacy-1/2/3`, `cell-single/1.5/double`, `elsevier-single/1.5/double`, `ieee-single/double`) checks
  width, height, text sizes, the number of sizes, line widths and panel letters on export. Conference presets
  (`neurips`, `icml-single/double`, `cvpr-single/double` (also ICCV), `acl-single/double` (EMNLP, NAACL),
  `aaai-single/double`, `acm-single/double` (sigconf: KDD, SIGIR, WWW, CHI)) check width and height against the author
  kit; none of them sets figure text sizes (`check` suggests where text is under 5 pt).
  `panelLabels({ of, format: '(a)', titles: ['Pretraining', 'Fine-tuning'] })` writes a title after each letter. Panel letters
  follow the journal: Nature `a` 8 pt bold (the default); Science `format: 'A', size: 10`; Cell `format: 'A'`.
- Every figure also gets two automatic audits. Text collisions are a check (`自动的文字碰撞检查`): text
  crossed by another object's lines, overlapping other text, or leaving the page fails. Move the text or
  use a plot frame; `overlap: true` on an object exempts it only where text on a line is intended. It runs
  over the parameter ranges and the time a layer shows too. Lines drawn before an opaque filled shape
  (rectangle, rounded box, ellipse) are hidden under it and do not count; text that a shape or an arrow head
  drawn after it covers in part fails too.
  Connections are checked too: a connector or arrow running along the outline of a box in a like colour,
  where it cannot be seen (`自动的连线贴边检查`, also over the ranges and time), and a `line` fixed to
  something at one end whose arrow stops 0.3–3 mm short of a shape or line (`自动的箭头悬空检查`, at the
  figure's own values). Use `connector` between objects, or end the line on
  the edge. A group whose box overlaps another group, a box or a plot without holding it fails (`自动的分组重叠检查`);
  a connection running through the middle of a box it does not join, an arrow tip inside a shape, two boxes drawn
  over each other and text under 5 pt are suggestions. A key written twice in one object literal (`objects: { c1: …, c1: … }`, easy to do in generated
  code) fails `check`: JavaScript silently keeps only the last one.
  Colour is a suggestion (`（建议）` warnings): text contrast below 4.5:1, and data series that differ only
  by colour but look alike in grayscale or for red–green colour-blind readers (give one a dash or marker).
- Figure text is Arimo (Arial's metrics) with Noto Sans SC for Chinese; the PDF embeds both and keeps text as text.
  `style: { family: 'serif' }` (or `family: 'serif'` on one object) sets text in Source Serif 4 (formulas in TeX),
  `'carlito'` in Carlito (Calibri's widths, PowerPoint's default), `'sourcesans'` in Source Sans 3 (Myriad's sibling,
  Illustrator's default); those two set formulas in their own italic. A node of a given `width` must keep its text 0.4 mm
  off the outline (else `check` fails: it would look like overflow).
- Method figures should not all look alike: start from a look that suits the field, `look('latex' | 'office' | 'bold' |
  'blocks' | 'bands' | 'mono' | 'sketch' | 'plain')` from 'reelgraph/diagram' (`style: L.style`, fills from `L.palette`);
  `style.defaults: { node: { lineWidth: 1 }, connector: { width: 1.2 } }` sets defaults per object type.
  A picture in a pipeline (an input photo, a video frame, a rendering): `images: { cat: image(catPng) }` and
  `node({ …, image: 'cat', width: 18 })` (cut to the box when `height` is given too; `text` optional, over it). Until
  the real picture is there, `node({ …, placeholder: 'photo' | 'video' | 'render', width })` (grey, `check` reminds).
  `stages({ edges: [0, 60, 120, 174], fills, texts: ['encoder', 'decoder', 'head'] })` draws tinted stage bands behind
  everything, named in bold at their foot, instead of dashed group frames. `check` suggests (`（建议）`) where a figure
  looks machine-made: a credit or link inside it, many explanatory phrases, more than two dashed group frames, text all
  of one small size.
- `npx reelgraph values <id> [--at s] [--out file.json]` writes a diagram's quantities (SI and shown unit) as
  JSON, so an outside program (a Manim scene) uses exactly the same numbers. Import its rendered MP4 with `video()`.
- Give every figure an `alt` text describing what it shows.
- The skill `reelgraph-figure` (`.claude/skills/`, `.agents/skills/`) is the workflow for figures: plan
  from the claim, pick the journal preset, read check messages, export. Use it for any figure work.

## Baking the canvas layer into code (only when asked)

Run `npm run bake` (add `-- --dry-run` to preview). It rewrites `video.tsx` in place with
the user's manual edits, empties `canvas.json` of everything it could write, and
guarantees the video itself does not change. Do not do this by hand, and do not run it unless
the user asks: the canvas layer is meant to stay.

Bake can only write into structure that is spelled out inside `defineVideo({...})`: object
literals and direct `scene(...)`, `layer(...)`, `track(...)`, `text(...)` etc. calls. Scenes or
layers produced by loops, spreads or your own helper functions cannot be baked and their edits
stay in `canvas.json`. Prefer writing scenes and layers out literally for that reason; use
loops for data inside components instead.

Subtitle lines are stored by start time (milliseconds), keyframes by frame number. If you
regenerate either, keep the times of existing entries where the content is the same, so the
user's corrections stay attached to them.

## Checking your work

After every change, run the same check the editor's AI panel runs, and fix what it reports
until it passes (exit code 0):

```bash
npx reelgraph check   # loads video.tsx like the editor, draws every scene, runs every diagram check
```

Always run the type check too: `check` does not read types, and a misspelt option (`markr`, `colour`) is only
caught there.

```bash
npm run typecheck
```

Then, as needed:

```bash
npm run render     # writes out/video.mp4 and out/video.srt
npx reelgraph figure --strict   # if the project has diagrams: exports them, fails on any check
npx reelgraph figure fig --draft --format png   # while fixing: draws what can be drawn as fig-draft.png
```

The editor (`npm run dev`) reloads by itself when you save `video.tsx`.

An opaque shape (`rect` and the like with a `fill`) drawn after data and over its points, curves or bars fails the check: write it before the data, or add `overlap: true` when it is meant. A derived angle made from angles by sums and scaling (`theta / 2`) is shown in their unit (12.50°); `sin(theta)`, ratios and sums of angles in different units stay plain numbers (write `{x in deg}`). A shape with opacity 0.8 or more counts as opaque, and so does a `span` (write it before the data). `rect` takes `center` and `size: [w, h]`; `circle` takes `center` and `r`.

Inside an expression a compound unit is written with `/` and `^` only: `'8.314 J/mol/K'` or `'8.314 J mol^-1 K^-1'`, not `J/(mol K)`. `render` and `still` refuse a film that `check` rejects for its structure (a scene of 0 frames, a scene missing from or listed twice in `sequence`, fps 0).

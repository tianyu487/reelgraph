---
name: reelgraph-figure
description: Make or fix a scientific figure (paper figure, schematic, data plot, fit, multi-panel figure, journal-sized export) or a figure inside a video in a ReelGraph project. Use it whenever the folder has video.tsx and the user asks for a figure, plot, diagram, chart, panel, physics sketch, fit, error bars, "Nature/Science/Cell style", column width, font sizes, colour-blind safety, or an export to SVG/PDF/PNG, even when they don't say "diagram". Also use it when `npx reelgraph check` reports a diagram problem, and when Manim or other outside animation must show the same numbers as a ReelGraph figure.
---

# ReelGraph figures

A ReelGraph figure is a `diagram({...})` from `reelgraph/diagram`: data with units, checks and a
journal preset, not drawing code. The engine checks units, geometry, physics conditions, text
collisions and journal rules every time it draws, over the whole parameter range and the whole time
the figure is shown. That is why the figure must be built with it and not with matplotlib, your own
SVG or a React component: those would look the same and check nothing. In science a figure that is
slightly wrong is wrong, so every number in it has to come from the model, the data or a fit.

`AGENTS.md` in the project is the API manual (objects, frames, data, fits, ODEs, plot frames,
panels). Read it first. This skill is the workflow around it.

## Workflow

1. **Write the figure contract before any code.** One sentence with a verb saying what the figure
   shows ("damping grows with viscosity", not "damping results"), the target journal and column,
   and one line per panel saying the question it answers. A panel whose removal would not weaken
   the claim does not belong. Details and a template: `references/figure-contract.md`.
2. **Pick the preset from the journal and width** (table in `references/journal-rules.md`) and set
   `size` to its width. Height is yours to choose under the journal's maximum.
3. **Bring the data in as files.** `csv(raw, { columns: { … units … }, source })`. Never type
   measured values or fitted results into code or labels; write `{gamma in 1/s:u}` and the fit fills
   it in. If there is no real data and the user wants an illustration, write that in `source` and in
   the figure.
4. **Build it**: a `layout` grid with frames placed by `cell` for any figure of more than one panel
   (it lines up the axes boxes and images for you), plot frames for data, `axes`,
   `directLabels` (curves named at their ends; better than a legend when they end apart) or `legend`,
   `callout` for arrows to features, `where`/`by` to select rows and draw one series per group from a single table (never split a CSV by hand),
   `significance` for P values between groups (computed from the
   data, or read with `p` from the table another program exported, with `method`; never typed), `node` + `connector` for flowcharts (for a paper's method overview or intro teaser read
   `references/main-figures.md` first) and `intervals` + `events` on a time
   frame for experimental timelines, `icon` for drawings of animals, organs and equipment (added from
   Bioicons with `npx reelgraph icons add`, credited in the paper's caption, never inside the figure; never drawn by hand), `panelLabels` (never panel letters with `label`; `letters` when panels are skipped), `<i>…</i>` for species names, `format: ','` for thousands, axis `rotate`/`groups` for long or grouped categories, `inset` frames for a plot or photo inside a panel, `colorbar({ frame, of })` beside a heat map. Use `xerr`, `summary` (state the statistic), `span`, `step` lines, legend `with`, units as journals write them (`mA cm^-2`, `%`, `degC` for absolute temperatures only) and `{k:ci}` for confidence intervals rather than typing numbers. Repeated panels: one `facet`, not a TypeScript loop. Tables of values: `table` with placeholders. Bar charts of group means: `summary` with `bars: true` (computed from the rows); stacked, dodged and horizontal bars with `stack`, `dodge`, `horizontal`; legends in rows or columns (`direction: 'row'`, `columns`). Derived integrals: `integral(…)` or `integrals`; maxima, minima, means and counts: `stats` (never typed by hand). Survival: `survival` (Kaplan–Meier with the log-rank `{id:p}`); compact letters: `letters`; per-group n: `groupText`; proportions: `pie`, or `pies` at map or plot points; heat-map cell values: `labels`. Maps: a map frame with `geo` (Natural Earth, credited) and an equal-area projection for choropleths; `graticule` with `labels`, `mapScale` (say in the caption where the scale holds) and `{map:projection}` in the caption. Instrument drawings: `scene3d` with its checks, never hand-drawn 3-D. Gradients only on schematic shapes. Write objects out; use `repeat`
   instead of loops. Add `checks` for every physical assumption the drawing makes.
5. **Run the check and read every line**: `npx reelgraph check` (add `--json` to parse it). Fix
   what fails by changing the figure or the parameter ranges, never by deleting a check, setting
   `overlap: true` on something that really collides, or narrowing a range so the failure is out of
   sight. How to read each kind of message: `references/fixing-checks.md`.
6. **Export**: `npx reelgraph figure <id> --strict` writes SVG and PDF to `figures/` and refuses to
   write when a check fails. The PDF keeps text as text with Arimo (metrically identical to Arial)
   embedded, which is what Nature, Science and Cell ask for. `--format png --dpi 600` for a preview.
7. **Look at the result** before saying it is done: open the PNG, check the panels read in order,
   the hero panel is the most visible, nothing is cramped. The check cannot judge clarity; you can.
8. **Tell the user** what the figure shows, which preset it meets, and anything that is a
   suggestion rather than a failure (colour and contrast notes), plus the caption facts the figure
   cannot carry itself (n, error definition, test) if they are not known yet.

## Rules that matter most

- **Units everywhere.** `'2 cm'`, `'30 deg'`. A bare number is an error except 0. On the page,
  lengths are mm and text sizes are pt.
- **One look per data series.** Data that differ only by colour fail the colour audit's grayscale
  and colour-blind screens; give the second series a dash or a different marker.
- **Text sizes are few and journal-sized.** Nature 5–7 pt; Science 6–9 pt, at most 3 sizes; Cell
  6–8 pt. Panel letters are separate: Nature `a` 8 pt bold, Science `A` 10 pt bold, Cell `A` bold.
- **Colours** from the built-in palette (`blue`, `orange`, `green`, `red`, `purple`, `sky`,
  `yellow`, `gray`, `black`: Okabe–Ito). Never red against green as the only difference. Colour
  maps: `viridis`/`cividis`/`magma` for magnitudes, `coolwarm` only for values around a centre.
- **Images**: micrographs and photos go in with `picture` (never as a background `<image>` of your
  own): pixel size from the acquisition, a `scaleBar`, linear display ranges for the whole image, and
  `zoom` for magnified regions. Never crop or adjust one area differently from the rest.
- **No rainbow, no 3D effects, no shadows, no chart junk.** Science also asks for no minor ticks
  and no grid lines.
- **`alt`** on every figure: what it shows, in a sentence.
- **English by default.** Labels, titles, legends, captions, subtitles and text assets are in English
  unless the user asks for another language. `{fit:method}` and `{sig:method}` write English; `method_zh` writes Chinese.

## Video

A diagram is also an asset in the video: `layer('fig', box)`, with `time: { from, speed }` and
parameter keyframes (see AGENTS.md). The same checks run over the time the layer shows it. When an
animation needs Manim (camera moves, LaTeX morphs, 3D scenes), keep ReelGraph as the source of the
numbers and import Manim's MP4 as a video layer: `references/manim.md`.

## References

- `references/figure-contract.md` — claim-first planning, panel roles, caption checklist (read for
  any new figure with more than one panel, or when the user gives data without a claim).
- `references/journal-rules.md` — sizes, fonts, panel letters, line widths per journal, with the
  official sources and which preset checks what.
- `references/fixing-checks.md` — every kind of check message and how to fix it properly.
- `references/manim.md` — Manim clips that share ReelGraph's numbers.
- `references/main-figures.md` — method overviews, pipelines and intro teasers (layout, size,
  colour, element recipes, a review list) — start every method figure from a look (`look('latex')`, …) that
  fits its field, not the default style; `references/main-figure-examples.md` has checked code.

Parts of the planning and audit guidance are adapted from nature-figure (Apache-2.0) and
scientific-visualization (MIT); see `NOTICE.md`.

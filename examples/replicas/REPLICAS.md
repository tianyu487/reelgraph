# Ten journal figures redrawn with ReelGraph

Ten figures from Nature and Science papers (2024–2025, all CC BY 4.0), one per field, were redrawn
panel by panel to find what ReelGraph cannot do yet. Only the design is copied: every number is
synthetic (`data/make.py`, fixed seeds), the micrographs are noise textures, and the curves of the
physics panels are made-up functions. Export them with `npm run figures` (or `npx reelgraph figure`).

| file | original | field | panels redrawn | how close |
|---|---|---|---|---|
| `r01_vaccine.ts` | Nature 2025, herpes zoster vaccination and dementia, Fig. 1 | medicine (regression discontinuity) | a–f | very close; only the CI text missing |
| `r02_solar.ts` | Nature 2025, triple-junction solar cells, Fig. 2 | materials / energy | a–f of a–j | close; parameter table and EQE gain number missing (inset photo done) |
| `r03_hydrogen.ts` | Nature 2025, Standard Model test with atomic hydrogen, Fig. 3 | atomic physics | a–d | very close |
| `r04_blackhole.ts` | Nature 2025, black hole at cosmic dawn, Fig. 2 | astronomy | a, b | close; step spectrum missing |
| `r05_arabia.ts` | Nature 2025, humid phases in Arabia over 8 Myr, Fig. 1 | palaeoclimate | a–c, f, g (no d, e) | partial; x error bars and twin axis missing (‰, italic names, letters f, g, 8,000 done) |
| `r06_insects.ts` | Nature 2025, thermal tolerance of tropical insects, Fig. 3 | ecology | a, b of a–h | partial; map silhouettes missing (density insets, colour by group done) |
| `r07_myelin.ts` | Science 2025, myelin sheaths remodel, Fig. 2 | neuroscience / cell biology | A–D of A–H | close; mean ± SD bars, side braces, letter for the timeline missing |
| `r08_training.ts` | Nature 2025, DeepSeek-R1, Fig. 1 | computer science / ML | a, b | very close |
| `r09_gendergap.ts` | Nature 2025, maths gender gap in first grade, Fig. 1 | social science | a–c | close (45° category labels, school-type brackets and 20,000 done) |
| `r10_iodine.ts` | Nature 2025, aqueous iodine batteries, Fig. 3 | electrochemistry | a–c, e–i (no d) | close; jet colour map missing (colour bar beside i, letters e–i done) |

What carried over without trouble: the grid layout (aligned boxes, measured margins, letters),
stacked panels on a shared axis, twin and broken axes, fits drawn from the data with value(uncertainty),
bands, error bars, images with scale bars and magnified regions, P values computed from the data,
timelines and the geological time scale as `intervals`, heat maps from functions.

## Bugs found (fixed with this work)

- **Blank export when the layout ran out of room.** If the room problem only showed after measuring,
  `reelgraph figure` wrote an empty SVG/PNG and `reelgraph check` passed. Now the error is reported
  (only the layout error, not the frames that follow from it).
- **`width` read as a line width.** `node({ width: 52 })` drew a 52 pt outline; a box plot's
  `width: 0.5` (data units) set a 0.5 pt line by coincidence; a width with a unit would have been NaN.
  For bars, box plots, nodes and icons `width` is now their size and `lineWidth` their line width.

## Gaps, by how many replicas hit them

**Fixed since (the replicas now use them)**
- Row selection `where` (objects and fits), one series per group `by` (points, lines, bands, bars) with
  `groups` and `colors`, box plots coloured per group (`colors`, `fills`), points coloured by value
  (`colorBy`, with `colorbar({ of })`): r01 now reads 6 tables instead of 12, r02 one instead of three,
  r06 two instead of ten, and r09 has its dumbbell lines.
- Open markers (`edge`, `fill: 'none'`), triangle, diamond and star markers of equal area, legend titles
  and error-bar samples, two-line axis titles (`\n`), hidden axes (`hidden: true`).

**Still open: legends** — combined entries (a line with markers).

**Text (r01 r04 r05 r07 r09 r10)**
- ~~No italic in plain text~~ (done: `<i>…</i>`); `$…$` still switches to the TeX serif instead of the sans italic.
- ~~No thousands separators, no ‰~~ (done: `format: ','`; ‰ from the next font file).
- ~~No rotated tick labels, no group brackets~~ (done: axis `rotate`, `groups`); no side braces.

**Layout (r02 r05 r06 r07 r09 r10)**
- ~~No insets~~ (done: `inset` frames).
- ~~Panel letters cannot skip~~ (done: `letters`); a timeline gets its letter through a plot frame with hidden axes.
- Page objects are outside the layout (colour bars beside a frame are in it now); repeated panels need a TypeScript helper
  (which the editor cannot write back into): a panel template / facet is missing.

**Statistics and numbers (r01 r02 r05 r07)**
- No confidence-interval text format (only value(uncertainty)); no integrals of curves; no mean ± SD
  summary marks over a strip plot; no horizontal error bars; no area under a line without a zero column.

**Units and expressions (r01 r02 r03 r05 r06 r10)**
- Units written with a space ("mA cm^-2") are refused; no %, ‰, mrad, ka/Ma, °C (affine).
- No step function, conditional expression or tanh.

**Not attempted** — tables inside figures, maps, gradient fills, a rainbow colour map (deliberately absent).

The working notes with every item (G1–G56, per replica) are in `GAPS.md`.

# Ten journal figures redrawn with ReelGraph

Ten figures from Nature and Science papers (2024–2025, all CC BY 4.0), one per field, were redrawn
panel by panel to find what ReelGraph cannot do yet. Only the design is copied: every number is
synthetic (`data/make.py`, fixed seeds), the micrographs are noise textures, and the curves of the
physics panels are made-up functions. Export them with `npm run figures` (or `npx reelgraph figure`).

| file | original | field | panels redrawn | how close |
|---|---|---|---|---|
| `r01_vaccine.ts` | Nature 2025, herpes zoster vaccination and dementia, Fig. 1 | medicine (regression discontinuity) | a–f | very close (CI text done: `{J:ci…}`) |
| `r02_solar.ts` | Nature 2025, triple-junction solar cells, Fig. 2 | materials / energy | a–f of a–j | close (inset photo, parameter table, EQE gain computed) |
| `r03_hydrogen.ts` | Nature 2025, Standard Model test with atomic hydrogen, Fig. 3 | atomic physics | a–d | very close |
| `r04_blackhole.ts` | Nature 2025, black hole at cosmic dawn, Fig. 2 | astronomy | a, b | close (step spectrum and shaded windows done) |
| `r05_arabia.ts` | Nature 2025, humid phases in Arabia over 8 Myr, Fig. 1 | palaeoclimate | a–c, f, g (no d, e) | close (twin axis, x error bars, ‰, italic names, letters f, g, 8,000 done) |
| `r06_insects.ts` | Nature 2025, thermal tolerance of tropical insects, Fig. 3 | ecology | a, b of a–h | close (density insets, colour by group, Peru and Kenya outlines from Natural Earth) |
| `r07_myelin.ts` | Science 2025, myelin sheaths remodel, Fig. 2 | neuroscience / cell biology | A–D of A–H | close (median/IQR marks, timeline with its letter A; braces available) |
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

**Legends** — ~~combined entries~~ (done: `with`).

**Text (r01 r04 r05 r07 r09 r10)**
- ~~No italic in plain text, formulas in the TeX serif~~ (done: `<i>…</i>`; `$…$` in Arimo italic by default).
- ~~No thousands separators, no ‰~~ (done: `format: ','`; ‰ from the next font file).
- ~~No rotated tick labels, no group brackets~~ (done: axis `rotate`, `groups`); side braces done (`brace`).

**Layout (r02 r05 r06 r07 r09 r10)**
- ~~No insets~~ (done: `inset` frames).
- ~~Panel letters cannot skip~~ (done: `letters`); a timeline gets its letter through a plot frame with hidden axes.
- ~~Repeated panels need a TypeScript helper~~ (done: `facets`); page objects still need a frame in a cell, which can
  now carry its panel letter itself.

**Statistics and numbers (r01 r02 r05 r07)**
- ~~CI text, summary marks, horizontal error bars, area under a line, integrals~~ (done).

**Units and expressions (r01 r02 r03 r05 r06 r10)**
- ~~Units with spaces, %, ‰, mrad, ka/Ma, °C~~ (done; °C as an absolute temperature only).
- ~~Step function, conditional expressions, tanh~~ (done).

**Since added** — maps (`geo`), gradient fills for schematics, turbo/jet (jet only knowingly), 3-D exploded views (`scene3d`).

The working notes with every item (G1–G59, per replica) are in `GAPS.md`.

# Round 2: ten more figures (r11–r20)

Chosen for the panel types round 1 barely touched and the census shows are common (bars and distributions,
micrograph grids and blots, clustered heat maps, embeddings, traces, timelines, data on maps), across fields; three
are from Science. Licences were checked on PubMed Central (the Science papers are the authors' accepted manuscripts
deposited by UK funders under CC BY 4.0). Same rules: design only, synthetic data (`data/make2.py`, fixed seeds),
noise textures for images, and what ReelGraph cannot draw is left out, not faked.

| file | original | field | licence | panels redrawn | how close |
|---|---|---|---|---|---|
| `r11_fjord.ts` | Nature 2025, calving-driven fjord dynamics by seafloor fibre sensing, Fig. 3 | geophysics | CC BY 4.0 | a–d | close (arrival curves from wave speeds; offsets typed, channel axis typed; no fjord inset) |
| `r12_nets.ts` | Science 2026, RAD51 stabilizes neutrophil extracellular traps, Fig. 2 | immunology / microbiology | CC BY 4.0 (AAM) | A–C, E, F (no D) | medium (no violins, bar means from make2.py, grid not closed up, no rotated lane names) |
| `r13_mito.ts` | Science 2025, silencing mitochondrial gene expression in living cells, Fig. 1 | molecular biology | CC BY 4.0 (AAM) | A–C, E–G, J (no D, H, I, K) | close (Hill fits with IC50 guides; dose without unit; band names missing) |
| `r14_lung.ts` | Science 2025, aberrant basal cell clonal dynamics in early lung carcinogenesis, Fig. 3 | cancer biology | CC BY 4.0 (AAM) | A, B, E, F, H, I (no C, D, G) | medium (no dot plot, no stacked composition bars, no cluster labels) |
| `r15_crc.ts` | Nature 2025, neoadjuvant immunotherapy in mismatch-repair-proficient colon cancers, Fig. 5 | clinical oncology | CC BY 4.0 | a, d–h (no b, c) | medium (no dendrogram or clustering, no r/P of correlations) |
| `r16_matgen.ts` | Nature 2025, a generative model for inorganic materials design, Fig. 3 | materials / ML | CC BY 4.0 | a–d (no e–i) | close for a–d (dodge positions typed); no ternary hull, no crystal structures |
| `r17_alan.ts` | Nature 2026, satellite imagery reveals volatility in night-time activity, Fig. 3 | remote sensing / human geography | CC BY 4.0 | a (outlines only), b, c (no d, e) | medium (no raster on the map, no horizontal bars, no MW/sr) |
| `r18_limb.ts` | Nature 2025, molecular basis of positional memory in limb regeneration, Fig. 3 | developmental biology | CC BY 4.0 | a, b, f (no c–e, g–i) | medium (f vertical, no pies, 'P < 0.001' instead of exact) |
| `r19_pontic.ts` | Nature 2025, a genomic history of the North Pontic Region, Fig. 2 | archaeogenetics | CC BY 4.0 | a (no b) | medium (colour per group only, no names on clusters, clines named by callouts) |
| `r20_lunar.ts` | Nature 2025, a reinforced lunar dynamo recorded by Chang'e-6 farside basalt, Fig. 3 | planetary science | CC BY 4.0 | a, c, d (no b) | close (twin x on top, fits on selected steps; B without ±, no stereonet) |

Census figures: p22 f3, p43 f2, p56 f1, p57 f3, p27 f5, p05 f2 (paper Fig. 3), p35 f3, p16 f3, p06 f2, p03 f3.

What carried over: heat maps from data grids and from functions (also inside a map frame), computed curves on top
(arrival times from wave speeds, Hill fits with IC50 guide lines, fits on selected rows), image grids with channels,
a blot with lanes as categories of an inset plot frame over the image, annotation strips as unit-height bars coloured by
group, twin axes on the right and on top, timelines and node chains, P values from the data, callouts placed clear of
the drawing, maps with outlines and region polygons aligned with profile panels.

## Bugs found (round 2)

- **`where` found no rows on a table whose first column is text** (the row count came from that column's empty
  `values`): reproduction in `GAPS.md` (B3). The new replicas list a numeric column first.
- **An inset frame's axes are not measured by the layout**, so its tick labels can leave the page (B4). Not
  reproducible afterwards (the layout counts an inset's drawing in its parent's cell); a test covers the case.
- B3 is fixed.

## Round-2 gaps, by how many replicas hit them

**Summaries and statistics (r12 r13 r14 r15 r18 r20)**
- ~~Bars of a statistic of raw rows (mean ± SD/SEM)~~ (done: `summary` with `bars: true`; r12 F).
- P values: **** for P < 0.0001 (r12), exact small P in Nature style (r18), correlation r with its P (r15),
  significance between curves (r12).
- Uncertainty propagated to derived quantities (r20: B = slope × 50 µT / 1.34 without ±).

**Legends and labels (r11 r12 r14 r15 r16 r17 r19 r20)**
- ~~Legend in one row / several columns, legend marker size~~ (done: `direction: 'row'`, `columns`, `order`,
  `markerSize`, `anchor`; r16, r19). A legend outside the plot still needs a cell of its own.
- ~~Labels: two lines in `label` and in category names, rotated free text~~ (done: '\n', label `rotate`; r12 r16).
  Still open: text along a line (r19), names at group centroids or at a chosen data row (r14 r19 r20).

**Missing chart types (r12 r14 r15 r16 r17 r18 r19 r20)**
- ~~Stacked bars, horizontal bars and boxes, dodged bars~~ (done: bars `stack`, `horizontal`, `dodge`; box plots and
  summaries `horizontal`; r16). The left-out panels that need them also need other things (alluvial links, value labels
  per bar, horizontal significance brackets) and stay out.
- Violin (r12), pie/donut (r18), dot plot with size by value (r14), dendrogram and clustering (r15), ternary and
  stereonet frames (r16 r20), alluvial links (r14 r15).

**Units (r13 r17 r20)**
- ~~Molar concentration and litres (µM), MW, sr, µT, nT, and scaled column units (10⁻¹⁰ A m²)~~ (done: SI prefixes,
  M, sr, a power of ten in a unit; r13 r17 r20).

**Layout (r11 r12 r13 r15)**
- Grid coupling: one cell's labels widen a whole column or row, image grids do not close up, no sub-grid (r12 r15);
  image frames keep their aspect in a wider cell (r13).
- Axes: a twin axis as a function of the first (r11), ticks over part of an axis (r11), axes through the origin (r20).

**Drawings (r11 r13 r16 r18)**
- Free schematic cartoons (fjord inset, ribosome model, limb outlines) and crystal structures (spheres and bonds in
  `scene3d`) — left out.

**Once each**: per-group vertical offset of traces (r11), seismic/RdBu colour map (r11), text in heat-map cells (r13),
categories read from data (r15), one marker shape per group (r19), raster on a map and a bivariate legend (r17),
`connector` corner route through a neighbouring node (r18).

The working notes (G60–G105, per replica) are in `GAPS.md`.

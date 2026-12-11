# Gaps found while replicating (working notes)

Items marked **Done** have been fixed since; the replicas use the fix.

## r01 vaccine (p11 Fig. 1, medicine, regression discontinuity)
- G1 markers have no outline: open circles (outside the bandwidth) impossible; used light grey fill. **Done:** open markers: `edge` (+ `edgeWidth`) with `fill: 'none'` or white.
- G2 axis titles are one line: long titles ("Had the flu vaccine within 1 year before program start (%)") had to be shortened; '\n' is refused as a missing glyph. **Done:** axis titles take `\n`.
- G3 `line` in a plot frame is not clipped to the box: a line from y=0 on a 5–20 axis ran below the box (the collision check did report it crossing the tick label). **Done:** a line in a plot frame with an end outside the box is an error; `clip: true` cuts it to the box.
- G4 no confidence-interval format: the original writes "Coef., 47.2 / 95% CI = 46.1 to 48.7"; only value(uncertainty) exists. **Done:** `{k in unit:ci}` (95%; `ci99`…; `b` brackets, `r` range only), Student t with the fit's dof (normal with given σ), PDG rounding.
- G5 no row filtering: points inside/outside the window and each side of the cutoff need their own CSV files (12 files for 6 panels). **Done:** `where` on objects and fits.
- G6 six identical panels: only a TypeScript helper function avoids repeating 13 objects × 6 (and the editor/bake cannot write into helper-generated objects). Needs a panel template / facet. **Done:** `facets` (one panel per group or table, written once; ids `key·group`, `[[name]]` templates, per-group `vars` and `over` patches); r01 is one facet now.
- G7 '%' is not a unit; the column is unitless. **Done:** `%`, `‰`, `ppm` are units.
- G8 '0 1/week' as a parameter start value fails with a confusing message; 'week^-1' works. **Done:** `0 1/week` is read as 0 week⁻¹.
- G9 a fit cannot be named 'e' (reserved), the error is clear.
- G10 no step function: used (w/abs(w)+1)/2 (undefined at 0). **Done:** `step(x)` (Heaviside, 1/2 at 0; `step(x, h0)`).

## r02 solar (p34 Fig. 2, materials)
- B1 (bug, fixed) when the layout ran out of room only after measuring, `reelgraph figure` wrote a blank SVG/PNG and `check` passed: the error added by prepareDiagram was never read. Now reported (and only the layout error, not the frames that follow from it).
- G11 units with a space ("mA cm^-2", as journals write them) are refused; 'mA/cm^2' works. Axis unit and tick strings the same. **Done:** a space between units multiplies (`mA cm^-2`); in expressions when the next unit has an exponent.
- G12 per-group colours in a box plot need one boxplot and one CSV per group (no colour by group). **Done:** boxplot `colors` / `fills` per group; points `by`.
- G13 no table object: the J–V parameters table inside panel d (Jsc, FF, Voc, PCE for two devices) cannot be drawn (only by placing 15 labels by hand). **Done:** `table` (text templates from the model, decimal alignment, journal rules, swatches); r02 d has its parameter table.
- G14 no integral of curves: the EQE gain "+0.53 mA cm⁻²" (∫ ΔEQE × photon flux) cannot be computed, so it is left out rather than typed. **Done:** `integral(f, x, a, b)` in expressions and `integrals` of tabulated curves (exact for the lines through the rows); r02 e shows the gain, from the ASTM G173 AM1.5G spectrum (bundled with pvlib) through `integrals`: +0.72 mA/cm² (numpy's trapezoid on the same rows gives 0.72298).
- G15 no inset in a panel: the device photo inside a (and the device schematic inside g/h) needs a frame placed relative to another panel's box; imageFrame takes page mm or a whole cell. **Done:** inset frames: `frame({ inset: { in, box: [left, top, width, height] } })` in fractions of the parent's box; `imageFrame(img, { inset })` (r02's device photo, r06's density insets).
- G16 the figure's third row (g–j: EQE with an inset cross-section drawing, reflectance, tandem EQE, J–V with table) was not redone: the inset schematic is a free drawing (polygons, circles) that the replica would have to place by hand.
- G17 the colour audit compares series across different panels (jvHba in a vs eqeOne in e), where nobody needs to tell them apart; it should compare within a panel (frame) or legend. **Done:** colours are compared only within a plot area (frames sharing a box) or a legend.

## r03 hydrogen (p32 Fig. 3, atomic physics)
- G18 no 'mrad', 'kcts' (counts) units; the axis is unitless with the unit in its title. **Done:** `mrad`, `counts`/`cts`/`kcts`.
- G19 legend samples of points with error bars show the marker only, not the bar. **Done:** legend shows the error bar of points with `yerr`.
- G20 legends have no title ("Velocity group, v̄"). **Done:** legend `title`.
- G21 piecewise functions need one plot per piece (no conditional expression); curves with a pole need two ranges. **Done:** `if(c, a, b)`, `piecewise(c1, v1, …, else)`; only the chosen branch is computed.

## r04 black hole (p37 Fig. 2, astronomy)
- G22 no step (histogram-style) line for binned spectra; dataLine joins the points. **Done:** dataLine `step: 'mid' | 'pre' | 'post'` (r04's spectrum).
- G23 no star (or triangle) marker; only circle, square, cross. **Done:** `star` (and triangle, diamond) markers.
- G24 symbols in $…$ are set in the TeX serif italic, while the text is Arimo: journals set z, f_ν, λ in the sans italic of the text. **Done:** formulas are set in Arimo (italic symbols, upright digits and \mathrm, TeX spacing) by default (`style.math: 'sans'`); \frac, \sqrt and the like still fall back to TeX.
- G25 shading an x interval over the full height needs a rect with centre and size in data units; no x-span / y-span object. **Done:** `span({ x: [a, b] })` / `y` (r04's windows).

## r05 Arabia (p12 Fig. 1, palaeoclimate / earth science)
- G26 no triangle markers (panel d's ▲ symbols; also the C4/C3 legend arrows). **Done:** `triangle`, `triangleDown` markers.
- G27 no horizontal error bars (xerr): the dated humid episodes (U–Th/U–Pb ages ± 2σ) lose their bars. **Done:** points `xerr` (r05's ages).
- G28 `intervals` puts every item on one row: hominin ranges stacked on rows need one object per row. **Done:** intervals items `row` (r05's hominins in one object).
- G29 no 'ka'/'Ma' (geological ages) — years were left out of the units on purpose; the axis is unitless. **Done:** `yr`, `ka`, `Ma`, `Ga` (Julian year); no bare `a`.
- G30 no area under a data line: band needs a column of zeros as its lower edge. **Done:** band with `hi` and no `lo` fills down to `base` (default 0).
- G31 the font has no "‰" (per mil): δ18O axes cannot be labelled as journals do. **Done:** a character a font file lacks is taken from the next file (‰ from Noto Sans SC).
- G32 interval text that does not fit goes above its bar and collides with the row above; it should be refused with the room needed, or abbreviated by the author (done here). **Done:** a name that does not fit goes right of its bar (`textAt`), 'inside' that does not fit is an error with the room needed.
- G33 an axis cannot be hidden: inner panels of a stack show x ticks (no numbers) and the hominin / ages panels a bare y axis; the original has neither. **Done:** axis `hidden: true`.
- G34 panelLabels number consecutively: the original's a, b, c, f, g (d, e not redrawn) cannot be kept. **Done:** `panelLabels({ letters: ['a', 'b', 'c', 'f', 'g'] })`.
- G35 no thousands separator in tick numbers (journal style "8,000"). **Done:** a leading comma in `format` (',.0f'), or `format: ','` on an axis.
- G36 no italic in plain text (Homo erectus, Australopithecus) except through $…$, which changes the font. **Done:** `<i>…</i>` in any text, set in Arimo Italic.
- G37 colour by value (C4 fraction on a continuous colour map) needs binning into separate CSVs. **Done:** points `colorBy` (colour map by value), `colorbar({ of })` for them.
- G38 the twin y axis of g (U–Th and U–Pb frequencies) was not redone. **Done:** a second frame `gR` in cell g with the y axis on the right (U–Th frequency, a step line).

## r06 insects (p33 Fig. 3, ecology)
- G39 no maps or outlines (the Peru and Kenya silhouettes), see also the 26 map panels of the census. **Done:** map frames (`projection`: equirectangular, robinson, mollweide, albers, laea, checked against PROJ), `geo` (Natural Earth 1:110m/1:50m bundled, or GeoJSON/TopoJSON in `geodata`; choropleths with a note on projections that are not equal-area), `graticule`; r06 has Peru's and Kenya's outlines.
- G40 °C is not a unit (temperatures are affine); the axis is unitless. **Done:** `degC` as an absolute temperature (20 °C = 293.15 K exactly); refused in compound units, in tick steps and in error columns (differences are K).
- G41 no gradient fill (the SSP1-2.6 → SSP5-8.5 arrow). **Done:** linear gradients (`fill`/`stroke: { gradient, from, to, space }`) on rect, circle, polyline, node and on lines/arrows; data objects refuse them.
- (G15 again) the critical-temperature density insets inside each panel; (G20 again) the legend's two-column header (Air / Surface). **Done** (insets; legend two-column header still open).

## r07 myelin (p49 Fig. 2, neuroscience / cell biology; Science)
- G42 no summary marks over a strip plot (mean ± SD or median with IQR as a line and whiskers): the original's black bars cannot be drawn from the data. **Done:** `summary` (mean ± SD / SEM / 95% CI, median with IQR) (r07).
- G44 panel letters only for axes and pictures: the timeline (A) gets no letter (here B–D only). **Done** in effect: a timeline in a plot frame with hidden axes gets its letter (r09's a).
- G45 `events` always puts markers pointing down with labels above: the original has the bar on top and the markers below it, labels underneath. **Done:** events `side: 'below'` (r07).
- G46 no rotated side labels with braces ("dorsal"/"ventral" brackets, "+mtz"/"−OMR" boxes along the image rows). **Done (braces):** `brace({ from, to, side, text })` (curly or square, text turned along a vertical brace); the boxes along image rows remain labels.
- (fine) zoom outlines and magnified regions, two-channel images with magenta, P values from the data all worked.

## r08 training curves (p25 Fig. 1, computer science / ML)
- G47 legend entries are one object each: a line with markers (dataLine + points) shows only the line sample. **Done:** legend entry `with` (a line under the marker; r08).
- (G35 again) "10,000" and "20,000" are written without separators. **Done.**
- Otherwise a faithful replica: lines with markers, a reference line, a spread band.

## r09 maths gender gap (p18 Fig. 1, social science)
- B2 (bug, fixed) `node({ width })` is the box width in mm but is also read as the line width in pt: a 52 mm box was drawn with a 52 pt outline and the preset check reported "最粗的是 52 pt". Same for bars and box plots (`width` 0.5 in data units became a 0.5 pt line). Now `width` is the size for bars, boxplot, node and icon, and `lineWidth` their line width.
- G49 no line through the points of each group (dumbbells / connected categories): dataLine joins every row of a table, so the lines between school levels were left out. **Done:** `by` on dataLine: one line per group.
- G50 no rotated category labels (Higher, Lower… at 45°) and no group brackets under the axis (Private, Regular public, PE, HPE): the group names were placed as plain labels. **Done:** axis `rotate: 45` for category labels, `groups: [{ text, from, to }]` brackets under them.
- G52 objects on the page are not part of the layout: the time arrow and boxes of a had to become a frame in its own grid row (with an invisible axes object just to get a panel letter). **Done in part:** `panelLabels` can name a frame (r09's a, r07's A need no invisible axes); page objects still need a frame in a cell.
- (G20 again) legend title "Gender" (done); book and abacus icons in a (Bioicons could supply them) not added.

## r10 iodine (p40 Fig. 3, electrochemistry)
- G53 no rainbow ("jet") colour map: the in situ IR maps are in viridis. (Arguably right: rainbow maps mislead; the choice should be explicit.) **Done:** `turbo` (Google's table via matplotlib) and `jet` (only with `acknowledge: 'rainbow'`, noted in the check report).
- G54 a colour bar takes a page box: it cannot sit in the layout beside a heat-map cell, so it was left out. **Done:** `colorbar({ frame, of })` without a box sits beside the frame and its cell makes room.
- G55 no tanh/sinh/cosh in expressions (written out with exp). **Done:** sinh, cosh, tanh and inverses.
- G56 directLabels names `plot` curves only: data lines (dataLine) had their names placed by hand. **Done:** directLabels name data lines (and each group of a `by` line).
- (G34 again) without the simulation snapshot d, the letters run d–h instead of e–i. **Done.**
- Worked well: three stacked voltammograms in one column, a twin axis with a broken right axis, shaded layers, heat maps from functions.

## Found while closing the text, inset and letter gaps

- G57 the collision check does not see an inset's axes or bars over the parent's points (a first try put r06's density inset on top of the data and passed); insets had to be moved by eye. **Done:** the automatic inset check fails when an inset (box, axes, labels) covers data of its frame.
- G58 an inset has no background: it cannot cover what is behind it (deliberately, nothing hides data), so it needs empty room; r06's y range was raised to 80 to make some.

## Found outside the replicas

- G59 no 3-D drawing: an exploded isometric view of an instrument (the Flamingo light-sheet microscope in a local **Done (first step):** `scene3d` (isometric or azimuth/elevation; boxes with holes, cylinders, cones, discs; exact silhouettes; shading by face direction; occlusion by line of sight with intersections and cycles refused; explode offsets as parameters; `touch3d`/`apart3d`/`inside3d` checks); examples/figures/explode.ts. Parts inside holes and 3-D data plots are not done; `apart3d` takes a condition (`when`) so a parameter can run from the assembled state.
  test project, `examples/test/components/Flamingo.tsx`, not in the repository) had to be a hand-written React
  component with its own 30° projection, boxes, cylinders and outlines, in px without units or checks. Needed: 3-D
  frames with lengths in units (isometric and other axonometric projections, a chosen view), solids (box, cylinder,
  cone, disc, holes) with flat shading from one colour per module, hidden faces ordered correctly, explode offsets
  as parameters (so parts can move apart in a video), guide lines and arrows along 3-D axes, and checks (parts
  that should touch do, exploded parts do not overlap on the page, real dimensions kept to scale).

## Design decisions for the remaining gaps (agreed 2026-12-10)

- **G39 maps: bundled outlines plus the user's own GeoJSON.** Natural Earth coastlines and country borders (public
  domain; 1:110m and 1:50m) ship with the package; `geo({ source: 'natural-earth:countries' | file.geojson })` draws
  them. Map frames take a projection: equirectangular, Robinson, Mollweide, Albers equal-area, Lambert azimuthal
  equal-area, with longitude/latitude as data coordinates, so points, choropleths and labels go on maps like any plot.
  Projections are tested against PROJ (pyproj) values. Checks: a choropleth on a projection that is not equal-area gets
  a warning; the caption/scale names the projection and standard parallels.
- **G41 gradient fill: schematic objects only.** Shapes, arrows and nodes may take `fill: { gradient: [c1, c2], from, to }`
  (linear, page or object coordinates); objects that encode data (points, bars, bands, heat maps…) refuse it: values in
  colour go through a colour map and a colour bar.
- **G53 rainbow maps: `turbo` available; `jet` only with explicit consent.** `colormap: 'turbo'` as any other map (values
  from Google's published table); `colormap: 'jet'` needs `acknowledge: 'rainbow'` and the check report notes that it is
  not perceptually uniform.
- **G59 3-D: schematic exploded views first.** Orthographic/isometric frames in length units, solids (box, cylinder,
  cone, disc, hole), flat shading from one colour per module (light/mid/dark faces), correct hidden-face order, explode
  offsets as parameters, 3-D guide lines and arrows, checks that parts meant to touch do and exploded parts do not
  overlap on the page. 3-D data plots (surfaces, 3-D scatter) come later.


# Round 2 (r11–r20)

Ten more figures, chosen for the panel types round 1 barely touched (bars, distributions, micrograph grids, blots,
heat maps with clustering, embeddings, traces, timelines, maps of data). Synthetic data in `data/make2.py`. Nothing
here is done yet; the ranking by replicas is in `REPLICAS.md`.

## r11 fjord (p22 Fig. 3, geophysics, Nature)
- G60 no vertical offset per group: three seismograms stacked in one strip need the offset written into the data
  (`voff` = v + 2, 1, 0). Wanted: `dataLine({ by, offset: 1 })` or a ridgeline/offset option, also for r17-style profiles.
- G61 a twin axis cannot be a function of the first: DAS channel = distance / 5 m, but frame ranges must be constant
  literals (`range: ['xD / 5 m', …]` is refused), so the right axis range [120, 1020] is typed and not linked. Wanted:
  `y: { of: 'a', map: 'dist / 5 m' }` (secondary axis by expression, monotonic).
- G62 no legend in one row above a panel (the original's QJT01-Z QJT02-Z QJT03-Z key): used `directLabels`; for c, d
  the legend moved into the trace strip. **Done:** legend `direction: 'row'` (with `anchor: 'middle'`); used in r16 (r11 keeps its direct labels).
- G63 tick labels over part of an axis only: to make room for a key above a 15 µm/s trace the y range became −15…35,
  so ticks 20 and 30 appear where there are no data.
- G64 the fjord cartoon inset (polygons of fjord, bay, cable) left out: a free drawing.
- G65 colour maps: no `seismic`/`RdBu`-style diverging map with white at 0 (only `coolwarm`, whose middle is grey).
- (works) arrival curves computed from wave speeds (`plot` of `xA ± sqrt((vA (t − t0))² − h²)`), a speed with its
  uncertainty as a band of V shapes, heat maps from 8,600-cell data grids, spans across two stacked frames.

## r12 NETs (p43 Fig. 2, immunology/microbiology, Science)
- G66 no violin plot (B): points with median/IQR instead.
- G67 bars cannot summarise rows: F's bars are means ± SD written by make2.py (`r12_final_mean.csv`); the points come
  from the raw table. Wanted: `bars({ data, column, by, stat: 'mean', err: 'sd' | 'sem' | 'ci95' })` like `summary`. **Done:** `summary({ …, stat: 'mean-sd', bars: true })` draws the bars from the rows; r12 F uses it (`r12_final_mean.csv` removed).
- G68 a `label` cannot hold two lines ('\n' is refused as a missing glyph) — the caption note became two labels. **Done:** labels take '\n' (lines 1.2 × the size apart); r12's caption note is one label.
- G69 no rotated free text: the lane names of C (45° in the original) and the row headers of the image grid (vertical,
  left of the rows) cannot be written; names went inside the images and horizontal above the blot. **Done:** label `rotate` (degrees, counter-clockwise about `at`); r12 C's lane names at 45°. The image-grid row headers stay inside the images.
- G70 an image grid does not close up: in a mixed grid the image columns stay as wide as the plot below them needs
  and a panel boundary on the right (B/C) splits the image rows; no sub-grid (a 4 × 4 image block as one cell).
- G71 stars stop at *** (P < 0.001); GraphPad-style **** (P < 0.0001) that the original uses is not available.
- G72 no significance between curves (the ** bracket next to E's legend).
- (left out) D, the 3 × 3 time-lapse grid (same mechanics as A).

## r13 mitochondrial silencing (p56 Fig. 1, molecular biology, Science)
- G73 no concentration units: `uM`, `mM`, `nM`, `M`, `L`, `mL` and prefixed `mol` (`umol`) are unknown. The dose is
  dimensionless with "(µM)" in the titles, so nothing checks it. More generally the unit table lists prefixed units
  one by one (also G80, G86). **Done:** SI prefixes on the coherent units, `M` = mol/L, `L`; r13's doses and IC₅₀ are in µM.
- G74 band names of a blot at irregular rows (ND5, COX1, CYTB…) can only be ten hand-placed labels; only COX1 is
  named. Lane numbers and doses work through an inset plot frame over the image (`inset: { in: 'a', box: [0, 0, 1, 1] }`,
  x range [0.5, 14.5], `categories`, top axis `rotate: 90`).
- G75 an inset frame's tick labels and titles are not measured by the layout: the doses over the gel ran off the
  page ("超出画幅") until a top margin of 14 mm was typed (see B4; no longer needed).
- G76 an image frame keeps its aspect: the gel in a cell spanning two columns leaves white space beside it.
- G77 no text in heat-map cells (J's ** marks).
- G78 replicate means ± SEM per dose cannot be computed (G67 again): every replicate is drawn. **Possible now** (`summary` with `stat: 'mean-sem'`); r13 still shows every replicate, as the original does.
- (left out) D, H, I gels; H's dot matrix of chimera combinations; K's mRNA/ribosome cartoon.
- (works) Hill fits per chimera with IC50 ± u, guide lines from the fitted IC50 (`line` from ['icB', 0] to ['icB', 50 %]).

## r14 lung carcinogenesis (p57 Fig. 3, cancer biology, Science)
- G79 no labels at group centroids (cluster names on the UMAP); a legend in a spare cell instead.
- G80 no dot plot (C: marker size by one column, colour by another): `points` has no `sizeBy`, so C is left out.
- G81 no stacked bars (D: composition per condition, with alluvial links between the stacks): left out. **Done:** bars `stack` (objects with the same stack name pile up, in order; with `by`, the groups stack). r14 D is still left out (its alluvial links are not available).
- G82 a legend outside the plot area needs a cell of its own with hidden axes; legend samples copy the marker size, so
  0.8 pt UMAP points give invisible samples (no `markerScale`). **Done:** legend `markerSize` draws the samples larger than the data markers. A legend outside the plot still needs a cell.
- (G67 again) I's bars are means ± SEM from make2.py.
- (left out) F state and cell-type panels, G tree-shaped trajectories.

## r15 colon cancer (p27 Fig. 5, clinical oncology, Nature)
- G83 no clustering or dendrogram: the row order of the heat map comes from scipy (average linkage, correlation) in
  make2.py, and the dendrogram is not drawn.
- G84 categories cannot be read from data: the 20 signature names are typed in the order make2.py wrote
  (`r15_sigorder.csv`).
- G85 no correlation coefficient with its P value (f, g: "r = 0.79, P = 6.1 × 10⁻⁶"); the fitted slope ± u is shown.
- (G81 again) b stacked proportions, c stacked bars with alluvial links: left out.
- (works) annotation strips as `bars` of height 1 per sample coloured `by` group; the colour bar and both keys in a spare
  cell; facets of f, g as two frames with `same` axes.

## r16 generative materials (p05 Fig. 3, materials/ML, Nature)
- G86 no dodged (grouped) bars: the x position of each method's bar is written in the data (`pos`). **Done:** bars `dodge: true` with `by` (each group `width` wide, side by side) or `offset`; r16's data has the category position only.
- G87 category labels cannot have two lines ('Well\nexplored' refused). **Done:** category names take '\n'; r16 uses 'Well\nexplored'.
- G88 no ternary (barycentric) frame: e (the Sr–V–O hull) left out.
- G89 no spheres/bonds in `scene3d`: f–i crystal structures left out.
- (G62 again) the key in one row is four legends side by side.

## r17 night-time light (p35 Fig. 3, remote sensing/human geography, Nature)
- G90 units: no `MW`, no `sr` (steradian); radiance change is dimensionless with "(MW sr⁻¹)" in the titles. **Done:** `MW`, `sr` (and every prefix); r17's radiance columns are in MW/sr.
- G91 a map frame refuses `rect` ("no fixed length scale"): region boxes are polygons of lon/lat corners (works).
- G92 no raster on a map from data (the gridded change), and no bivariate colour legend; a `heatmap` with `fn` does
  draw in a map frame (tried), so a data grid may too.
- G93 no horizontal (diverging) bars with value labels: d, e left out. **Done:** bars `horizontal: true`. r17 d, e are still left out (their value labels per bar).
- (G62 again) the two-column year key became two legends.
- (works) b and c aligned with the map's longitude and latitude through the grid, callouts placed automatically.

## r18 limb regeneration (p16 Fig. 3, developmental biology, Nature)
- G94 no horizontal box plots: f is drawn vertically. **Done:** box plots, bars and summaries `horizontal: true`. r18 f stays vertical: significance brackets cannot be drawn horizontally yet (new gap).
- G95 P values below 0.001 are written 'P < 0.001'; Nature figures print exact values (P = 5.1 × 10⁻⁶).
- G96 no pie or donut charts (e).
- G97 `connector` with `route: 'corner'` from the last box of a chain of touching nodes leaves through the box beside
  it (crossing "mCherry"); a straight connector was used.
- (left out) d, h limb cartoons; g, i image grids (same mechanics as b).

## r19 North Pontic (p06 Fig. 2a, archaeogenetics, Nature)
- G98 one marker shape per group is not possible with `by` (colour only); the original combines ~90 shapes and colours.
- G99 no text along a line (cline names follow the dashed lines): callouts to a point of each fitted line instead
  (`to: [-0.006, 'a1 + b1 * (-0.006)']`, which works). `directLabels` of the fit lines put the names outside the box,
  on top of each other.
- G100 no multi-column legend (the original's ~90 entries in three columns). **Done:** legend `columns` (and `order: 'rows'`); r19's key is five columns under the plot.
- (G81 again) b ADMIXTURE stacked horizontal bars (~100 rows): left out.

## r20 lunar palaeomagnetism (p03 Fig. 3, planetary science, Nature)
- G101 uncertainties do not propagate to derived quantities: `{bArm:u}` with `bArm: 'sA * 50 / 1.34'` is refused
  ("bArm 不是拟合参数，没有不确定度"), so B_ARM and B_IRM are printed without the ± the original gives (11.63 ± 2.91 µT).
- G102 no `µT`/`nT` and no scaled column unit (10⁻¹⁰ A m²): moments are dimensionless with the factor in the titles. **Done:** `µT`, `nT`, and a power of ten in a unit (`10^-10 A m^2`); r20 c is in 10⁻¹⁰ A m², B_ARM and B_IRM in µT.
- G103 no axes through the origin (Zijderveld plots): two `line`s and hidden axes, so no ticks along them.
- G104 no label at a chosen row (10 mT, 52 mT, 150 mT at those steps) without typing its coordinates: left out.
- G105 no stereonet (equal-area projection of directions): b left out.
- (works) a twin x axis on top (second frame, `side: 'top'`), fits on selected rows (`where`), selected steps ringed.

## Bugs found (round 2)

- **B3 `where` finds no rows when the table's first column is text.** `where.ts` takes the number of rows from
  `Object.values(table.columns)[0].values.length`, but a text column keeps its values in `text` and `values` is `[]`,
  so every `where` on such a table fails with "没有一行满足 where 的条件". Found in r12 (`course` had `group` first);
  putting a numeric column first in `columns` makes the same `where` work, so the column order decides. Reproduction:
  ```ts
  data: { t: csv('g,v\na,1\nb,2\na,3\n', { columns: { g: 'text', v: '' } }) },
  frames: { p: frame({ box: [10, 10, 40, 30], x: { range: [0, 4] }, y: { range: [0, 4] } }) },
  objects: { pts: points({ frame: 'p', data: 't', x: 'v', y: 'v', where: { g: 'a' } }) },
  // → objects.pts.where：没有一行满足 where 的条件; with columns { v: '', g: 'text' } it draws two points
  ```
  The replicas r12–r20 list a numeric column first as a workaround. **Fixed:** the row count comes from a text
  column's `text` (test in `tests/diagram-where.test.ts`).
- **B4 an inset frame's axes are not part of the layout.** Tick labels and titles of an inset frame's `axes` that fall
  outside the parent's box are not measured, so they can leave the page or reach the next cell (the layout promises
  that nothing of one cell reaches another). Reproduction: r13 without `margin: [0, 14, 0, 0]` — an inset
  `frame({ inset: { in: 'a', box: [0, 0, 1, 1] } })` over the top image cell with `axes({ x: { side: 'top', categories,
  rotate: 90, title } })` gives "文字碰撞：… 超出画幅" for every dose label. **Not reproducible** with the r13 of
  this commit or with the code before this round: the layout already counts an inset's drawing in its parent's
  cell (`measureMargins`), r13 now has no top margin and passes, and `tests/diagram-layout.test.ts` (inset frames)
  checks the case; the failure was probably an intermediate state of r13.


# Final round before the demo (blind tests, 0.7.0)

Three agents used a new project with only its AGENTS.md and skill (data figures, schematics/maps/3-D, videos).
What they found wrong is fixed in 0.7.0 (CHANGELOG.md). Left open, by design or for later:

- No correlation coefficient R / R² from a fit; no "value ± uncertainty" form (only 0.251(26)).
- `dodge` is for `bars` only: `summary({ bars: true })`, `points` and `significance` side by side need typed positions; no jitter.
- No single axis title shared across panels; default ticks on a broken axis are sparse.
- Error bars of a `by` group are black, not the group's colour; `summary` bars have no outline but their legend sample has.
- No per-object reveal or opacity over time inside one diagram (a build-up needs stacked transparent layers); plot axis
  ranges cannot be keyframed.
- A formula mixing the text-font subset with a TeX fallback (`\sum`) is set in two fonts.
- `callout` with `dir: 'auto'` can land on a graticule line (the check then fails; shorten or place by hand).
- `vector` text cannot always be placed clear of a surface; timeline `events` over `intervals` at the same y touch.
- No circuit symbols; two elbow connectors from one node do not share a trunk; no parameter override on the command line.
- `{R in ohm}` prints "ohm" (write Ω), `uF` prints "uF" (write µF).
- Unknown option names (`markr`) are only caught by the type check, not by `check`.
- Messages, `--help` and the editor are in Chinese only.
- `values` does not list `summary` statistics or `significance` P values; fitted quantities are given in SI units only.
- A map frame placed by `cell` gets the "all columns are images" layout hint; a `circle` on a map frame reports a
  unit mismatch before the useful line (use `points`); a malformed CSV prints a stack trace before its message.
- The example in AGENTS.md has a y range from 0: error bars of data near zero then leave the range (the message says so).
- CSV errors raised while `video.tsx` loads do not name the data set, and stop the whole check.
- No ×10ⁿ notation on linear tick labels; no error propagation to derived quantities (`Ea = -b * R` has no uncertainty:
  fit with Ea as the parameter).
- `sqrt` of a negative number inside `plot` draws nothing there, without a note; a transition longer than its scenes is accepted.
- Hangul, Arabic and emoji are refused (not in the built-in fonts).

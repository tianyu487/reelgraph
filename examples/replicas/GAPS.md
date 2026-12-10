# Gaps found while replicating (working notes)

Items marked **Done** have been fixed since; the replicas use the fix.

## r01 vaccine (p11 Fig. 1, medicine, regression discontinuity)
- G1 markers have no outline: open circles (outside the bandwidth) impossible; used light grey fill. **Done:** open markers: `edge` (+ `edgeWidth`) with `fill: 'none'` or white.
- G2 axis titles are one line: long titles ("Had the flu vaccine within 1 year before program start (%)") had to be shortened; '\n' is refused as a missing glyph. **Done:** axis titles take `\n`.
- G3 `line` in a plot frame is not clipped to the box: a line from y=0 on a 5–20 axis ran below the box (the collision check did report it crossing the tick label).
- G4 no confidence-interval format: the original writes "Coef., 47.2 / 95% CI = 46.1 to 48.7"; only value(uncertainty) exists.
- G5 no row filtering: points inside/outside the window and each side of the cutoff need their own CSV files (12 files for 6 panels). **Done:** `where` on objects and fits.
- G6 six identical panels: only a TypeScript helper function avoids repeating 13 objects × 6 (and the editor/bake cannot write into helper-generated objects). Needs a panel template / facet.
- G7 '%' is not a unit; the column is unitless.
- G8 '0 1/week' as a parameter start value fails with a confusing message; 'week^-1' works.
- G9 a fit cannot be named 'e' (reserved), the error is clear.
- G10 no step function: used (w/abs(w)+1)/2 (undefined at 0).

## r02 solar (p34 Fig. 2, materials)
- B1 (bug, fixed) when the layout ran out of room only after measuring, `reelgraph figure` wrote a blank SVG/PNG and `check` passed: the error added by prepareDiagram was never read. Now reported (and only the layout error, not the frames that follow from it).
- G11 units with a space ("mA cm^-2", as journals write them) are refused; 'mA/cm^2' works. Axis unit and tick strings the same.
- G12 per-group colours in a box plot need one boxplot and one CSV per group (no colour by group). **Done:** boxplot `colors` / `fills` per group; points `by`.
- G13 no table object: the J–V parameters table inside panel d (Jsc, FF, Voc, PCE for two devices) cannot be drawn (only by placing 15 labels by hand).
- G14 no integral of curves: the EQE gain "+0.53 mA cm⁻²" (∫ ΔEQE × photon flux) cannot be computed, so it is left out rather than typed.
- G15 no inset in a panel: the device photo inside a (and the device schematic inside g/h) needs a frame placed relative to another panel's box; imageFrame takes page mm or a whole cell. **Done:** inset frames: `frame({ inset: { in, box: [left, top, width, height] } })` in fractions of the parent's box; `imageFrame(img, { inset })` (r02's device photo, r06's density insets).
- G16 the figure's third row (g–j: EQE with an inset cross-section drawing, reflectance, tandem EQE, J–V with table) was not redone: the inset schematic is a free drawing (polygons, circles) that the replica would have to place by hand.
- G17 the colour audit compares series across different panels (jvHba in a vs eqeOne in e), where nobody needs to tell them apart; it should compare within a panel (frame) or legend.

## r03 hydrogen (p32 Fig. 3, atomic physics)
- G18 no 'mrad', 'kcts' (counts) units; the axis is unitless with the unit in its title.
- G19 legend samples of points with error bars show the marker only, not the bar. **Done:** legend shows the error bar of points with `yerr`.
- G20 legends have no title ("Velocity group, v̄"). **Done:** legend `title`.
- G21 piecewise functions need one plot per piece (no conditional expression); curves with a pole need two ranges.

## r04 black hole (p37 Fig. 2, astronomy)
- G22 no step (histogram-style) line for binned spectra; dataLine joins the points.
- G23 no star (or triangle) marker; only circle, square, cross. **Done:** `star` (and triangle, diamond) markers.
- G24 symbols in $…$ are set in the TeX serif italic, while the text is Arimo: journals set z, f_ν, λ in the sans italic of the text.
- G25 shading an x interval over the full height needs a rect with centre and size in data units; no x-span / y-span object.

## r05 Arabia (p12 Fig. 1, palaeoclimate / earth science)
- G26 no triangle markers (panel d's ▲ symbols; also the C4/C3 legend arrows). **Done:** `triangle`, `triangleDown` markers.
- G27 no horizontal error bars (xerr): the dated humid episodes (U–Th/U–Pb ages ± 2σ) lose their bars.
- G28 `intervals` puts every item on one row: hominin ranges stacked on rows need one object per row.
- G29 no 'ka'/'Ma' (geological ages) — years were left out of the units on purpose; the axis is unitless.
- G30 no area under a data line: band needs a column of zeros as its lower edge.
- G31 the font has no "‰" (per mil): δ18O axes cannot be labelled as journals do. **Done:** a character a font file lacks is taken from the next file (‰ from Noto Sans SC).
- G32 interval text that does not fit goes above its bar and collides with the row above; it should be refused with the room needed, or abbreviated by the author (done here).
- G33 an axis cannot be hidden: inner panels of a stack show x ticks (no numbers) and the hominin / ages panels a bare y axis; the original has neither. **Done:** axis `hidden: true`.
- G34 panelLabels number consecutively: the original's a, b, c, f, g (d, e not redrawn) cannot be kept. **Done:** `panelLabels({ letters: ['a', 'b', 'c', 'f', 'g'] })`.
- G35 no thousands separator in tick numbers (journal style "8,000"). **Done:** a leading comma in `format` (',.0f'), or `format: ','` on an axis.
- G36 no italic in plain text (Homo erectus, Australopithecus) except through $…$, which changes the font. **Done:** `<i>…</i>` in any text, set in Arimo Italic.
- G37 colour by value (C4 fraction on a continuous colour map) needs binning into separate CSVs. **Done:** points `colorBy` (colour map by value), `colorbar({ of })` for them.
- G38 the twin y axis of g (U–Th and U–Pb frequencies) was not redone.

## r06 insects (p33 Fig. 3, ecology)
- G39 no maps or outlines (the Peru and Kenya silhouettes), see also the 26 map panels of the census.
- G40 °C is not a unit (temperatures are affine); the axis is unitless.
- G41 no gradient fill (the SSP1-2.6 → SSP5-8.5 arrow).
- (G15 again) the critical-temperature density insets inside each panel; (G20 again) the legend's two-column header (Air / Surface).

## r07 myelin (p49 Fig. 2, neuroscience / cell biology; Science)
- G42 no summary marks over a strip plot (mean ± SD or median with IQR as a line and whiskers): the original's black bars cannot be drawn from the data.
- G44 panel letters only for axes and pictures: the timeline (A) gets no letter (here B–D only). **Done** in effect: a timeline in a plot frame with hidden axes gets its letter (r09's a).
- G45 `events` always puts markers pointing down with labels above: the original has the bar on top and the markers below it, labels underneath.
- G46 no rotated side labels with braces ("dorsal"/"ventral" brackets, "+mtz"/"−OMR" boxes along the image rows).
- (fine) zoom outlines and magnified regions, two-channel images with magenta, P values from the data all worked.

## r08 training curves (p25 Fig. 1, computer science / ML)
- G47 legend entries are one object each: a line with markers (dataLine + points) shows only the line sample.
- (G35 again) "10,000" and "20,000" are written without separators.
- Otherwise a faithful replica: lines with markers, a reference line, a spread band.

## r09 maths gender gap (p18 Fig. 1, social science)
- B2 (bug, fixed) `node({ width })` is the box width in mm but is also read as the line width in pt: a 52 mm box was drawn with a 52 pt outline and the preset check reported "最粗的是 52 pt". Same for bars and box plots (`width` 0.5 in data units became a 0.5 pt line). Now `width` is the size for bars, boxplot, node and icon, and `lineWidth` their line width.
- G49 no line through the points of each group (dumbbells / connected categories): dataLine joins every row of a table, so the lines between school levels were left out. **Done:** `by` on dataLine: one line per group.
- G50 no rotated category labels (Higher, Lower… at 45°) and no group brackets under the axis (Private, Regular public, PE, HPE): the group names were placed as plain labels. **Done:** axis `rotate: 45` for category labels, `groups: [{ text, from, to }]` brackets under them.
- G52 objects on the page are not part of the layout: the time arrow and boxes of a had to become a frame in its own grid row (with an invisible axes object just to get a panel letter).
- (G20 again) legend title "Gender"; book and abacus icons in a (Bioicons could supply them) not added.

## r10 iodine (p40 Fig. 3, electrochemistry)
- G53 no rainbow ("jet") colour map: the in situ IR maps are in viridis. (Arguably right: rainbow maps mislead; the choice should be explicit.)
- G54 a colour bar takes a page box: it cannot sit in the layout beside a heat-map cell, so it was left out. **Done:** `colorbar({ frame, of })` without a box sits beside the frame and its cell makes room.
- G55 no tanh/sinh/cosh in expressions (written out with exp).
- G56 directLabels names `plot` curves only: data lines (dataLine) had their names placed by hand.
- (G34 again) without the simulation snapshot d, the letters run d–h instead of e–i.
- Worked well: three stacked voltammograms in one column, a twin axis with a broken right axis, shaded layers, heat maps from functions.

## Found while closing the text, inset and letter gaps

- G57 the collision check does not see an inset's axes or bars over the parent's points (a first try put r06's density inset on top of the data and passed); insets had to be moved by eye.
- G58 an inset has no background: it cannot cover what is behind it (deliberately, nothing hides data), so it needs empty room; r06's y range was raised to 80 to make some.

## Found outside the replicas

- G59 no 3-D drawing: an exploded isometric view of an instrument (the Flamingo light-sheet microscope in a local
  test project, `examples/test/components/Flamingo.tsx`, not in the repository) had to be a hand-written React
  component with its own 30° projection, boxes, cylinders and outlines, in px without units or checks. Needed: 3-D
  frames with lengths in units (isometric and other axonometric projections, a chosen view), solids (box, cylinder,
  cone, disc, holes) with flat shading from one colour per module, hidden faces ordered correctly, explode offsets
  as parameters (so parts can move apart in a video), guide lines and arrows along 3-D axes, and checks (parts
  that should touch do, exploded parts do not overlap on the page, real dimensions kept to scale).

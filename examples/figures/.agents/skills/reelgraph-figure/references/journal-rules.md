# Journal rules

What each preset checks on export (`preset: '…'` in the diagram), and what you still have to do
yourself. Rules were read from the journals' own pages on the dates given in
`src/core/diagram/presets.ts` of the reelgraph package (`node_modules/reelgraph/…` in a project), which also holds the URLs; journal rules change,
so for a final submission check the current author guide.

## Sizes and type

| Preset | Width (mm) | Max height (mm) | Text (pt) | Lines (pt) | Panel letters |
|---|---|---|---|---|---|
| `nature-single` | 89 | 247 | 5–7 | 0.25–1 | `a` 8 pt bold, lowercase |
| `nature-1.5` | 120–136 | 247 | 5–7 | 0.25–1 | same |
| `nature-double` | 183 | 247 | 5–7 | 0.25–1 | same |
| `science-1` | 90 (21p3 picas) | — | 6–9, at most 3 sizes | ≥ 0.5 | `A` 10 pt bold, capital |
| `science-2` | 183–183.5 (43p4 picas) | — | 6–9, at most 3 sizes | ≥ 0.5 | same |
| `science-legacy-1/2/3` | 57 / 121 / 184 | — | ≥ 5 | ≥ 0.5 | `A` 10 pt bold |
| `cell-single` | 85 | — | 6–8 | 0.5–1.5 | `A` bold, capital |
| `cell-1.5` | 114 | — | 6–8 | 0.5–1.5 | same |
| `cell-double` | 174 | — | 6–8 | 0.5–1.5 | same |
| `elsevier-single/1.5/double` | 90 / 140 / 190 | — | ≥ 6 | ≥ 0.1 | — |
| `ieee-single/double` | 88.9 / 182 | 220 | 9–10 | — | — |

Science's two width sets: the 2025 author preparation guide (v3.0) gives 1 and 2 columns at
21p3 and 43p4 picas (`science-1/2`); the older initial-submission page gives 5.7, 12.1 and 18.4 cm
(`science-legacy-*`). Use `science-1/2` unless the user's journal office says otherwise.

## Setting panel letters per journal

```ts
panelLabels({ of: ['axA', 'axB'] })                          // Nature: a, b — 8 pt bold (default)
panelLabels({ of: ['axA', 'axB'], format: 'A', size: 10 })   // Science: A, B — 10 pt bold
panelLabels({ of: ['axA', 'axB'], format: 'A', size: 8 })    // Cell: A, B — bold, within 6–8 pt
```

Science counts at most three text sizes, panel letters excluded; pick e.g. 7 pt for ticks and
legend, 8 pt for axis titles, and nothing else.

## Fonts

All three journals ask for Arial or Helvetica (Cell: Arial only) and for text that stays text in the
submitted file. ReelGraph figures use Arimo, which has Arial's metrics (same widths, same line
breaks), with Noto Sans SC for Chinese characters. The exported PDF embeds them as TrueType and keeps
text selectable; SVG and PNG are previews with text as outlines. Submit the PDF.

## What no preset can check

- **Colour** (all three journals): avoid red with green as the only distinction; the export prints
  colour suggestions (contrast below 4.5:1, data colours too close in gray or for deuteranopes).
- **Science**: no minor ticks, no grid lines (do not set `minor` on axes for Science).
- **Images and micrographs**: use `picture` with `pixelSize` and a `scaleBar` (scale bars, not
  magnifications); display ranges are linear and apply to the whole image, which is what the journals
  allow without further description; state crops, channel colours and display ranges in the methods
  or caption. At least 300 ppi in print (the export warns below that).
- **Statistics** belong in the caption (see figure-contract.md).
- **RGB**: Cell asks for RGB; PDF and PNG exports are RGB already.

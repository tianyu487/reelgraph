# Figure contract

Plan the figure from the claim it supports, not from the data files you were given or from a
favourite layout. Adapted from nature-figure's figure contract and multi-panel guidance
(Apache-2.0, see NOTICE.md), rewritten for ReelGraph.

## Template

Write this in your notes (or show it to the user when the claim is unclear) before any code:

```text
Claim:            one sentence with a verb
Journal, width:   e.g. Nature double column (183 mm) → preset nature-double
Panels:
  a  question it answers | role (setup / main effect / mechanism / control) | data or model
  b  …
Hero panel:       the one that carries the claim; it gets the most area and the strongest colour
Data:             file per panel, units of every column, where it came from
Statistics:       n and what it counts, centre, error (SD / SEM / 95 % CI), test, correction
Checks:           physical conditions the drawing assumes (become `checks`)
Caption facts:    what the figure cannot say itself
```

## Claim first

- The claim is a finding, not a topic. "The period grows with amplitude beyond 30°" can be drawn and
  checked; "pendulum results" cannot.
- If the user gives data and no claim, state a provisional one from the request, build toward it, and
  say in your reply that it is provisional. Ask only if the claim changes what the figure would be.
- Never draw a conclusion the data does not support. A fit line through four points is not a law;
  a schematic of a mechanism must say it is a model.

## Panels

- One figure, one main claim. Each panel says a different necessary thing; if hiding a panel would
  not weaken the argument, merge it, move it to supplementary material or drop it.
- Usual order: the system or method, the main effect, the mechanism or explanation, controls and
  robustness. Letters follow reading order (left to right, then down).
- Give the hero panel more area (a larger `cols`/`rows` weight in the `layout`, or a cell spanning two
  cells) and quieter colours to controls (gray, thinner lines).
- Panels that compare the same quantity share an axis: `x: { same: 'a' }`, and inner panels hide
  repeated numbers with `labels: false`.
- Paired measurements (same subject before and after) are shown as pairs, not as two independent
  clouds whose overlap hides a consistent change.

## Uncertainty

- Every panel that shows the same kind of aggregate uses the same error definition.
- Fit bands say what they are: `band({ fit, level: 0.95 })` is a 95 % confidence band of the
  curve, `sigma: 1` is ±1σ. Write which in the figure or the caption.
- Fitted values are written with their uncertainty (`{gamma in 1/s:u}`) and how it was obtained
  (`{damp:method}`, in English; `{damp:method_zh}` for a figure in Chinese).

## Caption checklist

ReelGraph does not write captions; give the user these facts to put in theirs:

- A title naming the finding.
- Per panel, one short line in present tense of what is shown.
- n (and whether biological or technical repeats), centre, error definition, test and correction.
- Units and scales not on the axes, and any colour or line-style mapping not in a legend.
- For an illustrative figure: that the data are illustrative.

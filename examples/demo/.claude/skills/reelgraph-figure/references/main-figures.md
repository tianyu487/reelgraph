# Main figures: method overviews and intro teasers

How to draw the schematic figures that papers cite from the introduction and the method section:
a pipeline or architecture overview, a "prior work vs ours" teaser, a training/inference diagram.
The rules below come from looking at 78 such figures in 68 conference papers first posted to arXiv
from October 2024 to January 2026 (by the venue the authors name: AAAI 36 figures, NeurIPS 23,
EMNLP 11, CoRL 3, ICCV 2, ICML 1, KDD 1; all under Creative Commons licences) and from a test in
which an agent drew 26 main figures with ReelGraph from text alone: 11 of 26 passed review, and of
the 71 shortfalls the reviewer traced, 40 were features that exist but were not used well. Three
complete, checked examples are in `main-figure-examples.md`.

A main figure carries no data, so the precision rules shift: every name, symbol, dimension and
number written in it must match the paper text exactly, and every arrow must say something true
about the method. A wrong arrow is a wrong statement.

## 1. Plan before code

Write this in your notes before any object:

```text
Story:        one sentence the reader should get in 5 seconds ("a frozen encoder, a trained adapter,
              then only the head is fine-tuned")
Kind:         method overview | intro comparison | training vs inference | overview + zoom-in
Width:        conference and column (table in §2)
Stages:       2–4 named groups, in reading order
Flow:         left → right (default) or top → bottom; the main path is one straight line
"Ours":       which part is the contribution; it gets the accent colour and bold text
Visual code:  what each fill, edge style and arrow colour means (becomes the key)
Notation:     every symbol, copied from the paper's equations
```

If you only have a brief (no paper), take names and symbols from it verbatim and say in your reply
which ones you could not confirm.

Pick the layout from the kind:

| Kind | Layout seen in the targets |
| --- | --- |
| Method overview | Stage panels left → right, each a light background with a title strip or a dashed group box with its title on the border; one main path through them |
| Intro comparison | Two or three columns side by side: prior work in gray, ours in the accent colour, an outcome line at the bottom (× in red, ✓ in green) |
| Training vs inference | Two rows separated by a dashed rule; the same module drawn in both rows keeps its position and colour |
| Overview + zoom-in | The pipeline on one side, one block's internals in a second panel, joined by two dashed lines |
| Iterative / agent loop | Numbered steps (①②③) around a cycle; the back edge drawn outside the boxes |

## 2. Size and text

| Venue | Full width | One column |
| --- | --- | --- |
| CVPR, ICCV, WACV (IEEE CS) | 174.6 mm (6⅞ in) | 82.55 mm (3¼ in) |
| ICML | 171.45 mm (6.75 in) | 82.55 mm (3¼ in) |
| NeurIPS, ICLR (single column) | 139.7 mm (5.5 in) | — |

Sources: the CVPR author kit and ICML/ICLR/NeurIPS formatting instructions. For other venues read
the template's `\textwidth`. There is no conference `preset` yet, so the export does not check the
size or the text sizes: check them yourself.

- Height: the targets are wide, median width:height 2.1 (10–90 %: 1.15–2.9). A full-width overview
  is usually 55–90 mm tall.
- Draw at the final size: `size` equal to the width it is printed at, so `textSize` is the real
  size. 6–7.5 pt for labels, 7–8 pt bold for stage titles, never below 5 pt; at most three sizes.
- Sentence case labels ("Task head", not "TASK HEAD"); bold only for stage titles and the
  contribution's module names.

## 3. A millimetre page frame

Schematics are easiest in one frame over the whole page whose units are millimetres:

```ts
size: { width: 174, height: 56, unit: 'mm' },
frames: { s: frame({ box: [0, 0, 174, 56], x: { range: [0, 174] }, y: { range: [0, 56], reverse: true } }) },
```

In frame `s` every position and every size is a bare number in mm from the top left
(`center: [44, 26]`, `size: [86, 44]`, `radius: 2`, `r: 2.2`, `step: [3.2, 0]`); writing `'86 mm'`
there is an error. A node's `width`/`height` and a line's `width` are always bare mm / pt.
Chain nodes with `after`/`below` and `gap` so a row stays aligned when one box changes; type
coordinates only for the first box of a row and for shapes that are not nodes.

For a figure of separate panels that need letters, use a `layout` with one such frame per cell
and `panelLabels({ of: ['a', 'b'], format: '(a)' })`: it names schematic frames directly. The
letter sits above the panel, the panel's title goes on its own line below it (an "(a) Title" on one
line is not possible yet; never type the letter into a `label`). A single comparison figure needs
no letters: titles alone ("Retrieve once", "Ours: retrieve, check, retry").

## 4. Colour

Measured on the targets: of the coloured pixels, a median 80 % are light tints (HSL lightness
> 0.75): colour is mostly in fills, rarely in lines or text. Each figure uses 3–4 hue families
(median); light blue appeared in 59 of 78 figures, orange in 49, red in 32, yellow in 29.

- One hue per role, the same role in the same hue across panels and across the paper's figures.
- A box is a light fill with an edge of the same hue, darker: fill around HSL lightness 0.9, edge
  around 0.4–0.55. Text stays black or near-black on it (the colour audit checks contrast).
- Saturated colour only for small accents: the loss, the one path that matters, ✓ / ×.
- A coloured or dashed thing that means something gets a key (§6).

A palette that has worked (pairs are fill / edge):

| Role | Fill | Edge |
| --- | --- | --- |
| Trainable / ours | `#FCE3CF` | `#D9822B` |
| Frozen (with `dash: '2 1'` on the edge) | `#DCE8F5` | `#4A7AB0` |
| Data, inputs, outputs | `#F2F2F2` | `#8C8C8C` |
| Ours in a comparison | `#DDEFE0` | `#3B8A4F` |
| Stage panel background / title strip | `#F7F9FC` / `#C9D3E0` | `#C9D3E0` |
| Loss, error, "wrong" | white | `#B03A2E` |

Every filled shape gets a `stroke`: without one it is outlined in black. A title strip gets
`stroke` equal to its `fill`.

## 5. Elements

All of these pass `check`; the full code is in `main-figure-examples.md`.

- **Module**: `node({ frame: 's', at, text, shape: 'round', width, height, fill, stroke, lineWidth: 0.6 })`;
  `weight: 700` for the contribution. Text in two lines with `'\n'`.
- **Encoder / decoder trapezoid**: `polygon({ frame: 's', points: [[23, 23], [35, 26], [35, 34], [23, 37]], … })`
  plus a centred `label`. Connect to its edge midpoints with coordinates (a polygon has no node
  anchors).
- **× N stack**: two `rect` copies offset by 1 mm up-right, declared before the node, and a `label` '×N'.
- **Token or feature row**: `repeat({ of: rect({ frame: 's', center: [40, 30], size: [2.6, 4], … }), count: 4, step: [3.2, 0] })`.
  Work out its ends (first centre − half width, last centre + half width) before drawing arrows to it.
- **Stage panel**: a light `rect` with `radius: 2`, then a title strip `rect` and a bold `label`
  on it (`anchor: 'middle', baseline: 'middle'`).
- **Dashed group with its title on the border**: `rect({ …, fill: 'none', dash: '1.6 1' })`, then a white
  `rect` about 2 mm wider than the title over the top edge, then the `label`. Shapes drawn later
  hide the line under them, so the check passes.
- **Step badge**: a dark `circle` (`r: 2.2`) and a white bold `label` centred on it.
- **Operator (⊕, ×, ⊙)**: a small `node({ shape: 'ellipse', text: '+' … })` that the arrows end on
  with `connector`. When a straight wire passes through it, write the node after the wire: its fill
  hides the wire there, and the check does not count it as crossing the text (no `overlap: true`).
- **Back edge / loop**: `connector({ from: 'c2.right', to: 'd2.right', route: 'elbow' })` between two
  boxes in one column goes out 3 mm to the right and back. A straight connector or a hand-drawn line
  along an outline in a like colour fails the check (`自动的连线贴边检查`); move it off the outline.
- **Link between panels** (weights reused, features passed on): a dashed `polyline` above the boxes
  and a short `connector` into the target, with a small gray `label` on the horizontal part, inside
  one panel (text across a panel edge fails the collision check).
- **Outcome marks**: `✓` and `×` are in the font, with coloured bold text ("✓ grounded answer").
  `✗ ✕ ✘ ✔ ❄ 🔥 ⋮ ⊖ ↻` are not (the export stops on them); ✓ ⊕ ⊗ ⊙ × ★ ◆ ① ② ③ → ⇒ ↑ ⋯ ∑ are.
- **Frozen / trainable**: no snowflake or flame glyph exists. Show the state by the box's colour and
  edge (frozen: cool fill, dashed edge; trainable: warm fill, solid edge) and explain both in the key.
- **Formulas**: `$L_{\mathrm{rec}}$`, `$\hat{y}$`, `$\sum_i x_i$`, `$\boldsymbol{\theta}$`, `⊕ ⊗ ∀ ⇒`,
  `$\|x\|$` and `\left(x\right)` are set in the text font. `\mathcal`, `\mathbb`, `\mathfrak`, `\mathtt`,
  `\succ`, `\exists`, `\mapsto`, `\Big` and `\left` around a fraction work, but switch the whole formula
  to the serif TeX font; write `L` or a word instead where the paper allows. Symbols outside the
  formula fonts (Cyrillic, for one) stop the figure with a message naming them.
- **Images and samples** (photos, generated samples, point clouds): the author's own files through
  `images` + `imageFrame` + `picture`. Never draw a fake sample; a gray `node` saying "image" is only
  for a draft and must be named in your reply.
- **Icons**: Bioicons only (`npx reelgraph icons search database` finds `database`, `Document`, both
  CC0). No company logos (they are trademarks), no drawn icons.

## 6. The key

Write a small key whenever fill, edge style or arrow colour carries meaning: a 5 × 3 mm `rect` sample
in the same style plus a `label`, in one row at the bottom or top right, outside the panels. One
entry per meaning; nothing that is self-explanatory.

## 7. Arrows

- The main path is straight and in the reading direction; side paths branch off at right angles
  (`route: 'elbow'` or `'corner'`).
- Every arrow starts and ends on an outline (`connector` between nodes). When one end is a polygon,
  a token row or a point, compute that point; then look at the export to see it lands there. A `line`
  fixed at one end whose arrow stops 0.3–3 mm short of a box fails the check (left hanging); an arrow
  head running into text fails the collision check.
- Black or dark gray for data flow. A coloured arrow marks a different kind of flow (loss,
  gradient, inference) and is in the key; dashed means optional, at inference only, or "copied".
- Label an arrow only when the transfer is not obvious ("weak", "enough", "trained adapter").

## 8. Before you deliver

`check` cannot see these; open the PNG and go through them:

1. The story sentence can be read off the figure without the caption.
2. The contribution is the most visible thing (accent colour, bold, or its own panel).
3. Every arrow ends on the box it means (not on its neighbour, not inside a token row). The check
   catches arrows left a little short and lines along outlines, not arrows on the wrong box.
4. Rows and columns line up; spacing between boxes is even; panels have the same inner margin.
5. Nothing is left as a placeholder without saying so.
6. Names, symbols and numbers match the paper word for word; nothing is made up to fill space.
7. All text ≥ 6 pt at print size, at most three sizes, at most four hue families, a key for every code.

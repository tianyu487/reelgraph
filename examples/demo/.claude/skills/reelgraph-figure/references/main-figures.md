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
| ACL, EMNLP, NAACL | 160 mm | 77 mm |
| AAAI | 177.2–177.8 mm (6.975–7 in) | 83.82–84.14 mm (3.3–3.3125 in) |
| ACM sigconf (KDD, SIGIR, WWW, CHI) | 177.94 mm (506.3 pt) | 84.75 mm (241.1 pt) |

Sources: the CVPR author kit and ICML/ICLR/NeurIPS, *ACL and AAAI formatting instructions, and the acmart
class (sigconf as compiled: 506.295 pt × 626 pt, columns 241.147 pt). Set the matching `preset` (`cvpr-double`, `cvpr-single`, `icml-double`, `icml-single`,
`neurips`, `acl-double`, `acl-single`, `aaai-double`, `aaai-single`, `acm-double`, `acm-single`): the export then
checks width and height. Pick the preset from the width asked for, not from the field: a brief or target of
about 6.75–7 in (171–178 mm) is a two-column venue's full width (`icml-double`, `cvpr-double`, `aaai-double`,
`acm-double`), and drawing it at NeurIPS's 5.5 in shrinks every text and line by a fifth; use `neurips` only when the
paper is for NeurIPS/ICLR. No conference gives figure text sizes, so keep to the sizes below yourself (`check`
suggests where an object's text is all under 5 pt).

- Height: the targets are wide, median width:height 2.1 (10–90 %: 1.15–2.9). A full-width overview
  is usually 55–90 mm tall.
- Draw at the final size: `size` equal to the width it is printed at, so `textSize` is the real
  size. 7–9 pt for labels, stage titles and the contribution's module names bold and about 1.4× the labels
  (10–12 pt), never below 6 pt; at most three sizes. Text that is all one small size reads as machine-made
  (`check` says so); if the labels do not fit at 7 pt, there are too many of them.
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
Chain nodes with `after`/`below` and `gap` (or `arrange`) so a row stays aligned when one box changes;
type coordinates only for the first box of a row and for shapes that are not nodes. Place a label
by a box with a moved anchor ('enc.bottom + 1.5 mm'), not by coordinates.

For a figure of separate panels that need letters, use a `layout` with one such frame per cell
and `panelLabels({ of: ['a', 'b'], format: '(a)' })`: it names schematic frames directly. The
letter sits above the panel, the panel's title goes on its own line below it (an "(a) Title" on one
line: `titles: ['Pretraining', 'Fine-tuning']`; never type the letter into a `label`). A single comparison figure needs
no letters: titles alone ("Retrieve once", "Ours: retrieve, check, retry").

## 4. Colour and look

Start from a look, not from the palette below. In blind tests readers picked our rebuilt figures out of pairs
18 times in 20, not because they were worse but because every one shared the same house style (pastel fill with a
same-hue edge, thin grey lines, dashed rounded group frames, small uniform Arial, right-angle arrows, a little
explanation everywhere), while people's figures each have their author's habits. Choose the look that fits the
paper's field and the brief's description, and vary it between figures:

```ts
import { look } from 'reelgraph/diagram';
const L = look('latex');           // L.style for the diagram, L.palette for fills
diagram({ size, style: L.style, objects: { … fill: L.palette[0] … } })
```

| Look | What it is | Typical of |
| --- | --- | --- |
| `latex` | serif text and TeX formulas, square boxes, thin black outlines, white or light grey | theory and ML papers drawn in TikZ |
| `office` | Carlito (Calibri) text, solid dark-blue/orange boxes, white bold text, thick grey arrows | applied papers drawn in PowerPoint |
| `bold` | large bold labels, outline-free rounded boxes, thick curves | ICML/NeurIPS figure 1s, talk-style teasers |
| `blocks` | saturated blocks with black outlines, tensor slabs (`depth`) | vision and time-series architectures |
| `bands` | Source Sans text, tinted stage bands (`stages`) named in bold at the foot | bioinformatics, agent and systems papers |
| `mono` | greys only, one accent colour | black-and-white journals, minimalist authors |
| `sketch` | Source Sans text, light fills, dark grey outlines, light solid group panels, curved arrows | Figma / draw.io figures |
| `plain` | the old default described below | — |

`style.defaults` sets more per object type (`{ node: { lineWidth: 1 }, connector: { width: 1.2 } }`); `style.family:
'serif'` alone switches the text to Source Serif 4. When the brief describes the original's look (serif, colours,
3-D blocks, photos), follow it over any look.

Further habits that give generated figures away, which `check` points out where it can:

- A credit, licence or link inside the figure: it goes in the paper's caption.
- Explanations on every step ("each kernel slides along the trend", "not inspected"): leave out what the brief
  does not ask for; the caption and the text explain.
- More than two dashed group frames: group with `stages` bands, a light solid panel or white space instead.
- Every arrow orthogonal: people use straight arrows and curves (`route: 'curve'`, `bend`) at least as often.
- Flat icons where the original has pictures: put the picture in a node (`images: { x: image(png) }`,
  `node({ image: 'x', width })`), or a 3-D block (`depth`) for a tensor, rather than a small line icon. When the
  picture is not at hand, `node({ placeholder: 'photo' | 'video' | 'render', width })` marks where it goes and
  `check` reminds you; never draw a fake photo.
- One font everywhere: the looks set different ones (`latex` serif, `office` Carlito, `bands`/`sketch` Source Sans 3);
  `style.family: 'serif' | 'carlito' | 'sourcesans'` sets one yourself.

The rest of this section describes the `plain` look.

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
- **Encoder / decoder trapezoid**: `node({ shape: 'trapezoid', taper: 'right', text: 'Encoder' })` (narrowing to
  the right; `'left'` for a decoder). Connectors reach it like any node. `shape: 'cylinder'` is a database or
  memory, `shape: 'arrow'` a block arrow.
- **× N stack**: `node({ …, stack: 3 })` draws two copies behind it; a `label({ at: 'k.right + 2 mm', text: '×N' })`.
- **Token or feature row**: `tokens({ at, items: ['[CLS]', 'The', 'cat'] })`, or `tokens({ at, count: 6, text: 'x_{#}',
  ellipsis: 4, box: [3, 4] })` for numbered boxes with a '⋯'; arrows reach the row (`connector({ from: 'tk', … })`)
  or one box ('tk.top2').
- **Attention or causal mask, patch grid**: `matrix({ at, rows: ['1000', '1100', '1110', '1111'], colors: { 1: …, 0: … },
  cell: 3, rowLabels, colLabels })`.
- **A row or column of modules**: `arrange({ items: ['a', 'b', 'c'], at, origin: 'left', gap: 6 })` (or `step` for
  equal centre distances, `align: 'top'`); one changed box keeps the rest in line.
- **Stage panel**: `panel({ frame: 's', at, width, height, title: '<b>Stage 1</b> Pretraining', headerFill: '#DCE6F2' })`,
  written before its contents, which are placed by its body anchors (`'p.bodyTopLeft'`, `'p.bodyCenter'`). The same
  block once per stage: a `facets` entry with a frame of x and y ranges, objects joined by `[[@key]]`.
- **Zoom-in**: `expand({ from: 'roi', to: 'detail' })` draws the two gray dashed lines from a region's corners to the
  enlarged panel (`fill` shades the band, `outline: true` boxes the region).
- **Legend of a schematic**: `key({ at, entries: [{ swatch: 'box', fill: 'blue', text: 'Frozen' }, { swatch: 'arrow',
  fill: 'red', text: 'Gradient' }, { swatch: 'dash', text: 'Skip' }] })`.
- **Embedding cloud, clusters**: `scatter({ points, marker, size })` (illustrative, say so) and `hull({ points | of,
  padding })` round each cluster. **Graphs and molecules**: `graph({ nodes, edges, directed })`, `molecule({ atoms,
  bonds, labels: true })`. **Heat map of a matrix**: `matrix({ values, colormap, range })`.
- **Formula with a matrix**: `arrange({ items: ['lhs', 'mat', 'rhs'], at, place: 'all', gap: 1.5 })` with two labels
  and a matrix, centred as a whole on `at`.
- **Long captions in boxes**: `node({ width: 28, wrap: true, text })`, `label({ maxWidth: 30, text })` (or
  `fit: 'shrink'`, never below 5 pt). **Radial layouts**: `repeat({ of, count, around, angle })`; a glow or a
  sphere: `fill: { gradient: [...], space: 'object', shape: 'radial' }`.
- **Dashed group**: `group({ members: ['enc', 'proj'], text: 'Vision encoder', padding: 3 })` sizes itself to its
  members, draws beneath them (gray dashed; `dash: false`, `fill`, `stroke` to change) and can hold other groups;
  connectors and `after`/`below` reach it. A title on the border: `textAt: 'aboveLeft'` puts it over the box.
- **Step badge**: a dark `circle` (`r: 2.2`) and a white bold `label` centred on it.
- **Operator (⊕, ×, ⊙)**: a small `node({ shape: 'circle', text: '⊕' … })` that the arrows end on
  with `connector`. When a straight wire passes through it, write the node after the wire: its fill
  hides the wire there, and the check does not count it as crossing the text (no `overlap: true`).
- **Back edge / loop**: `connector({ from: 'c2.right', to: 'd2.right', route: 'elbow' })` between two
  boxes in one column goes out 3 mm to the right and back. A straight connector or a hand-drawn line
  along an outline in a like colour fails the check (`自动的连线贴边检查`); move it off the outline.
- **Skip / residual connection**: `connector({ from: 'x', to: 'add', route: 'over' })` goes up out of x, 3 mm
  (`clearance`) above every box in its way (a row further up is left alone), and down into the target. `route:
  'curve'` for a curved link (`bend` mm for one bow); `to: ['e1', 'e2', 'e3']` fans one connector out to several boxes
  (a trunk splitting `via` of the way); `shift: 1.2` separates a pair running both ways (straight or elbow); `via: 0.3`
  moves an elbow's turn. A box's own repeat: `connector({ from: 'blk', to: 'blk', side: 'right', text: '×N' })`.
- **Any other path**: `polyline({ points, arrow: 'end' })` whose points come from anchors, never typed coordinates:
  `['enc.top', ['enc.center', 'head.top - 3 mm'], ['head.center', 'head.top - 3 mm'], 'head.top']` takes each point's x
  from one anchor and y from another, so the path stays on the boxes when they move. A connector also ends on a
  label, a brace, a table or a plot frame (by name).
- **Text on an arrow**: `text` with `textAt: 0.3` (of the route's length) and `textSide: 'above'`; or a `label` with
  `background: 'white'` set on the line.
- **Link between panels** (weights reused, features passed on): a dashed `polyline` above the boxes
  and a short `connector` into the target, with a small gray `label` on the horizontal part, inside
  one panel (text across a panel edge fails the collision check).
- **Outcome marks**: ✓ ✗ ✔ ✘ ❌ ✅ ★ ⓪ ① ② ③ Ⅱ ☺ ☹ ↻ → ⇒ ⋯ ⋮ all draw; colour, weight, underline and highlight
  inline: `'<color green><b>✓</b> grounded</color> answer'`, `'Match <u><i>jointly</i></u>'`, `'<mark yellow>new</mark>'`.
  Emoji other than ❄ 🔥 ⚡ 🔒 are not available (the export stops on them).
- **Frozen / trainable**: '❄' and '🔥' in the module's text (`'Encoder ❄'`, `'<color #D55E00>LoRA 🔥</color>'`),
  or the colour and edge of the box; explain them in the key either way.
- **Formulas**: `$\mathcal{L}_{\mathrm{rec}}$`, `$z \sim \mathcal{N}(0, I)$`, `$W \in \mathbb{R}^{d \times k}$`,
  `$\hat{y}$`, `$x_1^*$`, `$\sum_i x_i$`, `$\boldsymbol{\theta}$`, `$C \subseteq \exists R.D$`, `$f \circ g$`,
  `$\langle q, k \rangle$`, `$\|x\|$` and `\left(x\right)` are set in the text font. `\mathtt`, `\Big`, `\left`
  around a fraction and `\widehat` over several letters switch the formula to the serif TeX font. Symbols
  outside the formula fonts (Cyrillic, for one) stop the figure with a message naming them.
- **Tensors and feature maps**: `node({ …, depth: 4 })` (a block), `tokens({ …, depth: 1.5 })` or `stack: 3` (a batch),
  `matrix({ …, depth: 2, highlight: ['r1c1'] })`; a `brace` from 'tok.bottomLeft1' to 'tok.bottomRight3' spans boxes.
- **Small pictures that are not data**: `sparkline({ at, size: [16, 6], fn: 'exp(-2 * x) * sin(20 * x)' })` (a signal),
  `kind: 'bars'` with `values` (a distribution), `kind: 'area'`; `neurons({ sizes: [3, 5, 2] })` (an MLP);
  `ellipse({ rx, ry, rotate })`. Say in the caption that such shapes are schematic.
- **Images and samples** (photos, generated samples, point clouds): the author's own files through
  `images` + `imageFrame` + `picture`. Never draw a fake sample; a gray `node` saying "image" is only
  for a draft and must be named in your reply.
- **Icons**: the built-in line icons by name, no declaration (`icon({ icon: 'database', width: 6, stroke: … })`:
  database, document, image, text, chat, user, robot, model, layers, network, brain, search, globe, cloud, server,
  chart, code, camera, video, audio, table, … — the list is in AGENTS.md), or Bioicons (`npx reelgraph icons search`).
  No company logos (they are trademarks), no icons drawn by hand.

## 6. The key

Write a small key whenever fill, edge style or arrow colour carries meaning: a 5 × 3 mm `rect` sample
in the same style plus a `label`, in one row at the bottom or top right, outside the panels. One
entry per meaning; nothing that is self-explanatory.

## 7. Arrows

- The main path is straight and in the reading direction; side paths branch off at right angles
  (`route: 'elbow'` or `'corner'`) or bow round (`route: 'curve'` with `bend`), whichever the look and the
  original use; a long skip or feedback path usually reads better as a curve.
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
7. All text ≥ 6 pt at print size, at most three sizes with the titles clearly larger, at most four hue families,
   a key for every code.
8. Set it beside a real figure from the same venue: if it is the one that looks generated, change the look,
   take out explanations, make the titles bigger.

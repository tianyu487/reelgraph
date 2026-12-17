# Main figure examples

Four figures that follow `main-figures.md`. The first three draw trapezoids, stacks, token rows and dashed
groups from plain shapes; the last uses the built-in forms (`shape: 'trapezoid'`, `stack`, `group`,
`arrange`, `route: 'under'`, built-in icons, ❄ 🔥) that do the same with less code. Prefer the built-in forms. Each passes `npx reelgraph check` and the type check
as written; copy the patterns, not the content (the method and its names are made up for the example).
Register a figure in `video.tsx` (`assets: { exMethod }`) before `check` or `figure` can find it.

## Method overview (full width, CVPR/ICCV)

Two stage panels with title strips, a frozen encoder drawn as a trapezoid, a token row, a trainable
module stacked × N, a loss, step badges, a dashed link carrying the trained module into stage 2, and
a key for the fill/edge code.

```ts
import { circle, connector, diagram, frame, label, node, polygon, polyline, rect, repeat } from 'reelgraph/diagram';

// Palette: light fill + darker edge of the same hue (one hue per role).
const TRAIN = { fill: '#FCE3CF', stroke: '#D9822B' }; // trainable modules (warm)
const FROZEN = { fill: '#DCE8F5', stroke: '#4A7AB0', dash: '2 1' }; // frozen modules (cool, dashed edge)
const DATA = { fill: '#F2F2F2', stroke: '#8C8C8C' }; // inputs / outputs
const BOX = { shape: 'round' as const, size: 7, lineWidth: 0.6, height: 8 };

export const exMethod = diagram({
  label: 'Example: method overview',
  alt: 'Two-stage method: stage 1 pre-trains an adapter on a frozen encoder; stage 2 fine-tunes the head with the adapter frozen.',
  size: { width: 174, height: 56, unit: 'mm' },
  style: { textSize: 7 },
  // One frame over the whole page whose units are millimetres: every position below is "x, y in mm from the top left".
  frames: { s: frame({ box: [0, 0, 174, 56], x: { range: [0, 174] }, y: { range: [0, 56], reverse: true } }) },
  objects: {
    // ── stage panels: light background, title strip on top ─────────────────────
    p1: rect({ frame: 's', center: [44, 26], size: [86, 44], radius: 2, fill: '#F7F9FC', stroke: '#C9D3E0', width: 0.6 }),
    p1h: rect({ frame: 's', center: [44, 7.5], size: [86, 7], radius: 2, fill: '#C9D3E0', stroke: '#C9D3E0' }),
    p1t: label({ frame: 's', at: [44, 7.5], text: 'Stage 1 · Adapter pre-training', anchor: 'middle', baseline: 'middle', weight: 700, size: 7.5 }),
    p2: rect({ frame: 's', center: [131, 26], size: [82, 44], radius: 2, fill: '#FBF8F3', stroke: '#E2D3BE', width: 0.6 }),
    p2h: rect({ frame: 's', center: [131, 7.5], size: [82, 7], radius: 2, fill: '#E2D3BE', stroke: '#E2D3BE' }),
    p2t: label({ frame: 's', at: [131, 7.5], text: 'Stage 2 · Task fine-tuning', anchor: 'middle', baseline: 'middle', weight: 700, size: 7.5 }),

    // ── stage 1: image → frozen encoder → tokens → trainable adapter (×N) → loss ──
    img: node({ frame: 's', at: [12, 30], text: 'image\n$x$', ...BOX, ...DATA, width: 12, height: 12 }),
    enc: polygon({ frame: 's', points: [[23, 23], [35, 26], [35, 34], [23, 37]], ...FROZEN, width: 0.6 }),
    encT: label({ frame: 's', at: [29, 30], text: 'Encoder', anchor: 'middle', baseline: 'middle', size: 6.5 }),
    // a token sequence: one cell repeated
    tok: repeat({ of: rect({ frame: 's', center: [40, 30], size: [2.6, 4], fill: '#B9D3EE', stroke: '#4A7AB0', width: 0.4 }), count: 4, step: [3.2, 0] }),
    // ×N stack: two offset copies behind the module
    st2: rect({ frame: 's', center: [67, 28], size: [18, 9], radius: 1.5, ...TRAIN, width: 0.6 }),
    st1: rect({ frame: 's', center: [66, 29], size: [18, 9], radius: 1.5, ...TRAIN, width: 0.6 }),
    ada: node({ frame: 's', at: [65, 30], text: 'Adapter', ...BOX, ...TRAIN, width: 18, height: 9, weight: 700 }),
    xN: label({ frame: 's', at: [76.5, 23.5], text: '×N', size: 6.5 }),
    loss1: node({ frame: 's', at: [65, 42], text: '$L_{\\mathrm{rec}}$', ...BOX, fill: 'white', stroke: '#B03A2E', width: 12 }),
    // arrows
    a1: connector({ frame: 's', from: 'img', to: [23, 30] }),
    a2: connector({ frame: 's', from: [35, 30], to: [38.7, 30] }),
    a3: connector({ frame: 's', from: [51, 30], to: 'ada' }),
    a4: connector({ frame: 's', from: 'ada', to: 'loss1', stroke: '#B03A2E' }),
    // step badge
    b1: circle({ frame: 's', center: [6, 42], r: 2.2, fill: '#33475B' }),
    b1t: label({ frame: 's', at: [6, 42], text: '1', anchor: 'middle', baseline: 'middle', color: 'white', weight: 700, size: 6.5 }),
    b1n: label({ frame: 's', at: [10, 42], text: 'reconstruct masked tokens', baseline: 'middle', size: 6.5, color: '#33475B' }),

    // ── stage 2: same encoder and adapter frozen, a new head trained ──
    enc2: node({ frame: 's', at: [104, 30], text: 'Encoder', ...BOX, ...FROZEN, width: 16 }),
    ada2: node({ frame: 's', after: 'enc2', gap: 6, text: 'Adapter', ...BOX, ...FROZEN, width: 16 }),
    head: node({ frame: 's', after: 'ada2', gap: 6, text: 'Task head', ...BOX, ...TRAIN, width: 18, weight: 700 }),
    out: node({ frame: 's', below: 'head', gap: 5, text: 'prediction $\\hat{y}$', ...BOX, ...DATA, width: 20 }),
    c1: connector({ frame: 's', from: 'enc2', to: 'ada2' }),
    c2: connector({ frame: 's', from: 'ada2', to: 'head' }),
    c3: connector({ frame: 's', from: 'head', to: 'out' }),
    // the trained adapter is carried into stage 2: up, across, down (polyline + a short arrow)
    hand: polyline({ frame: 's', points: [[67, 23.5], [67, 17], [126, 17]], dash: '2 1.2', stroke: '#6E6E6E' }),
    handA: connector({ frame: 's', from: [126, 17], to: 'ada2', dash: '2 1.2', stroke: '#6E6E6E' }),
    handT: label({ frame: 's', at: [93, 15.2], text: 'trained adapter', size: 6, color: '#6E6E6E' }),
    b2: circle({ frame: 's', center: [94, 42], r: 2.2, fill: '#33475B' }),
    b2t: label({ frame: 's', at: [94, 42], text: '2', anchor: 'middle', baseline: 'middle', color: 'white', weight: 700, size: 6.5 }),
    b2n: label({ frame: 's', at: [98, 42], text: 'reuse the adapter, train the head', baseline: 'middle', size: 6.5, color: '#33475B' }),

    // ── key for the visual code (bottom right, outside the panels) ──
    kTrain: rect({ frame: 's', center: [104, 52.5], size: [5, 3], ...TRAIN, width: 0.6 }),
    kTrainT: label({ frame: 's', at: [108, 52.5], text: 'trainable', baseline: 'middle', size: 6.5 }),
    kFroz: rect({ frame: 's', center: [126, 52.5], size: [5, 3], ...FROZEN, width: 0.6 }),
    kFrozT: label({ frame: 's', at: [130, 52.5], text: 'frozen', baseline: 'middle', size: 6.5 }),
  },
});
```

## Intro comparison (one column)

Prior work in gray, ours in the accent colour, a back edge drawn outside the boxes, outcome lines
with ✓ and ×.

```ts
import { connector, diagram, frame, label, node, polyline, rect } from 'reelgraph/diagram';

const BOX = { shape: 'round' as const, size: 6.5, lineWidth: 0.5, height: 6.5 };
const GRAY = { fill: '#EFEFEF', stroke: '#9A9A9A' };
const OURS = { fill: '#DDEFE0', stroke: '#3B8A4F' };

export const exTeaser = diagram({
  label: 'Example: intro comparison',
  alt: 'Prior methods retrieve once and answer; ours retrieves, checks the evidence and retrieves again when it is weak.',
  size: { width: 82.5, height: 58, unit: 'mm' },
  style: { textSize: 6.5 },
  frames: { s: frame({ box: [0, 0, 82.5, 58], x: { range: [0, 82.5] }, y: { range: [0, 58], reverse: true } }) },
  objects: {
    // two columns; "ours" gets the coloured panel, the baseline stays gray
    l: rect({ frame: 's', center: [20, 29], size: [38, 56], radius: 2, fill: '#F7F7F7', stroke: '#DDDDDD', width: 0.5 }),
    lt: label({ frame: 's', at: [20, 5], text: 'Retrieve once', anchor: 'middle', baseline: 'middle', weight: 700 }),
    r: rect({ frame: 's', center: [61.5, 29], size: [40, 56], radius: 2, fill: '#F3FAF4', stroke: '#3B8A4F', width: 0.8 }),
    rt: label({ frame: 's', at: [61.5, 5], text: 'Ours: retrieve, check, retry', anchor: 'middle', baseline: 'middle', weight: 700, color: '#2E6B3D' }),

    q1: node({ frame: 's', at: [20, 13], text: 'question', ...BOX, ...GRAY, width: 24 }),
    d1: node({ frame: 's', below: 'q1', gap: 4, text: 'retrieve top-k', ...BOX, ...GRAY, width: 24 }),
    g1: node({ frame: 's', below: 'd1', gap: 4, text: 'generate', ...BOX, ...GRAY, width: 24 }),
    o1: node({ frame: 's', below: 'g1', gap: 4, text: 'answer', ...BOX, fill: 'white', stroke: '#B03A2E', width: 24 }),
    e1: connector({ frame: 's', from: 'q1', to: 'd1' }),
    e2: connector({ frame: 's', from: 'd1', to: 'g1' }),
    e3: connector({ frame: 's', from: 'g1', to: 'o1' }),
    bad: label({ frame: 's', at: [20, 53], text: '× unsupported claim', anchor: 'middle', color: '#B03A2E', weight: 700 }),

    q2: node({ frame: 's', at: [56, 13], text: 'question', ...BOX, ...GRAY, width: 22 }),
    d2: node({ frame: 's', below: 'q2', gap: 4, text: 'retrieve top-k', ...BOX, ...OURS, width: 22 }),
    c2: node({ frame: 's', below: 'd2', gap: 4, text: 'check evidence', ...BOX, ...OURS, width: 22, weight: 700 }),
    o2: node({ frame: 's', below: 'c2', gap: 4, text: 'answer', ...BOX, fill: 'white', stroke: '#3B8A4F', width: 22 }),
    f1: connector({ frame: 's', from: 'q2', to: 'd2' }),
    f2: connector({ frame: 's', from: 'd2', to: 'c2' }),
    f3: connector({ frame: 's', from: 'c2', to: 'o2', text: 'enough' }),
    // the loop back: weak evidence → retrieve again (elbow around the right side)
    loop: polyline({ frame: 's', points: ['c2.right', [72, 34], [72, 23.5]], stroke: '#3B8A4F' }),
    loopA: connector({ frame: 's', from: [72, 23.5], to: 'd2', stroke: '#3B8A4F' }),
    loopT: label({ frame: 's', at: [73, 28.75], text: 'weak', baseline: 'middle', color: '#2E6B3D' }),
    good: label({ frame: 's', at: [61.5, 53], text: '✓ grounded answer', anchor: 'middle', color: '#2E6B3D', weight: 700 }),
  },
});
```

## Dashed group with its title on the border

```ts
import { diagram, frame, label, node, rect } from 'reelgraph/diagram';
export const exGroup = diagram({
  label: 'Example: dashed group with its title on the border',
  alt: 'A dashed group box titled Retrieval around two nodes.',
  size: { width: 60, height: 26, unit: 'mm' },
  style: { textSize: 6.5 },
  frames: { s: frame({ box: [0, 0, 60, 26], x: { range: [0, 60] }, y: { range: [0, 26], reverse: true } }) },
  objects: {
    grp: rect({ frame: 's', center: [30, 14.5], size: [56, 19], radius: 2, fill: 'none', stroke: '#7A7A7A', dash: '1.6 1', width: 0.6 }),
    // a white patch behind the title hides the dashed edge under it (drawn after the box)
    gpatch: rect({ frame: 's', center: [30, 5], size: [14, 3], fill: 'white', stroke: 'white' }),
    gt: label({ frame: 's', at: [30, 5], text: 'Retrieval', anchor: 'middle', baseline: 'middle', weight: 700 }),
    a: node({ frame: 's', at: [17, 15], text: 'query', shape: 'round', width: 16, height: 6.5, fill: '#DCE8F5', stroke: '#4A7AB0', lineWidth: 0.5 }),
    b: node({ frame: 's', after: 'a', gap: 10, text: 'retriever', shape: 'round', width: 16, height: 6.5, fill: '#DCE8F5', stroke: '#4A7AB0', lineWidth: 0.5 }),
  },
});
```

## Built-in forms (full width, CVPR)

An image through a frozen encoder and N trained adapter blocks with a residual connection, a frozen LLM
and the answer: one `arrange` places the row, `group` boxes the vision branch, `route: 'under'` draws the
residual connection, and the conference `preset` checks the size.

```ts
import { arrange, connector, diagram, group, icon, label, node, tokens } from 'reelgraph/diagram';

const FROZEN = { fill: '#DCE8F5', stroke: '#4A7AB0' };
const TRAIN = { fill: '#FBE3D2', stroke: '#C8642B' };

export const exNew = diagram({
  label: 'Adapter tuning with a frozen encoder (built-in shapes, groups and arrangements)',
  alt: 'An image passes a frozen encoder; its tokens go through N trained adapter blocks with a residual connection into a frozen LLM that writes the answer.',
  size: { width: 174.625, height: 28, unit: 'mm' },
  preset: 'cvpr-double',
  style: { textSize: 7 },
  objects: {
    img: icon({ icon: 'image', width: 7, text: 'Image', size: 6.5 }),
    enc: node({ text: 'Encoder ❄', shape: 'trapezoid', taper: 'right', ...FROZEN }),
    ada: node({ text: '<b>Adapter</b> 🔥', stack: 3, ...TRAIN }),
    add: node({ text: '⊕', shape: 'circle' }),
    llm: node({ text: 'LLM ❄', width: 18, height: 12, ...FROZEN }),
    ans: icon({ icon: 'chat', width: 7, text: 'Answer', size: 6.5 }),
    row: arrange({ items: ['img', 'enc', 'ada', 'add', 'llm', 'ans'], at: ['6 mm', '15 mm'], origin: 'left', gap: 14 }),
    n: label({ at: 'ada.topRight + (3 mm, -2 mm)', text: '×N', baseline: 'bottom' }),
    model: group({ members: ['enc', 'ada', 'add'], text: 'Vision branch', textAt: 'aboveLeft', padding: 4.5 }),
    c1: connector({ from: 'img', to: 'enc' }),
    c2: connector({ from: 'enc', to: 'ada' }),
    c3: connector({ from: 'ada', to: 'add' }),
    c4: connector({ from: 'add', to: 'llm' }),
    c5: connector({ from: 'llm', to: 'ans' }),
    skip: connector({ from: 'enc', to: 'add', route: 'under', clearance: 2, text: 'residual', size: 6 }),
  },
});
```

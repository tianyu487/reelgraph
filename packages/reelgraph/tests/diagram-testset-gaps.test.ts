/**
 * Gaps found by the 20-figure test set of conference method figures: mixed anchors, connectors to any object,
 * fan-outs that elbow by default, `via`, shifted elbows, skip connections that only clear what is in their
 * way, loops, label placement, starts inside the target; arc arrows; label backgrounds, underline and
 * highlight; groups that grow for their title; braces over cells and upright brace text; token stacks and
 * blocks, matrix blocks and highlights, block nodes; ellipses and mm radii; sparklines and dense layers;
 * axes without ticks; checks for overlapping groups, lines through boxes and tiny text; ACM presets.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  arc, axes, brace, buildFigure, circle, compileDiagram, connector, diagram, ellipse, frame, group, label, markFaceSourcesSet, matrix,
  neurons, node, polyline, prepareDiagram, rect, setFaceSources, sparkline, table, tokens, type DiagramAsset,
} from '../src/core/diagram';
import { PT } from '../src/core/diagram/build';
import { layoutNotes } from '../src/core/diagram/audit';
import { PRESETS } from '../src/core/diagram/presets';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { fontText } from '../src/core/diagram/text';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 120, height: 70, unit: 'mm' } as const;
const S = { s: frame({ box: [0, 0, 120, 70], x: { range: [0, 120] }, y: { range: [0, 70], reverse: true } }) };
const compile = (a: Partial<DiagramAsset>) => compileDiagram(diagram({ label: 't', size, frames: S, ...a } as DiagramAsset));
const build = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return s;
};
const drawErrors = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildFigure(c).errors.join('\n');
};
type Scene = Awaited<ReturnType<typeof build>>;
const A = (s: Scene, k: string) => s.anchors[k];
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);
/** The points of the first path of object id (M/L/H/V only). */
const pathPoints = (s: Scene, id: string) => {
  const d = s.items.find((i) => i.id === id && i.d && !i.text && i.fill === 'none')!.d!;
  const pts: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const m of d.matchAll(/([MLHV])([^MLHVZ]*)/g)) {
    const v = m[2].trim().split(/[\s,]+/).map(Number);
    if (m[1] === 'H') x = v[0];
    else if (m[1] === 'V') y = v[0];
    else [x, y] = v;
    pts.push([x, y]);
  }
  return pts;
};
const nodes = { a: node({ frame: 's', at: [20, 40], text: 'a', width: 10, height: 6 }), b: node({ frame: 's', at: [90, 40], text: 'b', width: 10, height: 6 }) };

describe('points and ends', () => {
  it("[ 'a.right', 'b.top' ]: a's x with b's y; a number mixed with an anchor is in the frame", async () => {
    const s = await build({ objects: { ...nodes, p: polyline({ frame: 's', points: ['a.right', ['b.left', 'a.center'], ['b.left', 30]] }) } });
    const [, q, r] = pathPoints(s, 'p');
    expect(q).toEqual([A(s, 'b.left')[0], A(s, 'a.center')[1]]);
    expect(r).toEqual([A(s, 'b.left')[0], 30]);
  });
  it('a connector reaches a label (its box) and a plot frame (its box)', async () => {
    const s = await build({
      frames: { ...S, p: frame({ box: [80, 5, 30, 20], x: { range: [0, 1] }, y: { range: [0, 1] } }) },
      objects: { l: label({ frame: 's', at: [10, 15], text: 'input' }), k: connector({ frame: 's', from: 'l', to: 'p' }) },
    });
    close(A(s, 'k.start')[0], A(s, 'l.right')[0], 1e-6);
    close(A(s, 'k.end')[0], 80, 1e-6);
  });
  it('a start inside the box it points to is an error (the arrow would point back)', async () => {
    expect(await drawErrors({ objects: { a: nodes.a, k: connector({ frame: 's', from: [21, 40], to: 'a' }) } })).toMatch(/起点在 a 的框里面/);
  });
  it("'a.left - (1 mm, 0 mm)' is refused: the signs go inside the brackets", () => {
    expect(compile({ objects: { a: nodes.a, l: label({ frame: 's', at: 'a.left - (1 mm, 0 mm)', text: 'x' }) } }).errors.join()).toMatch(/写成 "a.left \+ \(…, …\)"/);
  });
});

describe('connector routes', () => {
  it('a list end elbows by default: a trunk splitting half way', async () => {
    const s = await build({
      objects: {
        r: node({ frame: 's', at: [60, 10], text: 'r', width: 10, height: 6 }),
        x: node({ frame: 's', at: [30, 40], text: 'x', width: 10, height: 6 }),
        y: node({ frame: 's', at: [90, 40], text: 'y', width: 10, height: 6 }),
        k: connector({ frame: 's', from: 'r', to: ['x', 'y'] }),
      },
    });
    const [p0, p1, p2] = pathPoints(s, 'k');
    expect(p0[0]).toBeCloseTo(60, 6);
    expect(p1[1]).toBeCloseTo((13 + 37) / 2, 6);
    expect(p2[0]).toBeCloseTo(30, 6);
  });
  it('via: 0.25 turns a quarter of the way; shift moves an elbow’s level line', async () => {
    const s = await build({
      objects: { a: nodes.a, c: node({ frame: 's', at: [90, 20], text: 'c', width: 10, height: 6 }), k: connector({ frame: 's', from: 'a', to: 'c', route: 'elbow', via: 0.25 }), b: nodes.b, m: connector({ frame: 's', from: 'a', to: 'b', route: 'elbow', shift: 1.5 }) },
    });
    const [s0, t] = pathPoints(s, 'k');
    expect(t[0]).toBeCloseTo(s0[0] + (85 - s0[0]) * 0.25, 6);
    expect(pathPoints(s, 'm')[0][1]).toBeCloseTo(41.5, 6);
  });
  it("route 'over' clears only the boxes in its way, not a row far above", async () => {
    const s = await build({
      objects: {
        far: node({ frame: 's', at: [55, 5], text: 'far', width: 20, height: 5 }),
        a: nodes.a,
        mid: node({ frame: 's', at: [55, 38], text: 'tall', width: 8, height: 12 }),
        b: nodes.b,
        k: connector({ frame: 's', from: 'a', to: 'b', route: 'over', clearance: 2 }),
      },
    });
    // the tall box's top (32) less the clearance
    expect(pathPoints(s, 'k')[1][1]).toBeCloseTo(32 - (0.5 * PT) / 2 - 2, 4);
  });
  it('from and to the same box: a loop on its side, the text beyond it', async () => {
    const s = await build({ objects: { a: nodes.a, k: connector({ frame: 's', from: 'a', to: 'a', side: 'bottom', text: '×N' }) } });
    const t = s.texts!.find((x) => x.id === 'k')!;
    expect(t.box.y0).toBeGreaterThan(A(s, 'a.bottom')[1] + 3);
  });
  it('textAt and textSide put the text where asked; on its own line it is an error', async () => {
    const s = await build({ objects: { ...nodes, k: connector({ frame: 's', from: 'a', to: 'b', text: 'q', textAt: 0.25, textSide: 'below' }) } });
    const t = s.texts!.find((x) => x.id === 'k')!;
    const x = A(s, 'k.start')[0] + (A(s, 'k.end')[0] - A(s, 'k.start')[0]) * 0.25;
    close((t.box.x0 + t.box.x1) / 2, x, 0.05);
    expect(t.box.y0).toBeGreaterThan(40);
  });
});

describe('arc arrows', () => {
  it('arrow: end draws a head at the end of the arc', async () => {
    const s = await build({ objects: { r: arc({ frame: 's', center: [30, 30], r: 5, from: '0 deg', to: '270 deg', arrow: 'end' }) } });
    expect(s.items.filter((i) => i.id === 'r' && i.d && i.fill && i.fill !== 'none').length).toBe(1);
  });
});

describe('text', () => {
  it('<u> underlines (Arimo: 0.106–0.179 em under the baseline) and <mark> paints a background under the run', async () => {
    const s = await build({ objects: { t: label({ frame: 's', at: [10, 10], text: 'a <u>b</u> <mark yellow>c</mark>', size: 10, baseline: 'baseline' }) } });
    const shapes = s.items.filter((i) => i.id === 't' && i.d && !i.text);
    const em = 10 * PT;
    const under = shapes.find((i) => i.fill === '#000000')!;
    const ys = [...under.d!.matchAll(/[MHVL]\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/g)].flatMap((m) => (m[2] ? [Number(m[2])] : []));
    close(Math.min(...ys), 10 + 0.106 * em, 1e-3);
    expect(shapes.some((i) => i.fill === '#F0E442')).toBe(true);
    expect(compile({ objects: { t: label({ frame: 's', at: [10, 10], text: '<mark nocolour>x</mark>' }) } }).errors.join()).toMatch(/不是颜色/);
  });
  it('a label background hides the line under it from the collision check', async () => {
    const s = await build({ objects: { l: polyline({ frame: 's', points: [[5, 20], [60, 20]] }), t: label({ frame: 's', at: [30, 20], text: 'mid', anchor: 'middle', background: 'white' }) } });
    expect(s.checks.filter((c) => !c.ok)).toEqual([]);
  });
  it('Roman numerals are set as letters; ☹ ☺ ⓪ are outlines of their own', async () => {
    expect(fontText('Part Ⅱ, ⅳ')).toBe('Part II, iv');
    const s = await build({ objects: { t: label({ frame: 's', at: [10, 10], text: '☹☺⓪' }) } });
    expect(s.items.filter((i) => i.id === 't' && i.d && !i.text).length).toBe(3);
  });
  it('a table cell with a line break is refused with what to do instead', () => {
    expect(compile({ objects: { t: table({ frame: 's', at: [10, 10], rows: [['a\nb', 'c']], align: 'left' }) } }).errors.join()).toMatch(/一格只能写一行/);
  });
});

describe('groups and braces', () => {
  it('a group grows to hold a title wider than its members', async () => {
    const s = await build({ objects: { a: nodes.a, g: group({ members: ['a'], text: 'A very much longer title than the box' }) } });
    const t = s.texts!.find((x) => x.id === 'g')!;
    expect(A(s, 'g.right')[0]).toBeGreaterThan(t.box.x1);
  });
  it('a brace from one token box’s corner to another’s; upright text beside a side brace', async () => {
    const s = await build({
      objects: {
        t: tokens({ frame: 's', at: [10, 20], count: 5, text: 'x', box: [4, 4], gap: 1 }),
        b: brace({ frame: 's', from: 't.bottomLeft1', to: 't.bottomRight3', side: 'below', text: 'm' }),
        r: brace({ frame: 's', from: [60, 10], to: [60, 30], side: 'right', text: 'up', upright: true }),
      },
    });
    close(A(s, 't.bottomLeft1')[0], 15, 1e-9);
    close(A(s, 't.bottomRight3')[0], 29, 1e-9);
    const t = s.texts!.find((x) => x.id === 'r')!;
    expect(t.box.x1 - t.box.x0).toBeGreaterThan(t.box.y1 - t.box.y0);
  });
  it('two groups drawn over each other fail the group check', async () => {
    const s = await build({
      objects: { a: nodes.a, c: node({ frame: 's', at: [30, 40], text: 'c', width: 10, height: 6 }), g1: group({ members: ['a'], padding: 4 }), g2: group({ members: ['c'], padding: 4 }) },
    });
    expect(s.checks.find((c) => c.index === -6)?.ok).toBe(false);
  });
});

describe('blocks, stacks, highlights', () => {
  it('node depth: top and right faces behind, square corners, the reach up and right by depth / √2', async () => {
    const s = await build({ objects: { n: node({ frame: 's', at: [30, 30], text: 'C×H×W', width: 13, height: 10, depth: 4, fill: '#D5EBD0' }) } });
    const faces = s.items.filter((i) => i.id === 'n' && i.d && !i.text);
    expect(faces.length).toBe(3);
    expect(s.boxes.n.x1).toBeCloseTo(36.5 + 4 * Math.SQRT1_2 + 0.5 * PT / 2, 3);
  });
  it('tokens stack: copies behind; matrix depth and highlight', async () => {
    const s = await build({
      objects: {
        t: tokens({ frame: 's', at: [10, 20], count: 3, text: 'x', box: [4, 4], stack: 3 }),
        m: matrix({ frame: 's', at: [50, 20], values: [[1, 0], [0, 1]], colors: { 1: 'blue', 0: '#eeeeee' }, depth: 2, highlight: ['r0c1'] }),
      },
    });
    expect(s.items.filter((i) => i.id === 't' && i.d && !i.text).length).toBe(9);
    expect(s.items.filter((i) => i.id === 'm' && i.stroke === '#D55E00').length).toBe(1);
    expect(compile({ objects: { m: matrix({ frame: 's', at: [50, 20], values: [[1]], colors: { 1: 'blue' }, highlight: ['r3c0'] }) } }).errors.join()).toMatch(/不是格子名/);
  });
});

describe('shapes and widgets', () => {
  it('ellipse radii along each axis; a circle of r in mm in a frame of unequal scales', async () => {
    const s = await build({
      frames: { ...S, p: frame({ box: [60, 5, 40, 20], x: { range: [0, 1] }, y: { range: [0, 10] } }) },
      objects: { e: ellipse({ frame: 's', center: [30, 30], rx: '8 mm', ry: '4 mm' }), c: circle({ frame: 'p', center: [0.5, 5], r: '1 mm' }) },
    });
    close(A(s, 'e.right')[0], 38, 1e-9);
    close(A(s, 'e.bottom')[1], 34, 1e-9);
    close(A(s, 'c.right')[0] - A(s, 'c.center')[0], 1, 1e-9);
  });
  it('sparkline: fn scaled into its box; bars from zero', async () => {
    const s = await build({
      objects: {
        l: sparkline({ frame: 's', at: [20, 20], size: [16, 6], fn: 'sin(2 * pi * x)' }),
        b: sparkline({ frame: 's', at: [50, 20], size: [12, 6], values: [1, 2, 4], kind: 'bars' }),
      },
    });
    const ys = pathPoints(s, 'l').map((p) => p[1]);
    close(Math.min(...ys), 17, 1e-6);
    close(Math.max(...ys), 23, 1e-6);
    expect(s.items.filter((i) => i.id === 'b' && i.d).length).toBe(3);
    expect(compile({ objects: { l: sparkline({ frame: 's', at: [20, 20], size: [16, 6], fn: '2 mm' }) } }).errors.join()).toMatch(/没有单位/);
  });
  it('neurons: every unit of a column joined to every unit of the next', async () => {
    const s = await build({ objects: { n: neurons({ frame: 's', at: [20, 30], sizes: [3, 4, 2], gap: 10, step: 3 }) } });
    expect(s.items.filter((i) => i.id === 'n' && i.stroke === '#9A9A9A').length).toBe(3 * 4 + 4 * 2);
    close(A(s, 'n.l1n0')[0], 30, 1e-9);
    close(A(s, 'n.l1n0')[1], 30 - 1.5 * 3, 1e-9);
  });
  it('axes with ticks: [] draw no numbers, only the titles', async () => {
    const s = await build({
      frames: { ...S, p: frame({ box: [20, 5, 40, 30], x: { range: [0, 1] }, y: { range: [0, 1] } }) },
      objects: { ax: axes({ frame: 'p', x: { ticks: [], title: 'time' }, y: { ticks: [], title: 'value' } }) },
    });
    expect(s.texts!.filter((t) => t.id.startsWith('ax')).map((t) => t.content).sort()).toEqual(['time', 'value']);
  });
});

describe('layout notes', () => {
  it('text under 5 pt and a connector through a box it does not join are reported', async () => {
    const c = compile({
      objects: {
        a: nodes.a,
        m: node({ frame: 's', at: [55, 40], text: 'w', width: 14, height: 8 }),
        b: nodes.b,
        k: connector({ frame: 's', from: 'a', to: 'b' }),
        tiny: label({ frame: 's', at: [5, 5], text: 'small', size: 4.5 }),
      },
    });
    await prepareDiagram(c);
    const s = buildFigure(c);
    expect(s.errors).toEqual([]);
    const notes = layoutNotes(s, c.asset).join('\n');
    expect(notes).toMatch(/tiny 的文字只有 4\.5 pt/);
    expect(notes).toMatch(/k 从 m 的框中间穿过/);
  });
});

describe('ACM presets', () => {
  it('sigconf: text width 506.295 pt, columns 241.147 pt, height 626 pt (acmart v2.22 as compiled)', () => {
    const pt = 25.4 / 72.27;
    const tw = 8.5 * 25.4 - 2 * 54 * pt;
    close(tw, 506.295 * pt, 1e-3);
    close(PRESETS['acm-double'].width as number, tw, 0.006);
    close(PRESETS['acm-single'].width as number, 241.14749 * pt, 0.006);
    close(PRESETS['acm-double'].maxHeight as number, 626 * pt, 0.006);
    close(PRESETS['acm-single'].maxHeight as number, 626 * pt, 0.006);
  });
});

describe('second round (t2) bugs', () => {
  it("to: ['b.left', 'a.center'] is one point (b's x, a's y), not a fan to two", async () => {
    const s = await build({ objects: { ...nodes, k: connector({ frame: 's', from: 'a', to: ['b.left', 'a.center'] }) } });
    expect(s.items.filter((i) => i.id === 'k' && i.fill && i.fill !== 'none').length).toBe(1);
    expect(A(s, 'k.end')).toEqual([A(s, 'b.left')[0], A(s, 'a.center')[1]]);
  });
  it('a straight fan in: every branch has its head', async () => {
    const s = await build({
      objects: {
        s1: node({ frame: 's', at: [20, 10], text: 'a', width: 8, height: 5 }),
        s2: node({ frame: 's', at: [20, 50], text: 'b', width: 8, height: 5 }),
        t: node({ frame: 's', at: [80, 30], text: 't', width: 8, height: 5 }),
        k: connector({ frame: 's', from: ['s1', 's2'], to: 't', route: 'straight' }),
      },
    });
    expect(s.items.filter((i) => i.id === 'k' && i.fill && i.fill !== 'none').length).toBe(2);
  });
  it('a fan from under its rightmost target runs its trunk up, not across the targets', async () => {
    const s = await build({
      objects: {
        d0: node({ frame: 's', at: [20, 10], text: 'd0', width: 8, height: 5 }),
        d1: node({ frame: 's', at: [50, 10], text: 'd1', width: 8, height: 5 }),
        d2: node({ frame: 's', at: [80, 10], text: 'd2', width: 8, height: 5 }),
        src: node({ frame: 's', at: [80, 40], text: 'src', width: 8, height: 5 }),
        k: connector({ frame: 's', from: 'src', to: ['d0', 'd1', 'd2'] }),
      },
    });
    const [p0, p1] = pathPoints(s, 'k');
    expect(p0[0]).toBeCloseTo(80, 6);
    expect(p1[0]).toBeCloseTo(80, 6);
    expect(p1[1]).toBeLessThan(p0[1]);
  });
  it('elbows with the same shift, one each way, run side by side', async () => {
    const s = await build({ objects: { ...nodes, f: connector({ frame: 's', from: 'a', to: 'b', route: 'elbow', shift: 1 }), r: connector({ frame: 's', from: 'b', to: 'a', route: 'elbow', shift: 1 }) } });
    close(pathPoints(s, 'f')[0][1], 41, 1e-4);
    close(pathPoints(s, 'r')[0][1], 39, 1e-4);
  });
  it("'over' does not climb over a panel holding both ends", async () => {
    const s = await build({
      objects: {
        panel: rect({ frame: 's', center: [55, 40], size: [100, 30], fill: '#F4F4F4', stroke: 'none' }),
        ...nodes,
        k: connector({ frame: 's', from: 'a', to: 'b', route: 'over', clearance: 2 }),
      },
    });
    // the ends' tops less the clearance: the panel behind them is not in the way
    expect(pathPoints(s, 'k')[1][1]).toBeCloseTo(37 - 2, 4);
  });
  it('a two-line group title: the box grows by both lines', async () => {
    const s = await build({ objects: { a: nodes.a, g: group({ members: ['a'], text: 'Line one\nline two', textAt: 'top' }) } });
    const t = s.texts!.filter((x) => x.id === 'g');
    expect(Math.max(...t.map((x) => x.box.y1))).toBeLessThan(A(s, 'a.top')[1]);
  });
  it('text across an ellipse’s outline (dashed or not) is a collision', async () => {
    const s = await build({
      objects: {
        e: ellipse({ frame: 's', center: [30, 30], rx: '7 mm', ry: '6 mm', fill: '#EEF4FB', stroke: 'blue', dash: '1.2 0.8' }),
        t: label({ frame: 's', at: 'e.top - 0.6 mm', text: 'N(y, r)', anchor: 'middle', baseline: 'bottom' }),
      },
    });
    expect(s.checks.find((c) => c.index === -2)?.ok).toBe(false);
  });
  it('a group over part of a box that is not in it fails the group check', async () => {
    const s = await build({ objects: { a: nodes.a, m: node({ frame: 's', at: [32, 40], text: 'm', width: 8, height: 6 }), g: group({ members: ['a'], padding: 3 }) } });
    expect(s.checks.find((c) => c.index === -6)?.ok).toBe(false);
  });
  it('an arrow tip inside a box and two boxes over each other are reported', async () => {
    const c = compile({
      objects: {
        a: nodes.a,
        b: node({ frame: 's', at: [60, 40], text: 'b', width: 10, height: 6 }),
        k: polyline({ frame: 's', points: ['a.right', [60, 40]], arrow: 'end' }),
        t: tokens({ frame: 's', at: [20, 43], count: 3, text: 'x', box: [4, 4] }),
      },
    });
    await prepareDiagram(c);
    const s = buildFigure(c);
    const notes = layoutNotes(s, c.asset).join('\n');
    expect(notes).toMatch(/k 的箭头尖落在 b 的框里面/);
    // a line drawn wholly inside a panel (a node behind its contents) is not pointing into it
    const c2 = compile({
      objects: {
        panel: node({ frame: 's', at: [60, 35], text: ' ', width: 100, height: 50, fill: '#F4F4F4' }),
        k: polyline({ frame: 's', points: [[20, 30], [40, 30]], arrow: 'end' }),
      },
    });
    await prepareDiagram(c2);
    expect(layoutNotes(buildFigure(c2), c2.asset).join('\n')).not.toMatch(/箭头尖/);
    expect(notes).toMatch(/a 和 t 的框互相压住|t 和 a 的框互相压住/);
  });
  it('\\widehat over one bold letter stays in the text font; the first failure leads the errors', async () => {
    const s = await build({ objects: { l: label({ frame: 's', at: [10, 10], text: '$\\widehat{\\boldsymbol{v}}$' }) } });
    expect(s.items.some((i) => i.id === 'l' && i.body)).toBe(false);
    const c = compile({ objects: { a: node({ frame: 's', at: [20, 20], text: 'far too long a text', width: 4, height: 4 }), b: node({ frame: 's', after: 'a', text: 'b' }) } });
    await prepareDiagram(c);
    const errs = buildFigure(c).errors;
    expect(errs[0]).not.toMatch(/还没画出来/);
  });
});

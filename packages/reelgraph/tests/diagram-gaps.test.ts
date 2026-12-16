/**
 * Features that close the gaps found by the 26-figure replication benchmark. Each is measured on the
 * built scene against values worked out independently in the test (closed forms, hand counts).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, bars, boxplot, buildFigure, colorbar, histogram, intervals, groupText, label, letters, significance, survival, compileDiagram, contour, csv, diagram, frame, heatmap, legend, points, markFaceSourcesSet, pie, pies, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { COLORMAPS } from '../src/core/diagram/colormaps';
import { colourAudit } from '../src/core/diagram/audit';
import { makeFrame } from '../src/core/expr/frame';
import { compactLetters } from '../src/core/diagram/cld';
import { kaplanMeier, logRank } from '../src/core/numeric/survival';
import { adjustP, welchTest } from '../src/core/numeric/tests';
import { formatP } from '../src/core/diagram/significance';
import { colorScale, tableFromList } from '../src/core/diagram/colorscale';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 120, height: 80, unit: 'mm' } as const;
type Built = ReturnType<typeof buildFigure>;
const build = async (a: Partial<DiagramAsset>): Promise<Built> => {
  const c = compileDiagram(diagram({ label: 't', size, ...a } as DiagramAsset));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
};
const errorsOf = async (a: Partial<DiagramAsset>) => {
  const c = compileDiagram(diagram({ label: 't', size, ...a } as DiagramAsset));
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildFigure(c).errors.join('\n');
};
const textsOf = (s: Built, id: string) => (s.texts ?? []).filter((t) => t.id === id);
/** Rectangles "Mx yHx Vy Hx Z" of one item's path. */
const rects = (d: string) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)V(-?[\d.]+)H/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]);

// a 3 × 2 grid, x = 1, 2, 3 and y = 10, 20; frame 0.5–3.5 over 60 mm, 5–25 over 40 mm (y up)
const grid = 'x,y,z\n1,10,0.12\n2,10,0.5\n3,10,0.97\n1,20,0.31\n2,20,0.05\n3,20,0.66\n';
const frames = { p: frame({ box: [10, 10, 60, 40], x: { range: [0.5, 3.5] }, y: { range: [5, 25] } }) };

describe('heat map: numbers in the cells', () => {
  it('each value formatted in its cell centre, black or white by contrast', async () => {
    const data = { g: csv(grid, { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    const s = await build({ data, frames, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1], colormap: 'gray', labels: { format: '.2f' } }) } });
    const t = textsOf(s, 'h');
    expect(t.map((x) => x.content)).toEqual(['0.12', '0.50', '0.97', '0.31', '0.05', '0.66']);
    // centre of cell (x = 1, y = 10): x 10 + 20·0.5 = 20 mm, y 50 − 10·(10 − 5)/... = 40 mm
    const c0 = t[0].box;
    expect((c0.x0 + c0.x1) / 2).toBeCloseTo(20, 1);
    // the checks pass, and the colour audit reads each number against its cell, not the white page
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
    expect(colourAudit(s, { h: 'heatmap' }).filter((x) => /对比度/.test(x))).toEqual([]);
  });

  it('the ink is the one with the higher WCAG contrast on the cell', async () => {
    // one dark and one light cell of gray: 0.1 → table entry 25, 0.9 → 230
    const data = { g: csv('x,y,z\n1,10,0.1\n2,10,0.9\n1,20,0.1\n2,20,0.9\n', { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    const fr = { p: frame({ box: [10, 10, 40, 40], x: { range: [0.5, 2.5] }, y: { range: [5, 25] } }) };
    const s = await build({ data, frames: fr, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1], colormap: 'gray', labels: { format: '.1f' } }) } });
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const best = (bg: string) => ((lum(bg) + 0.05) / 0.05 >= 1.05 / (lum(bg) + 0.05) ? '#000000' : '#FFFFFF');
    const glyphs = s.items.filter((i) => i.id === 'h' && i.fill && i.fill !== COLORMAPS.gray[25] && i.fill !== COLORMAPS.gray[230]);
    const fills = new Set(glyphs.map((i) => i.fill));
    expect(fills).toEqual(new Set([best(COLORMAPS.gray[25]), best(COLORMAPS.gray[230])]));
    expect(best(COLORMAPS.gray[25])).toBe('#FFFFFF');
    expect(best(COLORMAPS.gray[230])).toBe('#000000');
  });

  it('a number too big for its cell is an error; units convert', async () => {
    const data = { g: csv(grid, { columns: { x: '', y: '', z: 'V' }, source: 'test' }) };
    const big = await errorsOf({ data, frames, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: ['0 V', '1 V'], labels: { format: '.6f', size: 20 } }) } });
    expect(big).toMatch(/放不进 .* mm 的格子/);
    const s = await build({ data, frames, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: ['0 V', '1 V'], labels: { unit: 'mV', format: '.0f' } }) } });
    expect(textsOf(s, 'h').map((x) => x.content)).toEqual(['120', '500', '970', '310', '50', '660']);
    expect(await errorsOf({ data, frames, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: ['0 V', '1 V'], labels: { unit: 's' } }) } })).toMatch(/labels\.unit/);
  });
});

describe('heat map: missing cells', () => {
  // row x = 2, y = 20 left out; x = 3 column entirely missing at y = 10
  const holes = 'x,y,z\n1,10,0.12\n2,10,0.5\n4,10,0.4\n1,20,0.31\n4,20,0.66\n';
  const fr = { p: frame({ box: [10, 10, 80, 40], x: { range: [0.5, 4.5] }, y: { range: [5, 25] } }) };
  const data = { g: csv(holes, { columns: { x: '', y: '', z: '' }, source: 'test' }) };

  it('without missing: an error that says how to leave cells empty', async () => {
    expect(await errorsOf({ data, frames: fr, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1] }) } })).toMatch(/有意留空的格子写 missing 和 step/);
    expect(await errorsOf({ data, frames: fr, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1], missing: '#DDDDDD' }) } })).toMatch(/要写 step/);
  });

  it('with step: the grid has 4 × 2 nodes and the three without rows get the missing colour', async () => {
    const s = await build({ data, frames: fr, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1], missing: '#DDDDDD', step: [1, 10] }) } });
    // 20 mm per x unit, 20 mm per y step; the exact cells come second (the first pass is grown by 0.1 mm)
    const grey = s.items.filter((i) => i.id === 'h' && i.fill === '#DDDDDD');
    const exact = rects(grey[grey.length - 1].d!).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    // missing nodes (3, 10), (2, 20), (3, 20): cell of x 2 is 1.5–2.5 → 30–50 mm, x 3 → 50–70 mm;
    // y 10 is 5–15 → 30–50 mm, y 20 is 15–25 → 10–30 mm
    expect(exact).toEqual([
      [30, 10, 50, 30],
      [50, 10, 70, 30],
      [50, 30, 70, 50],
    ]);
  });

  it("'none' leaves them empty; a row off the grid is an error", async () => {
    const s = await build({ data, frames: fr, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1], missing: 'none', step: [1, 10] }) } });
    const area = s.items.filter((i) => i.id === 'h' && !i.text).flatMap((i) => rects(i.d!)).length;
    // 5 cells, twice (underlay and exact)
    expect(area).toBe(10);
    const off = { g: csv('x,y,z\n1,10,0.1\n2.5,10,0.2\n1,20,0.3\n', { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    expect(await errorsOf({ data: off, frames: fr, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 1], missing: 'none', step: [1, 10] }) } })).toMatch(/第 3 行的 x 不在间距为 step 的网格上/);
  });

  it('fn without a value (sqrt of a negative): an error, or with missing the missing colour', async () => {
    const fr2 = { p: frame({ box: [10, 10, 40, 40], x: { range: [-1, 1] }, y: { range: [0, 1] } }) };
    expect(await errorsOf({ frames: fr2, objects: { h: heatmap({ frame: 'p', fn: 'sqrt(x)', cells: [4, 2], range: [0, 1] }) } })).toMatch(/sqrt 的参数不能是负数/);
    const s = await build({ frames: fr2, objects: { h: heatmap({ frame: 'p', fn: 'sqrt(x)', cells: [4, 2], range: [0, 1], missing: '#DDDDDD' }) } });
    const grey = s.items.filter((i) => i.id === 'h' && i.fill === '#DDDDDD');
    // x < 0 in the left half: cells 0 and 1 of each row (centres −0.75, −0.25)
    expect(rects(grey[grey.length - 1].d!).length).toBe(4);
  });
});

describe('contours of gridded data', () => {
  it('level lines of the bilinear interpolation: z = x·y is bilinear, so the line is the hyperbola x·y = c', async () => {
    // nodes x = 1…5, y = 1…5 (z = x·y exactly)
    const rows = ['x,y,z'];
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) rows.push(`${x},${y},${x * y}`);
    const data = { g: csv(rows.join('\n'), { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    // 1 data unit = 20 mm on both axes; y up
    const fr = { p: frame({ box: [10, 10, 100, 100], x: { range: [0.5, 5.5] }, y: { range: [0.5, 5.5] } }) };
    const s = await build({ data, frames: fr, objects: { c: contour({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', levels: [6] }) } });
    const pts = s.paths.c.flat();
    expect(pts.length).toBeGreaterThan(10);
    let worst = 0;
    for (const [px, py] of pts) {
      const x = 0.5 + (px - 10) / 20;
      const y = 0.5 + (110 - py) / 20;
      // distance (mm) from the point to x·y = 6, by Newton along the gradient: |xy − 6| / |∇(xy)| in data units × 20
      worst = Math.max(worst, (Math.abs(x * y - 6) / Math.hypot(y, x)) * 20);
      expect(x).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(x).toBeLessThanOrEqual(5 + 1e-9);
    }
    expect(worst).toBeLessThan(0.01);
    // the line runs from (1.2, 5) to (5, 1.2)
    const xs = pts.map(([px]) => 0.5 + (px - 10) / 20);
    expect(Math.min(...xs)).toBeCloseTo(1.2, 3);
    expect(Math.max(...xs)).toBeCloseTo(5, 3);
  });

  it('a missing node leaves a gap; unevenly spaced nodes are refused', async () => {
    const rows = ['x,y,z'];
    for (let y = 1; y <= 5; y++) for (let x = 1; x <= 5; x++) if (!(x === 3 && y === 2)) rows.push(`${x},${y},${x * y}`);
    const data = { g: csv(rows.join('\n'), { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    const fr = { p: frame({ box: [10, 10, 100, 100], x: { range: [0.5, 5.5] }, y: { range: [0.5, 5.5] } }) };
    const s = await build({ data, frames: fr, objects: { c: contour({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', levels: [6], step: [1, 1] } as never) } });
    // node (3, 2) sits on x·y = 6: the four cells around it are skipped, so the line breaks in two
    expect(s.paths.c.length).toBe(2);
    for (const [px, py] of s.paths.c.flat()) {
      const x = 0.5 + (px - 10) / 20;
      const y = 0.5 + (110 - py) / 20;
      expect(Math.abs(x - 3) >= 1 - 1e-6 || Math.abs(y - 2) >= 1 - 1e-6).toBe(true);
    }
    const uneven = { g: csv('x,y,z\n1,1,1\n2,1,2\n4,1,4\n1,2,2\n2,2,4\n4,2,8\n', { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    expect(await errorsOf({ data: uneven, frames: fr, objects: { c: contour({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', levels: [3] }) } })).toMatch(/格点在页面上等距/);
  });
});

describe('pie charts', () => {
  const data = { s: csv('kind,n\na,1\nb,2\nc,3\nd,4\n', { columns: { kind: 'text', n: '' }, source: 'test' }) };
  const fills = { a: '#1F77B4', b: '#FF7F0E', c: '#2CA02C', d: '#D62728' };
  const base = { data: 's', column: 'n', by: 'kind', groups: ['a', 'b', 'c', 'd'], fills, at: ['60 mm', '40 mm'] as [string, string], r: 20 };
  /** Centre, first and last arc point of a slice path "M c L p0 A R R 0 l s p1 Z". */
  const parse = (d: string) => {
    const m = /^M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)A([\d.]+) ([\d.]+) 0 ([01]) ([01]) (-?[\d.]+) (-?[\d.]+)Z$/.exec(d)!;
    const v = m.slice(1).map(Number);
    return { c: [v[0], v[1]], p0: [v[2], v[3]], R: v[4], large: v[6], sweep: v[7], p1: [v[8], v[9]] };
  };
  const angle = (c: number[], p: number[]) => Math.atan2(c[1] - p[1], p[0] - c[0]);

  it('each slice turns 2π·share clockwise from 12 o’clock; the four make a whole turn', async () => {
    const s = await build({ data, objects: { p: pie(base) } });
    const sl = s.items.filter((i) => i.id === 'p').map((i) => parse(i.d!));
    expect(sl.map((x) => x.R)).toEqual([20, 20, 20, 20]);
    // shares 0.1, 0.2, 0.3, 0.4 → boundaries at 90°, 54°, −18°, −126°, −270° (= 90°)
    const deg = [90, 54, -18, -126, -270].map((d) => (d * Math.PI) / 180);
    sl.forEach((x, k) => {
      expect(x.c).toEqual([60, 40]);
      // path data keep 0.0001 mm: the arc ends within that of the exact points
      for (const [q, dg] of [[x.p0, deg[k]], [x.p1, deg[k + 1]]] as const) {
        expect(q[0]).toBeCloseTo(60 + 20 * Math.cos(dg), 4);
        expect(q[1]).toBeCloseTo(40 - 20 * Math.sin(dg), 4);
      }
      expect(x.sweep).toBe(1);
    });
    // only the 0.4 slice spans less than half a turn too: no large arcs
    expect(sl.map((x) => x.large)).toEqual([0, 0, 0, 0]);
    expect(sl.map((x) => s.items.find((i) => i.d && parse(i.d).p0[0] === x.p0[0])!.fill)).toEqual(Object.values(fills));
    // the anchor of slice 1 is the middle of its arc, 72°
    expect(s.anchors['p.s1'][0]).toBeCloseTo(60 + 20 * Math.cos((72 * Math.PI) / 180), 9);
    expect(s.anchors['p.s1'][1]).toBeCloseTo(40 - 20 * Math.sin((72 * Math.PI) / 180), 9);
  });

  it('counter-clockwise and a slice over half a turn uses the large arc', async () => {
    const big = { s: csv('kind,n\na,3\nb,1\n', { columns: { kind: 'text', n: '' }, source: 'test' }) };
    const s = await build({ data: big, objects: { p: pie({ ...base, groups: ['a', 'b'], fills: { a: '#1F77B4', b: '#FF7F0E' }, direction: 'counterclockwise' }) } });
    const [a, b] = s.items.filter((i) => i.id === 'p').map((i) => parse(i.d!));
    expect([a.large, a.sweep, b.large, b.sweep]).toEqual([1, 0, 0, 0]);
    // a: 90° → 90 + 270 = 360°
    expect(a.p1[0]).toBeCloseTo(80, 4);
    expect(a.p1[1]).toBeCloseTo(40, 4);
  });

  it('percent labels at 0.62 r on each slice’s middle, black or white by contrast', async () => {
    const s = await build({ data, objects: { p: pie({ ...base, labels: { show: 'percent' } }) } });
    const t = textsOf(s, 'p');
    expect(t.map((x) => x.content)).toEqual(['10%', '20%', '30%', '40%']);
    const mid = (72 * Math.PI) / 180;
    expect((t[0].box.x0 + t[0].box.x1) / 2).toBeCloseTo(60 + 0.62 * 20 * Math.cos(mid), 1);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
    expect(colourAudit(s, { p: 'pie' }).filter((x) => /对比度/.test(x))).toEqual([]);
  });

  it('a label too big for its slice, a negative value, a missing fill and two rows of one group are errors', async () => {
    const thin = { s: csv('kind,n\na,1\nb,99\n', { columns: { kind: 'text', n: '' }, source: 'test' }) };
    expect(await errorsOf({ data: thin, objects: { p: pie({ ...base, groups: ['a', 'b'], fills: { a: 'red', b: 'blue' }, labels: { show: 'percent' } }) } })).toMatch(/组 a（1%）的数字放不进它那一块/);
    const neg = { s: csv('kind,n\na,-1\nb,2\n', { columns: { kind: 'text', n: '' }, source: 'test' }) };
    expect(await errorsOf({ data: neg, objects: { p: pie({ ...base, groups: ['a', 'b'], fills: { a: 'red', b: 'blue' } }) } })).toMatch(/组 a（第 2 行）是负数/);
    expect(await errorsOf({ data, objects: { p: pie({ ...base, fills: { a: 'red', b: 'blue', c: 'green' } }) } })).toMatch(/没有给组 d 填充色/);
    const twice = { s: csv('kind,n\na,1\na,2\n', { columns: { kind: 'text', n: '' }, source: 'test' }) };
    expect(await errorsOf({ data: twice, objects: { p: pie({ ...base, groups: ['a'], fills: { a: 'red' } }) } })).toMatch(/组 a 有 2 行/);
  });

  it('a ring: each slice has an outer and an inner arc; a legend entry shows the group’s fill', async () => {
    const s = await build({ data, objects: { p: pie({ ...base, hole: 0.5 }), k: legend({ at: ['90 mm', '20 mm'], entries: [{ of: 'p', group: 'c', text: 'C' }] }) } });
    const d = s.items.find((i) => i.id === 'p')!.d!;
    expect([...d.matchAll(/A([\d.]+) /g)].map((m) => Number(m[1]))).toEqual([20, 10]);
    expect(s.items.find((i) => i.id === 'k' && !i.text)!.fill).toBe('#2CA02C');
  });
});

describe('pie markers on a frame', () => {
  const data = { t: csv('x,y,a,b,n\n1,1,1,1,4\n2,2,3,1,16\n', { columns: { x: '', y: '', a: '', b: '', n: '' }, source: 'test' }) };
  const fr = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 3] }, y: { range: [0, 3] } }) };
  it('at each row, slices by the parts; area in proportion to sizeBy; drawn row by row', async () => {
    const s = await build({ data, frames: fr, objects: { m: pies({ frame: 'p', data: 't', x: 'x', y: 'y', parts: ['a', 'b'], fills: { a: '#1F77B4', b: '#FF7F0E' }, sizeBy: { column: 'n', value: 4, r: 1.5 } }) } });
    const items = s.items.filter((i) => i.id === 'm');
    // row 1 (a 1, b 1): two halves; row 2 (a 3, b 1): ¾ and ¼; in row order
    expect(items.map((i) => i.fill)).toEqual(['#1F77B4', '#FF7F0E', '#1F77B4', '#FF7F0E']);
    const R = items.map((i) => Number(/A([\d.]+) /.exec(i.d!)![1]));
    // n = 4 → 1.5 mm; n = 16 → 1.5·√4 = 3 mm
    expect(R).toEqual([1.5, 1.5, 3, 3]);
    // centres: x 1 → 10 + 20 = 30 mm, y 1 → 50 − 13.333 mm
    const c = /^M(-?[\d.]+) (-?[\d.]+)/.exec(items[0].d!)!.slice(1).map(Number);
    expect(c[0]).toBeCloseTo(30, 9);
    expect(c[1]).toBeCloseTo(50 - 40 / 3, 4);
    // the ¾ slice uses the large arc
    expect(/A3 3 0 1 1/.test(items[2].d!)).toBe(true);
  });

  it('r and sizeBy are exclusive; a row with all parts 0 is an error', async () => {
    expect(await errorsOf({ data, frames: fr, objects: { m: pies({ frame: 'p', data: 't', x: 'x', y: 'y', parts: ['a', 'b'], fills: { a: 'red', b: 'blue' } }) } })).toMatch(/写 r（统一半径，mm）或 sizeBy/);
    const zero = { t: csv('x,y,a,b\n1,1,0,0\n', { columns: { x: '', y: '', a: '', b: '' }, source: 'test' }) };
    expect(await errorsOf({ data: zero, frames: fr, objects: { m: pies({ frame: 'p', data: 't', x: 'x', y: 'y', parts: ['a', 'b'], fills: { a: 'red', b: 'blue' }, r: 2 }) } })).toMatch(/第 2 行：各块不能小于 0，和要大于 0/);
  });
});

describe('colour maps', () => {
  const hexOf = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null);
  const sc = (spec: Parameters<typeof colorScale>[0], steps?: number) => {
    const r = colorScale(spec, { steps }, hexOf);
    if ('error' in r) throw new Error(r.error);
    return r.scale;
  };
  it('ColorBrewer maps end on the published ColorBrewer colours (9-class sequential, 11-class diverging)', () => {
    // colorbrewer2.org: Greens 9 f7fcf5 … 00441b, Blues 9 f7fbff … 08306b, BrBG 11 543005 … 003c30, RdBu 11 67001f … 053061
    const ends: Record<string, [string, string]> = { Greens: ['#f7fcf5', '#00441b'], Blues: ['#f7fbff', '#08306b'], BrBG: ['#543005', '#003c30'], RdBu: ['#67001f', '#053061'] };
    for (const [n, [a, b]] of Object.entries(ends)) {
      expect(sc(n).at(0)).toBe(a);
      expect(sc(n).at(1)).toBe(b);
      // reversed
      expect(sc(`${n}_r`).at(0)).toBe(b);
    }
  });
  it('hot follows its segment data: red rises to 1 at x = 0.365079, green from there to 0.746032, blue after', () => {
    // x = k/255; channel c = (x − a)/(b − a) between its anchors, rounded half to even
    const r = (x: number) => Math.min(1, Math.max(0, 0.0416 + ((x - 0) * (1 - 0.0416)) / 0.365079));
    const g = (x: number) => Math.min(1, Math.max(0, (x - 0.365079) / (0.746032 - 0.365079)));
    const b = (x: number) => Math.min(1, Math.max(0, (x - 0.746032) / (1 - 0.746032)));
    const t = sc('hot').table;
    for (const k of [0, 40, 93, 100, 150, 191, 200, 255]) {
      const want = [r, g, b].map((f) => Math.round(f(k / 255) * 255));
      const got = [1, 3, 5].map((i) => parseInt(t[k].slice(i, i + 2), 16));
      got.forEach((c, i) => expect(Math.abs(c - want[i]), `entry ${k}`).toBeLessThanOrEqual(1));
    }
  });
  it('a map through colours of one’s own is matplotlib’s LinearSegmentedColormap.from_list, entry by entry', () => {
    // matplotlib 3.11.2: LinearSegmentedColormap.from_list(name, colors, N=256)(k), round(c·255)
    const ref: Record<string, [string[], Record<number, string>]> = {
      wg: [['#ffffff', '#00aa00'], { 0: '#ffffff', 1: '#fefffe', 2: '#fdfefd', 85: '#aae3aa', 127: '#80d580', 128: '#7fd47f', 170: '#55c655', 200: '#37bc37', 254: '#01aa01', 255: '#00aa00' }],
      div: [['#2166ac', '#f7f7f7', '#b2182b'], { 0: '#2166ac', 1: '#2367ad', 2: '#2468ad', 85: '#b0c7de', 127: '#f6f6f7', 128: '#f7f6f6', 170: '#e0adb3', 200: '#d07883', 254: '#b31a2d', 255: '#b2182b' }],
      four: [['#000000', '#ff0000', '#ffff00', '#ffffff'], { 0: '#000000', 1: '#030000', 2: '#060000', 85: '#ff0000', 127: '#ff7e00', 128: '#ff8100', 170: '#ffff00', 200: '#ffff5a', 254: '#fffffc', 255: '#ffffff' }],
    };
    for (const [name, [cols, want]] of Object.entries(ref)) {
      const t = tableFromList(cols);
      for (const [k, c] of Object.entries(want)) expect(t[Number(k)], `${name}[${k}]`).toBe(c);
    }
    expect(() => sc({ colors: ['#ffffff'] })).toThrow(/至少要两种颜色/);
    expect(() => sc({ colors: ['#ffffff', 'nope'] })).toThrow(/不是颜色/);
  });
  it('steps: n equal bins, each the colour of its middle value', () => {
    const s = sc('viridis', 4);
    const v = sc('viridis');
    // bin b spans [b/4, (b+1)/4): middles 0.125, 0.375, 0.625, 0.875 → entries 32, 96, 160, 224
    expect([0, 0.2, 0.25, 0.49, 0.5, 0.9, 1].map((t) => s.at(t))).toEqual([32, 32, 96, 96, 160, 224, 224].map((k) => v.table[k]));
    expect(s.bands()).toEqual([[0, 0.25, v.table[32]], [0.25, 0.5, v.table[96]], [0.5, 0.75, v.table[160]], [0.75, 1, v.table[224]]]);
    expect(() => sc('viridis', 1)).toThrow(/2–64 的整数/);
  });
  it('in a heat map: steps paint 4 colours; the colour bar draws 4 bands', async () => {
    const fr = { p: frame({ box: [10, 10, 40, 40], x: { range: [0, 1] }, y: { range: [0, 1] } }) };
    const s = await build({ frames: fr, objects: { h: heatmap({ frame: 'p', fn: 'x', cells: [16, 2], range: [0, 1], steps: 4 }), cb: colorbar({ of: 'h', box: [60, 10, 3, 40] }) } });
    const fills = new Set(s.items.filter((i) => i.id === 'h').map((i) => i.fill));
    expect(fills.size).toBe(4);
    expect(s.items.filter((i) => i.id === 'cb' && i.fill && i.fill !== 'none' && !i.text).length).toBe(4);
  });
  it('extend: a value beyond the range takes the end colour and the bar has a triangle; without it, an error', async () => {
    const data = { t: csv('x,y,z\n1,1,-5\n2,2,0.5\n3,3,9\n', { columns: { x: '', y: '', z: '' }, source: 'test' }) };
    const fr = { p: frame({ box: [10, 10, 40, 40], x: { range: [0, 4] }, y: { range: [0, 4] } }) };
    const pts = (extend?: 'both') => points({ frame: 'p', data: 't', x: 'x', y: 'y', colorBy: { column: 'z', range: [0, 1], colormap: 'magma', extend } });
    expect(await errorsOf({ data, frames: fr, objects: { c: pts() } })).toMatch(/在 colorBy 的范围外（有意如此写 extend）/);
    const s = await build({ data, frames: fr, objects: { c: pts('both'), cb: colorbar({ of: 'c', box: [60, 10, 3, 40] }) } });
    const m = sc('magma');
    expect(s.items.filter((i) => i.id === 'c').map((i) => i.fill)).toEqual([m.at(0), m.at(0.5), m.at(1)]);
    // triangles below and above, 5% of 40 mm = 2 mm beyond the bar: the outline reaches y 8 and 52
    const outline = s.items.find((i) => i.id === 'cb' && i.fill === 'none')!;
    const ys = [...outline.d!.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((q) => Number(q[2]));
    expect(Math.min(...ys)).toBeCloseTo(8, 9);
    expect(Math.max(...ys)).toBeCloseTo(52, 9);
    const tris = s.items.filter((i) => i.id === 'cb' && i.fill && i.fill !== 'none' && (i.d!.match(/L/g) ?? []).length === 2);
    expect(tris.map((i) => i.fill)).toEqual([m.at(0), m.at(1)]);
  });
});

describe('axes', () => {
  /** Tick marks of one axes object on an edge: the page coordinate of each short line leaving it. */
  const ticksOn = (s: Built, id: string, which: 'x' | 'y', edge: number) =>
    s.items
      .filter((i) => i.id === id && !i.text && /^M[-\d.]+ [-\d.]+L[-\d.]+ [-\d.]+$/.test(i.d ?? ''))
      .map((i) => [...i.d!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]))
      .filter(([a, b]) => (which === 'x' ? Math.abs(a[1] - edge) < 1e-9 && a[0] === b[0] : Math.abs(a[0] - edge) < 1e-9 && a[1] === b[1]))
      .map(([a]) => (which === 'x' ? a[0] : a[1]));

  it('a reversed x axis runs right to left, linear and log; data follow it', async () => {
    const fr = { p: frame({ box: [10, 10, 100, 40], x: { range: [0, 10], reverse: true }, y: { range: [0, 1] } }) };
    const s = await build({ frames: fr, objects: { ax: axes({ frame: 'p', x: { ticks: 5 }, y: {} }) } });
    // 0 at the right edge (110 mm), 5 at 60, 10 at 10
    expect(textsOf(s, 'ax').filter((t) => /^(0|5|10)$/.test(t.content)).map((t) => [t.content, (t.box.x0 + t.box.x1) / 2])).toEqual([
      ['0', expect.closeTo(110, 1)],
      ['5', expect.closeTo(60, 1)],
      ['10', expect.closeTo(10, 1)],
    ]);
    const f = makeFrame({ box: [10, 10, 100, 40], x: { range: [1, 1000], log: true, reverse: true }, y: { range: [0, 1], reverse: true } });
    // 10 is a third of the decades from the right: 110 − 100/3; y reversed: 0 at the top
    expect(f.toPage([10, 0])[0]).toBeCloseTo(110 - 100 / 3, 9);
    expect(f.toPage([10, 0])[1]).toBeCloseTo(10, 9);
    expect(f.fromPage([110 - 100 / 3, 30])[0]).toBeCloseTo(10, 9);
    const broken = compileDiagram(diagram({ label: 't', size, frames: { p: frame({ box: [10, 10, 100, 40], x: { range: [0, 10], reverse: true, breaks: [[3, 5]] }, y: { range: [0, 1] } }) }, objects: {} }));
    expect(broken.errors.join()).toMatch(/x\.reverse 不能和断轴一起用/);
  });

  it('ticks at listed positions, with labels of their own; offset ticks', async () => {
    const fr = { p: frame({ box: [10, 10, 100, 40], x: { range: [0, 1] }, y: { range: [0, 10] } }) };
    const s = await build({
      frames: fr,
      objects: { ax: axes({ frame: 'p', x: { ticks: [{ at: 0, text: 'Γ' }, { at: 0.42, text: 'K' }, { at: 1, text: 'M' }] }, y: { ticks: 3, tickStart: 1 } }) },
    });
    expect(ticksOn(s, 'ax', 'x', 50)).toEqual([10, 52, 110]);
    expect(textsOf(s, 'ax').map((t) => t.content).slice(0, 3)).toEqual(['Γ', 'K', 'M']);
    // y: 1, 4, 7, 10 (from 1 every 3) → page 50 − 4·value
    expect(ticksOn(s, 'ax', 'y', 10).sort((a, b) => b - a)).toEqual([46, 34, 22, 10]);
    expect(textsOf(s, 'ax').map((t) => t.content).slice(3)).toEqual(['1', '4', '7', '10']);
    const listed = await build({ frames: fr, objects: { ax: axes({ frame: 'p', x: { ticks: [0, 0.25, 0.6] }, y: {} }) } });
    expect(textsOf(listed, 'ax').map((t) => t.content).slice(0, 3)).toEqual(['0.00', '0.25', '0.60']);
    expect(await errorsOf({ frames: fr, objects: { ax: axes({ frame: 'p', x: { ticks: [0, 2] }, y: {} }) } })).toMatch(/x\.ticks：2 在这根轴的范围之外/);
  });

  it('a second scale from a function: top axis in wavelength over frequency, each tick where c/f equals it', async () => {
    // f from 300 to 750 THz over 90 mm: λ from 1000 nm down to 400 nm
    const fr = { p: frame({ box: [10, 20, 90, 40], x: { range: ['300 THz', '750 THz'] }, y: { range: [0, 1] } }) };
    const s = await build({
      frames: fr,
      objects: {
        ax: axes({ frame: 'p', x: { unit: 'THz' }, y: {} }),
        top: axes({ frame: 'p', x: { side: 'top', scale: { fn: '299792458 m/s / x' }, unit: 'nm', ticks: '100 nm' } }),
      },
    });
    const c = 299792458;
    const at = ticksOn(s, 'top', 'x', 20).sort((a, b) => a - b);
    const want = [900, 800, 700, 600, 500, 400].map((l) => 10 + ((c / (l * 1e-9) - 300e12) / 450e12) * 90).sort((a, b) => a - b);
    expect(at.length).toBe(want.length);
    // tick positions within 0.0001 mm (path precision) of the closed form f = c/λ
    at.forEach((x, k) => expect(x).toBeCloseTo(want[k], 4));
    expect(textsOf(s, 'top').map((t) => t.content).sort()).toEqual(['400', '500', '600', '700', '800', '900']);
    const bad = await errorsOf({ frames: fr, objects: { top: axes({ frame: 'p', x: { side: 'top', scale: { fn: '(x - 500 THz)^2 / 1 THz^2' } } }) } });
    expect(bad).toMatch(/不是单调的/);
  });

  it('dB levels are numbers as written', async () => {
    const data = { t: csv('f,p\n1,-90\n2,-30\n', { columns: { f: 'GHz', p: 'dBm' }, source: 'test' }) };
    const fr = { p: frame({ box: [10, 10, 90, 40], x: { range: ['0 GHz', '3 GHz'] }, y: { range: ['-100 dBm', '0 dBm'] } }) };
    const s = await build({ data, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'f', y: 'p' }), ax: axes({ frame: 'p', x: { unit: 'GHz' }, y: { unit: 'dBm', ticks: '50 dBm' } }) } });
    expect(textsOf(s, 'ax').map((t) => t.content).slice(-3)).toEqual(['−100', '−50', '0']);
  });
});

describe('statistics as quantities', () => {
  const data = { d: csv('f,p,g\n1,-40,a\n2,-12.5,a\n3,-30,b\n4,-20,b\n', { columns: { f: 'GHz', p: 'dBm', g: 'text' }, source: 'test' }) };
  it('max, argmax, mean, median, sd, n: in text, in the column’s unit', async () => {
    const s = await build({
      data,
      stats: {
        pk: { data: 'd', column: 'p', stat: 'max' },
        at: { data: 'd', column: 'p', stat: 'argmax', at: 'f' },
        md: { data: 'd', column: 'p', stat: 'median' },
        sd: { data: 'd', column: 'p', stat: 'sd' },
        nb: { data: 'd', column: 'p', stat: 'n', where: { g: 'b' } } as never,
      },
      objects: { t: label({ at: ['10 mm', '10 mm'], text: '{pk:.1f} at {at in GHz:.0f}; median {md:.1f}; sd {sd:.4f}; n_b {nb:.0f}' }) },
    });
    // mean −25.625; sd = sqrt(Σ(x − m)² / 3)
    const xs = [-40, -12.5, -30, -20];
    const m = xs.reduce((a, b) => a + b) / 4;
    const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / 3);
    // each printed in its column's unit, joined by a narrow no-break space
    expect(textsOf(s, 't')[0].content).toBe(`−12.5\u202fdBm at 2\u202fGHz; median −25.0\u202fdBm; sd ${sd.toFixed(4)}\u202fdBm; n_b 2`);
  });
  it('argmax without at, or an unknown stat, is an error', async () => {
    expect(await errorsOf({ data, stats: { a: { data: 'd', column: 'p', stat: 'argmax' } }, objects: {} })).toMatch(/stats\.a\.at/);
    expect(await errorsOf({ data, stats: { a: { data: 'd', column: 'p', stat: 'mode' as never } }, objects: {} })).toMatch(/stats\.a\.stat/);
  });
});

describe('per-group text and compact letters', () => {
  // three groups: a and b far apart, c in between and noisy
  const raw = ['g,v', ...[10, 11, 12, 10.5, 11.5].map((v) => `a,${v}`), ...[20, 21, 22, 20.5, 21.5].map((v) => `b,${v}`), ...[12, 18, 15, 20, 11].map((v) => `c,${v}`)].join('\n');
  const data = { t: csv(raw, { columns: { g: 'text', v: '' }, source: 'test' }) };
  const fr = { p: frame({ box: [10, 10, 90, 50], x: { range: [0.5, 3.5] }, y: { range: [0, 30] } }) };
  it('groupText: n and the mean of each group, at its position', async () => {
    const s = await build({ data, frames: fr, objects: { n: groupText({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b', 'c'], y: 2, text: 'n = {n}, {mean:.2f}' }) } });
    expect(textsOf(s, 'n').map((t) => t.content)).toEqual(['n = 5, 11.00', 'n = 5, 21.00', 'n = 5, 15.20']);
    // 30 mm per unit from 0.5: x = 1 → 10 + 0.5 · 30 = 25 mm
    expect((textsOf(s, 'n')[0].box.x0 + textsOf(s, 'n')[0].box.x1) / 2).toBeCloseTo(25, 1);
  });
  it('letters follow the Holm-adjusted Welch tests: groups share a letter exactly when they do not differ', async () => {
    const g = { a: [10, 11, 12, 10.5, 11.5], b: [20, 21, 22, 20.5, 21.5], c: [12, 18, 15, 20, 11] };
    const pairs: [keyof typeof g, keyof typeof g][] = [['a', 'b'], ['a', 'c'], ['b', 'c']];
    const ps = adjustP(pairs.map(([x, y]) => welchTest(g[x], g[y]).p), 'holm');
    const differ = new Set(pairs.filter((_, k) => ps[k] < 0.05).map(([x, y]) => `${x}${y}`));
    const s = await build({ data, frames: fr, objects: { L: letters({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b', 'c'], adjust: 'holm' }) } });
    const lt = textsOf(s, 'L').map((t) => t.content);
    const share = (x: string, y: string) => [...x].some((ch) => y.includes(ch));
    pairs.forEach(([x, y], k) => expect(share(lt['abc'.indexOf(x)], lt['abc'.indexOf(y)]), `${x}–${y} (P ${ps[k]})`).toBe(!differ.has(`${x}${y}`)));
    // each sits 1.5 mm above its group's maximum: a's 12 → page 60 − 12·(50/30) = 40
    expect(textsOf(s, 'L')[0].box.y1).toBeCloseTo(40 - 1.5, 1);
  });
  it('compactLetters: insert-and-absorb gives letters that share exactly when pairs do not differ', () => {
    expect(compactLetters(3, [[0, 2]])).toEqual(['a', 'ab', 'b']);
    expect(compactLetters(3, [])).toEqual(['a', 'a', 'a']);
    // random patterns of 5 groups
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let trial = 0; trial < 200; trial++) {
      const differ: [number, number][] = [];
      for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) if (rnd() < 0.4) differ.push([i, j]);
      const L = compactLetters(5, differ);
      for (let i = 0; i < 5; i++)
        for (let j = i + 1; j < 5; j++) {
          const share = [...L[i]].some((c) => L[j].includes(c));
          expect(share).toBe(!differ.some(([a, b]) => a === i && b === j));
        }
    }
  });
  it('three groups without adjust is an error', async () => {
    expect(await errorsOf({ data, frames: fr, objects: { L: letters({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b', 'c'] }) } })).toMatch(/要写 adjust/);
  });
});

describe('Kaplan–Meier curves', () => {
  const rows = ['t,e,g', '2,1,x', '3,0,x', '5,1,x', '8,1,x', '9,0,x', '1,1,y', '2,1,y', '4,1,y', '4,0,y', '6,1,y'];
  const data = { s: csv(rows.join('\n'), { columns: { t: 'd', e: '', g: 'text' }, source: 'test' }) };
  const fr = { p: frame({ box: [10, 10, 100, 50], x: { range: ['0 d', '10 d'] }, y: { range: ['0 %', '100 %'] } }) };
  it('each group a step line through its product-limit estimate; censored ticks; the log-rank P in text', async () => {
    const s = await build({
      data,
      frames: fr,
      objects: { km: survival({ frame: 'p', data: 's', time: 't', event: 'e', by: 'g', groups: ['x', 'y'], colors: { x: '#0072B2', y: '#D55E00' } }), txt: label({ at: ['10 mm', '5 mm'], text: 'Log-rank {km:p}' }) },
    });
    const x = kaplanMeier([2, 3, 5, 8, 9], [1, 0, 1, 1, 0]);
    // page: 10 mm per day from x = 10, y 50 mm for 100 %
    const page = (t: number, sv: number) => [10 + t * 10, 60 - sv * 50];
    const want: number[][] = [page(0, 1)];
    let sv = 1;
    x.times.forEach((t, i) => {
      want.push(page(t, sv), page(t, x.survival[i]));
      sv = x.survival[i];
    });
    want.push(page(9, sv));
    const got = s.paths.km[0];
    expect(got.length).toBe(want.length);
    got.forEach((p, i) => (expect(p[0]).toBeCloseTo(want[i][0], 9), expect(p[1]).toBeCloseTo(want[i][1], 9)));
    expect(s.items.filter((i) => i.id === 'km').map((i) => i.stroke)).toEqual(['#0072B2', '#0072B2', '#D55E00', '#D55E00']);
    const lr = logRank([{ time: [2, 3, 5, 8, 9], event: [1, 0, 1, 1, 0] }, { time: [1, 2, 4, 4, 6], event: [1, 1, 1, 0, 1] }]);
    expect(textsOf(s, 'txt')[0].content).toBe(`Log-rank ${formatP(lr.p)}`);
  });
  it('an event flag other than 0/1, and a time beyond the axis, are errors', async () => {
    const bad = { s: csv('t,e\n1,2\n', { columns: { t: 'd', e: '' }, source: 'test' }) };
    expect(await errorsOf({ data: bad, frames: fr, objects: { km: survival({ frame: 'p', data: 's', time: 't', event: 'e' }) } })).toMatch(/第 2 行的事件标记不是 0 或 1/);
    const late = { s: csv('t,e\n12,1\n', { columns: { t: 'd', e: '' }, source: 'test' }) };
    expect(await errorsOf({ data: late, frames: fr, objects: { km: survival({ frame: 'p', data: 's', time: 't', event: 'e' }) } })).toMatch(/超出了 x 轴范围/);
  });
});

describe('significance labels turned upwards', () => {
  it('rotate: 90 draws each P value reading upwards, starting just above its bracket', async () => {
    const raw = ['g,v', ...[1, 2, 3, 2, 1].map((v) => `a,${v}`), ...[6, 7, 8, 7, 6].map((v) => `b,${v}`)].join('\n');
    const data = { t: csv(raw, { columns: { g: 'text', v: '' }, source: 'test' }) };
    const fr = { p: frame({ box: [10, 10, 40, 60], x: { range: [0.5, 2.5] }, y: { range: [0, 20] } }) };
    const s = await build({ data, frames: fr, objects: { sig: significance({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b'], pairs: [['a', 'b']], rotate: 90 }) } });
    const t = textsOf(s, 'sig')[0];
    // taller than wide: it reads upwards
    expect(t.box.y1 - t.box.y0).toBeGreaterThan(t.box.x1 - t.box.x0);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });
});

describe('bars, error bars, histograms, box plots', () => {
  // 1 data unit = 10 mm on x (0–8 over 80 mm), 1 = 5 mm on y (−5…5 over 50 mm, y up, 0 at page 35)
  const fr = { p: frame({ box: [10, 10, 80, 50], x: { range: [0, 8] }, y: { range: [-5, 5] } }) };
  const pg = (x: number, y: number) => [10 + 10 * x, 35 - 5 * y];
  const segs = (d: string) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)[LHV]/g)].length;

  it('asymmetric error bars: [down, up] columns, on points and bars', async () => {
    const data = { t: csv('x,y,lo,hi\n2,1,0.5,2\n5,-1,1,0.25\n', { columns: { x: '', y: '', lo: '', hi: '' }, source: 'test' }) };
    const s = await build({ data, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'x', y: 'y', yerr: ['lo', 'hi'] }), b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 1, yerr: ['lo', 'hi'], offset: 1 }) } });
    const stems = (id: string) => s.items.filter((i) => i.id === id && i.fill === 'none').flatMap((i) => [...i.d!.matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => m.slice(1).map(Number)));
    // point 1: from y 0.5 to 3; point 2: from −2 to −0.75
    expect(stems('pt').slice(0, 2)).toEqual([[...pg(2, 0.5), ...pg(2, 3)], [...pg(5, -2), ...pg(5, -0.75)]]);
    expect(stems('b').slice(0, 2)).toEqual([[...pg(3, 0.5), ...pg(3, 3)], [...pg(6, -2), ...pg(6, -0.75)]]);
    const neg = { t: csv('x,y,lo,hi\n2,1,-0.5,2\n', { columns: { x: '', y: '', lo: '', hi: '' }, source: 'test' }) };
    expect(await errorsOf({ data: neg, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'x', y: 'y', yerr: ['lo', 'hi'] }) } })).toMatch(/第 2 行的误差棒长度是负数/);
  });

  it('stacks: positive values pile up from 0, negative ones down from 0', async () => {
    const data = { a: csv('x,y\n2,3\n4,-2\n', { columns: { x: '', y: '' }, source: 'test' }), b: csv('x,y\n2,1\n4,-1\n', { columns: { x: '', y: '' }, source: 'test' }) };
    const s = await build({ data, frames: fr, objects: { s1: bars({ frame: 'p', data: 'a', x: 'x', y: 'y', width: 1, stack: 'k' }), s2: bars({ frame: 'p', data: 'b', x: 'x', y: 'y', width: 1, stack: 'k' }) } });
    const yRange = (id: string) => [...s.items.find((i) => i.id === id)!.d!.matchAll(/M[^Z]*Z/g)].map((m) => {
      const ys = [...m[0].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((q) => Number(q[2]));
      return [Math.min(...ys), Math.max(...ys)];
    });
    // s1: 0→3 and 0→−2; s2 on top: 3→4 and −2→−3
    expect(yRange('s1')).toEqual([[pg(0, 3)[1], pg(0, 0)[1]], [pg(0, 0)[1], pg(0, -2)[1]]]);
    expect(yRange('s2')).toEqual([[pg(0, 4)[1], pg(0, 3)[1]], [pg(0, -2)[1], pg(0, -3)[1]]]);
  });

  it('value labels: outside beyond the end (and its error bar), inside near the end; too big inside is an error', async () => {
    const data = { t: csv('x,y,e\n2,3,0.5\n5,-2,0.5\n', { columns: { x: '', y: '', e: '' }, source: 'test' }) };
    const s = await build({ data, frames: fr, objects: { b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 1, yerr: 'e', labels: {} }) } });
    const [t1, t2] = textsOf(s, 'b');
    expect([t1.content, t2.content]).toEqual(['3', '−2']);
    // above 3 + 0.5 (page 17.5) by 0.8 mm; below −2 − 0.5 (page 47.5) by 0.8 mm
    expect(t1.box.y1).toBeCloseTo(17.5 - 0.8, 1);
    expect(t2.box.y0).toBeCloseTo(47.5 + 0.8, 1);
    const tall = { t: csv('x,y\n2,4\n', { columns: { x: '', y: '' }, source: 'test' }) };
    const ins = await build({ data: tall, frames: fr, objects: { b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 1, fill: '#08306B', labels: { position: 'inside' } }) } });
    const ti = textsOf(ins, 'b')[0];
    expect(ti.box.y0).toBeCloseTo(15 + 0.8, 1);
    expect(ins.items.find((i) => i.id === 'b' && i.text)!.fill).toBe('#FFFFFF');
    const thin = { t: csv('x,y\n2,4\n', { columns: { x: '', y: '' }, source: 'test' }) };
    expect(await errorsOf({ data: thin, frames: fr, objects: { b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 0.1, labels: { position: 'inside', format: '.4f' } }) } })).toMatch(/放不进它的柱子/);
  });

  it('hatching: lines inside the bar, the given spacing apart', async () => {
    const data = { t: csv('x,y\n4,4\n', { columns: { x: '', y: '' }, source: 'test' }) };
    const s = await build({ data, frames: fr, objects: { b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 1, hatch: '|', hatchSpacing: 2 }) } });
    const h = s.items.filter((i) => i.id === 'b')[1];
    const xs = [...h.d!.matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => {
      const [x0, y0, x1, y1] = m.slice(1).map(Number);
      // vertical, inside the bar (45–55 mm × 15–35 mm)
      expect(x0).toBe(x1);
      expect(Math.min(y0, y1)).toBeCloseTo(15, 9);
      expect(Math.max(y0, y1)).toBeCloseTo(35, 9);
      return x0;
    });
    // every 2 mm across 45…55: 46, 48, 50, 52, 54 and both edges 46…54 inside → x = 46…54
    expect(xs.sort((a, b) => a - b)).toEqual([46, 48, 50, 52, 54]);
    const x = await build({ data, frames: fr, objects: { b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 1, hatch: 'x' }) } });
    expect(segs(x.items.filter((i) => i.id === 'b')[1].d!)).toBeGreaterThan(10);
  });

  it('a horizontal histogram: bins along y, counts along x', async () => {
    const data = { t: csv('v\n0.5\n1.5\n1.7\n2.2\n', { columns: { v: '' }, source: 'test' }) };
    const hf = { p: frame({ box: [10, 10, 60, 30], x: { range: [0, 3] }, y: { range: [0, 3] } }) };
    const s = await build({ data, frames: hf, objects: { h: histogram({ frame: 'p', data: 't', column: 'v', bins: { from: 0, to: 3, width: 1 }, horizontal: true }) } });
    // counts 1, 2, 1 → widths 20, 40, 20 mm from x = 10; bins 0–1 at page y 40–30, 1–2 at 30–20
    const r = [...s.items.find((i) => i.id === 'h')!.d!.matchAll(/M[^Z]*Z/g)].map((m) => [...m[0].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((q) => [Number(q[1]), Number(q[2])]));
    const ext = r.map((pts) => [Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))]);
    expect(ext).toEqual([[30, 30, 40], [50, 20, 30], [30, 10, 20]]);
  });

  it('dashed whiskers: the stems one dashed item, caps and box solid', async () => {
    const raw = 'g,v\n' + [1, 2, 3, 4, 5, 6, 7].map((v) => `a,${v}`).join('\n');
    const data = { t: csv(raw, { columns: { g: 'text', v: '' }, source: 'test' }) };
    const bf = { p: frame({ box: [10, 10, 40, 40], x: { range: [0.5, 1.5] }, y: { range: [0, 8] } }) };
    const s = await build({ data, frames: bf, objects: { b: boxplot({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a'], width: 0.5, whiskerDash: '2 1' }) } });
    const it = s.items.filter((i) => i.id === 'b');
    const dashed = it.filter((i) => i.dash === '2 1');
    expect(dashed.length).toBe(1);
    // two stems, q3 → high and q1 → low
    expect(segs(dashed[0].d!)).toBe(2);
    expect(it.filter((i) => !i.dash).length).toBe(it.length - 1);
  });
});

describe('markers and legends', () => {
  const data = { t: csv('x,y,g\n1,1,a\n2,2,a\n1,3,b\n2,4,b\n', { columns: { x: '', y: '', g: 'text' }, source: 'test' }) };
  const fr = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 3] }, y: { range: [0, 5] } }) };
  it('markers per group with by', async () => {
    const s = await build({ data, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'x', y: 'y', by: 'g', groups: ['a', 'b'], markers: { a: 'square', b: 'triangle' } }) } });
    const [a, b] = ['pt·a', 'pt·b'].map((id) => s.items.find((i) => i.id === id)!.d!);
    // squares: H/V paths; triangles: three-point polygons
    expect(a).toMatch(/H.*V.*H.*Z/);
    expect((b.match(/M[^Z]*Z/)![0].match(/L/g) ?? []).length).toBe(2);
    expect(await errorsOf({ data, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'x', y: 'y', by: 'g', groups: ['a', 'b'], markers: { a: 'square' } }) } })).toMatch(/没有给组 b 标记/);
  });
  it("'rect' markers: width/height = aspect, area of the square", async () => {
    const s = await build({ data, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'x', y: 'y', marker: 'rect', markerAspect: 4, size: 2 }) } });
    const m = /^M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)V(-?[\d.]+)/.exec(s.items.find((i) => i.id === 'pt')!.d!)!.slice(1).map(Number);
    const [w, h] = [m[2] - m[0], m[3] - m[1]];
    const R = (2 * 25.4) / 72 / 2;
    expect(w / h).toBeCloseTo(4, 3);
    // path data keep 0.0001 mm: the area to that precision
    expect(w * h).toBeCloseTo(4 * R * R, 3);
  });
  it('a legend background: a box behind every row, padding round it, drawn before the samples', async () => {
    const s = await build({ data, frames: fr, objects: { pt: points({ frame: 'p', data: 't', x: 'x', y: 'y' }), k: legend({ frame: 'p', at: [0.2, 4.8], title: 'Kind', entries: [{ of: 'pt', text: 'points' }], background: 'white', border: 'gray', padding: 1.5 }) } });
    const items = s.items.filter((i) => i.id === 'k');
    expect(items[0].fill).toBe('white');
    const pts = [...items[0].d!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((q) => [Number(q[1]), Number(q[2])]);
    const box = { x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])), y0: Math.min(...pts.map((p) => p[1])), y1: Math.max(...pts.map((p) => p[1])) };
    for (const t of textsOf(s, 'k')) {
      expect(t.box.x0).toBeGreaterThanOrEqual(box.x0 + 1.5 - 1e-6);
      expect(t.box.x1).toBeLessThanOrEqual(box.x1 - 1.5 + 0.2);
      expect(t.box.y0).toBeGreaterThanOrEqual(box.y0 + 1.5 - 1e-6);
      expect(t.box.y1).toBeLessThanOrEqual(box.y1 - 1.5 + 0.5);
    }
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });
});

describe('intervals: text that does not fit its bar', () => {
  // 74 mm for 33.6 d: the first bar is 1.8 d ≈ 3.96 mm, too narrow for "993" at 6 pt; the next bar starts there
  const fr = { t: frame({ box: [10, 20, 74, 10], x: { range: ['0 d', '33.6 d'] }, y: { range: [0, 1] } }) };
  const items = [{ from: 0, to: '1.8 d', text: '993' }, { from: '1.8 d', to: '7 d', text: '136' }];
  it('goes above its bar when the next bar leaves no room on the right; texts are drawn after every bar', async () => {
    const s = await build({ frames: fr, objects: { iv: intervals({ frame: 't', items, size: 6 }) } });
    const [a, b] = textsOf(s, 'iv');
    expect(a.content).toBe('993');
    // above the bar (whose top is at 25 − 2 = 23 mm), centred on it
    expect(a.box.y1).toBeLessThanOrEqual(23 - 0.6 + 1e-6);
    expect((a.box.x0 + a.box.x1) / 2).toBeCloseTo(10 + (1.8 / 33.6) * 74 / 2, 1);
    // apart from the other text
    expect(a.box.x1 < b.box.x0 || a.box.y1 < b.box.y0).toBe(true);
    // both bars come before any text in the drawing order
    const order = s.items.filter((i) => i.id === 'iv').map((i) => (i.text ? 't' : 'b')).join('');
    expect(order.startsWith('bb')).toBe(true);
  });
  it('no free place at all: an error naming the room, never a hidden text', async () => {
    const crowded = [{ from: 0, to: '1.8 d', text: '993' }, { from: '1.8 d', to: '3 d', text: '1360' }, { from: '3 d', to: '7 d', text: '7' }];
    expect(await errorsOf({ frames: fr, objects: { iv: intervals({ frame: 't', items: crowded, size: 6 }) } })).toMatch(/放不进条里，右边只有/);
  });
});

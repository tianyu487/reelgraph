/**
 * Tables (src/core/diagram/table.ts), compiled directly with a small context that shapes text with the real
 * fonts (shapeText) and draws it as drawText does (box from the line metrics and the glyph ink, baseline
 * at `at`). Column positions, decimal points, row heights, rules and placement are checked against widths
 * summed here from shapeText, independently of the table's own measuring.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { setFaceSources } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { loadText, shapeText } from '../src/core/diagram/text';
import { compileTable, decimalSplit, TABLE_PAD, type TableContext, type TableOut, type TableSpec, type TableTextStyle } from '../src/core/diagram/table';
import type { Box, Item } from '../src/core/diagram/build';

const PT = 25.4 / 72;
const SIZE = 7; // pt, the figure's text size here
const RULE = 0.5 * PT; // rule width, mm

/** {name:.Nf} and {name} with these values; {{ }} literal braces. */
function fill(t: string, v: Record<string, number>): string {
  return t.replace(/\{\{|\}\}|\{([^{}]*)\}/g, (whole, inner: string | undefined) => {
    if (inner === undefined) return whole[0];
    const m = /^(\w+)(?::\.(\d+)f)?$/.exec(inner.trim())!;
    const x = v[m[1]];
    if (x === undefined) throw new Error(`no ${m[1]}`);
    return m[2] === undefined ? String(x) : x.toFixed(Number(m[2]));
  });
}

const shape = (s: string, weight = 400) => shapeText(s, { family: 'sans', weight, size: SIZE * PT });
/** drawText's ink above/below the baseline (line metrics, or the glyphs where they reach further). */
const upOf = (s: string, w = 400) => Math.max(shape(s, w).ascent * 0.8, -shape(s, w).inkTop);
const downOf = (s: string, w = 400) => Math.max(shape(s, w).descent * 0.7, shape(s, w).inkBottom);

interface Drawn {
  content: string;
  at: [number, number];
  box: Box;
  xs: number[];
  weight: number;
}

function harness(o: Partial<TableSpec>, values: Record<string, number> = {}, at: [number, number] = [20, 30], extra: Partial<TableContext> = {}) {
  const errors: { path: string; message: string }[] = [];
  const drawn: Drawn[] = [];
  const draw = (template: string, v: Record<string, number>, p: [number, number], ts: TableTextStyle, out: TableOut | null): Box => {
    const s = fill(template, v);
    const weight = ts.weight ?? 400;
    const sh = shape(s, weight);
    const box = { x0: p[0], y0: p[1] - upOf(s, weight), x1: p[0] + sh.width, y1: p[1] + downOf(s, weight) };
    if (out) {
      out.item({ d: sh.d, transform: `translate(${p[0]} ${p[1]})`, fill: '#000000' });
      out.box(box);
      drawn.push({ content: s, at: p, box, xs: sh.xs, weight });
    }
    return box;
  };
  const ctx: TableContext = {
    id: 'tab',
    path: 'objects.tab',
    o: { type: 'table', at: [0, 0], rows: [], ...o } as TableSpec,
    at: () => at,
    st: { stroke: '#000000', width: RULE, fill: 'none' },
    err: (path, message) => errors.push({ path, message }),
    textOf: (_p, t) => (typeof t === 'string' ? t : null),
    fill,
    drawText: (t, v, p, ts, out) => draw(t, v, p, ts, out),
    measureText: (t, v, ts) => draw(t, v, [0, 0], ts, null),
    target: (name) => (name === 'lineA' || name === 'lineB' ? {} : name === 'guide' ? { aux: true } : undefined),
    ...extra,
  };
  const fn = compileTable(ctx);
  const items: Omit<Item, 'id'>[] = [];
  const anchors: Record<string, [number, number]> = {};
  const boxes: Box[] = [];
  if (fn)
    fn(values, {}, {
      item: (i) => items.push(i),
      anchor: (name, p) => (anchors[name] = p),
      extend: () => {},
      box: (b) => boxes.push(b),
    });
  return { errors, drawn, items, anchors, boxes, ok: !!fn };
}

/** y of each horizontal rule in the rule item's path data, and its x extent. */
function rulesOf(items: Omit<Item, 'id'>[]) {
  const it = items.find((i) => i.d?.includes('H') && i.stroke === '#000000' && i.fill === 'none')!;
  return [...it.d!.matchAll(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)/g)].map((m) => ({ x0: Number(m[1]), y: Number(m[2]), x1: Number(m[3]) }));
}

const ALL_TEXT = 'DeviceJscFFVocPCEOne stepThree stepn/a—0123456789.-−()% xABcontrol and treated longer group';

beforeAll(async () => {
  setFaceSources(nodeFaceSources(import.meta.url));
  await loadText('sans', ALL_TEXT);
  await loadText('sans', ALL_TEXT, true);
});

describe('table layout', () => {
  const [padX, padY] = TABLE_PAD;
  const header = ['Device', 'Jsc', 'FF'];
  const rows = [
    ['One step', 'x', 'FF'],
    ['Three step', 'Voc', 'PCE'],
  ];

  it('places columns from measured widths plus padding (left, center, right)', () => {
    const r = harness({ header, rows, align: ['left', 'center', 'right'] });
    expect(r.errors).toEqual([]);
    // content width of each column: the widest cell, header included (shapeText here)
    const W = [0, 1, 2].map((j) => Math.max(...[header, ...rows].map((row) => shape(row[j]).width)));
    const left = [20 + padX, 20 + W[0] + 3 * padX, 20 + W[0] + W[1] + 5 * padX];
    const find = (s: string) => r.drawn.find((d) => d.content === s)!;
    // column 0, left
    expect(find('One step').at[0]).toBeCloseTo(left[0], 10);
    expect(find('Three step').at[0]).toBeCloseTo(left[0], 10);
    // column 1: header 'Jsc' centred (header of a center column), cells centred
    for (const s of ['Jsc', 'x', 'Voc']) expect(find(s).at[0] + shape(s).width / 2).toBeCloseTo(left[1] + W[1] / 2, 10);
    // column 2: right edges flush (header follows the column)
    for (const s of ['FF', 'PCE']) for (const d of r.drawn.filter((q) => q.content === s)) expect(d.at[0] + shape(s).width).toBeCloseTo(left[2] + W[2], 10);
    // the box: all columns with their padding
    const width = W[0] + W[1] + W[2] + 6 * padX;
    expect(r.anchors.topRight[0] - r.anchors.topLeft[0]).toBeCloseTo(width, 10);
  });

  it('aligns a decimal column on the decimal point, whole numbers at their end, text centred', () => {
    const v = { a: 1.5, b: 12.345, c: 0.25, d: -3, e: 100.1 };
    const body = [
      ['p', '{a:.1f}'],
      ['q', '{b:.3f}'],
      ['r', '{c:.2f}'],
      ['s', '{d}'],
      ['t', '{e:.1f} %'],
      ['u', 'n/a'],
    ];
    const r = harness({ header: ['', 'PCE'], rows: body }, v);
    expect(r.errors).toEqual([]);
    const cells = r.drawn.filter((d) => /\d|n\/a/.test(d.content));
    expect(cells.length).toBe(6);
    // the point of each number, from the whole string as shaped (xs of the '.' character)
    const pointX = (d: Drawn) => {
      const k = [...d.content].indexOf('.');
      return k >= 0 ? d.at[0] + d.xs[k] : d.at[0] + shape(d.content).width; // '-3': its end
    };
    const nums = cells.filter((d) => d.content !== 'n/a');
    const p0 = pointX(nums[0]);
    for (const d of nums) expect(pointX(d)).toBeCloseTo(p0, 10);
    // the column: L (widest before the point), R (widest after), centred in max(L + R, other widths)
    const before = nums.map((d) => {
      const k = [...d.content].indexOf('.');
      return k >= 0 ? shape(d.content).xs[k] : shape(d.content).width;
    });
    const L = Math.max(...before);
    const R = Math.max(...nums.map((d, i) => shape(d.content).width - before[i]));
    const W1 = Math.max(L + R, shape('PCE').width, shape('n/a').width);
    const W0 = Math.max(...['p', 'q', 'r', 's', 't', 'u'].map((s) => shape(s).width));
    const left1 = 20 + W0 + 3 * padX;
    expect(p0).toBeCloseTo(left1 + (W1 - (L + R)) / 2 + L, 10);
    // 'n/a' and the header centred in the column
    const na = cells.find((d) => d.content === 'n/a')!;
    expect(na.at[0] + shape('n/a').width / 2).toBeCloseTo(left1 + W1 / 2, 10);
    const pce = r.drawn.find((d) => d.content === 'PCE')!;
    expect(pce.at[0] + shape('PCE').width / 2).toBeCloseTo(left1 + W1 / 2, 10);
    // the longest number reaches exactly the block's edges
    expect(Math.min(...nums.map((d) => d.at[0]))).toBeCloseTo(left1 + (W1 - (L + R)) / 2, 10);
    expect(Math.max(...nums.map((d) => d.at[0] + shape(d.content).width))).toBeCloseTo(left1 + (W1 + (L + R)) / 2, 10);
  });

  it('decimalSplit: first point followed by a digit, else the end of the first digits', () => {
    expect(decimalSplit('12.34')).toBe(2);
    expect(decimalSplit('−0.5 (0.1)')).toBe(2);
    expect(decimalSplit('n = 12')).toBe(6);
    expect(decimalSplit('v1. 2')).toBe(2);
    expect(decimalSplit('n/a')).toBe(null);
  });

  it('rows have one height from the measured ink; rules on the row edges', () => {
    const r = harness({ header, rows });
    expect(r.errors).toEqual([]);
    const texts = [...header, ...rows.flat()];
    const up = Math.max(...texts.map((s) => upOf(s)));
    const down = Math.max(...texts.map((s) => downOf(s)));
    const H = 2 * padY + up + down;
    // baselines
    const base = (s: string) => r.drawn.find((d) => d.content === s)!.at[1];
    expect(base('Device')).toBeCloseTo(30 + padY + up, 10);
    expect(base('One step')).toBeCloseTo(30 + H + padY + up, 10);
    expect(base('Three step')).toBeCloseTo(30 + 2 * H + padY + up, 10);
    // rules: top, below the header, bottom (4 decimals in path data)
    const rl = rulesOf(r.items);
    expect(rl.map((q) => q.y)).toEqual([30, 30 + H, 30 + 3 * H].map((y) => Math.round(y * 1e4) / 1e4));
    const width = r.anchors.topRight[0] - r.anchors.topLeft[0];
    for (const q of rl) {
      expect(q.x0).toBeCloseTo(20, 4);
      expect(q.x1).toBeCloseTo(20 + width, 4);
    }
    // no rule touches text: every text box stays clear of each rule's ink (half the rule width)
    for (const d of r.drawn) for (const q of rl) expect(d.box.y0 >= q.y + RULE / 2 - 1e-9 || d.box.y1 <= q.y - RULE / 2 + 1e-9).toBe(true);
    // no two texts overlap
    for (const [i, a] of r.drawn.entries())
      for (const b of r.drawn.slice(i + 1)) expect(a.box.x1 <= b.box.x0 || b.box.x1 <= a.box.x0 || a.box.y1 <= b.box.y0 || b.box.y1 <= a.box.y0).toBe(true);
    // the recorded box
    const last = r.boxes[r.boxes.length - 1];
    expect(last).toEqual({ x0: 20, y0: 30, x1: 20 + width, y1: 30 + 3 * H });
    // no header: no header rule
    const n = harness({ rows });
    expect(rulesOf(n.items).length).toBe(2);
    expect(harness({ header, rows, rules: false }).items.some((i) => i.stroke === '#000000' && i.d?.includes('H'))).toBe(false);
  });

  it('a bold header is measured bold', () => {
    const r = harness({ header, rows, headerWeight: 700, align: 'left' });
    const W0 = Math.max(shape('Device', 700).width, shape('One step').width, shape('Three step').width);
    const W1 = Math.max(shape('Jsc', 700).width, shape('x').width, shape('Voc').width);
    expect(r.drawn.find((d) => d.content === 'Jsc')!.weight).toBe(700);
    expect(r.drawn.find((d) => d.content === 'Jsc')!.at[0]).toBeCloseTo(20 + W0 + 3 * padX, 10);
    expect(r.drawn.find((d) => d.content === 'FF' && d.weight === 700)!.at[0]).toBeCloseTo(20 + W0 + W1 + 5 * padX, 10);
  });

  it('places the box by anchor and baseline at `at`', () => {
    const ref = harness({ header, rows });
    const w = ref.anchors.topRight[0] - ref.anchors.topLeft[0];
    const h = ref.anchors.bottomLeft[1] - ref.anchors.topLeft[1];
    const mid = harness({ header, rows, anchor: 'middle', baseline: 'middle' }, {}, [50, 40]);
    expect(mid.anchors.center[0]).toBeCloseTo(50, 10);
    expect(mid.anchors.center[1]).toBeCloseTo(40, 10);
    expect(mid.anchors.topLeft[0]).toBeCloseTo(50 - w / 2, 10);
    const end = harness({ header, rows, anchor: 'end', baseline: 'bottom' }, {}, [50, 40]);
    expect(end.anchors.bottomRight).toEqual([50, 40]);
    expect(end.anchors.topLeft[0]).toBeCloseTo(50 - w, 10);
    expect(end.anchors.topLeft[1]).toBeCloseTo(40 - h, 10);
    // every text moved by the same amount
    for (const [i, d] of end.drawn.entries()) {
      expect(d.at[0] - ref.drawn[i].at[0]).toBeCloseTo(30 - w, 10);
      expect(d.at[1] - ref.drawn[i].at[1]).toBeCloseTo(10 - h, 10);
    }
    // cell anchors: centre of the cell
    expect(ref.anchors.r1c1[1]).toBeCloseTo(30 + 1.5 * (h / 3), 10);
    expect(ref.anchors.h2[1]).toBeCloseTo(30 + 0.5 * (h / 3), 10);
  });

  it('swatches: a sample column first, as wide as asked, inside the row padding', () => {
    const calls: { of: string; box: Box }[] = [];
    const r = harness({ header, rows, swatches: ['lineA', null], swatchWidth: 5, align: 'left' }, {}, [20, 30], { sample: (of, box) => calls.push({ of, box }) });
    expect(r.errors).toEqual([]);
    expect(calls.length).toBe(1);
    const texts = [...header, ...rows.flat()];
    const H = 2 * padY + Math.max(...texts.map((s) => upOf(s))) + Math.max(...texts.map((s) => downOf(s)));
    expect(calls[0].of).toBe('lineA');
    expect(calls[0].box.x0).toBeCloseTo(20 + padX, 10);
    expect(calls[0].box.x1).toBeCloseTo(20 + padX + 5, 10);
    expect(calls[0].box.y0).toBeCloseTo(30 + H + padY, 10);
    expect(calls[0].box.y1).toBeCloseTo(30 + 2 * H - padY, 10);
    expect(r.drawn.find((d) => d.content === 'One step')!.at[0]).toBeCloseTo(20 + 5 + 3 * padX, 10);
  });
});

describe('table errors', () => {
  const msgs = (o: Partial<TableSpec>, extra: Partial<TableContext> = {}) => harness(o, { a: 1 }, [0, 0], extra).errors.map((e) => `${e.path}: ${e.message}`);

  it('ragged rows, empty cells, alignments, padding, rules, anchors', () => {
    expect(msgs({ header: ['a', 'b'], rows: [['x', 'y'], ['z']] }).join()).toMatch(/rows\[1\].*第 2 行有 1 列，表头有 2 列/);
    expect(msgs({ rows: [] }).join()).toMatch(/rows 至少要有一行/);
    expect(msgs({ rows: [['x', '']] }).join()).toMatch(/rows\[0\]\[1\].*是空的/);
    expect(msgs({ rows: [['x', '']], empty: 'blank' })).toEqual([]);
    expect(msgs({ header: ['', 'b'], rows: [['x', 'y']] })).toEqual([]); // empty header cell is fine
    expect(msgs({ rows: [['x', 'y']], align: ['left', 'middle' as never] }).join()).toMatch(/align\[1\].*'left'、'center'、'right'、'decimal'/);
    expect(msgs({ rows: [['x', 'y']], align: ['left'] }).join()).toMatch(/表有 2 列，align 要写 2 个/);
    expect(msgs({ rows: [['x', 'y']], headerAlign: 'decimal' as never }).join()).toMatch(/表头没有小数点/);
    expect(msgs({ rows: [['x', 'y']], padding: [0, 0.4] }).join()).toMatch(/左右留白要大于 0/);
    expect(msgs({ rows: [['x', 'y']], padding: [1, 0.05] }).join()).toMatch(/上下留白 0.05 mm 要大于横线宽度的一半/);
    expect(msgs({ rows: [['x', 'y']], padding: [1, 0.05], rules: false })).toEqual([]);
    expect(msgs({ rows: [['x', 'y']], rules: { header: true } }).join()).toMatch(/没有表头/);
    expect(msgs({ rows: [['x', 'y']], rules: { left: true } as never }).join()).toMatch(/不画竖线/);
    expect(msgs({ rows: [['x', 'y']], anchor: 'left' as never }).join()).toMatch(/anchor 写 'start'/);
    expect(msgs({ rows: [['x', 'y']], baseline: 'baseline' as never }).join()).toMatch(/baseline 写 'top'/);
    expect(msgs({ rows: [['x', 3 as never]] }).join()).toMatch(/写成文字模板/);
  });

  it('numbers in a decimal column come from the model', () => {
    expect(msgs({ rows: [['x', '23.4']] }).join()).toMatch(/直接写了数字/);
    expect(msgs({ rows: [['x', '{a:.1f} (n = 5)']] }).join()).toMatch(/直接写了数字/);
    expect(msgs({ rows: [['x', '{a:.1f} %']] })).toEqual([]);
    expect(msgs({ rows: [['Device 1', '{a:.1f}']] })).toEqual([]); // the first column is text by default
    expect(msgs({ rows: [['x', '$\\alpha$']] }).join()).toMatch(/不能写公式/);
    expect(msgs({ rows: [['x', '23.4']], align: 'center' })).toEqual([]);
  });

  it('swatches name drawn objects, one per row', () => {
    const sample = () => {};
    expect(msgs({ rows: [['x', 'y']], swatches: ['lineA', 'lineB'] }, { sample }).join()).toMatch(/要和 rows 一样有 1 项/);
    expect(msgs({ rows: [['x', 'y']], swatches: ['nope'] }, { sample }).join()).toMatch(/没有对象 nope/);
    expect(msgs({ rows: [['x', 'y']], swatches: ['guide'] }, { sample }).join()).toMatch(/辅助对象/);
    expect(msgs({ rows: [['x', 'y']], swatches: ['tab'] }, { sample }).join()).toMatch(/不能写表格自己/);
    expect(msgs({ rows: [['x', 'y']], swatches: ['lineA'] }).join()).toMatch(/画不了色块/);
    expect(msgs({ rows: [['x', 'y']], swatchWidth: 4 }).join()).toMatch(/只和 swatches 一起写/);
  });
});

describe('column groups above the header', () => {
  const [padX, padY] = TABLE_PAD;
  const header = ['Device', 'Jsc', 'FF', 'Jsc', 'FF'];
  const rows = [['One step', 'x', 'FF', 'x', 'FF']];
  const find = (r: ReturnType<typeof harness>, s: string) => r.drawn.filter((d) => d.content === s);

  it('centres each group over its columns, rules under it within the content, header rule below the header', () => {
    const r = harness({ header, rows, align: 'center', groups: [{ text: 'A', columns: [2, 3] }, { text: 'B', columns: [4, 5] }] });
    expect(r.errors).toEqual([]);
    const W = [0, 1, 2, 3, 4].map((j) => Math.max(...[header, ...rows].map((row) => shape(row[j]).width)));
    const colLeft = (j: number) => 20 + W.slice(0, j).reduce((s, w) => s + w, 0) + 2 * padX * j;
    const xa = colLeft(1) + padX;
    const xb = colLeft(2) + padX + W[2];
    const [A] = find(r, 'A');
    expect(A.at[0] + shape('A').width / 2).toBeCloseTo((xa + xb) / 2, 10);
    // rows: group, header, body, all the same height; group row first
    const H = padY + Math.max(...['A', 'B', ...header, ...rows[0]].map((t) => upOf(t))) + Math.max(...['A', 'B', ...header, ...rows[0]].map((t) => downOf(t))) + padY;
    expect(find(r, 'Device')[0].at[1] - A.at[1]).toBeCloseTo(H, 10);
    // rules: the two group rules (separate items), top, header (under the header row), bottom
    const groupRules = r.items.filter((i) => /^M[-\d.]+ [-\d.]+H[-\d.]+$/.test(i.d ?? '') && i.fill === 'none');
    expect(groupRules.length).toBe(2);
    const g = [...groupRules[0].d!.matchAll(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)/g)][0].slice(1).map(Number);
    expect(g[0]).toBeCloseTo(xa, 3);
    expect(g[2]).toBeCloseTo(xb, 3);
    expect(g[1]).toBeCloseTo(30 + H, 3);
    const main = rulesOf(r.items.filter((i) => !groupRules.includes(i)));
    expect(main.map((m) => m.y)).toEqual([30, 30 + 2 * H, 30 + 3 * H].map((y) => expect.closeTo(y, 3)));
    // the two groups' rules do not join: a gap of two paddings between them
    const g2 = [...groupRules[1].d!.matchAll(/M(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)/g)][0].slice(1).map(Number);
    expect(g2[0] - g[2]).toBeCloseTo(2 * padX, 3);
    expect(r.anchors.g1[0]).toBeCloseTo((xa + xb) / 2, 10);
  });

  it('a group wider than its columns widens them equally', () => {
    const long = 'control and treated longer group';
    const r = harness({ header, rows, align: 'center', groups: [{ text: long, columns: [2, 3] }] });
    expect(r.errors).toEqual([]);
    const W = [0, 1, 2, 3, 4].map((j) => Math.max(...[header, ...rows].map((row) => shape(row[j]).width)));
    const extra = (shape(long).width - (W[1] + W[2] + 2 * padX)) / 2;
    expect(extra).toBeGreaterThan(0);
    const width = W.reduce((s, w) => s + w, 0) + 2 * extra + 10 * padX;
    expect(r.anchors.topRight[0] - r.anchors.topLeft[0]).toBeCloseTo(width, 10);
    const [g] = find(r, long);
    expect(g.at[0]).toBeCloseTo(20 + W[0] + 2 * padX + padX, 10);
  });

  it('refuses overlapping groups, columns out of range, and groups without a header', () => {
    expect(harness({ header, rows, groups: [{ text: 'A', columns: [2, 3] }, { text: 'B', columns: [3, 4] }] }).errors[0].message).toMatch(/重叠/);
    expect(harness({ header, rows, groups: [{ text: 'A', columns: [2, 6] }] }).errors[0].message).toMatch(/1 到 5/);
    expect(harness({ rows, groups: [{ text: 'A', columns: [2, 3] }] }).errors[0].message).toMatch(/先写 header/);
  });
});

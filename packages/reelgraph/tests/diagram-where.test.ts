/**
 * Selecting rows (`where`) and drawing one series per group (`by`): which rows each object reads, the
 * colours, the legend, fits on a selection (compared with least squares worked out here), and messages that
 * still name the rows' lines in the file.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildFigure, compileDiagram, csv, dataLine, diagram, fit, frame, legend, markFaceSourcesSet, plot, points, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { selectRows } from '../src/core/diagram/where';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

// week of birth, a percentage, and a group; the cutoff is at week 0
const RAW = 'week,pct,g\n-12,1.0,a\n-8,1.4,b\n-4,1.9,a\n4,9.1,b\n8,9.4,a\n12,10.2,b\n16,10.1,a';
const T = csv(RAW, { columns: { week: 'week', pct: '', g: 'text' }, source: 'test' });
const P: DiagramAsset['frames'] = { p: frame({ box: [10, 10, 80, 50], x: { range: ['-20 week', '20 week'] }, y: { range: [0, 12] } }) };

async function build(objects: DiagramAsset['objects'], extra: Partial<DiagramAsset> = {}) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, data: { t: T }, frames: P, objects, ...extra }));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return { c, s: buildFigure(c) };
}
/** Marker centres of a points item ('M x y' of each circle's start, minus the radius). */
const markers = (d: string, r: number) => [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]) + r, Number(m[2])]);
const pageX = (week: number) => 10 + ((week + 20) / 40) * 80;
const pageY = (v: number) => 60 - (v / 12) * 50;

describe('where', () => {
  it('keeps the rows inside a closed interval (bounds included) and of named groups', () => {
    const errs: string[] = [];
    const e = (p: string, m: string) => errs.push(`${p}：${m}`);
    expect(selectRows(T, { week: ['-8 week', '8 week'] }, 'w', e)).toEqual([1, 2, 3, 4]);
    expect(selectRows(T, { week: [null, '-1 week'] }, 'w', e)).toEqual([0, 1, 2]);
    // 28 d = 4 weeks: units are converted, the bound row kept
    expect(selectRows(T, { week: ['28 d', null], g: 'b' }, 'w', e)).toEqual([3, 5]);
    expect(selectRows(T, { g: ['a', 'b'] }, 'w', e)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(errs).toEqual([]);
    expect(selectRows(T, { week: ['1 m', null] }, 'w', e)).toBeNull();
    expect(selectRows(T, { g: 'c' }, 'w', e)).toBeNull();
    expect(selectRows(T, { nope: 'a' }, 'w', e)).toBeNull();
    expect(selectRows(T, { week: ['30 week', null] }, 'w', e)).toBeNull();
    expect(errs.join('\n')).toMatch(/单位和 "week" 列（week）不一致[\s\S]*没有 "c"[\s\S]*没有 "nope" 列[\s\S]*没有一行满足/);
  });

  it('points read only the selected rows', async () => {
    const { s } = await build({ left: points({ frame: 'p', data: 't', x: 'week', y: 'pct', where: { week: [null, '0 week'] }, size: 3 }) });
    const R = (3 * 25.4) / 72 / 2;
    const got = markers(s.items.find((i) => i.id === 'left')!.d!, R);
    const want = [[-12, 1.0], [-8, 1.4], [-4, 1.9]].map(([w, v]) => [pageX(w), pageY(v)]);
    expect(got.length).toBe(3);
    got.forEach(([x, y], i) => {
      expect(x).toBeCloseTo(want[i][0], 3);
      expect(y).toBeCloseTo(want[i][1], 3);
    });
  });

  it('a fit on a selection equals least squares on those rows', async () => {
    const { c } = await build(
      { line: plot({ frame: 'p', fit: 'right', width: 0.8 }) },
      { fits: { right: fit({ data: 't', x: 'week', y: 'pct', where: { week: ['0 week', null] }, model: 'a + b * week', params: { a: 9, b: '0 week^-1' } }) } },
    );
    // ordinary least squares on (4, 9.1), (8, 9.4), (12, 10.2), (16, 10.1), weeks in seconds (SI)
    const W = 604800;
    const xs = [4, 8, 12, 16].map((w) => w * W);
    const ys = [9.1, 9.4, 10.2, 10.1];
    const mx = xs.reduce((a, b) => a + b) / 4;
    const my = ys.reduce((a, b) => a + b) / 4;
    const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
    const a = my - b * mx;
    const v = c.model.evaluate(0);
    expect(v.a).toBeCloseTo(a, 9);
    expect(v.b / b).toBeCloseTo(1, 9);
  });

  it('a row outside the axis is named by its line in the file, not in the selection', async () => {
    const raw = 'week,pct,g\n-12,1,a\n-8,1,b\n-4,30,a';
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, data: { t: csv(raw, { columns: { week: 'week', pct: '', g: 'text' }, source: 'test' }) }, frames: P, objects: { a: points({ frame: 'p', data: 't', x: 'week', y: 'pct', where: { g: 'a' } }) } }));
    expect(c.errors.join()).toMatch(/第 3 行（week = -4，pct = 30） 在坐标范围外/);
  });
});

describe('by', () => {
  it('one series per group, in the default colours, the legend listing the groups', async () => {
    const { s } = await build({
      pts: points({ frame: 'p', data: 't', x: 'week', y: 'pct', by: 'g', groups: ['b', 'a'] }),
      key: legend({ frame: 'p', at: ['-19 week', 11.5], entries: [{ of: 'pts' }] }),
    });
    const items = s.items.filter((i) => i.id.startsWith('pts'));
    expect(items.map((i) => [i.id, i.fill])).toEqual([
      ['pts·b', '#0072B2'],
      ['pts·a', '#E69F00'],
    ]);
    expect(s.texts!.filter((t) => t.id === 'key').map((t) => t.content)).toEqual(['b', 'a']);
  });

  it('a line per group, never joined across groups; colours given per group', async () => {
    const { s } = await build({ ln: dataLine({ frame: 'p', data: 't', x: 'week', y: 'pct', by: 'g', colors: { a: 'red', b: '#333333' } }) });
    const a = s.items.find((i) => i.id === 'ln·a')!;
    const b = s.items.find((i) => i.id === 'ln·b')!;
    expect(a.stroke).toBe('#D55E00');
    expect(b.stroke).toBe('#333333');
    // group a: weeks -12, -4, 8, 16 — four vertices, one path
    expect((a.d!.match(/[ML]/g) ?? []).length).toBe(4);
    expect((b.d!.match(/[ML]/g) ?? []).length).toBe(3);
  });

  it('every group in the data must be drawn, and coloured', () => {
    const errs = (o: DiagramAsset['objects']) => compileDiagram(diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, data: { t: T }, frames: P, objects: o })).errors.join('\n');
    expect(errs({ p: points({ frame: 'p', data: 't', x: 'week', y: 'pct', by: 'g', groups: ['a'] }) })).toMatch(/还有组 b 没列出/);
    expect(errs({ p: points({ frame: 'p', data: 't', x: 'week', y: 'pct', by: 'g', colors: { a: 'red' } }) })).toMatch(/没有给组 b 颜色/);
    expect(errs({ p: points({ frame: 'p', data: 't', x: 'week', y: 'pct', by: 'pct' }) })).toMatch(/"pct" 要是文字列/);
    // with where first, the groups left are the ones to list
    expect(errs({ p: points({ frame: 'p', data: 't', x: 'week', y: 'pct', where: { g: 'a' }, by: 'g', groups: ['a'] }) })).toBe('');
  });
});

describe('a table whose first column is text', () => {
  it('where selects its rows (GAPS B3: the row count came from the text column\'s empty values)', () => {
    const errs: string[] = [];
    const t = csv('g,v\na,1\nb,2\na,3\n', { columns: { g: 'text', v: '' }, source: 'test' });
    expect(selectRows(t as never, { g: 'a' }, 'w', (p, m) => errs.push(`${p}: ${m}`))).toEqual([0, 2]);
    expect(errs).toEqual([]);
  });
});

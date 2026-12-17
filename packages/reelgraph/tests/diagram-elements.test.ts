/**
 * Plot elements: horizontal error bars, summary marks over strips, areas under a line, shaded spans, step
 * lines, lines kept inside the box, legend samples of a line with markers, and direct labels of data lines.
 * Page positions are worked out here from the frame (box [10, 10, 60, 40] mm, x 0…5, y 0…6).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, band, bars, boxplot, brace, circle, histogram, buildFigure, geo, graticule, mapScale, label, param, plot, heatmap, panelLabels, rect, events, intervals, compileDiagram, csv, dataLine, diagram, directLabels, frame, legend, line, markFaceSourcesSet, points, prepareDiagram, setFaceSources, span, summary, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { run, scanText } from '../src/core/diagram/scan';
import { colourAudit, markersOf } from '../src/core/diagram/audit';
import { mapScaleAt } from '../src/core/diagram/geo';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const X = (x: number) => 10 + 12 * x;
const Y = (y: number) => 50 - (40 / 6) * y;
const frames: DiagramAsset['frames'] = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 5] }, y: { range: [0, 6] } }) };
const RAW = 'x,y,ex,g\n1,2,0.5,a\n2,3,0.25,a\n3,4,0.5,b\n4,5,1,b';
const data = { t: csv(RAW, { columns: { x: '', y: '', ex: '', g: 'text' }, source: 'test' }) };

async function build(objects: DiagramAsset['objects'], more: Partial<DiagramAsset> = {}) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data, frames, objects, ...more }));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return s;
}
const problems = async (objects: DiagramAsset['objects'], more: Partial<DiagramAsset> = {}) => {
  const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data, frames, objects, ...more }));
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildFigure(c).errors.join('\n');
};
const nums = (d: string) => [...d.matchAll(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g)].map((m) => Number(m[0]));
// path data is written to 0.0001 mm
const close = (a: number[], b: number[]) => {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThanOrEqual(5e-5 + 1e-12));
};
const near = (v: number, w: number) => expect(Math.abs(v - w)).toBeLessThanOrEqual(5e-5 + 1e-12);

describe('horizontal error bars', () => {
  it('xerr: a bar from x − e to x + e at y, with caps as tall as the marker', async () => {
    const s = await build({ p1: points({ frame: 'p', data: 't', x: 'x', y: 'y', xerr: 'ex', size: 3 }) });
    const bars = s.items.filter((i) => i.id === 'p1' && i.fill === 'none')[0];
    const R = (3 * 25.4) / 72 / 2;
    const want = [[1, 2, 0.5], [2, 3, 0.25], [3, 4, 0.5], [4, 5, 1]].flatMap(([x, y, e]) => [X(x - e), Y(y), X(x + e), Y(y), X(x - e), Y(y) - R, Y(y) + R, X(x + e), Y(y) - R, Y(y) + R]);
    close(nums(bars.d!), want);
    expect(await problems({ p1: points({ frame: 'p', data: 't', x: 'x', y: 'y', xerr: 'ex' }) }, { frames: { p: frame({ box: [10, 10, 60, 40], x: { range: [0.6, 5] }, y: { range: [0, 6] } }) } })).toMatch(/第 2 行（x = 1，y = 2）：水平误差棒超出了坐标范围/);
  });
});

describe('summary marks', () => {
  // groups a = {2, 3}, b = {4, 5}
  const mk = (stat: 'mean-sd' | 'mean-sem' | 'mean-ci95' | 'median-iqr') => summary({ frame: 'p', data: 't', column: 'y', by: 'g', groups: ['a', 'b'], width: 0.4, stat });
  const ys = (d: string) => nums(d).filter((_, i) => i % 2 === 1);

  it('mean ± SD (n − 1), ± SEM and ± t·SEM, centred at x = 1, 2', async () => {
    const sd = Math.SQRT1_2; // {2, 3}: mean 2.5, SD √0.5
    const t975 = 12.706204736174698; // t quantile 0.975, 1 degree of freedom (scipy.stats.t.ppf)
    for (const [stat, half] of [['mean-sd', sd], ['mean-sem', sd / Math.SQRT2], ['mean-ci95', (t975 * sd) / Math.SQRT2]] as const) {
      // 6 units of y would not hold ±t·SEM: use a taller range for that one
      const tall = stat === 'mean-ci95';
      const s = await build({ m: mk(stat) }, tall ? { frames: { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 5] }, y: { range: [-10, 16] } }) } } : {});
      const Yt = (y: number) => (tall ? 50 - (40 / 26) * (y + 10) : Y(y));
      const d = s.items.find((i) => i.id === 'm')!.d!;
      const v = ys(d);
      // centre line, whisker, two caps of group a
      near(v[0], Yt(2.5));
      near(v[2], Yt(2.5 - half));
      near(v[3], Yt(2.5 + half));
      near(nums(d)[0], X(1 - 0.2));
      near(nums(d)[2], X(1 + 0.2));
    }
  });

  it('median and quartiles by numpy\'s default (linear): {2, 3} → 2.5, 2.25, 2.75', async () => {
    const s = await build({ m: mk('median-iqr') });
    const v = ys(s.items.find((i) => i.id === 'm')!.d!);
    near(v[0], Y(2.5));
    near(v[2], Y(2.25));
    near(v[3], Y(2.75));
    expect(await problems({ m: summary({ frame: 'p', data: 't', column: 'y', width: 0.4, stat: 'mean' as never }) })).toMatch(/stat 写 mean-sd/);
  });
});

describe('areas, spans and step lines', () => {
  it('band with data and no lo: down to base (default 0)', async () => {
    const s = await build({ a: band({ frame: 'p', data: 't', x: 'x', hi: 'y' }) });
    const v = nums(s.items.find((i) => i.id === 'a')!.d!);
    close(v, [X(1), Y(2), X(2), Y(3), X(3), Y(4), X(4), Y(5), X(4), Y(0), X(3), Y(0), X(2), Y(0), X(1), Y(0)]);
    const s2 = await build({ a: band({ frame: 'p', data: 't', x: 'x', hi: 'y', base: 1 }) });
    near(nums(s2.items.find((i) => i.id === 'a')!.d!)[9], Y(1));
  });

  it('span: x interval over the full height, y interval over the full width; ends outside the range are errors', async () => {
    const s = await build({ sx: span({ frame: 'p', x: [1.5, 2.5] }), sy: span({ frame: 'p', y: [1, 2], fill: '#FFEEEE' }) });
    close(nums(s.items.find((i) => i.id === 'sx')!.d!), [X(1.5), Y(0), X(2.5), Y(0), X(2.5), Y(6), X(1.5), Y(6)]);
    close(nums(s.items.find((i) => i.id === 'sy')!.d!), [X(0), Y(1), X(5), Y(1), X(5), Y(2), X(0), Y(2)]);
    expect(await problems({ sx: span({ frame: 'p', x: [4, 6] }) })).toMatch(/区间超出了 x 轴的范围/);
  });

  it("step lines: 'post' holds each y until the next x, 'mid' changes halfway", async () => {
    const post = await build({ l: dataLine({ frame: 'p', data: 't', x: 'x', y: 'y', step: 'post' }) });
    close(nums(post.items.find((i) => i.id === 'l')!.d!), [X(1), Y(2), X(2), Y(2), X(2), Y(3), X(3), Y(3), X(3), Y(4), X(4), Y(4), X(4), Y(5)]);
    const mid = await build({ l: dataLine({ frame: 'p', data: 't', x: 'x', y: 'y', step: 'mid' }) });
    close(nums(mid.items.find((i) => i.id === 'l')!.d!), [X(0.5), Y(2), X(1.5), Y(2), X(1.5), Y(3), X(2.5), Y(3), X(2.5), Y(4), X(3.5), Y(4), X(3.5), Y(5), X(4.5), Y(5)]);
  });
});

describe('lines in a plot frame', () => {
  it('an end outside the box is an error; clip: true cuts the line at the box edge', async () => {
    expect(await problems({ l: line({ frame: 'p', from: [0, -1], to: [5, 3] }) })).toMatch(/线的起点在坐标框外/);
    const s = await build({ l: line({ frame: 'p', from: [0, -1], to: [5, 4], clip: true }) });
    // y = −1 + x: enters the box at x = 1 (y = 0), leaves at x = 5 (y = 4)
    close(nums(s.items.find((i) => i.id === 'l')!.d!), [X(1), Y(0), X(5), Y(4)]);
  });
});

describe('legends and direct labels', () => {
  it('a legend entry with `with` draws the line under the marker', async () => {
    const s = await build({
      ln: dataLine({ frame: 'p', data: 't', x: 'x', y: 'y', stroke: 'red' }),
      pt: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: 'red' }),
      key: legend({ frame: 'p', at: [0.2, 5.8], entries: [{ of: 'pt', with: 'ln', text: 'data' }] }),
    });
    const samples = s.items.filter((i) => i.id === 'key' && !i.text);
    expect(samples).toHaveLength(2);
    expect(samples[0].fill).toBe('none'); // the line first
    expect(samples[1].fill).not.toBe('none'); // then the marker
  });

  it('direct labels name data lines, one per group, at their last points', async () => {
    const s = await build({
      ln: dataLine({ frame: 'p', data: 't', x: 'x', y: 'y', by: 'g', groups: ['a', 'b'] }),
      names: directLabels({ frame: 'p', entries: [{ of: 'ln' }] as never }),
    });
    const a = s.texts!.find((t) => t.id === 'names' && t.content === 'a')!.box;
    const b = s.texts!.find((t) => t.id === 'names' && t.content === 'b')!.box;
    near(a.x0, X(2) + 1);
    expect((a.y0 + a.y1) / 2).toBeCloseTo(Y(3), 1);
    near(b.x0, X(4) + 1);
  });
});

describe('timelines', () => {
  const tf: DiagramAsset['frames'] = { t: frame({ box: [10, 10, 60, 20], x: { range: ['0 d', '10 d'] }, y: { range: [0, 1] } }) };
  const D = (d: number) => 10 + 6 * d;
  it("events side: 'below' puts the marker under y pointing up and the text below it", async () => {
    const s = await build({ e: events({ frame: 't', y: 0.5, side: 'below', items: [{ at: '2 d', text: 'dose' }] }) }, { frames: tf });
    const tri = nums(s.items.find((i) => i.id === 'e' && i.fill !== 'none' && !i.text)!.d!);
    // tip at (2 d, y = 0.5 → 20 mm), base 1.8 mm lower
    close(tri, [D(2), 20, D(2) - 0.9, 21.8, D(2) + 0.9, 21.8]);
    expect(s.texts!.find((t) => t.id === 'e')!.box.y0).toBeGreaterThan(21.8);
  });

  it('intervals rows stack downwards by height + rowGap; a name too long for its bar goes to its right', async () => {
    const s = await build({ iv: intervals({ frame: 't', y: 0.8, height: 2, rowGap: 1, items: [{ from: '0 d', to: '5 d', text: 'A' }, { from: '1 d', to: '2 d', text: 'a long name', row: 1 }] }) }, { frames: tf });
    const bars = s.items.filter((i) => i.id === 'iv' && !i.text).map((i) => nums(i.d!));
    // y = 0.8 → 14 mm; row 1 at 14 + 3 = 17 mm
    close(bars[0], [D(0), 13, D(5), 13, D(5), 15, D(0), 15]);
    close(bars[1], [D(1), 16, D(2), 16, D(2), 18, D(1), 18]);
    const t = s.texts!.find((r) => r.id === 'iv' && r.content === 'a long name')!.box;
    near(t.x0, D(2) + 0.8);
    expect(await problems({ iv: intervals({ frame: 't', textAt: 'inside', items: [{ from: '1 d', to: '2 d', text: 'a long name' }] }) }, { frames: tf })).toMatch(/文字放不进条里/);
  });
});

describe('temperatures in °C', () => {
  it('an axis in degC labels 293.15 K as 20 and steps by kelvins; ticks written in °C and error columns in °C are refused', async () => {
    const tdata = { w: csv('T,e\n20,0.5\n30,1', { columns: { T: 'degC', e: 'K' }, source: 'test' }) };
    const fr: DiagramAsset['frames'] = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 5] }, y: { range: ['0 degC', '40 degC'] } }) };
    const s = await build({ ax: axes({ frame: 'p', x: { ticks: 1 }, y: { unit: 'degC', ticks: '10 K' } }) }, { frames: fr, data: tdata });
    const labels = s.texts!.filter((t) => t.id === 'ax').map((t) => t.content);
    expect(labels).toEqual(expect.arrayContaining(['0', '10', '20', '30', '40']));
    // 20 °C sits halfway up the box
    const twenty = s.texts!.find((t) => t.id === 'ax' && t.content === '20')!.box;
    expect(Math.abs((twenty.y0 + twenty.y1) / 2 - 30)).toBeLessThan(0.3);
    expect(await problems({ ax: axes({ frame: 'p', y: { unit: 'degC', ticks: '10 degC' } }) }, { frames: fr, data: tdata })).toMatch(/刻度间隔是温差/);
    const bad = { w: csv('x,T,e\n1,20,0.5', { columns: { x: '', T: 'degC', e: 'degC' }, source: 'test' }) };
    expect(await problems({ p1: points({ frame: 'p', data: 'w', x: 'x', y: 'T', yerr: 'e' }) }, { frames: fr, data: bad })).toMatch(/列是误差（温差），单位要写 K/);
  });
});

describe('braces', () => {
  it('a brace left of a vertical stretch: its ends at the stretch, its tip depth mm out at the middle, the text turned beyond it', async () => {
    const s = await build({ b: brace({ frame: 'p', from: [0, 1], to: [0, 4], side: 'left', text: 'dorsal', depth: 2, gap: 1 }) });
    near(s.anchors['b.tip'][0], X(0) - 2);
    near(s.anchors['b.tip'][1], (Y(1) + Y(4)) / 2);
    const v = nums(s.items.find((i) => i.id === 'b' && !i.text)!.d!);
    // starts at the upper end (smaller page y) on the stretch, ends at the lower end
    near(v[0], X(0));
    near(v[1], Y(4));
    near(v[v.length - 2], X(0));
    near(v[v.length - 1], Y(1));
    const t = s.texts!.find((r) => r.id === 'b')!.box;
    near(t.x1, X(0) - 3);
    expect(t.y1 - t.y0).toBeGreaterThan(t.x1 - t.x0); // turned: taller than wide
    expect(await problems({ b: brace({ frame: 'p', from: [0, 1], to: [1, 4], side: 'left' }) })).toMatch(/from 和 to 要在一条竖线上/);
  });

  it('a square bracket below a horizontal stretch', async () => {
    const s = await build({ b: brace({ frame: 'p', from: [1, 0], to: [3, 0], side: 'below', shape: 'bracket', depth: 1 }) }, { frames: { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 5] }, y: { range: [0, 6] } }) } });
    close(nums(s.items.find((i) => i.id === 'b')!.d!), [X(1), Y(0), X(1), Y(0) + 1, X(3), Y(0) + 1, X(3), Y(0)]);
  });
});

describe('panel letters for frames', () => {
  it('a letter can name a frame (a schematic panel without axes): in its column, above its box', async () => {
    const s = await build(
      { ax: axes({ frame: 'p', x: { ticks: 1 }, y: { ticks: 1 } }), n1: line({ frame: 's', from: [0, 0.5], to: [1, 0.5] }), lab: panelLabels({ of: ['s', 'ax'] }) },
      { frames: { ...frames, s: frame({ box: [10, 55, 60, 4], x: { range: [0, 1] }, y: { range: [0, 1] } }) } },
    );
    const a = s.texts!.filter((t) => t.id === 'lab')[0];
    expect(a.content).toBe('a');
    // same column as the axes (their boxes start at x = 10 mm): both letters line up with the axes' tick numbers
    const b = s.texts!.filter((t) => t.id === 'lab')[1];
    near(a.box.x0, b.box.x0);
    expect(a.box.x0).toBeLessThan(10);
    expect(a.box.y1).toBeLessThanOrEqual(55);
  });
});

describe('gradients and rainbow colour maps', () => {
  it('an arrow with a gradient stroke: shaft and head painted by one gradient from `from` to `to` (frame points)', async () => {
    const s = await build({ a: line({ frame: 'p', from: [1, 1], to: [4, 1], arrow: 'end', stroke: { gradient: ['#0000ff', '#ff0000'], from: [1, 1], to: [4, 1] } as never }) });
    const its = s.items.filter((i) => i.id === 'a');
    expect(its.length).toBeGreaterThan(1);
    for (const it of its) {
      expect(it.gradient).toBeDefined();
      expect([it.fill, it.stroke]).toContain(`url(#${it.gradient!.id})`);
      near(it.gradient!.x1, X(1));
      near(it.gradient!.x2, X(4));
      near(it.gradient!.y1, Y(1));
    }
  });

  it("'object' space: fractions of a rectangle's box; data objects refuse gradients", async () => {
    const s = await build({ r: rect({ frame: 'p', center: [2.5, 3], size: [2, 2], fill: { gradient: ['#ffffff', '#000000'], space: 'object' } as never }) });
    const g = s.items.find((i) => i.id === 'r')!.gradient!;
    // the box runs from x = 1.5 to 3.5 at the middle height
    near(g.x1, X(1.5));
    near(g.x2, X(3.5));
    near(g.y1, Y(3));
    expect(await problems({ p1: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: { gradient: ['#ffffff', '#000000'] } as never }) })).toMatch(/表示数据，不能用渐变填充/);
  });

  it('jet needs acknowledge: rainbow; turbo is allowed with a note', async () => {
    const grid = { g: csv('x,y,z\n1,1,0\n2,1,1\n1,2,2\n2,2,3', { columns: { x: '', y: '', z: '' }, source: 't' }) };
    expect(await problems({ h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 3], colormap: 'jet' } as never) }, { data: grid })).toMatch(/色表 jet 是彩虹色表/);
    const ok = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data: grid, frames, objects: { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 3], colormap: 'jet', acknowledge: 'rainbow' } as never) } }));
    expect(ok.errors).toEqual([]);
    expect(ok.notes!.join()).toMatch(/色表 jet 不是感知均匀的/);
  });
});

describe('maps', () => {
  it('a country from Natural Earth in an equal-area map inset: filled with even-odd, inside its box', async () => {
    const s = await build(
      { ax: axes({ frame: 'p', x: { ticks: 1 }, y: { ticks: 1 } }), ke: geo({ frame: 'km', source: 'natural-earth:countries:50m', select: ['KEN'], fill: '#BBBBBB', stroke: 'none' }) },
      { frames: { ...frames, km: frame({ inset: { in: 'p', box: [0.05, 0.05, 0.2] }, projection: { name: 'laea' }, lon: [33.8, 42], lat: [-4.8, 5.6] }) } },
    );
    const it = s.items.find((i) => i.id === 'ke')!;
    expect(it.fillRule).toBe('evenodd');
    const v = nums(it.d!);
    const xs = v.filter((_, i) => i % 2 === 0);
    const ys = v.filter((_, i) => i % 2 === 1);
    // the inset: 0.2 × 60 = 12 mm wide from x = 13 mm, y from 12 mm
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(13 - 1e-6);
    expect(Math.max(...xs)).toBeLessThanOrEqual(25 + 1e-6);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(12 - 1e-6);
  });

  it('a choropleth on a projection that is not equal-area is noted; unknown keys are errors', async () => {
    const vals = { v: csv('iso,val\nKEN,1\nPER,2', { columns: { iso: 'text', val: '' }, source: 't' }) };
    const world = { w: frame({ box: [10, 10, 80, 40], projection: { name: 'robinson' }, lon: [-180, 180], lat: [-90, 90] }) };
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data: vals, frames: world, objects: { m: geo({ frame: 'w', source: 'natural-earth:countries', data: 'v', key: 'iso', value: 'val', range: [0, 2] }) } }));
    await prepareDiagram(c);
    expect(c.errors).toEqual([]);
    expect(c.notes!.join()).toMatch(/不是等面积的/);
    const s = buildFigure(c);
    expect(s.errors).toEqual([]);
    expect(s.items.filter((i) => i.id === 'm' && i.fill && i.fill !== 'none').length).toBe(2);
    const bad = { v: csv('iso,val\nXXX,1', { columns: { iso: 'text', val: '' }, source: 't' }) };
    const c2 = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data: bad, frames: world, objects: { m: geo({ frame: 'w', source: 'natural-earth:countries', data: 'v', key: 'iso', value: 'val', range: [0, 2] }) } }));
    await prepareDiagram(c2);
    expect(c2.errors.join()).toMatch(/XXX 在地图上找不到/);
  });
});

describe('whole-picture checks over the parameter ranges', () => {
  it('an inset that covers a curve only at the end of a parameter range is found by the scan', async () => {
    const asset = diagram({
      label: 't',
      size: { width: 100, height: 60, unit: 'mm' },
      params: { a: param(1, '', { min: 1, max: 5.5 }) },
      frames: { ...frames, q: frame({ inset: { in: 'p', box: [0.6, 0.05, 0.35, 0.2] }, x: { range: [0, 1] }, y: { range: [0, 1] } }) },
      objects: { c: plot({ frame: 'p', fn: 'a', range: [0, 5] }), qa: axes({ frame: 'q', x: { hidden: true }, y: { hidden: true }, box: true }) },
    });
    const c = compileDiagram(asset);
    await prepareDiagram(c);
    expect(buildFigure(c).checks.find((r) => r.index === -3)!.ok).toBe(true);
    const found = run(scanText(c, { times: [0] }));
    expect(found?.index).toBe(-3);
    expect(found?.where).toMatch(/a = 5\.5/);
  });
});

describe('text over a gradient', () => {
  it('is read against the worst colour of the gradient', async () => {
    const s = await build({
      r: rect({ frame: 'p', center: [2.5, 3], size: [4, 2], fill: { gradient: ['#ffffff', '#1a1a1a'], space: 'object' } as never }),
      t: label({ frame: 'p', at: [2.5, 3], text: 'Text', color: '#000000', anchor: 'middle' }),
    });
    const notes = colourAudit(s, { r: 'rect', t: 'label' });
    expect(notes.join()).toMatch(/文字颜色 #000000（t）与底色 #1a1a1a的对比度/);
    const plain = await build({ t: label({ frame: 'p', at: [2.5, 3], text: 'Text', color: '#000000', anchor: 'middle' }) });
    expect(colourAudit(plain, { t: 'label' }).join()).not.toMatch(/对比度/);
  });
});

describe('colour audit and marker shapes', () => {
  it('two series of close colours with different markers (or open vs filled) are not reported; the same marker is', async () => {
    const two = (m1: string, m2: string, fill2 = '#d55e00') => ({
      a: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: '#e05a00', marker: m1 as never }),
      b: points({ frame: 'p', data: 't', x: 'x', y: 'ex', fill: fill2, marker: m2 as never }),
    });
    const kinds = { a: 'points', b: 'points' };
    const same = await build(two('circle', 'circle'));
    const sameNotes = colourAudit(same, kinds, undefined, markersOf({ objects: two('circle', 'circle') } as never));
    expect(sameNotes.some((n) => /\ba（#e05a00）与 b/.test(n) || /\bb（#d55e00）与 a/.test(n))).toBe(true);
    const differ = await build(two('circle', 'square'));
    expect(colourAudit(differ, kinds, undefined, markersOf({ objects: two('circle', 'square') } as never))).toEqual([]);
  });
});

describe('map furniture: scale bar, graticule labels, projection text', () => {
  const mapFrames = { ...frames, m: frame({ projection: { name: 'equirectangular' }, lon: [-30, 30], lat: [-30, 30], box: [10, 5, 60] } as never) };
  it('mapScale: as long on the page as the length at the map scale of its latitude, along the parallel', async () => {
    const s = await build({ sb: mapScale({ frame: 'm', at: ['-20 deg', '-20 deg'], length: '1000 km' } as never) }, { frames: mapFrames });
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, data, frames: mapFrames, objects: { sb: mapScale({ frame: 'm', at: ['-20 deg', '-20 deg'], length: '1000 km' } as never) } }));
    await prepareDiagram(c);
    const fm = (await import('../src/core/expr/frame')).makeFrame({ projection: { name: 'equirectangular' }, lon: [-30, 30], lat: [-30, 30], box: [10, 5, 60] } as never).map!;
    const k = mapScaleAt(fm, -20, -20).east;
    const bar = s.items.find((i) => i.id === 'sb' && i.fill === 'none')!;
    const v = nums(bar.d!);
    near(v[2] - v[0], k * 1e6);
    // its text is the length as written
    expect(s.texts?.some((t) => t.content === '1000 km') ?? s.items.some((i) => i.text?.content === '1000 km')).toBe(true);
    // the scale differs across ±30° of latitude by more than 2 %: said in the notes
    buildFigure(c);
    expect((c.notes ?? []).join()).toMatch(/比例尺按 20°S 处东西方向画出/);
  });

  it('graticule labels: each meridian named below where it leaves the map, each parallel on the left', async () => {
    const s = await build({ g: graticule({ frame: 'm', step: 15, labels: true } as never) }, { frames: mapFrames });
    const texts = s.items.filter((i) => i.id === 'g' && i.text).map((i) => i.text!.content);
    expect(texts).toEqual(['30°W', '15°W', '0°', '15°E', '30°E', '30°S', '15°S', '0°', '15°N', '30°N']);
  });

  it('{m:projection} writes the map frame\'s projection; anything else after the frame name is an error', async () => {
    const s = await build({ cap: label({ at: ['10 mm', '68 mm'], text: 'Map: {m:projection}' }) }, { frames: mapFrames, size: { width: 160, height: 70, unit: 'mm' } } as never);
    expect(s.items.filter((i) => i.id === 'cap' && i.text).map((i) => i.text!.content).join('')).toBe('Map: Equirectangular projection (central meridian 0°; WGS84 ellipsoid)');
    expect(await problems({ cap: label({ at: ['10 mm', '50 mm'], text: '{m:area}' }) }, { frames: mapFrames })).toMatch(/只有 \{m:projection\}/);
  });
});

describe('labels on several lines, turned', () => {
  const lineGap = 9 * (25.4 / 72) * 1.2; // figure text size 9 pt
  it('lines 1.2 × the size apart, each anchored at the same x; the block placed by its baseline', async () => {
    const s = await build({ t: label({ at: ['50 mm', '30 mm'], text: 'first line\nsecond\nthird', anchor: 'middle', baseline: 'top' }) });
    const runs = s.items.filter((i) => i.id === 't' && i.text);
    expect(runs.map((i) => i.text!.content)).toEqual(['first line', 'second', 'third']);
    const ys = runs.map((i) => Number(/translate\([-\d.]+ ([-\d.]+)\)/.exec(i.transform!)![1]));
    near(ys[1] - ys[0], lineGap);
    near(ys[2] - ys[1], lineGap);
    // the first line's top at y = 30: its baseline one ascent lower (the box records it)
    const first = s.texts!.find((t) => t.id === 't' && t.content === 'first line')!;
    near(first.box.y0, 30);
    // anchor start: every line starts at x = 50
    const left = await build({ t: label({ at: ['50 mm', '30 mm'], text: 'a\nlonger line', anchor: 'start' }) });
    for (const i of left.items.filter((q) => q.id === 't' && q.text)) near(Number(/translate\(([-\d.]+) /.exec(i.transform!)![1]), 50);
  });

  it('rotate: 90 turns the label counter-clockwise about `at` (reads upwards); its box turns with it', async () => {
    const flat = await build({ t: label({ at: ['50 mm', '30 mm'], text: 'Row header', anchor: 'middle', baseline: 'middle' }) });
    const up = await build({ t: label({ at: ['50 mm', '30 mm'], text: 'Row header', anchor: 'middle', baseline: 'middle', rotate: 90 }) });
    const r = up.items.find((i) => i.id === 't' && i.text)!;
    expect(r.transform).toMatch(/^rotate\(-90 /);
    const bf = flat.boxes.t;
    const bu = up.boxes.t;
    near(bu.x1 - bu.x0, bf.y1 - bf.y0);
    near(bu.y1 - bu.y0, bf.x1 - bf.x0);
    expect(await problems({ t: label({ at: ['50 mm', '30 mm'], text: 'x', rotate: 'up' as never }) })).toMatch(/逆时针/);
  });

  it('category names on two lines', async () => {
    const s = await build({ ax: axes({ frame: 'p', x: { categories: ['ctrl\n(n = 5)', 'drug\n(n = 6)'] } as never, y: { ticks: 1 } }) });
    const texts = s.items.filter((i) => i.id === 'ax' && i.text).map((i) => i.text!.content);
    expect(texts).toEqual(expect.arrayContaining(['ctrl', '(n = 5)', 'drug', '(n = 6)']));
  });
});

describe('legend in columns or one row', () => {
  const objs = {
    a: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: '#0072B2', size: 1 }),
    b: points({ frame: 'p', data: 't', x: 'x', y: 'ex', fill: '#D55E00', size: 1 }),
    c: dataLine({ frame: 'p', data: 't', x: 'x', y: 'y', stroke: '#009E73' }),
  };
  const textAt = (s: Awaited<ReturnType<typeof build>>, t: string) => {
    const i = s.items.find((q) => q.id === 'k' && q.text?.content === t)!;
    return /translate\(([-\d.]+) ([-\d.]+)\)/.exec(i.transform!)!.slice(1).map(Number);
  };
  const entries = [{ of: 'a', text: 'alpha' }, { of: 'b', text: 'b' }, { of: 'c', text: 'gamma' }];
  it("direction: 'row': one row, each entry after the previous one's text plus the column gap", async () => {
    const s = await build({ ...objs, k: legend({ at: ['10 mm', '52 mm'], direction: 'row', entries } as never) });
    const [ax, ay] = textAt(s, 'alpha');
    const [bx, by] = textAt(s, 'b');
    const [cx] = textAt(s, 'gamma');
    near(ay, by);
    near(ax, 10 + 6 + 1.5);
    const k = s.texts!.find((t) => t.content === 'alpha')!;
    near(bx, k.box.x1 + 3 + 6 + 1.5);
    expect(cx).toBeGreaterThan(bx);
  });
  it('columns: 2 fills the first column first; order rows fills the first row first', async () => {
    const s = await build({ ...objs, k: legend({ at: ['10 mm', '52 mm'], columns: 2, entries } as never) });
    near(textAt(s, 'alpha')[0], textAt(s, 'b')[0]); // a and b in column 1
    expect(textAt(s, 'gamma')[0]).toBeGreaterThan(textAt(s, 'alpha')[0]);
    near(textAt(s, 'gamma')[1], textAt(s, 'alpha')[1]);
    const r = await build({ ...objs, k: legend({ at: ['10 mm', '52 mm'], columns: 2, order: 'rows', entries } as never) });
    near(textAt(r, 'alpha')[1], textAt(r, 'b')[1]); // a and b in row 1
    near(textAt(r, 'gamma')[0], textAt(r, 'alpha')[0]);
  });
  it('markerSize draws the point samples larger than the data markers', async () => {
    const s = await build({ ...objs, k: legend({ at: ['10 mm', '52 mm'], markerSize: 4, entries } as never) });
    const sample = s.items.find((i) => i.id === 'k' && i.fill === '#0072B2')!;
    // a circle: its arcs' radius
    near(Number(/A([\d.]+)/.exec(sample.d!)![1]), (4 * (25.4 / 72)) / 2);
    expect(await problems({ ...objs, k: legend({ at: ['10 mm', '52 mm'], columns: 0, entries } as never) })).toMatch(/columns 写正整数/);
  });
});

describe('stacked, dodged and horizontal bars; bars of means from the rows', () => {
  const RAW2 = 'x,a,b,g\n1,1,2,p\n2,0.5,1,p\n1,1.5,0.5,q\n2,2,1,q';
  const d2 = { t2: csv(RAW2, { columns: { x: '', a: '', b: '', g: 'text' }, source: 'test' }) };
  const rectsOf = (s: Awaited<ReturnType<typeof build>>, id: string) =>
    s.items.filter((i) => i.id === id && i.fill && i.fill !== 'none').flatMap((i) => i.d!.split('Z').filter(Boolean).map((r) => nums(r)));
  it('stack: the second object\'s bars start on the first one\'s tops, at the same x', async () => {
    const s = await build(
      {
        lo: bars({ frame: 'p', data: 't2', x: 'x', y: 'a', width: 0.4, stack: 's', where: { g: 'p' } } as never),
        hi: bars({ frame: 'p', data: 't2', x: 'x', y: 'b', width: 0.4, stack: 's', where: { g: 'p' }, fill: 'red' } as never),
      },
      { data: { ...data, ...d2 } },
    );
    const [h1, h2] = rectsOf(s, 'hi');
    // x = 1: a = 1 below, b = 2 on top → from y 1 to 3
    close(h1, [X(0.8), Y(1), X(1.2), Y(1), X(1.2), Y(3), X(0.8), Y(3)]);
    close(h2, [X(1.8), Y(0.5), X(2.2), Y(0.5), X(2.2), Y(1.5), X(1.8), Y(1.5)]);
    expect(await problems({ n: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 0.4, stack: 's', base: 1 } as never) })).toMatch(/不要写 base/);
  });

  it('dodge with by: the groups side by side, each width wide, centred on the common x', async () => {
    const s = await build({ d: bars({ frame: 'p', data: 't2', x: 'x', y: 'a', width: 0.3, by: 'g', dodge: true } as never) }, { data: { ...data, ...d2 } });
    const [p1] = rectsOf(s, 'd·p');
    const [q1] = rectsOf(s, 'd·q');
    close(p1, [X(0.7), Y(0), X(1.0), Y(0), X(1.0), Y(1), X(0.7), Y(1)]);
    close(q1, [X(1.0), Y(0), X(1.3), Y(0), X(1.3), Y(1.5), X(1.0), Y(1.5)]);
    expect(await problems({ n: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 0.4, dodge: true } as never) })).toMatch(/和 by 一起用/);
  });

  it('horizontal: positions on y, lengths along x', async () => {
    const s = await build({ h: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: 0.5, horizontal: true } as never) });
    // row 1: position x = 1 → page y of 1; length y = 2 → page x of 2
    close(rectsOf(s, 'h')[0], [X(0), Y(0.75), X(0), Y(1.25), X(2), Y(1.25), X(2), Y(0.75)]);
  });

  it('summary with bars: the mean as a bar under its ± SEM whisker, against the formula', async () => {
    const s = await build({ m: summary({ frame: 'p', data: 't2', column: 'b', by: 'g', groups: ['p', 'q'], width: 0.6, stat: 'mean-sem', bars: true, fill: '#999999' } as never) }, { data: { ...data, ...d2 } });
    const r = rectsOf(s, 'm');
    // group p: b = 2, 1 → mean 1.5; q: 0.5, 1 → 0.75
    close(r[0], [X(0.7), Y(0), X(1.3), Y(0), X(1.3), Y(1.5), X(0.7), Y(1.5)]);
    close(r[1], [X(1.7), Y(0), X(2.3), Y(0), X(2.3), Y(0.75), X(1.7), Y(0.75)]);
    // the whisker of p: mean ± sd/√2, sd = √0.5
    const sem = Math.sqrt(0.5) / Math.sqrt(2);
    const wh = s.items.find((i) => i.id === 'm' && i.fill === 'none')!;
    const v = nums(wh.d!);
    near(v[1], Y(1.5 - sem));
    near(v[3], Y(1.5 + sem));
  });

  it('horizontal box plot: quartiles along x at position y = 1', async () => {
    const s = await build({ b: boxplot({ frame: 'p', data: 't', column: 'y', width: 0.4, horizontal: true } as never) });
    // y = 2, 3, 4, 5: q1 = 2.75, q3 = 4.25 (type 7)
    const box = s.items.find((i) => i.id === 'b' && /Z/.test(i.d ?? ''))!;
    close(nums(box.d!), [X(2.75), Y(0.8), X(2.75), Y(1.2), X(4.25), Y(1.2), X(4.25), Y(0.8)]);
  });
});

describe('legend anchored at its middle', () => {
  it('the whole key is centred on at; each text still starts 1.5 mm after its sample', async () => {
    const s = await build({ a: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: '#0072B2' }), k: legend({ at: ['50 mm', '55 mm'], anchor: 'middle', direction: 'row', entries: [{ of: 'a', text: 'alpha' }] } as never) });
    const t = s.texts!.find((q) => q.id === 'k')!;
    const w = 6 + 1.5 + (t.box.x1 - t.box.x0);
    near(t.box.x0, 50 - w / 2 + 7.5);
  });
});

describe('final round: edges found by simulated use', () => {
  it('a jump in a plotted function breaks the curve: no vertical riser (floor, if)', async () => {
    const s = await build({ l: plot({ frame: 'p', fn: 'floor(x)', range: [0, 5] }) });
    const d = s.items.find((i) => i.id === 'l')!.d!;
    const pieces = d.split('M').filter(Boolean).map((q) => nums(q));
    expect(pieces.length).toBe(5);
    // every piece is flat (one y), and ends within 0.01 mm before the next integer's x
    pieces.forEach((q, k) => {
      const ys = q.filter((_, i) => i % 2 === 1);
      expect(Math.max(...ys) - Math.min(...ys)).toBe(0);
      near(ys[0], 50 - (40 * k) / 6);
      expect(10 + 12 * (k + 1) - q[q.length - 2]).toBeLessThan(0.01);
    });
    // a steep but continuous curve stays one piece
    const t = await build({ l: plot({ frame: 'p', fn: '3 + 2.9 * tanh(200 * (x - 2))', range: [0, 5] }) });
    expect(t.items.find((i) => i.id === 'l')!.d!.split('M').filter(Boolean).length).toBe(1);
  });
  it('sizes that must be positive are refused; literal braces are {{ }}', async () => {
    expect(await problems({ l: label({ at: ['10 mm', '10 mm'], text: 'x', size: 0 }) })).toMatch(/必须大于 0/);
    expect(await problems({ b: bars({ frame: 'p', data: 't', x: 'x', y: 'y', width: -0.5 }) })).toMatch(/width 必须大于 0/);
    expect(await problems({ l: label({ at: ['10 mm', '10 mm'], text: 'set {a, b}' }) })).toMatch(/写成 \{\{ 和 \}\}/);
    const s = await build({ l: label({ at: ['10 mm', '10 mm'], text: 'set {{a, b}}' }) });
    expect(s.items.find((i) => i.id === 'l' && i.text)!.text!.content).toBe('set {a, b}');
  });
});

describe('final round: found by the blind tests', () => {
  it('a broken x axis with a log y axis: curves and data lines at the log height, like points', async () => {
    const fr = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 100], breaks: [[12, 88]] }, y: { range: [0.1, 1000], log: true } }) };
    const d2 = { t: csv('x,y\n2,100\n10,10\n90,1\n', { columns: { x: '', y: '' }, source: 's' }) };
    const s = await build({ l: dataLine({ frame: 'p', data: 't', x: 'x', y: 'y' }), c: plot({ frame: 'p', fn: '100', range: [0, 100] }), q: points({ frame: 'p', data: 't', x: 'x', y: 'y' }) }, { frames: fr, data: d2 });
    // y = 100 is three of four decades up: 50 − 40 × 3/4 = 20 mm
    const line = nums(s.items.find((i) => i.id === 'l')!.d!);
    near(line[1], 20);
    near(line[3], 30); // y = 10: two decades
    for (const piece of s.items.find((i) => i.id === 'c')!.d!.split('M').filter(Boolean)) for (const y of nums(piece).filter((_, i) => i % 2 === 1)) near(y, 20);
    // and a log x with a broken y
    const fr2 = { p: frame({ box: [10, 10, 60, 40], x: { range: [1, 1000], log: true }, y: { range: [0, 100], breaks: [[20, 80]] } }) };
    const s2 = await build({ c: plot({ frame: 'p', fn: '10', range: [1, 1000] }) }, { frames: fr2 });
    const xs = nums(s2.items.find((i) => i.id === 'c')!.d!).filter((_, i) => i % 2 === 0);
    near(Math.min(...xs), 10);
    near(Math.max(...xs), 70);
  });
  it('histogram: a value above bins.to is outside, only a value on the last edge joins the last bin', async () => {
    const fr = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 10] }, y: { range: [0, 6] } }) };
    const hist = (raw: string) => ({ frames: fr, data: { t: csv(raw, { columns: { d: '' }, source: 's' }) } });
    expect(await problems({ h: histogram({ frame: 'p', data: 't', column: 'd', bins: { from: 0, to: 10, width: 2 } } as never) }, hist('d\n1\n9.5\n10\n10.9\n11.9\n'))).toMatch(/有 2 个值落在分箱范围外（第 5、6 行）/);
    const s = await build({ h: histogram({ frame: 'p', data: 't', column: 'd', bins: { from: 0, to: 10, width: 2 } } as never) }, hist('d\n1\n9.5\n10\n'));
    // last bin 8–10 holds 9.5 and 10: its top at y = 2
    const ys = s.items.filter((i) => i.id === 'h').flatMap((i) => nums(i.d!).filter((_, k) => k % 2 === 1));
    near(Math.min(...ys), 50 - (40 * 2) / 6);
  });
});

describe('final round: maps and anchors', () => {
  const mf = { m: frame({ projection: { name: 'laea', lon0: 38, lat0: 0 }, lon: [28, 48], lat: [-12, 12], box: [10, 5, 60] } as never) };
  it('a bare number on a map is refused (it would be radians): points and data columns', async () => {
    expect(await problems({ t: label({ frame: 'm', at: [36.8, -1.3], text: 'A' }) }, { frames: mf })).toMatch(/36\.8 缺少单位：地图上的经度要写成 '36\.8 deg'/);
    const d = { c: csv('lon,lat\n36.8,-1.3\n', { columns: { lon: '', lat: 'deg' }, source: 's' }) };
    expect(await problems({ p: points({ frame: 'm', data: 'c', x: 'lon', y: 'lat' }) }, { frames: mf, data: d })).toMatch(/"lon" 列没有单位：地图上的经纬度列要写 'deg'/);
    expect(await problems({ t: label({ frame: 'm', at: ['36.8 deg', '-1.3 deg'], text: 'A' }) }, { frames: mf })).toBe('');
  });
  it('an unknown anchor lists the anchors the object has', async () => {
    expect(await problems({ r: rect({ frame: 'p', center: [2, 3], size: [1, 1] }), t: label({ at: 'r.middle', text: 'x' }) })).toMatch(/r 没有锚点 middle（它的锚点：.*center.*left/);
  });
});

describe('final round: a shape that needs a length on a map', () => {
  it('is an error of that object (no crash): a circle in a map frame', async () => {
    const mf = { m: frame({ projection: { name: 'laea', lon0: 38, lat0: 0 }, lon: [28, 48], lat: [-12, 12], box: [10, 5, 60] } as never) };
    const { circle } = await import('../src/core/diagram');
    expect(await problems({ c: circle({ frame: 'm', center: ['40 deg', '5 deg'], r: '10 km' } as never) }, { frames: mf })).toMatch(/objects\.c：地图上没有固定的长度比例.*用 points/);
    // a radius in mm is a length on the page: a dot of that size, drawn
    expect(await problems({ c: circle({ frame: 'm', center: ['40 deg', '5 deg'], r: '1 mm' } as never) }, { frames: mf })).toBe('');
  });
});

describe('final round: two lines in brace and callout text', () => {
  it('are laid out as lines (no missing-character error)', async () => {
    const { callout } = await import('../src/core/diagram');
    const s = await build({
      b: brace({ frame: 'p', from: [1, 1], to: [4, 1], side: 'below', text: 'first\nsecond' } as never),
      c: callout({ frame: 'p', to: [2, 4], text: 'peak\nhere' } as never),
    });
    expect(s.errors).toEqual([]);
    expect(s.items.filter((i) => i.text).map((i) => i.text!.content)).toEqual(expect.arrayContaining(['first', 'second', 'peak', 'here']));
  });
});

describe('final round: text under an opaque shape', () => {
  it('a shape drawn after a label over all of it is reported; the same shape drawn before is fine', async () => {
    const t = label({ at: ['30 mm', '30 mm'], text: 'Hidden', anchor: 'middle' });
    const cover = rect({ center: ['30 mm', '30 mm'], size: ['40 mm', '20 mm'], fill: '#cfe3f5', stroke: 'none' });
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, objects: { t, cover } }));
    await prepareDiagram(c);
    expect(buildFigure(c).checks.find((r) => r.index === -2)!.message).toMatch(/"Hidden"（t） 被后画的 cover 盖住/);
    const c2 = compileDiagram(diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, objects: { cover, t } }));
    await prepareDiagram(c2);
    expect(buildFigure(c2).checks.find((r) => r.index === -2)!.ok).toBe(true);
  });
});

describe('final round: colour and marker names', () => {
  it('a colour or marker that does not exist is an error naming what exists', async () => {
    expect(await problems({ p: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: 'bleu' }) })).toMatch(/objects\.p\.fill："bleu" 不是颜色/);
    expect(await problems({ p: points({ frame: 'p', data: 't', x: 'x', y: 'y', marker: 'sqare' as never }) })).toMatch(/没有 "sqare" 这种标记，可用的有：circle、square/);
    expect(await problems({ p: points({ frame: 'p', data: 't', x: 'x', y: 'y', by: 'g', groups: ['a', 'b'], colors: { a: 'blue', b: 'redd' } }) })).toMatch(/"redd" 不是颜色/);
    expect(await problems({ p: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: 'rebeccapurple', edge: '#abc', stroke: 'rgb(1, 2, 3)', marker: 'star' }) })).toBe('');
  });
});

describe('final round: a bare 0 in a range', () => {
  it("range: [0, '5 V'] is 0 V to 5 V", async () => {
    const s = await build({ a: axes({ frame: 'q', x: { unit: 'ms', ticks: '1 ms' }, y: { unit: 'V', ticks: '1 V' } }) }, { frames: { q: frame({ box: [10, 10, 60, 40], x: { range: [0, '5 ms'] }, y: { range: [0, '5 V'] } }) } });
    expect(s.errors).toEqual([]);
  });
});

describe('retest round: data under an opaque shape, and angles made from angles', () => {
  const fig = (objects: DiagramAsset['objects']) => compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data, frames, objects }));
  const cover = async (objects: DiagramAsset['objects']) => {
    const c = fig(objects);
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    return buildFigure(c).checks.find((r) => r.index === -3);
  };
  // data t has the points (1,2) (2,3) (3,4) (4,5) in frame p
  const pts = points({ frame: 'p', data: 't', x: 'x', y: 'y' });
  it('a white rectangle drawn after the points, over two of them, fails the check', async () => {
    const r = await cover({ pts, c: rect({ frame: 'p', center: [1.5, 2.5], size: [1.6, 1.6], fill: 'white' }) });
    expect(r!.ok).toBe(false);
    expect(r!.message).toMatch(/后画的 c 是不透明的，盖住了 pts 的数据/);
  });
  it('the same rectangle drawn before the points, without a fill, away from them, or with overlap: true is fine', async () => {
    const at = { frame: 'p', center: [1.5, 2.5], size: [1.6, 1.6] } as const;
    expect((await cover({ c: rect({ ...at, fill: 'white' }), pts }))?.ok ?? true).toBe(true);
    expect((await cover({ pts, c: rect({ ...at }) }))?.ok ?? true).toBe(true);
    expect((await cover({ pts, c: rect({ frame: 'p', center: [3.5, 1.5], size: [0.6, 0.6], fill: 'white' }) }))?.ok ?? true).toBe(true);
    expect((await cover({ pts, c: rect({ ...at, fill: 'white', overlap: true } as never) }))?.ok ?? true).toBe(true);
  });
  it('theta / 2 of an angle in degrees is shown in degrees; sin(theta), a ratio and a hand conversion stay numbers', async () => {
    const c = compileDiagram(diagram({
      label: 't', size: { width: 100, height: 60, unit: 'mm' },
      params: { theta: param(25, 'deg', { min: 0, max: 90 }), phi: param(0.5, 'rad', { min: 0, max: 2 }) },
      derived: { half: 'theta / 2', s: 'sin(theta)', ratio: 'theta / phi', hand: 'theta * 180 / pi', sum: 'phi + phi / 4' },
      objects: { l: label({ at: ['5 mm', '12 mm'], text: '{half:.2f}|{s:.4f}|{ratio:.4f}|{hand:.1f}|{sum:.3f}', anchor: 'start' }) },
    }));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const text = buildFigure(c).items.filter((i) => i.text).map((i) => i.text!.content).join('').replace(/\s/gu, ' ');
    // 25/2 = 12.5; sin 25° = 0.42262; (25π/180)/0.5 = 0.87266; 25.0; 0.5 + 0.125 = 0.625
    expect(text).toBe('12.50°|0.4226|0.8727|25.0|0.625 rad');
  });
});

describe('second retest round', () => {
  const U = csv('x,y,g\n1,2,a\n2,3,a\n3,4,a\n4,5,b\n5,6,b\n6,7,b\n', { columns: { x: 's', y: 'mV', g: 'text' }, source: 't' });
  const fr = { q: frame({ box: [14, 4, 71, 44], x: { range: [0, '7 s'] }, y: { range: [0, '8 mV'] } }) };
  const fig = (objects: DiagramAsset['objects']) => compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data: { d: U }, frames: fr, objects }));
  const covered = async (objects: DiagramAsset['objects']) => {
    const c = fig(objects);
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    return buildFigure(c).checks.find((r) => r.index === -3);
  };
  const pts = points({ frame: 'q', data: 'd', x: 'x', y: 'y' });
  // the point (3 s, 4 mV) is at page x = 14 + 71·3/7 = 44.4286, y = 4 + 44·(1 − 4/8) = 26
  it('a filled circle over a point fails; one beside it (centre 6 mm away, r = 2 mm) passes', async () => {
    const on = await covered({ pts, c: circle({ center: ['44.43 mm', '26 mm'], r: '2 mm', fill: 'red' }) });
    expect(on!.ok).toBe(false);
    expect(on!.message).toMatch(/后画的 c 是不透明的，盖住了 pts 的数据/);
    expect((await covered({ pts, c: circle({ center: ['44.43 mm', '32 mm'], r: '2 mm', fill: 'red' }) }))?.ok ?? true).toBe(true);
  });
  it('a point inside the circle but outside the square between its four chord ends is found (arcs are walked)', async () => {
    // centre 1.8 mm left of the point, r = 2 mm: the point is 0.2 mm inside the rim
    const r = await covered({ pts, c: circle({ center: ['42.63 mm', '26 mm'], r: '2 mm', fill: 'white' }) });
    expect(r!.ok).toBe(false);
  });
  it('opacity 0.97 still hides; 0.3 does not', async () => {
    const at = { frame: 'q', center: ['3 s', '4 mV'], size: ['1 s', '1 mV'], fill: 'white' } as const;
    expect((await covered({ pts, c: rect({ ...at, opacity: 0.97 }) }))!.ok).toBe(false);
    expect((await covered({ pts, c: rect({ ...at, opacity: 0.3 }) }))?.ok ?? true).toBe(true);
  });
  it('a number too large to hold (1e999) is refused with its line', () => {
    expect(() => csv('x,y\n1,2\n2,1e999\n', { columns: { x: 's', y: 'mV' }, source: 't' })).toThrow(/CSV 第 3 行 "y" 列的数太大/);
    expect(() => csv('x,y\n1,2\n-1e309,1\n', { columns: { x: 's', y: 'mV' }, source: 't' })).toThrow(/CSV 第 3 行 "x" 列的数太大/);
  });
  it('bars, box plots and summaries with a width in axis units and a stroke draw a finite line width', async () => {
    const c = fig({
      b: bars({ frame: 'q', data: 'd', x: 'x', y: 'y', width: '0.4 s', fill: 'sky', stroke: 'black' }),
    });
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const s = buildFigure(c);
    expect(s.errors).toEqual([]);
    const widths = s.items.filter((i) => i.id === 'b' && i.stroke && i.stroke !== 'none').map((i) => i.width);
    expect(widths.length).toBeGreaterThan(0);
    // default line: 0.5 pt = 0.5 × 25.4 / 72 mm
    for (const w of widths) expect(Math.abs(w! - (0.5 * 25.4) / 72)).toBeLessThan(1e-9);
  });
  it('ticks that would all read the same are an error', async () => {
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, frames: { q: frame({ box: [14, 4, 71, 44], x: { range: [0, '7 s'] }, y: { range: [0, '1e-299 mV'] } }) }, objects: { ax: axes({ frame: 'q', x: { title: 't', unit: 's' }, y: { title: 'V', unit: 'mV' } }) } }));
    await prepareDiagram(c);
    expect([...c.errors, ...buildFigure(c).errors].join('\n')).toMatch(/都写成 "0"，读不出数值/);
  });
});

describe('second retest round: a histogram keeps its own line width', () => {
  it('histogram width: 0.25 draws 0.25 pt outlines (its bins hold the bin width)', async () => {
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' },
      data: { d: csv('v\n1\n1.5\n2.5\n', { columns: { v: 'mm' }, source: 't' }) },
      frames: { q: frame({ box: [14, 4, 71, 44], x: { range: [0, '4 mm'] }, y: { range: [0, 3] } }) },
      objects: { h: histogram({ frame: 'q', data: 'd', column: 'v', bins: { from: '0 mm', to: '4 mm', width: '1 mm' }, fill: '#9ecae1', stroke: 'blue', width: 0.25 }) } }));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const s = buildFigure(c);
    const widths = s.items.filter((i) => i.id === 'h' && i.stroke && i.stroke !== 'none').map((i) => i.width);
    expect(widths.length).toBeGreaterThan(0);
    for (const w of widths) expect(Math.abs(w! - (0.25 * 25.4) / 72)).toBeLessThan(1e-9);
  });
});

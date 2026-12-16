/**
 * Fixes from the replication benchmark (26 Nature / Science figures): colour-bar format and units,
 * events arrow/tick markers, several-line titles, repeat steps in plot frames, legend samples of summary
 * bars, text across the edge of a filled bar, hidden axes without a box.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, buildFigure, colorbar, compileDiagram, csv, diagram, events, frame, label, legend, markFaceSourcesSet, points, prepareDiagram, rect, repeat, setFaceSources, summary, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 100, height: 60, unit: 'mm' } as const;
const build = async (a: Partial<DiagramAsset>) => {
  const c = compileDiagram(diagram({ label: 't', size, ...a } as DiagramAsset));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
};
const textsOf = (s: Awaited<ReturnType<typeof build>>, id: string) => (s.texts ?? []).filter((t) => t.id === id);
const data = { t: csv('x,y,z\n1,1,80\n2,2,140\n3,3,110\n', { columns: { x: '', y: '', z: 'cm^2' }, source: 'test' }) };
const frames = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 4] }, y: { range: [0, 4] } }) };
const pts = points({ frame: 'p', data: 't', x: 'x', y: 'y', colorBy: { column: 'z', range: ['80 cm^2', '140 cm^2'] } });

describe('colour bar', () => {
  it('tick numbers are in the unit of the range, not bare SI numbers', async () => {
    const s = await build({ data, frames, objects: { c: pts, bar: colorbar({ of: 'c', box: [80, 10, 3, 40], ticks: '20 cm^2' }) } });
    expect(textsOf(s, 'bar').map((t) => t.content)).toEqual(['80', '100', '120', '140']);
    // an explicit unit still converts
    const m = await build({ data, frames, objects: { c: pts, bar: colorbar({ of: 'c', box: [80, 10, 3, 40], ticks: '20 cm^2', unit: 'mm^2', format: '.0f' }) } });
    expect(textsOf(m, 'bar').map((t) => t.content)).toEqual(['8000', '10000', '12000', '14000']);
  });

  it('format is applied, vertical and horizontal; a bad format is an error', async () => {
    const v = await build({ data, frames, objects: { c: pts, bar: colorbar({ of: 'c', box: [80, 10, 3, 40], ticks: '20 cm^2', format: '.1f' }) } });
    expect(textsOf(v, 'bar').map((t) => t.content)).toEqual(['80.0', '100.0', '120.0', '140.0']);
    const h = await build({ data, frames, objects: { c: pts, bar: colorbar({ of: 'c', box: [10, 54, 60, 2], ticks: '20 cm^2', format: '.2f' }) } });
    expect(textsOf(h, 'bar').map((t) => t.content)).toEqual(['80.00', '100.00', '120.00', '140.00']);
    const bad = compileDiagram(diagram({ label: 't', size, data, frames, objects: { c: pts, bar: colorbar({ of: 'c', box: [80, 10, 3, 40], format: 'zz' }) } }));
    expect(bad.errors.join()).toMatch(/objects\.bar\.format/);
  });

  it('a title of two lines', async () => {
    const s = await build({ data, frames, objects: { c: pts, bar: colorbar({ of: 'c', box: [80, 10, 3, 40], ticks: '20 cm^2', title: 'Area\n(cm²)' }) } });
    expect(textsOf(s, 'bar').map((t) => t.content)).toEqual(['80', '100', '120', '140', 'Area', '(cm²)']);
  });
});

describe('events', () => {
  const T = { t: frame({ box: [10, 20, 80, 20], x: { range: ['0 d', '10 d'] }, y: { range: [0, 1] } }) };
  it("marker 'arrow' and 'tick' are drawn; other names are refused", async () => {
    for (const marker of ['arrow', 'tick'] as const) {
      const s = await build({ frames: T, objects: { e: events({ frame: 't', marker, items: [{ at: '2 d', text: 'dose' }] }) } });
      // tip on the frame's lower edge at 2 d
      expect(s.anchors['e.e1'][0]).toBeCloseTo(26, 9);
      expect(s.anchors['e.e1'][1]).toBeCloseTo(40, 9);
      expect(s.items.filter((i) => i.id === 'e' && !i.text).length).toBeGreaterThan(0);
      expect(s.checks.filter((k) => !k.ok)).toEqual([]);
    }
    const bad = compileDiagram(diagram({ label: 't', size, frames: T, objects: { e: events({ frame: 't', marker: 'circle' as never, items: [{ at: '2 d', text: 'x' }] }) } }));
    expect(bad.errors.join()).toMatch(/events 的标记/);
  });

  it('a text of two lines stacks above the marker', async () => {
    const s = await build({ frames: T, objects: { e: events({ frame: 't', items: [{ at: '2 d', text: 'first\nsecond' }] }) } });
    const [a, b] = textsOf(s, 'e');
    expect([a.content, b.content]).toEqual(['first', 'second']);
    expect(a.box.y1).toBeLessThanOrEqual(b.box.y0 + 1e-9);
    // the block ends above the marker
    expect(b.box.y1).toBeLessThan(40);
  });
});

describe('legend', () => {
  it('a title of two lines takes two rows', async () => {
    const one = await build({ data, frames, objects: { c: points({ frame: 'p', data: 't', x: 'x', y: 'y' }), k: legend({ frame: 'p', at: [0.2, 3.8], title: 'Group', entries: [{ of: 'c', text: 'pts' }] }) } });
    const two = await build({ data, frames, objects: { c: points({ frame: 'p', data: 't', x: 'x', y: 'y' }), k: legend({ frame: 'p', at: [0.2, 3.8], title: 'Group\nsecond', entries: [{ of: 'c', text: 'pts' }] }) } });
    expect(textsOf(two, 'k').map((t) => t.content)).toEqual(['Group', 'second', 'pts']);
    const row = (s: typeof one) => textsOf(s, 'k').find((t) => t.content === 'pts')!.box;
    // the entry moves down by one row: 1.45 × the legend's text size (8 pt by default)
    expect(row(two).y0 - row(one).y0).toBeCloseTo(8 * (25.4 / 72) * 1.45, 9);
  });

  it("summary bars: a group's sample is a box with that group's fill, not a line", async () => {
    const raw = 'g,v\n' + ['a', 'b'].flatMap((g) => [1, 2, 3].map((k) => `${g},${k}`)).join('\n');
    const d = { s: csv(raw, { columns: { g: 'text', v: '' }, source: 'test' }) };
    const fr = { p: frame({ box: [10, 10, 60, 40], x: { range: [0.5, 2.5] }, y: { range: [0, 4] } }) };
    const s = await build({
      data: d,
      frames: fr,
      objects: {
        b: summary({ frame: 'p', data: 's', column: 'v', by: 'g', groups: ['a', 'b'], width: 0.5, stat: 'mean-sd', bars: true, fills: { a: '#3050C0', b: '#C03030' } }),
        k: legend({ frame: 'p', at: [1.6, 3.9], entries: [{ of: 'b', group: 'a', text: 'A' }, { of: 'b', group: 'b', text: 'B' }] }),
      },
    });
    const samples = s.items.filter((i) => i.id === 'k' && i.d && !i.text);
    expect(samples.map((i) => i.fill)).toEqual(['#3050C0', '#C03030']);
    expect(samples.every((i) => /Z$/i.test(i.d!.trim()))).toBe(true);
    const bad = compileDiagram(diagram({ label: 't', size, data: d, frames: fr, objects: { b: summary({ frame: 'p', data: 's', column: 'v', by: 'g', groups: ['a', 'b'], width: 0.5, stat: 'mean-sd', bars: true }), k: legend({ frame: 'p', at: [1.6, 3.9], entries: [{ of: 'b', group: 'c', text: 'C' }] }) } }));
    expect(bad.errors.join()).toMatch(/没有组 c/);
  });
});

describe('repeat in a plot frame', () => {
  it('the step is in axis units, through the axis scale', async () => {
    const fr = { p: frame({ box: [10, 10, 50, 20], x: { range: [0, 100] }, y: { range: [0, 40] } }) };
    // 50 mm for 100 units: 0.5 mm per unit; y 20 mm for 40 units, upwards
    const s = await build({ frames: fr, objects: { r: repeat({ of: rect({ frame: 'p', center: [10, 10], size: [4, 4], fill: 'blue' }), count: 3, step: [20, 5] }) } });
    expect(s.anchors['r.center_1'][0] - s.anchors['r.center'][0]).toBeCloseTo(10, 9);
    expect(s.anchors['r.center_2'][0] - s.anchors['r.center'][0]).toBeCloseTo(20, 9);
    expect(s.anchors['r.center_1'][1] - s.anchors['r.center'][1]).toBeCloseTo(-2.5, 9);
    // units on both axes: micrometres along x
    const um = { p: frame({ box: [10, 5, 45, 28], x: { range: ['0 um', '1 um'] }, y: { range: ['0 eV', '1 eV'] } }) };
    const u = await build({ frames: um, objects: { r: repeat({ of: rect({ frame: 'p', center: ['0.1 um', '0.5 eV'], size: ['0.05 um', '0.2 eV'], fill: 'blue' }), count: 5, step: ['0.2 um', '0 eV'] }) } });
    expect(u.anchors['r.center_4'][0] - u.anchors['r.center'][0]).toBeCloseTo(0.8 * 45, 9);
  });

  it('a log axis is refused', () => {
    const fr = { p: frame({ box: [10, 10, 50, 20], x: { range: [1, 100], log: true }, y: { range: [0, 40] } }) };
    const c = compileDiagram(diagram({ label: 't', size, frames: fr, objects: { r: repeat({ of: rect({ frame: 'p', center: [10, 10], size: [4, 4] }), count: 3, step: [20, 0] }) } }));
    expect(c.errors.join()).toMatch(/objects\.r\.step：repeat 的平移只能在线性坐标系里/);
  });
});

describe('text across a filled bar', () => {
  const fr = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 4] }, y: { range: [0, 4] } }) };
  it('half on a fill-only rectangle is a collision; wholly inside or outside it is not', async () => {
    const bar = rect({ frame: 'p', center: [2, 1], size: [1, 2], fill: '#3050C0', stroke: 'none' });
    const fails = (s: Awaited<ReturnType<typeof build>>) => s.checks.filter((k) => !k.ok).map((k) => k.message ?? '').join();
    const across = await build({ frames: fr, objects: { b: bar, l: label({ frame: 'p', at: [2, 2], text: 'OVER THE BAR', anchor: 'middle' }) } });
    expect(fails(across)).toMatch(/压在 b 的填充边缘上/);
    const inside = await build({ frames: fr, objects: { b: bar, l: label({ frame: 'p', at: [2, 1], text: 'in', anchor: 'middle', color: 'white' }) } });
    expect(fails(inside)).not.toMatch(/填充边缘/);
    const above = await build({ frames: fr, objects: { b: bar, l: label({ frame: 'p', at: [2, 2.5], text: 'above', anchor: 'middle' }) } });
    expect(fails(above)).not.toMatch(/填充边缘/);
    // across two touching cells (a heat map): coloured under all of it
    const cells = await build({
      frames: fr,
      objects: {
        c1: rect({ frame: 'p', center: [1.5, 2], size: [1, 2], fill: '#3050C0', stroke: 'none' }),
        c2: rect({ frame: 'p', center: [2.5, 2], size: [1, 2], fill: '#C03030', stroke: 'none' }),
        l: label({ frame: 'p', at: [2, 2], text: 'two cells', anchor: 'middle', color: 'white' }),
      },
    });
    expect(fails(cells)).not.toMatch(/填充边缘/);
  });
});

describe('hidden axes', () => {
  it('both axes hidden: no box, unless box: true', async () => {
    const s = await build({ frames, objects: { ax: axes({ frame: 'p', x: { hidden: true }, y: { hidden: true } }) } });
    expect(s.items.filter((i) => i.id === 'ax')).toEqual([]);
    const b = await build({ frames, objects: { ax: axes({ frame: 'p', x: { hidden: true }, y: { hidden: true }, box: true }) } });
    expect(b.items.filter((i) => i.id === 'ax')).toHaveLength(1);
  });
});

describe('repeat step written in page mm in a plot frame', () => {
  it('says the step is in axis units', () => {
    const fr = { p: frame({ box: [10, 10, 50, 20], x: { range: [0, 100] }, y: { range: [0, 40] } }) };
    const c = compileDiagram(diagram({ label: 't', size, frames: fr, objects: { r: repeat({ of: rect({ frame: 'p', center: [10, 10], size: [4, 4] }), count: 3, step: ['0.57 mm', 0] }) } }));
    expect(c.errors).toEqual(['objects.r.step[0]：数据坐标系里 step 用坐标轴的单位（无量纲），不是页面上的 mm；例如 x 轴 0–100 时写 step: [10, 0]']);
  });
});

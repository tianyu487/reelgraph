/**
 * Text, insets and panel letters: italic runs, the per mille sign, thousands separators, turned tick
 * labels, group brackets under categories, frames inside frames, chosen panel letters and a colour bar
 * beside its frame. Positions are worked out here from the boxes and ranges, not read back from the code.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, buildFigure, colorbar, compileDiagram, csv, diagram, frame, heatmap, label, panelLabels, points, prepareDiagram, setFaceSources, markFaceSourcesSet, type DiagramAsset } from '../src/core/diagram';
import { shapeText } from '../src/core/diagram/text';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { formatValue } from '../src/core/expr/format';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const PT = 25.4 / 72;
const P = { x0: 20, y0: 10, x1: 80, y1: 50 }; // the plot frame's box, mm
const frames: DiagramAsset['frames'] = { p: frame({ box: [20, 10, 60, 40], x: { range: [0.5, 4.5] }, y: { range: [0, 20000] } }) };

async function build(objects: DiagramAsset['objects'], more: Partial<DiagramAsset> = {}) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 90, unit: 'mm' }, frames, objects, ...more }));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return s;
}
const errorsOf = (objects: DiagramAsset['objects'], more: Partial<DiagramAsset> = {}) =>
  compileDiagram(diagram({ label: 't', size: { width: 120, height: 90, unit: 'mm' }, frames, objects, ...more })).errors.join('\n');

describe('italic and special characters', () => {
  it('<i>…</i> is set in the italic face: other outlines, same text, tags left out', async () => {
    const s = await build({ t: label({ at: ['10 mm', '70 mm'], text: '<i>E. coli</i> K-12' }) });
    const runs = s.items.filter((i) => i.id === 't' && i.text);
    expect(runs.map((r) => [r.text!.content, !!r.text!.italic])).toEqual([
      ['E. coli', true],
      [' K-12', false],
    ]);
    const size = 9 * PT;
    const up = shapeText('E. coli', { family: 'sans', weight: 400, size });
    const it = shapeText('E. coli', { family: 'sans', weight: 400, size, italic: true });
    expect(runs[0].d).toBe(it.d);
    expect(it.d).not.toBe(up.d);
    // the upright run starts where the italic one ends
    expect(runs[1].transform).toContain(`translate(${Number((10 + it.width).toFixed(4))}`.slice(0, 14));
    expect(s.texts!.find((t) => t.id === 't')!.content).toBe('E. coli K-12');
    expect(errorsOf({ t: label({ at: ['10 mm', '70 mm'], text: '<i>E. coli' }) })).toMatch(/<i> 没有写结束标记 <\/i>/);
  });

  it('‰ is drawn (from Noto Sans SC: the Arimo file that claims it has no outline for it)', async () => {
    const s = await build({ t: label({ at: ['10 mm', '70 mm'], text: 'δ¹³C (‰)' }) });
    const all = s.items.filter((i) => i.id === 't' && i.text).map((i) => i.text!.content).join('');
    expect(all).toContain('‰');
  });
});

describe('thousands separators', () => {
  it('a leading comma groups the whole part by threes', () => {
    expect(formatValue(12500, '', ',.0f')).toBe('12,500');
    expect(formatValue(1234567.891, '', ',.2f')).toBe('1,234,567.89');
    expect(formatValue(-4321, '', ',.0f')).toBe('−4,321');
    expect(formatValue(999, '', ',.0f')).toBe('999');
    expect(formatValue(0.5, '', ',.1f')).toBe('0.5');
    expect(formatValue(123456, '', ',.3g')).toBe('123,000');
  });

  it("format: ',' on an axis keeps the step's decimals and groups the tick numbers", async () => {
    const s = await build({ ax: axes({ frame: 'p', x: { categories: ['A', 'B', 'C', 'D'] }, y: { ticks: 5000, format: ',' } }) });
    const nums = s.texts!.filter((t) => t.id === 'ax').map((t) => t.content);
    expect(nums).toEqual(expect.arrayContaining(['0', '5,000', '10,000', '15,000', '20,000']));
    expect(errorsOf({ ax: axes({ frame: 'p', y: { format: ';.1f' } }) })).toMatch(/格式 ";\.1f" 无法识别/);
  });
});

describe('turned category labels and group brackets', () => {
  const cats = ['Control', 'Low dose', 'High dose', 'Recovery'];
  // category k sits at x = P.x0 + (k − 0.5) / 4 · width (range 0.5…4.5)
  const xAt = (k: number) => P.x0 + ((k - 0.5) / 4) * (P.x1 - P.x0);

  it('rotate: 90 turns each label to read upwards, its end just below its tick', async () => {
    const s = await build({ ax: axes({ frame: 'p', x: { categories: cats, rotate: 90 }, y: { ticks: 5000 } }) });
    for (const [k, name] of cats.entries()) {
      const b = s.texts!.find((t) => t.id === 'ax' && t.content === name)!.box;
      const w = shapeText(name, { family: 'sans', weight: 400, size: 8 * PT }).width;
      // across: centred on the tick within the line's height; along: as long as the text, below the box
      expect((b.x0 + b.x1) / 2).toBeCloseTo(xAt(k + 1), 0);
      expect(b.x1 - b.x0).toBeLessThan(8 * PT * 1.3);
      expect(b.y1 - b.y0).toBeGreaterThanOrEqual(w - 1e-6);
      expect(b.y0).toBeGreaterThan(P.y1);
    }
    const turned = s.items.filter((i) => i.id === 'ax' && i.text && cats.includes(i.text.content));
    expect(turned.every((i) => /rotate\(-90 /.test(i.transform!))).toBe(true);
  });

  it('rotate: 45 sets labels at 45°, ending at their ticks; too close together is an error', async () => {
    const s = await build({ ax: axes({ frame: 'p', x: { categories: cats, rotate: 45 }, y: { ticks: 5000 } }) });
    const b = s.texts!.find((t) => t.id === 'ax' && t.content === 'High dose')!.box;
    // the end of the text is at the right of its box, at the tick
    expect(b.x1).toBeGreaterThan(xAt(3) - 0.1);
    expect(b.x1).toBeLessThan(xAt(3) + 8 * PT);
    expect(s.items.some((i) => i.id === 'ax' && /rotate\(-45 /.test(i.transform ?? ''))).toBe(true);
    // 40 categories over 60 mm: 1.5 mm apart, × sin 45° ≈ 1.06 mm across, less than a line of 8 pt
    const many = Array.from({ length: 40 }, (_, i) => `c${i}`);
    const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 90, unit: 'mm' }, frames: { p: frame({ box: [20, 10, 60, 40], x: { range: [0.5, 40.5] }, y: { range: [0, 1] } }) }, objects: { ax: axes({ frame: 'p', x: { categories: many, rotate: 45 } }) } }));
    await prepareDiagram(c);
    expect(buildFigure(c).errors.join()).toMatch(/刻度数字互相重叠.*rotate 加大/);
  });

  it('groups: a bracket from 0.4 before the first category to 0.4 after the last, the name under it, the title further down', async () => {
    const s = await build({
      ax: axes({ frame: 'p', x: { categories: cats, title: 'Treatment', groups: [{ text: 'Dosed', from: 'Low dose', to: 3 }] }, y: { ticks: 5000 } }),
    });
    const lines = s.items.filter((i) => i.id === 'ax' && i.d && !i.text && /^M[\d.]+ [\d.]+L[\d.]+ [\d.]+L[\d.]+ [\d.]+L[\d.]+ [\d.]+$/.test(i.d));
    const xs = lines.flatMap((l) => [...l.d!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => Number(m[1])));
    expect(Math.min(...xs)).toBeCloseTo(xAt(2 - 0.4), 6);
    expect(Math.max(...xs)).toBeCloseTo(xAt(3 + 0.4), 6);
    const labels = s.texts!.filter((t) => t.id === 'ax');
    const lowest = Math.max(...labels.filter((t) => cats.includes(t.content)).map((t) => t.box.y1));
    const name = labels.find((t) => t.content === 'Dosed')!.box;
    const title = labels.find((t) => t.content === 'Treatment')!.box;
    expect(name.y0).toBeGreaterThan(lowest);
    expect((name.x0 + name.x1) / 2).toBeCloseTo((xAt(1.6) + xAt(3.4)) / 2, 6);
    expect(title.y0).toBeGreaterThan(name.y1);
    expect(errorsOf({ ax: axes({ frame: 'p', x: { categories: cats, groups: [{ text: 'x', from: 'Nope', to: 2 }] } }) })).toMatch(/"Nope" 不是这根轴的类别/);
  });
});

describe('insets', () => {
  it('an inset frame is placed in fractions of its parent box, from the top left', async () => {
    const s = await build(
      { a: axes({ frame: 'p', y: { ticks: 5000 } }), b: axes({ frame: 'q', x: { ticks: 1 }, y: { ticks: 1 } }) },
      { frames: { ...frames, q: frame({ inset: { in: 'p', box: [0.55, 0.1, 0.4, 0.35] }, x: { range: [0, 2] }, y: { range: [0, 1] } }) } },
    );
    // the inset's corners are anchors of its axes
    expect(s.anchors['b.topLeft']).toEqual([20 + 0.55 * 60, 10 + 0.1 * 40]);
    expect(s.anchors['b.bottomLeft'][0]).toBeCloseTo(20 + 0.55 * 60, 9);
    expect(s.anchors['b.bottomLeft'][1]).toBeCloseTo(10 + 0.45 * 40, 9);
    expect(s.anchors['b.topRight'][0]).toBeCloseTo(20 + 0.95 * 60, 9);
  });

  it("fit: 'contain' (an image) takes its height from the ranges; errors for bad boxes", async () => {
    const s = await build(
      { b: axes({ frame: 'q', x: { hidden: true }, y: { hidden: true }, box: false }) },
      { frames: { ...frames, q: { inset: { in: 'p', box: [0.6, 0.05, 0.3] }, fit: 'contain', x: { range: [0, 200] }, y: { range: [0, 100], reverse: true } } } },
    );
    // 0.3 × 60 = 18 mm wide, 100/200 of that high
    expect(s.anchors['b.topLeft']).toEqual([56, 12]);
    expect(s.anchors['b.bottomLeft'][1]).toBeCloseTo(12 + 9, 9);
    expect(errorsOf({}, { frames: { ...frames, q: frame({ inset: { in: 'p', box: [0.8, 0, 0.4, 0.5] }, x: { range: [0, 1] }, y: { range: [0, 1] } }) } })).toMatch(/插图超出了父坐标系的框/);
    expect(errorsOf({}, { frames: { ...frames, q: frame({ inset: { in: 'zz', box: [0, 0, 0.4, 0.5] }, x: { range: [0, 1] }, y: { range: [0, 1] } }) } })).toMatch(/"zz" 不是已放好的数据坐标系/);
  });

  it('in a layout, an inset moves with its cell', async () => {
    const c = compileDiagram(
      diagram({
        label: 't',
        size: { width: 120, height: 60, unit: 'mm' },
        layout: { cols: [1, 1], cells: { a: [0, 0], b: [0, 1] } },
        frames: {
          p: frame({ cell: 'a', x: { range: [0, 1] }, y: { range: [0, 1] } }),
          r: frame({ cell: 'b', x: { range: [0, 1] }, y: { range: [0, 1] } }),
          q: frame({ inset: { in: 'r', box: [0.5, 0.5, 0.5, 0.5] }, x: { range: [0, 1] }, y: { range: [0, 1] } }),
        },
        objects: { a: axes({ frame: 'p', x: { title: 'x' }, y: { title: 'y' } }), b: axes({ frame: 'r', x: { title: 'x' }, y: { title: 'y' } }), i: axes({ frame: 'q', x: { labels: false }, y: { labels: false } }) },
      }),
    );
    await prepareDiagram(c);
    expect(c.errors).toEqual([]);
    const s = buildFigure(c);
    const [L, T] = s.anchors['b.topLeft'];
    const [R, Bt] = [s.anchors['b.topRight'][0], s.anchors['b.bottomLeft'][1]];
    expect(s.anchors['i.topLeft'][0]).toBeCloseTo((L + R) / 2, 9);
    expect(s.anchors['i.topLeft'][1]).toBeCloseTo((T + Bt) / 2, 9);
    expect(s.anchors['i.topRight'][0]).toBeCloseTo(R, 9);
  });
});

describe('panel letters and a colour bar beside its frame', () => {
  it('letters: the given letter for each panel, in the format', async () => {
    const s = await build(
      { a: axes({ frame: 'p', y: { ticks: 5000 } }), b: axes({ frame: 'q', x: { ticks: 1 }, y: { ticks: 1 } }), lab: panelLabels({ of: ['a', 'b'], letters: ['c', 'f'], format: '(A)' }) },
      { frames: { ...frames, q: frame({ box: [20, 60, 60, 20], x: { range: [0, 2] }, y: { range: [0, 1] } }) } },
    );
    expect(s.panelLabels!.map((l) => l.text)).toEqual(['(C)', '(F)']);
    expect(errorsOf({ a: axes({ frame: 'p' }), lab: panelLabels({ of: ['a'], letters: ['a', 'b'] }) })).toMatch(/letters 是每个面板的字母，和 of 一样多（1 个）/);
  });

  it('a colour bar with a frame and no box sits gap mm right of the box, barWidth wide, as tall as the box', async () => {
    const grid = csv('x,y,z\n1,1,0\n2,1,1\n1,2,2\n2,2,3', { columns: { x: '', y: '', z: '' }, source: 't' });
    const s = await build(
      { h: heatmap({ frame: 'p', data: 'g', x: 'x', y: 'y', z: 'z', range: [0, 3] } as never), cb: colorbar({ frame: 'p', of: 'h', gap: 2.5 }) },
      { data: { g: grid } },
    );
    const outline = s.items.filter((i) => i.id === 'cb' && i.stroke && i.stroke !== 'none' && /Z$/.test(i.d ?? ''))[0];
    const v = [...outline.d!.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(Math.min(...v.map((p) => p[0]))).toBeCloseTo(P.x1 + 2.5, 9);
    expect(Math.max(...v.map((p) => p[0]))).toBeCloseTo(P.x1 + 2.5 + 3, 9);
    expect(Math.min(...v.map((p) => p[1]))).toBeCloseTo(P.y0, 9);
    expect(Math.max(...v.map((p) => p[1]))).toBeCloseTo(P.y1, 9);
    expect(errorsOf({ cb: colorbar({ of: 'h' } as never), h: points({ frame: 'p', data: 'g', x: 'x', y: 'y', colorBy: { column: 'z', range: [0, 3] } }) }, { data: { g: grid } })).toMatch(/或者不写 box、写 frame/);
  });
});

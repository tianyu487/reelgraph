/**
 * Markers: shapes of equal area, outlines (open markers), colour by value from a colour map, the legend's
 * error-bar sample, and box plots coloured per group. Geometry is measured on the path data.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, boxplot, buildFigure, colorbar, panelLabels, compileDiagram, csv, diagram, frame, legend, markFaceSourcesSet, points, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { markerPath, MARKERS } from '../src/core/diagram/build';
import { COLORMAPS } from '../src/core/diagram/colormaps';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const PT = 25.4 / 72;
const n = (v: number) => String(Number(v.toFixed(9)));
/** Vertices of a polygon path (M…L…Z). */
const vertices = (d: string) => [...d.matchAll(/[ML](-?[\d.e-]+) (-?[\d.e-]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const area = (p: number[][]) => Math.abs(p.reduce((s, [x, y], i) => s + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0)) / 2;
const centroid = (p: number[][]) => {
  const A = p.reduce((s, [x, y], i) => s + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2;
  const cx = p.reduce((s, [x, y], i) => s + (x + p[(i + 1) % p.length][0]) * (x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y), 0) / (6 * A);
  const cy = p.reduce((s, [x, y], i) => s + (y + p[(i + 1) % p.length][1]) * (x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y), 0) / (6 * A);
  return [cx, cy];
};

describe('marker shapes', () => {
  it('diamond, triangles and star have the area of the circle and are centred on the point', () => {
    const R = 1.3;
    for (const m of ['diamond', 'triangle', 'triangleDown', 'star'] as const) {
      const p = vertices(markerPath(m, 10, 20, R, n));
      expect(area(p) / (Math.PI * R * R), m).toBeCloseTo(1, 7);
      const [cx, cy] = centroid(p);
      expect(cx, m).toBeCloseTo(10, 7);
      expect(cy, m).toBeCloseTo(20, 7);
    }
    expect(vertices(markerPath('star', 0, 0, R, n))).toHaveLength(10);
    // the triangle points up (its apex has the smallest y on the page), triangleDown down
    expect(Math.min(...vertices(markerPath('triangle', 0, 0, R, n)).map((v) => v[1]))).toBeLessThan(-R);
    expect(Math.max(...vertices(markerPath('triangleDown', 0, 0, R, n)).map((v) => v[1]))).toBeGreaterThan(R);
    expect(MARKERS).toContain('plus');
  });
});

const RAW = 'x,y,z,e,g\n1,2,0,0.2,a\n2,3,5,0.2,a\n3,4,10,0.2,b\n4,5,7.5,0.2,b';
const data = { t: csv(RAW, { columns: { x: '', y: '', z: 'K', e: '', g: 'text' }, source: 'test' }) };
const frames: DiagramAsset['frames'] = { p: frame({ box: [10, 10, 60, 40], x: { range: [0, 5] }, y: { range: [0, 6] } }) };
async function build(objects: DiagramAsset['objects']) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data, frames, objects }));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
}

describe('points', () => {
  it('open markers: no fill, an outline of the given colour and width', async () => {
    const s = await build({ o: points({ frame: 'p', data: 't', x: 'x', y: 'y', fill: 'none', edge: 'black', edgeWidth: 0.6 }) });
    const it0 = s.items.find((i) => i.id === 'o')!;
    expect(it0.fill).toBe('none');
    expect(it0.stroke).toBe('#000000');
    expect(it0.width).toBeCloseTo(0.6 * PT, 12);
  });

  it('colour by value: matplotlib\'s lookup, floor(t·256), the top of the range the last entry', async () => {
    const s = await build({ c: points({ frame: 'p', data: 't', x: 'x', y: 'y', colorBy: { column: 'z', range: ['0 K', '10 K'], colormap: 'magma' } }) });
    const fills = s.items.filter((i) => i.id === 'c').map((i) => i.fill);
    // z = 0, 5, 7.5, 10 K → entries 0, 128, 192, 255 (grouped in that order)
    expect(fills).toEqual([0, 128, 192, 255].map((k) => COLORMAPS.magma[k]));
    const bad = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data, frames, objects: { c: points({ frame: 'p', data: 't', x: 'x', y: 'y', colorBy: { column: 'z', range: ['0 K', '8 K'] } }) } }));
    await prepareDiagram(bad);
    expect(buildFigure(bad).errors.join()).toMatch(/第 3 行（z = 10）在 colorBy 的范围外/);
  });

  it('a colour bar can show the scale of points coloured by value', () => {
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data, frames, objects: { c: points({ frame: 'p', data: 't', x: 'x', y: 'y', colorBy: { column: 'z', range: ['0 K', '10 K'] } }), bar: colorbar({ of: 'c', box: [80, 10, 3, 40], unit: 'K', ticks: '5 K' }) } }));
    expect(c.errors).toEqual([]);
  });

  it('a legend entry of points with error bars shows the bar', async () => {
    const s = await build({ e: points({ frame: 'p', data: 't', x: 'x', y: 'y', yerr: 'e' }), key: legend({ frame: 'p', at: [0.2, 5.8], entries: [{ of: 'e', text: 'data' }] }) });
    // the error-bar sample, then the marker
    expect(s.items.filter((i) => i.id === 'key' && i.d && !i.text)).toHaveLength(2);
  });
});

describe('box plots coloured per group', () => {
  it('each group its own outline and fill; every group must be named', async () => {
    const raw = 'g,v\n' + ['a', 'b'].flatMap((g) => [1, 2, 3, 4, 5].map((k) => `${g},${k + (g === 'b' ? 1 : 0)}`)).join('\n');
    const d = { t: csv(raw, { columns: { g: 'text', v: '' }, source: 'test' }) };
    const fr: DiagramAsset['frames'] = { p: frame({ box: [10, 10, 60, 40], x: { range: [0.5, 2.5] }, y: { range: [0, 7] } }) };
    const c = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data: d, frames: fr, objects: { b: boxplot({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b'], width: 0.5, colors: { a: 'blue', b: 'red' }, fills: { a: '#DDEEFF', b: '#FFE0D6' } }) } }));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const items = buildFigure(c).items.filter((i) => i.id === 'b');
    // per group: box, whiskers, median
    expect(items.map((i) => i.stroke)).toEqual(['#0072B2', '#0072B2', '#0072B2', '#D55E00', '#D55E00', '#D55E00']);
    expect(items[0].fill).toBe('#DDEEFF');
    expect(items[3].fill).toBe('#FFE0D6');
    const bad = compileDiagram(diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, data: d, frames: fr, objects: { b: boxplot({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b'], width: 0.5, colors: { a: 'blue' } }) } }));
    expect(bad.errors.join()).toMatch(/colors：没有给组 b 颜色/);
  });
});

describe('axes and legends', () => {
  it('a title of two lines: on the left the last line is nearest the box, at the bottom the first', async () => {
    const s = await build({ ax: axes({ frame: 'p', x: { ticks: 1, title: 'first x\nsecond x' }, y: { ticks: 2, title: 'first y\nsecond y' } }) });
    const box = (t: string) => s.texts!.find((r) => r.id === 'ax' && r.content === t)!.box;
    // y titles read upwards: the first line on the left, the second nearer the box (left edge x = 10)
    expect(box('first y').x1).toBeLessThan(box('second y').x0);
    expect(box('second y').x1).toBeLessThan(10);
    expect(box('first x').y1).toBeLessThan(box('second x').y0);
    expect(box('first x').y0).toBeGreaterThan(50);
  });

  it('a hidden axis draws nothing, and the panel still gets its letter', async () => {
    const s = await build({
      ax: axes({ frame: 'p', x: { hidden: true }, y: { hidden: true }, box: false }),
      letters: panelLabels({ of: ['ax'] }),
    });
    expect(s.items.filter((i) => i.id === 'ax')).toHaveLength(0);
    expect(s.texts!.find((t) => t.id === 'letters')!.content).toBe('a');
  });

  it('a legend title takes the first row', async () => {
    const s = await build({ e: points({ frame: 'p', data: 't', x: 'x', y: 'y' }), key: legend({ frame: 'p', at: [0.2, 5.8], title: 'Group', entries: [{ of: 'e', text: 'data' }] }) });
    const [title, entry] = ['Group', 'data'].map((t) => s.texts!.find((r) => r.id === 'key' && r.content === t)!.box);
    expect(title.y1).toBeLessThan(entry.y0);
  });
});

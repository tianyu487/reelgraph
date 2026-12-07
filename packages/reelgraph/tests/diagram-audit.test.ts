/**
 * Audits of a finished figure (adapted from nature-figure's collision audit and
 * scientific-visualization's palette audit): text collisions are a failed check,
 * colour screens are suggestions. Contrast and L* are checked against values
 * computed here from the WCAG and CIE formulas.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, buildFigure, param, rect, vector, compileDiagram, diagram, frame, label, line, markFaceSourcesSet, plot, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { run, scanText } from '../src/core/diagram/scan';
import { colourAudit, contrast, deutanLab, lab, segmentsOf } from '../src/core/diagram/audit';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function figure(objects: DiagramAsset['objects'], extra: Partial<DiagramAsset> = {}) {
  const asset = diagram({ label: 't', size: { width: 80, height: 50, unit: 'mm' }, objects, ...extra });
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  return { s, collision: s.checks.find((k) => k.index === -2)!, kinds: Object.fromEntries(Object.entries(asset.objects).map(([k, o]) => [k, o.type])) };
}

describe('text collisions', () => {
  it('a line through a label fails, with both named; a label beside it passes', async () => {
    const cross = await figure({ l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }), t: label({ at: ['40 mm', '25 mm'], text: 'Label' }) });
    expect(cross.collision.ok).toBe(false);
    expect(cross.collision.message).toMatch(/"Label"（t） 被 l 的线条穿过/);
    const beside = await figure({ l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }), t: label({ at: ['40 mm', '20 mm'], text: 'Label' }) });
    expect(beside.collision.ok).toBe(true);
  });

  it('text over text and text off the page fail; overlap: true exempts an object', async () => {
    const two = await figure({ a: label({ at: ['40 mm', '25 mm'], text: 'First' }), b: label({ at: ['42 mm', '25 mm'], text: 'Second' }) });
    expect(two.collision.message).toMatch(/"First"（a） 与 "Second"（b） 重叠/);
    const off = await figure({ a: label({ at: ['78 mm', '25 mm'], text: 'Outside', anchor: 'start' }) });
    expect(off.collision.message).toMatch(/超出画幅/);
    const ok = await figure({ l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }), t: label({ at: ['40 mm', '25 mm'], text: 'On purpose', overlap: true }) });
    expect(ok.collision.ok).toBe(true);
  });

  it('a line under an opaque shape is hidden there; drawn over it, or under a see-through one, it crosses', async () => {
    const under = await figure({
      l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }),
      box: rect({ center: ['40 mm', '25 mm'], size: ['16 mm', '10 mm'], fill: '#E8EEF6' }),
      t: label({ at: ['40 mm', '25 mm'], text: 'm', anchor: 'middle' }),
    });
    expect(under.collision.ok).toBe(true);
    const over = await figure({
      box: rect({ center: ['40 mm', '25 mm'], size: ['16 mm', '10 mm'], fill: '#E8EEF6' }),
      l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }),
      t: label({ at: ['40 mm', '25 mm'], text: 'm', anchor: 'middle' }),
    });
    expect(over.collision.message).toMatch(/被 l 的线条穿过/);
    const clear = await figure({
      l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }),
      box: rect({ center: ['40 mm', '25 mm'], size: ['16 mm', '10 mm'], fill: 'none' }),
      t: label({ at: ['40 mm', '25 mm'], text: 'm', anchor: 'middle' }),
    });
    expect(clear.collision.message).toMatch(/被 l 的线条穿过/);
  });

  it('the scan finds a collision at the end of a parameter range and over time', async () => {
    const asset = diagram({
      label: 't',
      size: { width: 80, height: 50, unit: 'mm' },
      params: { h: param(10, 'mm', { min: 0, max: 20 }) },
      objects: { l: line({ from: ['10 mm', '25 mm'], to: ['70 mm', '25 mm'] }), t: label({ at: ['40 mm', '25 mm - h + 3 mm * t / 1 s'], text: 'Label' }) },
    });
    const c = compileDiagram(asset);
    await prepareDiagram(c);
    expect(buildFigure(c).checks.find((k) => k.index === -2)!.ok).toBe(true);
    const range = run(scanText(c, { times: [0] }));
    expect(range).toMatchObject({ where: 'h = 0.00 mm', t: 0 });
    expect(range!.message).toMatch(/被 l 的线条穿过/);
    // with h at 10 mm the label's anchor is on the line at t = 10/3 s
    const time = run(scanText(c, { times: [0, 10 / 3], ranges: false }));
    expect(time!.t).toBe(10 / 3);
    expect(time!.where).toBe('');
  });

  it('a zero vector has no label', async () => {
    const f = await figure({ v: vector({ from: ['40 mm', '25 mm'], value: ['0 N', '0 N'], scale: '1 N = 1 mm', text: 'f' }) });
    expect(f.s.texts ?? []).toEqual([]);
  });

  it('an axis label crossed by a curve is found (the case that moved the old examples to plot frames)', async () => {
    const f = await figure(
      {
        ax: axes({ frame: 'p', x: { range: [0, 4], ticks: 1, title: 'x' }, y: { range: [-1, 1], ticks: 1 } }),
        c: plot({ frame: 'p', var: 'u', fn: '-0.15 * u', range: [0, 4] }),
      },
      { frames: { p: frame({ origin: [10, 25], scale: { x: '1 = 15 mm', y: '1 = 20 mm' }, yUp: true }) } },
    );
    expect(f.collision.ok).toBe(false);
    expect(f.collision.message).toMatch(/被 c 的线条穿过/);
  });

  it('reads path data: lines, H/V, closing, and skips arcs', () => {
    expect(segmentsOf('M0 0L10 0H10V5Z')).toEqual([[0, 0, 10, 0], [10, 0, 10, 0], [10, 0, 10, 5], [10, 5, 0, 0]]);
    expect(segmentsOf('M1 1A2 2 0 1 0 5 1')).toEqual([]);
  });
});

describe('colour screens', () => {
  it('contrast and L* follow the WCAG and CIE formulas', () => {
    // WCAG: black on white is 21:1; #767676 is the lightest gray at 4.5:1
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 10);
    expect(contrast([0x76, 0x76, 0x76], [255, 255, 255])).toBeGreaterThanOrEqual(4.5);
    expect(contrast([0x77, 0x77, 0x77], [255, 255, 255])).toBeLessThan(4.5);
    // CIE L*: white 100, black 0, sRGB #777777 ≈ 50.0
    expect(lab([255, 255, 255])[0]).toBeCloseTo(100, 3);
    expect(lab([0, 0, 0])[0]).toBeCloseTo(0, 10);
    expect(lab([0x77, 0x77, 0x77])[0]).toBeCloseTo(50.03, 1);
    // deuteranopia leaves grays gray and pulls red and green together
    const g = deutanLab([128, 128, 128]);
    expect(Math.hypot(g[1], g[2])).toBeLessThan(1);
    const dRG = Math.hypot(...deutanLab([0xd5, 0x5e, 0x00]).map((v, i) => v - deutanLab([0x00, 0x9e, 0x73])[i]));
    const dRB = Math.hypot(...deutanLab([0xd5, 0x5e, 0x00]).map((v, i) => v - deutanLab([0x00, 0x72, 0xb2])[i]));
    expect(dRB).toBeGreaterThan(dRG);
  });

  it('suggests darker text and different marks where colour alone separates similar data', async () => {
    const f = await figure({
      a: plot({ frame: 'p', var: 'u', fn: 'u', range: [0, 1], stroke: '#ff0000' }),
      b: plot({ frame: 'p', var: 'u', fn: '0.5 * u', range: [0, 1], stroke: '#009900' }),
      t: label({ at: ['40 mm', '45 mm'], text: '浅色文字', color: '#aaaaaa' }),
    }, { frames: { p: frame({ origin: [10, 40], scale: '1 = 30 mm', yUp: true }) } });
    const notes = colourAudit(f.s, f.kinds);
    expect(notes.join('\n')).toMatch(/#aaaaaa（t）与白底的对比度是 2\.32:1/);
    // pure red and green: L* 53.2 and 54.8
    expect(notes.join('\n')).toMatch(/a（#ff0000）与 b（#009900） 在灰度下亮度只差 1\.6/);
    // the same two colours, one dashed: told apart without colour, so nothing to say
    const g = await figure({
      a: plot({ frame: 'p', var: 'u', fn: 'u', range: [0, 1], stroke: '#ff0000' }),
      b: plot({ frame: 'p', var: 'u', fn: '0.5 * u', range: [0, 1], stroke: '#009900', dash: true }),
    }, { frames: { p: frame({ origin: [10, 40], scale: '1 = 30 mm', yUp: true }) } });
    expect(colourAudit(g.s, g.kinds)).toEqual([]);
  });
});

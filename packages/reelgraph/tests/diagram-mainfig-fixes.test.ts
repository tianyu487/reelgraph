/**
 * Fixes from the main-figure test (method overviews and intro teasers drawn from text): MathJax glyph ranges
 * loaded on demand (\mathcal, \mathbb, \mathtt), formulas kept in the text font, text partly hidden by a
 * later opaque shape, connectors that run along an outline.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { arrow, buildFigure, compileDiagram, connector, diagram, frame, label, line, markFaceSourcesSet, node, polygon, polyline, prepareDiagram, rect, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { LOOP_OUT } from '../src/core/diagram/build';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 60, height: 20, unit: 'mm' } as const;
const build = async (a: Partial<DiagramAsset>) => {
  const c = compileDiagram(diagram({ label: 't', size, ...a } as DiagramAsset));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
};
const mathItems = (s: Awaited<ReturnType<typeof build>>) => s.items.filter((i) => i.id === 't' && i.body);

describe('formulas that need glyph ranges MathJax loads on demand', () => {
  for (const tex of ['\\mathcal{F}(x)', '\\mathbb{R}^d', '\\mathtt{code}', '\\mathfrak{g}']) {
    it(`$${tex}$ is drawn`, async () => {
      // (MathJax's fonts: \mathcal, \mathbb and \mathfrak are set in the text font unless math: 'tex')
      const s = await build({ style: { math: 'tex' }, objects: { t: label({ at: ['30 mm', '10 mm'], anchor: 'middle', text: `$${tex}$` }) } });
      expect(s.errors).toEqual([]);
      const items = mathItems(s);
      expect(items.length).toBe(1);
      expect(items[0].body).toMatch(/<path[^>]* d="M/);
    });
  }

  it('also with style.math tex, next to formulas from the base font', async () => {
    const s = await build({
      style: { math: 'tex' },
      objects: { t: label({ at: ['30 mm', '10 mm'], anchor: 'middle', text: 'loss $\\mathcal{L}_{\\mathrm{rec}} + \\lambda \\|x\\|$' }) },
    });
    expect(mathItems(s).length).toBe(1);
  });

  it('\\boldsymbol and \\bm also with style.math tex (MathJax\'s boldsymbol package; \\bm is \\boldsymbol)', async () => {
    for (const tex of ['\\boldsymbol{\\theta}_t', '\\bm{x}']) {
      const s = await build({ style: { math: 'tex' }, objects: { t: label({ at: ['30 mm', '10 mm'], text: `$${tex}$` }) } });
      expect(s.errors, tex).toEqual([]);
      expect(mathItems(s).length, tex).toBe(1);
    }
  });

  it('a glyph range that is not bundled (Cyrillic) is an error naming it, not a figure that never draws', async () => {
    const c = compileDiagram(diagram({ label: 't', size, objects: { t: label({ at: ['30 mm', '10 mm'], text: '$Ж + x$' }) } } as unknown as DiagramAsset));
    await prepareDiagram(c);
    expect(buildFigure(c).errors.join('\n')).toMatch(/不在内置的公式字体里（cyrillic）/);
  });
});

describe('text partly hidden by a shape drawn after it', () => {
  const msg = async (objects: DiagramAsset['objects']) => {
    const s = await build({ size: { width: 40, height: 20, unit: 'mm' }, objects });
    return s.checks.find((c) => c.index === -2)!.message;
  };
  const text = label({ at: ['5 mm', '10 mm'], text: 'This text gets covered' });
  it('a rectangle over the middle of the line is reported, with or without an outline', async () => {
    expect(await msg({ t: text, r: rect({ center: ['20 mm', '10 mm'], size: ['20 mm', '5 mm'], fill: '#2166AC', stroke: 'none', width: 0 }) })).toMatch(/"This text gets c…"（t） 有一部分被后画的 r 盖住/);
    expect(await msg({ t: text, r: rect({ center: ['20 mm', '10 mm'], size: ['20 mm', '5 mm'], fill: '#2166AC', stroke: 'black' }) })).toMatch(/有一部分被后画的 r 盖住/);
  });
  it('a rounded box (its corners arcs) over the end of the line too', async () => {
    expect(await msg({ t: text, r: node({ at: ['32 mm', '10 mm'], text: '', shape: 'round', width: 8, height: 5, fill: '#2166AC', stroke: 'none' }) })).toMatch(/有一部分被后画的 r 盖住/);
  });
  it('a shape drawn first (a background under the text) or beside it is fine; all of it hidden is the old message', async () => {
    expect(await msg({ r: rect({ center: ['20 mm', '10 mm'], size: ['38 mm', '6 mm'], fill: '#eeeeee', stroke: 'none' }), t: text })).not.toMatch(/盖住/);
    expect(await msg({ t: text, r: rect({ center: ['20 mm', '16 mm'], size: ['30 mm', '3 mm'], fill: '#2166AC', stroke: 'none' }) })).not.toMatch(/盖住/);
    expect(await msg({ t: text, r: rect({ center: ['20 mm', '10 mm'], size: ['38 mm', '6 mm'], fill: '#2166AC', stroke: 'none' }) })).toMatch(/被后画的 r 盖住，看不见/);
  });
});

describe('connections along an outline', () => {
  const frames = { s: frame({ box: [0, 0, 40, 30], x: { range: [0, 40] }, y: { range: [0, 30], reverse: true } }) };
  const boxes = {
    d: node({ frame: 's', at: [15, 8], text: 'retrieve', shape: 'round', width: 18, height: 6 }),
    c: node({ frame: 's', below: 'd', gap: 6, text: 'check', shape: 'round', width: 18, height: 6 }),
    e: connector({ frame: 's', from: 'd', to: 'c' }),
  };
  const along = async (objects: DiagramAsset['objects']) => {
    const s = await build({ size: { width: 40, height: 30, unit: 'mm' }, frames, objects });
    return s.checks.find((c) => c.index === -4);
  };
  it("an elbow between two same-side anchors ('c.right' to 'd.right') goes out LOOP_OUT mm and back", async () => {
    const s = await build({ size: { width: 40, height: 30, unit: 'mm' }, frames, objects: { ...boxes, loop: connector({ frame: 's', from: 'c.right', to: 'd.right', route: 'elbow' }) } });
    const line = s.items.find((i) => i.id === 'loop' && i.fill === 'none')!;
    const xs = [...line.d!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...xs)).toBeCloseTo(15 + 9 + LOOP_OUT, 6);
    expect(s.checks.find((c) => c.index === -4)!.ok).toBe(true);
  });
  it('a straight one down both right edges is reported, with how long it runs along', async () => {
    const r = await along({ ...boxes, loop: connector({ frame: 's', from: 'c.right', to: 'd.right' }) });
    expect(r!.ok).toBe(false);
    // the rounded boxes' straight right edges are 6 − 2 × 1.2 mm; the line covers the half towards the other box
    expect(r!.message).toMatch(/loop 有 1\.8 mm 贴着 [cd] 的边线走/);
  });
  it('an arrow along the edge of a rectangle is reported; ordinary connectors and a closed polyline are not', async () => {
    const r = await along({ ...boxes, b: rect({ frame: 's', center: [30, 20], size: [8, 8] }), a: arrow({ frame: 's', from: [26, 17], to: [26, 23] }) });
    expect(r!.ok).toBe(false);
    // the 6 mm arrow's line stops at the base of its head
    expect(r!.message).toMatch(/a 有 4\.\d mm 贴着 b 的边线走/);
    expect((await along({ ...boxes }))!.ok).toBe(true);
    expect((await along({ ...boxes, b: rect({ frame: 's', center: [30, 20], size: [8, 8] }), p: polygon({ frame: 's', points: [[26, 16], [34, 16], [34, 24]] }) }))!.ok).toBe(true);
  });
  it('an open polyline on a grey dashed outline merges with it; a red arrow on it, or a line on the edge of a fill without an outline, shows', async () => {
    const box = rect({ frame: 's', center: [30, 20], size: [8, 8], fill: 'none', stroke: '#999999', dash: '1.2 0.8' });
    const r = await along({ ...boxes, b: box, p: polyline({ frame: 's', points: [[26, 26], [26, 24], [34, 24]] }) });
    expect(r!.message).toMatch(/p 有 8\.0 mm 贴着 b 的边线走/);
    expect((await along({ ...boxes, b: box, a: arrow({ frame: 's', from: [27, 24], to: [33, 24], arrow: 'both', stroke: '#e8312a' }) }))!.ok).toBe(true);
    const block = rect({ frame: 's', center: [30, 20], size: [8, 8], fill: '#7A7A7A', stroke: 'none' });
    expect((await along({ ...boxes, b: block, p: polyline({ frame: 's', points: [[26, 26], [26, 24], [34, 24]] }) }))!.ok).toBe(true);
  });
});

describe('round and elliptical nodes over a line, an arrow head into text', () => {
  const msg = async (objects: DiagramAsset['objects']) => {
    const s = await build({ size: { width: 60, height: 40, unit: 'mm' }, objects });
    return s.checks.find((c) => c.index === -2)!;
  };
  const wire = line({ from: ['2 mm', '2 mm'], to: ['22 mm', '22 mm'] });
  it('a filled ellipse or rounded node drawn over a line hides it under its text (no collision)', async () => {
    for (const shape of ['ellipse', 'round', 'rect'] as const) expect((await msg({ l: wire, n: node({ at: ['12 mm', '12 mm'], text: 'A', shape, fill: 'yellow' }) })).ok).toBe(true);
    // drawn under the line, the line still crosses the text
    expect((await msg({ n: node({ at: ['12 mm', '12 mm'], text: 'A', shape: 'ellipse', fill: 'yellow' }), l: wire })).message).toMatch(/"A"（n） 被 l 的线条穿过/);
  });
  it('an arrow whose head (not its line) runs into a title is reported', async () => {
    const title = label({ at: ['30 mm', '5 mm'], text: 'Title\nadaLN-Zero', anchor: 'middle', baseline: 'top', weight: 700 });
    expect((await msg({ t: title, l: line({ from: ['30 mm', '30 mm'], to: ['30 mm', '9.3 mm'], arrow: 'end' }) })).message).toMatch(/"adaLN-Zero"（t） 有一部分被后画的 l 盖住/);
    expect((await msg({ t: title, l: line({ from: ['30 mm', '30 mm'], to: ['30 mm', '12 mm'], arrow: 'end' }) })).ok).toBe(true);
  });
});

describe('arrows left hanging short of their target', () => {
  const at = async (objects: DiagramAsset['objects']) => {
    const s = await build({ size: { width: 60, height: 30, unit: 'mm' }, objects });
    return s.checks.find((c) => c.index === -5)!;
  };
  const box = rect({ center: ['40 mm', '15 mm'], size: ['10 mm', '6 mm'], fill: 'none', stroke: 'black', width: 0 });
  const src = rect({ center: ['5 mm', '15 mm'], size: ['6 mm', '6 mm'], fill: '#cccccc', stroke: 'none' });
  it('a line fixed at one end whose arrow stops 1 mm before a box is reported, with the gap', async () => {
    const r = await at({ s: src, b: box, l: line({ from: ['5 mm', '15 mm'], to: ['34 mm', '15 mm'], arrow: 'end' }) });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/箭头悬空：l 的箭头（终点）离 b 还差 1\.0 mm/);
  });
  it('touching, far off, at text, or floating between two objects is fine', async () => {
    expect((await at({ s: src, b: box, l: line({ from: ['5 mm', '15 mm'], to: ['35 mm', '15 mm'], arrow: 'end' }) })).ok).toBe(true);
    expect((await at({ s: src, b: box, l: line({ from: ['5 mm', '15 mm'], to: ['25 mm', '15 mm'], arrow: 'end' }) })).ok).toBe(true);
    expect((await at({ s: src, t: label({ at: ['40 mm', '15 mm'], text: 'out' }), l: line({ from: ['5 mm', '15 mm'], to: ['36 mm', '15 mm'], arrow: 'end' }) })).ok).toBe(true);
    expect((await at({ s: src, b: box, l: line({ from: ['10 mm', '15 mm'], to: ['34 mm', '15 mm'], arrow: 'end' }) })).ok).toBe(true);
  });
});

describe("fit: 'contain' images that do not fit the width at the full row height", () => {
  it('narrow to the width instead of failing, and the suggested height leaves room for labels under them', async () => {
    const cells = { a: [0, 0], b: [0, 1], c: [0, 2], d: [0, 3] } as const;
    const frames = Object.fromEntries(Object.keys(cells).map((k) => [k, frame({ cell: k, fit: 'contain', x: { range: [0, 10] }, y: { range: [0, 10], reverse: true } })]));
    const objects = Object.fromEntries(Object.keys(cells).flatMap((k) => [
      [`r${k}`, rect({ frame: k, center: [5, 5], size: [10, 10], fill: '#9ECAE1', stroke: 'none' })],
      [`t${k}`, label({ frame: k, at: [5, 11], text: 'two lines\nunder it', anchor: 'middle', baseline: 'top' })],
    ]));
    const asset = (height: number) => diagram({ label: 't', size: { width: 120, height, unit: 'mm' }, layout: { cols: [1, 1, 1, 1], rows: [1], gap: [8, 0], margin: [1, 1, 1, 1], cells }, frames, objects } as unknown as DiagramAsset);
    const c = compileDiagram(asset(66.5));
    await prepareDiagram(c);
    expect(c.errors).toEqual([]);
    const note = c.layout!.notes.find((n) => n.includes('画幅高度改为'))!;
    const H = Number(/画幅高度改为 ([\d.]+) mm/.exec(note)![1]);
    // at the suggested height the images fill their cells and the labels are still on the page
    const d = compileDiagram(asset(H));
    await prepareDiagram(d);
    expect(d.errors).toEqual([]);
    expect(d.layout!.notes.filter((n) => n.includes('空出'))).toEqual([]);
    const s = buildFigure(d);
    expect(s.checks.find((k) => k.index === -2)!.message).not.toMatch(/超出画幅/);
  });
});

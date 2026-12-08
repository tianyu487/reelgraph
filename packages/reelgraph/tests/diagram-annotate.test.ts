/**
 * Direct labels at curve ends and callouts: positions measured on the built scene against values
 * computed here (curve ends from the functions, spacing from the text heights), and the collision check.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, buildFigure, callout, compileDiagram, diagram, directLabels, frame, markFaceSourcesSet, plot, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

// a plot frame: x 0–1 over 50 mm from 10 mm, y 0–1 over 40 mm up from 50 mm
const P = { p: frame({ box: [10, 10, 50, 40], x: { range: [0, 1] }, y: { range: [0, 1] } }) };
const page = (x: number, y: number) => [10 + 50 * x, 50 - 40 * y];

async function build(objects: DiagramAsset['objects']) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 90, height: 60, unit: 'mm' }, frames: P, objects }));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
}
const textBox = (s: Awaited<ReturnType<typeof build>>, id: string, content: string) => s.texts!.find((t) => t.id === id && t.content === content)!.box;

describe('direct labels', () => {
  it('each name sits just past its curve end, centred on it, in the curve colour', async () => {
    const s = await build({
      a: plot({ frame: 'p', fn: '0.8 * x', range: [0, 1], stroke: 'blue' }),
      b: plot({ frame: 'p', fn: '0.2 + 0 * x', range: [0, 1], stroke: 'orange' }),
      ax: axes({ frame: 'p', x: {}, y: {} }),
      names: directLabels({ entries: [{ of: 'a', text: 'fast' }, { of: 'b', text: 'slow' }] }),
    });
    const [ax, ay] = page(1, 0.8);
    const fast = textBox(s, 'names', 'fast');
    // 1 mm past the end; vertically centred on the end (text boxes are the glyphs' ink, so within 0.3 mm)
    expect(fast.x0).toBeGreaterThan(ax + 1 - 0.3);
    expect(fast.x0).toBeLessThan(ax + 1 + 0.3);
    expect(Math.abs((fast.y0 + fast.y1) / 2 - ay)).toBeLessThan(0.4);
    const colours = s.items.filter((i) => i.id === 'names' && i.text).map((i) => (i.color ?? i.fill)!.toLowerCase());
    // blue for a, orange for b (Okabe–Ito)
    expect([...new Set(colours)].sort()).toEqual(['#0072b2', '#e69f00']);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });

  it('names of curves ending close together are pushed apart in order, with leaders', async () => {
    const s = await build({
      a: plot({ frame: 'p', fn: '0.52 + 0 * x', range: [0, 1] }),
      b: plot({ frame: 'p', fn: '0.5 + 0 * x', range: [0, 1] }),
      c: plot({ frame: 'p', fn: '0.48 + 0 * x', range: [0, 1] }),
      names: directLabels({ entries: [{ of: 'a', text: 'A' }, { of: 'b', text: 'B' }, { of: 'c', text: 'C' }] }),
    });
    const [A, B, C] = ['A', 'B', 'C'].map((t) => textBox(s, 'names', t));
    // order kept (A highest on the page, i.e. smallest y), no overlap
    expect(A.y1).toBeLessThanOrEqual(B.y0 + 1e-9);
    expect(B.y1).toBeLessThanOrEqual(C.y0 + 1e-9);
    // the middle one stays put (symmetric push), the others moved and got leader lines
    expect(Math.abs((B.y0 + B.y1) / 2 - page(1, 0.5)[1])).toBeLessThan(0.4);
    expect(s.items.filter((i) => i.id === 'names' && i.d && !i.text && !i.body).length).toBe(2);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });
});

describe('callouts', () => {
  it('points at its target with the arrow head 0.6 mm short of it', async () => {
    const s = await build({ note: callout({ frame: 'p', to: [0.5, 0.5], text: 'peak', dir: 'ne', length: 5 }) });
    const [tx, ty] = page(0.5, 0.5);
    const head = s.anchors['note.head'];
    const tail = s.anchors['note.tail'];
    expect(Math.hypot(head[0] - tx, head[1] - ty)).toBeCloseTo(0.6, 9);
    expect(Math.hypot(tail[0] - tx, tail[1] - ty)).toBeCloseTo(5, 9);
    // north-east: up and right
    expect(tail[0]).toBeGreaterThan(tx);
    expect(tail[1]).toBeLessThan(ty);
  });

  it('auto picks a direction where the note and arrow cross nothing drawn before', async () => {
    // a curve running up and right through the target blocks north-east and south-west
    const s = await build({
      line: plot({ frame: 'p', fn: 'x', range: [0, 1] }),
      ax: axes({ frame: 'p', x: {}, y: {} }),
      note: callout({ frame: 'p', to: [0.5, 0.5], text: 'half way' }),
    });
    const tail = s.anchors['note.tail'];
    const [tx, ty] = page(0.5, 0.5);
    // not north-east (the first choice), since the line runs there
    expect(!(tail[0] > tx + 1 && tail[1] < ty - 1)).toBe(true);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });
});

describe('superscripts and subscripts', () => {
  it('are set as ordinary characters, 0.7 × the size, raised 0.36 × or lowered 0.14 × the size', async () => {
    const { label } = await import('../src/core/diagram');
    const s = await build({ t: label({ at: ['20 mm', '30 mm'], text: 'k = 2 s⁻¹, H₂O', size: 10, anchor: 'start', baseline: 'baseline' }) });
    const runs = s.items.filter((i) => i.id === 't' && i.text).map((i) => ({ text: i.text!.content, size: i.text!.size, y: Number(/translate\([^ ]+ ([^)]+)\)/.exec(i.transform!)![1]) }));
    const pt = 25.4 / 72;
    expect(runs.map((r) => r.text)).toEqual(['k = 2 s', '−1', ', H', '2', 'O']);
    expect(runs[1].size).toBeCloseTo(7 * pt, 12);
    expect(runs[1].y).toBeCloseTo(30 - 0.36 * 10 * pt, 4);
    expect(runs[3].y).toBeCloseTo(30 + 0.14 * 10 * pt, 4);
    expect(runs[0].y).toBeCloseTo(30, 9);
    // a unit written as s^-1 in a placeholder comes out the same way
    const { scriptRuns } = await import('../src/core/diagram/build');
    expect(scriptRuns('min⁻¹')).toEqual([{ script: 'base', text: 'min' }, { script: 'sup', text: '−1' }]);
  });
});

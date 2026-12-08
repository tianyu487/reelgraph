/**
 * Schematic parts: flowchart boxes (node) and arrows (connector), timelines (events, intervals).
 * Positions are measured on the built scene and compared with values worked out here from the geometry
 * (box edges from the anchors, ellipse crossings from the ellipse equation, times from the axis scale).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildFigure, compileDiagram, connector, diagram, events, frame, intervals, markFaceSourcesSet, node, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { colourAudit } from '../src/core/diagram/audit';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function build(objects: DiagramAsset['objects'], frames: DiagramAsset['frames'] = {}) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 60, unit: 'mm' }, frames, objects }));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
}
const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe('node', () => {
  it('is sized to its text plus padding, and after/below put it the gap away', async () => {
    const s = await build({
      a: node({ at: ['20 mm', '15 mm'], text: 'Acquire' }),
      b: node({ after: 'a', gap: 7, text: 'Segment' }),
      c: node({ below: 'a', gap: 4, text: 'QC' }),
    });
    const A = s.anchors;
    const t = s.texts!.find((x) => x.id === 'a')!.box;
    // the box holds the text with the default padding [2, 1.2] mm on each side (text box is its ink, so ≥)
    expect(A['a.right'][0] - A['a.left'][0]).toBeGreaterThanOrEqual(t.x1 - t.x0 + 4 - 1e-6);
    near((A['a.left'][0] + A['a.right'][0]) / 2, 20);
    near((A['a.top'][1] + A['a.bottom'][1]) / 2, 15);
    // after: b's left edge 7 mm right of a's right edge, same centre line
    near(A['b.left'][0] - A['a.right'][0], 7);
    near(A['b.center'][1], A['a.center'][1]);
    // below: c's top 4 mm under a's bottom, same centre column
    near(A['c.top'][1] - A['a.bottom'][1], 4);
    near(A['c.center'][0], A['a.center'][0]);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });
});

describe('width is a size, not a line width', () => {
  it('a node 30 mm wide keeps a 0.5 pt outline; lineWidth sets it', async () => {
    const PT = 25.4 / 72;
    const s = await build({ a: node({ at: ['30 mm', '20 mm'], text: 'A', width: 30 }), b: node({ at: ['30 mm', '40 mm'], text: 'B', width: 30, lineWidth: 1 }) });
    near(s.anchors['a.right'][0] - s.anchors['a.left'][0], 30);
    near(s.items.find((i) => i.id === 'a' && i.d && !i.text)!.width!, 0.5 * PT);
    near(s.items.find((i) => i.id === 'b' && i.d && !i.text)!.width!, 1 * PT);
  });
});

describe('connector', () => {
  it('a straight arrow runs from outline to outline (rectangles)', async () => {
    const s = await build({
      a: node({ at: ['20 mm', '20 mm'], text: 'A', width: 10, height: 6, shape: 'rect' }),
      b: node({ at: ['60 mm', '40 mm'], text: 'B', width: 10, height: 6, shape: 'rect' }),
      e: connector({ from: 'a', to: 'b' }),
    });
    // centre line slope 20/40; it leaves a through its right side (x = 25) at y = 20 + 5 · 0.5
    near(s.anchors['e.start'][0], 25);
    near(s.anchors['e.start'][1], 22.5);
    near(s.anchors['e.end'][0], 55);
    near(s.anchors['e.end'][1], 37.5);
  });

  it('cuts an ellipse where the centre line crosses it', async () => {
    const s = await build({
      a: node({ at: ['20 mm', '20 mm'], text: 'A', width: 16, height: 8, shape: 'ellipse' }),
      b: node({ at: ['60 mm', '40 mm'], text: 'B', width: 10, height: 6, shape: 'rect' }),
      e: connector({ from: 'a', to: 'b' }),
    });
    // ellipse semi-axes 8 × 4 (width and height given, so no √2 growth); direction (40, 20)
    const t = 1 / Math.sqrt((40 * 40) / 64 + (20 * 20) / 16);
    const [x, y] = s.anchors['e.start'];
    near(x, 20 + 40 * t);
    near(y, 20 + 20 * t);
    near(((x - 20) / 8) ** 2 + ((y - 20) / 4) ** 2, 1);
  });

  it('an elbow goes out of the facing sides and turns half way', async () => {
    const s = await build({
      a: node({ at: ['20 mm', '20 mm'], text: 'A', width: 10, height: 6, shape: 'rect' }),
      b: node({ at: ['60 mm', '30 mm'], text: 'B', width: 10, height: 6, shape: 'rect' }),
      e: connector({ from: 'a', to: 'b', route: 'elbow', arrow: 'none' }),
    });
    const line = s.items.find((i) => i.id === 'e' && i.d)!.d!;
    expect(line).toBe('M25 20L40 20L40 30L55 30');
  });

  it('a corner leaves the side and enters the top or bottom', async () => {
    const s = await build({
      a: node({ at: ['20 mm', '40 mm'], text: 'A', width: 10, height: 6, shape: 'rect' }),
      b: node({ at: ['60 mm', '20 mm'], text: 'B', width: 10, height: 6, shape: 'rect' }),
      e: connector({ from: 'a', to: 'b', route: 'corner' }),
    });
    near(s.anchors['e.start'][0], 25);
    near(s.anchors['e.start'][1], 40);
    near(s.anchors['e.end'][0], 60);
    near(s.anchors['e.end'][1], 23);
  });

  it('a label on the arrow does not collide with it', async () => {
    const s = await build({
      a: node({ at: ['20 mm', '20 mm'], text: 'A' }),
      b: node({ after: 'a', gap: 20, text: 'B' }),
      e: connector({ from: 'a', to: 'b', text: 'yes' }),
    });
    const t = s.texts!.find((x) => x.id === 'e')!.box;
    // the ink, descender of y included, 0.8 mm above the line's centre
    near(t.y1, 20 - 0.8, 1e-3);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });

  it('a node id that is not a node is an error', () => {
    const c = compileDiagram(diagram({ label: 't', size: { width: 60, height: 40, unit: 'mm' }, objects: { a: node({ at: ['10 mm', '10 mm'], text: 'A' }), e: connector({ from: 'a', to: 'nope' }) } }));
    expect(c.errors.some((e) => e.startsWith('objects.e.to：'))).toBe(true);
  });
});

describe('timeline', () => {
  // weeks 0–10 over 100 mm from x = 10: 10 mm per week
  const T = { t: frame({ box: [10, 10, 100, 30], x: { range: ['0 week', '10 week'] }, y: { range: [0, 1] } }) };

  it('events sit at their times, in any time unit', async () => {
    const s = await build({ ev: events({ frame: 't', items: [{ at: '14 d', text: 'dose' }, { at: '5 week', text: 'harvest' }] }) }, T);
    // 14 d = 2 weeks → x = 30; tips on the frame's lower edge (y = 40)
    near(s.anchors['ev.e1'][0], 30);
    near(s.anchors['ev.e1'][1], 40);
    near(s.anchors['ev.e2'][0], 60);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });

  it('labels that would overlap go up a row and stay apart', async () => {
    const s = await build({ ev: events({ frame: 't', items: [{ at: '3 week', text: 'first long label' }, { at: '3.3 week', text: 'second long label' }] }) }, T);
    const [a, b] = ['first long label', 'second long label'].map((x) => s.texts!.find((r) => r.id === 'ev' && r.content === x)!.box);
    const apart = a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0;
    expect(apart).toBe(true);
    expect(s.checks.filter((k) => !k.ok)).toEqual([]);
  });

  it('intervals span their times exactly; text inside when it fits', async () => {
    const s = await build({ iv: intervals({ frame: 't', items: [{ from: '1 week', to: '7 week', text: 'treat', fill: 'blue' }] }) }, T);
    // 1 week → x 20, 7 weeks → x 80
    near(s.anchors['iv.i1'][0], 50);
    const bar = s.items.find((i) => i.id === 'iv' && i.d && !i.text)!.d!;
    expect(bar).toMatch(/^M ?20[ ,]/);
    expect(bar).toMatch(/L ?80[ ,]/);
    const t = s.texts!.find((x) => x.id === 'iv')!.box;
    expect(t.x0).toBeGreaterThan(20);
    expect(t.x1).toBeLessThan(80);
    // on the dark blue bar the text is white
    expect(s.items.filter((i) => i.id === 'iv' && i.text).every((i) => (i.color ?? i.fill)!.toLowerCase() === '#ffffff')).toBe(true);
  });

  it('a time outside the axis, or a period that ends before it starts, is an error', async () => {
    const scene = async (objects: DiagramAsset['objects']) => {
      const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 60, unit: 'mm' }, frames: T, objects }));
      expect(c.errors).toEqual([]);
      await prepareDiagram(c);
      return buildFigure(c);
    };
    const late = await scene({ ev: events({ frame: 't', items: [{ at: '12 week', text: 'late' }] }) });
    expect(late.errors.join('\n')).toMatch(/objects\.ev\.items\[0\]\.at 在时间轴的范围之外/);
    const back = await scene({ iv: intervals({ frame: 't', items: [{ from: '5 week', to: '2 week' }] }) });
    expect(back.errors.join('\n')).toMatch(/to 要晚于 from/);
  });

  it('text on a bar is judged against the bar, not the page', async () => {
    const s = await build({ iv: intervals({ frame: 't', items: [{ from: '1 week', to: '7 week', text: 'treat', fill: 'blue' }] }) }, T);
    // white on #0072B2: 5.0:1, no note (on the white page it would be 1:1)
    expect(colourAudit(s, { iv: 'intervals' })).toEqual([]);
    const pale = await build({ iv: intervals({ frame: 't', items: [{ from: '1 week', to: '7 week', text: 'treat', fill: 'yellow' }], color: '#FFFFFF' }) }, T);
    const notes = colourAudit(pale, { iv: 'intervals' });
    expect(notes.length).toBe(1);
    expect(notes[0]).toContain('底色 #f0e442');
  });
});

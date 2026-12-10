/**
 * Grid layout: data areas line up and share the space by their weights, whatever the tick labels,
 * titles and panel letters around them; nothing of one cell reaches into another or off the page.
 * Positions are checked against the measured drawing, not against the layout's own numbers.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, buildFigure, compileDiagram, diagram, frame, image, imageFrame, markFaceSourcesSet, panelLabels, picture, plot, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { layoutBoxes } from '../src/core/diagram/layout';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function figure(asset: Partial<DiagramAsset> & Pick<DiagramAsset, 'objects'>) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 80, unit: 'mm' }, ...asset }));
  if (!c.errors.length) await prepareDiagram(c);
  return { c, scene: c.errors.length ? null : buildFigure(c) };
}
const box = (c: { asset: DiagramAsset }, f: string) => {
  const b = (c.asset.frames![f] as { box: [number, number, number, number] }).box;
  return { x0: b[0], y0: b[1], x1: b[0] + b[2], y1: b[1] + b[3] };
};

describe('grid layout', () => {
  it('places data areas by weight after the margins each column and row needs', () => {
    const b = layoutBoxes({ width: 100, height: 60 }, { cols: [2, 1], rows: [1], gap: [4, 0], margin: [1, 1, 1, 1], cells: { a: [0, 0], b: [0, 1] } }, {
      a: { l: 10, t: 3, r: 0, b: 8 },
      b: { l: 6, t: 1, r: 2, b: 5 },
    });
    // width left for data: 100 − 2 (page) − 4 (gap) − 10 − 6 − 2 = 76 → 2 : 1
    expect(b.a.x0).toBeCloseTo(11, 12);
    expect(b.a.x1 - b.a.x0).toBeCloseTo((76 * 2) / 3, 12);
    expect(b.b.x0).toBeCloseTo(11 + (76 * 2) / 3 + 4 + 6, 12);
    expect(b.b.x1).toBeCloseTo(100 - 1 - 2, 12);
    // one row: its top margin is the larger (3), bottom the larger (8)
    expect([b.a.y0, b.b.y0, b.a.y1, b.b.y1]).toEqual([4, 4, 51, 51]);
    expect(() => layoutBoxes({ width: 20, height: 60 }, { cols: [1, 1], cells: { a: [0, 0], b: [0, 1] } }, { a: { l: 10, t: 0, r: 0, b: 0 }, b: { l: 10, t: 0, r: 0, b: 0 } })).toThrow(/宽度不够/);
    expect(() => layoutBoxes({ width: 100, height: 60 }, { cols: [1], cells: { a: [0, 0], b: [0, 0] } }, {})).toThrow(/占了同一个格子/);
  });

  it('a 2 × 2 figure with different tick labels: axes boxes aligned and equal, nothing overlapping', async () => {
    const { c, scene } = await figure({
      layout: { cols: [1, 1], rows: [1, 1], gap: [5, 5], cells: { a: [0, 0], b: [0, 1], c: [1, 0], d: [1, 1] } },
      frames: {
        a: frame({ cell: 'a', x: { range: [0, 1] }, y: { range: [0, 1] } }),
        b: frame({ cell: 'b', x: { range: [0, 1] }, y: { range: [0, 25000] } }),
        c: frame({ cell: 'c', x: { range: ['0 s', '100 s'] }, y: { range: [0, 1] } }),
        d: frame({ cell: 'd', x: { range: [0, 1] }, y: { range: ['-300 V', '300 V'] } }),
      },
      objects: {
        axA: axes({ frame: 'a', y: { title: 'Signal' } }),
        axB: axes({ frame: 'b', y: { title: 'Counts' } }),
        axC: axes({ frame: 'c', x: { unit: 's', title: 'Time (s)' } }),
        axD: axes({ frame: 'd', x: { title: 'x' }, y: { unit: 'V', title: 'Voltage (V)' } }),
        ca: plot({ frame: 'a', fn: 'x^2', range: [0, 1] }),
        letters: panelLabels({ of: ['axA', 'axB', 'axC', 'axD'] }),
      },
    });
    expect(c.errors).toEqual([]);
    expect(c.layout!.done).toBe(true);
    const [A, B, C, D] = ['a', 'b', 'c', 'd'].map((f) => box(c, f));
    // columns share left and right edges, rows top and bottom
    expect(A.x0).toBeCloseTo(C.x0, 9);
    expect(A.x1).toBeCloseTo(C.x1, 9);
    expect(B.x0).toBeCloseTo(D.x0, 9);
    expect(A.y0).toBeCloseTo(B.y0, 9);
    expect(C.y1).toBeCloseTo(D.y1, 9);
    // equal weights: equal data areas
    expect(A.x1 - A.x0).toBeCloseTo(B.x1 - B.x0, 9);
    expect(A.y1 - A.y0).toBeCloseTo(C.y1 - C.y0, 9);
    // measured: what each panel draws stays in its own column and row, with the gap between, and on the page
    const reach = (ids: string[]) => {
      const bs = ids.map((id) => scene!.boxes[id]);
      return { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) };
    };
    const left = reach(['axA', 'axC', 'ca']);
    const right = reach(['axB', 'axD']);
    expect(right.x0 - left.x1).toBeGreaterThanOrEqual(5 - 1e-6);
    const letters = (scene!.texts ?? []).filter((t) => t.id === 'letters');
    expect(letters.map((t) => t.content)).toEqual(['a', 'b', 'c', 'd']);
    for (const t of letters) {
      expect(t.box.x0).toBeGreaterThanOrEqual(1 - 1e-6);
      expect(t.box.y0).toBeGreaterThanOrEqual(1 - 1e-6);
    }
    const all = reach(Object.keys(scene!.boxes));
    expect(all.x0).toBeGreaterThanOrEqual(1 - 1e-6);
    expect(all.x1).toBeLessThanOrEqual(119 + 1e-6);
    expect(all.y1).toBeLessThanOrEqual(79 + 1e-6);
    // the letters of the lower row sit below everything of the upper row
    const upper = reach(['axA', 'axB']);
    expect(Math.min(...letters.slice(2).map((t) => t.box.y0))).toBeGreaterThanOrEqual(upper.y1 - 1e-6);
    // axis titles line up: 'Signal' (a) and the untitled c share nothing, but b's 'Counts' (wide numbers)
    // and d's 'Voltage (V)' sit at one distance from their (aligned) boxes; c's and d's x titles share a row
    const an = scene!.anchors;
    expect(an['axB.leftTitle'][0]).toBeCloseTo(an['axD.leftTitle'][0], 9);
    expect(an['axC.bottomTitle'][1]).toBeCloseTo(an['axD.bottomTitle'][1], 9);
    // the wider tick numbers of b decide: d's title moved out to b's distance, not the other way
    expect(B.x0 - an['axB.leftTitle'][0]).toBeGreaterThan(D.x0 - an['axD.leftTitle'][0] - 1e-9);
    // and the collision check is satisfied
    expect(scene!.checks.filter((k) => !k.ok)).toEqual([]);
  });

  it('a spanning cell runs from the first column to the last, edge to edge with the columns', async () => {
    const { c } = await figure({
      layout: { cols: [1, 1], rows: [1, 1], cells: { top: [0, 0, 1, 2], l: [1, 0], r: [1, 1] } },
      frames: {
        top: frame({ cell: 'top', x: { range: [0, 1] }, y: { range: [0, 1] } }),
        l: frame({ cell: 'l', x: { range: [0, 1] }, y: { range: [0, 1000] } }),
        r: frame({ cell: 'r', x: { range: [0, 1] }, y: { range: [0, 1] } }),
      },
      objects: { t: axes({ frame: 'top', x: {}, y: {} }), a: axes({ frame: 'l', x: {}, y: {} }), b: axes({ frame: 'r', x: {}, y: {} }) },
    });
    expect(c.errors).toEqual([]);
    const [T, L, R] = ['top', 'l', 'r'].map((f) => box(c, f));
    expect(T.x0).toBeCloseTo(L.x0, 9);
    expect(T.x1).toBeCloseTo(R.x1, 9);
  });

  it('images keep their proportions in a cell; frames with cell need a layout', async () => {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'images');
    const pic = image(`data:image/png;base64,${fs.readFileSync(path.join(dir, 'rgb.png')).toString('base64')}`);
    const { c } = await figure({
      images: { pic },
      layout: { cols: [1, 1], cells: { im: [0, 0], p: [0, 1] } },
      frames: { im: imageFrame(pic, { cell: 'im' }), p: frame({ cell: 'p', x: { range: [0, 1] }, y: { range: [0, 1] } }) },
      objects: { photo: picture({ frame: 'im', image: 'pic' }), ax: axes({ frame: 'p', x: {}, y: {} }) },
    });
    expect(c.errors).toEqual([]);
    const I = box(c, 'im');
    // 64 × 48 pixels: 4 : 3
    expect((I.x1 - I.x0) / (I.y1 - I.y0)).toBeCloseTo(64 / 48, 9);
    const bad = compileDiagram(diagram({ label: 't', size: { width: 50, height: 50, unit: 'mm' }, frames: { p: frame({ cell: 'p', x: { range: [0, 1] }, y: { range: [0, 1] } }) }, objects: {} }));
    expect(bad.errors.join('\n')).toMatch(/写了 cell，图示里要有 layout/);
    const missing = compileDiagram(diagram({ label: 't', size: { width: 50, height: 50, unit: 'mm' }, layout: { cells: { a: [0, 0] } }, frames: { p: frame({ cell: 'q', x: { range: [0, 1] }, y: { range: [0, 1] } }) }, objects: {} }));
    expect(missing.errors.join('\n')).toMatch(/没有名为 q 的格子/);
  });
});

describe('inset frames in the layout (GAPS B4)', () => {
  it("an inset's axes outside its parent's box are measured: rotated top labels and a title stay on the page and in their cell", async () => {
    const cats = ['0', '2', '1', '0.5', '0.25', '0.125', '0.063'];
    const { c, scene } = await figure({
      size: { width: 120, height: 90, unit: 'mm' },
      layout: { cols: [1, 1], rows: [1, 1], gap: [8, 8], cells: { a: [0, 0, 1, 2], b: [1, 0], d: [1, 1] } },
      frames: {
        a: frame({ cell: 'a', x: { range: [0, 1] }, y: { range: [0, 1] } }),
        lanes: frame({ inset: { in: 'a', box: [0, 0, 1, 1] }, x: { range: [0.5, 7.5] }, y: { range: [0, 1] } }),
        b: frame({ cell: 'b', x: { range: [0, 1] }, y: { range: [0, 1] } }),
        d: frame({ cell: 'd', x: { range: [0, 1] }, y: { range: [0, 1] } }),
      },
      objects: {
        top: axes({ frame: 'lanes', x: { side: 'top', categories: cats, rotate: 90, title: 'Dose (µM)' }, y: { hidden: true }, box: false } as never),
        ab: axes({ frame: 'b', x: { ticks: 0.5 }, y: { ticks: 0.5 } }),
        ad: axes({ frame: 'd', x: { ticks: 0.5 }, y: { ticks: 0.5 } }),
      },
    });
    expect(c.errors).toEqual([]);
    expect(scene!.errors).toEqual([]);
    // every text of the inset's axes is on the page
    for (const t of scene!.texts!.filter((q) => q.id === 'top')) {
      expect(t.box.y0).toBeGreaterThanOrEqual(-1e-9);
      expect(t.box.x0).toBeGreaterThanOrEqual(-1e-9);
    }
    // and the cell below starts below everything the inset draws
    const bottomOfTop = Math.max(...scene!.texts!.filter((q) => q.id === 'top').map((q) => q.box.y1));
    expect(box(c, 'b').y0).toBeGreaterThan(bottomOfTop);
  });
});

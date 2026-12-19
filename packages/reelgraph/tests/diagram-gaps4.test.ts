/**
 * Gaps left after the third retest: obstacle-avoiding connectors (route.ts), grids, hull anchors, key columns.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  arrange, buildFigure, compileDiagram, connector, diagram, frame, hull, key, markFaceSourcesSet, node, prepareDiagram, setFaceSources,
  type DiagramAsset,
} from '../src/core/diagram';
import { PT } from '../src/core/diagram/build';
import { orthogonalRoute, portsOf, type RBox } from '../src/core/diagram/route';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 120, height: 70, unit: 'mm' } as const;
const S = { s: frame({ box: [0, 0, 120, 70], x: { range: [0, 120] }, y: { range: [0, 70], reverse: true } }) };
const compile = (a: Partial<DiagramAsset>) => compileDiagram(diagram({ label: 't', size, frames: S, ...a } as DiagramAsset));
const build = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return s;
};
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);
const HW = (0.5 * PT) / 2;
const errs = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildFigure(c).errors.join('\n');
};
/** The polyline points of an object's shaft (its unfilled path). */
const shaft = (s: Awaited<ReturnType<typeof build>>, id: string) => s.paths[id].flat();
const crossesBox = (pts: [number, number][], b: RBox) =>
  pts.slice(1).some((q, k) => {
    const p = pts[k];
    const e = 1e-9;
    if (Math.abs(p[1] - q[1]) < e) return p[1] > b.y0 + e && p[1] < b.y1 - e && Math.max(p[0], q[0]) > b.x0 + e && Math.min(p[0], q[0]) < b.x1 - e;
    return p[0] > b.x0 + e && p[0] < b.x1 - e && Math.max(p[1], q[1]) > b.y0 + e && Math.min(p[1], q[1]) < b.y1 - e;
  });

describe('orthogonalRoute', () => {
  const A = { x0: 5, y0: 31, x1: 19, y1: 39 };
  const W = { x0: 40, y0: 15, x1: 50, y1: 55 };
  const B = { x0: 93, y0: 31, x1: 107, y1: 39 };
  it('goes round a wall with the fewest bends, margin off it', () => {
    const r = orthogonalRoute(portsOf(A), portsOf(B), [A, W, B], 2, 6)!;
    // over the wall: up from A's top, along y = 15 − 2, down into B's top (two bends; four going round the side)
    expect(r).toEqual([[12, 31], [12, 13], [100, 13], [100, 31]]);
    // clear of the wall by the margin, and of the ends' own boxes (it leaves through their margins)
    expect(crossesBox(r, { x0: W.x0 - 2, y0: W.y0 - 2, x1: W.x1 + 2, y1: W.y1 + 2 })).toBe(false);
    for (const b of [A, B]) expect(crossesBox(r, b)).toBe(false);
  });
  it('takes the straight way when nothing is in it', () => {
    expect(orthogonalRoute(portsOf(A), portsOf(B), [A, B], 2, 6)).toEqual([[19, 35], [93, 35]]);
  });
  it('keeps to a lane of its own beside an earlier route', () => {
    const r = orthogonalRoute(portsOf(A), portsOf(B), [A, W, B], 2, 6, [[12, 13, 100, 13]])!;
    expect(r.some(([, y], k) => k > 0 && k < r.length - 1 && Math.abs(y - 13) < 1)).toBe(false);
  });
  it('gives up when the end is walled in', () => {
    const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
    const ring = [box(60, 20, 120, 25), box(60, 45, 120, 50), box(60, 20, 65, 50), box(115, 20, 120, 50)];
    expect(orthogonalRoute(portsOf(A), portsOf(B), [A, B, ...ring], 2, 6)).toBeNull();
  });
});

describe("connector route: 'auto'", () => {
  it('avoids the boxes drawn before it and the lanes of earlier connectors', async () => {
    const s = await build({ objects: {
      a: node({ frame: 's', at: [12, 35], text: 'In', width: 14, height: 8 }),
      w: node({ frame: 's', at: [45, 35], text: 'W', width: 10, height: 40 }),
      m: node({ frame: 's', at: [70, 20], text: 'M', width: 12, height: 8 }),
      b: node({ frame: 's', at: [100, 35], text: 'Out', width: 14, height: 8 }),
      c1: connector({ frame: 's', from: 'a', to: 'b', route: 'auto' } as never),
      c2: connector({ frame: 's', from: 'a.bottom', to: 'm', route: 'auto' } as never),
    } });
    for (const id of ['c1', 'c2']) for (const k of ['w', 'm']) if (!(id === 'c2' && k === 'm')) expect(crossesBox(shaft(s, id), s.boxes[k])).toBe(false);
    // c2 runs along no leg of c1
    const legs = (p: [number, number][]) => p.slice(1).map((q, k) => [p[k], q] as const);
    for (const [p, q] of legs(shaft(s, 'c2')))
      for (const [u, w] of legs(shaft(s, 'c1'))) {
        const sameRow = Math.abs(p[1] - q[1]) < 1e-9 && Math.abs(u[1] - w[1]) < 1e-9 && Math.abs(p[1] - u[1]) < 1;
        const overlap = Math.min(Math.max(p[0], q[0]), Math.max(u[0], w[0])) - Math.max(Math.min(p[0], q[0]), Math.min(u[0], w[0]));
        expect(sameRow && overlap > 1e-6).toBe(false);
      }
  });
  it('is refused with a margin and another route, and says when it finds no way', async () => {
    expect(await errs({ objects: { a: node({ frame: 's', at: [12, 35], text: 'a' }), b: node({ frame: 's', at: [60, 35], text: 'b' }), c: connector({ frame: 's', from: 'a', to: 'b', margin: 3 } as never) } })).toMatch("margin 只和 route: 'auto'");
  });
});

describe('grids', () => {
  it('size columns and rows from their items and centre the grid on at', async () => {
    const s = await build({ objects: {
      g1: node({ frame: 's', text: 'a', width: 10, height: 6 } as never),
      g2: node({ frame: 's', text: 'b', width: 30, height: 6 } as never),
      g3: node({ frame: 's', text: 'c', width: 8, height: 10 } as never),
      g4: node({ frame: 's', text: 'd', width: 12, height: 6 } as never),
      gr: arrange({ frame: 's', items: ['g1', 'g2', 'g3', 'g4'], cols: 2, at: [60, 35], gap: [3, 2] } as never),
    } });
    // drawn boxes are the sizes plus the line: columns 10 + 2h and 30 + 2h wide, rows 6 + 2h and 10 + 2h tall
    const h = 2 * HW;
    const W = 10 + h + 3 + 30 + h;
    const H = 6 + h + 2 + 10 + h;
    const cx = (b: { x0: number; x1: number }) => (b.x0 + b.x1) / 2;
    const cy = (b: { y0: number; y1: number }) => (b.y0 + b.y1) / 2;
    close(cx(s.boxes.g1), 60 - W / 2 + (10 + h) / 2, 1e-6);
    close(cx(s.boxes.g3), cx(s.boxes.g1), 1e-6);
    close(cx(s.boxes.g2), 60 - W / 2 + 10 + h + 3 + (30 + h) / 2, 1e-6);
    close(cy(s.boxes.g1), 35 - H / 2 + (6 + h) / 2, 1e-6);
    close(cy(s.boxes.g4), 35 - H / 2 + 6 + h + 2 + (10 + h) / 2, 1e-6);
    close(cx(s.boxes.gr), 60, 1e-6);
    close(cy(s.boxes.gr), 35, 1e-6);
  });
  it('refuse items placed otherwise', async () => {
    expect(await errs({ objects: { a: node({ frame: 's', at: [10, 10], text: 'a' }), b: node({ frame: 's', text: 'b' } as never), g: arrange({ frame: 's', items: ['a', 'b'], cols: 2, at: [50, 30] } as never) } })).toMatch('由网格 g 摆放');
  });
});

describe('hull anchors and keys', () => {
  it('a hull has anchors on its outline, and connectors end there', async () => {
    const s = await build({ objects: {
      h: hull({ frame: 's', points: [[20, 30], [30, 30], [25, 40]], padding: 2 }),
      n: node({ frame: 's', at: [70, 35], text: 'n', width: 10, height: 6 }),
      c: connector({ frame: 's', from: 'h', to: 'n' }),
    } });
    const P = s.paths.h[0];
    const onOutline = (q: [number, number]) =>
      P.slice(1).some((b, k) => {
        const a = P[k];
        const cross = (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const t = ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / (len * len);
        return Math.abs(cross / len) < 1e-6 && t >= -1e-9 && t <= 1 + 1e-9;
      });
    for (const k of ['left', 'right', 'top', 'bottom', 'topLeft', 'bottomRight']) expect(onOutline(s.anchors[`h.${k}`])).toBe(true);
    expect(onOutline(shaft(s, 'c')[0])).toBe(true);
  });
  it('a key spreads its entries over columns and dashes a swatch', async () => {
    const s = await build({ objects: { k: key({ frame: 's', at: [10, 10], columns: 2, entries: [{ swatch: 'box', fill: 'blue', text: 'a' }, { swatch: 'box', fill: '#dddddd', dash: true, text: 'frozen' }, { swatch: 'arrow', text: 'flow' }] } as never) } });
    const t = (s.texts ?? []).filter((x) => x.id === 'k');
    // the names start at one x (their ink differs by the letters' side bearings, about a thousandth of a mm here)
    close(t[0].box.x0, t[1].box.x0, 0.005);
    // the second column starts 4 mm after the first column's widest entry
    expect(t[2].box.x0).toBeGreaterThan(Math.max(t[0].box.x1, t[1].box.x1) + 4);
    close(t[2].box.y0, t[0].box.y0, 0.005); // the same row (ink tops differ by the letters' heights)
    expect(s.items.some((i) => i.id === 'k' && i.dash === '1.2 0.9')).toBe(true);
  });
});

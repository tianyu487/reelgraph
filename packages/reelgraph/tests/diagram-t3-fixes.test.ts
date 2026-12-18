/**
 * Fixes from the third blind retest of the 20 conference main figures (t3 builders' bug reports).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  arrange, brace, buildFigure, circle, compileDiagram, connector, diagram, expand, frame, graph, group, hull, key, label, markFaceSourcesSet,
  matrix, molecule, node, panel, prepareDiagram, rect, scatter, setFaceSources, sparkline, type DiagramAsset,
} from '../src/core/diagram';
import { PT } from '../src/core/diagram/build';
import { segmentHitsBox } from '../src/core/diagram/audit';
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
const errs = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildFigure(c).errors.join('\n');
};
const HW = (0.5 * PT) / 2;

describe('connectors', () => {
  it('a route of no length is an error', async () => {
    expect(await errs({ objects: { a: node({ frame: 's', at: [20, 20], text: 'a', width: 10, height: 6 }), c: connector({ frame: 's', from: 'a.right', to: 'a.right' }) } })).toMatch('连线长度为零');
  });
  it('an elbow from a side anchor leaves along that side and turns at via', async () => {
    const s = await build({ objects: {
      a: node({ frame: 's', at: [10, 40], text: 'A', width: 8, height: 6 }), b: node({ frame: 's', at: [40, 10], text: 'B', width: 8, height: 6 }),
      c: connector({ frame: 's', from: 'a.right', to: 'b.left', route: 'elbow', via: 0.7 } as never),
    } });
    const shaft = s.items.filter((i) => i.id === 'c' && i.fill === 'none').map((i) => i.d).join('');
    // 14 + 0.7 × (36 − 14) = 29.4; the shaft stops at the head's base, 1.6 mm before x = 36
    expect(shaft).toBe('M14 40L29.4 40L29.4 10L34.4 10');
  });
  it('an arrow head is as transparent as its line', async () => {
    const s = await build({ objects: { a: node({ frame: 's', at: [10, 40], text: 'A', width: 8, height: 6 }), b: node({ frame: 's', at: [60, 40], text: 'B', width: 8, height: 6 }), c: connector({ frame: 's', from: 'a', to: 'b', opacity: 0 } as never) } });
    expect(s.items.filter((i) => i.id === 'c').every((i) => i.opacity === 0)).toBe(true);
  });
  it('moves text asked below a curve until it is clear of it', async () => {
    expect(await errs({ objects: { a: node({ frame: 's', at: [10, 40], text: 'A', width: 8, height: 6 }), b: node({ frame: 's', at: [60, 20], text: 'B', width: 8, height: 6 }), c: connector({ frame: 's', from: 'a', to: 'b', route: 'curve', text: 'go', textSide: 'below' } as never) } })).toBe('');
  });
  it("route: 'over' in a panel ignores boxes outside that panel", async () => {
    const F = { s: S.s, p: frame({ box: [0, 40, 120, 30], x: { range: [0, 120] }, y: { range: [0, 30], reverse: true } }) };
    const s = await build({ frames: F, objects: {
      far: node({ frame: 's', at: [60, 30], text: 'far', width: 60, height: 6 }),
      a: node({ frame: 'p', at: [20, 20], text: 'a', width: 10, height: 6 }), b: node({ frame: 'p', at: [100, 20], text: 'b', width: 10, height: 6 }),
      c: connector({ frame: 'p', from: 'a', to: 'b', route: 'over' } as never),
    } });
    // the run stays 3 mm above the two boxes (page y 40 + 17 − 3 = 54), not above `far` at page y 27
    expect(Math.min(...s.paths.c.flat().map((p) => p[1]))).toBeCloseTo(54, 6);
  });
});

describe('shapes and placement', () => {
  it('a rectangle turned by a bare number asks for the unit', async () => {
    expect(await errs({ objects: { r: rect({ frame: 's', center: [20, 20], size: [10, 6], rotate: 45 } as never) } })).toMatch("'45 deg'");
  });
  it('a column of tokens skips with ⋮, a row with ⋯', async () => {
    const col = await build({ objects: { t: { type: 'tokens', frame: 's', at: [20, 10], dir: 'column', items: ['a', 'b', 'c'], ellipsis: 1 } as never } });
    const row = await build({ objects: { t: { type: 'tokens', frame: 's', at: [20, 10], items: ['a', 'b', 'c'], ellipsis: 1 } as never } });
    const glyph = (s: typeof col) => (s.texts ?? []).filter((t) => t.id === 't').map((t) => t.content).join('');
    expect(glyph(col)).toContain('⋮');
    expect(glyph(row)).toContain('⋯');
  });
  it('nodes chain after a rectangle or panel', async () => {
    const s = await build({ objects: { r: rect({ frame: 's', center: [20, 20], size: [10, 6] }), n: node({ frame: 's', after: 'r', gap: 4, text: 'n', width: 8, height: 6 } as never) } });
    // r's right edge at 25 (anchors are on the outline's centre line), then 4 mm
    close(s.boxes.n.x0, 29 - HW, 1e-6);
  });
  it('arranged labels and matrices need no `at` in the types', () => {
    const l = label({ text: '$W$ =' });
    const m = matrix({ values: [[1]], colors: { 1: '#eeeeee' }, cell: 3 });
    expect(l.at).toBeUndefined();
    expect(m.at).toBeUndefined();
  });
});

describe('expand', () => {
  it('uses the outer tangents when the facing corners would cross a box', async () => {
    // the detail panel overlaps the region's x range and lies below and to the right: facing corners would cut it
    const s = await build({ objects: {
      roi: rect({ frame: 's', center: [40, 15], size: [10, 6], fill: 'none' }),
      z: rect({ frame: 's', center: [60, 45], size: [40, 30], fill: 'none' }),
      e: expand({ frame: 's', from: 'roi', to: 'z' }),
    } });
    const inner = (b: { x0: number; y0: number; x1: number; y1: number }) => ({ x0: b.x0 + 1e-6, y0: b.y0 + 1e-6, x1: b.x1 - 1e-6, y1: b.y1 - 1e-6 });
    const segs = s.items.filter((i) => i.id === 'e').map((i) => i.d!.match(/-?[\d.]+/g)!.map(Number));
    expect(segs).toHaveLength(2);
    for (const [x0, y0, x1, y1] of segs) for (const b of [s.boxes.roi, s.boxes.z]) expect(segmentHitsBox([x0, y0, x1, y1], inner(b))).toBe(false);
  });
  it('is tangent to a round detail', async () => {
    const s = await build({ objects: {
      roi: rect({ frame: 's', center: [20, 20], size: [6, 6], fill: 'none' }),
      z: circle({ frame: 's', center: [70, 35], r: 15, fill: 'none' }),
      e: expand({ frame: 's', from: 'roi', to: 'z' }),
    } });
    for (const i of s.items.filter((it) => it.id === 'e')) {
      const [, , x1, y1] = i.d!.match(/-?[\d.]+/g)!.map(Number);
      // on the circle's outline (96-gon vertices: within 15 × (1 − cos(π/96)) of it) and its radius at right angles
      close(Math.hypot(x1 - 70, y1 - 35), 15, 0.01);
    }
  });
});

describe('panel letters', () => {
  it('name schematic panels', async () => {
    const s = await build({ objects: {
      p: panel({ frame: 's', at: [10, 12], width: 40, height: 30, title: 'Stage' }),
      pl: { type: 'panelLabels', of: ['p'] } as never,
    } });
    const t = (s.texts ?? []).find((x) => x.id === 'pl')!;
    expect(t.box.y1).toBeLessThanOrEqual(12);
    close(t.box.x0, 10, 0.5);
  });
  it('with titles, in a grid layout, leave the rows their room', async () => {
    const c = compileDiagram(diagram({ label: 't', size: { width: 140, height: 87, unit: 'mm' },
      layout: { cols: [1, 1], rows: [1, 1], gap: [6, 6], cells: { a: [0, 0], c: [0, 1], b: [1, 0, 1, 2] } },
      frames: { a: frame({ cell: 'a', x: { range: [0, 60] }, y: { range: [0, 30] } }), b: frame({ cell: 'b', x: { range: [0, 60] }, y: { range: [0, 30] } }), c: frame({ cell: 'c', x: { range: [0, 60] }, y: { range: [0, 30] } }) },
      objects: { pl: { type: 'panelLabels', of: ['a', 'b', 'c'], format: '(a)', titles: ['Alpha', 'Beta', 'Gamma'] } as never },
    } as never));
    await prepareDiagram(c);
    expect(c.errors).toEqual([]);
  });
});

describe('facets', () => {
  it('leave an object out of one group with null', async () => {
    const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 40, unit: 'mm' },
      layout: { cols: [1, 1], cells: { l: [0, 0], r: [0, 1] } },
      facets: { k: { groups: ['g1', 'g2'], cells: ['l', 'r'], frame: { x: { range: [0, 50] }, y: { range: [0, 30], reverse: true } },
        objects: { a: node({ at: [10, 15], text: 'a' }), b: node({ at: [40, 15], text: 'b' }), e: connector({ from: '[[@a]]', to: '[[@b]]' }) },
        over: { objects: { e: { g2: null } } } } },
    } as never));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const s = buildFigure(c);
    expect(s.items.some((i) => i.id === 'e·g1')).toBe(true);
    expect(s.items.some((i) => i.id === 'e·g2')).toBe(false);
  });
});

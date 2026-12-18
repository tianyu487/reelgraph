/**
 * Main-figure parts: panels, zoom lines, keys, scatter clouds, graphs, molecules, hulls, colormapped matrices,
 * arrangements placed as a whole, and the smaller options (anchors, padding, loop size, corner shift, forced fans).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  arrange, brace, buildFigure, circle, compileDiagram, connector, diagram, expand, frame, graph, group, hull, key, label, markFaceSourcesSet,
  matrix, molecule, node, panel, prepareDiagram, rect, scatter, setFaceSources, sparkline, type DiagramAsset,
} from '../src/core/diagram';
import { PT } from '../src/core/diagram/build';
import { offPage } from '../src/core/diagram/audit';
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
const drawErrors = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildFigure(c).errors.join('\n');
};
const A = (s: Awaited<ReturnType<typeof build>>, k: string) => s.anchors[k];
const pathPoints = (s: Awaited<ReturnType<typeof build>>, id: string) => {
  const d = s.items.find((i) => i.id === id && i.d && !i.text && i.fill === 'none')!.d!;
  const pts: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (const m of d.matchAll(/([MLHV])([^MLHVZ]*)/g)) {
    const v = m[2].trim().split(/[\s,]+/).map(Number);
    if (m[1] === 'H') x = v[0];
    else if (m[1] === 'V') y = v[0];
    else [x, y] = v;
    pts.push([x, y]);
  }
  return pts;
};
/** Half the default 0.5 pt line: object boxes reach the outer edge of their outlines. */
const HW = (0.5 * PT) / 2;
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe('panel', () => {
  it('is its size, with body anchors below the title bar', async () => {
    const s = await build({ objects: { p: panel({ frame: 's', at: [2, 2], width: 54, height: 40, title: '<b>Stage 1</b>', headerFill: '#DCE6F2' }) } });
    expect(s.boxes.p).toEqual({ x0: 2, y0: 2, x1: 56, y1: 42 });
    expect(offPage(s)).toEqual([]);
    close(A(s, 'p.bodyTopLeft')[0], 4);
    expect(A(s, 'p.bodyTopLeft')[1]).toBeGreaterThan(6);
    close(A(s, 'p.bodyBottom')[1], 40);
  });
});

describe('expand', () => {
  it('joins the facing corners: a box on the right is reached from the right edge', async () => {
    const s = await build({ objects: {
      roi: rect({ frame: 's', center: [20, 30], size: [8, 6], fill: 'none' }),
      z: rect({ frame: 's', center: [80, 30], size: [30, 20], fill: 'none' }),
      e: expand({ frame: 's', from: 'roi', to: 'z' }),
    } });
    const ls = s.items.filter((i) => i.id === 'e');
    expect(ls).toHaveLength(2);
    // from the outer corners of the outlines (the corners one sees)
    const h = Math.round(HW * 1e4) / 1e4;
    expect(ls[0].d).toBe(`M${24 + h} ${27 - h}L${65 - h} ${20 - h}`);
    expect(ls[1].d).toBe(`M${24 + h} ${33 + h}L${65 - h} ${40 + h}`);
    expect(ls[0].stroke).toBe('#8C8C8C');
  });
  it('goes top to bottom for a panel below', async () => {
    const s = await build({ objects: {
      roi: rect({ frame: 's', center: [20, 10], size: [8, 6], fill: 'none' }),
      z: rect({ frame: 's', center: [25, 50], size: [30, 20], fill: 'none' }),
      e: expand({ frame: 's', from: 'roi', to: 'z' }),
    } });
    const ls = s.items.filter((i) => i.id === 'e');
    const h = Math.round(HW * 1e4) / 1e4;
    expect(ls[0].d).toBe(`M${16 - h} ${13 + h}L${10 - h} ${40 - h}`);
    expect(ls[1].d).toBe(`M${24 + h} ${13 + h}L${40 + h} ${40 - h}`);
  });
  it('names an object that is not there', async () => {
    expect(await drawErrors({ objects: { e: expand({ frame: 's', from: 'roi', to: 'z' }) } })).toMatch('没有叫 roi 的对象');
  });
});

describe('key, scatter, graph, molecule, hull', () => {
  it('lines key names up at one x', async () => {
    const s = await build({ objects: { k: key({ frame: 's', at: [10, 10], entries: [{ swatch: 'box', fill: 'blue', text: 'a' }, { swatch: 'arrow', text: 'b' }, { swatch: 'dash', text: 'c' }] }) } });
    const xs = (s.texts ?? []).filter((t) => t.id === 'k').map((t) => t.box.x0);
    expect(xs).toHaveLength(3);
    for (const x of xs) close(x, xs[0], 0.3);
  });
  it('puts scatter markers on their points, with anchors', async () => {
    const s = await build({ objects: { c: scatter({ frame: 's', points: [[10, 10], [20, 15]], size: 0.6 }) } });
    expect(A(s, 'c.p1')).toEqual([20, 15]);
    close(s.boxes.c.x0, 9.4);
  });
  it('cuts graph edges at the node circles', async () => {
    const s = await build({ objects: { g: graph({ frame: 's', nodes: { a: [10, 10], b: [30, 10] }, edges: [['a', 'b']], r: 2 }) } });
    expect(A(s, 'g.b')).toEqual([30, 10]);
    expect(s.items.find((i) => i.id === 'g' && i.d?.startsWith('M12'))!.d).toBe('M12 10L28 10');
  });
  it('colours atoms by element and draws a double bond as two lines', async () => {
    const s = await build({ objects: { m: molecule({ frame: 's', atoms: { C: { at: [10, 10], el: 'C' }, O: { at: [20, 10], el: 'O' } }, bonds: [['C', 'O', 2]] }) } });
    const bonds = s.items.filter((i) => i.id === 'm' && i.fill === 'none');
    expect(bonds).toHaveLength(2);
    expect(s.items.some((i) => i.id === 'm' && i.fill === '#FF0D0D')).toBe(true);
    expect(await drawErrors({ objects: { m: molecule({ frame: 's', atoms: { X: { at: [10, 10], el: 'Xx' } } }) } })).toMatch('没有元素 Xx');
  });
  it('outlines a cluster `padding` beyond its points', async () => {
    const s = await build({ objects: { h: hull({ frame: 's', points: [[10, 10], [20, 10], [15, 18]], padding: 2 }) } });
    // 48-gon circles: within 2 mm × (1 − cos 3.75°) of the true padding, plus the line's half width
    close(s.boxes.h.x0, 8 - HW, 0.005);
    close(s.boxes.h.y1, 20 + HW, 0.005);
  });
});

describe('matrix colormap', () => {
  it('maps values through the colormap over its range', async () => {
    const s = await build({ objects: { m: matrix({ frame: 's', at: [30, 30], values: [[0, 1]], colormap: 'gray', range: [0, 1], cell: 4 } as never) } });
    const fills = s.items.filter((i) => i.id === 'm').map((i) => i.fill?.toLowerCase());
    expect(fills).toContain('#000000');
    expect(fills).toContain('#ffffff');
    expect(await drawErrors({ objects: { m: matrix({ frame: 's', at: [30, 30], values: [[0, 2]], colormap: 'gray', range: [0, 1], cell: 4 } as never) } })).toMatch('range');
  });
});

describe('text that keeps to a width', () => {
  const long = 'a fairly long caption that must wrap';
  it('wraps a label at spaces, keeping a formula whole', async () => {
    const s = await build({ objects: { l: label({ frame: 's', at: [10, 30], text: `${long} $x + y$`, maxWidth: 20 }) } });
    expect(s.boxes.l.x1 - s.boxes.l.x0).toBeLessThanOrEqual(20 + 1e-6);
    expect(s.boxes.l.y1 - s.boxes.l.y0).toBeGreaterThan(6);
  });
  it('shrinks a label to fit, not below 5 pt', async () => {
    const s = await build({ objects: { l: label({ frame: 's', at: [10, 30], text: 'Encoder output', maxWidth: 15, fit: 'shrink' }) } });
    expect(s.boxes.l.x1 - s.boxes.l.x0).toBeLessThanOrEqual(15 + 1e-6);
    expect(await drawErrors({ objects: { l: label({ frame: 's', at: [10, 30], text: long, maxWidth: 5, fit: 'shrink' }) } })).toMatch('缩到 5 pt');
  });
  it('wraps a node of fixed width', async () => {
    const s = await build({ objects: { n: node({ frame: 's', at: [40, 30], text: long, width: 24, wrap: true }) } });
    close(s.boxes.n.x1 - s.boxes.n.x0, 24 + 2 * HW, 1e-6);
    expect(await drawErrors({ objects: { n: node({ frame: 's', at: [40, 30], text: long, wrap: true }) } })).toMatch('wrap: true 要和固定的 width');
  });
});

describe('repeat about a point', () => {
  it('turns copies counter-clockwise on the page, anchors too', async () => {
    const s = await build({ objects: { r: { type: 'repeat', frame: 's', around: [50, 30], angle: '90 deg', count: 4, of: rect({ center: [60, 30], size: [2, 2] }) } as never } });
    const c1 = A(s, 'r.center_1');
    close(c1[0], 50);
    close(c1[1], 20);
    expect(s.items.filter((i) => i.id === 'r')[1].transform).toMatch(/^rotate\(-90 50 30\)/);
  });
});

describe('radial gradient', () => {
  it('writes a radialGradient from the centre to the edge', async () => {
    const s = await build({ objects: { c: circle({ frame: 's', center: [30, 30], r: 5, fill: { gradient: ['#ffffff', 'blue'], space: 'object', shape: 'radial' } }) } });
    const g = s.items.find((i) => i.gradient)!.gradient!;
    expect(g.radial).toBe(true);
    close(g.x1, 30, 0.05);
    close(Math.hypot(g.x2 - g.x1, g.y2 - g.y1), 5, 0.05);
  });
});

describe('small options', () => {
  it('gives sparkline points and brace ends as anchors', async () => {
    const s = await build({ objects: {
      sp: sparkline({ frame: 's', at: [10, 10], size: [20, 6], values: [1, 3, 2] } as never),
      br: brace({ frame: 's', from: [40, 10], to: [60, 10], side: 'below' } as never),
    } });
    expect(A(s, 'sp.peak')).toEqual(A(s, 'sp.at5'));
    expect(A(s, 'sp.start')[0]).toBeLessThan(A(s, 'sp.end')[0]);
    expect(A(s, 'br.start')).toEqual([40, 10]);
    expect(A(s, 'br.end')).toEqual([60, 10]);
  });
  it('pads a group per side', async () => {
    const s = await build({ objects: { a: node({ frame: 's', at: [30, 30], text: 'a', width: 10, height: 6 }), g: group({ frame: 's', members: ['a'], padding: [4, 1, 2, 3] } as never) } });
    close(s.boxes.g.y0, 27 - HW - 4 - HW, 1e-6);
    close(s.boxes.g.x1, 35 + HW + 1 + HW, 1e-6);
    close(s.boxes.g.y1, 33 + HW + 2 + HW, 1e-6);
    close(s.boxes.g.x0, 25 - HW - 3 - HW, 1e-6);
  });
  it('shifts a corner route to the right of travel', async () => {
    const two = (shift?: number) => build({ objects: { a: node({ frame: 's', at: [20, 15], text: 'a', width: 10, height: 6 }), b: node({ frame: 's', at: [60, 45], text: 'b', width: 10, height: 6 }), c: connector({ frame: 's', from: 'a', to: 'b', route: 'corner', ...(shift ? { shift } : {}) } as never) } });
    const p0 = pathPoints(await two(), 'c');
    const p1 = pathPoints(await two(1.5), 'c');
    close(p1[0][1] - p0[0][1], 1.5, 1e-3);
    close(p1[1][0] - p0[1][0], -1.5, 1e-3);
  });
  it('makes a longer loop with loopSize', async () => {
    const box = async (loopSize?: number) => (await build({ objects: { a: node({ frame: 's', at: [30, 30], text: 'a', width: 10, height: 6 }), l: connector({ frame: 's', from: 'a', to: 'a', side: 'top', ...(loopSize ? { loopSize } : {}) } as never) } })).boxes.l;
    expect((await box(9)).y0).toBeLessThan((await box()).y0 - 3);
  });
  it('fans to two anchors with fan: true', async () => {
    const s = await build({ objects: {
      a: node({ frame: 's', at: [20, 30], text: 'a', width: 10, height: 6 }),
      b: node({ frame: 's', at: [60, 20], text: 'b', width: 10, height: 6 }),
      c: node({ frame: 's', at: [60, 40], text: 'c', width: 10, height: 6 }),
      k: connector({ frame: 's', from: 'a', to: ['b.left', 'c.left'], fan: true } as never),
    } });
    expect(s.items.filter((i) => i.id === 'k' && i.fill === 'none').length).toBeGreaterThanOrEqual(2);
  });
});

describe('arrange as a whole', () => {
  it('centres label, matrix and label together on `at`', async () => {
    const s = await build({ objects: {
      el: label({ text: '$W$ =' } as never),
      em: matrix({ values: [[1, 0], [0, 1]], colors: ['#eeeeee', '#8888aa'], cell: 4 } as never),
      er: label({ text: '$x$' } as never),
      eq: arrange({ frame: 's', at: [60, 35], place: 'all', items: ['el', 'em', 'er'], gap: 1.5 } as never),
    } });
    const b = s.boxes.eq;
    close((b.x0 + b.x1) / 2, 60, 0.05);
    close((b.y0 + b.y1) / 2, 35, 0.05);
    // the gap is between the matrix's cells and the text's ink (the cells' white edges reach half a line further)
    close(s.boxes.em.x0 - s.boxes.el.x1, 1.5 - HW, 0.01);
  });
});

describe('a sub-diagram reused with facets', () => {
  it('draws one schematic per group, joined inside each by its own names', async () => {
    const c = compileDiagram(diagram({
      label: 't', size: { width: 120, height: 40, unit: 'mm' },
      layout: { cols: [1, 1], cells: { l: [0, 0], r: [0, 1] } },
      facets: {
        blk: {
          groups: ['enc', 'dec'], cells: ['l', 'r'],
          frame: { x: { range: [0, 50] }, y: { range: [0, 30], reverse: true } },
          vars: { name: { enc: 'Encoder', dec: 'Decoder' } },
          objects: {
            a: node({ at: [12, 15], text: '[[name]]' }),
            b: node({ at: [40, 15], text: 'out' }),
            k: connector({ from: '[[@a]]', to: '[[@b]]' }),
          },
        },
      },
    } as never));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const s = buildFigure(c);
    expect(s.errors).toEqual([]);
    expect(s.boxes['a·dec'].x0).toBeGreaterThan(s.boxes['b·enc'].x1);
    expect(s.items.some((i) => i.id === 'k·dec')).toBe(true);
  });
});

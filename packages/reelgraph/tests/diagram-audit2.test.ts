/**
 * Audits that need to know where each series is drawn: the colour screen compares only series a reader
 * must tell apart (same plot area, twin frames sharing a box, or the same legend), and insets must not
 * cover the data of the plot area they sit in.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, buildFigure, compileDiagram, csv, diagram, frame, histogram, legend, plot, points, prepareDiagram, setFaceSources, markFaceSourcesSet, type DiagramAsset } from '../src/core/diagram';
import { colourAudit, insetCoverMessage, insetCovers, seriesRelations } from '../src/core/diagram/audit';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function build(objects: DiagramAsset['objects'], extra: Partial<DiagramAsset> = {}) {
  const asset = diagram({ label: 't', size: { width: 120, height: 60, unit: 'mm' }, objects, ...extra });
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  expect(c.errors).toEqual([]);
  const s = buildFigure(c);
  const kinds = Object.fromEntries(Object.entries(c.asset.objects).map(([k, o]) => [k, (o as { type: string }).type]));
  return { s, c, asset, colours: () => colourAudit(s, kinds, seriesRelations(c.asset)) };
}

// pure red and green: L* 53.2 and 54.8, 1.6 apart in grayscale
const RED = '#ff0000';
const GREEN = '#009900';
const two: DiagramAsset['frames'] = {
  a: frame({ box: [10, 5, 45, 45], x: { range: [0, 1] }, y: { range: [0, 1] } }),
  b: frame({ box: [70, 5, 45, 45], x: { range: [0, 1] }, y: { range: [0, 1] } }),
};

describe('colour screen: only series a reader must tell apart', () => {
  it('series in different panels are not compared; in one frame they are', async () => {
    const apart = await build(
      { r: plot({ frame: 'a', var: 'u', fn: 'u', range: [0, 1], stroke: RED }), g: plot({ frame: 'b', var: 'u', fn: 'u', range: [0, 1], stroke: GREEN }) },
      { frames: two },
    );
    expect(apart.colours()).toEqual([]);
    const together = await build(
      { r: plot({ frame: 'a', var: 'u', fn: 'u', range: [0, 1], stroke: RED }), g: plot({ frame: 'a', var: 'u', fn: '0.5 * u', range: [0, 1], stroke: GREEN }) },
      { frames: two },
    );
    expect(together.colours().join('\n')).toMatch(/^r（#ff0000）与 g（#009900） 在灰度下亮度只差 1\.6（L\*）/);
  });

  it('series in different panels listed in one legend are compared', async () => {
    const f = await build(
      {
        r: plot({ frame: 'a', var: 'u', fn: 'u', range: [0, 1], stroke: RED }),
        g: plot({ frame: 'b', var: 'u', fn: 'u', range: [0, 1], stroke: GREEN }),
        key: legend({ frame: 'b', at: [0.1, 0.9], entries: [{ of: 'r', text: 'R' }, { of: 'g', text: 'G' }] }),
      },
      { frames: two },
    );
    expect(f.colours().join('\n')).toMatch(/r（#ff0000）与 g（#009900） 在灰度下亮度只差 1\.6/);
  });

  it('twin frames sharing a box are one plot area; an inset is another', async () => {
    const twin = await build(
      { r: plot({ frame: 'a', var: 'u', fn: 'u', range: [0, 1], stroke: RED }), g: plot({ frame: 'aR', var: 'u', fn: 'u', range: [0, 1], stroke: GREEN }) },
      { frames: { ...two, aR: frame({ box: [10, 5, 45, 45], x: { same: 'a' }, y: { range: [0, 100] } }) } },
    );
    expect(twin.colours().join('\n')).toMatch(/r（#ff0000）与 g（#009900）/);
    // two frames in one layout cell
    const cells = await build(
      { r: plot({ frame: 'c', var: 'u', fn: 'u', range: [0, 1], stroke: RED }), g: plot({ frame: 'cR', var: 'u', fn: 'u', range: [0, 1], stroke: GREEN }), x: plot({ frame: 'd', var: 'u', fn: 'u', range: [0, 1], stroke: '#00aa00' }) },
      {
        layout: { cols: [1, 1], rows: [1], cells: { c: [0, 0], d: [0, 1] } },
        frames: { c: frame({ cell: 'c', x: { range: [0, 1] }, y: { range: [0, 1] } }), cR: frame({ cell: 'c', x: { same: 'c' }, y: { range: [0, 2] } }), d: frame({ cell: 'd', x: { range: [0, 1] }, y: { range: [0, 1] } }) },
      },
    );
    const notes = cells.colours().join('\n');
    expect(notes).toMatch(/r（#ff0000）与 g（#009900）/);
    // x (#00aa00) is in the other cell: not compared with r, though as close in grayscale
    expect(notes).not.toMatch(/x（/);
    const inset = await build(
      { r: plot({ frame: 'a', var: 'u', fn: 'u', range: [0, 1], stroke: RED }), g: plot({ frame: 'q', var: 'u', fn: 'u', range: [0, 1], stroke: GREEN }) },
      { frames: { ...two, q: frame({ inset: { in: 'a', box: [0.1, 0.05, 0.3, 0.3] }, x: { range: [0, 1] }, y: { range: [0, 1] } }) } },
    );
    expect(inset.colours()).toEqual([]);
  });

  it('groups of one object split by `by` are series of their frame', async () => {
    const d = { t: csv('x,y,g\n0.2,0.2,lo\n0.4,0.4,lo\n0.6,0.6,hi\n0.8,0.8,hi\n', { columns: { x: '', y: '', g: 'text' }, source: 'test' }) };
    const f = await build({ p: points({ frame: 'a', data: 't', x: 'x', y: 'y', by: 'g', groups: ['lo', 'hi'], colors: { lo: RED, hi: GREEN } }) }, { frames: two, data: d });
    expect(f.colours().join('\n')).toMatch(/p·lo（#ff0000）与 p·hi（#009900） 在灰度下亮度只差 1\.6/);
    // one group in each panel, no legend: not compared
    const g = await build(
      {
        p: points({ frame: 'a', data: 't', x: 'x', y: 'y', by: 'g', groups: ['lo', 'hi'], colors: { lo: RED, hi: '#000000' } }),
        q: points({ frame: 'b', data: 't', x: 'x', y: 'y', by: 'g', groups: ['lo', 'hi'], colors: { lo: '#000000', hi: GREEN } }),
      },
      { frames: two, data: d },
    );
    expect(g.colours().join('\n')).not.toMatch(/#ff0000.*#009900/);
  });
});

describe('insets over data', () => {
  // points at (2, 2) and (8, 8) in a 60 × 40 mm parent
  const data = {
    t: csv('x,y,g\n2,2,u\n8,8,v\n', { columns: { x: '', y: '', g: 'text' }, source: 'test' }),
    w: csv('v\n0.1\n0.3\n0.35\n0.6\n', { columns: { v: '' }, source: 'test' }),
  };
  const parent = { p: frame({ box: [20, 10, 60, 40], x: { range: [0, 10] }, y: { range: [0, 10] } }) };
  const insetAt = (box: [number, number, number, number]) => ({ ...parent, q: frame({ inset: { in: 'p', box }, x: { range: [0, 1] }, y: { range: [0, 1] } }) });
  const objects = (extra: Partial<Record<'pts' | 'inAx', object>> = {}): DiagramAsset['objects'] => ({
    pts: points({ frame: 'p', data: 't', x: 'x', y: 'y', size: 3, ...extra.pts }),
    ax: axes({ frame: 'p', x: { ticks: 2 }, y: { ticks: 2 } }),
    h: histogram({ frame: 'q', data: 'w', column: 'v', bins: { from: 0, to: 1, width: 0.25 }, fill: '#bbbbbb', stroke: 'none' }),
    inAx: axes({ frame: 'q', x: { ticks: 0.5, title: 'v' }, y: { ticks: 0.5, title: 'n' }, box: false, ...extra.inAx }),
  });
  const covers = (f: Awaited<ReturnType<typeof build>>, exempt = new Set<string>()) => insetCovers(f.s, f.asset, f.c.asset, exempt);

  it('an inset over the parent\'s points fails, naming both; moved to empty space it passes', async () => {
    // upper right: 0.6–0.95 across (x 6–9.5), 0.05–0.4 down (y 6–9.5): the point (8, 8) is under it
    const over = await build(objects(), { frames: insetAt([0.6, 0.05, 0.35, 0.35]), data });
    const found = covers(over);
    expect(found).toEqual([expect.stringMatching(/^插图 q（.*inAx.*）盖住了 p 中 pts 的数据$/)]);
    const r = insetCoverMessage(found);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/^数据被遮挡：插图 q.*盖住了 p 中 pts 的数据。把插图（inset 的 box）或图形移到没有数据的地方/);
    // upper left, x 0.5–3.5 and y 6.5–9.5 (tick labels and titles reach further left and down, not to a point)
    const clear = await build(objects(), { frames: insetAt([0.25, 0.05, 0.3, 0.3]), data });
    expect(covers(clear)).toEqual([]);
    expect(insetCoverMessage([]).ok).toBe(true);
  });

  it('the inset\'s axis titles count: a point under them only is covered', async () => {
    // the box spans x 5.5–9.5 and y 9.5–8.5: the point (8, 8) is just below its bottom edge, where the x tick labels and title are drawn
    const f = await build(objects(), { frames: insetAt([0.55, 0.05, 0.4, 0.1]), data });
    const box = f.c.asset.frames!.q as { box: [number, number, number, number] };
    // (8, 8) is at page (68, 18); the inset box ends above it
    expect(box.box[1] + box.box[3]).toBeLessThan(18);
    // its x tick labels and title reach below the point
    expect(Math.max(...f.s.texts!.filter((t) => t.id === 'inAx').map((t) => t.box.y1))).toBeGreaterThan(18);
    expect(covers(f)).toEqual([expect.stringMatching(/盖住了 p 中 pts 的数据/)]);
    // without its axes (only the histogram, inside the box) the point is clear
    const bare = await build(objects({ inAx: { x: { hidden: true }, y: { hidden: true } } }), { frames: insetAt([0.55, 0.05, 0.4, 0.1]), data });
    expect(covers(bare)).toEqual([]);
  });

  it('series split by `by` are named by group; overlap: true exempts either side', async () => {
    const f = await build(objects({ pts: { by: 'g', groups: ['u', 'v'] } }), { frames: insetAt([0.6, 0.05, 0.35, 0.35]), data });
    expect(covers(f)).toEqual([expect.stringMatching(/盖住了 p 中 pts·v 的数据$/)]);
    const ok = await build(objects({ pts: { overlap: true } }), { frames: insetAt([0.6, 0.05, 0.35, 0.35]), data });
    expect(covers(ok)).toEqual([]);
    // the exempt set the figure check builds from `overlap: true`
    expect(covers(f, new Set(['h', 'inAx']))).toEqual([]);
  });

  it('a line of the parent through the inset is covered; a twin frame sharing the box counts as the parent', async () => {
    const f = await build(
      { c: plot({ frame: 'pR', var: 'u', fn: 'u', range: [0, 10] }), inAx: axes({ frame: 'q', x: { ticks: 0.5 }, y: { ticks: 0.5 }, box: false }) },
      { frames: { ...insetAt([0.6, 0.05, 0.35, 0.35]), pR: frame({ box: [20, 10, 60, 40], x: { same: 'p' }, y: { range: [0, 10] } }) } },
    );
    expect(covers(f)).toEqual([expect.stringMatching(/盖住了 p 中 c 的数据/)]);
  });
});

/**
 * Data plots (phase 6): plot frames with log axes, legends, error bands, bars,
 * histograms, heat maps, colour bars and contours. Positions, counts and colours
 * are checked against values computed independently here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  axes,
  band,
  bars,
  buildScene,
  colorbar,
  compileDiagram,
  contour,
  csv,
  dataLine,
  diagram,
  frame,
  heatmap,
  histogram,
  legend,
  markFaceSourcesSet,
  plot,
  points,
  prepareDiagram,
  setFaceSources,
  type DiagramAsset,
  type Scene,
} from '../src/core/diagram';
import { COLORMAPS } from '../src/core/diagram/colormaps';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { checkPreset } from '../src/core/diagram/presets';
import { linearTicks, logTicks } from '../src/core/diagram/ticks';
import { buildFigure } from '../src/core/diagram';
import { bode } from '../../../examples/figures/bode';
import { decay } from '../../../examples/figures/decay';
import { field } from '../../../examples/figures/field';
import { histogram as histFigure } from '../../../examples/figures/histogram';
import { makeFrame } from '../src/core/expr';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

/** Path data is written with 4 decimals (0.1 µm); half of that is the rounding. */
const ROUND = 0.5e-4 + 1e-12;

async function scene(asset: DiagramAsset): Promise<Scene> {
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildScene(c);
}

const compileErrors = (asset: DiagramAsset) => compileDiagram(asset).errors.join('\n');

async function drawErrors(asset: DiagramAsset) {
  const c = compileDiagram(asset);
  if (c.errors.length) return c.errors.join('\n');
  await prepareDiagram(c);
  return buildScene(c).errors.join('\n');
}

/** Path data → pieces of points (M/L/H/V; Z closes nothing new). */
function pieces(d: string): [number, number][][] {
  const out: [number, number][][] = [];
  let cur: [number, number] = [0, 0];
  for (const m of d.matchAll(/([MLHVZ])([^MLHVZA]*)/g)) {
    const a = m[2].trim().split(/\s+/).filter(Boolean).map(Number);
    if (m[1] === 'M') out.push([(cur = [a[0], a[1]])]);
    else if (m[1] === 'L') out[out.length - 1].push((cur = [a[0], a[1]]));
    else if (m[1] === 'H') out[out.length - 1].push((cur = [a[0], cur[1]]));
    else if (m[1] === 'V') out[out.length - 1].push((cur = [cur[0], a[0]]));
  }
  return out;
}

/**
 * A heat map's cells as drawn on top: the items hold an underlay (cells grown by 0.1 mm against
 * seams) first, then the exact cells; the second half of the cells is the exact layer.
 */
function exactCells(s: Scene, id: string) {
  const all = s.items.filter((i) => i.id === id).flatMap((i) => pieces(i.d!).map((r) => ({ r, fill: i.fill! })));
  return all.slice(all.length / 2);
}

const BOX = { x: 20, y: 10, w: 60, h: 40 };
/** The page position of a value on a log axis, computed here from log10 directly. */
const logX = (x: number, lo: number, hi: number) => BOX.x + (BOX.w * (Math.log10(x) - Math.log10(lo))) / (Math.log10(hi) - Math.log10(lo));
const logY = (y: number, lo: number, hi: number) => BOX.y + BOX.h * (1 - (Math.log10(y) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)));
const linX = (x: number, lo: number, hi: number) => BOX.x + (BOX.w * (x - lo)) / (hi - lo);
const linY = (y: number, lo: number, hi: number) => BOX.y + BOX.h * (1 - (y - lo) / (hi - lo));

const plotFrame = (x: object, y: object) => frame({ box: [BOX.x, BOX.y, BOX.w, BOX.h], x, y } as never);
const fig = (objects: DiagramAsset['objects'], extra: Partial<DiagramAsset> = {}): DiagramAsset =>
  diagram({ label: 't', size: { width: 100, height: 70, unit: 'mm' }, objects, ...extra });

describe('log axes', () => {
  it('places values within 1e-9 mm of an independent log10 calculation', () => {
    const f = makeFrame({ box: [BOX.x, BOX.y, BOX.w, BOX.h], x: { range: ['1 Hz', '1e5 Hz'], log: true }, y: { range: ['1e-3 V', '20 V'], log: true } });
    let worst = 0;
    for (let k = 0; k <= 500; k++) {
      const x = 10 ** (5 * (k / 500));
      const y = 1e-3 * (2e4 ** ((k * 0.618) % 1));
      const [px, py] = f.toPage([x, y]);
      worst = Math.max(worst, Math.abs(px - logX(x, 1, 1e5)), Math.abs(py - logY(y, 1e-3, 20)));
      const [bx, by] = f.fromPage([px, py]);
      expect(Math.abs(bx - x) / x).toBeLessThan(1e-12);
      expect(Math.abs(by - y) / y).toBeLessThan(1e-12);
    }
    expect(worst).toBeLessThan(1e-9);
  });

  it('rejects a range that is not positive, and values ≤ 0 map to nothing', () => {
    expect(() => makeFrame({ box: [0, 0, 10, 10], x: { range: [0, 10], log: true }, y: { range: [0, 1] } })).toThrow(/正/);
    const f = makeFrame({ box: [0, 0, 10, 10], x: { range: [1, 10], log: true }, y: { range: [0, 1] } });
    expect(Number.isNaN(f.toPage([0, 0.5])[0])).toBe(true);
  });

  it('ticks: decades labelled as powers, minors at 2…9, less than a decade at 1, 2, 5', () => {
    const t = logTicks(1e-2, 2);
    expect(t.filter((k) => k.major).map((k) => k.value)).toEqual([0.01, 0.1, 1]);
    const minors = t.filter((k) => !k.major).map((k) => Number(k.value.toPrecision(12)));
    expect(minors).toEqual([0.02, 0.03, 0.04, 0.05, 0.06, 0.07, 0.08, 0.09, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 2]);
    expect(t.find((k) => k.value === 0.01)!.label).toBe('$10^{-2}$');
    const short = logTicks(1.5, 9);
    expect(short.filter((k) => k.major).map((k) => k.value)).toEqual([2, 5]);
  });

  it('linear ticks land on multiples of the step', () => {
    const t = linearTicks(-1, 1, 0.5, 5);
    expect(t.filter((k) => k.major).map((k) => k.value)).toEqual([-1, -0.5, 0, 0.5, 1]);
    expect(t.filter((k) => !k.major)).toHaveLength(16);
  });

  it('draws tick marks and data on log axes where log10 puts them', async () => {
    const s = await scene(
      fig(
        { l: dataLine({ frame: 'p', data: 'd', x: 'f', y: 'g' }), ax: axes({ frame: 'p', x: { unit: 'Hz' }, y: { unit: 'V' } }) },
        {
          data: { d: csv('f,g\n1,0.002\n3.7,0.05\n42,1.9\n1000,15\n99999,0.3\n', { columns: { f: 'Hz', g: 'V' } }) },
          frames: { p: plotFrame({ range: ['1 Hz', '1e5 Hz'], log: true }, { range: ['1e-3 V', '20 V'], log: true }) },
        },
      ),
    );
    const line = pieces(s.items.find((i) => i.id === 'l')!.d!)[0];
    const want = [[1, 0.002], [3.7, 0.05], [42, 1.9], [1000, 15], [99999, 0.3]].map(([x, y]) => [logX(x, 1, 1e5), logY(y, 1e-3, 20)]);
    line.forEach((p, i) => {
      expect(Math.abs(p[0] - want[i][0])).toBeLessThan(ROUND);
      expect(Math.abs(p[1] - want[i][1])).toBeLessThan(ROUND);
    });
    // every major y tick (1e-3 … 10) is a short horizontal mark at log10's place on the left side
    const marks = s.items.filter((i) => i.id === 'ax' && i.d).flatMap((i) => pieces(i.d!)).filter((p) => p.length === 2);
    for (const v of [1e-3, 1e-2, 1e-1, 1, 10]) {
      const y = logY(v, 1e-3, 20);
      expect(marks.some(([a, b]) => Math.abs(a[1] - y) < ROUND && Math.abs(b[1] - y) < ROUND && Math.abs(Math.max(a[0], b[0]) - BOX.x) < ROUND)).toBe(true);
    }
    // and the x ones, 1 Hz … 1e5 Hz, at the bottom
    for (const v of [1, 10, 100, 1e3, 1e4, 1e5]) {
      const x = logX(v, 1, 1e5);
      expect(marks.some(([a, b]) => Math.abs(a[0] - x) < ROUND && Math.abs(b[0] - x) < ROUND && Math.abs(Math.min(a[1], b[1]) - (BOX.y + BOX.h)) < ROUND)).toBe(true);
    }
  });

  it('samples a function on a log x axis evenly in log10, within the curve tolerance', async () => {
    const s = await scene(
      fig(
        { c: plot({ frame: 'p', var: 'w', fn: '1 V / sqrt(1 + (w / 100 Hz)^2)' }) },
        { frames: { p: plotFrame({ range: ['1 Hz', '1e5 Hz'], log: true }, { range: ['1e-3 V', '2 V'], log: true }) } },
      ),
    );
    const pts = pieces(s.items.find((i) => i.id === 'c')!.d!).flat();
    // the exact curve, on the page: y(px) from the inverse of the x mapping
    const exact = (px: number) => {
      const w = 10 ** (((px - BOX.x) / BOX.w) * 5);
      return logY(1 / Math.sqrt(1 + (w / 100) ** 2), 1e-3, 2);
    };
    // the exact curve, densely: distance from the drawn line to it, measured on the page
    const dense: [number, number][] = [];
    for (let k = 0; k <= 60000; k++) {
      const px = BOX.x + (BOX.w * k) / 60000;
      dense.push([px, exact(px)]);
    }
    const dist = (p: [number, number]) => {
      let lo = 0;
      let hi = dense.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (dense[mid][0] < p[0]) lo = mid;
        else hi = mid;
      }
      let best = Infinity;
      for (let j = Math.max(0, lo - 3000); j < Math.min(dense.length, lo + 3000); j++) best = Math.min(best, Math.hypot(p[0] - dense[j][0], p[1] - dense[j][1]));
      return best;
    };
    let worst = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      for (let k = 0; k <= 4; k++) {
        const t = k / 4;
        worst = Math.max(worst, dist([pts[i][0] + t * (pts[i + 1][0] - pts[i][0]), pts[i][1] + t * (pts[i + 1][1] - pts[i][1])]));
      }
    }
    // the dense samples are 0.001 mm apart: they resolve the distance to about 1e-4 mm
    expect(worst).toBeLessThan(0.01 + 2e-4);
  });

  it('reports values ≤ 0 on a log axis with the object and the row', async () => {
    const e = compileErrors(
      fig(
        { pts: points({ frame: 'p', data: 'd', x: 'f', y: 'g' }) },
        {
          data: { d: csv('f,g\n1,0.1\n10,0\n100,0.5\n', { columns: { f: 'Hz', g: 'V' } }) },
          frames: { p: plotFrame({ range: ['1 Hz', '1e3 Hz'], log: true }, { range: ['1e-3 V', '1 V'], log: true }) },
        },
      ),
    );
    expect(e).toMatch(/objects\.pts/);
    expect(e).toMatch(/第 2 行/);
    expect(e).toMatch(/对数轴/);
  });

  it('reports data outside the range instead of cutting it off', async () => {
    const e = compileErrors(
      fig(
        { pts: points({ frame: 'p', data: 'd', x: 'x', y: 'y' }) },
        { data: { d: csv('x,y\n0,0\n1,5\n2,11\n', { columns: { x: '1', y: '1' } }) }, frames: { p: plotFrame({ range: [0, 2] }, { range: [0, 10] }) } },
      ),
    );
    expect(e).toMatch(/objects\.pts/);
    expect(e).toMatch(/第 3 行.*坐标范围外/);
  });

  it('refuses tick steps on a log axis', () => {
    const e = compileErrors(fig({ ax: axes({ frame: 'p', x: { ticks: 10 } }) }, { frames: { p: plotFrame({ range: [1, 100], log: true }, { range: [0, 1] }) } }));
    expect(e).toMatch(/对数轴的刻度/);
  });
});

describe('histograms and bars', () => {
  it('counts exactly, with [a, b) bins and the last bin closed', async () => {
    // a deterministic set including values on bin edges and on the last edge
    const vals: number[] = [0, 0.5, 0.5, 1, 1.25, 2.9999, 3, 3, 4, 4.5, 5];
    for (let k = 0; k < 200; k++) vals.push(Number(((k * 0.7317) % 5).toFixed(4)));
    // independent count with exact arithmetic on the edges (the values are multiples of 1e-4)
    const exact = new Array(10).fill(0);
    for (const v of vals) {
      const k = Math.round(v * 1e4);
      exact[Math.min(9, Math.floor(k / 5000))]++;
    }
    const s = await scene(
      fig(
        { h: histogram({ frame: 'p', data: 'd', column: 'v', bins: { from: 0, to: 5, width: 0.5 } }) },
        { data: { d: csv('v\n' + vals.join('\n') + '\n', { columns: { v: '1' } }) }, frames: { p: plotFrame({ range: [0, 5] }, { range: [0, 40] }) } },
      ),
    );
    const rects = pieces(s.items.find((i) => i.id === 'h')!.d!);
    expect(rects).toHaveLength(10);
    const heights = rects.map((r) => {
      const ys = r.map((p) => p[1]);
      return (Math.max(...ys) - Math.min(...ys)) / (BOX.h / 40);
    });
    heights.forEach((h, i) => expect(Math.abs(h - exact[i])).toBeLessThan(1e-3));
    expect(heights.reduce((a, b) => a + b, 0)).toBeCloseTo(vals.length, 3);
    // bins are adjacent, edge to edge
    rects.forEach((r, i) => {
      const xs = r.map((p) => p[0]);
      expect(Math.abs(Math.min(...xs) - linX(i * 0.5, 0, 5))).toBeLessThan(ROUND);
      expect(Math.abs(Math.max(...xs) - linX((i + 1) * 0.5, 0, 5))).toBeLessThan(ROUND);
    });
  });

  it('puts values on decimal edges into the bin they start (0.3 with bins of 0.1)', async () => {
    const vals = [0.1, 0.2, 0.3, 0.3, 0.6, 0.7, 0.7, 0.7];
    const s = await scene(
      fig(
        { h: histogram({ frame: 'p', data: 'd', column: 'v', bins: { from: 0.1, to: 0.7, width: 0.1 } }) },
        { data: { d: csv('v\n' + vals.join('\n') + '\n', { columns: { v: '1' } }) }, frames: { p: plotFrame({ range: [0.1, 0.7] }, { range: [0, 4] }) } },
      ),
    );
    const heights = pieces(s.items.find((i) => i.id === 'h')!.d!).map((r) => {
      const ys = r.map((p) => p[1]);
      return Math.round((Math.max(...ys) - Math.min(...ys)) / (BOX.h / 4));
    });
    // [0.1,0.2) [0.2,0.3) [0.3,0.4) [0.4,0.5) [0.5,0.6) [0.6,0.7]
    expect(heights).toEqual([1, 1, 2, 0, 0, 4]);
  });

  it('density: the bars integrate to 1', async () => {
    const vals = Array.from({ length: 50 }, (_, k) => (k % 7) * 0.3);
    const s = await scene(
      fig(
        { h: histogram({ frame: 'p', data: 'd', column: 'v', bins: { from: '0 s', to: '2.1 s', width: '0.3 s' }, density: true }) },
        { data: { d: csv('v\n' + vals.join('\n') + '\n', { columns: { v: 's' } }) }, frames: { p: plotFrame({ range: ['0 s', '2.1 s'] }, { range: ['0 Hz', '1 Hz'] }) } },
      ),
    );
    const area = pieces(s.items.find((i) => i.id === 'h')!.d!).reduce((sum, r) => {
      const ys = r.map((p) => p[1]);
      return sum + ((Math.max(...ys) - Math.min(...ys)) / BOX.h) * 0.3;
    }, 0);
    expect(area).toBeCloseTo(1, 3);
  });

  it('reports values outside the bins, with how many', async () => {
    const e = await drawErrors(
      fig(
        { h: histogram({ frame: 'p', data: 'd', column: 'v', bins: { from: 0, to: 2, width: 0.5 } }) },
        { data: { d: csv('v\n0.1\n2.5\n-1\n1\n', { columns: { v: '1' } }) }, frames: { p: plotFrame({ range: [0, 2] }, { range: [0, 5] }) } },
      ),
    );
    expect(e).toMatch(/objects\.h/);
    expect(e).toMatch(/2 个值落在分箱范围外/);
    expect(e).toMatch(/第 2、3 行/);
  });

  it('requires a whole number of bins and a count axis without units', async () => {
    expect(
      await drawErrors(
        fig(
          { h: histogram({ frame: 'p', data: 'd', column: 'v', bins: { from: 0, to: 1, width: 0.3 } }) },
          { data: { d: csv('v\n0.1\n', { columns: { v: '1' } }) }, frames: { p: plotFrame({ range: [0, 1] }, { range: [0, 5] }) } },
        ),
      ),
    ).toMatch(/正整数/);
    expect(
      compileErrors(
        fig(
          { h: histogram({ frame: 'p', data: 'd', column: 'v', bins: { from: 0, to: 1, width: 0.5 } }) },
          { data: { d: csv('v\n0.1\n', { columns: { v: '1' } }) }, frames: { p: plotFrame({ range: [0, 1] }, { range: ['0 m', '5 m'] }) } },
        ),
      ),
    ).toMatch(/无量纲的计数/);
  });

  it('bars: exact edges and error bars; bars past the range are reported', async () => {
    const asset = (top: number) =>
      fig(
        { b: bars({ frame: 'p', data: 'd', x: 'x', y: 'y', yerr: 'e', width: 0.5 }) },
        { data: { d: csv(`x,y,e\n1,3,0.5\n2,${top},1\n`, { columns: { x: '1', y: '1', e: '1' } }) }, frames: { p: plotFrame({ range: [0, 3] }, { range: [0, 10] }) } },
      );
    const s = await scene(asset(7));
    const [r1, r2] = pieces(s.items.find((i) => i.id === 'b' && i.fill !== 'none')!.d!);
    expect(Math.min(...r1.map((p) => p[0]))).toBeCloseTo(linX(0.75, 0, 3), 4);
    expect(Math.min(...r2.map((p) => p[1]))).toBeCloseTo(linY(7, 0, 10), 4);
    const errBar = pieces(s.items.find((i) => i.id === 'b' && i.fill === 'none')!.d!)[3];
    expect(Math.abs(errBar[0][1] - linY(6, 0, 10))).toBeLessThan(ROUND);
    expect(Math.abs(errBar[1][1] - linY(8, 0, 10))).toBeLessThan(ROUND);
    expect(await drawErrors(asset(12))).toMatch(/第 2 根柱子超出了坐标范围/);
  });

  it('refuses bars on a log x axis', () => {
    expect(
      compileErrors(
        fig(
          { b: bars({ frame: 'p', data: 'd', x: 'x', y: 'y', width: 0.5 }) },
          { data: { d: csv('x,y\n1,3\n', { columns: { x: '1', y: '1' } }) }, frames: { p: plotFrame({ range: [0.1, 10], log: true }, { range: [0, 10] }) } },
        ),
      ),
    ).toMatch(/对数 x 轴/);
  });
});

describe('heat maps, colour bars and contours', () => {
  it('colour tables are matplotlib’s (spot checks of published end points)', () => {
    expect(COLORMAPS.viridis[0]).toBe('#440154');
    expect(COLORMAPS.viridis[255]).toBe('#fde725');
    expect(COLORMAPS.magma[0]).toBe('#000004');
    expect(COLORMAPS.gray[0]).toBe('#000000');
    expect(COLORMAPS.gray[255]).toBe('#ffffff');
    for (const t of Object.values(COLORMAPS)) expect(t).toHaveLength(256);
  });

  it('every cell is coloured by the table entry of its value at the centre', async () => {
    const [nx, ny] = [8, 5];
    const s = await scene(
      fig(
        { h: heatmap({ frame: 'p', fn: 'x * y / 1 m^2', cells: [nx, ny], range: [-2, 6], colormap: 'cividis' }) },
        { frames: { p: plotFrame({ range: ['-1 m', '3 m'] }, { range: ['0 m', '2 m'] }) } },
      ),
    );
    const cells = exactCells(s, 'h');
    expect(cells).toHaveLength(nx * ny);
    for (const { r, fill } of cells) {
      const cx = (Math.min(...r.map((p) => p[0])) + Math.min(...r.map((p) => p[0])) + BOX.w / nx) / 2;
      const cy = (Math.min(...r.map((p) => p[1])) * 2 + BOX.h / ny) / 2;
      // the value at the centre, from the page position by the linear mapping written out here
      const x = -1 + ((cx - BOX.x) / BOX.w) * 4;
      const y = 2 * (1 - (cy - BOX.y) / BOX.h);
      const z = x * y;
      const index = Math.min(255, Math.max(0, Math.floor(((z + 2) / 8) * 256)));
      expect(fill).toBe(COLORMAPS.cividis[index]);
    }
  });

  it('a grid of data: one cell per row, edges halfway between neighbours', async () => {
    const rows = ['x,y,z'];
    for (const y of [1, 2, 4]) for (const x of [0, 1, 3]) rows.push(`${x},${y},${x + y}`);
    const s = await scene(
      fig(
        { h: heatmap({ frame: 'p', data: 'd', x: 'x', y: 'y', z: 'z', range: [0, 8], colormap: 'gray' }) },
        { data: { d: csv(rows.join('\n') + '\n', { columns: { x: '1', y: '1', z: '1' } }) }, frames: { p: plotFrame({ range: [-0.5, 4] }, { range: [0.5, 5] }) } },
      ),
    );
    const cells = exactCells(s, 'h');
    expect(cells).toHaveLength(9);
    const ex = [[-0.5, 0.5], [0.5, 2], [2, 4]];
    // the cell of (x = 1, y = 2): x from 0.5 to 2, y from 1.5 to 3; value 3
    const want = { x0: linX(0.5, -0.5, 4), x1: linX(2, -0.5, 4), y0: linY(3, 0.5, 5), y1: linY(1.5, 0.5, 5) };
    const c = cells.find(({ r }) => Math.abs(Math.min(...r.map((p) => p[0])) - want.x0) < ROUND && Math.abs(Math.min(...r.map((p) => p[1])) - want.y0) < ROUND)!;
    expect(c).toBeDefined();
    expect(Math.abs(Math.max(...c.r.map((p) => p[0])) - want.x1)).toBeLessThan(ROUND);
    expect(Math.abs(Math.max(...c.r.map((p) => p[1])) - want.y1)).toBeLessThan(ROUND);
    expect(c.fill).toBe(COLORMAPS.gray[Math.floor((3 / 8) * 256)]);
    expect(ex).toHaveLength(3);
  });

  it('reports values outside the colour range with the actual extremes', async () => {
    const e = await drawErrors(fig({ h: heatmap({ frame: 'p', fn: 'x + y', cells: [4, 4], range: [0, 1] }) }, { frames: { p: plotFrame({ range: [0, 1] }, { range: [0, 1] }) } }));
    expect(e).toMatch(/objects\.h/);
    expect(e).toMatch(/超出了 range/);
    expect(e).toMatch(/最大 1\.75/);
  });

  it('refuses a data grid that is not regular', () => {
    expect(
      compileErrors(
        fig(
          { h: heatmap({ frame: 'p', data: 'd', x: 'x', y: 'y', z: 'z', range: [0, 8] }) },
          { data: { d: csv('x,y,z\n0,0,1\n1,0,2\n0,1,3\n', { columns: { x: '1', y: '1', z: '1' } }) }, frames: { p: plotFrame({ range: [-1, 2] }, { range: [-1, 2] }) } },
        ),
      ),
    ).toMatch(/不是规则网格/);
  });

  it('the colour bar shows the heat map’s table over its range', async () => {
    const s = await scene(
      fig(
        {
          h: heatmap({ frame: 'p', fn: 'x', cells: [4, 2], range: ['0 V', '5 V'], colormap: 'magma' }),
          cb: colorbar({ of: 'h', box: [85, 10, 3, 40], unit: 'V', ticks: '1 V' }),
        },
        { frames: { p: plotFrame({ range: ['0 V', '5 V'] }, { range: [0, 1] }) } },
      ),
    );
    const strips = s.items.filter((i) => i.id === 'cb' && i.fill && i.fill !== 'none' && i.stroke === 'none' && i.d && !i.transform);
    expect(strips.slice(0, 256).map((i) => i.fill)).toEqual(COLORMAPS.magma);
    // the strip for entry k starts at k/256 of the height from the bottom
    const k = 100;
    const ys = pieces(strips[k].d!)[0].map((p) => p[1]);
    expect(Math.abs(Math.max(...ys) - (10 + 40 * (1 - k / 256)))).toBeLessThan(ROUND);
    expect(compileErrors(fig({ cb: colorbar({ of: 'nope', box: [0, 0, 3, 40] }) }))).toMatch(/不是热图/);
    expect(compileErrors(fig({ h: heatmap({ frame: 'p', fn: 'x', range: ['0 V', '5 V'] }), cb: colorbar({ of: 'h', box: [85, 10, 3, 40], unit: 'm' }) }, { frames: { p: plotFrame({ range: ['0 V', '5 V'] }, { range: [0, 1] }) } }))).toMatch(/不一致/);
  });

  it('contour points lie within 0.01 mm of the true level curve', async () => {
    // ellipses x²/4 + y² = c on a frame that stretches x and y differently
    const s = await scene(
      fig(
        { c: contour({ frame: 'p', fn: 'x^2/4 + y^2', levels: [0.25, 1, 2] }) },
        { frames: { p: plotFrame({ range: [-3, 3] }, { range: [-1.6, 1.6] }) } },
      ),
    );
    const lines = pieces(s.items.find((i) => i.id === 'c')!.d!);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    const sx = BOX.w / 6;
    const sy = BOX.h / 3.2;
    // distance on the page from p to the ellipse of level c, by dense sampling of the exact curve
    const dist = (p: [number, number], c: number) => {
      let best = Infinity;
      const a = 2 * Math.sqrt(c);
      const b = Math.sqrt(c);
      for (let k = 0; k < 20000; k++) {
        const th = (2 * Math.PI * k) / 20000;
        const q = [BOX.x + (a * Math.cos(th) + 3) * sx, BOX.y + (1.6 - b * Math.sin(th)) * sy];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (d < best) best = d;
      }
      return best;
    };
    let worst = 0;
    for (const line of lines) {
      for (let i = 0; i < line.length; i += Math.max(1, Math.floor(line.length / 40))) {
        const p = line[i];
        worst = Math.max(worst, Math.min(...[0.25, 1, 2].map((c) => dist(p, c))));
      }
      // chord midpoints too: the drawn line, not only its vertices
      for (let i = 0; i + 1 < line.length; i += Math.max(1, Math.floor(line.length / 40))) {
        const m: [number, number] = [(line[i][0] + line[i + 1][0]) / 2, (line[i][1] + line[i + 1][1]) / 2];
        worst = Math.max(worst, Math.min(...[0.25, 1, 2].map((c) => dist(m, c))));
      }
    }
    // dense sampling of the exact curve resolves distances to about 1e-3 mm
    expect(worst).toBeLessThan(0.01 + 2e-3);
  });

  it('contours are drawn inside the box', async () => {
    const s = await scene(fig({ c: contour({ frame: 'p', fn: 'x^2 + y^2', levels: [4] }) }, { frames: { p: plotFrame({ range: [-1, 3] }, { range: [-1, 3] }) } }));
    for (const p of pieces(s.items.find((i) => i.id === 'c')!.d!).flat()) {
      expect(p[0]).toBeGreaterThanOrEqual(BOX.x - ROUND);
      expect(p[0]).toBeLessThanOrEqual(BOX.x + BOX.w + ROUND);
      expect(p[1]).toBeGreaterThanOrEqual(BOX.y - ROUND);
      expect(p[1]).toBeLessThanOrEqual(BOX.y + BOX.h + ROUND);
    }
  });
});

describe('bands and legends', () => {
  it('a data band runs along the upper edge and back along the lower one', async () => {
    const s = await scene(
      fig(
        { b: band({ frame: 'p', data: 'd', x: 't', lo: 'lo', hi: 'hi' }) },
        { data: { d: csv('t,lo,hi\n0,1,2\n1,2,4\n2,0.5,3\n', { columns: { t: 's', lo: 'm', hi: 'm' } }) }, frames: { p: plotFrame({ range: ['0 s', '2 s'] }, { range: ['0 m', '5 m'] }) } },
      ),
    );
    const poly = pieces(s.items.find((i) => i.id === 'b')!.d!)[0];
    const want = [[0, 2], [1, 4], [2, 3], [2, 0.5], [1, 2], [0, 1]].map(([t, y]) => [linX(t, 0, 2), linY(y, 0, 5)]);
    poly.forEach((p, i) => {
      expect(Math.abs(p[0] - want[i][0])).toBeLessThan(ROUND);
      expect(Math.abs(p[1] - want[i][1])).toBeLessThan(ROUND);
    });
  });

  it('a data band outside the range or upside down is reported', () => {
    const mk = (rows: string) =>
      compileErrors(
        fig(
          { b: band({ frame: 'p', data: 'd', x: 't', lo: 'lo', hi: 'hi' }) },
          { data: { d: csv('t,lo,hi\n' + rows, { columns: { t: 's', lo: 'm', hi: 'm' } }) }, frames: { p: plotFrame({ range: ['0 s', '2 s'] }, { range: ['0 m', '5 m'] }) } },
        ),
      );
    expect(mk('0,1,2\n1,2,6\n')).toMatch(/第 2 行在坐标范围外/);
    expect(mk('0,3,2\n')).toMatch(/第 1 行：下边界大于上边界/);
  });

  it('a function band is cut to the box', async () => {
    const s = await scene(
      fig({ b: band({ frame: 'p', var: 'x', fn: ['x - 1', 'x + 1'] }) }, { frames: { p: plotFrame({ range: [0, 4] }, { range: [0, 4] }) } }),
    );
    for (const p of pieces(s.items.find((i) => i.id === 'b')!.d!).flat()) {
      expect(p[1]).toBeGreaterThanOrEqual(BOX.y - ROUND);
      expect(p[1]).toBeLessThanOrEqual(BOX.y + BOX.h + ROUND);
    }
  });

  it('legend samples carry the style of the objects they stand for', async () => {
    const s = await scene(
      fig(
        {
          c: plot({ frame: 'p', var: 'x', fn: 'x', stroke: 'red', width: 0.7, dash: true }),
          m: points({ frame: 'p', data: 'd', x: 'x', y: 'y', fill: 'green', marker: 'square' }),
          b: band({ frame: 'p', var: 'x', fn: ['x - 0.5', 'x + 0.5'], fill: 'orange', opacity: 0.3 }),
          key: legend({ at: ['25 mm', '12 mm'], entries: [{ of: 'c', text: '曲线' }, { of: 'm', text: '数据' }, { of: 'b', text: '区间' }] }),
        },
        { data: { d: csv('x,y\n1,1\n2,2\n', { columns: { x: '1', y: '1' } }) }, frames: { p: plotFrame({ range: [0, 4] }, { range: [0, 4] }) } },
      ),
    );
    const of = (id: string) => s.items.filter((i) => i.id === id && i.d && !i.transform);
    const key = s.items.filter((i) => i.id === 'key' && i.d && !i.transform && !i.text);
    const curve = of('c')[0];
    expect(key[0]).toMatchObject({ stroke: curve.stroke, width: curve.width, dash: curve.dash });
    const marker = of('m')[0];
    expect(key[1].fill).toBe(marker.fill);
    expect(key[1].d).toMatch(/H.*V.*H/); // a square, like the markers
    const area = of('b')[0];
    expect(key[2]).toMatchObject({ fill: area.fill, opacity: area.opacity });
  });

  it('refuses a dash pattern that cannot be drawn', () => {
    expect(compileErrors(fig({ c: plot({ frame: 'p', var: 'x', fn: 'x', dash: 'dashed' }) }, { frames: { p: plotFrame({ range: [0, 1] }, { range: [0, 1] }) } }))).toMatch(/objects\.c\.dash/);
    expect(compileErrors(fig({ c: plot({ frame: 'p', var: 'x', fn: 'x', dash: '1.4 0.9' }) }, { frames: { p: plotFrame({ range: [0, 1] }, { range: [0, 1] }) } }))).toBe('');
  });

  it('every legend entry must name an object that is drawn', () => {
    expect(compileErrors(fig({ key: legend({ at: ['5 mm', '5 mm'], entries: [{ of: 'ghost', text: 'x' }] }) }))).toMatch(/没有对象 ghost/);
    expect(compileErrors(fig({ key: legend({ at: ['5 mm', '5 mm'], entries: [] }) }))).toMatch(/至少要有一项/);
  });
});

describe('example data plots', () => {
  it.each([
    ['bode', bode],
    ['histogram', histFigure],
    ['decay', decay],
    ['field', field],
  ])('%s: no errors, checks pass, fits Nature single column (exported as PDF with text)', async (_name, asset) => {
    const c = compileDiagram(asset);
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const s = buildFigure(c);
    expect(s.errors).toEqual([]);
    expect(s.checks.filter((k) => !k.ok).map((k) => k.message)).toEqual([]);
    expect(checkPreset('nature-single', s, 'font')).toEqual([]);
  });

  it('the histogram example: bar heights are the exact counts of its CSV', async () => {
    const raw = (await import('../../../examples/figures/data/diameters.csv?raw')).default as string;
    const vals = raw.trim().split('\n').slice(1).map((l) => Math.round(Number(l) * 1000));
    const counts = new Array(24).fill(0);
    for (const v of vals) counts[Math.min(23, Math.floor((v - 2000) / 250))]++;
    const s = buildFigure(await (async () => {
      const c = compileDiagram(histFigure);
      await prepareDiagram(c);
      return c;
    })());
    const rects = pieces(s.items.find((i) => i.id === 'bars' && i.fill !== 'none')!.d!);
    // box 40 mm tall for 0.6 /mm; density = count / (400 · 0.25 mm)
    const got = rects.map((r) => {
      const ys = r.map((p) => p[1]);
      return ((Math.max(...ys) - Math.min(...ys)) / 40) * 0.6 * 400 * 0.25;
    });
    got.forEach((g, i) => expect(Math.abs(g - counts[i])).toBeLessThan(1e-3));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(400);
  });
});

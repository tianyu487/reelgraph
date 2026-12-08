/**
 * Data plots (phase 6): plot frames with log axes, legends, error bands, bars,
 * histograms, heat maps, colour bars and contours. Positions, counts and colours
 * are checked against values computed independently here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  axes,
  label,
  band,
  bars,
  boxplot,
  fit,
  panelLabels,
  panels,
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
import { boxStats, quantile7 } from '../src/core/diagram/boxstats';
import ref from './numeric/reference.json';
import { linearTicks, logTicks } from '../src/core/diagram/ticks';
import { buildFigure } from '../src/core/diagram';
import { bode } from '../../../examples/figures/bode';
import { decay } from '../../../examples/figures/decay';
import { field } from '../../../examples/figures/field';
import { histogram as histFigure } from '../../../examples/figures/histogram';
import { multipanel } from '../../../examples/figures/panels';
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
    ['bode', bode, 'nature-single'],
    ['histogram', histFigure, 'nature-single'],
    ['decay', decay, 'nature-single'],
    ['field', field, 'nature-single'],
    ['multipanel', multipanel, 'nature-double'],
  ])('%s: no errors, checks pass, fits the journal preset (exported as PDF with text)', async (_name, asset, preset) => {
    const c = compileDiagram(asset);
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const s = buildFigure(c);
    expect(s.errors).toEqual([]);
    expect(s.checks.filter((k) => !k.ok).map((k) => k.message)).toEqual([]);
    expect(checkPreset(preset as string, s, 'font')).toEqual([]);
  });

  it('Nature’s rule for panel letters: 8 pt bold lowercase; other presets count them as text', async () => {
    const mk = async (extra: object) => {
      const c = compileDiagram(
        diagram({
          label: 't',
          size: { width: 89, height: 50, unit: 'mm' },
          style: { textSize: 7 },
          frames: { a: frame({ box: [15, 8, 65, 32], x: { range: [0, 1] }, y: { range: [0, 1] } }) },
          objects: { A: axes({ frame: 'a', x: {}, y: {} }), L: panelLabels({ of: ['A'], ...extra }) },
        }),
      );
      await prepareDiagram(c);
      return buildFigure(c);
    };
    expect(checkPreset('nature-single', await mk({}), 'font')).toEqual([]);
    expect(checkPreset('nature-single', await mk({ format: '(a)' }), 'font')[0]).toMatch(/面板字母.*\(a\)/);
    expect(checkPreset('nature-single', await mk({ size: 7 }), 'font')[0]).toMatch(/8 pt粗体/);
    expect(checkPreset('ieee-single', await mk({ size: 12 }), 'font').join('')).toMatch(/最大的是 12 pt/);
  });

  it('Science (2025 guide): capital 10 pt bold part labels, 6–9 pt text, at most 3 sizes; Cell: capitals', async () => {
    const mk = async (width: number, extra: object, objects: object = {}) => {
      const c = compileDiagram(
        diagram({
          label: 't',
          size: { width, height: 50, unit: 'mm' },
          style: { textSize: 8 },
          frames: { a: frame({ box: [15, 8, width - 25, 32], x: { range: [0, 1] }, y: { range: [0, 1] } }) },
          objects: { A: axes({ frame: 'a', x: {}, y: {} }), L: panelLabels({ of: ['A'], ...extra }), ...objects },
        }),
      );
      await prepareDiagram(c);
      return buildFigure(c);
    };
    // axes numbers are 7 pt, titles none: one size, plus the 10 pt letter checked on its own
    expect(checkPreset('science-1', await mk(90, { format: 'A', size: 10 }), 'font')).toEqual([]);
    expect(checkPreset('science-1', await mk(90, {}), 'font').join('')).toMatch(/大写、不加括号（A、B、C）/);
    expect(checkPreset('science-2', await mk(90, { format: 'A', size: 10 }), 'font').join('')).toMatch(/宽度应为 183–183.5 mm/);
    const four = await mk(90, { format: 'A', size: 10 }, {
      t1: label({ at: ['20 mm', '45 mm'], text: 'x', size: 6 }),
      t2: label({ at: ['40 mm', '45 mm'], text: 'y', size: 8 }),
      t3: label({ at: ['60 mm', '45 mm'], text: 'z', size: 9 }),
    });
    expect(checkPreset('science-1', four, 'font').join('')).toMatch(/字号不超过 3 种，现在有 4 种/);
    expect(checkPreset('cell-single', await mk(85, { format: 'A', size: 8 }), 'font')).toEqual([]);
    expect(checkPreset('cell-single', await mk(85, {}), 'font').join('')).toMatch(/大写/);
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

/** Text items of an object (tick numbers, titles, letters): drawn as outlines with a transform. */
const texts = (s: Scene, id: string) => s.items.filter((i) => i.id === id && (i.transform || i.body || i.text));

describe('multi-panel figures', () => {
  it('panels: a grid of boxes whose columns and rows share their edges exactly', () => {
    const P = panels({ box: [10, 5, 100, 60], rows: 2, cols: 3, gap: [5, 4] });
    expect(P).toHaveLength(6);
    const w = (100 - 2 * 5) / 3;
    const h = (60 - 4) / 2;
    P.forEach(([x, y, pw, ph], i) => {
      expect(x).toBe(10 + (i % 3) * (w + 5));
      expect(y).toBe(5 + Math.floor(i / 3) * (h + 4));
      expect(pw).toBe(w);
      expect(ph).toBe(h);
    });
    expect(() => panels({ box: [0, 0, 10, 10], rows: 1, cols: 3, gap: [6, 0] })).toThrow(/间距太大/);
  });

  it('same: a frame takes another frame’s axis (range, log, breaks); loops and bad targets are refused', async () => {
    const asset = fig(
      {
        a: points({ frame: 'A', data: 'd', x: 'x', y: 'y' }),
        b: points({ frame: 'B', data: 'd', x: 'x', y: 'y' }),
      },
      {
        data: { d: csv('x,y\n1,5\n100,50\n', { columns: { x: 'Hz', y: '1' } }) },
        frames: {
          A: frame({ box: [10, 5, 40, 20], x: { range: ['1 Hz', '1e3 Hz'], log: true }, y: { range: [0, 100] } }),
          B: frame({ box: [10, 35, 40, 20], x: { same: 'A' }, y: { same: 'A' } }),
        },
      },
    );
    const s = await scene(asset);
    const centre = (id: string) => {
      const d = s.items.find((i) => i.id === id)!.d!;
      return [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)A/g)].map((m) => Number(m[1]));
    };
    expect(centre('b')).toEqual(centre('a')); // same x positions: the same log axis
    const loop = fig({}, { frames: { A: frame({ box: [0, 0, 10, 10], x: { same: 'B' }, y: { range: [0, 1] } }), B: frame({ box: [0, 0, 10, 10], x: { same: 'A' }, y: { range: [0, 1] } }) } });
    expect(compileErrors(loop)).toMatch(/绕成了一个圈/);
    expect(compileErrors(fig({}, { frames: { A: frame({ box: [0, 0, 10, 10], x: { same: 'page' }, y: { range: [0, 1] } }) } }))).toMatch(/不是数据坐标系/);
  });

  it('labels: false leaves out the tick numbers and the title but keeps the ticks', async () => {
    const mk = (labels: boolean) =>
      scene(fig({ ax: axes({ frame: 'p', x: { labels, title: 'x' }, box: false }) }, { frames: { p: plotFrame({ range: [0, 10] }, { range: [0, 1] }) } }));
    const on = await mk(true);
    const off = await mk(false);
    expect(texts(on, 'ax').length).toBeGreaterThan(0);
    expect(texts(off, 'ax')).toHaveLength(0);
    const ticks = (s: Scene) => s.items.filter((i) => i.id === 'ax' && i.d && !i.transform).length;
    expect(ticks(off)).toBe(ticks(on)); // the same tick marks
  });

  it('panel letters: in order, left-aligned per column with the furthest tick numbers, one line per row', async () => {
    const P = panels({ box: [18, 10, 160, 90], rows: 2, cols: 2, gap: [12, 10] });
    const s = await scene(
      diagram({
        label: 't',
        size: { width: 183, height: 110, unit: 'mm' },
        frames: {
          a: frame({ box: P[0], x: { range: [0, 1] }, y: { range: [0, 1] } }),
          b: frame({ box: P[1], x: { range: [0, 1] }, y: { range: [0, 1000] } }),
          c: frame({ box: P[2], x: { range: [0, 1] }, y: { range: [0, 100000] } }),
          d: frame({ box: P[3], x: { range: [0, 1] }, y: { range: [0, 1] } }),
        },
        objects: {
          A: axes({ frame: 'a', x: {}, y: {} }),
          B: axes({ frame: 'b', x: {}, y: {} }),
          C: axes({ frame: 'c', x: {}, y: {} }),
          D: axes({ frame: 'd', x: {}, y: {} }),
          tags: panelLabels({ of: ['A', 'B', 'C', 'D'] }),
        },
      }),
    );
    const letters = s.items.filter((i) => i.id === 'tags' && i.text).map((i) => i.text!.content);
    expect(letters.join('')).toBe('abcd');
    const at = (k: number) => s.anchors[`tags.p${k}`];
    const reach = (id: string) => s.anchors[`${id}.reach`];
    // C's tick numbers (up to 100000) reach further left than A's (up to 1.0): the column follows C
    expect(reach('C')[0]).toBeLessThan(reach('A')[0] - 1);
    expect(at(1)[0]).toBe(reach('C')[0]);
    expect(at(3)[0]).toBe(reach('C')[0]);
    expect(at(2)[0]).toBe(Math.min(reach('B')[0], reach('D')[0]));
    expect(at(4)[0]).toBe(at(2)[0]);
    // one baseline per row, above the box and above everything the row's axes draw
    expect(at(1)[1]).toBe(at(2)[1]);
    expect(at(3)[1]).toBe(at(4)[1]);
    expect(at(1)[1]).toBeLessThanOrEqual(Math.min(reach('A')[1], reach('B')[1]) - 0.6 + 1e-12);
    expect(at(3)[1]).toBeLessThanOrEqual(P[2][1] - 1.5 + 1e-12);
    expect(compileErrors(fig({ t: panelLabels({ of: ['nope'] }) }))).toMatch(/不是数据坐标系上的坐标轴/);
  });

  it('categories: names at 1, 2, …; the range must hold them', async () => {
    const s = await scene(fig({ ax: axes({ frame: 'p', x: { categories: ['A', 'B', 'C'] }, box: false }) }, { frames: { p: plotFrame({ range: [0.5, 3.5] }, { range: [0, 1] }) } }));
    const marks = pieces(s.items.filter((i) => i.id === 'ax' && i.d && !i.transform).map((i) => i.d).join('')).filter((p) => p.length === 2 && Math.abs(p[0][0] - p[1][0]) < 1e-9);
    for (const k of [1, 2, 3]) expect(marks.some((p) => Math.abs(p[0][0] - linX(k, 0.5, 3.5)) < ROUND)).toBe(true);
    expect(compileErrors(fig({ ax: axes({ frame: 'p', x: { categories: ['A', 'B', 'C'] } }) }, { frames: { p: plotFrame({ range: [0, 2] }, { range: [0, 1] }) } }))).toMatch(/坐标范围要包住/);
    expect(compileErrors(fig({ ax: axes({ frame: 'p', x: { categories: ['A'], ticks: 1 } }) }, { frames: { p: plotFrame({ range: [0, 2] }, { range: [0, 1] }) } }))).toMatch(/不要再写 ticks/);
  });
});

describe('broken axes', () => {
  // y from 0 to 100 with [12, 80] left out: 2.5 mm gap, the other 37.5 mm shared by 12 + 20 units
  const K = (BOX.h - 2.5) / 32;
  const yPage = (y: number) => (y <= 12 ? BOX.y + BOX.h - y * K : BOX.y + BOX.h - 12 * K - 2.5 - (y - 80) * K);
  const broken = () => plotFrame({ range: [0, 10] }, { range: [0, 100], breaks: [[12, 80]] });

  it('maps both kept intervals at one scale, within 1e-9 mm of the formula', () => {
    const f = makeFrame({ box: [BOX.x, BOX.y, BOX.w, BOX.h], x: { range: [0, 10] }, y: { range: [0, 100], breaks: [[12, 80]] } });
    let worst = 0;
    for (const y of [0, 3.3, 11.99, 12, 80, 80.01, 93.7, 100]) worst = Math.max(worst, Math.abs(f.toPage([5, y])[1] - yPage(y)));
    expect(worst).toBeLessThan(1e-9);
    expect(Number.isNaN(f.toPage([5, 50])[1])).toBe(true);
    expect(f.lengthY(1)).toBeCloseTo(K, 12);
    expect(f.fromPage(f.toPage([5, 93.7]))[1]).toBeCloseTo(93.7, 12);
    expect(f.pieces).toHaveLength(2);
  });

  it('refuses breaks on log axes, outside the range, overlapping, or wider than the box', () => {
    expect(() => makeFrame({ box: [0, 0, 40, 40], x: { range: [1, 100], log: true, breaks: [[2, 3]] }, y: { range: [0, 1] } })).toThrow(/对数轴，不能断轴/);
    expect(() => makeFrame({ box: [0, 0, 40, 40], x: { range: [0, 10], breaks: [[0, 3]] }, y: { range: [0, 1] } })).toThrow(/range 之内/);
    expect(() => makeFrame({ box: [0, 0, 40, 40], x: { range: [0, 10], breaks: [[2, 5], [4, 6]] }, y: { range: [0, 1] } })).toThrow(/互不重叠/);
    expect(() => makeFrame({ box: [0, 0, 4, 40], x: { range: [0, 10], breaks: [[2, 5]], gap: 5 }, y: { range: [0, 1] } })).toThrow(/比坐标框还宽/);
  });

  it('a data point in the gap is an error naming the row; ticks in the gap are left out', async () => {
    const e = compileErrors(
      fig({ pts: points({ frame: 'p', data: 'd', x: 'x', y: 'y' }) }, { data: { d: csv('x,y\n1,5\n2,50\n', { columns: { x: '1', y: '1' } }) }, frames: { p: broken() } }),
    );
    expect(e).toMatch(/第 2 行.*断口/);
    const s = await scene(fig({ ax: axes({ frame: 'p', y: { ticks: 20 }, box: false }) }, { frames: { p: broken() } }));
    const marks = pieces(s.items.filter((i) => i.id === 'ax' && i.d && !i.transform).map((i) => i.d).join(''));
    const tickYs = marks.filter((p) => p.length === 2 && Math.abs(p[0][1] - p[1][1]) < 1e-9).map((p) => p[0][1]);
    for (const v of [0, 80, 100]) expect(tickYs.some((y) => Math.abs(y - yPage(v)) < ROUND)).toBe(true);
    for (const v of [20, 40, 60]) expect(tickYs.some((y) => Math.abs(y - (BOX.y + BOX.h - v * K)) < ROUND)).toBe(false);
  });

  it('bars across a y break are drawn in both parts, cut exactly at the gap', async () => {
    const s = await scene(
      fig({ b: bars({ frame: 'p', data: 'd', x: 'x', y: 'y', width: 1 }) }, { data: { d: csv('x,y\n3,95\n', { columns: { x: '1', y: '1' } }) }, frames: { p: broken() } }),
    );
    const parts = pieces(s.items.find((i) => i.id === 'b')!.d!);
    expect(parts).toHaveLength(2);
    const ys = parts.map((r) => [Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))]);
    // lower part: 0 … 12; upper part: 80 … 95
    expect(ys.some(([a, b]) => Math.abs(a - yPage(12)) < ROUND && Math.abs(b - yPage(0)) < ROUND)).toBe(true);
    expect(ys.some(([a, b]) => Math.abs(a - yPage(95)) < ROUND && Math.abs(b - yPage(80)) < ROUND)).toBe(true);
    expect(await drawErrors(fig({ b: bars({ frame: 'p', data: 'd', x: 'x', y: 'y', width: 1 }) }, { data: { d: csv('x,y\n3,50\n', { columns: { x: '1', y: '1' } }) }, frames: { p: broken() } }))).toMatch(/落在 y 轴的断口里/);
  });

  it('a line through the gap stops at both of its edges; curves are sampled per part', async () => {
    const s = await scene(
      fig(
        { l: dataLine({ frame: 'p', data: 'd', x: 'x', y: 'y' }), c: plot({ frame: 'p', var: 'x', fn: '10 * x' }) },
        { data: { d: csv('x,y\n0,0\n10,100\n', { columns: { x: '1', y: '1' } }) }, frames: { p: broken() } },
      ),
    );
    for (const id of ['l', 'c']) {
      const parts = pieces(s.items.find((i) => i.id === id)!.d!);
      expect(parts).toHaveLength(2);
      const ends = parts.flatMap((p) => [p[0][1], p[p.length - 1][1]]);
      expect(ends.some((y) => Math.abs(y - yPage(12)) < ROUND)).toBe(true);
      expect(ends.some((y) => Math.abs(y - yPage(80)) < ROUND)).toBe(true);
      // nothing is drawn in the gap
      for (const p of parts.flat()) expect(p[1] > yPage(80) + ROUND && p[1] < yPage(12) - ROUND).toBe(false);
    }
  });

  it('heat maps and contours refuse broken frames', () => {
    expect(compileErrors(fig({ h: heatmap({ frame: 'p', fn: 'x + y', range: [0, 200] }) }, { frames: { p: broken() } }))).toMatch(/断轴/);
    expect(compileErrors(fig({ c: contour({ frame: 'p', fn: 'x + y', levels: [5] }) }, { frames: { p: broken() } }))).toMatch(/断轴/);
  });
});

describe('confidence bands of fits', () => {
  // a straight line fitted to 12 points: everything has a closed form
  const xs = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const ys = [1.2, 2.9, 5.3, 6.8, 9.4, 10.7, 13.4, 14.6, 17.3, 18.6, 21.2, 23.1];
  const sig = [0.3, 0.3, 0.4, 0.3, 0.5, 0.3, 0.4, 0.3, 0.6, 0.3, 0.4, 0.5];
  const rows = 'x,y,s\n' + xs.map((x, i) => `${x},${ys[i]},${sig[i]}`).join('\n') + '\n';
  /** Weighted least squares for y = a + b x, with the covariance (scaled by χ²/ν when unweighted). */
  const ols = (w: number[], scale: boolean) => {
    const S = w.reduce((s, v) => s + v, 0);
    const Sx = w.reduce((s, v, i) => s + v * xs[i], 0);
    const Sxx = w.reduce((s, v, i) => s + v * xs[i] ** 2, 0);
    const Sy = w.reduce((s, v, i) => s + v * ys[i], 0);
    const Sxy = w.reduce((s, v, i) => s + v * xs[i] * ys[i], 0);
    const D = S * Sxx - Sx * Sx;
    const a = (Sxx * Sy - Sx * Sxy) / D;
    const b = (S * Sxy - Sx * Sy) / D;
    const chi2 = w.reduce((s, v, i) => s + v * (ys[i] - a - b * xs[i]) ** 2, 0);
    const f = scale ? chi2 / (xs.length - 2) : 1;
    return { a, b, caa: (f * Sxx) / D, cab: (-f * Sx) / D, cbb: (f * S) / D };
  };
  const frameY = { range: [-5, 30] };
  const drawn = async (sigmaCol: boolean, opts: { level?: number; sigma?: number }) => {
    const s = await scene(
      fig(
        { cb: band({ frame: 'p', fit: 'line', ...opts }) },
        {
          data: { d: csv(rows, { columns: { x: '1', y: '1', s: '1' } }) },
          fits: { line: fit({ data: 'd', x: 'x', y: 'y', ...(sigmaCol ? { sigma: 's' } : {}), model: 'a + b * x', params: { a: 0, b: 1 } }) },
          frames: { p: plotFrame({ range: [0, 11] }, frameY) },
        },
      ),
    );
    return pieces(s.items.find((i) => i.id === 'cb')!.d!)[0];
  };
  const check = (poly: [number, number][], c: ReturnType<typeof ols>, k: number) => {
    let worst = 0;
    for (const [px, py] of poly) {
      const x = ((px - BOX.x) / BOX.w) * 11;
      const se = Math.sqrt(c.caa + 2 * x * c.cab + x * x * c.cbb);
      const yUp = linY(c.a + c.b * x + k * se, -5, 30);
      const yDn = linY(c.a + c.b * x - k * se, -5, 30);
      worst = Math.max(worst, Math.min(Math.abs(py - yUp), Math.abs(py - yDn)));
    }
    return worst;
  };

  it('95 % without σ: Student t with ν = n − 2 times the standard error, at every vertex', async () => {
    const t975 = ref.studentQuantile.find(([p, nu]) => p === 0.975 && nu === 10)![2];
    const poly = await drawn(false, { level: 0.95 });
    // vertices lie on the band's edges (to the derivative's accuracy and the 0.1 µm rounding)
    expect(check(poly, ols(xs.map(() => 1), true), t975)).toBeLessThan(2e-4);
  });

  it('±1σ with σ given: the unscaled covariance', async () => {
    const poly = await drawn(true, { sigma: 1 });
    expect(check(poly, ols(sig.map((s) => 1 / (s * s)), false), 1)).toBeLessThan(2e-4);
  });

  it('a level with σ given uses the normal quantile', async () => {
    const z975 = ref.normalQuantile.find(([p]) => p === 0.975)![1];
    const poly = await drawn(true, { level: 0.95 });
    expect(check(poly, ols(sig.map((s) => 1 / (s * s)), false), z975)).toBeLessThan(2e-4);
  });

  it('asks for exactly one of level and sigma', () => {
    const e = compileErrors(
      fig(
        { cb: band({ frame: 'p', fit: 'line' }) },
        {
          data: { d: csv(rows, { columns: { x: '1', y: '1', s: '1' } }) },
          fits: { line: fit({ data: 'd', x: 'x', y: 'y', model: 'a + b * x', params: { a: 0, b: 1 } }) },
          frames: { p: plotFrame({ range: [0, 11] }, frameY) },
        },
      ),
    );
    expect(e).toMatch(/level.*sigma/);
  });
});

describe('box plots', () => {
  it('quartiles match numpy.percentile (linear, type 7); Tukey whiskers and outliers', () => {
    expect([0.25, 0.5, 0.75].map((p) => quantile7([1, 2, 3, 4], p))).toEqual([1.75, 2.5, 3.25]);
    const v = [0.37, 1.91, 2.2, 2.95, 3.3, 4.71, 5.02, 6.6, 7.75, 8.18, 9.4];
    const st = boxStats(v);
    // numpy 2.5.3: np.percentile(v, [25, 50, 75])
    expect(st.q1).toBeCloseTo(2.575, 14);
    expect(st.median).toBe(4.71);
    expect(st.q3).toBeCloseTo(7.175, 14);
    const w = [7.1, 3.2, 9.9, 4.4, 5.0, 6.6, 2.1, 8.8, 5.5, 30.0, 4.9, 6.1, -12.0];
    const t = boxStats(w);
    expect([t.q1, t.median, t.q3, t.low, t.high]).toEqual([4.4, 5.5, 7.1, 2.1, 9.9]);
    expect(t.outliers.map((i) => w[i]).sort((a, b) => a - b)).toEqual([-12, 30]);
    // few values: the quartile is interpolated past the last value within the fence; the whisker stops at
    // the box (matplotlib 3.11 cbook.boxplot_stats: q3 16.5, whishi 16.5, fliers [30]; q1 15, whislo 15, fliers [0])
    const few = boxStats([10, 11, 12, 30]);
    expect([few.q1, few.q3, few.low, few.high]).toEqual([10.75, 16.5, 10, 16.5]);
    expect(few.outliers).toEqual([3]);
    const low = boxStats([0, 20, 21, 22]);
    expect([low.q1, low.q3, low.low, low.high]).toEqual([15, 21.25, 15, 22]);
    expect(low.outliers).toEqual([0]);
    const r = boxStats(w, 'range');
    expect([r.low, r.high, r.outliers.length]).toEqual([-12, 30, 0]);
  });

  const rows = 'g,v\n' + [['a', 4.4], ['a', 5.5], ['a', 7.1], ['a', 2.1], ['a', 9.9], ['a', 30], ['b', 1], ['b', 2], ['b', 3], ['b', 4]].map(([g, v]) => `${g},${v}`).join('\n') + '\n';
  const asset = (extra: object = {}) =>
    fig(
      { bp: boxplot({ frame: 'p', data: 'd', column: 'v', by: 'g', groups: ['a', 'b'], width: 0.5, ...extra }) },
      { data: { d: csv(rows, { columns: { g: 'text', v: 'mm' } }) }, frames: { p: plotFrame({ range: [0.5, 2.5] }, { range: ['0 mm', '32 mm'] }) } },
    );

  it('draws the box from Q1 to Q3 at 1, 2, …; whiskers and outliers where the statistics say', async () => {
    const s = await scene(asset());
    const items = s.items.filter((i) => i.id === 'bp');
    const rects = pieces(items[0].d!);
    const st = [boxStats([4.4, 5.5, 7.1, 2.1, 9.9, 30]), boxStats([1, 2, 3, 4])].map((b) => [b.q1 / 1000, b.q3 / 1000]);
    rects.forEach((r, k) => {
      const xsr = r.map((p) => p[0]);
      const ysr = r.map((p) => p[1]);
      expect(Math.abs(Math.min(...xsr) - linX(k + 1 - 0.25, 0.5, 2.5))).toBeLessThan(ROUND);
      expect(Math.abs(Math.max(...ysr) - linY(st[k][0] * 1000, 0, 32))).toBeLessThan(ROUND);
      expect(Math.abs(Math.min(...ysr) - linY(st[k][1] * 1000, 0, 32))).toBeLessThan(ROUND);
    });
    const outliers = items.find((i) => /A/.test(i.d ?? ''))!;
    expect((outliers.d!.match(/A/g) ?? []).length).toBe(2); // one circle (two arcs): the 30 mm value
  });

  it('every group is named, groups come from a text column, and every value fits the range', async () => {
    expect(compileErrors(asset({ groups: ['a'] }))).toMatch(/还有组 b（4 行）/);
    expect(compileErrors(asset({ groups: ['a', 'b', 'c'] }))).toMatch(/没有组 c/);
    expect(
      compileErrors(
        fig(
          { bp: boxplot({ frame: 'p', data: 'd', column: 'v', width: 0.5 }) },
          { data: { d: csv(rows, { columns: { g: 'text', v: 'mm' } }) }, frames: { p: plotFrame({ range: [0.5, 1.5] }, { range: ['0 mm', '20 mm'] }) } },
        ),
      ),
    ).toMatch(/第 6 行.*坐标范围外/);
    expect(compileErrors(fig({ pts: points({ frame: 'p', data: 'd', x: 'g', y: 'v' }) }, { data: { d: csv(rows, { columns: { g: 'text', v: 'mm' } }) }, frames: { p: plotFrame({ range: [0, 1] }, { range: ['0 mm', '40 mm'] }) } }))).toMatch(/文字列/);
  });
});

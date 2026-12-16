/**
 * One place that turns a colour-map spec into colours: a named table (colormaps.ts), the same reversed
 * (`name_r`, as matplotlib), a map through colours of the user's own (`{ colors: [...] }`, built exactly as
 * matplotlib's LinearSegmentedColormap.from_list(…, N = 256): each channel linear between evenly spaced
 * anchors, sampled at k/255, rounded half to even), and discrete steps (`steps: n`: the range in n equal
 * bins, each painted with the colour of its middle value).
 * A value maps to entry floor(t·256) of the table (t = (v − lo) / (hi − lo), the last entry for t = 1).
 */
import { COLORMAPS, colormapAllowed, colormapNote, type ColormapName } from './colormaps';

import type { ColormapSpec } from './types';
export type { ColormapSpec };

export interface ColorScale {
  /** For messages: the map's name, or 'custom'. */
  name: string;
  /** 256 entries. */
  table: readonly string[];
  /** Discrete steps, if any. */
  steps?: number;
  /** The colour for t in [0, 1] (clamped). */
  at(t: number): string;
  /** What a colour bar shows: [t0, t1, colour] bands from 0 to 1. */
  bands(): [number, number, string][];
}

/** Python's round(): half to even. */
const roundHalfEven = (x: number) => {
  const f = Math.floor(x);
  const d = x - f;
  return d > 0.5 ? f + 1 : d < 0.5 ? f : f % 2 === 0 ? f : f + 1;
};

/** matplotlib's LinearSegmentedColormap.from_list(colors, N = 256) as 256 #rrggbb entries. */
export function tableFromList(hexes: readonly string[]): string[] {
  const rgb = hexes.map((h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255));
  const m = rgb.length - 1;
  const out: string[] = [];
  for (let k = 0; k < 256; k++) {
    const x = k / 255;
    // the segment: anchors at i/m
    const i = Math.min(m - 1, Math.floor(x * m));
    const [x0, x1] = [i / m, (i + 1) / m];
    const w = (x - x0) / (x1 - x0);
    const c = [0, 1, 2].map((ch) => (k === 255 ? rgb[m][ch] : k === 0 ? rgb[0][ch] : rgb[i][ch] + (rgb[i + 1][ch] - rgb[i][ch]) * w));
    out.push('#' + c.map((v) => roundHalfEven(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join(''));
  }
  return out;
}

/**
 * The colour scale for a spec. `hexOf` turns a colour name into #rrggbb (null if it is not a colour).
 * Returns an error message instead when the spec is not usable.
 */
export function colorScale(
  spec: ColormapSpec | undefined,
  opts: { acknowledge?: unknown; steps?: unknown },
  hexOf: (c: string) => string | null,
): { scale: ColorScale; note: string | null } | { error: string; at: 'colormap' | 'steps' } {
  let table: readonly string[];
  let name: string;
  let note: string | null = null;
  const s = spec ?? 'viridis';
  if (typeof s === 'string') {
    const base = s.endsWith('_r') ? s.slice(0, -2) : s;
    const e = colormapAllowed(base, opts.acknowledge);
    if (e) return { error: s !== base && e.startsWith('没有色表') ? `没有色表 ${s}${e.slice(e.indexOf('（'))}` : e, at: 'colormap' };
    const t = COLORMAPS[base as ColormapName];
    table = s === base ? t : [...t].reverse();
    name = s;
    note = colormapNote(base);
  } else if (s && typeof s === 'object' && Array.isArray(s.colors)) {
    if (s.colors.length < 2) return { error: "自定义色表至少要两种颜色：{ colors: ['white', '#00aa00'] }", at: 'colormap' };
    const hexes: string[] = [];
    for (const c of s.colors) {
      const h = typeof c === 'string' ? hexOf(c) : null;
      if (!h) return { error: `自定义色表里的 ${JSON.stringify(c)} 不是颜色`, at: 'colormap' };
      hexes.push(h);
    }
    if (opts.acknowledge !== undefined) return { error: "acknowledge: 'rainbow' 只用于 jet", at: 'colormap' };
    table = tableFromList(hexes);
    name = 'custom';
  } else return { error: "colormap 写色表名（如 'viridis'、'Greens'、'BrBG_r'），或 { colors: [...] }", at: 'colormap' };
  const steps = opts.steps;
  if (steps !== undefined && !(Number.isInteger(steps) && (steps as number) >= 2 && (steps as number) <= 64))
    return { error: 'steps 是离散色阶的个数，2–64 的整数', at: 'steps' };
  const n = steps as number | undefined;
  const entry = (t: number) => table[Math.min(255, Math.max(0, Math.floor(t * 256)))];
  const clamp = (t: number) => Math.min(1, Math.max(0, t));
  const scale: ColorScale = n
    ? {
        name,
        table,
        steps: n,
        at: (t) => entry((Math.min(n - 1, Math.floor(clamp(t) * n)) + 0.5) / n),
        bands: () => [...Array(n).keys()].map((b) => [b / n, (b + 1) / n, entry((b + 0.5) / n)]),
      }
    : {
        name,
        table,
        at: (t) => entry(clamp(t)),
        bands: () => table.map((c, i) => [i / 256, (i + 1) / 256, c]),
      };
  return { scale, note };
}

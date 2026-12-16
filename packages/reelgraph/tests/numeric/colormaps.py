"""Writes src/core/diagram/colormaps.ts from matplotlib's colour tables (256 entries each).

viridis, cividis and magma are CC0 (van der Walt & Smith; Nuñez et al.); coolwarm is
Kenneth Moreland's diverging map. turbo is Google's published 256-entry table (Anton Mikhailov,
2019, Apache-2.0), which matplotlib ships unchanged as _turbo_data (a ListedColormap of 256
entries, so entry k is row k of Google's table). jet is matplotlib's LinearSegmentedColormap:
resampled(256) evaluates its segment data (piecewise linear in each channel) at x = k/255,
k = 0…255 (computed by matplotlib as 255·linspace(0, 1, 256) against the anchors scaled by 255),
exactly as matplotlib builds its own 256-entry lookup table. Every channel is then
rounded to 8 bits: round(c·255), Python's round (half to even: jet has exact halves). Run: python3 tests/numeric/colormaps.py
"""
import json
import matplotlib
from matplotlib import colormaps

NAMES = ['viridis', 'cividis', 'magma', 'coolwarm', 'gray', 'turbo', 'jet',
         # added for the replication benchmark: more perceptually uniform maps, ColorBrewer sequential and
         # diverging maps (LinearSegmentedColormaps sampled at k/255 by resampled(256)), and hot
         'plasma', 'inferno', 'Greens', 'Blues', 'Reds', 'Oranges', 'Purples', 'Greys', 'YlOrRd', 'YlGnBu',
         'BrBG', 'RdBu', 'PiYG', 'PuOr', 'PRGn', 'RdYlBu', 'hot']
lines = [
    '/**',
    ' * Colour tables for heat maps, 256 entries each, generated from matplotlib',
    f' * {matplotlib.__version__} by tests/numeric/colormaps.py (do not edit by hand).',
    ' * viridis, cividis, magma: perceptually uniform (CC0). coolwarm: diverging (Moreland).',
    " * turbo: Google's published table (Mikhailov 2019), as matplotlib ships it (entry k = row k).",
    " * jet: matplotlib's segment data sampled at x = k/255 (k = 0…255), as matplotlib's own table.",
    ' * A value maps to entry floor(t·256), t = (v − lo) / (hi − lo), the last entry for t = 1,',
    ' * exactly as matplotlib looks colours up.',
    ' */',
    'export const COLORMAPS = {',
]
for name in NAMES:
    cm = colormaps[name].resampled(256)
    colours = ['#%02x%02x%02x' % tuple(int(round(c * 255)) for c in cm(i)[:3]) for i in range(256)]
    lines.append(f'  {name}: {json.dumps(colours)},')
lines += ['} as const;', '', 'export type ColormapName = keyof typeof COLORMAPS;', '']
lines += [
    '/** The colour for t in [0, 1] (clamped). */',
    'export function colourAt(name: ColormapName, t: number): string {',
    '  const table = COLORMAPS[name];',
    '  const i = Math.min(255, Math.max(0, Math.floor(t * 256)));',
    '  return table[i];',
    '}',
    '',
]
lines += r"""/**
 * What each map is. `uniform`: equal steps in value are equal steps in perceived colour, and lightness
 * changes monotonically (sequential) or symmetrically from the middle (diverging), so the map can be read
 * in grayscale. Rainbow maps are not: jet has bands of sharp change (false edges) and lightness that rises
 * and falls; turbo removes the bands but its lightness still rises then falls.
 */
export const COLORMAP_INFO: Record<ColormapName, { kind: 'sequential' | 'diverging' | 'rainbow'; uniform: boolean; acknowledge?: 'rainbow' }> = {
  viridis: { kind: 'sequential', uniform: true },
  cividis: { kind: 'sequential', uniform: true },
  magma: { kind: 'sequential', uniform: true },
  coolwarm: { kind: 'diverging', uniform: true },
  gray: { kind: 'sequential', uniform: true },
  turbo: { kind: 'rainbow', uniform: false },
  jet: { kind: 'rainbow', uniform: false, acknowledge: 'rainbow' },
  plasma: { kind: 'sequential', uniform: true },
  inferno: { kind: 'sequential', uniform: true },
  Greens: { kind: 'sequential', uniform: false },
  Blues: { kind: 'sequential', uniform: false },
  Reds: { kind: 'sequential', uniform: false },
  Oranges: { kind: 'sequential', uniform: false },
  Purples: { kind: 'sequential', uniform: false },
  Greys: { kind: 'sequential', uniform: false },
  YlOrRd: { kind: 'sequential', uniform: false },
  YlGnBu: { kind: 'sequential', uniform: false },
  BrBG: { kind: 'diverging', uniform: false },
  RdBu: { kind: 'diverging', uniform: false },
  PiYG: { kind: 'diverging', uniform: false },
  PuOr: { kind: 'diverging', uniform: false },
  PRGn: { kind: 'diverging', uniform: false },
  RdYlBu: { kind: 'diverging', uniform: false },
  hot: { kind: 'sequential', uniform: false },
};

const UNIFORM = 'viridis、cividis、magma';

/**
 * Whether `colormap: name` may be used, given the object's `acknowledge`. Null when allowed, else the
 * error (Chinese). jet needs `acknowledge: 'rainbow'`; `acknowledge` on any other map is an error too,
 * so a consent cannot linger after the map is changed.
 */
export function colormapAllowed(name: string, acknowledge?: unknown): string | null {
  if (!Object.prototype.hasOwnProperty.call(COLORMAPS, name)) return `没有色表 ${name}（有：${Object.keys(COLORMAPS).join('、')}）`;
  const need = COLORMAP_INFO[name as ColormapName].acknowledge;
  if (acknowledge !== undefined && acknowledge !== 'rainbow') return `acknowledge 只能写 'rainbow'（现在是 ${JSON.stringify(acknowledge)}）`;
  if (need && acknowledge !== need)
    return `色表 ${name} 是彩虹色表，不是感知均匀的：亮度随数值忽升忽降，色带交界处会出现数据里没有的“边界”，灰度打印和色觉障碍读者无法读出大小。确实需要（例如与已发表的 ${name} 图逐一对照）时写 acknowledge: 'rainbow'；否则改用 ${UNIFORM}（顺序数据）或 coolwarm（有中点的数据）`;
  if (!need && acknowledge !== undefined) return `acknowledge: 'rainbow' 只用于 jet；色表 ${name} 不需要，请删去`;
  return null;
}

/**
 * The check-report note for a map that is not perceptually uniform (null for the others). jet: it was
 * chosen with consent, so the report states the fact; turbo: allowed freely, the note is a suggestion.
 */
export function colormapNote(name: string): string | null {
  if (name === 'jet') return '色表 jet 不是感知均匀的（彩虹色表）：亮度不随数值单调变化，色带交界会被看成边界；图注里宜说明，读数请依据色条刻度';
  if (name === 'turbo')
    return `色表 turbo 是改进的彩虹色表：没有 jet 的条带，但亮度先升后降（两端暗、中间亮），灰度打印或色觉障碍读者无法按亮度读出大小；数值有顺序时首选 ${UNIFORM}`;
  return null;
}
""".split('\n')
open('src/core/diagram/colormaps.ts', 'w').write('\n'.join(lines))

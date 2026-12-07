"""Writes src/core/diagram/colormaps.ts from matplotlib's colour tables (256 entries each).

viridis, cividis and magma are CC0 (van der Walt & Smith; Nuñez et al.); coolwarm is
Kenneth Moreland's diverging map. Run: python3 tests/numeric/colormaps.py
"""
import json
import matplotlib
from matplotlib import colormaps

NAMES = ['viridis', 'cividis', 'magma', 'coolwarm', 'gray']
lines = [
    '/**',
    ' * Colour tables for heat maps, 256 entries each, generated from matplotlib',
    f' * {matplotlib.__version__} by tests/numeric/colormaps.py (do not edit by hand).',
    ' * viridis, cividis, magma: perceptually uniform (CC0). coolwarm: diverging (Moreland).',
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
open('src/core/diagram/colormaps.ts', 'w').write('\n'.join(lines))

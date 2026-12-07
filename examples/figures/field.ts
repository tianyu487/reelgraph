import { axes, colorbar, contour, diagram, frame, heatmap, inside, noOverlap, param } from 'reelgraph/diagram';

/**
 * The potential of two opposite point charges (softened at the charges) in the
 * plane: a heat map with a colour bar, and equipotential lines. The colour range
 * must cover every value drawn; contour lines stay within 0.01 mm of the level.
 */
const phi = 'q * (1 / sqrt((x - d)^2 + y^2 + s^2) - 1 / sqrt((x + d)^2 + y^2 + s^2)) * 1 m';

export const field = diagram({
  label: '电偶极子的电势',
  size: { width: 89, height: 59, unit: 'mm' },
  alt: '一对等量异号点电荷在平面内的电势分布（热图）和等势线，右侧为色标。',
  params: {
    d: param(0.4, 'm', { min: 0.1, max: 0.8, label: '半间距 d' }),
    q: param(1, '', { fixed: true }),
    s: param(0.1, 'm', { fixed: true, label: '软化长度' }),
  },
  style: { textSize: 7 },
  frames: { p: frame({ box: [14, 4, 52, 46], x: { range: ['-1 m', '1 m'] }, y: { range: ['-1 m', '1 m'] } }) },
  objects: {
    map: heatmap({ frame: 'p', fn: phi, cells: [130, 115], range: [-10, 10], colormap: 'coolwarm' }),
    lines: contour({ frame: 'p', fn: phi, levels: [-4, -2, -1, -0.5, 0, 0.5, 1, 2, 4], stroke: 'black', width: 0.3 }),
    ax: axes({ frame: 'p', x: { unit: 'm', ticks: '0.5 m', title: '$x$ / m' }, y: { unit: 'm', ticks: '0.5 m', title: '$y$ / m' } }),
    bar: colorbar({ of: 'map', box: [70, 4, 3, 46], ticks: 5, title: '电势（任意单位）', size: 6.5 }),
  },
  checks: [inside(['ax', 'bar']), noOverlap(['ax', 'bar'])],
});

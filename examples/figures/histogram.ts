import { axes, csv, diagram, frame, histogram as hist, inside, legend, plot } from 'reelgraph/diagram';
import raw from './data/diameters.csv?raw';

/**
 * Histogram of 400 measured diameters as a probability density, with the normal
 * distribution of the stated mean and width over it. Every value must fall in a
 * bin; the bar heights are exact counts / (n · bin width).
 */
export const histogram = diagram({
  label: '直径分布直方图',
  size: { width: 89, height: 54, unit: 'mm' },
  alt: '400 个直径测量值的直方图（概率密度），叠加均值 5.0 mm、标准差 0.8 mm 的正态分布曲线。',
  data: { d: csv(raw, { columns: { d: 'mm' }, source: 'data/diameters.csv（合成示例）' }) },
  style: { textSize: 7 },
  frames: { p: frame({ box: [14, 4, 71, 40], x: { range: ['2 mm', '8 mm'] }, y: { range: ['0 mm^-1', '0.6 mm^-1'] } }) },
  objects: {
    bars: hist({ frame: 'p', data: 'd', column: 'd', bins: { from: '2 mm', to: '8 mm', width: '0.25 mm' }, density: true, fill: '#9ecae1', stroke: 'blue', width: 0.25 }),
    pdf: plot({ frame: 'p', var: 'u', fn: 'exp(-(u - 5 mm)^2 / (2 * (0.8 mm)^2)) / (sqrt(2 * pi) * 0.8 mm)', stroke: 'red', width: 0.8 }),
    ax: axes({ frame: 'p', x: { unit: 'mm', ticks: '1 mm', title: '直径 / mm' }, y: { unit: 'mm^-1', ticks: '0.2 mm^-1', minor: 2, title: '概率密度 / (1/mm)' } }),
    key: legend({ at: ['17 mm', '6 mm'], size: 6.5, entries: [{ of: 'bars', text: '测量（n = 400）' }, { of: 'pdf', text: '正态分布' }] }),
  },
  checks: [inside(['ax', 'bars', 'pdf', 'key'])],
});

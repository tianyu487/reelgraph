import {
  axes,
  band,
  bars,
  boxplot,
  csv,
  diagram,
  fit,
  frame,
  inside,
  legend,
  noOverlap,
  panelLabels,
  plot,
  points,
} from 'reelgraph/diagram';
import counts from './data/counts.csv?raw';
import groups from './data/groups.csv?raw';
import osc from './data/oscillation.csv?raw';

/**
 * A two-column figure of four panels: (a) a fit with its 95 % confidence band and (c) its
 * residuals on the same time axis; (b) box plots of three groups; (d) bars on a broken y axis.
 * The layout places the axes boxes: it measures the tick labels, titles and letters around each
 * panel, gives every column and row the room its widest panel needs, and makes the boxes of a
 * column (and of a row) line up exactly. Residuals get a lower row than the fit.
 */

export const multipanel = diagram({
  label: '组图示例',
  size: { width: 183, height: 111, unit: 'mm' },
  style: { textSize: 7 },
  alt: '四个面板：(a) 阻尼振动拟合与 95% 置信带；(b) 三组的箱线图；(c) 拟合残差；(d) 断开 y 轴的柱状图。',
  data: {
    run: csv(osc, { columns: { t: 's', x: 'cm', dx: 'cm' }, source: 'data/oscillation.csv（合成示例）' }),
    g: csv(groups, { columns: { g: 'text', v: 'mg' }, source: 'data/groups.csv（合成示例）' }),
    c: csv(counts, { columns: { k: '1', n: '1', e: '1' }, source: 'data/counts.csv（合成示例）' }),
  },
  fits: {
    damp: fit({
      data: 'run',
      x: 't',
      y: 'x',
      sigma: 'dx',
      model: 'A * exp(-gamma * t) * cos(omega * t + phi)',
      params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' },
    }),
  },
  layout: { cols: [1, 1], rows: [1.6, 1], gap: [7, 5], cells: { a: [0, 0], b: [0, 1], c: [1, 0], d: [1, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0 s', '4.2 s'] }, y: { range: ['-2 cm', '3 cm'] } }),
    b: frame({ cell: 'b', x: { range: [0.4, 3.6] }, y: { range: ['0 mg', '30 mg'] } }),
    c: frame({ cell: 'c', x: { same: 'a' }, y: { range: ['-0.15 cm', '0.15 cm'] } }),
    d: frame({ cell: 'd', x: { range: [0.3, 6.7] }, y: { range: [0, 100], breaks: [[15, 80]] } }),
  },
  objects: {
    fitBand: band({ frame: 'a', fit: 'damp', level: 0.95, fill: 'blue' }),
    fitCurve: plot({ frame: 'a', fit: 'damp', stroke: 'blue', width: 0.7 }),
    data: points({ frame: 'a', data: 'run', x: 't', y: 'x', size: 2 }),
    axA: axes({ frame: 'a', x: { unit: 's', ticks: '1 s', labels: false }, y: { unit: 'cm', ticks: '1 cm', title: '$x$ / cm' } }),
    key: legend({ frame: 'a', at: ['2.75 s', '2.85 cm'], size: 6.5, entries: [{ of: 'data', text: '测量' }, { of: 'fitCurve', text: '拟合' }, { of: 'fitBand', text: '95% 置信带' }] }),

    residuals: points({ frame: 'c', data: 'run', x: 't', y: 'x', residual: 'damp', size: 2 }),
    axC: axes({ frame: 'c', x: { unit: 's', ticks: '1 s', title: '$t$ / s' }, y: { unit: 'cm', ticks: '0.1 cm', title: '残差 / cm' } }),

    boxes: boxplot({ frame: 'b', data: 'g', column: 'v', by: 'g', groups: ['ctrl', 'low', 'high'], width: 0.5, fill: 'sky' }),
    axB: axes({ frame: 'b', x: { categories: ['对照', '低剂量', '高剂量'] }, y: { unit: 'mg', ticks: '10 mg', title: '质量 / mg' } }),

    counts: bars({ frame: 'd', data: 'c', x: 'k', y: 'n', yerr: 'e', width: 0.6, fill: 'orange' }),
    axD: axes({ frame: 'd', x: { ticks: 1, title: '样品' }, y: { ticks: 5, title: '计数' } }),

    letters: panelLabels({ of: ['axA', 'axB', 'axC', 'axD'] }),
  },
  checks: [
    inside(['axA', 'axB', 'axC', 'axD', 'key', 'letters']),
    noOverlap(['axA', 'axB']),
    noOverlap(['axC', 'axD']),
  ],
});

import { axes, csv, diagram, fit, frame, inside, label, line, noOverlap, plot, points } from 'reelgraph/diagram';
import raw from './data/oscillation.csv?raw';

/**
 * A damped oscillation fitted to (synthetic) measurements with error bars:
 * data and fitted curve above, residuals below. The parameters and their
 * uncertainties in the legend are computed, never typed in.
 */
export const fitting = diagram({
  label: '阻尼振动拟合',
  size: { width: 120, height: 85, unit: 'mm' },
  alt: '阻尼振动的测量点（带 ±1σ 误差棒）和最小二乘拟合曲线，下方是残差。',
  data: {
    run: csv(raw, { columns: { t: 's', x: 'cm', dx: 'cm' }, source: 'data/oscillation.csv（合成示例）' }),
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
  frames: {
    // plot frames with the scales the figure always had: 1 s = 23 mm; 1 cm = 8 mm above, 50 mm below
    top: frame({ box: [16, 9, 98.9, 40], x: { range: ['0 s', '4.3 s'] }, y: { range: ['-2 cm', '3 cm'] } }),
    bottom: frame({ box: [16, 57, 98.9, 15], x: { same: 'top' }, y: { range: ['-0.15 cm', '0.15 cm'] } }),
  },
  objects: {
    axes: axes({
      frame: 'top',
      x: { ticks: '1 s', unit: 's', format: '.0f', labels: false },
      y: { ticks: '1 cm', unit: 'cm', format: '.0f', title: '$x$ / cm' },
    }),
    data: points({ frame: 'top', data: 'run', x: 't', y: 'x', yerr: 'dx', stroke: 'red', size: 2.6 }),
    curve: plot({ frame: 'top', fit: 'damp', stroke: 'blue', width: 0.8 }),
    resAxes: axes({
      frame: 'bottom',
      x: { ticks: '1 s', unit: 's', format: '.0f', title: '$t$ / s' },
      y: { ticks: '0.1 cm', unit: 'cm', format: '.1f', title: '残差 / cm' },
    }),
    zero: line({ frame: 'bottom', from: [0, 0], to: ['4.3 s', 0], stroke: 'gray', dash: true, width: 0.4 }),
    residuals: points({ frame: 'bottom', data: 'run', x: 't', y: 'x', yerr: 'dx', residual: 'damp', stroke: 'red', size: 2.6 }),
    legendModel: label({ at: ['64 mm', '6 mm'], text: '$x = A e^{-\\gamma t}\\cos(\\omega t + \\varphi)$', size: 7.5, color: 'blue' }),
    legendGamma: label({ at: ['64 mm', '11.5 mm'], text: '$\\gamma$ = {gamma in 1/s:u}，$\\omega$ = {omega in rad/s:u}', size: 7.5 }),
    legendChi: label({ at: ['64 mm', '16.5 mm'], text: '$\\chi^2/\\nu$ = {damp_redchi2:.2f}（$\\nu$ = {damp_dof:.0f}）', size: 7.5 }),
    legendMethod: label({ at: ['64 mm', '21.5 mm'], text: '{damp:method_zh}', size: 6.5, color: 'gray' }),
    legendSynthetic: label({ at: ['64 mm', '25.5 mm'], text: '测量点为合成示例', size: 6.5, color: 'gray' }),
  },
  checks: [
    inside(['axes', 'data', 'curve', 'resAxes', 'residuals', 'legendModel', 'legendGamma', 'legendChi', 'legendMethod', 'legendSynthetic']),
    noOverlap(['legendModel', 'legendGamma', 'legendChi', 'legendMethod', 'legendSynthetic']),
    noOverlap(['axes', 'resAxes']),
  ],
});

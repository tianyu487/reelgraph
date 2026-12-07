import { axes, csv, diagram, frame, inside, legend, param, plot, points } from 'reelgraph/diagram';
import raw from './data/damped.csv?raw';

/** A damped oscillation: the model curve, its envelope and (synthetic) measured points. */
export const damped = diagram({
  label: '阻尼振动',
  size: { width: 120, height: 70, unit: 'mm' },
  alt: '阻尼振动的位移随时间变化：理论曲线、包络线和测量点。',
  params: {
    A: param(2.5, 'cm', { min: 0.5, max: 3, label: '初始振幅' }),
    gamma: param(0.45, '1/s', { min: 0, max: 2, label: '阻尼系数' }),
    T0: param(1.6, 's', { min: 0.5, max: 3, label: '周期' }),
  },
  derived: {
    omega: '2 * pi / T0',
  },
  data: {
    run: csv(raw, { columns: { t: 's', x: 'cm' }, source: 'data/damped.csv（合成示例）' }),
  },
  frames: {
    // 1 s = 24 mm, 1 cm = 7.33 mm; the legend sits above the box, where no curve can reach it at any γ
    plot: frame({ box: [16, 14, 98.4, 44], x: { range: ['0 s', '4.1 s'] }, y: { range: ['-3 cm', '3 cm'] } }),
  },
  objects: {
    axes: axes({
      frame: 'plot',
      x: { ticks: '1 s', unit: 's', format: '.0f', title: '$t$ / s' },
      y: { ticks: '1 cm', unit: 'cm', format: '.0f', title: '$x$ / cm' },
    }),
    upper: plot({ frame: 'plot', fn: 'A * exp(-gamma * u)', var: 'u', range: ['0 s', '4 s'], stroke: 'gray', dash: true, width: 0.4 }),
    lower: plot({ frame: 'plot', fn: '-A * exp(-gamma * u)', var: 'u', range: ['0 s', '4 s'], stroke: 'gray', dash: true, width: 0.4 }),
    model: plot({ frame: 'plot', fn: 'A * exp(-gamma * u) * cos(omega * u)', var: 'u', range: ['0 s', '4 s'], stroke: 'blue', width: 0.8 }),
    measured: points({ frame: 'plot', data: 'run', x: 't', y: 'x', stroke: 'red', size: 3.5 }),
    legendData: legend({ at: ['72 mm', '3 mm'], size: 7, entries: [{ of: 'model', text: '$x = A e^{-\\gamma t}\\cos\\omega t$' }, { of: 'measured', text: '测量点（合成示例）' }] }),
  },
  checks: [inside(['axes', 'model', 'measured', 'legendData'])],
});

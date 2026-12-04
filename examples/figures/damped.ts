import { axes, csv, diagram, frame, inside, label, noOverlap, param, plot, points } from 'reelgraph/diagram';
import raw from './data/damped.csv?raw';

/** A damped oscillation: the model curve, its envelope and (synthetic) measured points. */
export const damped = diagram({
  label: '阻尼振动',
  size: { width: 120, height: 66, unit: 'mm' },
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
    plot: frame({ origin: [16, 34], scale: { x: '1 s = 24 mm', y: '1 cm = 8 mm' }, yUp: true }),
  },
  objects: {
    axes: axes({
      frame: 'plot',
      x: { range: ['0 s', '4.1 s'], ticks: '1 s', unit: 's', format: '.0f', title: '$t$ / s' },
      y: { range: ['-3 cm', '3 cm'], ticks: '1 cm', unit: 'cm', format: '.0f', title: '$x$ / cm' },
    }),
    upper: plot({ frame: 'plot', fn: 'A * exp(-gamma * u)', var: 'u', range: ['0 s', '4 s'], stroke: 'gray', dash: true, width: 0.4 }),
    lower: plot({ frame: 'plot', fn: '-A * exp(-gamma * u)', var: 'u', range: ['0 s', '4 s'], stroke: 'gray', dash: true, width: 0.4 }),
    model: plot({ frame: 'plot', fn: 'A * exp(-gamma * u) * cos(omega * u)', var: 'u', range: ['0 s', '4 s'], stroke: 'blue', width: 0.8 }),
    measured: points({ frame: 'plot', data: 'run', x: 't', y: 'x', stroke: 'red', size: 3.5 }),
    legendModel: label({ at: ['86 mm', '8 mm'], text: '$x = A e^{-\\gamma t}\\cos\\omega t$', size: 8, color: 'blue' }),
    legendData: label({ at: ['86 mm', '14 mm'], text: '测量点（示例）', size: 8, color: 'red' }),
  },
  checks: [inside(['axes', 'model', 'measured', 'legendModel', 'legendData']), noOverlap(['legendModel', 'legendData'])],
});

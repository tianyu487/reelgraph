import { axes, callout, diagram, directLabels, frame, param, plot } from 'reelgraph/diagram';

/**
 * First-order decay at three rate constants, named by their half-lives (t½ = ln 2 / k, computed) at the
 * ends of their curves instead of a legend, with a callout where the middle one reaches c0/2. A one-cell layout
 * leaves the axes exactly the room their numbers and titles need.
 */
export const kinetics = diagram({
  label: '一级反应动力学',
  preset: 'nature-single',
  alt: '三条一级衰减曲线 c(t) = c0·exp(−kt)，k 分别为 0.2、0.5、1.2 每分钟，半衰期直接写在曲线末端；箭头标出中间一条降到一半的位置。',
  size: { width: 89, height: 58, unit: 'mm' },
  style: { textSize: 6 },
  params: {
    c0: param(1, 'mol/L', { min: 0.5, max: 1, label: '初始浓度' }),
    k1: param(0.2, '1/min', { min: 0.1, max: 0.3, label: '速率常数 1' }),
    k2: param(0.5, '1/min', { min: 0.4, max: 0.6, label: '速率常数 2' }),
    k3: param(1.2, '1/min', { min: 1, max: 1.5, label: '速率常数 3' }),
  },
  derived: {
    h1: { expr: 'ln(2) / k1', unit: 'min', label: '半衰期 1' },
    h2: { expr: 'ln(2) / k2', unit: 'min', label: '半衰期 2' },
    h3: { expr: 'ln(2) / k3', unit: 'min', label: '半衰期 3' },
  },
  layout: { cells: { a: [0, 0] }, margin: [1, 1, 1, 1] },
  frames: { a: frame({ cell: 'a', x: { range: ['0 min', '10 min'] }, y: { range: ['0 mol/L', '1 mol/L'] } }) },
  objects: {
    slow: plot({ frame: 'a', var: 'u', fn: 'c0 * exp(-k1 * u)', range: ['0 min', '10 min'], stroke: 'blue', width: 0.8 }),
    mid: plot({ frame: 'a', var: 'u', fn: 'c0 * exp(-k2 * u)', range: ['0 min', '10 min'], stroke: 'gray', width: 0.8, dash: true }),
    fast: plot({ frame: 'a', var: 'u', fn: 'c0 * exp(-k3 * u)', range: ['0 min', '10 min'], stroke: 'black', width: 0.8 }),
    ax: axes({ frame: 'a', x: { unit: 'min', ticks: '2 min', title: '时间 / min' }, y: { unit: 'mol/L', ticks: '0.2 mol/L', title: '浓度 / (mol/L)' } }),
    names: directLabels({
      frame: 'a',
      entries: [
        { of: 'slow', text: '$t_{1/2}$ = {h1 in min:.1f}' },
        { of: 'mid', text: '$t_{1/2}$ = {h2 in min:.2f}' },
        { of: 'fast', text: '$t_{1/2}$ = {h3 in min:.2f}' },
      ],
    }),
    halfLife: callout({ frame: 'a', to: ['h2', 'c0 / 2'], text: '$c_0/2$' }),
  },
});

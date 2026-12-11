import { axes, csv, diagram, fit, frame, label, line, param, plot, points, rect } from 'reelgraph/diagram';
import raw from '../../figures/data/oscillation.csv?raw';

/**
 * Chapter 2: a fit built up step by step, from the same measurements as examples/figures/fitting.ts.
 * Three diagrams on one 16:9 page with the same frames, stacked in the video: the data and the curve
 * (fitBase), the results (fitText) and the residuals (fitRes). Two parameters animate fitBase: a white
 * curtain uncovers the points left to right (tData), and the fitted curve is drawn up to tEnd.
 */
const page = { width: 160, height: 90, unit: 'mm' } as const;
const data = { run: csv(raw, { columns: { t: 's', x: 'cm', dx: 'cm' }, source: 'examples/figures/data/oscillation.csv（合成示例）' }) };
const fits = {
  damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)', params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }),
};
const frames = {
  top: frame({ box: [20, 4, 128, 52], x: { range: ['0 s', '4.3 s'] }, y: { range: ['-2 cm', '4 cm'] } }),
  bottom: frame({ box: [20, 63, 128, 13], x: { same: 'top' }, y: { range: ['-0.15 cm', '0.15 cm'] } }),
};
const style = { textSize: 11 };

export const fitBase = diagram({
  label: '第 2 章：数据与拟合曲线',
  alt: '阻尼振动的测量点（误差棒 ±1σ）从左到右出现，随后拟合曲线从左到右画出。合成示例数据。',
  size: page,
  style,
  data,
  fits,
  frames,
  params: {
    tData: param(4.4, 's', { min: 0, max: 4.4, label: '已显示的数据到' }),
    tEnd: param(4.3, 's', { min: 0.01, max: 4.3, label: '曲线画到' }),
  },
  objects: {
    pts: points({ frame: 'top', data: 'run', x: 't', y: 'x', yerr: 'dx', stroke: 'red', size: 3.5 }),
    // the curtain: white, over the points not yet shown (overlap: true says it hides them on purpose)
    curtain: rect({ frame: 'top', center: ['(tData + 4.5 s) / 2', '1 cm'], size: ['4.5 s - tData', '6.2 cm'], fill: 'white', stroke: 'none', overlap: true } as never),
    curve: plot({ frame: 'top', fit: 'damp', range: ['0 s', 'tEnd'], stroke: 'blue', width: 1.5 }),
    ax: axes({ frame: 'top', x: { ticks: '1 s', unit: 's', format: '.0f', labels: false }, y: { ticks: '1 cm', unit: 'cm', format: '.0f', title: '位移 $x$ / cm' } }),
  },
});

export const fitText = diagram({
  label: '第 2 章：拟合结果',
  alt: '拟合模型和拟合得到的阻尼系数、角频率（含不确定度）、约化卡方。',
  size: page,
  style,
  data,
  fits,
  frames,
  objects: {
    model: label({ frame: 'top', at: ['2.05 s', '3.8 cm'], text: '$x = A e^{-\\gamma t}\\cos(\\omega t + \\varphi)$', anchor: 'start', baseline: 'top', color: 'blue' }),
    gamma: label({ frame: 'top', at: ['2.05 s', '3.15 cm'], text: '$\\gamma$ = {gamma in 1/s:u}', anchor: 'start', baseline: 'top' }),
    omega: label({ frame: 'top', at: ['2.05 s', '2.6 cm'], text: '$\\omega$ = {omega in rad/s:u}', anchor: 'start', baseline: 'top' }),
    chi: label({ frame: 'top', at: ['2.05 s', '2.05 cm'], text: '$\\chi^2/\\nu$ = {damp_redchi2:.2f}（$\\nu$ = {damp_dof:.0f}）', anchor: 'start', baseline: 'top' }),
    method: label({ frame: 'top', at: ['2.05 s', '1.5 cm'], text: '{damp:method_zh}；测量点为合成示例', size: 8, anchor: 'start', baseline: 'top', color: 'gray' }),
  },
});

export const fitRes = diagram({
  label: '第 2 章：残差',
  alt: '残差（测量值减拟合值）和零线，点都落在 ±0.15 cm 内。',
  size: page,
  style,
  data,
  fits,
  frames,
  objects: {
    zero: line({ frame: 'bottom', from: [0, 0], to: ['4.3 s', 0], stroke: 'gray', dash: true, width: 0.5 }),
    res: points({ frame: 'bottom', data: 'run', x: 't', y: 'x', yerr: 'dx', residual: 'damp', stroke: 'red', size: 3 }),
    ax: axes({ frame: 'bottom', x: { ticks: '1 s', unit: 's', format: '.0f', title: '时间 $t$ / s' }, y: { ticks: '0.1 cm', unit: 'cm', format: '.1f', title: '残差 / cm' } }),
  },
});

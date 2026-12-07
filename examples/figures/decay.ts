import { axes, band, csv, diagram, frame, inside, legend, param, points } from 'reelgraph/diagram';
import raw from './data/decay.csv?raw';

/**
 * A decay on a log intensity axis: measured points with their 95 % interval as a
 * band, and the model exp(−t/τ) with ±20 % as a second band. Rows outside the
 * range or ≤ 0 would be reported, not dropped.
 */
export const decay = diagram({
  label: '衰减与置信带',
  size: { width: 89, height: 54, unit: 'mm' },
  alt: '对数纵轴上的指数衰减：测量点和 95% 区间（蓝色带），以及模型 ±20%（橙色带）。',
  params: { tau: param(1.6, 's', { min: 0.5, max: 4, label: '时间常数 τ' }) },
  data: { r: csv(raw, { columns: { t: 's', m: '1', lo: '1', hi: '1' }, source: 'data/decay.csv（合成示例）' }) },
  style: { textSize: 7 },
  frames: { p: frame({ box: [14, 4, 71, 40], x: { range: ['0 s', '5 s'] }, y: { range: [0.01, 2], log: true } }) },
  objects: {
    model: band({ frame: 'p', var: 't', fn: ['0.8 * exp(-t / tau)', '1.2 * exp(-t / tau)'], fill: 'orange' }),
    interval: band({ frame: 'p', data: 'r', x: 't', lo: 'lo', hi: 'hi', fill: 'blue' }),
    data: points({ frame: 'p', data: 'r', x: 't', y: 'm', size: 2.6 }),
    ax: axes({ frame: 'p', x: { unit: 's', ticks: '1 s', title: '$t$ / s' }, y: { title: '归一化强度' } }),
    key: legend({ at: ['60 mm', '6 mm'], size: 6.5, entries: [{ of: 'data', text: '测量' }, { of: 'interval', text: '95% 区间' }, { of: 'model', text: '模型 ±20%' }] }),
  },
  checks: [inside(['ax', 'key'])],
});

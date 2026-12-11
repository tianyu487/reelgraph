import { axes, band, circle, diagram, frame, label, legend, line, param, plot, points, significance, summary } from 'reelgraph/diagram';
import { data, fits } from '../../showcase/figs/assay';

/**
 * Chapter 3: the dose–response experiment of examples/showcase (same data, same fits), in Chinese.
 * doseSweep: a concentration marker (lc = log10 of the concentration in µM, keyframed) and a dot on each
 * fitted curve with the viability the fit gives there. groups: four groups at 1 µM with Welch's tests.
 */
const page = { width: 160, height: 90, unit: 'mm' } as const;

export const doseSweep = diagram({
  label: '第 3 章：剂量-反应扫描',
  alt: '两条剂量-反应曲线（RG-7 单药、RG-7 + S）及 95% 置信带；一条虚线标出当前浓度，两条曲线上各有一个点，右侧显示拟合给出的存活率。示意数据。',
  size: page,
  style: { textSize: 11 },
  data,
  fits,
  params: { lc: param(-2, '', { min: -2.5, max: 1.45, label: 'log₁₀(浓度 / µM)' }) },
  derived: {
    cx: '10^lc * 1 µM',
    yM: 'botM + (topM - botM) / (1 + (cx / IC50M)^hM)',
    yC: 'botC + (topC - botC) / (1 + (cx / IC50C)^hC)',
  },
  frames: { p: frame({ box: [20, 6, 94, 66], x: { range: ['0.001 µM', '100 µM'], log: true }, y: { range: [0, '125 %'] } }) },
  objects: {
    bandM: band({ frame: 'p', fit: 'mono', level: 0.95, fill: 'blue' }),
    bandC: band({ frame: 'p', fit: 'combo', level: 0.95, fill: 'orange' }),
    curveM: plot({ frame: 'p', fit: 'mono', stroke: 'blue', width: 1.5 }),
    curveC: plot({ frame: 'p', fit: 'combo', stroke: 'orange', width: 1.5 }),
    wells: points({ frame: 'p', data: 'dose', x: 'conc', y: 'viability', by: 'condition', groups: ['mono', 'combo'], colors: { mono: 'blue', combo: 'orange' }, size: 4, edge: 'white' }),
    ax: axes({ frame: 'p', x: { unit: 'µM', title: 'RG-7 浓度 (µM)' }, y: { unit: '%', ticks: '25 %', title: '存活率（% 溶剂对照）' } }),
    key: legend({ at: ['122 mm', '64 mm'], entries: [{ of: 'curveM', text: 'RG-7 单药' }, { of: 'curveC', text: 'RG-7 + S' }] }),
    guide: line({ frame: 'p', from: ['cx', 0], to: ['cx', '125 %'], stroke: 'gray', dash: true }),
    stemM: line({ frame: 'p', from: ['cx', 0], to: ['cx', 'yM'], stroke: 'none' }),
    stemC: line({ frame: 'p', from: ['cx', 0], to: ['cx', 'yC'], stroke: 'none' }),
    dotM: circle({ center: 'stemM.end', r: '1.6 mm', fill: 'blue', stroke: 'white', overlap: true }),
    dotC: circle({ center: 'stemC.end', r: '1.6 mm', fill: 'orange', stroke: 'white', overlap: true }),
    readout: label({ at: ['122 mm', '10 mm'], text: '浓度 {cx in µM:.3g}\n\nRG-7 单药：{yM in %:.0f}\nRG-7 + S：{yC in %:.0f}', anchor: 'start', baseline: 'top' }),
    ic50: label({ at: ['122 mm', '40 mm'], text: 'IC₅₀\n单药：{IC50M in µM:u}\n+ S：{IC50C in µM:u}', size: 9, anchor: 'start', baseline: 'top', color: 'gray' }),
    note: label({ at: ['20 mm', '88 mm'], text: '示意数据；曲线为 4 参数 logistic 拟合，阴影为 95% 置信带', size: 8, anchor: 'start', color: 'gray' }),
  },
});

export const doseGroups = diagram({
  label: '第 3 章：组间比较',
  alt: '1 µM 时四组（溶剂对照、S、RG-7、RG-7 + S）的存活率：均值 ± 标准差柱和每孔数据点，Welch t 检验 P 值（Holm 校正）。示意数据。',
  size: page,
  style: { textSize: 11 },
  data,
  frames: { c: frame({ box: [30, 6, 100, 66], x: { range: [0.4, 4.6] }, y: { range: [0, '150 %'] } }) },
  objects: {
    bars: summary({ frame: 'c', data: 'endpoint', column: 'viability', by: 'group', groups: ['vehicle', 'S', 'RG7', 'RG7S'], width: 0.62, stat: 'mean-sd', bars: true, fills: { vehicle: '#D9D9D9', S: '#D9D9D9', RG7: '#9EC3E6', RG7S: '#F6C28B' } }),
    dots: points({ frame: 'c', data: 'endpoint', x: 'x', y: 'viability', fill: 'black', size: 3 }),
    ax: axes({ frame: 'c', x: { categories: ['溶剂对照', 'S', 'RG-7', 'RG-7 + S'] }, y: { unit: '%', ticks: '25 %', title: '1 µM 时的存活率 (%)' } }),
    sig: significance({ frame: 'c', data: 'endpoint', column: 'viability', by: 'group', groups: ['vehicle', 'S', 'RG7', 'RG7S'], pairs: [['vehicle', 'S'], ['vehicle', 'RG7'], ['RG7', 'RG7S']], test: 'welch', adjust: 'holm', show: 'p' }),
    note: label({ at: ['30 mm', '88 mm'], text: '柱高：均值 ± 标准差，每组 6 孔；{sig:method_zh}。示意数据', size: 8, anchor: 'start', color: 'gray' }),
  },
});

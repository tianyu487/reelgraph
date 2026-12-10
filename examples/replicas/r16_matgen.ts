import { axes, bars, csv, diagram, frame, legend, panelLabels } from 'reelgraph/diagram';
import sunCsv from './data/r16_sun.csv?raw';
import hullCsv from './data/r16_hull.csv?raw';

/**
 * Replica of Nature 2025 (a generative model for inorganic materials design), Fig. 3a–d: the share of stable,
 * unique and new (SUN) structures per method by system type and by number of elements (mean ± SD), and the
 * structures each method places on the combined convex hull. Bars of a category sit side by side at
 * positions written in the data (no dodge). Synthetic data (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const M = ['MatterGen', 'Substitution', 'RSS'];
const C3 = { MatterGen: '#5CC5A7', Substitution: '#F5B841', RSS: '#8E6BBE' };
const C = { ...C3, AlexMP: '#D9D9D9' };

export const matgen = diagram({
  label: '复刻：生成式材料设计（材料/机器学习）',
  preset: 'nature-1.5',
  alt: '复刻 Nature 2025 无机材料生成模型一文图 3a–d 的版式：各方法在不同体系类型与元素数下得到稳定、唯一且新颖（SUN）结构的比例（均值 ± 标准差），以及各方法在联合凸包上的结构数。数据为合成示例。',
  size: { width: 120, height: 95, unit: 'mm' },
  style: { textSize: 6 },
  data: {
    sun: csv(sunCsv, { columns: { pos: '', sun: '%', sd: '%', panel: 'text', cat: 'text', method: 'text' }, source: src }),
    hull: csv(hullCsv, { columns: { pos: '', n: '', panel: 'text', method: 'text' }, source: src }),
  },
  layout: { cols: [1, 1], rows: [0.08, 1, 1], gap: [8, 8], cells: { key: [0, 0, 1, 2], a: [1, 0], b: [1, 1], c: [2, 0], d: [2, 1] } },
  frames: {
    key: frame({ cell: 'key', x: { range: [0, 1] }, y: { range: [0, 1] } }),
    a: frame({ cell: 'a', x: { range: [0.5, 3.5] }, y: { range: ['0 %', '100 %'] } }),
    b: frame({ cell: 'b', x: { range: [0.5, 3.5] }, y: { range: ['0 %', '100 %'] } }),
    c: frame({ cell: 'c', x: { range: [0.5, 3.5] }, y: { range: [0, 25] } }),
    d: frame({ cell: 'd', x: { range: [0.5, 3.5] }, y: { range: [0, 25] } }),
  },
  objects: {
    aBars: bars({ frame: 'a', data: 'sun', where: { panel: 'type' }, x: 'pos', y: 'sun', yerr: 'sd', width: 0.27, by: 'method', groups: M, colors: C3 }),
    aAx: axes({ frame: 'a', x: { categories: ['Well explored', 'Partially explored', 'Not explored'], title: 'System type' }, y: { unit: '%', ticks: '20 %', title: 'SUN structures (%)' }, box: false }),
    bBars: bars({ frame: 'b', data: 'sun', where: { panel: 'elements' }, x: 'pos', y: 'sun', yerr: 'sd', width: 0.27, by: 'method', groups: M, colors: C3 }),
    bAx: axes({ frame: 'b', x: { categories: ['3', '4', '5'], title: 'Number of elements' }, y: { unit: '%', ticks: '20 %', title: 'SUN structures (%)' }, box: false }),
    cBars: bars({ frame: 'c', data: 'hull', where: { panel: 'type' }, x: 'pos', y: 'n', width: 0.2, by: 'method', groups: [...M, 'AlexMP'], colors: C }),
    cAx: axes({ frame: 'c', x: { categories: ['Well explored', 'Partially explored', 'Not explored'], title: 'System type' }, y: { ticks: 5, title: 'Structures on the\ncombined hull' }, box: false }),
    dBars: bars({ frame: 'd', data: 'hull', where: { panel: 'elements' }, x: 'pos', y: 'n', width: 0.2, by: 'method', groups: [...M, 'AlexMP'], colors: C }),
    dAx: axes({ frame: 'd', x: { categories: ['3', '4', '5'], title: 'Number of elements' }, y: { ticks: 5, title: 'Structures on the\ncombined hull' }, box: false }),
    // a key on one row is not possible: four legends side by side in a strip of their own
    keyAx: axes({ frame: 'key', x: { hidden: true }, y: { hidden: true }, box: false }),
    k1: legend({ frame: 'key', at: [0.08, 0.9], entries: [{ of: 'cBars', group: 'MatterGen', text: 'MatterGen' }] }),
    k2: legend({ frame: 'key', at: [0.3, 0.9], entries: [{ of: 'cBars', group: 'Substitution', text: 'Substitution' }] }),
    k3: legend({ frame: 'key', at: [0.54, 0.9], entries: [{ of: 'cBars', group: 'RSS', text: 'RSS' }] }),
    k4: legend({ frame: 'key', at: [0.72, 0.9], entries: [{ of: 'cBars', group: 'AlexMP', text: 'Alex-MP-ICSD' }] }),
    letters: panelLabels({ of: ['aAx', 'bAx', 'cAx', 'dAx'] }),
  },
});

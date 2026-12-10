import { axes, band, csv, dataLine, diagram, frame, label, legend, line, panelLabels, points } from 'reelgraph/diagram';
import accCsv from './data/r08_acc.csv?raw';
import lenCsv from './data/r08_len.csv?raw';

/**
 * Replica of Nature 2025 (DeepSeek-R1), Fig. 1: accuracy during reinforcement-learning training, two
 * metrics with markers and a human reference line (a), and the average response length with its spread
 * (b). Synthetic data (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';

export const training = diagram({
  label: '复刻：训练曲线（计算机/机器学习）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 DeepSeek-R1 一文图 1 的版式：a 为训练过程中两种准确率指标（带标记的折线）和人类参考线；b 为平均回答长度及其波动范围。数据为合成示例。',
  size: { width: 183, height: 72, unit: 'mm' },
  style: { textSize: 6.5 },
  data: {
    acc: csv(accCsv, { columns: { step: '', pass1: '', cons16: '' }, source: src }),
    len: csv(lenCsv, { columns: { step: '', len: '', lo: '', hi: '' }, source: src }),
  },
  layout: { cols: [1, 1], rows: [1], gap: [12, 0], cells: { a: [0, 0], b: [0, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: [-300, 10500] }, y: { range: [0.1, 0.9] } }),
    b: frame({ cell: 'b', x: { range: [-300, 10800] }, y: { range: [-700, 21000] } }),
  },
  objects: {
    human: line({ frame: 'a', from: [-300, 0.378], to: [10500, 0.378], stroke: 'green', dash: '1.4 0.9', width: 0.7 }),
    consLine: dataLine({ frame: 'a', data: 'acc', x: 'step', y: 'cons16', stroke: '#E31A1C', width: 0.7 }),
    consPts: points({ frame: 'a', data: 'acc', x: 'step', y: 'cons16', size: 2.2, fill: '#E31A1C' }),
    passLine: dataLine({ frame: 'a', data: 'acc', x: 'step', y: 'pass1', stroke: '#1F2BDB', width: 0.7 }),
    passPts: points({ frame: 'a', data: 'acc', x: 'step', y: 'pass1', size: 2.2, fill: '#1F2BDB' }),
    keyA: legend({ frame: 'a', at: [0, 0.89], entries: [{ of: 'passPts', with: 'passLine', text: 'r1-zero-pass@1' }, { of: 'consPts', with: 'consLine', text: 'r1-zero-cons@16' }, { of: 'human', text: 'Human participant' }] }),
    titleA: label({ frame: 'a', at: [5100, 0.915], text: 'DeepSeek-R1-Zero AIME accuracy during training', anchor: 'middle', baseline: 'bottom' }),
    axA: axes({ frame: 'a', x: { ticks: 2000, title: 'Steps' }, y: { ticks: 0.1, format: '.1f', title: 'Accuracy' } }),

    spread: band({ frame: 'b', data: 'len', x: 'step', lo: 'lo', hi: 'hi', fill: '#8C8CF0' }),
    lenLine: dataLine({ frame: 'b', data: 'len', x: 'step', y: 'len', stroke: '#1F2BDB', width: 0.7 }),
    titleB: label({ frame: 'b', at: [5250, 21400], text: 'DeepSeek-R1-Zero average length per response during training', anchor: 'middle', baseline: 'bottom' }),
    axB: axes({ frame: 'b', x: { ticks: 2000, title: 'Steps' }, y: { ticks: 2500, title: 'Average length per response' } }),
    letters: panelLabels({ of: ['axA', 'axB'] }),
  },
});

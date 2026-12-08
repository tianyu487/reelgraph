import { axes, band, csv, dataLine, diagram, frame, intervals, label, panelLabels, points } from 'reelgraph/diagram';
import d18Csv from './data/r05_d18o.csv?raw';
import highCsv from './data/r05_c4_high.csv?raw';
import midCsv from './data/r05_c4_mid.csv?raw';
import lowCsv from './data/r05_c4_low.csv?raw';
import agesCsv from './data/r05_ages.csv?raw';
import freqCsv from './data/r05_freq.csv?raw';

/**
 * Replica of Nature 2025 (recurrent humid phases in Arabia over the past 8 Myr), Fig. 1: records stacked on
 * one age axis under the geological time scale: (a) benthic δ18O on a reversed axis, (b) hominin ranges,
 * (c) C4 plant fractions coloured by value, (f) dated humid episodes, (g) their frequency. Synthetic data
 * (data/make.py); the epoch and age boundaries are the ICS ones (ka).
 */
const src = 'data/make.py（合成示例数据）';
const X = { range: [0, 8000] as const };

export const arabia = diagram({
  label: '复刻：古气候记录（地球科学）',
  preset: 'nature-single',
  alt: '复刻 Nature 2025 阿拉伯湿润期一文图 1 的版式：顶部地质年代表；a 底栖有孔虫 δ18O（纵轴反向）；b 人族演化时段；c C4 植物比例（按数值分三档着色）；f 湿润期年龄；g 年龄频率。共用横轴（千年）。数据为合成示例。',
  size: { width: 89, height: 150, unit: 'mm' },
  style: { textSize: 6 },
  data: {
    d18: csv(d18Csv, { columns: { age: '', d18o: '' }, source: src }),
    high: csv(highCsv, { columns: { age: '', c4: '' }, source: src }),
    mid: csv(midCsv, { columns: { age: '', c4: '' }, source: src }),
    low: csv(lowCsv, { columns: { age: '', c4: '' }, source: src }),
    ages: csv(agesCsv, { columns: { age: '', row: '', err: '' }, source: src }),
    freq: csv(freqCsv, { columns: { age: '', f: '', zero: '' }, source: src }),
  },
  layout: { cols: [1], rows: [0.35, 1, 1.1, 1, 1, 1], gap: [0, 2.5], cells: { t: [0, 0], a: [1, 0], b: [2, 0], c: [3, 0], f: [4, 0], g: [5, 0] } },
  frames: {
    t: frame({ cell: 't', x: X, y: { range: [0, 2] } }),
    a: frame({ cell: 'a', x: { same: 't' }, y: { range: [2.5, 5.5], reverse: true } }),
    b: frame({ cell: 'b', x: { same: 't' }, y: { range: [0, 7] } }),
    c: frame({ cell: 'c', x: { same: 't' }, y: { range: [10, 75] } }),
    f: frame({ cell: 'f', x: { same: 't' }, y: { range: [0, 10] } }),
    g: frame({ cell: 'g', x: { same: 't' }, y: { range: [0, 0.001] } }),
  },
  objects: {
    // the time scale: epochs above, ages below (ICS 2023 boundaries, ka)
    epochs: intervals({ frame: 't', y: 1.5, height: 3, items: [
      { from: 0, to: 2580, text: 'Pleistocene', fill: '#FFF2AE' },
      { from: 2580, to: 5333, text: 'Pliocene', fill: '#FFFF99' },
      { from: 5333, to: 8000, text: 'Miocene', fill: '#FFFF00' },
    ] }),
    stages: intervals({ frame: 't', y: 0.5, height: 3, size: 5, items: [
      { from: 0, to: 774, text: 'Chib.', fill: '#FFF2C7' },
      { from: 774, to: 1800, text: 'Calabrian', fill: '#FFF2BA' },
      { from: 1800, to: 2580, text: 'Gel.', fill: '#FFEDB3' },
      { from: 2580, to: 3600, text: 'Piac.', fill: '#FFFFBF' },
      { from: 3600, to: 5333, text: 'Zanclean', fill: '#FFFFB3' },
      { from: 5333, to: 7246, text: 'Messinian', fill: '#FFFF73' },
      { from: 7246, to: 8000, text: 'Tort.', fill: '#FFFF66' },
    ] }),
    axT: axes({ frame: 't', x: { labels: false }, y: { labels: false }, box: true }),

    d18Line: dataLine({ frame: 'a', data: 'd18', x: 'age', y: 'd18o', stroke: '#555555', width: 0.4 }),
    axA: axes({ frame: 'a', x: { labels: false }, y: { ticks: 0.5, format: '.1f', title: 'δ¹⁸O benthic (per mil VPDB)' }, box: false }),

    // one intervals object per row: hominin ranges
    h1: intervals({ frame: 'b', y: 6, height: 2.6, size: 5, items: [{ from: 1900, to: 4000, text: 'Australopithecus', fill: '#D5D5D5' }, { from: 4300, to: 7200, text: 'Early hominins', fill: '#D5D5D5' }] }),
    h2: intervals({ frame: 'b', y: 4.6, height: 2.6, size: 5, items: [{ from: 1200, to: 2700, text: 'Paranthropus', fill: '#D5D5D5' }] }),
    h3: intervals({ frame: 'b', y: 3.2, height: 2.6, size: 5, items: [{ from: 1500, to: 3000, text: 'Early Homo', fill: '#D5D5D5' }] }),
    h4: intervals({ frame: 'b', y: 1.8, height: 2.6, size: 5, items: [{ from: 100, to: 1900, text: 'Homo erectus', fill: '#D5D5D5' }] }),
    h5: intervals({ frame: 'b', y: 0.6, height: 2.6, size: 5, items: [{ from: 0, to: 300, fill: '#D5D5D5' }] }),
    h5t: label({ frame: 'b', at: [380, 0.6], text: 'Neanderthals and Homo sapiens', anchor: 'start', size: 5 }),
    axB: axes({ frame: 'b', x: { labels: false }, y: { labels: false }, box: false }),
    titleB: label({ frame: 'b', at: [100, 7], text: 'Hominin evolution', anchor: 'start', baseline: 'top' }),

    c4High: points({ frame: 'c', data: 'high', x: 'age', y: 'c4', size: 3, fill: '#8C5A3C' }),
    c4Mid: points({ frame: 'c', data: 'mid', x: 'age', y: 'c4', size: 3, fill: '#D9C27A' }),
    c4Low: points({ frame: 'c', data: 'low', x: 'age', y: 'c4', size: 3, fill: '#4CAF50' }),
    axC: axes({ frame: 'c', x: { labels: false }, y: { ticks: 10, title: 'C₄/C₃ plants (%)' }, box: false }),

    agePts: points({ frame: 'f', data: 'ages', x: 'age', y: 'row', size: 2.4, fill: '#BBBBBB' }),
    axF: axes({ frame: 'f', x: { labels: false }, y: { labels: false, title: 'U-Th/U-Pb ages' }, box: false }),

    freqArea: band({ frame: 'g', data: 'freq', x: 'age', lo: 'zero', hi: 'f', fill: '#9AD8EE' }),
    freqLine: dataLine({ frame: 'g', data: 'freq', x: 'age', y: 'f', stroke: '#5DADE2', width: 0.6 }),
    axG: axes({ frame: 'g', x: { ticks: 1000, title: 'Age (ka)' }, y: { ticks: 0.0002, format: '.4f', title: 'U-Pb age frequency' }, box: false }),

    letters: panelLabels({ of: ['axA', 'axB', 'axC', 'axF', 'axG'] }),
  },
});

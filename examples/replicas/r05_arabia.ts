import { axes, legend, band, csv, dataLine, diagram, frame, intervals, label, panelLabels, points } from 'reelgraph/diagram';
import d18Csv from './data/r05_d18o.csv?raw';
import c4Csv from './data/r05_c4.csv?raw';
import agesCsv from './data/r05_ages.csv?raw';
import freqCsv from './data/r05_freq.csv?raw';
import freqThCsv from './data/r05_freq_uth.csv?raw';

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
    c4: csv(c4Csv, { columns: { age: '', c4: '' }, source: src }),
    ages: csv(agesCsv, { columns: { age: '', row: '', err: '' }, source: src }),
    freq: csv(freqCsv, { columns: { age: '', f: '' }, source: src }),
    freqTh: csv(freqThCsv, { columns: { age: '', f: '' }, source: src }),
  },
  layout: { cols: [1], rows: [0.35, 1, 1.1, 1, 1, 1], gap: [0, 2.5], cells: { t: [0, 0], a: [1, 0], b: [2, 0], c: [3, 0], f: [4, 0], g: [5, 0] } },
  frames: {
    t: frame({ cell: 't', x: X, y: { range: [0, 2] } }),
    a: frame({ cell: 'a', x: { same: 't' }, y: { range: [2.5, 5.5], reverse: true } }),
    b: frame({ cell: 'b', x: { same: 't' }, y: { range: [0, 7] } }),
    c: frame({ cell: 'c', x: { same: 't' }, y: { range: [10, 75] } }),
    f: frame({ cell: 'f', x: { same: 't' }, y: { range: [0, 11.5] } }),
    g: frame({ cell: 'g', x: { same: 't' }, y: { range: [0, 0.001] } }),
    // the twin axis: U–Th frequencies on their own scale, right
    gR: frame({ cell: 'g', x: { same: 't' }, y: { range: [0, 0.01] } }),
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
    axT: axes({ frame: 't', x: { hidden: true }, y: { hidden: true }, box: true }),

    d18Line: dataLine({ frame: 'a', data: 'd18', x: 'age', y: 'd18o', stroke: '#555555', width: 0.4 }),
    axA: axes({ frame: 'a', x: { hidden: true }, y: { ticks: 0.5, format: '.1f', title: 'δ¹⁸O benthic\n(‰ VPDB)' }, box: false }),

    // hominin ranges in rows of one object; a name that does not fit goes to the right of its bar
    hominins: intervals({ frame: 'b', y: 6, height: 2.6, rowGap: 0.8, size: 5, fill: '#D5D5D5', items: [
      { from: 1900, to: 4000, text: '<i>Australopithecus</i>' }, { from: 4300, to: 7200, text: 'Early hominins' },
      { from: 1200, to: 2700, text: '<i>Paranthropus</i>', row: 1 },
      { from: 1500, to: 3000, text: 'Early <i>Homo</i>', row: 2 },
      { from: 100, to: 1900, text: '<i>Homo erectus</i>', row: 3 },
      { from: 0, to: 300, text: 'Neanderthals and <i>Homo sapiens</i>', row: 4 },
    ] }),
    axB: axes({ frame: 'b', x: { hidden: true }, y: { hidden: true }, box: false }),
    titleB: label({ frame: 'b', at: [100, 7], text: 'Hominin evolution', anchor: 'start', baseline: 'top' }),

    // coloured by value on a colour map (the original runs green to brown)
    c4Pts: points({ frame: 'c', data: 'c4', x: 'age', y: 'c4', size: 3, edge: 'black', edgeWidth: 0.3, colorBy: { column: 'c4', range: [15, 70], colormap: 'cividis' } }),
    axC: axes({ frame: 'c', x: { hidden: true }, y: { ticks: 10, title: 'C₄/C₃\nplants (%)' }, box: false }),

    agePts: points({ frame: 'f', data: 'ages', x: 'age', y: 'row', xerr: 'err', size: 2.4, fill: '#BBBBBB', stroke: '#999999', width: 0.4 }),
    axF: axes({ frame: 'f', x: { hidden: true }, y: { hidden: true }, box: false }),
    agesTitle: label({ frame: 'f', at: [100, 11.4], text: 'U-Th/U-Pb ages', anchor: 'start', baseline: 'top' }),

    freqArea: band({ frame: 'g', data: 'freq', x: 'age', hi: 'f', fill: '#9AD8EE' }),
    freqLine: dataLine({ frame: 'g', data: 'freq', x: 'age', y: 'f', stroke: '#5DADE2', width: 0.6 }),
    thLine: dataLine({ frame: 'gR', data: 'freqTh', x: 'age', y: 'f', step: 'mid', stroke: '#E67E22', width: 0.7 }),
    axGR: axes({ frame: 'gR', y: { side: 'right', ticks: 0.002, format: '.3f', title: 'U-Th age frequency' } }),
    keyG: legend({ frame: 'g', at: [5200, 0.00095], entries: [{ of: 'freqArea', text: 'U-Pb' }, { of: 'thLine', text: 'U-Th' }] }),
    axG: axes({ frame: 'g', x: { ticks: 1000, format: ',', title: 'Age (ka)' }, y: { ticks: 0.0002, format: '.4f', title: 'U-Pb age frequency' }, box: false }),

    // d and e of the original (not redrawn) are skipped
    letters: panelLabels({ of: ['axA', 'axB', 'axC', 'axF', 'axG'], letters: ['a', 'b', 'c', 'f', 'g'] }),
  },
});

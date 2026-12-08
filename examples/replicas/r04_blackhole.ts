import { axes, band, csv, dataLine, diagram, frame, label, legend, line, panelLabels, points, rect } from 'reelgraph/diagram';
import spectraCsv from './data/r04_spectra.csv?raw';
import lrdCsv from './data/r04_lrd.csv?raw';
import qgCsv from './data/r04_qg.csv?raw';
import typicalCsv from './data/r04_typical.csv?raw';
import thisCsv from './data/r04_this.csv?raw';

/**
 * Replica of Nature 2025 (a gas-enshrouded black hole at cosmic dawn), Fig. 2: (a) three normalized
 * spectra, the source with its uncertainty band, the Balmer-break windows shaded; (b) Balmer break
 * strengths against redshift for three samples and this source, a dashed limit. Synthetic data (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';

export const blackhole = diagram({
  label: '复刻：高红移黑洞（天文）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 宇宙黎明气体包裹黑洞一文图 2 的版式：a 为三条归一化光谱（本源带不确定度阴影），巴尔末跃变窗口用浅绿竖条标出；b 为三类样本和本源的巴尔末跃变强度随红移的分布，虚线为恒星族上限。数据为合成示例。',
  size: { width: 183, height: 72, unit: 'mm' },
  style: { textSize: 6.5 },
  data: {
    sp: csv(spectraCsv, { columns: { lam: 'um', src: '', src_lo: '', src_hi: '', lrd: '', qg: '' }, source: src }),
    lrd: csv(lrdCsv, { columns: { z: '', b: '', e: '' }, source: src }),
    qg: csv(qgCsv, { columns: { z: '', b: '', e: '' }, source: src }),
    typical: csv(typicalCsv, { columns: { z: '', b: '' }, source: src }),
    me: csv(thisCsv, { columns: { z: '', b: '', e: '' }, source: src }),
  },
  layout: { cols: [1.25, 1], rows: [1], gap: [10, 0], cells: { a: [0, 0], b: [0, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0.18 um', '0.555 um'] }, y: { range: [-2, 30] } }),
    b: frame({ cell: 'b', x: { range: [4, 9] }, y: { range: [0, 10.5] } }),
  },
  objects: {
    // the windows the break is measured in: rectangles over the whole height
    win1: rect({ frame: 'a', center: ['0.3645 um', 14], size: ['0.009 um', 32], fill: '#DCEFD8', stroke: 'none' }),
    win2: rect({ frame: 'a', center: ['0.405 um', 14], size: ['0.009 um', 32], fill: '#DCEFD8', stroke: 'none' }),
    err: band({ frame: 'a', data: 'sp', x: 'lam', lo: 'src_lo', hi: 'src_hi', fill: '#9EC9EE' }),
    qgLine: dataLine({ frame: 'a', data: 'sp', x: 'lam', y: 'qg', stroke: '#F39C12', width: 0.8 }),
    lrdLine: dataLine({ frame: 'a', data: 'sp', x: 'lam', y: 'lrd', stroke: '#E0245E', width: 0.8 }),
    srcLine: dataLine({ frame: 'a', data: 'sp', x: 'lam', y: 'src', stroke: '#1A237E', width: 0.9 }),
    keyA: legend({ frame: 'a', at: ['0.2 um', 29], entries: [
      { of: 'srcLine', text: '$z$ = 7.8, this source' },
      { of: 'lrdLine', text: '$z$ = 7.0, LRD, Furtak+24' },
      { of: 'qgLine', text: '$z$ = 7.3, QG, Weibel+24' },
      { of: 'win1', text: 'Balmer break windows' },
    ] }),
    axA: axes({ frame: 'a', x: { unit: 'um', ticks: '0.1 um', title: '$\\lambda_\\mathrm{rest}$ (μm)' }, y: { ticks: 5, title: '$f_\\nu$ (normalized at 3,670 Å)' } }),

    limit: line({ frame: 'b', from: [4, 3], to: [9, 3], dash: '1.2 0.8', width: 0.6 }),
    limitText: label({ frame: 'b', at: [4.5, 3.15], text: 'Stellar population maximum', anchor: 'start', baseline: 'bottom' }),
    typicalLine: dataLine({ frame: 'b', data: 'typical', x: 'z', y: 'b', stroke: '#BBBBBB', width: 0.6 }),
    typicalPts: points({ frame: 'b', data: 'typical', x: 'z', y: 'b', size: 2.4, fill: '#BBBBBB' }),
    lrdPts: points({ frame: 'b', data: 'lrd', x: 'z', y: 'b', yerr: 'e', size: 2.4, stroke: '#E0245E' }),
    qgPts: points({ frame: 'b', data: 'qg', x: 'z', y: 'b', yerr: 'e', size: 2.4, stroke: '#F39C12' }),
    // a five-pointed star in the original
    mePt: points({ frame: 'b', data: 'me', x: 'z', y: 'b', yerr: 'e', size: 6, stroke: '#1A237E', marker: 'square' }),
    meText: label({ frame: 'b', at: [7.76, 4.9], text: 'MoM-BH*-1', baseline: 'top', color: '#1A237E' }),
    keyB: legend({ frame: 'b', at: [4.2, 10.2], entries: [{ of: 'lrdPts', text: 'LRDs' }, { of: 'qgPts', text: 'Quiescent' }, { of: 'typicalPts', text: 'Typical galaxies' }] }),
    axB: axes({ frame: 'b', x: { ticks: 1, title: 'Redshift' }, y: { ticks: 2, title: 'Balmer break strength' } }),
    letters: panelLabels({ of: ['axA', 'axB'] }),
  },
});

import { axes, callout, csv, diagram, fit, frame, legend, panelLabels, plot, points } from 'reelgraph/diagram';
import pcaCsv from './data/r19_pca.csv?raw';

/**
 * Replica of Nature 2025 (a genomic history of the North Pontic Region from the Neolithic to the Bronze Age),
 * Fig. 2a: individuals on the first two principal components, coloured by group, with three clines drawn as
 * least-squares lines through the groups that define them and named at their ends. Groups and positions are
 * invented (data/make2.py); the ADMIXTURE bars of b are not drawn.
 */
const src = 'data/make2.py（合成示例数据）';
const GROUPS = ['BHG', 'LatviaHG', 'UNHG', 'EHG', 'GK2', 'Yamna', 'BPgroup', 'Usatove', 'GlobAmph', 'Trypillia', 'Yunatsite', 'Aknashen', 'CHG', 'Maikop'];
const NAMES = ['BHG', 'Latvia_HG', 'UNHG', 'EHG', 'GK2', 'Yamna', 'BPgroup', 'Usatove', 'Globular Amphora', 'Trypillia', 'Yunatsite', 'Aknashen', 'CHG', 'Maikop'];
const COLOURS: Record<string, string> = {
  BHG: '#FFFFFF', LatviaHG: '#BDBDBD', UNHG: '#7FDBEA', EHG: '#F5D3B8', GK2: '#6A51A3', Yamna: '#C62828', BPgroup: '#66BB46', Usatove: '#1A3A6B',
  GlobAmph: '#F2C200', Trypillia: '#D4D400', Yunatsite: '#F4A6A6', Aknashen: '#B7E04B', CHG: '#F59D00', Maikop: '#8BC34A',
};

export const pontic = diagram({
  label: '复刻：北黑海古DNA（考古遗传学）',
  preset: 'nature-1.5',
  alt: '复刻 Nature 2025 北黑海地区基因组史一文图 2a 的版式：个体在前两个主成分上的位置，按群体着色，三条渐变线为定义它们的群体的最小二乘直线并在末端标名。数据为合成示例（群体与位置均为虚构）。',
  size: { width: 120, height: 95, unit: 'mm' },
  style: { textSize: 6 },
  data: { pca: csv(pcaCsv, { columns: { pc1: '', pc2: '', group: 'text' }, source: src }) },
  fits: {
    dnipro: fit({ data: 'pca', where: { group: ['UNHG', 'Yamna', 'Usatove'] }, x: 'pc1', y: 'pc2', model: 'a1 + b1 * pc1', params: { a1: 0, b1: -1 } }),
    volga: fit({ data: 'pca', where: { group: ['EHG', 'BPgroup'] }, x: 'pc1', y: 'pc2', model: 'a2 + b2 * pc1', params: { a2: 0, b2: -1 } }),
    clv: fit({ data: 'pca', where: { group: ['Yamna', 'Maikop', 'CHG'] }, x: 'pc1', y: 'pc2', model: 'a3 + b3 * pc1', params: { a3: 0, b3: -1 } }),
    ehgf: fit({ data: 'pca', where: { group: ['BHG', 'GlobAmph', 'Trypillia', 'Yunatsite'] }, x: 'pc1', y: 'pc2', model: 'a4 + b4 * pc1', params: { a4: 0, b4: -1 } }),
  },
  layout: { cols: [1], rows: [1, 0.14], gap: [0, 6], cells: { a: [0, 0], key: [1, 0] } },
  frames: {
    a: frame({ cell: 'a', x: { range: [-0.037, 0.031] }, y: { range: [-0.03, 0.031] } }),
    key: frame({ cell: 'key', x: { range: [0, 1] }, y: { range: [0, 1] } }),
  },
  objects: {
    dLine: plot({ frame: 'a', fit: 'dnipro', range: [-0.014, 0.012], stroke: 'black', dash: '1.5 1', width: 0.6 }),
    vLine: plot({ frame: 'a', fit: 'volga', range: [0.008, 0.024], stroke: 'black', dash: '1.5 1', width: 0.6 }),
    cLine: plot({ frame: 'a', fit: 'clv', range: [0.008, 0.026], stroke: 'black', dash: '1.5 1', width: 0.6 }),
    eLine: plot({ frame: 'a', fit: 'ehgf', range: [-0.034, 0.006], stroke: 'black', dash: '1.5 1', width: 0.6 }),
    pts: points({ frame: 'a', data: 'pca', x: 'pc1', y: 'pc2', by: 'group', groups: GROUPS, colors: COLOURS, edge: 'black', edgeWidth: 0.3, size: 2 }),
    // the clines named with callouts at a point of each line (text along a line is not possible)
    nD: callout({ frame: 'a', to: [-0.006, 'a1 + b1 * (-0.006)'], text: 'Dnipro cline', size: 6 }),
    nV: callout({ frame: 'a', to: [0.02, 'a2 + b2 * 0.02'], text: 'Volga cline', size: 6 }),
    nC: callout({ frame: 'a', to: [0.022, 'a3 + b3 * 0.022'], text: 'Caucasus–Lower Volga cline', size: 6 }),
    nE: callout({ frame: 'a', to: [-0.025, 'a4 + b4 * (-0.025)'], text: 'European HG–farmer cline', size: 6 }),
    aAx: axes({ frame: 'a', x: { ticks: 0.01, format: '.2f', title: 'PC1' }, y: { ticks: 0.02, format: '.2f', title: 'PC2' } }),
    keyAx: axes({ frame: 'key', x: { hidden: true }, y: { hidden: true }, box: false }),
    key: legend({ frame: 'key', at: [0, 1], columns: 5, markerSize: 3, entries: GROUPS.map((g, i) => ({ of: 'pts', group: g, text: NAMES[i] })) }),
    letters: panelLabels({ of: ['aAx'] }),
  },
});

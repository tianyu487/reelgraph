import { axes, band, bars, boxplot, colorbar, csv, diagram, fit, frame, heatmap, label, legend, panelLabels, plot, points, significance } from 'reelgraph/diagram';
import heatCsv from './data/r15_heat.csv?raw';
import annotCsv from './data/r15_annot.csv?raw';
import scoresCsv from './data/r15_scores.csv?raw';
import tgfbCsv from './data/r15_tgfb.csv?raw';

/**
 * Replica of Nature 2025 (neoadjuvant immunotherapy in mismatch-repair-proficient colon cancers), Fig. 5a,
 * d–h: signature z scores per tumour with response and TME-subtype strips (a), TBRS scores of inflamed-fibrotic
 * against other tumours (d, e), a score–score regression with its 95% band per response group (f, g) and TGFβ
 * counts (h). Synthetic data (data/make2.py); the row order of a comes from scipy's average-linkage clustering.
 */
const src = 'data/make2.py（合成示例数据）';
const SUB = ['Depleted', 'Fibrotic', 'Inflamed', 'InflFib'];
const SUBC = { Depleted: '#7CB342', Fibrotic: '#26A69A', Inflamed: '#F4A261', InflFib: '#B388FF' };
// the rows of the heat map in the clustered order (data/r15_sigorder.csv, from the bottom)
const SIGS = ['Angiogenesis', 'EMT', 'Matrix', 'Endothelium', 'CAFs', 'Antitumour cytokines', 'Neutrophils', 'M1 signature', 'Granulocytes', 'Myeloid traffic', 'NK cells', 'Treg traffic', 'MHCII', 'B cells', 'TAMs', 'MHCI', 'Checkpoint', 'T cells', 'Effector cells', 'Proliferation'];

export const crc = diagram({
  label: '复刻：结肠癌新辅助免疫治疗（临床肿瘤）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 错配修复完整型结肠癌新辅助免疫治疗一文图 5a、d–h 的版式：每个肿瘤的特征基因集 z 分数热图及应答与 TME 亚型色条，炎症-纤维化型与其他肿瘤的 TBRS 分数，按应答分组的分数回归及 95% 置信带，以及 TGFβ 计数。数据为合成示例。',
  size: { width: 183, height: 165, unit: 'mm' },
  style: { textSize: 6 },
  data: {
    heat: csv(heatCsv, { columns: { sample: '', sig: '', z: '' }, source: src }),
    annot: csv(annotCsv, { columns: { sample: '', one: '', subtype: 'text', resp: 'text' }, source: src }),
    scores: csv(scoresCsv, { columns: { pos: '', ftbrs: '', ttbrs: '', cafs: '', tgf: '', til: '', grp: 'text', resp: 'text', subtype: 'text' }, source: src }),
    tgfb: csv(tgfbCsv, { columns: { count: 'mm^-2', pos: '', resp: 'text' }, source: src }),
  },
  fits: {
    fNR: fit({ data: 'scores', where: { resp: 'NR' }, x: 'cafs', y: 'tgf', model: 'a1 + b1 * cafs', params: { a1: 0.2, b1: 0.3 } }),
    fR: fit({ data: 'scores', where: { resp: 'R' }, x: 'cafs', y: 'tgf', model: 'a2 + b2 * cafs', params: { a2: 0.2, b2: 0.3 } }),
    gNR: fit({ data: 'scores', where: { resp: 'NR' }, x: 'cafs', y: 'til', model: 'a3 + b3 * cafs', params: { a3: -0.3, b3: 1 } }),
    gR: fit({ data: 'scores', where: { resp: 'R' }, x: 'cafs', y: 'til', model: 'a4 + b4 * cafs', params: { a4: -0.2, b4: 0 } }),
  },
  layout: {
    cols: [1, 1, 1, 1],
    rows: [0.06, 0.06, 1.4, 0.8, 0.8],
    gap: [9, 2],
    margin: [0, 0, 0, 4],
    cells: { tResp: [0, 0, 1, 4], tSub: [1, 0, 1, 4], a: [2, 0, 1, 4], key: [4, 2], d: [3, 0], e: [3, 1], fN: [3, 2], fR: [3, 3], gN: [4, 0], gR: [4, 1], h: [4, 3] },
  },
  frames: {
    tResp: frame({ cell: 'tResp', x: { range: [0.5, 40.5] }, y: { range: [0, 1] } }),
    tSub: frame({ cell: 'tSub', x: { range: [0.5, 40.5] }, y: { range: [0, 1] } }),
    a: frame({ cell: 'a', x: { range: [0.5, 40.5] }, y: { range: [0.5, 20.5] } }),
    key: frame({ cell: 'key', x: { range: [0, 1] }, y: { range: [0, 1] } }),
    d: frame({ cell: 'd', x: { range: [0.4, 2.6] }, y: { range: [0.07, 0.21] } }),
    e: frame({ cell: 'e', x: { range: [0.4, 2.6] }, y: { range: [0.1, 0.27] } }),
    fN: frame({ cell: 'fN', x: { range: [0.22, 0.48] }, y: { range: [0.25, 0.4] } }),
    fR: frame({ cell: 'fR', x: { same: 'fN' }, y: { same: 'fN' } }),
    gN: frame({ cell: 'gN', x: { range: [0.22, 0.48] }, y: { range: [-0.45, 0.15] } }),
    gR: frame({ cell: 'gR', x: { same: 'gN' }, y: { same: 'gN' } }),
    h: frame({ cell: 'h', x: { range: [0.4, 2.6] }, y: { range: ['0 mm^-2', '2700 mm^-2'] } }),
  },
  objects: {
    // a: annotation strips as bars of height 1 per sample, coloured by group; then the z scores
    respStrip: bars({ frame: 'tResp', data: 'annot', x: 'sample', y: 'one', width: 1, by: 'resp', groups: ['NR', 'R'], colors: { NR: '#EF6C6C', R: '#2E9E44' } }),
    respAx: axes({ frame: 'tResp', x: { hidden: true }, y: { hidden: true }, box: false }),
    subStrip: bars({ frame: 'tSub', data: 'annot', x: 'sample', y: 'one', width: 1, by: 'subtype', groups: SUB, colors: SUBC }),
    subAx: axes({ frame: 'tSub', x: { hidden: true }, y: { hidden: true }, box: false }),
    subName: label({ frame: 'tSub', at: [41, 0.5], text: 'TME subtype', anchor: 'start', baseline: 'middle' }),
    respName: label({ frame: 'tResp', at: [41, 0.5], text: 'Response', anchor: 'start', baseline: 'middle' }),
    map: heatmap({ frame: 'a', data: 'heat', x: 'sample', y: 'sig', z: 'z', range: [-3, 3], colormap: 'coolwarm' }),
    aAx: axes({ frame: 'a', x: { hidden: true }, y: { side: 'right', categories: SIGS }, box: false }),
    keyAx: axes({ frame: 'key', x: { hidden: true }, y: { hidden: true }, box: false }),
    keyResp: legend({ frame: 'key', at: [0.02, 0.99], title: 'Response', entries: [{ of: 'respStrip', group: 'NR', text: 'NR' }, { of: 'respStrip', group: 'R', text: 'R' }] }),
    keySub: legend({ frame: 'key', at: [0.02, 0.72], title: 'TME subtype', entries: [{ of: 'subStrip', group: 'Depleted', text: 'Depleted' }, { of: 'subStrip', group: 'Fibrotic', text: 'Fibrotic' }, { of: 'subStrip', group: 'Inflamed', text: 'Inflamed' }, { of: 'subStrip', group: 'InflFib', text: 'Inflamed-fibrotic' }] }),
    mapBar: colorbar({ frame: 'key', of: 'map', ticks: 2, title: 'Sample z score', size: 6 }),

    // d, e: TBRS scores of inflamed-fibrotic and other tumours, every tumour coloured by response
    dBox: boxplot({ frame: 'd', data: 'scores', column: 'ftbrs', by: 'grp', groups: ['InflFib', 'Other'], width: 0.5, outliers: false, fill: 'none' }),
    dPts: points({ frame: 'd', data: 'scores', x: 'pos', y: 'ftbrs', by: 'resp', groups: ['NR', 'R'], colors: { NR: '#EF6C6C', R: '#2E9E44' }, size: 1.8 }),
    dSig: significance({ frame: 'd', data: 'scores', column: 'ftbrs', by: 'grp', groups: ['InflFib', 'Other'], pairs: [['InflFib', 'Other']], test: 'mannwhitney' }),
    dAx: axes({ frame: 'd', x: { categories: ['Inflamed-fibrotic', 'Other'] }, y: { ticks: 0.04, format: '.2f', title: 'F TBRS ssGSEA score' }, box: false }),
    eBox: boxplot({ frame: 'e', data: 'scores', column: 'ttbrs', by: 'grp', groups: ['InflFib', 'Other'], width: 0.5, outliers: false, fill: 'none' }),
    ePts: points({ frame: 'e', data: 'scores', x: 'pos', y: 'ttbrs', by: 'resp', groups: ['NR', 'R'], colors: { NR: '#EF6C6C', R: '#2E9E44' }, size: 1.8 }),
    eSig: significance({ frame: 'e', data: 'scores', column: 'ttbrs', by: 'grp', groups: ['InflFib', 'Other'], pairs: [['InflFib', 'Other']], test: 'mannwhitney' }),
    eAx: axes({ frame: 'e', x: { categories: ['Inflamed-fibrotic', 'Other'] }, y: { ticks: 0.05, format: '.2f', title: 'T TBRS ssGSEA score' }, box: false }),
    deKey: legend({ frame: 'e', at: [1.6, 0.268], entries: [{ of: 'ePts', group: 'NR', text: 'NR' }, { of: 'ePts', group: 'R', text: 'R' }] }),

    // f, g: linear fits with their 95% bands, one panel per response group
    fNBand: band({ frame: 'fN', fit: 'fNR', level: 0.95, fill: '#DDDDDD' }),
    fNPts: points({ frame: 'fN', data: 'scores', where: { resp: 'NR' }, x: 'cafs', y: 'tgf', by: 'subtype', groups: SUB, colors: SUBC, size: 1.8 }),
    fNLine: plot({ frame: 'fN', fit: 'fNR', stroke: '#1f5fbf', width: 0.8 }),
    fNTxt: label({ frame: 'fN', at: [0.47, 0.258], text: 'slope {b1:u}', anchor: 'end', baseline: 'bottom' }),
    fNAx: axes({ frame: 'fN', x: { ticks: 0.1, format: '.1f', title: 'CAFs ssGSEA score (NR)' }, y: { ticks: 0.03, format: '.2f', title: 'TGFβ signalling ssGSEA score' }, box: false }),
    fRBand: band({ frame: 'fR', fit: 'fR', level: 0.95, fill: '#DDDDDD' }),
    fRPts: points({ frame: 'fR', data: 'scores', where: { resp: 'R' }, x: 'cafs', y: 'tgf', by: 'subtype', groups: SUB, colors: SUBC, size: 1.8 }),
    fRLine: plot({ frame: 'fR', fit: 'fR', stroke: '#1f5fbf', width: 0.8 }),
    fRTxt: label({ frame: 'fR', at: [0.47, 0.258], text: 'slope {b2:u}', anchor: 'end', baseline: 'bottom' }),
    fRAx: axes({ frame: 'fR', x: { ticks: 0.1, format: '.1f', title: 'CAFs ssGSEA score (R)' }, y: { labels: false }, box: false }),
    gNBand: band({ frame: 'gN', fit: 'gNR', level: 0.95, fill: '#DDDDDD' }),
    gNPts: points({ frame: 'gN', data: 'scores', where: { resp: 'NR' }, x: 'cafs', y: 'til', by: 'subtype', groups: SUB, colors: SUBC, size: 1.8 }),
    gNLine: plot({ frame: 'gN', fit: 'gNR', stroke: '#1f5fbf', width: 0.8 }),
    gNTxt: label({ frame: 'gN', at: [0.47, -0.43], text: 'slope {b3:u}', anchor: 'end', baseline: 'bottom' }),
    gNAx: axes({ frame: 'gN', x: { ticks: 0.1, format: '.1f', title: 'CAFs ssGSEA score (NR)' }, y: { ticks: 0.1, format: '.1f', title: 'TIL score ssGSEA score' }, box: false }),
    gRBand: band({ frame: 'gR', fit: 'gR', level: 0.95, fill: '#DDDDDD' }),
    gRPts: points({ frame: 'gR', data: 'scores', where: { resp: 'R' }, x: 'cafs', y: 'til', by: 'subtype', groups: SUB, colors: SUBC, size: 1.8 }),
    gRLine: plot({ frame: 'gR', fit: 'gR', stroke: '#1f5fbf', width: 0.8 }),
    gRTxt: label({ frame: 'gR', at: [0.47, -0.43], text: 'slope {b4:u}', anchor: 'end', baseline: 'bottom' }),
    gRAx: axes({ frame: 'gR', x: { ticks: 0.1, format: '.1f', title: 'CAFs ssGSEA score (R)' }, y: { labels: false }, box: false }),

    // h: TGFβ counts by response
    hBox: boxplot({ frame: 'h', data: 'tgfb', column: 'count', by: 'resp', groups: ['NR', 'R'], width: 0.55, outliers: false, colors: { NR: 'black', R: 'black' }, fills: { NR: '#EF6C6C', R: '#2E9E44' } }),
    hPts: points({ frame: 'h', data: 'tgfb', x: 'pos', y: 'count', fill: 'black', size: 1.8 }),
    hSig: significance({ frame: 'h', data: 'tgfb', column: 'count', by: 'resp', groups: ['NR', 'R'], pairs: [['NR', 'R']], test: 'mannwhitney' }),
    hAx: axes({ frame: 'h', x: { categories: ['NR', 'R'] }, y: { unit: 'mm^-2', ticks: '500 mm^-2', format: ',', title: 'TGFβ counts per mm²' }, box: false }),
    note: label({ at: ['183 mm', '164.3 mm'], text: 'd, e, h: {dSig:method_en}; f, g: least squares, 95% confidence bands', size: 5, anchor: 'end', baseline: 'bottom' }),

    letters: panelLabels({ of: ['respAx', 'dAx', 'eAx', 'fNAx', 'gNAx', 'hAx'], letters: ['a', 'd', 'e', 'f', 'g', 'h'] }),
  },
});

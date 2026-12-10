import { axes, brace, colorbar, csv, diagram, fit, frame, heatmap, image, imageFrame, label, legend, line, panelLabels, picture, plot, points } from 'reelgraph/diagram';
import gelPng from './images/r13_gel.png?inline';
import doseCsv from './data/r13_dose.csv?raw';
import ipCsv from './data/r13_ip.csv?raw';

/**
 * Replica of Science 2025 (silencing mitochondrial gene expression in living cells), Fig. 1A–C, E–G, J: a
 * [35S]Met labelling autoradiogram with lanes numbered and doses above (A), protein synthesis against the
 * dose of each chimera with a Hill fit and its half-inhibitory dose drawn as guide lines (B, C, E–G), and the
 * log2 fold change of mitochondrial RNAs after immunoprecipitation (J). The gel is a synthetic band image
 * and every number is synthetic (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const gel = image(gelPng, { source: 'images/r13_gel.png（合成条带，代替放射自显影；data/make2.py）' });
const DOSE = ['0', '2', '1', '0.5', '0.25', '0.125', '0.063', '0', '0.5', '0.25', '0.125', '0.063', '0.031', '0.016'];
const LANES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'];
const hill = (ic: string, h: string) => `100 % / (1 + (dose / ${ic})^${h})`;

export const mito = diagram({
  label: '复刻：线粒体翻译沉默（分子生物学）',
  preset: 'science-2',
  alt: '复刻 Science 2025 活细胞线粒体基因表达沉默一文图 1A–C、E–G、J 的版式：[35S]Met 标记放射自显影（合成条带，泳道编号与剂量），各嵌合体剂量下的蛋白合成及 Hill 拟合与半抑制剂量辅助线，免疫沉淀后线粒体 RNA 的 log2 倍数变化热图。数据为合成示例。',
  size: { width: 183, height: 165, unit: 'mm' },
  style: { textSize: 7 },
  images: { gel },
  data: {
    dose: csv(doseCsv, { columns: { dose: 'µM', synth: '%', panel: 'text', protein: 'text', series: 'text' }, source: src }),
    ip: csv(ipCsv, { columns: { chim: '', gene: '', lfc: '' }, source: src }),
  },
  // protein synthesis = 100 % / (1 + (dose / IC50)^h), fitted to every replicate of the chimera's target
  fits: {
    fB: fit({ data: 'dose', where: { series: 'bCOX1' }, x: 'dose', y: 'synth', model: hill('icB', 'hB'), params: { icB: '0.4 µM', hB: 1 } }),
    fC: fit({ data: 'dose', where: { series: 'cCOX1' }, x: 'dose', y: 'synth', model: hill('icC', 'hC'), params: { icC: '0.1 µM', hC: 1 } }),
    fE: fit({ data: 'dose', where: { series: 'eATP8' }, x: 'dose', y: 'synth', model: hill('icE', 'hE'), params: { icE: '0.1 µM', hE: 1 } }),
    fF: fit({ data: 'dose', where: { series: 'fCYTB' }, x: 'dose', y: 'synth', model: hill('icF', 'hF'), params: { icF: '0.03 µM', hF: 1 } }),
    fG: fit({ data: 'dose', where: { series: 'gND2' }, x: 'dose', y: 'synth', model: hill('icG', 'hG'), params: { icG: '0.03 µM', hG: 1 } }),
  },
  layout: {
    cols: [1, 1, 1],
    rows: [1.15, 1, 1],
    gap: [12, 18],
    cells: { a: [0, 0, 1, 2], b: [0, 2], c: [1, 0], e: [1, 1], f: [1, 2], g: [2, 0], j: [2, 1] },
  },
  frames: {
    a: imageFrame(gel, { cell: 'a' }),
    // the lanes as categories over the image: lane k is centred at pixel 30 k − 15
    aLanes: frame({ inset: { in: 'a', box: [0, 0, 1, 1] }, x: { range: [0.5, 14.5] }, y: { range: [0, 1] } }),
    b: frame({ cell: 'b', x: { range: ['0 µM', '2.1 µM'] }, y: { range: ['0 %', '125 %'] } }),
    c: frame({ cell: 'c', x: { range: ['0 µM', '0.52 µM'] }, y: { range: ['0 %', '125 %'] } }),
    e: frame({ cell: 'e', x: { range: ['0 µM', '0.52 µM'] }, y: { range: ['0 %', '125 %'] } }),
    f: frame({ cell: 'f', x: { range: ['0 µM', '0.52 µM'] }, y: { range: ['0 %', '125 %'] } }),
    g: frame({ cell: 'g', x: { range: ['0 µM', '0.26 µM'] }, y: { range: ['0 %', '125 %'] } }),
    j: frame({ cell: 'j', x: { range: [0.5, 5.5] }, y: { range: [0.5, 15.5] } }),
  },
  objects: {
    aPic: picture({ frame: 'a', image: 'gel' }),
    aAx: axes({ frame: 'aLanes', x: { categories: LANES, title: 'lane' }, y: { hidden: true }, box: false, size: 6 }),
    aTop: axes({ frame: 'aLanes', x: { side: 'top', categories: DOSE, rotate: 90, title: 'Jac1-COX1$^\\text{1–19}$ (1–7), pCox4-COX1$^\\text{1–19}$ (8–14), µM' }, y: { hidden: true }, box: false, size: 6 }),
    aCox: label({ frame: 'a', at: [-4, 48], text: 'COX1 –', size: 6, anchor: 'end', baseline: 'middle' }),
    aBrace: brace({ frame: 'a', from: [424, 8], to: [424, 236], side: 'right', text: '[³⁵S]met labeling', size: 6 }),

    // B, C, E–G: every replicate; the target's Hill fit and its IC50 as dashed guide lines
    bCtl: points({ frame: 'b', data: 'dose', where: { series: 'bND2' }, x: 'dose', y: 'synth', marker: 'square', fill: 'black', size: 1.8 }),
    bPts: points({ frame: 'b', data: 'dose', where: { series: 'bCOX1' }, x: 'dose', y: 'synth', fill: '#2B4C9B', size: 1.8 }),
    bFit: plot({ frame: 'b', fit: 'fB', stroke: '#2B4C9B', width: 0.8 }),
    bV: line({ frame: 'b', from: ['icB', '0 %'], to: ['icB', '50 %'], dash: '1 0.8', width: 0.5 }),
    bH: line({ frame: 'b', from: ['0 µM', '50 %'], to: ['icB', '50 %'], dash: '1 0.8', width: 0.5 }),
    bKey: legend({ frame: 'b', at: ['0.9 µM', '124 %'], size: 6, entries: [{ of: 'bCtl', text: 'ND2' }, { of: 'bPts', text: 'COX1', with: 'bFit' }] }),
    bIc: label({ frame: 'b', at: ['2.05 µM', '58 %'], text: 'IC₅₀ = {icB in µM:u}', size: 6, anchor: 'end' }),
    bAx: axes({ frame: 'b', x: { unit: 'µM', ticks: '0.5 µM', format: '.1f', title: '[Jac1-COX1$^\\text{1–19}$] (µM)' }, y: { unit: '%', ticks: '50 %', title: 'Protein synthesis\n(% of control)' }, box: false }),

    cCtl: points({ frame: 'c', data: 'dose', where: { series: 'cND2' }, x: 'dose', y: 'synth', marker: 'square', fill: 'black', size: 1.8 }),
    cPts: points({ frame: 'c', data: 'dose', where: { series: 'cCOX1' }, x: 'dose', y: 'synth', fill: '#D62728', size: 1.8 }),
    cFit: plot({ frame: 'c', fit: 'fC', stroke: '#D62728', width: 0.8 }),
    cV: line({ frame: 'c', from: ['icC', '0 %'], to: ['icC', '50 %'], dash: '1 0.8', width: 0.5 }),
    cH: line({ frame: 'c', from: ['0 µM', '50 %'], to: ['icC', '50 %'], dash: '1 0.8', width: 0.5 }),
    cKey: legend({ frame: 'c', at: ['0.25 µM', '124 %'], size: 6, entries: [{ of: 'cCtl', text: 'ND2' }, { of: 'cPts', text: 'COX1', with: 'cFit' }] }),
    cIc: label({ frame: 'c', at: ['0.51 µM', '58 %'], text: 'IC₅₀ = {icC in µM:u}', size: 6, anchor: 'end' }),
    cAx: axes({ frame: 'c', x: { unit: 'µM', ticks: '0.2 µM', format: '.1f', title: '[pCox4-COX1$^\\text{1–19}$] (µM)' }, y: { unit: '%', ticks: '50 %', title: 'Protein synthesis\n(% of control)' }, box: false }),

    eCtl: points({ frame: 'e', data: 'dose', where: { series: 'eCOX2' }, x: 'dose', y: 'synth', marker: 'square', fill: 'black', size: 1.8 }),
    ePts: points({ frame: 'e', data: 'dose', where: { series: 'eATP8' }, x: 'dose', y: 'synth', marker: 'triangle', fill: '#D62728', size: 1.8 }),
    eFit: plot({ frame: 'e', fit: 'fE', stroke: '#D62728', width: 0.8 }),
    eV: line({ frame: 'e', from: ['icE', '0 %'], to: ['icE', '50 %'], dash: '1 0.8', width: 0.5 }),
    eH: line({ frame: 'e', from: ['0 µM', '50 %'], to: ['icE', '50 %'], dash: '1 0.8', width: 0.5 }),
    eKey: legend({ frame: 'e', at: ['0.25 µM', '124 %'], size: 6, entries: [{ of: 'eCtl', text: 'COX2' }, { of: 'ePts', text: 'ATP8', with: 'eFit' }] }),
    eIc: label({ frame: 'e', at: ['0.51 µM', '58 %'], text: 'IC₅₀ = {icE in µM:u}', size: 6, anchor: 'end' }),
    eAx: axes({ frame: 'e', x: { unit: 'µM', ticks: '0.2 µM', format: '.1f', title: '[pCox4-ATP8$^\\text{6–28}$] (µM)' }, y: { unit: '%', ticks: '50 %', title: 'Protein synthesis\n(% of control)' }, box: false }),

    fCtl: points({ frame: 'f', data: 'dose', where: { series: 'fND2' }, x: 'dose', y: 'synth', marker: 'square', fill: 'black', size: 1.8 }),
    fPts: points({ frame: 'f', data: 'dose', where: { series: 'fCYTB' }, x: 'dose', y: 'synth', fill: '#E67E22', size: 1.8 }),
    fFit: plot({ frame: 'f', fit: 'fF', stroke: '#E67E22', width: 0.8 }),
    fV: line({ frame: 'f', from: ['icF', '0 %'], to: ['icF', '50 %'], dash: '1 0.8', width: 0.5 }),
    fH: line({ frame: 'f', from: ['0 µM', '50 %'], to: ['icF', '50 %'], dash: '1 0.8', width: 0.5 }),
    fKey: legend({ frame: 'f', at: ['0.25 µM', '124 %'], size: 6, entries: [{ of: 'fCtl', text: 'ND2' }, { of: 'fPts', text: 'CYTB', with: 'fFit' }] }),
    fIc: label({ frame: 'f', at: ['0.51 µM', '58 %'], text: 'IC₅₀ = {icF in µM:u}', size: 6, anchor: 'end' }),
    fAx: axes({ frame: 'f', x: { unit: 'µM', ticks: '0.2 µM', format: '.1f', title: '[pCox4-CYTB$^\\text{6–24}$] (µM)' }, y: { unit: '%', ticks: '50 %', title: 'Protein synthesis\n(% of control)' }, box: false }),

    gCtl: points({ frame: 'g', data: 'dose', where: { series: 'gCYTB' }, x: 'dose', y: 'synth', marker: 'square', fill: 'black', size: 1.8 }),
    gPts: points({ frame: 'g', data: 'dose', where: { series: 'gND2' }, x: 'dose', y: 'synth', marker: 'diamond', fill: '#6A4C93', size: 1.8 }),
    gFit: plot({ frame: 'g', fit: 'fG', stroke: '#6A4C93', width: 0.8 }),
    gV: line({ frame: 'g', from: ['icG', '0 %'], to: ['icG', '50 %'], dash: '1 0.8', width: 0.5 }),
    gH: line({ frame: 'g', from: ['0 µM', '50 %'], to: ['icG', '50 %'], dash: '1 0.8', width: 0.5 }),
    gKey: legend({ frame: 'g', at: ['0.125 µM', '124 %'], size: 6, entries: [{ of: 'gCtl', text: 'CYTB' }, { of: 'gPts', text: 'ND2', with: 'gFit' }] }),
    gIc: label({ frame: 'g', at: ['0.255 µM', '58 %'], text: 'IC₅₀ = {icG in µM:u}', size: 6, anchor: 'end' }),
    gAx: axes({ frame: 'g', x: { unit: 'µM', ticks: '0.1 µM', format: '.1f', title: '[pCox4-ND2$^\\text{12–29}$] (µM)' }, y: { unit: '%', ticks: '50 %', title: 'Protein synthesis\n(% of control)' }, box: false }),

    // J: log2 fold change per mitochondrial RNA and chimera
    jMap: heatmap({ frame: 'j', data: 'ip', x: 'chim', y: 'gene', z: 'lfc', range: [-2, 2], colormap: 'coolwarm' }),
    jAx: axes({ frame: 'j', x: { side: 'top', categories: ['COX1$^\\text{1–19}$', 'COX1$^\\text{19–42}$', 'COX1$^\\text{40–64}$', 'COX1$^\\text{65–82}$', 'COX1$^\\text{85–104}$'], rotate: 90, title: 'IP: mL45$^\\mathrm{FLAG}$' }, y: { categories: ['RNR2', 'RNR1', 'ND6', 'ND5', 'ND4L', 'ND4', 'ND3', 'ND2', 'ND1', 'CYTB', 'COX3', 'COX2', 'COX1', 'ATP8', 'ATP6'] }, size: 6 }),
    jBar: colorbar({ frame: 'j', of: 'jMap', ticks: 2, title: 'log₂(FC chimera/control)', size: 6 }),

    note: label({ at: ['183 mm', '150 mm'], text: 'Hill fits; IC₅₀ ± {fB:method_en}', size: 6, anchor: 'end', baseline: 'bottom' }),
    letters: panelLabels({ of: ['aPic', 'bAx', 'cAx', 'eAx', 'fAx', 'gAx', 'jAx'], letters: ['A', 'B', 'C', 'E', 'F', 'G', 'J'], format: 'A', size: 10 }),
  },
});

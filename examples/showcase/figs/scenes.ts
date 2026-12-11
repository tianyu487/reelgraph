import { axes, band, circle, connector, diagram, frame, icon, label, legend, line, node, param, plot, points, significance, summary } from 'reelgraph/diagram';
import { data, fits, icons } from './assay';

/**
 * The same experiment for the explainer video, drawn at 16:9 (160 × 90 mm, scaled to 1920 × 1080).
 * These read the same rows and fits as figure1.ts, so the video cannot disagree with the paper.
 */
const page = { width: 160, height: 90, unit: 'mm' } as const;

/** The assay, step by step. */
export const methods = diagram({
  label: 'Video: assay',
  alt: 'Assay schematic: tumour cells, a 96-well plate treated for 72 h with RG-7 alone or with S, a luminescence plate reader, and the fit.',
  size: page,
  style: { textSize: 11 },
  icons,
  objects: {
    cells: icon({ icon: 'cell', at: ['8 mm', '50 mm'], origin: 'bottomLeft', height: 18, text: 'Tumour cells' }),
    plate: icon({ icon: 'plate', after: 'cells', gap: 12, align: 'bottom', height: 18, text: '96-well plate\nRG-7 ± S, 9 doses, 72 h' }),
    read: icon({ icon: 'reader', after: 'plate', gap: 12, align: 'bottom', height: 18, text: 'Luminescence (ATP)' }),
    fitBox: node({ after: 'read', gap: 10, text: '% of vehicle\n4-parameter fit', shape: 'round' }),
    s1: connector({ from: 'cells', to: 'plate' }),
    s2: connector({ from: 'plate', to: 'read' }),
    s3: connector({ from: 'read', to: 'fitBox' }),
    credit: label({ at: ['8 mm', '86 mm'], text: 'Icons: {icons:credit}', size: 6, anchor: 'start', color: 'gray' }),
  },
});

/**
 * The dose–response curves with a concentration that moves (parameter lc = log10 of the concentration in µM,
 * keyframed in the video): a dashed line at that concentration and a dot on each fitted curve, with the
 * viabilities the fits give there.
 */
export const sweep = diagram({
  label: 'Video: dose sweep',
  alt: 'Dose–response curves of RG-7 alone and with S, with a moving concentration marker and the fitted viability of each curve at that concentration. Illustrative data.',
  size: page,
  style: { textSize: 10 },
  data,
  fits,
  params: { lc: param(-2, '', { min: -2.5, max: 1.45, label: 'log₁₀(concentration / µM)' }) },
  derived: {
    cx: '10^lc * 1 µM',
    yM: 'botM + (topM - botM) / (1 + (cx / IC50M)^hM)',
    yC: 'botC + (topC - botC) / (1 + (cx / IC50C)^hC)',
  },
  frames: { p: frame({ box: [20, 8, 94, 66], x: { range: ['0.001 µM', '100 µM'], log: true }, y: { range: [0, '125 %'] } }) },
  objects: {
    bandM: band({ frame: 'p', fit: 'mono', level: 0.95, fill: 'blue' }),
    bandC: band({ frame: 'p', fit: 'combo', level: 0.95, fill: 'orange' }),
    curveM: plot({ frame: 'p', fit: 'mono', stroke: 'blue', width: 1.5 }),
    curveC: plot({ frame: 'p', fit: 'combo', stroke: 'orange', width: 1.5 }),
    wells: points({ frame: 'p', data: 'dose', x: 'conc', y: 'viability', by: 'condition', groups: ['mono', 'combo'], colors: { mono: 'blue', combo: 'orange' }, size: 4, edge: 'white' }),
    ax: axes({ frame: 'p', x: { unit: 'µM', title: 'RG-7 (µM)' }, y: { unit: '%', ticks: '25 %', title: 'Viability (% of vehicle)' } }),
    key: legend({ at: ['122 mm', '66 mm'], entries: [{ of: 'curveM', text: 'RG-7 alone' }, { of: 'curveC', text: 'RG-7 + S' }] }),
    // the moving concentration
    guide: line({ frame: 'p', from: ['cx', 0], to: ['cx', '125 %'], stroke: 'gray', dash: true }),
    stemM: line({ frame: 'p', from: ['cx', 0], to: ['cx', 'yM'], stroke: 'none' }),
    stemC: line({ frame: 'p', from: ['cx', 0], to: ['cx', 'yC'], stroke: 'none' }),
    dotM: circle({ center: 'stemM.end', r: '1.6 mm', fill: 'blue', stroke: 'white', overlap: true }),
    dotC: circle({ center: 'stemC.end', r: '1.6 mm', fill: 'orange', stroke: 'white', overlap: true }),
    readout: label({ at: ['122 mm', '10 mm'], text: 'RG-7 dose: {cx in µM:.3g}\n\nRG-7 alone: {yM in %:.0f}\nRG-7 + S: {yC in %:.0f}', anchor: 'start', baseline: 'top' }),
    ic50: label({ at: ['122 mm', '40 mm'], text: 'IC₅₀\nRG-7 alone: {IC50M in µM:u}\nRG-7 + S: {IC50C in µM:u}', size: 9, anchor: 'start', baseline: 'top', color: 'gray' }),
    note: label({ at: ['20 mm', '88 mm'], text: 'Illustrative data. Curves: 4-parameter logistic fits; shading: 95% confidence bands.', size: 7, anchor: 'start', color: 'gray' }),
  },
});

/** One concentration, four groups, with the tests computed from the wells. */
export const compare = diagram({
  label: 'Video: 1 µM comparison',
  alt: 'Viability at 1 µM: vehicle, S, RG-7 and RG-7 + S as mean ± s.d. bars with the six wells and Welch t-test P values (Holm). Illustrative data.',
  size: page,
  style: { textSize: 10 },
  data,
  frames: { c: frame({ box: [30, 8, 100, 64], x: { range: [0.4, 4.6] }, y: { range: [0, '150 %'] } }) },
  objects: {
    bars: summary({ frame: 'c', data: 'endpoint', column: 'viability', by: 'group', groups: ['vehicle', 'S', 'RG7', 'RG7S'], width: 0.62, stat: 'mean-sd', bars: true, fills: { vehicle: '#D9D9D9', S: '#D9D9D9', RG7: '#9EC3E6', RG7S: '#F6C28B' } }),
    dots: points({ frame: 'c', data: 'endpoint', x: 'x', y: 'viability', fill: 'black', size: 3 }),
    ax: axes({ frame: 'c', x: { categories: ['Vehicle', 'S', 'RG-7', 'RG-7 + S'] }, y: { unit: '%', ticks: '25 %', title: 'Viability at 1 µM (%)' } }),
    sig: significance({ frame: 'c', data: 'endpoint', column: 'viability', by: 'group', groups: ['vehicle', 'S', 'RG7', 'RG7S'], pairs: [['vehicle', 'S'], ['vehicle', 'RG7'], ['RG7', 'RG7S']], test: 'welch', adjust: 'holm', show: 'p' }),
    note: label({ at: ['30 mm', '88 mm'], text: 'Bars: mean ± s.d., n = 6 wells per group; {sig:method}. Illustrative data.', size: 7, anchor: 'start', color: 'gray' }),
  },
});

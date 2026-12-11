import { axes, band, connector, diagram, frame, icon, label, legend, node, panelLabels, plot, points, significance, summary, table } from 'reelgraph/diagram';
import { data, fits, icons } from './assay';

/**
 * Figure 1 as a journal would print it (Nature, double column): the assay (a), the dose–response curves with
 * their 95% confidence bands (b), viability at 1 µM with Welch's tests (c) and the fitted parameters (d).
 * Every number in the figure is computed from data/*.csv when the figure is drawn; none is typed.
 */
export const figure1 = diagram({
  label: 'Figure 1 (paper)',
  preset: 'nature-double',
  alt: 'Four panels. a, assay: cells seeded in a 96-well plate, treated for 72 h with RG-7 alone or with S at nine concentrations, viability read by luminescence. b, viability against RG-7 concentration on a log axis for both conditions with four-parameter logistic fits and 95% confidence bands; the curve with S lies to the left. c, viability at 1 µM for vehicle, S, RG-7 and RG-7 + S as mean ± s.d. bars with the six wells and Welch t-test P values. d, table of fitted IC50 with 95% confidence intervals, Hill slopes and residual standard deviation. Illustrative data.',
  size: { width: 183, height: 124, unit: 'mm' },
  style: { textSize: 7 },
  data,
  fits,
  icons,
  layout: {
    cols: [1.35, 1, 0.95],
    rows: [0.26, 1],
    gap: [9, 9],
    margin: [0, 0, 0, 9],
    cells: { a: [0, 0, 1, 3], b: [1, 0], c: [1, 1], d: [1, 2] },
  },
  frames: {
    a: frame({ cell: 'a', x: { range: [0, 100] }, y: { range: [0, 10] } }),
    b: frame({ cell: 'b', x: { range: ['0.001 µM', '100 µM'], log: true }, y: { range: [0, '125 %'] } }),
    c: frame({ cell: 'c', x: { range: [0.4, 4.6] }, y: { range: [0, '150 %'] } }),
    d: frame({ cell: 'd', x: { range: [0, 1] }, y: { range: [0, 1] } }),
  },
  objects: {
    // a: the assay, left to right
    axA: axes({ frame: 'a', x: { hidden: true }, y: { hidden: true }, box: false }),
    cells: icon({ frame: 'a', icon: 'cell', at: [3, 2.2], origin: 'bottomLeft', height: 11, text: 'Tumour cells' }),
    plate: icon({ frame: 'a', icon: 'plate', after: 'cells', gap: 22, align: 'bottom', height: 11, text: '3,000 cells per well\nRG-7 ± S, 9 doses, 72 h' }),
    read: icon({ frame: 'a', icon: 'reader', after: 'plate', gap: 22, align: 'bottom', height: 11, text: 'Luminescence (ATP)' }),
    fitBox: node({ after: 'read', gap: 22, text: '% of vehicle\n4-parameter fit', shape: 'round' }),
    s1: connector({ from: 'cells', to: 'plate' }),
    s3: connector({ from: 'plate', to: 'read' }),
    s4: connector({ from: 'read', to: 'fitBox' }),

    // b: dose–response, every well drawn, fits with 95% bands
    bandM: band({ frame: 'b', fit: 'mono', level: 0.95, fill: 'blue' }),
    bandC: band({ frame: 'b', fit: 'combo', level: 0.95, fill: 'orange' }),
    curveM: plot({ frame: 'b', fit: 'mono', stroke: 'blue', width: 1 }),
    curveC: plot({ frame: 'b', fit: 'combo', stroke: 'orange', width: 1 }),
    wells: points({ frame: 'b', data: 'dose', x: 'conc', y: 'viability', by: 'condition', groups: ['mono', 'combo'], colors: { mono: 'blue', combo: 'orange' }, size: 2.6, edge: 'white' }),
    axB: axes({ frame: 'b', x: { unit: 'µM', title: 'RG-7 (µM)' }, y: { unit: '%', ticks: '25 %', title: 'Viability (% of vehicle)' } }),
    keyB: legend({ frame: 'b', at: ['0.0013 µM', '40 %'], size: 6, entries: [{ of: 'curveM', text: 'RG-7' }, { of: 'curveC', text: 'RG-7 + S (1 µM)' }] }),

    // c: one dose, six wells per group
    bars: summary({ frame: 'c', data: 'endpoint', column: 'viability', by: 'group', groups: ['vehicle', 'S', 'RG7', 'RG7S'], width: 0.62, stat: 'mean-sd', bars: true, fills: { vehicle: '#D9D9D9', S: '#D9D9D9', RG7: '#9EC3E6', RG7S: '#F6C28B' } }),
    dots: points({ frame: 'c', data: 'endpoint', x: 'x', y: 'viability', fill: 'black', size: 1.8 }),
    axC: axes({ frame: 'c', x: { categories: ['Vehicle', 'S', 'RG-7', 'RG-7\n+ S'] }, y: { unit: '%', ticks: '25 %', title: 'Viability at 1 µM (%)' } }),
    sig: significance({ frame: 'c', data: 'endpoint', column: 'viability', by: 'group', groups: ['vehicle', 'S', 'RG7', 'RG7S'], pairs: [['vehicle', 'S'], ['vehicle', 'RG7'], ['RG7', 'RG7S']], test: 'welch', adjust: 'holm', show: 'p' }),

    // d: the fitted parameters, read from the fits
    axD: axes({ frame: 'd', x: { hidden: true }, y: { hidden: true }, box: false }),
    params: table({
      frame: 'd', at: [0, 0.98], size: 6, swatches: ['curveM', 'curveC'],
      header: ['', 'IC₅₀ (µM)', '95% CI (µM)', 'Hill h'],
      rows: [
        ['RG-7', '{IC50M in µM:#.2f}', '{IC50M in µM:#ci95r}', '{hM:.2f}'],
        ['RG-7 + S', '{IC50C in µM:#.3f}', '{IC50C in µM:#ci95r}', '{hC:.2f}'],
      ],
    }),
    shift: label({ frame: 'd', at: [0, 0.7], text: 'IC₅₀ shift with S: {shiftRatio:.1f}-fold', size: 6, anchor: 'start' }),
    noteD: label({ frame: 'd', at: [0, 0.6], text: 'n = 3 wells per dose; fits to every well,\nuncertainties from the residual scatter\n(Student t, {mono_dof:.0f} d.f.).', size: 5, anchor: 'start', baseline: 'top', color: 'gray' }),

    letters: panelLabels({ of: ['axA', 'axB', 'axC', 'axD'] }),
    caption: label({ at: ['0 mm', '123.5 mm'], text: 'Bars: mean ± s.d., n = 6 wells; {sig:method_en}. Bands: 95% confidence.\nIllustrative data. Icons: {icons:credit}', size: 5, anchor: 'start', baseline: 'bottom', color: 'gray' }),
  },
  derived: { shiftRatio: 'IC50M / IC50C' },
});


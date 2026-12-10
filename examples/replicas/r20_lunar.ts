import { axes, csv, dataLine, diagram, fit, frame, label, legend, line, panelLabels, plot, points } from 'reelgraph/diagram';
import afCsv from './data/r20_af.csv?raw';
import lostCsv from './data/r20_lost.csv?raw';

/**
 * Replica of Nature 2025 (a reinforced lunar dynamo recorded by Chang'e-6 farside basalt), Fig. 3a, c, d: the
 * orthogonal projections of stepwise AF demagnetization (a), NRM lost against ARM lost (bottom axis) and IRM lost
 * (top axis) with the palaeointensities from straight-line fits over the selected high-field steps (c), and the
 * normalized decay of NRM, ARM and IRM (d). Synthetic data (data/make2.py); moments are in 10⁻¹⁰ A m² (the columns' unit).
 */
const src = 'data/make2.py（合成示例数据）';

export const lunar = diagram({
  label: '复刻：嫦娥六号古地磁（行星科学）',
  preset: 'nature-1.5',
  alt: '复刻 Nature 2025 嫦娥六号月背玄武岩古地磁一文图 3a、c、d 的版式：逐步交变退磁的正交投影，NRM 损失对 ARM 损失（下轴）与 IRM 损失（上轴）及在所选高场步上直线拟合得到的古强度，以及 NRM、ARM、IRM 的归一化衰减。数据为合成示例。',
  size: { width: 120, height: 110, unit: 'mm' },
  style: { textSize: 6 },
  data: {
    af: csv(afCsv, { columns: { af: 'mT', x: '', y: '', z: '', nrm: '', arm: '', irm: '', step: 'text' }, source: src }),
    lost: csv(lostCsv, { columns: { af: 'mT', nrmLost: '10^-10 A m^2', armLost: '10^-10 A m^2', irmLost: '10^-10 A m^2', nrmN: '', armN: '', irmN: '', sel: 'text' }, source: src }),
  },
  // NRM lost against ARM / IRM lost over the selected steps (≥ 52 mT): straight lines
  fits: {
    fArm: fit({ data: 'lost', where: { sel: 'sel' }, x: 'armLost', y: 'nrmLost', model: 'cA + sA * armLost', params: { cA: '0 A*m^2', sA: 1 } }),
    fIrm: fit({ data: 'lost', where: { sel: 'sel' }, x: 'irmLost', y: 'nrmLost', model: 'cI + sI * irmLost', params: { cI: '0 A*m^2', sI: 0.03 } }),
  },
  derived: {
    // B_ARM = (ΔNRM/ΔARM) · B_lab / f′ with a 50 µT bias field and f′ = 1.34; B_IRM = a · ΔNRM/ΔIRM with a = 3,000 µT
    bArm: 'sA * 50 µT / 1.34',
    bIrm: 'sI * 3000 µT',
  },
  layout: { cols: [1, 1], rows: [0.8, 1], gap: [14, 14], margin: [0, 0, 0, 4], cells: { a: [0, 0, 1, 2], c: [1, 0], d: [1, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: [-3, 21] }, y: { range: [-4, 30] } }),
    c: frame({ cell: 'c', x: { range: ['0 A*m^2', '25e-10 A*m^2'] }, y: { range: ['-1e-10 A*m^2', '33e-10 A*m^2'] } }),
    cTop: frame({ cell: 'c', x: { range: ['0 A*m^2', '1100e-10 A*m^2'] }, y: { range: ['-1e-10 A*m^2', '33e-10 A*m^2'] } }),
    d: frame({ cell: 'd', x: { range: ['0 mT', '150 mT'] }, y: { range: [0, 1.05] } }),
  },
  objects: {
    // a: x against y (horizontal plane, filled) and x against z (vertical plane, open), axes through the origin
    aX: line({ frame: 'a', from: [-3, 0], to: [21, 0], width: 0.5 }),
    aY: line({ frame: 'a', from: [0, -4], to: [0, 30], width: 0.5 }),
    hLine: dataLine({ frame: 'a', data: 'af', x: 'x', y: 'y', stroke: '#2B5C8A', width: 0.6 }),
    hPts: points({ frame: 'a', data: 'af', x: 'x', y: 'y', by: 'step', groups: ['low', 'high'], colors: { low: '#2B5C8A', high: '#C62828' }, size: 2.2 }),
    vLine: dataLine({ frame: 'a', data: 'af', x: 'x', y: 'z', stroke: '#2B5C8A', width: 0.6 }),
    vPts: points({ frame: 'a', data: 'af', x: 'x', y: 'z', marker: 'square', fill: 'white', edge: '#2B5C8A', size: 2.2 }),
    aKey: legend({ frame: 'a', at: [14.6, 24], entries: [{ of: 'hPts', group: 'low', text: 'horizontal, AF 0–50 mT' }, { of: 'hPts', group: 'high', text: 'horizontal, AF 52–150 mT' }, { of: 'vPts', text: 'vertical' }] }),
    aNrm: label({ frame: 'a', at: [20.5, -1], text: 'NRM 3.22 × 10⁻⁹ Am²', anchor: 'end', baseline: 'top' }),
    aAx: axes({ frame: 'a', x: { hidden: true }, y: { hidden: true }, box: false }),

    // c: NRM lost against ARM lost (circles) and IRM lost (squares, top axis), the fits over the selected steps
    cArm: points({ frame: 'c', data: 'lost', x: 'armLost', y: 'nrmLost', by: 'sel', groups: ['no', 'sel'], colors: { no: '#2B5C8A', sel: '#F0A030' }, edge: 'black', edgeWidth: 0.3, size: 2 }),
    cArmFit: plot({ frame: 'c', fit: 'fArm', stroke: '#F0A030', width: 0.8 }),
    cIrm: points({ frame: 'cTop', data: 'lost', x: 'irmLost', y: 'nrmLost', marker: 'square', fill: '#5CC5C5', edge: 'black', edgeWidth: 0.3, size: 2 }),
    cIrmFit: plot({ frame: 'cTop', fit: 'fIrm', stroke: '#2E9E9E', width: 0.8, dash: '1.5 0.8' }),
    cText: label({ frame: 'c', at: ['24.5e-10 A*m^2', '0 A*m^2'], text: '$B_\\mathrm{ARM}$ {bArm in µT:.2f}, $B_\\mathrm{IRM}$ {bIrm in µT:.2f}', anchor: 'end', baseline: 'bottom' }),
    cAx: axes({ frame: 'c', x: { unit: '10^-10 A m^2', ticks: '5e-10 A*m^2', title: 'ARM lost (10⁻¹⁰ A m²)' }, y: { unit: '10^-10 A m^2', ticks: '10e-10 A*m^2', title: 'NRM lost (10⁻¹⁰ A m²)' }, box: false }),
    cTopAx: axes({ frame: 'cTop', x: { side: 'top', unit: '10^-10 A m^2', ticks: '200e-10 A*m^2', format: ',', title: 'IRM lost (10⁻¹⁰ A m²)' } }),

    // d: normalized decay; the selected steps ringed
    dNrm: points({ frame: 'd', data: 'lost', x: 'af', y: 'nrmN', fill: '#4A7FD0', size: 2 }),
    dArm: points({ frame: 'd', data: 'lost', x: 'af', y: 'armN', marker: 'diamond', fill: '#E8B76A', size: 2 }),
    dIrm: points({ frame: 'd', data: 'lost', x: 'af', y: 'irmN', marker: 'square', fill: '#5CC5C5', size: 2 }),
    dSel: points({ frame: 'd', data: 'lost', where: { sel: 'sel' }, x: 'af', y: 'nrmN', fill: 'none', edge: '#C62828', edgeWidth: 0.6, size: 3 }),
    dKey: legend({ frame: 'd', at: ['95 mT', 1.02], entries: [{ of: 'dNrm', text: 'NRM' }, { of: 'dArm', text: 'ARM' }, { of: 'dIrm', text: 'IRM' }, { of: 'dSel', text: 'Select' }] }),
    dAx: axes({ frame: 'd', x: { unit: 'mT', ticks: '25 mT', title: 'AF (mT)' }, y: { ticks: 0.2, format: '.1f', title: 'Normalized remanence' }, box: false }),
    note: label({ at: ['120 mm', '109.3 mm'], text: 'c: B from least-squares slopes over the steps ≥ 52 mT', size: 5, anchor: 'end', baseline: 'bottom' }),

    letters: panelLabels({ of: ['aAx', 'cAx', 'dAx'], letters: ['a', 'c', 'd'] }),
  },
});

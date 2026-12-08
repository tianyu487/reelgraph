import { axes, band, csv, diagram, fit, frame, label, legend, line, panelLabels, plot, points } from 'reelgraph/diagram';
import t2Csv from './data/r03_c_t2.csv?raw';
import t13Csv from './data/r03_c_t13.csv?raw';
import t16Csv from './data/r03_c_t16.csv?raw';
import dExp from './data/r03_d_exp.csv?raw';
import dSim from './data/r03_d_sim.csv?raw';

/**
 * Replica of Nature 2025 (sub-part-per-trillion test of the Standard Model with atomic hydrogen), Fig. 3:
 * (a) simulated line-shift curves across the transverse velocity with the velocity distributions shaded at
 * top and bottom, (b) the detail at the Bragg resonance, (c) line shapes of three velocity groups with error
 * bars, a simulation and a fitted doublet, (d) transition frequencies at three beam angles. The curves of
 * a and b are made-up smooth functions; c and d are synthetic data (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';
const cCols = { detuning: 'MHz', signal: '', err: '' };
const dCols = { angle: '', shift: 'kHz', err: 'kHz' };
const doublet = (p: string) => `${p}a * (exp(-((detuning - ${p}s) / ${p}w)^2) + exp(-((detuning + ${p}s) / ${p}w)^2)) + ${p}b`;

export const hydrogen = diagram({
  label: '复刻：氢原子光谱（原子物理）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 氢原子精密光谱一文图 3 的版式：a 为横向速度上的模拟频移曲线和上下两侧的速度分布填色；b 为布拉格共振处的细节；c 为三个速度组的线形（带误差棒的数据、模拟和双峰拟合）；d 为三个束流角度下的跃迁频率。曲线和数据均为示意。',
  size: { width: 183, height: 112, unit: 'mm' },
  style: { textSize: 6.5 },
  data: {
    t2: csv(t2Csv, { columns: cCols, source: src }),
    t13: csv(t13Csv, { columns: cCols, source: src }),
    t16: csv(t16Csv, { columns: cCols, source: src }),
    dexp: csv(dExp, { columns: dCols, source: src }),
    dsim: csv(dSim, { columns: dCols, source: src }),
  },
  fits: {
    voigt2: fit({ data: 't2', x: 'detuning', y: 'signal', sigma: 'err', model: doublet('v2'), params: { v2a: 4, v2s: '6 MHz', v2w: '5 MHz', v2b: 0.1 } }),
  },
  layout: { cols: [2.3, 1], rows: [1.15, 1], gap: [9, 9], cells: { a: [0, 0], b: [0, 1], c: [1, 0], d: [1, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: [-0.6, 4.3] }, y: { range: ['-6.5 kHz', '6.5 kHz'] } }),
    b: frame({ cell: 'b', x: { range: [0.94, 1.065] }, y: { range: ['-40 kHz', '260 kHz'] } }),
    c: frame({ cell: 'c', x: { range: ['-32 MHz', '32 MHz'] }, y: { range: [0, 5] } }),
    d: frame({ cell: 'd', x: { range: [-2, 14] }, y: { range: ['-4 kHz', '4 kHz'] } }),
  },
  objects: {
    // a: velocity distributions hanging from the top and standing on the bottom
    topT16: band({ frame: 'a', var: 'x', fn: ['6.5 kHz - 2.4 kHz * exp(-(x / 0.45)^2)', '6.5 kHz'], range: [-0.6, 1.6], fill: '#B9B9C9' }),
    topT13: band({ frame: 'a', var: 'x', fn: ['6.5 kHz - 1.6 kHz * exp(-((x - 0.7) / 0.6)^2)', '6.5 kHz'], range: [-0.6, 2.4], fill: '#A8D8A0' }),
    topT2: band({ frame: 'a', var: 'x', fn: ['6.5 kHz - 1.8 kHz * exp(-((x - 1.9) / 1.3)^2)', '6.5 kHz'], range: [-0.6, 4.3], fill: '#F7B27A' }),
    botT2: band({ frame: 'a', var: 'x', fn: ['-6.5 kHz', '-6.5 kHz + 1.9 kHz * exp(-((x - 2.4) / 1.3)^2)'], range: [-0.6, 4.3], fill: '#F7B27A' }),
    botT13: band({ frame: 'a', var: 'x', fn: ['-6.5 kHz', '-6.5 kHz + 1.6 kHz * exp(-((x - 1.1) / 0.6)^2)'], range: [-0.6, 2.6], fill: '#A8D8A0' }),
    botT16: band({ frame: 'a', var: 'x', fn: ['-6.5 kHz', '-6.5 kHz + 1.7 kHz * exp(-((x - 0.6) / 0.45)^2)'], range: [-0.6, 1.8], fill: '#C3B5E0' }),
    zeroA: line({ frame: 'a', from: [-0.6, '0 kHz'], to: [4.3, '0 kHz'], dash: '0.6 0.6', width: 0.4, stroke: 'gray' }),
    v0: line({ frame: 'a', from: [0, '-6.5 kHz'], to: [0, '6.5 kHz'], dash: '0.6 0.6', width: 0.4, stroke: 'gray' }),
    v1: line({ frame: 'a', from: [1, '-6.5 kHz'], to: [1, '6.5 kHz'], width: 0.8 }),
    // the line shifts: each branch drawn on its own side of the resonance
    blueL: plot({ frame: 'a', fn: '-0.6 kHz - 5 kHz * x^2', range: [-0.6, 0], stroke: '#2E86C1', width: 0.9 }),
    blueM: plot({ frame: 'a', fn: '-0.6 kHz - 1.5 kHz * x^2 - 2.5 kHz * exp(-(1 - x) / 0.05)', range: [0, 0.995], stroke: '#2E86C1', width: 0.9 }),
    blueR: plot({ frame: 'a', fn: '2.5 kHz - 3.5 kHz * exp(-(x - 1) / 0.45)', range: [1.005, 4.3], stroke: '#2E86C1', width: 0.9 }),
    redL: plot({ frame: 'a', fn: '-0.7 kHz - 6 kHz * x^2', range: [-0.6, 0], stroke: '#A93226', width: 0.9, dash: '1.5 0.8' }),
    redM: plot({ frame: 'a', fn: '-0.7 kHz - 2.2 kHz * x^2 - 2 kHz * exp(-(1 - x) / 0.05)', range: [0, 0.995], stroke: '#A93226', width: 0.9, dash: '1.5 0.8' }),
    redR: plot({ frame: 'a', fn: '4.9 kHz - 5.6 kHz * exp(-(x - 1) / 0.6)', range: [1.005, 4.3], stroke: '#A93226', width: 0.9, dash: '1.5 0.8' }),
    pole: plot({ frame: 'a', fn: '0.06 kHz / (x - 1)', range: [-0.6, 0.991], width: 1, dash: '0.4 0.7' }),
    pole2: plot({ frame: 'a', fn: '0.06 kHz / (x - 1)', range: [1.009, 4.3], width: 1, dash: '0.4 0.7' }),
    keyA: legend({ frame: 'a', at: [2.05, '-1.6 kHz'], size: 6, entries: [{ of: 'blueR', text: '2S–6P₁/₂, 30 μW' }, { of: 'redR', text: '2S–6P₃/₂, 15 μW' }, { of: 'pole2', text: 'Without back decay' }, { of: 'topT16', text: 'Velocity distributions' }] }),
    alpha0: label({ frame: 'a', at: [0.05, '4.2 kHz'], text: 'α₀ = 0 mrad', anchor: 'start', size: 6 }),
    alpha12: label({ frame: 'a', at: [4.25, '-4.2 kHz'], text: 'α₀ = 12 mrad', anchor: 'end', size: 6 }),
    tau16: label({ frame: 'a', at: [-0.25, '5.6 kHz'], text: 'τ₁₆', size: 6 }),
    tau13: label({ frame: 'a', at: [0.55, '5.6 kHz'], text: 'τ₁₃', size: 6 }),
    tau2: label({ frame: 'a', at: [1.55, '5.6 kHz'], text: 'τ₂', size: 6 }),
    axA: axes({ frame: 'a', x: { ticks: 1, title: 'Normalized transverse velocity $v_x/v_\\mathrm{rec}$' }, y: { unit: 'kHz', ticks: '2 kHz', title: 'Simulation of LFS $\\nu_\\mathrm{LFS}$ (kHz)' } }),

    // b: detail of a at the Bragg resonance
    braggBlue: plot({ frame: 'b', fn: '225 kHz * exp(-((x - 1) / 0.006)^2) - 28 kHz * exp(-((x - 0.984) / 0.008)^2)', range: [0.94, 1.065], stroke: '#2E86C1', width: 0.9 }),
    braggRed: plot({ frame: 'b', fn: '223 kHz * exp(-((x - 1) / 0.006)^2) - 27 kHz * exp(-((x - 0.984) / 0.008)^2)', range: [0.94, 1.065], stroke: '#A93226', width: 0.9, dash: '1.5 0.8' }),
    detail: label({ frame: 'b', at: [0.945, '245 kHz'], text: 'Detail of a: Bragg resonance', anchor: 'start', size: 6 }),
    axB: axes({ frame: 'b', x: { ticks: 0.05, title: 'Normalized transverse velocity' }, y: { unit: 'kHz', ticks: '50 kHz', title: 'Simulation of LFS (kHz)' } }),

    // c: three velocity groups; simulation (solid), the doublet fitted to τ2 (dotted)
    simT2: plot({ frame: 'c', fn: '4.3 * (exp(-((x - 6.2 MHz) / 5.2 MHz)^2) + exp(-((x + 6.2 MHz) / 5.2 MHz)^2)) + 0.15', range: ['-30 MHz', '30 MHz'], stroke: '#E67E22', width: 0.8 }),
    simT13: plot({ frame: 'c', fn: '2.9 * (exp(-((x - 4.6 MHz) / 4.2 MHz)^2) + exp(-((x + 4.6 MHz) / 4.2 MHz)^2)) + 0.15', range: ['-30 MHz', '30 MHz'], stroke: '#27AE60', width: 0.8 }),
    simT16: plot({ frame: 'c', fn: '3 * (exp(-((x - 2.9 MHz) / 3.6 MHz)^2) + exp(-((x + 2.9 MHz) / 3.6 MHz)^2)) + 0.15', range: ['-30 MHz', '30 MHz'], stroke: '#8E7CC3', width: 0.8 }),
    fitT2: plot({ frame: 'c', fit: 'voigt2', stroke: '#E67E22', width: 0.8, dash: '0.4 0.6' }),
    ptsT2: points({ frame: 'c', data: 't2', x: 'detuning', y: 'signal', yerr: 'err', size: 1.6, stroke: '#E67E22' }),
    ptsT13: points({ frame: 'c', data: 't13', x: 'detuning', y: 'signal', yerr: 'err', size: 1.6, stroke: '#27AE60' }),
    ptsT16: points({ frame: 'c', data: 't16', x: 'detuning', y: 'signal', yerr: 'err', size: 1.6, stroke: '#8E7CC3' }),
    times3: label({ frame: 'c', at: ['0 MHz', '0.45'], text: '×3', size: 6, color: '#8E7CC3' }),
    keyC: legend({ frame: 'c', at: ['-31 MHz', '4.8'], size: 6, entries: [{ of: 'ptsT2', text: 'Experimental data' }, { of: 'simT2', text: 'Simulation' }, { of: 'fitT2', text: 'Voigt doublet fit' }] }),
    keyGroups: legend({ frame: 'c', at: ['18 MHz', '4.8'], size: 6, entries: [{ of: 'ptsT2', text: 'τ₂, 255 m s⁻¹' }, { of: 'ptsT13', text: 'τ₁₃, 120 m s⁻¹' }, { of: 'ptsT16', text: 'τ₁₆, 65 m s⁻¹' }] }),
    axC: axes({ frame: 'c', x: { unit: 'MHz', ticks: '10 MHz', title: 'Spectroscopy laser detuning Δ (MHz)' }, y: { ticks: 1, title: 'Signal (kcts)' } }),

    // d: transition frequencies, data and simulation side by side at each angle
    zeroD: line({ frame: 'd', from: [-2, '0 kHz'], to: [14, '0 kHz'], dash: '0.6 0.6', width: 0.4, stroke: 'gray' }),
    dExp: points({ frame: 'd', data: 'dexp', x: 'angle', y: 'shift', yerr: 'err', size: 2.6, stroke: '#2E86C1' }),
    dSim: points({ frame: 'd', data: 'dsim', x: 'angle', y: 'shift', yerr: 'err', size: 2.6, stroke: '#E67E22', marker: 'square' }),
    keyD: legend({ frame: 'd', at: [-1.5, '3.7 kHz'], size: 6, entries: [{ of: 'dExp', text: 'Experimental data' }, { of: 'dSim', text: 'LFS simulation' }] }),
    axD: axes({ frame: 'd', x: { ticks: 4, title: 'Atomic beam offset angle α₀ (mrad)' }, y: { unit: 'kHz', ticks: '2 kHz', title: 'Transition frequency (kHz)' } }),

    letters: panelLabels({ of: ['axA', 'axB', 'axC', 'axD'] }),
  },
});

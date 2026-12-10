import { axes, colorbar, csv, dataLine, diagram, frame, heatmap, label, legend, panelLabels, plot, points, rect } from 'reelgraph/diagram';
import cycCsv from './data/r10_cycling.csv?raw';

/**
 * Replica of Nature 2025 (non-halogen aqueous electrolytes for four-electron iodine conversion), Fig. 3
 * (without the simulation snapshot d): cyclic voltammograms of three electrolytes stacked (a), charge and
 * discharge curves (b), capacity and Coulombic efficiency over 400 cycles on twin axes, the right one broken
 * (c), water and anion concentration profiles with the interfacial layer shaded (e, f), and in situ infrared
 * maps during charge and discharge (g–i). Curves are made-up functions; c is synthetic data (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';
const GREY = '#7F7F7F';
const BLUE = '#1F78B4';
const PINK = '#E57A8A';
// a cyclic voltammogram: the upper branch (anodic peaks) and the lower one (cathodic peaks)
const cvUp = (p1: number, h1: number, p2: number, h2: number) => `0.2 mA + 0.25 mA * (x / 1 V - 0.6) + ${h1} mA * exp(-((x - ${p1} V) / 0.045 V)^2) + ${h2} mA * exp(-((x - ${p2} V) / 0.05 V)^2)`;
const cvDown = (p1: number, h1: number, p2: number, h2: number) => `-0.25 mA - ${h1} mA * exp(-((x - ${p1} V) / 0.045 V)^2) - ${h2} mA * exp(-((x - ${p2} V) / 0.05 V)^2)`;
const ir = (peaks: [number, number, number][]) => peaks.map(([at, h, w]) => `${h} * exp(-((k - ${at} cm^-1) / ${w} cm^-1)^2)`).join(' + ') + ' + 0.05 * s';

export const iodine = diagram({
  label: '复刻：碘电池电解液（电化学）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 四电子碘转化水系电解液一文图 3 的版式（不含模拟快照 d）：a 三种电解液的循环伏安曲线；b 充放电曲线；c 400 次循环的比容量和库仑效率（右轴断开）；e、f 水和阴离子的浓度分布，界面层以浅色标出；g–i 充放电过程中的原位红外谱图。曲线为示意函数，c 为合成示例数据。',
  size: { width: 183, height: 160, unit: 'mm' },
  style: { textSize: 6.5 },
  data: { cyc: csv(cycCsv, { columns: { cycle: '', cap_ch3coo: '', cap_cf3so3: '', cap_cf3coo: '', ce_ch3coo: '', ce_cf3so3: '', ce_cf3coo: '' }, source: src }) },
  layout: {
    cols: [1, 1, 1],
    rows: [0.36, 0.36, 0.36, 1.05, 1.25],
    gap: [8, 2.5],
    cells: { a1: [0, 0], a2: [1, 0], a3: [2, 0], b: [0, 1, 3, 1], c: [0, 2, 3, 1], e: [3, 1], f: [3, 2], g: [4, 0], h: [4, 1], i: [4, 2] },
  },
  frames: {
    a1: frame({ cell: 'a1', x: { range: ['0.55 V', '1.85 V'] }, y: { range: ['-1.5 mA', '1.5 mA'] } }),
    a2: frame({ cell: 'a2', x: { same: 'a1' }, y: { range: ['-1.5 mA', '1.5 mA'] } }),
    a3: frame({ cell: 'a3', x: { same: 'a1' }, y: { range: ['-1.5 mA', '1.5 mA'] } }),
    b: frame({ cell: 'b', x: { range: [0, 600] }, y: { range: ['0.55 V', '1.85 V'] } }),
    c: frame({ cell: 'c', x: { range: [-5, 405] }, y: { range: [0, 700] } }),
    cR: frame({ cell: 'c', x: { same: 'c' }, y: { range: [0, 100], breaks: [[62, 82]] } }),
    e: frame({ cell: 'e', x: { range: [0, 20] }, y: { range: [0, 2.5] } }),
    f: frame({ cell: 'f', x: { range: [0, 20] }, y: { range: [0, 2.5] } }),
    g: frame({ cell: 'g', x: { range: ['800 cm^-1', '2200 cm^-1'] }, y: { range: [0, 1] } }),
    h: frame({ cell: 'h', x: { same: 'g' }, y: { range: [0, 1] } }),
    i: frame({ cell: 'i', x: { same: 'g' }, y: { range: [0, 1] } }),
  },
  objects: {
    // a: three voltammograms stacked
    cv1u: plot({ frame: 'a1', fn: cvUp(1.42, 0.6, 1.8, 0.2), range: ['0.6 V', '1.8 V'], stroke: GREY, width: 0.8 }),
    cv1d: plot({ frame: 'a1', fn: cvDown(1.12, 1.0, 1.6, 0), range: ['0.6 V', '1.8 V'], stroke: GREY, width: 0.8 }),
    cv1n: label({ frame: 'a1', at: ['0.62 V', '1.4 mA'], text: 'CF₃SO₃⁻', anchor: 'start', baseline: 'top' }),
    axA1: axes({ frame: 'a1', x: { labels: false, ticks: '0.3 V' }, y: { unit: 'mA', ticks: '1 mA', title: '' }, box: false }),
    cv2u: plot({ frame: 'a2', fn: cvUp(1.33, 1.1, 1.73, 0.6), range: ['0.6 V', '1.8 V'], stroke: BLUE, width: 0.8 }),
    cv2d: plot({ frame: 'a2', fn: cvDown(1.22, 1.0, 1.57, 1.1), range: ['0.6 V', '1.8 V'], stroke: BLUE, width: 0.8 }),
    cv2n: label({ frame: 'a2', at: ['0.62 V', '1.4 mA'], text: 'CF₃COO⁻', anchor: 'start', baseline: 'top' }),
    axA2: axes({ frame: 'a2', x: { labels: false, ticks: '0.3 V' }, y: { unit: 'mA', ticks: '1 mA', title: 'Current (mA)' }, box: false }),
    cv3u: plot({ frame: 'a3', fn: cvUp(1.33, 0.6, 1.73, 0.75), range: ['0.6 V', '1.8 V'], stroke: PINK, width: 0.8 }),
    cv3d: plot({ frame: 'a3', fn: cvDown(1.22, 0.8, 1.59, 1.2), range: ['0.6 V', '1.8 V'], stroke: PINK, width: 0.8 }),
    cv3n: label({ frame: 'a3', at: ['0.62 V', '1.4 mA'], text: 'CH₃COO⁻', anchor: 'start', baseline: 'top' }),
    axA3: axes({ frame: 'a3', x: { unit: 'V', ticks: '0.3 V', format: '.1f', title: 'Voltage (V)' }, y: { unit: 'mA', ticks: '1 mA', title: '' }, box: false }),

    // b: charge (rising) and discharge (falling) curves (tanh written out: the expressions have no tanh)
    ch1: plot({ frame: 'b', fn: '1.25 V + 0.25 V * (2 / (1 + exp(-2 * ((x - 200) / 60))) - 1) + 0.12 V * (2 / (1 + exp(-2 * (x / 15))) - 1) - 0.6 V * exp(-x / 8) + 0.1 V', range: [0, 300], stroke: GREY, width: 0.8 }),
    dis1: plot({ frame: 'b', fn: '1.45 V - 0.2 V * (2 / (1 + exp(-2 * ((x - 120) / 40))) - 1) - 0.45 V * exp((x - 300) / 25)', range: [0, 300], stroke: GREY, width: 0.8 }),
    ch2: plot({ frame: 'b', fn: '1.3 V + 0.35 V * (2 / (1 + exp(-2 * ((x - 320) / 80))) - 1) + 0.1 V * (2 / (1 + exp(-2 * (x / 15))) - 1) - 0.65 V * exp(-x / 8)', range: [0, 440], stroke: BLUE, width: 0.8 }),
    dis2: plot({ frame: 'b', fn: '1.45 V - 0.2 V * (2 / (1 + exp(-2 * ((x - 150) / 50))) - 1) - 0.3 V * exp((x - 400) / 25) - 0.25 V * (2 / (1 + exp(-2 * ((x - 310) / 20))) - 1) + 0.0 V', range: [0, 400], stroke: BLUE, width: 0.8 }),
    ch3: plot({ frame: 'b', fn: '1.3 V + 0.33 V * (2 / (1 + exp(-2 * ((x - 330) / 110))) - 1) + 0.1 V * (2 / (1 + exp(-2 * (x / 15))) - 1) - 0.6 V * exp(-x / 10)', range: [0, 490], stroke: PINK, width: 0.8 }),
    dis3: plot({ frame: 'b', fn: '1.45 V - 0.22 V * (2 / (1 + exp(-2 * ((x - 170) / 60))) - 1) - 0.4 V * exp((x - 450) / 30) - 0.15 V * (2 / (1 + exp(-2 * ((x - 330) / 30))) - 1)', range: [0, 450], stroke: PINK, width: 0.8 }),
    keyB: legend({ frame: 'b', at: [380, '1.35 V'], entries: [{ of: 'ch1', text: 'CF₃SO₃⁻' }, { of: 'ch2', text: 'CF₃COO⁻' }, { of: 'ch3', text: 'CH₃COO⁻' }] }),
    axB: axes({ frame: 'b', x: { ticks: 150, title: 'Specific capacity (mAh g⁻¹)' }, y: { unit: 'V', ticks: '0.3 V', format: '.1f', title: 'Voltage (V)' }, box: false }),

    // c: capacity (left) and Coulombic efficiency (right, broken)
    capCh: dataLine({ frame: 'c', data: 'cyc', x: 'cycle', y: 'cap_ch3coo', stroke: PINK, width: 1 }),
    capSo: dataLine({ frame: 'c', data: 'cyc', x: 'cycle', y: 'cap_cf3so3', stroke: GREY, width: 1 }),
    capCo: dataLine({ frame: 'c', data: 'cyc', x: 'cycle', y: 'cap_cf3coo', stroke: BLUE, width: 1 }),
    ceCh: points({ frame: 'cR', data: 'cyc', x: 'cycle', y: 'ce_ch3coo', size: 1, fill: '#F4B6C0' }),
    ceSo: points({ frame: 'cR', data: 'cyc', x: 'cycle', y: 'ce_cf3so3', size: 1, fill: '#BFBFBF' }),
    ceCo: points({ frame: 'cR', data: 'cyc', x: 'cycle', y: 'ce_cf3coo', size: 1, fill: '#9CC6E4' }),
    // directLabels takes plotted functions only, not data lines: names placed by hand
    nameCh: label({ frame: 'c', at: [395, 445], text: 'CH₃COO⁻', anchor: 'end', baseline: 'bottom' }),
    nameSo: label({ frame: 'c', at: [395, 312], text: 'CF₃SO₃⁻', anchor: 'end', baseline: 'bottom' }),
    nameCo: label({ frame: 'c', at: [395, 210], text: 'CF₃COO⁻', anchor: 'end', baseline: 'top' }),
    axC: axes({ frame: 'c', x: { ticks: 200, title: 'Cycle number' }, y: { ticks: 200, title: 'Specific capacity (mAh g⁻¹)' }, box: false }),
    axCR: axes({ frame: 'cR', y: { side: 'right', ticks: 30, title: 'Coulombic efficiency (%)' } }),

    // e, f: concentration profiles; the interfacial layer shaded
    layerE: rect({ frame: 'e', center: [2.1, 1.25], size: [2.6, 2.5], fill: '#EDEDED', stroke: 'none' }),
    wSo: plot({ frame: 'e', fn: '1 + 1.2 * exp(-((x - 1.5) / 0.7)^2) - 1.0 * exp(-(x / 0.7)^2) * 1 + 0.12 * sin(1.3 * x) * exp(-x / 15) - 0.01 * x', range: [0.2, 20], stroke: GREY, width: 0.8 }),
    wCo: plot({ frame: 'e', fn: '1.05 + 1.1 * exp(-((x - 1.7) / 0.6)^2) - 1.0 * exp(-(x / 0.7)^2) + 0.25 * sin(2.1 * x)', range: [0.2, 20], stroke: BLUE, width: 0.8 }),
    wCh: plot({ frame: 'e', fn: '1.15 + 0.6 * exp(-((x - 1.8) / 0.6)^2) - 1.1 * exp(-(x / 0.7)^2) + 0.12 * sin(1.7 * x + 1)', range: [0.2, 20], stroke: PINK, width: 0.8 }),
    keyE: legend({ frame: 'e', at: [11, 2.45], entries: [{ of: 'wSo', text: 'CF₃SO₃⁻' }, { of: 'wCo', text: 'CF₃COO⁻' }, { of: 'wCh', text: 'CH₃COO⁻' }] }),
    axE: axes({ frame: 'e', x: { ticks: 5, title: 'Distance (Å)' }, y: { ticks: 1, title: 'Relative concentration of H₂O' }, box: false }),
    layerF: rect({ frame: 'f', center: [2.1, 1.25], size: [2.6, 2.5], fill: '#FBE3E6', stroke: 'none' }),
    aSo: plot({ frame: 'f', fn: '1 + 0.35 * sin(1.1 * x + 1) + 0.3 * sin(2.3 * x)', range: [0.2, 19], stroke: GREY, width: 0.8 }),
    aCo: plot({ frame: 'f', fn: '1 + 0.4 * sin(1.7 * x + 2) + 0.25 * sin(2.9 * x)', range: [0.2, 20], stroke: BLUE, width: 0.8 }),
    aCh: plot({ frame: 'f', fn: '1.05 + 0.4 * sin(1.4 * x + 0.3) + 0.25 * sin(3.1 * x + 1)', range: [0.2, 20], stroke: PINK, width: 0.8 }),
    keyF: legend({ frame: 'f', at: [11, 2.45], entries: [{ of: 'aSo', text: 'CF₃SO₃⁻' }, { of: 'aCo', text: 'CF₃COO⁻' }, { of: 'aCh', text: 'CH₃COO⁻' }] }),
    axF: axes({ frame: 'f', x: { ticks: 5, title: 'Distance (Å)' }, y: { ticks: 1, title: 'Relative concentration of anions' }, box: false }),

    // g–i: infrared intensity over wavenumber (x) and time through charge and discharge (y)
    irG: heatmap({ frame: 'g', fn: ir([[1030, 0.9, 20], [1250, 0.6, 30], [1640, 1, 25], [1170, 0.5, 15], [830, 0.8, 15]]), vars: ['k', 's'], cells: [280, 40], range: [0, 1.2] }),
    irH: heatmap({ frame: 'h', fn: ir([[1205, 0.6, 20], [1640, 1, 25], [1450, 0.4, 40], [900, 0.5, 20]]), vars: ['k', 's'], cells: [280, 40], range: [0, 1.2] }),
    irI: heatmap({ frame: 'i', fn: ir([[1030, 1, 25], [1550, 0.7, 60], [1640, 0.6, 20], [850, 0.9, 12]]), vars: ['k', 's'], cells: [280, 40], range: [0, 1.2] }),
    axG: axes({ frame: 'g', x: { unit: 'cm^-1', ticks: '300 cm^-1', title: 'Wavenumber (cm⁻¹)' }, y: { labels: false, ticks: 2 } }),
    axH: axes({ frame: 'h', x: { unit: 'cm^-1', ticks: '300 cm^-1', title: 'Wavenumber (cm⁻¹)' }, y: { labels: false, ticks: 2 } }),
    axI: axes({ frame: 'i', x: { unit: 'cm^-1', ticks: '300 cm^-1', title: 'Wavenumber (cm⁻¹)' }, y: { labels: false, ticks: 2 } }),
    discharge: label({ frame: 'i', at: ['2150 cm^-1', 0.75], text: 'Discharge', color: 'white', anchor: 'end' }),
    charge: label({ frame: 'i', at: ['2150 cm^-1', 0.25], text: 'Charge', color: 'white', anchor: 'end' }),

    // the colour scale beside the last map; its cell makes room for it
    irBar: colorbar({ frame: 'i', of: 'irI', ticks: 0.4, title: 'Absorbance' }),

    // d (a simulation snapshot) is not redrawn: the letters skip it
    letters: panelLabels({ of: ['axA1', 'axB', 'axC', 'axE', 'axF', 'axG', 'axH', 'axI'], letters: ['a', 'b', 'c', 'e', 'f', 'g', 'h', 'i'] }),
  },
});

import { axes, band, boxplot, csv, diagram, frame, image, imageFrame, label, legend, panelLabels, picture, plot, points, scaleBar } from 'reelgraph/diagram';
import controlCsv from './data/r02_control.csv?raw';
import hbaCsv from './data/r02_hba.csv?raw';
import bmpCsv from './data/r02_bmp.csv?raw';
import crossOne from './images/r02_cross_one.png?inline';
import crossThree from './images/r02_cross_three.png?inline';
import topWide from './images/r02_top_wide.png?inline';
import topZoom from './images/r02_top_zoom.png?inline';

/**
 * Replica of Nature 2025 (triple-junction solar cells), Fig. 2a–f: J–V curves (a, d) written as the
 * diode law through each cell's Voc, box plots of Voc × FF per device group with every device (b), SEM
 * cross-sections and top views (c, f: noise textures standing in for micrographs), EQE with the gain
 * between two spectra filled (e). Synthetic data (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';
const cols = { device: 'text', vff: 'V', pos: '' };
const sem = (raw: string, name: string) => image(raw, { pixelSize: '2 nm', source: `images/${name}.png（噪声纹理，代替电镜照片；data/make.py）` });
const one = sem(crossOne, 'r02_cross_one');
const three = sem(crossThree, 'r02_cross_three');
const wide = sem(topWide, 'r02_top_wide');
const zoomed = image(topZoom, { pixelSize: '0.5 nm', source: 'images/r02_top_zoom.png（噪声纹理；data/make.py）' });

export const solar = diagram({
  label: '复刻：钙钛矿电池（材料）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 三结太阳能电池一文图 2a–f 的版式：J–V 曲线、各组器件 Voc×FF 的箱线图与散点、截面与表面电镜图（以噪声纹理代替）、两条 EQE 曲线之间的增益填色。数据为合成示例。',
  size: { width: 183, height: 84, unit: 'mm' },
  style: { textSize: 7 },
  images: { one, three, wide, zoomed },
  data: {
    control: csv(controlCsv, { columns: cols, source: src }),
    hba: csv(hbaCsv, { columns: cols, source: src }),
    bmp: csv(bmpCsv, { columns: cols, source: src }),
  },
  params: {},
  derived: {
    // thermal voltage at 25 °C times an ideality factor of 1.5
    nVt: '1.5 * 25.69 mV',
  },
  layout: { cols: [1, 1, 1, 1], rows: [1, 1], gap: [5, 8], cells: { a: [0, 0], b: [0, 1], c1: [0, 2], c2: [0, 3], d: [1, 0], e: [1, 1], f1: [1, 2], f2: [1, 3] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0 V', '1.45 V'] }, y: { range: ['-15 mA/cm^2', '0 mA/cm^2'] } }),
    b: frame({ cell: 'b', x: { range: [0.4, 3.6] }, y: { range: ['0.9 V', '1.2 V'] } }),
    c1: imageFrame(one, { cell: 'c1', region: ['0 nm', '0 nm', '1512 nm', '1200 nm'] }),
    c2: imageFrame(three, { cell: 'c2', region: ['0 nm', '0 nm', '1512 nm', '1200 nm'] }),
    d: frame({ cell: 'd', x: { range: ['0 V', '1.25 V'] }, y: { range: ['-25 mA/cm^2', '0 mA/cm^2'] } }),
    e: frame({ cell: 'e', x: { range: ['700 nm', '850 nm'] }, y: { range: [0, 1] } }),
    f1: imageFrame(wide, { cell: 'f1', region: ['0 nm', '0 nm', '1512 nm', '1200 nm'] }),
    f2: imageFrame(zoomed, { cell: 'f2', region: ['0 nm', '0 nm', '378 nm', '300 nm'] }),
  },
  objects: {
    // a: J = −Jsc (1 − exp((V − Voc)/(n Vt)))
    jvControl: plot({ frame: 'a', fn: '-14 mA/cm^2 * (1 - exp((x - 1.33 V) / nVt))', range: ['0 V', '1.36 V'], stroke: '#1B9E8F', width: 1 }),
    jvHba: plot({ frame: 'a', fn: '-14.1 mA/cm^2 * (1 - exp((x - 1.35 V) / nVt))', range: ['0 V', '1.38 V'], stroke: '#C0392B', width: 1 }),
    jvBmp: plot({ frame: 'a', fn: '-14.2 mA/cm^2 * (1 - exp((x - 1.365 V) / nVt))', range: ['0 V', '1.39 V'], stroke: '#8C8C1E', width: 1 }),
    titleA: label({ frame: 'a', at: ['0.72 V', '0 mA/cm^2'], text: 'Single-junction WBG', anchor: 'middle', baseline: 'bottom' }),
    keyA: legend({ frame: 'a', at: ['0.05 V', '-1 mA/cm^2'], entries: [{ of: 'jvControl', text: 'Control' }, { of: 'jvHba', text: '4-HBA' }, { of: 'jvBmp', text: '4-HBA + BMP' }] }),
    axA: axes({ frame: 'a', x: { unit: 'V', ticks: '0.2 V', title: 'Voltage (V)' }, y: { unit: 'mA/cm^2', ticks: '4 mA/cm^2', title: 'Current density (mA cm⁻²)' }, box: false }),

    // b: one box per group (each from its own table), every device on top
    boxC: boxplot({ frame: 'b', data: 'control', column: 'vff', at: 1, width: 0.38, fill: '#BFE3DF', stroke: '#1B9E8F', outliers: false }),
    boxH: boxplot({ frame: 'b', data: 'hba', column: 'vff', at: 2, width: 0.38, fill: '#F2C4BF', stroke: '#C0392B', outliers: false }),
    boxB: boxplot({ frame: 'b', data: 'bmp', column: 'vff', at: 3, width: 0.38, fill: '#DEDDB0', stroke: '#8C8C1E', outliers: false }),
    dotsC: points({ frame: 'b', data: 'control', x: 'pos', y: 'vff', size: 2.6, fill: '#1B9E8F' }),
    dotsH: points({ frame: 'b', data: 'hba', x: 'pos', y: 'vff', size: 2.6, fill: '#C0392B' }),
    dotsB: points({ frame: 'b', data: 'bmp', x: 'pos', y: 'vff', size: 2.6, fill: '#8C8C1E' }),
    axB: axes({ frame: 'b', x: { categories: ['Control', '4-HBA', '4-HBA + BMP'] }, y: { unit: 'V', ticks: '0.1 V', title: '$V_\\mathrm{OC}$ × FF (V)' }, box: false }),

    // c: two cross-sections
    picOne: picture({ frame: 'c1', image: 'one' }),
    picThree: picture({ frame: 'c2', image: 'three' }),
    barOne: scaleBar({ frame: 'c1', length: '500 nm', text: '' }),
    barThree: scaleBar({ frame: 'c2', length: '500 nm', text: '' }),
    tagOne: label({ frame: 'c1', at: ['40 nm', '1120 nm'], text: 'One step', color: 'white', anchor: 'start', baseline: 'bottom' }),
    tagThree: label({ frame: 'c2', at: ['40 nm', '1120 nm'], text: 'Three step', color: 'white', anchor: 'start', baseline: 'bottom' }),

    // d: one step and three step
    jvOne: plot({ frame: 'd', fn: '-23.36 mA/cm^2 * (1 - exp((x - 1.18 V) / nVt))', range: ['0 V', '1.19 V'], stroke: '#E8A0A0', width: 1 }),
    jvThree: plot({ frame: 'd', fn: '-23.76 mA/cm^2 * (1 - exp((x - 1.15 V) / nVt))', range: ['0 V', '1.17 V'], stroke: '#B03A3A', width: 1, dash: '0.8 0.8' }),
    titleD: label({ frame: 'd', at: ['0.6 V', '0 mA/cm^2'], text: 'Single-junction MBG', anchor: 'middle', baseline: 'bottom' }),
    keyD: legend({ frame: 'd', at: ['0.05 V', '-1.5 mA/cm^2'], entries: [{ of: 'jvOne', text: 'One step' }, { of: 'jvThree', text: 'Three step' }] }),
    axD: axes({ frame: 'd', x: { unit: 'V', ticks: '0.2 V', title: 'Voltage (V)' }, y: { unit: 'mA/cm^2', ticks: '5 mA/cm^2', title: 'Current density (mA cm⁻²)' }, box: false }),

    // e: EQE, the gain between the two spectra filled
    gain: band({ frame: 'e', var: 'x', fn: ['0.87 / (1 + exp((x - 785 nm) / 9 nm))', '0.87 / (1 + exp((x - 797 nm) / 8 nm))'], range: ['700 nm', '850 nm'], fill: '#F2B8B8' }),
    eqeOne: plot({ frame: 'e', fn: '0.87 / (1 + exp((x - 785 nm) / 9 nm))', range: ['700 nm', '850 nm'], stroke: '#B03A3A', width: 1 }),
    eqeThree: plot({ frame: 'e', fn: '0.87 / (1 + exp((x - 797 nm) / 8 nm))', range: ['700 nm', '850 nm'], stroke: '#B03A3A', width: 1, dash: '0.8 0.8' }),
    keyE: legend({ frame: 'e', at: ['702 nm', '0.25'], size: 6, entries: [{ of: 'eqeOne', text: 'One step: 1.53 eV' }, { of: 'eqeThree', text: 'Three step: 1.52 eV' }] }),
    axE: axes({ frame: 'e', x: { unit: 'nm', ticks: '50 nm', title: 'Wavelength (nm)' }, y: { ticks: 0.2, title: 'EQE (a.u.)' }, box: false }),

    // f: top views
    picWide: picture({ frame: 'f1', image: 'wide' }),
    picZoom: picture({ frame: 'f2', image: 'zoomed' }),
    barWide: scaleBar({ frame: 'f1', length: '500 nm', text: '' }),
    barZoom: scaleBar({ frame: 'f2', length: '100 nm', text: '' }),

    letters: panelLabels({ of: ['axA', 'axB', 'picOne', 'axD', 'axE', 'picWide'] }),
  },
});

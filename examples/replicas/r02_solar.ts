import { axes, band, boxplot, csv, diagram, frame, image, imageFrame, label, legend, panelLabels, picture, plot, points, scaleBar, table } from 'reelgraph/diagram';
import devicesCsv from './data/r02_devices.csv?raw';
import am15Csv from './data/r02_am15g.csv?raw';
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
const cols = { group: 'text', device: 'text', vff: 'V', pos: '' };
const GROUPS = ['control', 'hba', 'bmp'];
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
    devices: csv(devicesCsv, { columns: cols, source: src }),
    am15: csv(am15Csv, { columns: { lam: 'nm', E: 'W m^-2 nm^-1' }, source: 'ASTM G173-03（pvlib 0.16.1 附带）' }),
  },
  params: {},
  derived: {
    // thermal voltage at 25 °C times an ideality factor of 1.5
    nVt: '1.5 * 25.69 mV',
    // d: the two devices (synthetic, data/make.py style values); the curves and the table read the same numbers
    JscOne: '23.36 mA/cm^2',
    VocOne: '1.18 V',
    FFOne: '0.80',
    JscThree: '23.76 mA/cm^2',
    VocThree: '1.15 V',
    FFThree: '0.82',
    PCEOne: 'JscOne * VocOne * FFOne / (100 mW/cm^2)',
    PCEThree: 'JscThree * VocThree * FFThree / (100 mW/cm^2)',
    // e: the current the EQE gain adds, q ∫ ΔEQE(λ) Φ(λ) dλ, Φ = E λ / (h c) the photon flux of the AM1.5G
    // reference spectrum (ASTM G173, 1 nm steps here; exact SI constants)
    qe: '1.602176634e-19 C',
    hP: '6.62607015e-34 J*s',
    cL: '299792458 m/s',
    gainJ: 'qe * photons',
  },
  integrals: {
    photons: {
      data: 'am15',
      x: 'lam',
      y: '(0.87 / (1 + exp((lam - 797 nm) / 8 nm)) - 0.87 / (1 + exp((lam - 785 nm) / 9 nm))) * E * lam / (hP * cL)',
    },
  },
  layout: { cols: [1, 1, 1, 1], rows: [1, 1], gap: [5, 8], cells: { a: [0, 0], b: [0, 1], c1: [0, 2], c2: [0, 3], d: [1, 0], e: [1, 1], f1: [1, 2], f2: [1, 3] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0 V', '1.45 V'] }, y: { range: ['-15 mA/cm^2', '0 mA/cm^2'] } }),
    b: frame({ cell: 'b', x: { range: [0.4, 3.6] }, y: { range: ['0.9 V', '1.2 V'] } }),
    // a photo of the device inside panel a (a noise texture stands in for it), in fractions of a's box
    aPhoto: imageFrame(wide, { inset: { in: 'a', box: [0.48, 0.47, 0.28] }, region: ['0 nm', '0 nm', '1512 nm', '1200 nm'] }),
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
    picPhoto: picture({ frame: 'aPhoto', image: 'wide' }),
    axA: axes({ frame: 'a', x: { unit: 'V', ticks: '0.2 V', title: 'Voltage (V)' }, y: { unit: 'mA/cm^2', ticks: '4 mA/cm^2', title: 'Current density (mA cm⁻²)' }, box: false }),

    // b: a box per group and every device on top, coloured per group, from one table
    boxes: boxplot({ frame: 'b', data: 'devices', column: 'vff', by: 'group', groups: GROUPS, width: 0.38, outliers: false,
      colors: { control: '#1B9E8F', hba: '#C0392B', bmp: '#8C8C1E' }, fills: { control: '#BFE3DF', hba: '#F2C4BF', bmp: '#DEDDB0' } }),
    dots: points({ frame: 'b', data: 'devices', x: 'pos', y: 'vff', by: 'group', groups: GROUPS, size: 2.6, colors: { control: '#1B9E8F', hba: '#C0392B', bmp: '#8C8C1E' } }),
    axB: axes({ frame: 'b', x: { categories: ['Control', '4-HBA', '4-HBA + BMP'] }, y: { unit: 'V', ticks: '0.1 V', title: '$V_\\mathrm{OC}$ × FF (V)' }, box: false }),

    // c: two cross-sections
    picOne: picture({ frame: 'c1', image: 'one' }),
    picThree: picture({ frame: 'c2', image: 'three' }),
    barOne: scaleBar({ frame: 'c1', length: '500 nm', text: '' }),
    barThree: scaleBar({ frame: 'c2', length: '500 nm', text: '' }),
    tagOne: label({ frame: 'c1', at: ['40 nm', '1120 nm'], text: 'One step', color: 'white', anchor: 'start', baseline: 'bottom' }),
    tagThree: label({ frame: 'c2', at: ['40 nm', '1120 nm'], text: 'Three step', color: 'white', anchor: 'start', baseline: 'bottom' }),

    // d: one step and three step
    jvOne: plot({ frame: 'd', fn: '-JscOne * (1 - exp((x - VocOne) / nVt))', range: ['0 V', '1.19 V'], stroke: '#E8A0A0', width: 1 }),
    jvThree: plot({ frame: 'd', fn: '-JscThree * (1 - exp((x - VocThree) / nVt))', range: ['0 V', '1.17 V'], stroke: '#B03A3A', width: 1, dash: '0.8 0.8' }),
    titleD: label({ frame: 'd', at: ['0.6 V', '0 mA/cm^2'], text: 'Single-junction MBG', anchor: 'middle', baseline: 'bottom' }),
    // the device parameters as a table (values from derived, never typed), with the curves' samples
    tableD: table({ frame: 'd', at: ['0.03 V', '-2 mA/cm^2'], size: 5, padding: [0.7, 0.3], swatches: [null, 'jvOne', 'jvThree'], swatchWidth: 3.5, empty: 'blank',
      header: ['Step', '$J_\\mathrm{sc}$', '$V_\\mathrm{oc}$', 'FF', 'PCE'],
      rows: [
        ['', 'mA cm⁻²', 'V', '%', '%'],
        ['One', '{JscOne in mA/cm^2:#.2f}', '{VocOne in V:#.2f}', '{FFOne in %:#.0f}', '{PCEOne in %:#.1f}'],
        ['Three', '{JscThree in mA/cm^2:#.2f}', '{VocThree in V:#.2f}', '{FFThree in %:#.0f}', '{PCEThree in %:#.1f}'],
      ] }),
    axD: axes({ frame: 'd', x: { unit: 'V', ticks: '0.2 V', title: 'Voltage (V)' }, y: { unit: 'mA/cm^2', ticks: '5 mA/cm^2', title: 'Current density (mA cm⁻²)' }, box: false }),

    // e: EQE, the gain between the two spectra filled
    gain: band({ frame: 'e', var: 'x', fn: ['0.87 / (1 + exp((x - 785 nm) / 9 nm))', '0.87 / (1 + exp((x - 797 nm) / 8 nm))'], range: ['700 nm', '850 nm'], fill: '#F2B8B8' }),
    eqeOne: plot({ frame: 'e', fn: '0.87 / (1 + exp((x - 785 nm) / 9 nm))', range: ['700 nm', '850 nm'], stroke: '#B03A3A', width: 1 }),
    eqeThree: plot({ frame: 'e', fn: '0.87 / (1 + exp((x - 797 nm) / 8 nm))', range: ['700 nm', '850 nm'], stroke: '#B03A3A', width: 1, dash: '0.8 0.8' }),
    gainText: label({ frame: 'e', at: ['805 nm', '0.55'], text: '+{gainJ in mA/cm^2:.2f}', size: 6, anchor: 'start', color: '#B03A3A' }),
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

import { axes, boxplot, connector, csv, diagram, frame, image, imageFrame, label, node, panelLabels, picture, points, scaleBar, significance } from 'reelgraph/diagram';
import mosaicRed from './images/r18_mosaic_red.png?inline';
import mosaicTfp from './images/r18_mosaic_tfp.png?inline';
import controlRed from './images/r18_control_red.png?inline';
import controlTfp from './images/r18_control_tfp.png?inline';
import hand2Csv from './data/r18_hand2.csv?raw';

/**
 * Replica of Nature 2025 (molecular basis of positional memory in limb regeneration), Fig. 3a, b, f: the two
 * reporter constructs (a), limb buds with mosaic Hand2 misexpression and a control, two channels each (b), and
 * Prrx1 > mCherry–Hand2 fluorescence per cell in four comparisons with P values (f; vertical here, the
 * original's boxes are horizontal). Images are noise textures, every number synthetic (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const tex = (raw: string, name: string) => image(raw, { pixelSize: '2 um', source: `images/${name}.png（噪声纹理，代替活体荧光照片；data/make2.py）` });
const IMGS = { mosaicRed: tex(mosaicRed, 'r18_mosaic_red'), mosaicTfp: tex(mosaicTfp, 'r18_mosaic_tfp'), controlRed: tex(controlRed, 'r18_control_red'), controlTfp: tex(controlTfp, 'r18_control_tfp') };
const G = ['normalZRS', 'ectopicZRS', 'normalLimb', 'defectLimb'];

export const limb = diagram({
  label: '复刻：肢体再生的位置记忆（发育生物学）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 肢体再生位置记忆分子基础一文图 3a、b、f 的版式：两个报告构建体示意，嵌合 Hand2 错误表达与对照的肢芽双通道图像（噪声纹理代替），以及四组比较中每个细胞的 Prrx1>mCherry–Hand2 荧光及 P 值（此处为竖直箱线图）。数据为合成示例。',
  size: { width: 183, height: 100, unit: 'mm' },
  style: { textSize: 6 },
  images: IMGS,
  data: { hand2: csv(hand2Csv, { columns: { fluor: '', pos: '', group: 'text' }, source: src }) },
  layout: { cols: [1.1, 1, 1], rows: [1, 1.1], gap: [6, 9], cells: { a: [0, 0], b1: [0, 1], b2: [0, 2], f: [1, 0, 1, 3] } },
  frames: {
    a: frame({ cell: 'a', x: { range: [0, 1] }, y: { range: [0, 1] } }),
    b1: imageFrame(IMGS.mosaicRed, { cell: 'b1' }),
    b2: imageFrame(IMGS.controlRed, { cell: 'b2' }),
    f: frame({ cell: 'f', x: { range: [0.4, 4.6] }, y: { range: [0, 1900] } }),
  },
  objects: {
    // a: two constructs as chains of boxes, the second's output read from the first
    aAx: axes({ frame: 'a', x: { hidden: true }, y: { hidden: true }, box: false }),
    p1: node({ frame: 'a', at: [0.2, 0.82], text: 'Prrx1\nenhancer', shape: 'rect', fill: '#EEEEEE' }),
    p2: node({ after: 'p1', gap: 0, text: 'mCherry', shape: 'rect', fill: '#D9534F', color: 'white' }),
    p3: node({ after: 'p2', gap: 0, text: 'Hand2', shape: 'rect', fill: '#F2C4C2' }),
    z1: node({ frame: 'a', at: [0.2, 0.32], text: 'Axolotl ZRS\n(Shh enhancer)', shape: 'rect', fill: '#EEEEEE' }),
    z2: node({ after: 'z1', gap: 0, text: 'TFP', shape: 'rect', fill: '#2EA3D6', color: 'white' }),
    link: connector({ from: 'p3', to: 'z2', dash: '1 0.8' }),
    readout: label({ frame: 'a', at: [0.02, 0.04], text: 'Assess TFP (<i>Shh</i>) expression', anchor: 'start', baseline: 'bottom' }),

    // b: mCherry–Hand2 (red) and ZRS>TFP (cyan), added
    b1Pic: picture({ frame: 'b1', channels: [{ image: 'mosaicRed', color: 'red', range: [0, 60000] }, { image: 'mosaicTfp', color: 'cyan', range: [0, 60000] }] }),
    b2Pic: picture({ frame: 'b2', channels: [{ image: 'controlRed', color: 'red', range: [0, 60000] }, { image: 'controlTfp', color: 'cyan', range: [0, 60000] }] }),
    b1T: label({ frame: 'b1', at: ['8 um', '8 um'], text: 'Mosaic <i>Hand2</i> misexpression', color: 'white', anchor: 'start', baseline: 'top' }),
    b2T: label({ frame: 'b2', at: ['8 um', '8 um'], text: 'Mosaic control (mCherry)', color: 'white', anchor: 'start', baseline: 'top' }),
    b1Bar: scaleBar({ frame: 'b1', length: '100 um', text: '' }),
    b2Bar: scaleBar({ frame: 'b2', length: '100 um', text: '' }),

    // f: every cell, box plots, Welch's t for the two comparisons
    fBox: boxplot({ frame: 'f', data: 'hand2', column: 'fluor', by: 'group', groups: G, width: 0.45, outliers: false, fill: 'none' }),
    fPts: points({ frame: 'f', data: 'hand2', x: 'pos', y: 'fluor', fill: '#C0392B', edge: 'white', edgeWidth: 0.3, size: 2 }),
    fSig: significance({ frame: 'f', data: 'hand2', column: 'fluor', by: 'group', groups: G, pairs: [['normalZRS', 'ectopicZRS'], ['normalLimb', 'defectLimb']], test: 'welch', adjust: 'holm' }),
    fAx: axes({ frame: 'f', x: { categories: ['Normal ZRS>TFP', 'Ectopic ZRS>TFP', 'Normal limb patterning', 'Defective limb patterning'] }, y: { ticks: 500, format: ',', title: '<i>Prrx1</i> > mCherry–Hand2\nfluorescence (a.u.)' }, box: false }),
    note: label({ frame: 'f', at: [4.55, 1880], text: '{fSig:method_en}', anchor: 'end', baseline: 'top' }),

    letters: panelLabels({ of: ['aAx', 'b1Pic', 'fAx'], letters: ['a', 'b', 'f'] }),
  },
});

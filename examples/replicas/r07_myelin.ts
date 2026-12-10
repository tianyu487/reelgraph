import { axes, csv, diagram, events, frame, image, imageFrame, intervals, label, panelLabels, picture, points, scaleBar, significance, summary, zoom } from 'reelgraph/diagram';
import ctrlSheath from './images/r07_ctrl_sheath.png?inline';
import ctrlCells from './images/r07_ctrl_cells.png?inline';
import omrSheath from './images/r07_omr_sheath.png?inline';
import omrCells from './images/r07_omr_cells.png?inline';
import dorsalCsv from './data/r07_dorsal.csv?raw';
import ventralCsv from './data/r07_ventral.csv?raw';

/**
 * Replica of Science 2025 (myelin sheaths can withstand damage and remodel), Fig. 2A–D: the treatment
 * timeline (A), two-channel images of the spinal cord without and with the treatment, each with a magnified
 * region (B), and swellings per 100 µm per fish with P values (C, D). Images are noise textures standing in
 * for micrographs and the counts are synthetic (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';
const px = { pixelSize: '0.2 um' };
const sheathC = image(ctrlSheath, { ...px, source: 'images/r07_ctrl_sheath.png（噪声纹理，代替显微照片）' });
const cellsC = image(ctrlCells, { ...px, source: 'images/r07_ctrl_cells.png（噪声纹理）' });
const sheathO = image(omrSheath, { ...px, source: 'images/r07_omr_sheath.png（噪声纹理）' });
const cellsO = image(omrCells, { ...px, source: 'images/r07_omr_cells.png（噪声纹理）' });
const region = ['60 um', '5 um', '140 um', '29 um'] as const;
const cols = { group: 'text', fish: 'text', swellings: '', pos: '' };

export const myelin = diagram({
  label: '复刻：髓鞘损伤（神经/细胞生物学）',
  size: { width: 183, height: 100, unit: 'mm' },
  preset: 'science-2',
  alt: '复刻 Science 2025 髓鞘一文图 2A–D 的版式：A 为处理时间线；B 为未处理与处理后脊髓的双通道图像（以噪声纹理代替）及其放大区域；C、D 为每条鱼每 100 µm 的髓鞘肿胀数及 P 值。数据为合成示例。',
  style: { textSize: 7 },
  images: { sheathC, cellsC, sheathO, cellsO },
  data: { dorsal: csv(dorsalCsv, { columns: cols, source: src }), ventral: csv(ventralCsv, { columns: cols, source: src }) },
  layout: { cols: [3.3, 1.6, 0.9], rows: [0.35, 1, 1], gap: [4, 5], cells: { t: [0, 0, 1, 2], b1: [1, 0], z1: [1, 1], c: [1, 2], b2: [2, 0], z2: [2, 1], d: [2, 2] } },
  frames: {
    t: frame({ cell: 't', x: { range: ['-0.15 d', '1.6 d'] }, y: { range: [0, 1] } }),
    b1: imageFrame(sheathC, { cell: 'b1' }),
    z1: imageFrame(sheathC, { cell: 'z1', region }),
    b2: imageFrame(sheathO, { cell: 'b2' }),
    z2: imageFrame(sheathO, { cell: 'z2', region }),
    c: frame({ cell: 'c', x: { range: [0.4, 2.6] }, y: { range: [0, 15] } }),
    d: frame({ cell: 'd', x: { range: [0.4, 2.6] }, y: { range: [0, 12] } }),
  },
  objects: {
    line: intervals({ frame: 't', y: 0.78, height: 3, items: [{ from: '0 d', to: '1 d', text: '1d ± OMR', fill: '#B8C7EE' }] }),
    // as the original: the bar on top, the markers under it pointing up, the texts below
    marks: events({ frame: 't', y: 0.5, side: 'below', items: [{ at: '0 d', text: 'addition of mtz, 4 dpf' }, { at: '1 d', text: 'image, 5 dpf' }] }),

    picC: picture({ frame: 'b1', channels: [{ image: 'sheathC', color: 'gray', range: [0, 52000] }, { image: 'cellsC', color: 'magenta', range: [0, 60000] }] }),
    zoomC: picture({ frame: 'z1', channels: [{ image: 'sheathC', color: 'gray', range: [0, 52000] }] }),
    outC: zoom({ frame: 'b1', to: 'z1' }),
    barC: scaleBar({ frame: 'b1', length: '20 um', text: '' }),
    tagC: label({ frame: 'b1', at: ['3 um', '3 um'], text: '−OMR', color: 'white', anchor: 'start', baseline: 'top' }),
    picO: picture({ frame: 'b2', channels: [{ image: 'sheathO', color: 'gray', range: [0, 52000] }, { image: 'cellsO', color: 'magenta', range: [0, 60000] }] }),
    zoomO: picture({ frame: 'z2', channels: [{ image: 'sheathO', color: 'gray', range: [0, 52000] }] }),
    outO: zoom({ frame: 'b2', to: 'z2' }),
    barO: scaleBar({ frame: 'b2', length: '20 um', text: '' }),
    tagO: label({ frame: 'b2', at: ['3 um', '3 um'], text: '+OMR', color: 'white', anchor: 'start', baseline: 'top' }),

    dotsC: points({ frame: 'c', data: 'dorsal', x: 'pos', y: 'swellings', size: 2.4, fill: '#B0307A' }),
    // median and quartiles over each strip
    sumC: summary({ frame: 'c', data: 'dorsal', column: 'swellings', by: 'group', groups: ['control', 'OMR'], width: 0.5, stat: 'median-iqr' }),
    sigC: significance({ frame: 'c', data: 'dorsal', column: 'swellings', by: 'group', groups: ['control', 'OMR'], pairs: [['control', 'OMR']], test: 'mannwhitney', size: 6 }),
    axC: axes({ frame: 'c', x: { categories: ['control', 'OMR'] }, y: { ticks: 5, title: '# dorsal swellings/100 µm' }, box: false }),
    dotsD: points({ frame: 'd', data: 'ventral', x: 'pos', y: 'swellings', size: 2.4, fill: '#B0307A' }),
    sumD: summary({ frame: 'd', data: 'ventral', column: 'swellings', by: 'group', groups: ['control', 'OMR'], width: 0.5, stat: 'median-iqr' }),
    sigD: significance({ frame: 'd', data: 'ventral', column: 'swellings', by: 'group', groups: ['control', 'OMR'], pairs: [['control', 'OMR']], test: 'mannwhitney', size: 6 }),
    axD: axes({ frame: 'd', x: { categories: ['control', 'OMR'] }, y: { ticks: 5, title: '# ventral swellings/100 µm' }, box: false }),
    method: label({ at: ['0 mm', '99.5 mm'], text: 'C, D: lines show median and interquartile range; {sigC:method_en}', size: 6, anchor: 'start', baseline: 'bottom' }),

    letters: panelLabels({ of: ['picC', 'axC', 'axD'], format: 'A', size: 10, start: 1 }),
  },
});

import { axes, csv, diagram, frame, image, imageFrame, label, panelLabels, picture, points, scaleBar, zoom } from 'reelgraph/diagram';
// 16-bit ImageJ TIFFs (made by images/make.py: synthetic cells, not measured data)
import nucleiTif from './images/nuclei.tif?inline';
import actinTif from './images/actin.tif?inline';
// one row per nucleus, measured from the same two images by images/make.py
import nucleiCsv from './data/nuclei.csv?raw';

/**
 * A fluorescence figure in the usual layout: the merged image with a scale bar (a), a magnified region
 * channel by channel (b, c), outlined in a and joined to b and c, and a quantification measured from the
 * same images (d). Every length comes from the pixel size (0.2 µm, also recorded in the files); display
 * ranges are linear and the same for the whole image. The layout places the panels: images keep their
 * proportions, the plot's tick labels and the letters get the room they need.
 */
const nuclei = image(nucleiTif, { pixelSize: '0.2 um', source: 'images/nuclei.tif（合成示例，images/make.py）' });
const actin = image(actinTif, { pixelSize: '0.2 um', source: 'images/actin.tif（合成示例，images/make.py）' });

// the magnified region, µm from the image's top left
const region = ['112 um', '50 um', '182 um', '102.5 um'] as const;

export const micrograph = diagram({
  label: '荧光显微图（合成示例）',
  preset: 'nature-double',
  alt: '合成的双通道荧光图像：a 为合并图（蓝：细胞核，绿：细胞质），带 20 µm 比例尺；b、c 为 a 中方框区域的放大，分别为细胞质和细胞核通道；d 为从同一图像测得的每个细胞核的面积与周围细胞质信号。',
  size: { width: 183, height: 64, unit: 'mm' },
  style: { textSize: 6 },
  images: { nuclei, actin },
  data: { cells: csv(nucleiCsv, { columns: { area: 'um^2', dna: '1', actin: '1' }, source: 'data/nuclei.csv（由 images/make.py 从合成图像测得）' }) },
  layout: {
    cols: [2.6, 1, 1.5],
    rows: [1, 1],
    gap: [4, 4],
    cells: { a: [0, 0, 2, 1], b: [0, 1], c: [1, 1], d: [0, 2, 2, 1] },
  },
  frames: {
    whole: imageFrame(nuclei, { cell: 'a' }),
    zoomActin: imageFrame(nuclei, { cell: 'b', region }),
    zoomNuclei: imageFrame(nuclei, { cell: 'c', region }),
    quant: frame({ cell: 'd', x: { range: ['40 um^2', '100 um^2'] }, y: { range: [800, 1800] } }),
  },
  objects: {
    merged: picture({
      frame: 'whole',
      channels: [
        { image: 'nuclei', color: 'blue', range: [100, 2600], name: 'DNA' },
        { image: 'actin', color: 'green', range: [100, 1900], name: 'Actin' },
      ],
    }),
    actinZoom: picture({ frame: 'zoomActin', channels: [{ image: 'actin', color: 'gray', range: [100, 1900] }] }),
    nucleiZoom: picture({ frame: 'zoomNuclei', channels: [{ image: 'nuclei', color: 'gray', range: [100, 2600] }] }),
    bar: scaleBar({ frame: 'whole', length: '20 um' }),
    barZoom: scaleBar({ frame: 'zoomActin', length: '10 um' }),
    outline: zoom({ frame: 'whole', to: ['zoomActin', 'zoomNuclei'] }),
    // channel names on a dark part of the image (the audit measures their contrast with the pixels below)
    dna: label({ frame: 'whole', at: ['116 um', '5 um'], text: 'DNA', color: '#6b8cff', anchor: 'start', baseline: 'top' }),
    actinName: label({ frame: 'whole', at: ['134 um', '5 um'], text: 'Actin', color: '#4cd964', anchor: 'start', baseline: 'top' }),
    actinTag: label({ frame: 'zoomActin', at: ['113.5 um', '51.5 um'], text: 'Actin', color: 'white', anchor: 'start', baseline: 'top' }),
    dnaTag: label({ frame: 'zoomNuclei', at: ['113.5 um', '51.5 um'], text: 'DNA', color: 'white', anchor: 'start', baseline: 'top' }),
    perCell: points({ frame: 'quant', data: 'cells', x: 'area', y: 'actin', size: 2.5, stroke: 'green' }),
    axQ: axes({ frame: 'quant', x: { unit: 'um^2', ticks: '20 um^2', title: '细胞核面积 / µm²' }, y: { ticks: 200, title: '细胞质 Actin 信号（计数）' } }),
    letters: panelLabels({ of: ['merged', 'actinZoom', 'nucleiZoom', 'axQ'] }),
  },
});

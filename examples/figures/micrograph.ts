import { diagram, image, imageFrame, label, panelLabels, picture, scaleBar, zoom } from 'reelgraph/diagram';
// 16-bit ImageJ TIFFs (made by images/make.py: synthetic cells, not measured data)
import nucleiTif from './images/nuclei.tif?inline';
import actinTif from './images/actin.tif?inline';

/**
 * A fluorescence figure in the usual layout: the merged image with a scale bar (a), and a magnified
 * region shown channel by channel (b, c), outlined in a and joined to b and c. Every length comes from the
 * pixel size (0.2 µm, also recorded in the files); display ranges are linear and the same for the
 * whole image.
 */
const nuclei = image(nucleiTif, { pixelSize: '0.2 um', source: 'images/nuclei.tif（合成示例，images/make.py）' });
const actin = image(actinTif, { pixelSize: '0.2 um', source: 'images/actin.tif（合成示例，images/make.py）' });

// the magnified region, µm from the image's top left
const region = ['120 um', '60 um', '174 um', '100.5 um'] as const;

export const micrograph = diagram({
  label: '荧光显微图（合成示例）',
  preset: 'nature-single',
  alt: '合成的双通道荧光图像：a 为合并图（蓝：细胞核，绿：细胞质），带 20 µm 比例尺；b、c 为 a 中方框区域的放大，分别为细胞质和细胞核通道。',
  size: { width: 89, height: 50, unit: 'mm' },
  style: { textSize: 6 },
  images: { nuclei, actin },
  frames: {
    whole: imageFrame(nuclei, { at: [5, 6], width: 56 }),
    zoomActin: imageFrame(nuclei, { at: [64, 6], width: 22, region }),
    // 4.5 mm below b: room for the letter c above its panel, not on b's image
    zoomNuclei: imageFrame(nuclei, { at: [64, 27], width: 22, region }),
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
    actinTag: label({ frame: 'zoomActin', at: ['121.5 um', '61.5 um'], text: 'Actin', color: 'white', anchor: 'start', baseline: 'top' }),
    dnaTag: label({ frame: 'zoomNuclei', at: ['121.5 um', '61.5 um'], text: 'DNA', color: 'white', anchor: 'start', baseline: 'top' }),
    letters: panelLabels({ of: ['merged', 'actinZoom', 'nucleiZoom'] }),
  },
});

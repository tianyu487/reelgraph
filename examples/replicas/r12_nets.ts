import { axes, bars, csv, dataLine, diagram, fit, frame, image, imageFrame, label, legend, panelLabels, picture, plot, points, scaleBar, significance, summary, type DiagramAsset } from 'reelgraph/diagram';
import naiveDapi from './images/r12_naive_dapi.png?inline';
import naiveRad from './images/r12_naive_rad51.png?inline';
import naiveNe from './images/r12_naive_ne.png?inline';
import pmaDapi from './images/r12_pma_dapi.png?inline';
import pmaRad from './images/r12_pma_rad51.png?inline';
import pmaNe from './images/r12_pma_ne.png?inline';
import ionoDapi from './images/r12_iono_dapi.png?inline';
import ionoRad from './images/r12_iono_rad51.png?inline';
import ionoNe from './images/r12_iono_ne.png?inline';
import hyphaeDapi from './images/r12_hyphae_dapi.png?inline';
import hyphaeRad from './images/r12_hyphae_rad51.png?inline';
import hyphaeNe from './images/r12_hyphae_ne.png?inline';
import blotPng from './images/r12_blot.png?inline';
import radCsv from './data/r12_rad51.csv?raw';
import courseCsv from './data/r12_course.csv?raw';
import finalCsv from './data/r12_final.csv?raw';
import meanCsv from './data/r12_final_mean.csv?raw';

/**
 * Replica of Science 2026 (RAD51 stabilizes neutrophil extracellular traps), Fig. 2A–C, E, F: a 4 × 4 grid
 * of three-channel images (merge, DAPI, RAD51, NE) for four stimuli, RAD51 per cell with P values, a western
 * blot (two strips), NET fluorescence over time with a fitted curve per condition, and final NET fluorescence
 * per well. Images are noise textures and every number is synthetic (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const tex = (raw: string, name: string) => image(raw, { pixelSize: '0.5 um', source: `images/${name}.png（噪声纹理，代替荧光显微照片；data/make2.py）` });
const CONDS = ['naive', 'pma', 'iono', 'hyphae'] as const;
const NAMES: Record<string, string> = { naive: 'Naive', pma: 'PMA', iono: 'Ionomycin', hyphae: 'Hyphae' };
const DAPI = { color: 'blue', range: [0, 52000] } as const;
const RAD = { color: 'cyan', range: [0, 40000] } as const;
const NE = { color: 'yellow', range: [0, 65535] } as const;

const IMGS = {
    naiveDapi: tex(naiveDapi, 'r12_naive_dapi'), naiveRad: tex(naiveRad, 'r12_naive_rad51'), naiveNe: tex(naiveNe, 'r12_naive_ne'),
    pmaDapi: tex(pmaDapi, 'r12_pma_dapi'), pmaRad: tex(pmaRad, 'r12_pma_rad51'), pmaNe: tex(pmaNe, 'r12_pma_ne'),
    ionoDapi: tex(ionoDapi, 'r12_iono_dapi'), ionoRad: tex(ionoRad, 'r12_iono_rad51'), ionoNe: tex(ionoNe, 'r12_iono_ne'),
    hyphaeDapi: tex(hyphaeDapi, 'r12_hyphae_dapi'), hyphaeRad: tex(hyphaeRad, 'r12_hyphae_rad51'), hyphaeNe: tex(hyphaeNe, 'r12_hyphae_ne'),
    blot: image(blotPng, { source: 'images/r12_blot.png（合成条带，代替蛋白印迹；data/make2.py）' }),
};

/** One row of the image grid: merge, DAPI, RAD51, NE of one stimulus. */
function row(c: string): DiagramAsset['objects'] {
  return {
    [`${c}M`]: picture({ frame: `${c}0`, channels: [{ image: `${c}Dapi`, ...DAPI }, { image: `${c}Rad`, ...RAD }, { image: `${c}Ne`, color: 'yellow', range: [0, 130000] }] }),
    [`${c}D`]: picture({ frame: `${c}1`, channels: [{ image: `${c}Dapi`, ...DAPI }] }),
    [`${c}R`]: picture({ frame: `${c}2`, channels: [{ image: `${c}Rad`, ...RAD }] }),
    [`${c}N`]: picture({ frame: `${c}3`, channels: [{ image: `${c}Ne`, ...NE }] }),
    [`${c}Bar`]: scaleBar({ frame: `${c}0`, length: '20 um', text: '', corner: 'bottom-left' }),
    [`${c}Tag`]: label({ frame: `${c}0`, at: ['3 um', '3 um'], text: NAMES[c], color: 'white', size: 6, anchor: 'start', baseline: 'top' }),
  };
}

export const nets = diagram({
  label: '复刻：中性粒细胞胞外诱捕网（免疫/微生物）',
  preset: 'science-2',
  alt: '复刻 Science 2026 RAD51 稳定中性粒细胞胞外诱捕网一文图 2A–C、E、F 的版式：四种刺激下合并、DAPI、RAD51、NE 四通道的 4×4 图像网格（噪声纹理代替），每个细胞的 RAD51 荧光及 P 值，蛋白印迹两条（合成），NET 荧光随时间的变化及每个条件的拟合曲线，以及各孔的最终 NET 荧光。数据为合成示例。',
  size: { width: 183, height: 160, unit: 'mm' },
  style: { textSize: 7 },
  images: IMGS,

  data: {
    rad: csv(radCsv, { columns: { group: 'text', rad51: '', pos: '' }, source: src }),
    course: csv(courseCsv, { columns: { t: 'h', f: '', group: 'text', rep: 'text' }, source: src }),
    fin: csv(finalCsv, { columns: { group: 'text', f: '', pos: '' }, source: src }),
    finMean: csv(meanCsv, { columns: { group: 'text', pos: '', mean: '', sd: '' }, source: 'data/make2.py：r12_final.csv 各组的均值与标准差（n − 1）' }),
  },
  // NET fluorescence: a logistic rise from t0 at rate k, decaying at rate d from two hours after t0
  fits: {
    fitPma: fit({ data: 'course', where: { group: 'PMA' }, x: 't', y: 'f', model: 'AP / (1 + exp(-kP * (t - t0P))) * exp(-dP * step(t - t0P - 2 h) * (t - t0P - 2 h))', params: { AP: 1, kP: '1.5 h^-1', t0P: '1.5 h', dP: '0.05 h^-1' } }),
    fitHy: fit({ data: 'course', where: { group: 'Hyphae' }, x: 't', y: 'f', model: 'AH / (1 + exp(-kH * (t - t0H))) * exp(-dH * step(t - t0H - 2 h) * (t - t0H - 2 h))', params: { AH: 1, kH: '0.8 h^-1', t0H: '4 h', dH: '0.01 h^-1' } }),
    fitRi: fit({ data: 'course', where: { group: 'RI1' }, x: 't', y: 'f', model: 'AR / (1 + exp(-kR * (t - t0R))) * exp(-dR * step(t - t0R - 2 h) * (t - t0R - 2 h))', params: { AR: 1, kR: '0.8 h^-1', t0R: '4 h', dR: '0.02 h^-1' } }),
  },
  layout: {
    cols: [1, 1, 1, 1, 1.35],
    rows: [1.3, 1.3, 1.3, 1.3, 2.4],
    margin: [0, 0, 0, 10],
    gap: [1.2, 1.2],
    cells: {
      naive0: [0, 0], naive1: [0, 1], naive2: [0, 2], naive3: [0, 3],
      pma0: [1, 0], pma1: [1, 1], pma2: [1, 2], pma3: [1, 3],
      iono0: [2, 0], iono1: [2, 1], iono2: [2, 2], iono3: [2, 3],
      hyphae0: [3, 0], hyphae1: [3, 1], hyphae2: [3, 2], hyphae3: [3, 3],
      b: [0, 4, 2, 1], c1: [2, 4], c2: [3, 4],
      e: [4, 0, 1, 4], f: [4, 4],
    },
  },
  frames: {
    ...Object.fromEntries(CONDS.flatMap((c) => [0, 1, 2, 3].map((k) => [`${c}${k}`, imageFrame(IMGS[`${c}Dapi`], { cell: `${c}${k}` })]))),
    b: frame({ cell: 'b', x: { range: [0.4, 4.6] }, y: { range: [0, 250] } }),
    c1: imageFrame(IMGS.blot, { cell: 'c1', region: [0, 0, 200, 62] }),
    c2: imageFrame(IMGS.blot, { cell: 'c2', region: [0, 72, 200, 120] }),
    e: frame({ cell: 'e', x: { range: ['0 h', '20 h'] }, y: { range: [0, 1.5] } }),
    f: frame({ cell: 'f', x: { range: [0.4, 5.6] }, y: { range: [0, 2] } }),
  },
  objects: {
    ...row('naive'),
    ...row('pma'),
    ...row('iono'),
    ...row('hyphae'),
    hMerge: label({ frame: 'naive0', at: ['50 um', '-1 um'], text: 'Merge', anchor: 'middle', baseline: 'bottom' }),
    hDapi: label({ frame: 'naive1', at: ['50 um', '-1 um'], text: 'DAPI', color: 'blue', anchor: 'middle', baseline: 'bottom' }),
    hRad: label({ frame: 'naive2', at: ['50 um', '-1 um'], text: 'RAD51', color: '#008B8B', anchor: 'middle', baseline: 'bottom' }),
    hNe: label({ frame: 'naive3', at: ['50 um', '-1 um'], text: 'NE', color: '#8A7A00', anchor: 'middle', baseline: 'bottom' }),

    // B: RAD51 per cell (every cell, median and quartiles), Mann–Whitney with Holm's correction
    bPts: points({ frame: 'b', data: 'rad', x: 'pos', y: 'rad51', by: 'group', groups: ['Naive', 'PMA', 'Ionomycin', 'Hyphae'], colors: { Naive: '#5BC0EB', PMA: '#7B7FE0', Ionomycin: '#3A9A3A', Hyphae: '#F07C7C' }, size: 1.6 }),
    bSum: summary({ frame: 'b', data: 'rad', column: 'rad51', by: 'group', groups: ['Naive', 'PMA', 'Ionomycin', 'Hyphae'], width: 0.5, stat: 'median-iqr' }),
    bSig: significance({ frame: 'b', data: 'rad', column: 'rad51', by: 'group', groups: ['Naive', 'PMA', 'Ionomycin', 'Hyphae'], pairs: [['Naive', 'PMA'], ['PMA', 'Ionomycin'], ['Ionomycin', 'Hyphae'], ['PMA', 'Hyphae']], test: 'mannwhitney', adjust: 'holm', show: 'stars', size: 7 }),
    bAx: axes({ frame: 'b', x: { categories: ['Naive', 'PMA', 'Iono.', 'Hyphae'] }, y: { ticks: 50, title: 'RAD51 fluorescence / cell (AU)' }, box: false }),

    // C: two strips of the blot, size markers on the left and the protein on the right
    c1Pic: picture({ frame: 'c1', image: 'blot' }),
    c2Pic: picture({ frame: 'c2', image: 'blot' }),
    c1Out: axes({ frame: 'c1', x: { hidden: true }, y: { hidden: true } }),
    c2Out: axes({ frame: 'c2', x: { hidden: true }, y: { hidden: true } }),
    lanes: label({ frame: 'c1', at: [100, -2], text: 'Naive    PMA    Hyphae    Ionomycin', size: 6, anchor: 'middle', baseline: 'bottom' }),
    c50: label({ frame: 'c1', at: [-3, 22], text: '50 kD –', size: 6, anchor: 'end', baseline: 'middle' }),
    c37: label({ frame: 'c1', at: [-3, 40], text: '37 kD –', size: 6, anchor: 'end', baseline: 'middle' }),
    cRad: label({ frame: 'c1', at: [204, 40], text: 'Rad51', size: 6, anchor: 'start', baseline: 'middle' }),
    c50b: label({ frame: 'c2', at: [-3, 95], text: '50 kD –', size: 6, anchor: 'end', baseline: 'middle' }),
    cMpo: label({ frame: 'c2', at: [204, 95], text: 'MPO', size: 6, anchor: 'start', baseline: 'middle' }),

    // E: every replicate, and the fitted curve of each condition
    ePts: points({ frame: 'e', data: 'course', x: 't', y: 'f', by: 'group', groups: ['PMA', 'Hyphae', 'RI1'], colors: { PMA: '#5BC0EB', Hyphae: '#F07C7C', RI1: '#7B7FE0' }, size: 1.4 }),
    eFitP: plot({ frame: 'e', fit: 'fitPma', stroke: 'black', width: 0.6, dash: '1.2 0.8' }),
    eFitH: plot({ frame: 'e', fit: 'fitHy', stroke: 'black', width: 0.6, dash: '1.2 0.8' }),
    eFitR: plot({ frame: 'e', fit: 'fitRi', stroke: 'black', width: 0.6, dash: '1.2 0.8' }),
    eKey: legend({ frame: 'e', at: ['0.5 h', 1.48], entries: [{ of: 'ePts', group: 'PMA', text: 'PMA' }, { of: 'ePts', group: 'Hyphae', text: 'Hyphae' }, { of: 'ePts', group: 'RI1', text: 'Hyphae + RI-1' }, { of: 'eFitP', text: 'fit' }] }),
    eHalf: label({ frame: 'e', at: ['19.5 h', 0.04], text: 'Midpoint: PMA {t0P in h:u}, hyphae {t0H in h:u}', size: 6, anchor: 'end', baseline: 'bottom' }),
    eAx: axes({ frame: 'e', x: { unit: 'h', ticks: '5 h', title: 'Time (hrs)' }, y: { ticks: 0.5, format: '.1f', title: 'Normalized NET\nfluorescence' }, box: false }),

    // F: bars of the means (from make2.py) with SD, every well, Welch's t with Holm's correction
    fBars: bars({ frame: 'f', data: 'finMean', x: 'pos', y: 'mean', yerr: 'sd', width: 0.6, by: 'group', groups: ['PMA', 'Hyphae', 'Ionomycin', 'HyphaeRI', 'IonoRI'], colors: { PMA: '#5BC0EB', Hyphae: '#F07C7C', Ionomycin: '#8DBF8B', HyphaeRI: '#7B7FE0', IonoRI: '#F5C27A' }, stroke: 'black', lineWidth: 0.6 }),
    fPts: points({ frame: 'f', data: 'fin', x: 'pos', y: 'f', size: 2, fill: 'black' }),
    fSig: significance({ frame: 'f', data: 'fin', column: 'f', by: 'group', groups: ['PMA', 'Hyphae', 'Ionomycin', 'HyphaeRI', 'IonoRI'], pairs: [['PMA', 'Hyphae'], ['Hyphae', 'HyphaeRI'], ['Ionomycin', 'IonoRI'], ['PMA', 'HyphaeRI']], test: 'welch', adjust: 'holm', show: 'stars', size: 7 }),
    fAx: axes({ frame: 'f', x: { categories: ['PMA', 'Hyphae', 'Ionomycin', 'Hyphae', 'Ionom.'], rotate: 45, groups: [{ text: '+RI-1', from: 4, to: 5 }] }, y: { ticks: 0.5, format: '.1f', title: 'Norm. $F_\\mathrm{final}$ − $F_\\mathrm{max}$\nNET fluorescence' }, box: false }),
    note: label({ at: ['0 mm', '155.5 mm'], text: 'B: median and IQR, {bSig:method_en}. F: mean ± SD, {fSig:method_en}.', size: 6, anchor: 'start', baseline: 'bottom' }),
    note2: label({ at: ['0 mm', '159.3 mm'], text: 'E: midpoint ± {fitPma:method_en}. Hyphae: <i>C. albicans</i> hyphae.', size: 6, anchor: 'start', baseline: 'bottom' }),

    letters: panelLabels({ of: ['naiveM', 'bAx', 'c1Pic', 'eAx', 'fAx'], letters: ['A', 'B', 'C', 'E', 'F'], format: 'A', size: 10 }),
  },
});

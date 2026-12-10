import { axes, bars, colorbar, connector, csv, diagram, events, frame, image, imageFrame, intervals, label, legend, node, panelLabels, picture, points, scaleBar, significance } from 'reelgraph/diagram';
import umapCsv from './data/r14_umap.csv?raw';
import effectCsv from './data/r14_effect.csv?raw';
import trajCsv from './data/r14_traj.csv?raw';
import surfCsv from './data/r14_surface.csv?raw';
import surfMeanCsv from './data/r14_surface_mean.csv?raw';
import ctrlKrt from './images/r14_ctrl_krt13.png?inline';
import ctrlScgb from './images/r14_ctrl_scgb.png?inline';
import ntcuKrt from './images/r14_ntcu_krt13.png?inline';
import ntcuScgb from './images/r14_ntcu_scgb.png?inline';

/**
 * Replica of Science 2025 (aberrant basal cell clonal dynamics shape early lung carcinogenesis), Fig. 3A, B,
 * E, F, H, I: the treatment timeline and workflow (A), a UMAP-like embedding coloured by condition and by
 * cell type (B), the effect of treatment per cell type (E), a trajectory coloured by pseudotime (F), two-channel
 * whole mounts (H) and the stained surface per animal with P values (I). The embedding is Gaussian blobs, the
 * images are noise textures and every number is synthetic (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const TYPES = ['basalprol', 'basal', 'tgm2', 'mecom', 'krt14', 'krt4', 'secretory', 'secmecom', 'deut', 'ciliated', 'neuro', 'iono', 'tuft'];
const NAMES = ['Basal proliferative', 'Basal', 'Basal Tgm2⁺', 'Basal Mecom⁺', 'Basal Krt14⁺', 'Krt4/Krt13⁺', 'Secretory', 'Secretory Mecom⁺', 'Deuterosomal', 'Ciliated', 'Neuroendocrine', 'Ionocytes', 'Tuft'];
const COLOURS: Record<string, string> = {
  basalprol: '#1F4E9E', basal: '#3FA9D6', tgm2: '#F2C12E', mecom: '#E8507A', krt14: '#C2185B', krt4: '#3BAA4B', secretory: '#6A1B9A',
  secmecom: '#B39DDB', deut: '#9FD8D8', ciliated: '#2E7D74', neuro: '#E57373', iono: '#F48FB1', tuft: '#9E9E9E',
};
const tex = (raw: string, name: string) => image(raw, { pixelSize: '2 um', source: `images/${name}.png（噪声纹理，代替整装免疫荧光照片；data/make2.py）` });
const IMGS = { ctrlKrt: tex(ctrlKrt, 'r14_ctrl_krt13'), ctrlScgb: tex(ctrlScgb, 'r14_ctrl_scgb'), ntcuKrt: tex(ntcuKrt, 'r14_ntcu_krt13'), ntcuScgb: tex(ntcuScgb, 'r14_ntcu_scgb') };
const KRT = { color: 'magenta', range: [0, 52000] } as const;
const SCGB = { color: 'yellow', range: [0, 52000] } as const;

export const lung = diagram({
  label: '复刻：早期肺癌克隆动力学（肿瘤生物学）',
  preset: 'science-2',
  alt: '复刻 Science 2025 早期肺癌基底细胞克隆动力学一文图 3A、B、E、F、H、I 的版式：处理时间线与流程，按条件与细胞类型着色的 UMAP 样嵌入（高斯团代替），各细胞类型的处理效应，按拟时序着色的轨迹，双通道整装图（噪声纹理代替），以及每只动物的染色面积与 P 值。数据为合成示例。',
  size: { width: 183, height: 200, unit: 'mm' },
  style: { textSize: 7 },
  images: IMGS,
  data: {
    umap: csv(umapCsv, { columns: { u1: '', u2: '', type: 'text', cond: 'text' }, source: src }),
    effect: csv(effectCsv, { columns: { pos: '', lfc: '', type: 'text' }, source: src }),
    traj: csv(trajCsv, { columns: { c1: '', c2: '', pt: '' }, source: src }),
    surf: csv(surfCsv, { columns: { pct: '%', pos: '', group: 'text', marker: 'text' }, source: src }),
    surfMean: csv(surfMeanCsv, { columns: { pos: '', mean: '%', sem: '%', marker: 'text', group: 'text' }, source: 'data/make2.py：r14_surface.csv 各组的均值与标准误' }),
  },
  layout: {
    cols: [1, 1, 0.8],
    rows: [0.28, 1, 0.75, 0.75, 0.75],
    gap: [8, 8],
    margin: [0, 0, 0, 4],
    cells: { a: [0, 0, 1, 2], aFlow: [0, 2], b1: [1, 0], b2: [1, 1], key: [1, 2], e: [2, 0, 1, 2], f: [2, 2], h1: [3, 0, 2, 1], h2: [3, 1, 2, 1], i1: [3, 2], i2: [4, 2] },
  },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0 week', '24 week'] }, y: { range: [0, 1] } }),
    aFlow: frame({ cell: 'aFlow', x: { range: [0, 1] }, y: { range: [0, 1] } }),
    b1: frame({ cell: 'b1', x: { range: [-6, 12] }, y: { range: [-7, 11] } }),
    b2: frame({ cell: 'b2', x: { range: [-6, 12] }, y: { range: [-7, 11] } }),
    key: frame({ cell: 'key', x: { range: [0, 1] }, y: { range: [0, 1] } }),
    e: frame({ cell: 'e', x: { range: [0.4, 13.6] }, y: { range: [-1.25, 1.25] } }),
    f: frame({ cell: 'f', x: { range: [-9, 7] }, y: { range: [-2.6, 3.2] } }),
    h1: imageFrame(IMGS.ctrlKrt, { cell: 'h1' }),
    h2: imageFrame(IMGS.ntcuKrt, { cell: 'h2' }),
    i1: frame({ cell: 'i1', x: { range: [0.4, 2.6] }, y: { range: ['0 %', '75 %'] } }),
    i2: frame({ cell: 'i2', x: { range: [0.4, 2.6] }, y: { range: ['0 %', '75 %'] } }),
  },
  objects: {
    // A: weeks of NTCU, then lesion progression; the harvest marked; the workflow as nodes
    aBars: intervals({ frame: 'a', y: 0.35, height: 3.5, items: [{ from: '0 week', to: '14 week', text: 'NTCU treatment', fill: '#BDBDBD' }, { from: '14 week', to: '24 week', text: 'Lesion progression', fill: '#B39DDB' }] }),
    aMark: events({ frame: 'a', y: 0.7, items: [{ at: '15 week', text: 'harvest' }] }),
    aAx: axes({ frame: 'a', x: { unit: 'week', ticks: '4 week', title: 'Weeks' }, y: { hidden: true }, box: false }),
    n1: node({ frame: 'aFlow', at: [0.25, 0.5], text: 'Epithelial cell\nisolation', size: 6, shape: 'round' }),
    n2: node({ after: 'n1', gap: 4, text: 'scRNA-seq', size: 6, shape: 'round' }),
    nArrow: connector({ from: 'n1', to: 'n2' }),
    aFlowAx: axes({ frame: 'aFlow', x: { hidden: true }, y: { hidden: true }, box: false }),

    // B: the same cells by condition and by type
    bCond: points({ frame: 'b1', data: 'umap', x: 'u1', y: 'u2', by: 'cond', groups: ['Control', 'NTCU'], colors: { Control: '#1f77b4', NTCU: '#ff7f0e' }, size: 0.8 }),
    bCondKey: legend({ frame: 'b1', at: [-5.5, -2], size: 6, entries: [{ of: 'bCond', group: 'Control', text: 'Control' }, { of: 'bCond', group: 'NTCU', text: 'NTCU-treated' }] }),
    b1Ax: axes({ frame: 'b1', x: { ticks: 5, title: 'UMAP1' }, y: { ticks: 5, title: 'UMAP2' } }),
    b1T: label({ frame: 'b1', at: [-5.5, 10.6], text: 'Condition', anchor: 'start', baseline: 'top' }),
    bType: points({ frame: 'b2', data: 'umap', x: 'u1', y: 'u2', by: 'type', groups: TYPES, colors: COLOURS, size: 0.8 }),
    b2Ax: axes({ frame: 'b2', x: { ticks: 5, title: 'UMAP1' }, y: { ticks: 5, labels: false } }),
    b2T: label({ frame: 'b2', at: [-5.5, 10.6], text: 'Cell type', anchor: 'start', baseline: 'top' }),
    // the key of the types in a cell of its own (hidden axes): a legend cannot sit outside a plot area
    keyAx: axes({ frame: 'key', x: { hidden: true }, y: { hidden: true }, box: false }),
    typeKey: legend({ frame: 'key', at: [0.02, 0.98], size: 6, entries: TYPES.map((t, i) => ({ of: 'bType', group: t, text: NAMES[i] })) }),

    // E: effect of the treatment per cell type
    eBars: bars({ frame: 'e', data: 'effect', x: 'pos', y: 'lfc', width: 0.7, by: 'type', groups: TYPES, colors: COLOURS, stroke: 'black', lineWidth: 0.4 }),
    eAx: axes({ frame: 'e', x: { categories: NAMES, rotate: 45 }, y: { ticks: 0.5, format: '.1f', title: 'Final effect (logFC)' }, box: false }),

    // F: pseudotime along the trajectory
    fPts: points({ frame: 'f', data: 'traj', x: 'c1', y: 'c2', colorBy: { column: 'pt', range: [0, 18], colormap: 'magma' }, size: 0.9 }),
    fAx: axes({ frame: 'f', x: { ticks: 5, title: 'Component 1' }, y: { ticks: 1, title: 'Component 2' } }),
    fBar: colorbar({ frame: 'f', of: 'fPts', ticks: 5, title: 'Pseudotime', size: 6 }),

    // H: whole mounts, KRT13 (magenta) and SCGB1A1 (yellow)
    h1Pic: picture({ frame: 'h1', channels: [{ image: 'ctrlKrt', ...KRT }, { image: 'ctrlScgb', ...SCGB }] }),
    h2Pic: picture({ frame: 'h2', channels: [{ image: 'ntcuKrt', ...KRT }, { image: 'ntcuScgb', ...SCGB }] }),
    h1T: label({ frame: 'h1', at: ['240 um', '8 um'], text: 'Control', color: 'white', anchor: 'middle', baseline: 'top' }),
    h2T: label({ frame: 'h2', at: ['240 um', '8 um'], text: 'NTCU', color: 'white', anchor: 'middle', baseline: 'top' }),
    h1Ch: label({ frame: 'h1', at: ['8 um', '712 um'], text: 'KRT13', color: '#FF4FFF', anchor: 'start', baseline: 'bottom' }),
    h1Ch2: label({ frame: 'h1', at: ['8 um', '680 um'], text: 'SCGB1A1', color: '#FFFF00', anchor: 'start', baseline: 'bottom' }),
    h2Bar: scaleBar({ frame: 'h2', length: '100 um', text: '' }),

    // I: stained surface per animal, mean ± SEM bars (from make2.py) and Welch's t
    i1Bars: bars({ frame: 'i1', data: 'surfMean', where: { marker: 'krt13' }, x: 'pos', y: 'mean', yerr: 'sem', width: 0.6, by: 'group', groups: ['Ctrl', 'NTCU'], colors: { Ctrl: '#81D4FA', NTCU: '#FFA726' } }),
    i1Pts: points({ frame: 'i1', data: 'surf', where: { marker: 'krt13' }, x: 'pos', y: 'pct', fill: 'black', size: 2 }),
    i1Sig: significance({ frame: 'i1', data: 'surf', where: { marker: 'krt13' }, column: 'pct', by: 'group', groups: ['Ctrl', 'NTCU'], pairs: [['Ctrl', 'NTCU']], test: 'welch', size: 6 }),
    i1Ax: axes({ frame: 'i1', x: { categories: ['Ctrl', 'NTCU'] }, y: { unit: '%', ticks: '20 %', title: 'KRT13⁺\nepithelial surface (%)' }, box: false }),
    i2Bars: bars({ frame: 'i2', data: 'surfMean', where: { marker: 'scgb' }, x: 'pos', y: 'mean', yerr: 'sem', width: 0.6, by: 'group', groups: ['Ctrl', 'NTCU'], colors: { Ctrl: '#81D4FA', NTCU: '#FFA726' } }),
    i2Pts: points({ frame: 'i2', data: 'surf', where: { marker: 'scgb' }, x: 'pos', y: 'pct', fill: 'black', size: 2 }),
    i2Sig: significance({ frame: 'i2', data: 'surf', where: { marker: 'scgb' }, column: 'pct', by: 'group', groups: ['Ctrl', 'NTCU'], pairs: [['Ctrl', 'NTCU']], test: 'welch', size: 6 }),
    i2Ax: axes({ frame: 'i2', x: { categories: ['Ctrl', 'NTCU'] }, y: { unit: '%', ticks: '20 %', title: 'SCGB1A1⁺\nepithelial surface (%)' }, box: false }),
    note: label({ at: ['183 mm', '200 mm'], text: 'I: mean ± SEM, {i1Sig:method_en}', size: 6, anchor: 'end', baseline: 'bottom' }),

    letters: panelLabels({ of: ['aAx', 'b1Ax', 'eAx', 'fAx', 'h1Pic', 'i1Ax'], letters: ['A', 'B', 'E', 'F', 'H', 'I'], format: 'A', size: 10 }),
  },
});

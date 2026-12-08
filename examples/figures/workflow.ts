import { connector, diagram, icon, label, svgIcon } from 'reelgraph/diagram';
import mouseSvg from './icons/mouse.svg?raw';
import healthy_liverSvg from './icons/healthy_liver.svg?raw';
import centrifugeSvg from './icons/centrifuge.svg?raw';
import sequencerSvg from './icons/sequencer.svg?raw';
import umapSvg from './icons/umap.svg?raw';

/**
 * A methods schematic made of icons from Bioicons (added with `npx reelgraph icons add`, licences and
 * authors recorded in icons/icons.json): from the animal to the analysis, each step named under its icon.
 * The CC BY icon is credited in the figure with {icons:credit}; the CC0 ones need no credit.
 */
export const workflow = diagram({
  label: '实验流程（图标）',
  preset: 'nature-double',
  alt: '示意图：小鼠，取肝脏，离心分离细胞，测序，单细胞聚类分析，箭头依次相连；底部为图标署名。',
  size: { width: 183, height: 36, unit: 'mm' },
  style: { textSize: 7 },
  icons: {
    mouse: svgIcon(mouseSvg, { title: 'Mouse', license: 'CC0', author: 'Ben-Murrell', source: 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-0/Animals/Ben-Murrell/Mouse.svg', crop: [15.1469, 12.9195, 168.2506, 78.408] }),
    healthy_liver: svgIcon(healthy_liverSvg, { title: 'healthy_liver', license: 'CC0', author: 'Jan-Clusmann', authorUrl: 'https://www.linkedin.com/in/jan-clusmann/', source: 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-0/Human_physiology/Jan-Clusmann/healthy_liver.svg', crop: [22.575, 22.26, 172.4101, 125.16] }),
    centrifuge: svgIcon(centrifugeSvg, { title: 'centrifuge', license: 'CC BY 3.0', author: 'Servier', authorUrl: 'https://smart.servier.com/', source: 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-by-3.0/Lab_apparatus/Servier/centrifuge.svg', crop: [0, 0, 276.4002, 364.819] }),
    sequencer: svgIcon(sequencerSvg, { title: 'img_sequencer_long_read01', license: 'CC0', author: 'PacBio', authorUrl: 'https://pacb.com', source: 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-0/Genetics/PacBio/img_sequencer_long_read01.svg', crop: [0, 0, 88.1788, 166.0156] }),
    umap: svgIcon(umapSvg, { title: 'SingleCell_Clustering_DataReduction_UMAP', license: 'CC0', author: 'James-Lloyd', authorUrl: 'https://www.badgrammargoodsyntax.com/', source: 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-0/Scientific_graphs/James-Lloyd/SingleCell_Clustering_DataReduction_UMAP.svg', crop: [50.058, 28.4813, 514.1021, 426.6443] }),
  },
  objects: {
    animal: icon({ icon: 'mouse', at: ['8 mm', '22 mm'], origin: 'bottomLeft', width: 26, text: '小鼠' }),
    organ: icon({ icon: 'healthy_liver', after: 'animal', gap: 17, align: 'bottom', height: 14, text: '肝脏' }),
    spin: icon({ icon: 'centrifuge', after: 'organ', gap: 17, align: 'bottom', height: 16, text: '分离细胞' }),
    reads: icon({ icon: 'sequencer', after: 'spin', gap: 17, align: 'bottom', height: 16, text: '单细胞测序' }),
    clusters: icon({ icon: 'umap', after: 'reads', gap: 17, align: 'bottom', height: 16, text: '聚类与注释' }),
    a1: connector({ from: 'animal', to: 'organ', route: 'elbow' }),
    a2: connector({ from: 'organ', to: 'spin', route: 'elbow' }),
    a3: connector({ from: 'spin', to: 'reads', route: 'elbow' }),
    a4: connector({ from: 'reads', to: 'clusters', route: 'elbow' }),
    credit: label({ at: ['8 mm', '33 mm'], text: 'Icons: {icons:credit}', size: 5, anchor: 'start', baseline: 'baseline', color: 'gray' }),
  },
});

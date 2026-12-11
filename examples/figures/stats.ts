import { axes, boxplot, csv, diagram, frame, inside, label, points, significance } from 'reelgraph/diagram';
import raw from './data/treatment.csv?raw';

/**
 * Box plots of three dose groups with every animal as a point (so the box plot draws no outlier circles
 * of its own), and significance brackets whose P values come from Welch's t tests run on the same rows,
 * Holm-adjusted for the three comparisons.
 * The method line under the plot is written by the significance object itself ({sig:method_zh}, as this figure is in Chinese).
 */
export const stats = diagram({
  label: '剂量组比较（显著性标记）',
  size: { width: 89, height: 68, unit: 'mm' },
  preset: 'nature-single',
  alt: '三个剂量组（对照、低剂量、高剂量，各 8 只）器官质量的箱线图和散点；括号标出两两比较的 P 值（Welch t 检验，Holm 校正）。数据为合成示例。',
  data: { t: csv(raw, { columns: { group: 'text', subject: 'text', mass: 'mg', pos: '' }, source: 'data/treatment.csv（合成示例数据，由 data/treatment.py 以固定随机种子生成，不是测量值）' }) },
  style: { textSize: 7 },
  frames: { b: frame({ box: [15, 4, 70, 50], x: { range: [0.5, 3.5] }, y: { range: ['15 mg', '35 mg'] } }) },
  objects: {
    box: boxplot({ frame: 'b', data: 't', column: 'mass', by: 'group', groups: ['ctrl', 'low', 'high'], width: 0.5, fill: 'sky', outliers: false }),
    dots: points({ frame: 'b', data: 't', x: 'pos', y: 'mass', size: 2.2 }),
    sig: significance({
      frame: 'b',
      data: 't',
      column: 'mass',
      by: 'group',
      groups: ['ctrl', 'low', 'high'],
      pairs: [['ctrl', 'low'], ['ctrl', 'high'], ['low', 'high']],
      test: 'welch',
      adjust: 'holm',
    }),
    ax: axes({ frame: 'b', x: { categories: ['对照', '低剂量', '高剂量'] }, y: { unit: 'mg', ticks: '5 mg', title: '器官质量 / mg' } }),
    method: label({ at: ['15 mm', '64 mm'], text: '每组 n = 8（合成示例数据）；{sig:method_zh}', size: 6, anchor: 'start' }),
  },
  checks: [inside(['ax', 'box', 'dots', 'sig', 'method'])],
});

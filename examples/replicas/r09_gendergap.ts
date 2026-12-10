import { arrow, axes, bars, csv, dataLine, diagram, frame, label, legend, line, node, panelLabels, points, type DiagramAsset } from 'reelgraph/diagram';
import t1 from './data/r09_t1.csv?raw';
import t2 from './data/r09_t2.csv?raw';
import t3 from './data/r09_t3.csv?raw';
import h1 from './data/r09_t1_hist.csv?raw';
import h2 from './data/r09_t2_hist.csv?raw';
import h3 from './data/r09_t3_hist.csv?raw';

/**
 * Replica of Nature 2025 (rapid emergence of a maths gender gap in first grade), Fig. 1: the three test
 * waves as boxes on a time arrow (a); maths z scores of boys and girls by school category at each wave (b);
 * how many boys and girls fall in each maths-rank bin (c). Synthetic data (data/make.py).
 */
const src = 'data/make.py（合成示例数据）';
const zCols = { pos: '', z: '', sex: 'text', series: 'text' };
const SERIES = ['Boys Private', 'Boys Regular public', 'Boys PE', 'Boys HPE', 'Girls Private', 'Girls Regular public', 'Girls PE', 'Girls HPE'];
const LINE_COLOURS = Object.fromEntries(SERIES.map((x) => [x, x.startsWith('Boys') ? '#14205C' : '#F2384A']));
const hCols = { pct: '', boys: '', girls: '' };
const BOYS = '#14205C';
const GIRLS = '#F2384A';

function wave(k: string, d: string, h: string, title: string, first: boolean): DiagramAsset['objects'] {
  return {
    [`${k}Zero`]: line({ frame: k, from: [0.3, 0], to: [13.1, 0], stroke: '#BBBBBB', width: 0.5 }),
    // a line through each gender's points within a school type, then the points
    [`${k}Lines`]: dataLine({ frame: k, data: d, x: 'pos', y: 'z', by: 'series', groups: SERIES, colors: LINE_COLOURS, width: 0.6 }),
    [`${k}Pts`]: points({ frame: k, data: d, x: 'pos', y: 'z', by: 'sex', groups: ['Boys', 'Girls'], colors: { Boys: BOYS, Girls: GIRLS }, size: 3 }),
    [`${k}Title`]: label({ frame: k, at: [6.7, 0.55], text: title, anchor: 'middle', baseline: 'bottom' }),
    [`${k}Ax`]: axes({ frame: k, x: { labels: false, ticks: 100 }, y: { labels: first, ticks: 0.25, format: '.2f', title: 'Maths level, z score' }, box: false }),
    [`${k}Private`]: label({ frame: k, at: [1.5, -0.8], text: 'Private', size: 5.5, anchor: 'middle', baseline: 'top' }),
    [`${k}Public`]: label({ frame: k, at: [5.3, -0.8], text: 'Regular public', size: 5.5, anchor: 'middle', baseline: 'top' }),
    [`${k}Pe`]: label({ frame: k, at: [9.1, -0.8], text: 'PE', size: 5.5, anchor: 'middle', baseline: 'top' }),
    [`${k}Hpe`]: label({ frame: k, at: [11.9, -0.8], text: 'HPE', size: 5.5, anchor: 'middle', baseline: 'top' }),
    [`${h}BoysBars`]: bars({ frame: h, data: `${h}d`, x: 'pct', y: 'boys', width: 4, fill: '#5B5EA6', opacity: 0.9 }),
    [`${h}GirlsBars`]: bars({ frame: h, data: `${h}d`, x: 'pct', y: 'girls', width: 4, fill: '#FF8A8A', opacity: 0.75 }),
    [`${h}Title`]: label({ frame: h, at: [50, 20000], text: title, anchor: 'middle', baseline: 'bottom' }),
    [`${h}Ax`]: axes({ frame: h, x: { ticks: 25, title: first ? '' : 'Maths rank (percentile)' }, y: { labels: first, ticks: 5000, title: 'Number of children' }, box: false }),
  };
}

export const gendergap = diagram({
  label: '复刻：数学性别差距（社会科学）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 一年级数学性别差距一文图 1 的版式：a 为三次测验的时间框；b 为三次测验中各类学校男生和女生的数学 z 分数；c 为各数学排名分位上男女生人数的重叠直方图。数据为合成示例。',
  size: { width: 183, height: 150, unit: 'mm' },
  style: { textSize: 6.5 },
  data: {
    t1: csv(t1, { columns: zCols, source: src }), t2: csv(t2, { columns: zCols, source: src }), t3: csv(t3, { columns: zCols, source: src }),
    c1d: csv(h1, { columns: hCols, source: src }), c2d: csv(h2, { columns: hCols, source: src }), c3d: csv(h3, { columns: hCols, source: src }),
  },
  layout: { cols: [1, 1, 1], rows: [0.45, 1.6, 1], gap: [4, 8], cells: { a: [0, 0, 1, 3], b1: [1, 0], b2: [1, 1], b3: [1, 2], c1: [2, 0], c2: [2, 1], c3: [2, 2] } },
  frames: {
    a: frame({ cell: 'a', x: { range: [0, 3] }, y: { range: [0, 1] } }),
    b1: frame({ cell: 'b1', x: { range: [0.3, 13.1] }, y: { range: [-0.8, 0.55] } }),
    b2: frame({ cell: 'b2', x: { same: 'b1' }, y: { same: 'b1' } }),
    b3: frame({ cell: 'b3', x: { same: 'b1' }, y: { same: 'b1' } }),
    c1: frame({ cell: 'c1', x: { range: [-3, 103] }, y: { range: [0, 20000] } }),
    c2: frame({ cell: 'c2', x: { same: 'c1' }, y: { same: 'c1' } }),
    c3: frame({ cell: 'c3', x: { same: 'c1' }, y: { same: 'c1' } }),
  },
  objects: {
    // a: the test waves on a time arrow (page mm, above the grid)
    time: arrow({ frame: 'a', from: [0.02, 0.5], to: [3, 0.5], width: 0.6 }),
    w1: node({ frame: 'a', at: [0.5, 0.5], text: 'T1\nSeptember, Year 1\n8 language tests\n6 maths tests', shape: 'rect' }),
    w2: node({ frame: 'a', at: [1.5, 0.5], text: 'T2\nJanuary, Year 1\n7 language tests\n6 maths tests', shape: 'rect' }),
    w3: node({ frame: 'a', at: [2.5, 0.5], text: 'T3\nSeptember, Year 2\n8 language tests\n9 maths tests', shape: 'rect' }),
    axTime: axes({ frame: 'a', x: { hidden: true }, y: { hidden: true }, box: false }),
    ...wave('b1', 't1', 'c1', 'T1', true),
    ...wave('b2', 't2', 'c2', 'T2', false),
    ...wave('b3', 't3', 'c3', 'T3', false),
    keyB: legend({ frame: 'b3', at: [9.5, 0.45], title: 'Gender', entries: [{ of: 'b3Pts' }] }),
    keyC: legend({ frame: 'c1', at: [55, 19800], entries: [{ of: 'c1BoysBars', text: 'Boys' }, { of: 'c1GirlsBars', text: 'Girls' }] }),
    letters: panelLabels({ of: ['axTime', 'b1Ax', 'c1Ax'] }),
  },
});

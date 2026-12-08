import { axes, csv, diagram, frame, label, legend, line, panelLabels, points, type DiagramAsset } from 'reelgraph/diagram';
import peruBg from './data/r06_peru_bg.csv?raw';
import peru480 from './data/r06_peru_c480.csv?raw';
import peru60 from './data/r06_peru_c60.csv?raw';
import peru10 from './data/r06_peru_c10.csv?raw';
import peru1 from './data/r06_peru_c1.csv?raw';
import kenyaBg from './data/r06_kenya_bg.csv?raw';
import kenya480 from './data/r06_kenya_c480.csv?raw';
import kenya60 from './data/r06_kenya_c60.csv?raw';
import kenya10 from './data/r06_kenya_c10.csv?raw';
import kenya1 from './data/r06_kenya_c1.csv?raw';

/**
 * Replica of Nature 2025 (limited thermal tolerance in tropical insects), Fig. 3a,b: temperatures along two
 * elevation transects, the points above the critical range coloured by the time to heat coma, a dashed
 * protein-melting line. Synthetic data (data/make.py); the classes are binned in the data, one table each.
 */
const src = 'data/make.py（合成示例数据）';
const cols = { elev: 'm', temp: '' };
const CLASSES = [
  ['bg', '#D9D9D9'],
  ['c480', '#7F7F7F'],
  ['c60', '#F4A259'],
  ['c10', '#D7301F'],
  ['c1', '#7F0000'],
] as const;

function panel(k: string, region: string): DiagramAsset['objects'] {
  return {
    ...Object.fromEntries(CLASSES.map(([c, colour]) => [`${k}_${c}`, points({ frame: k, data: `${region}_${c}`, x: 'elev', y: 'temp', size: 2.2, fill: colour })])),
    [`${k}Melt`]: line({ frame: k, from: ['0 m', 43], to: ['4200 m', 43], stroke: '#D7301F', dash: '1.6 1', width: 0.8 }),
    [`${k}Ax`]: axes({ frame: k, x: { unit: 'm', ticks: '1000 m', title: 'Elevation (masl)' }, y: { ticks: 10, title: 'Temperature (°C)' }, box: false }),
  };
}

export const insects = diagram({
  label: '复刻：昆虫热耐受（生态）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 热带昆虫热耐受一文图 3a、b 的版式：秘鲁与肯尼亚两条海拔样带上的温度点，超过临界温度的点按热昏迷时间着色，红色虚线为蛋白质变性温度。数据为合成示例。',
  size: { width: 183, height: 75, unit: 'mm' },
  style: { textSize: 6.5 },
  data: Object.fromEntries(
    (
      [
        ['peru_bg', peruBg], ['peru_c480', peru480], ['peru_c60', peru60], ['peru_c10', peru10], ['peru_c1', peru1],
        ['kenya_bg', kenyaBg], ['kenya_c480', kenya480], ['kenya_c60', kenya60], ['kenya_c10', kenya10], ['kenya_c1', kenya1],
      ] as const
    ).map(([k, raw]) => [k, csv(raw, { columns: cols, source: src })]),
  ),
  layout: { cols: [1, 1], rows: [1], gap: [10, 0], cells: { a: [0, 0], b: [0, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0 m', '4200 m'] }, y: { range: [0, 60] } }),
    b: frame({ cell: 'b', x: { same: 'a' }, y: { range: [0, 60] } }),
  },
  objects: {
    ...panel('a', 'peru'),
    ...panel('b', 'kenya'),
    meltText: label({ frame: 'a', at: ['1200 m', 44], text: 'Protein melting temperature', color: '#D7301F', anchor: 'start', baseline: 'bottom' }),
    present: label({ frame: 'a', at: ['4100 m', 59], text: 'Present · Peru', anchor: 'end', baseline: 'top' }),
    kenya: label({ frame: 'b', at: ['100 m', 59], text: 'Present · Kenya', anchor: 'start', baseline: 'top' }),
    key: legend({ frame: 'b', at: ['3100 m', 59], size: 5.5, entries: [
      { of: 'b_c1', text: '<1 min' }, { of: 'b_c10', text: '<10 min' }, { of: 'b_c60', text: '<60 min' }, { of: 'b_c480', text: '<480 min' }, { of: 'b_bg', text: '>480 min' },
    ] }),
    letters: panelLabels({ of: ['aAx', 'bAx'] }),
  },
});

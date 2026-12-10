import { axes, csv, geo, histogram, diagram, frame, label, legend, line, panelLabels, points, type DiagramAsset } from 'reelgraph/diagram';
import peruCsv from './data/r06_peru.csv?raw';
import kenyaCsv from './data/r06_kenya.csv?raw';

/**
 * Replica of Nature 2025 (limited thermal tolerance in tropical insects), Fig. 3a,b: temperatures along two
 * elevation transects, the points above the critical range coloured by the time to heat coma, a dashed
 * protein-melting line. Synthetic data (data/make.py), one table per transect with the class of each point.
 */
const src = 'data/make.py（合成示例数据）';
const cols = { elev: 'm', temp: '', coma: 'text' };
// time to heat coma, by class; grey below the critical range
const ORDER = ['bg', 'c480', 'c60', 'c10', 'c1'];
const COLOURS = { bg: '#D9D9D9', c480: '#7F7F7F', c60: '#F4A259', c10: '#D7301F', c1: '#7F0000' };

function panel(k: string, region: string): DiagramAsset['objects'] {
  return {
    [`${k}Pts`]: points({ frame: k, data: region, x: 'elev', y: 'temp', by: 'coma', groups: ORDER, colors: COLOURS, size: 2.2 }),
    [`${k}Melt`]: line({ frame: k, from: ['0 m', 43], to: ['4200 m', 43], stroke: '#D7301F', dash: '1.6 1', width: 0.8 }),
    [`${k}Ax`]: axes({ frame: k, x: { unit: 'm', ticks: '1000 m', title: 'Elevation (masl)' }, y: { ticks: 10, title: 'Temperature (°C)' }, box: false }),
    // inset: the density of the temperatures (an inset frame, placed in fractions of the panel's box)
    [`${k}Dens`]: histogram({ frame: `${k}In`, data: region, column: 'temp', bins: { from: 0, to: 60, width: 4 }, density: true, fill: '#BBBBBB', stroke: 'none' }),
    [`${k}InAx`]: axes({ frame: `${k}In`, x: { ticks: 20, title: 'Temp. (°C)' }, y: { ticks: 0.05, format: '.2f', title: 'Density' }, box: false, size: 5 }),
  };
}

export const insects = diagram({
  label: '复刻：昆虫热耐受（生态）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 热带昆虫热耐受一文图 3a、b 的版式：秘鲁与肯尼亚两条海拔样带上的温度点，超过临界温度的点按热昏迷时间着色，红色虚线为蛋白质变性温度。数据为合成示例。',
  size: { width: 183, height: 75, unit: 'mm' },
  style: { textSize: 6.5 },
  data: { peru: csv(peruCsv, { columns: cols, source: src }), kenya: csv(kenyaCsv, { columns: cols, source: src }) },
  layout: { cols: [1, 1], rows: [1], gap: [10, 0], cells: { a: [0, 0], b: [0, 1] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['0 m', '4200 m'] }, y: { range: [0, 80] } }),
    b: frame({ cell: 'b', x: { same: 'a' }, y: { range: [0, 80] } }),
    aIn: frame({ inset: { in: 'a', box: [0.38, 0.03, 0.28, 0.2] }, x: { range: [0, 60] }, y: { range: [0, 0.1] } }),
    bIn: frame({ inset: { in: 'b', box: [0.38, 0.03, 0.28, 0.2] }, x: { range: [0, 60] }, y: { range: [0, 0.1] } }),
    // the countries' outlines (Natural Earth 1:50m), each in an equal-area projection centred on it
    peruMap: frame({ inset: { in: 'a', box: [0.04, 0.04, 0.12] }, projection: { name: 'laea' }, lon: [-81.5, -68.5], lat: [-18.5, 0] }),
    kenyaMap: frame({ inset: { in: 'b', box: [0.04, 0.12, 0.08] }, projection: { name: 'laea' }, lon: [33.8, 42], lat: [-4.8, 5.6] }),
  },
  objects: {
    ...panel('a', 'peru'),
    ...panel('b', 'kenya'),
    meltText: label({ frame: 'a', at: ['1200 m', 44], text: 'Protein melting temperature', color: '#D7301F', anchor: 'start', baseline: 'bottom' }),
    present: label({ frame: 'a', at: ['4100 m', 79], text: 'Present · Peru', anchor: 'end', baseline: 'top' }),
    kenya: label({ frame: 'b', at: ['100 m', 79], text: 'Present · Kenya', anchor: 'start', baseline: 'top' }),
    key: legend({ frame: 'b', at: ['3100 m', 79], size: 5.5, title: 'Heat coma time', entries: [
      { of: 'bPts', group: 'c1', text: '<1 min' }, { of: 'bPts', group: 'c10', text: '<10 min' }, { of: 'bPts', group: 'c60', text: '<60 min' }, { of: 'bPts', group: 'c480', text: '<480 min' }, { of: 'bPts', group: 'bg', text: '>480 min' },
    ] }),
    peruShape: geo({ frame: 'peruMap', source: 'natural-earth:countries:50m', select: ['PER'], fill: '#BBBBBB', stroke: 'none' }),
    kenyaShape: geo({ frame: 'kenyaMap', source: 'natural-earth:countries:50m', select: ['KEN'], fill: '#BBBBBB', stroke: 'none' }),
    credit: label({ at: ['183 mm', '75 mm'], text: 'Outlines: Natural Earth', size: 5, anchor: 'end', baseline: 'bottom', color: 'gray' }),
    letters: panelLabels({ of: ['aAx', 'bAx'] }),
  },
});

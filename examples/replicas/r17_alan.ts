import { axes, callout, csv, dataLine, diagram, frame, geo, graticule, label, legend, line, panelLabels, polygon } from 'reelgraph/diagram';
import lonCsv from './data/r17_lon.csv?raw';
import latCsv from './data/r17_lat.csv?raw';

/**
 * Replica of Nature 2026 (satellite imagery reveals increasing volatility in human night-time activity),
 * Fig. 3a–c: a world map with four marked regions (a), and the total brightening (+) and dimming (−) radiance
 * change summed by longitude above the map (b) and by latitude beside it (c), one line per year. The gridded
 * radiance-change raster of a is not drawn; every number is synthetic (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const YEARS = ['2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022'];
// light to dark: one shade per year (orange for brightening, blue for dimming)
const ORANGE = { 2014: '#FDE0C5', 2015: '#FCC79A', 2016: '#FBAE70', 2017: '#F89547', 2018: '#F07C24', 2019: '#DE6610', 2020: '#C3530A', 2021: '#A24206', 2022: '#7F3304' };
const BLUE = { 2014: '#D6E6F5', 2015: '#B9D4ED', 2016: '#99C1E3', 2017: '#78ACD8', 2018: '#5696CB', 2019: '#3B7FBC', 2020: '#2767A6', 2021: '#18508C', 2022: '#0D3A6E' };

export const alan = diagram({
  label: '复刻：夜间灯光变化（遥感/人文地理）',
  preset: 'nature-double',
  alt: '复刻 Nature 2026 夜间人类活动波动一文图 3a–c 的版式：世界地图上标出四个区域（a），上方为按经度累加的增亮（正）与变暗（负）辐射变化（b），右侧为按纬度累加的变化（c），每年一条线。数据为合成示例，未画辐射变化栅格。',
  size: { width: 183, height: 90, unit: 'mm' },
  style: { textSize: 6 },
  data: {
    lon: csv(lonCsv, { columns: { lon: 'deg', bright: 'MW/sr', dim: 'MW/sr', year: 'text' }, source: src }),
    lat: csv(latCsv, { columns: { lat: 'deg', bright: 'MW/sr', dim: 'MW/sr', year: 'text' }, source: src }),
  },
  layout: { cols: [1, 0.22], rows: [0.38, 1], gap: [3, 3], cells: { b: [0, 0], a: [1, 0], c: [1, 1] } },
  frames: {
    b: frame({ cell: 'b', x: { range: ['-180 deg', '180 deg'] }, y: { range: ['-4 MW/sr', '5 MW/sr'] } }),
    a: frame({ cell: 'a', projection: { name: 'equirectangular' }, lon: [-180, 180], lat: [-60, 72] }),
    c: frame({ cell: 'c', x: { range: ['-15 MW/sr', '13 MW/sr'] }, y: { range: ['-60 deg', '72 deg'] } }),
  },
  objects: {
    // b: brightening above zero, dimming below, a line per year
    bUp: dataLine({ frame: 'b', data: 'lon', x: 'lon', y: 'bright', by: 'year', groups: YEARS, colors: ORANGE, width: 0.5 }),
    bDown: dataLine({ frame: 'b', data: 'lon', x: 'lon', y: 'dim', by: 'year', groups: YEARS, colors: BLUE, width: 0.5 }),
    bAx: axes({ frame: 'b', x: { unit: 'deg', ticks: '50 deg', labels: false }, y: { side: 'right', unit: 'MW/sr', ticks: '2 MW/sr', title: 'Total radiance change\n(MW sr⁻¹)' }, box: false }),
    bKey: legend({ frame: 'b', at: ['-180 deg', '4.9 MW/sr'], size: 5, title: 'Brightening', entries: [{ of: 'bUp', group: '2014', text: '2014' }, { of: 'bUp', group: '2022', text: '2022' }] }),
    bKey2: legend({ frame: 'b', at: ['142 deg', '4.9 MW/sr'], size: 5, title: 'Dimming', entries: [{ of: 'bDown', group: '2014', text: '2014' }, { of: 'bDown', group: '2022', text: '2022' }] }),

    // a: land, a graticule and the four regions
    land: geo({ frame: 'a', source: 'natural-earth:land', fill: '#3A3A3A', stroke: 'none' }),
    grid: graticule({ frame: 'a', step: [50, 20], stroke: '#BBBBBB', width: 0.25 }),
    l1: polygon({ frame: 'a', points: [['79.5 deg', '16 deg'], ['134.5 deg', '16 deg'], ['134.5 deg', '50 deg'], ['79.5 deg', '50 deg']], fill: 'none', stroke: '#888888', dash: '1 0.8', width: 0.5 }),
    l2: polygon({ frame: 'a', points: [['22 deg', '40 deg'], ['42 deg', '40 deg'], ['42 deg', '58 deg'], ['22 deg', '58 deg']], fill: 'none', stroke: '#888888', dash: '1 0.8', width: 0.5 }),
    l3: polygon({ frame: 'a', points: [['-77 deg', '6 deg'], ['-63 deg', '6 deg'], ['-63 deg', '14 deg'], ['-77 deg', '14 deg']], fill: 'none', stroke: '#888888', dash: '1 0.8', width: 0.5 }),
    l4: polygon({ frame: 'a', points: [['-122 deg', '24 deg'], ['-72 deg', '24 deg'], ['-72 deg', '52 deg'], ['-122 deg', '52 deg']], fill: 'none', stroke: '#888888', dash: '1 0.8', width: 0.5 }),
    t1: callout({ frame: 'a', to: ['134.5 deg', '33 deg'], text: 'L1' }),
    t2: callout({ frame: 'a', to: ['22 deg', '49 deg'], text: 'L2' }),
    t3: callout({ frame: 'a', to: ['-77 deg', '10 deg'], text: 'L3' }),
    t4: callout({ frame: 'a', to: ['-97 deg', '24 deg'], text: 'L4' }),
    aAx: axes({ frame: 'a', x: { hidden: true }, y: { hidden: true } }),

    // c: the same by latitude, turned (radiance on x)
    cUp: dataLine({ frame: 'c', data: 'lat', x: 'bright', y: 'lat', by: 'year', groups: YEARS, colors: ORANGE, width: 0.5 }),
    cDown: dataLine({ frame: 'c', data: 'lat', x: 'dim', y: 'lat', by: 'year', groups: YEARS, colors: BLUE, width: 0.5 }),
    cZero: line({ frame: 'c', from: [0, '-60 deg'], to: [0, '72 deg'], stroke: '#999999', width: 0.3 }),
    cAx: axes({ frame: 'c', x: { unit: 'MW/sr', ticks: '10 MW/sr', title: 'Total radiance change\n(MW sr⁻¹)' }, y: { side: 'right', unit: 'deg', ticks: '20 deg', title: 'Latitude (°)' }, box: false }),

    credit: label({ at: ['0 mm', '90 mm'], text: 'Outlines: Natural Earth', size: 5, anchor: 'start', baseline: 'bottom', color: 'gray' }),
    letters: panelLabels({ of: ['aAx', 'bAx', 'cAx'] }),
  },
});

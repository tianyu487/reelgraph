import { axes, band, csv, dataLine, diagram, directLabels, frame, heatmap, legend, panelLabels, plot, points, span } from 'reelgraph/diagram';
import aDasCsv from './data/r11_a_das.csv?raw';
import aTrCsv from './data/r11_a_traces.csv?raw';
import bDasCsv from './data/r11_b_das.csv?raw';
import bTrCsv from './data/r11_b_traces.csv?raw';
import cDasCsv from './data/r11_c_das.csv?raw';
import cTrCsv from './data/r11_c_trace.csv?raw';
import cTrigCsv from './data/r11_c_triggers.csv?raw';
import dDasCsv from './data/r11_d_das.csv?raw';
import dTrCsv from './data/r11_d_trace.csv?raw';

/**
 * Replica of Nature 2025 (calving-driven fjord dynamics resolved by seafloor fibre sensing), Fig. 3a–d:
 * seismograms above strain-rate "waterfalls" along the cable (time × distance; a twin axis in DAS channels),
 * with the arrivals of a direct acoustic wave (hyperbola), an interface wave and a Scholte wave (V shapes)
 * computed from their speeds, and an event window. Synthetic data (data/make2.py).
 */
const src = 'data/make2.py（合成示例数据）';
const das = { t: 's', dist: 'm', z: '' };

export const fjord = diagram({
  label: '复刻：峡湾光纤地震（地球物理）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 峡湾海底光纤传感一文图 3a–d 的版式：上方为台站地震记录，下方为沿光缆的应变率瀑布图（时间×距离，右侧为 DAS 通道），叠加由波速算出的直达声波双曲线、界面波和 Scholte 波 V 形到时，c 中红色窗口标出一次事件。数据为合成示例。',
  size: { width: 183, height: 150, unit: 'mm' },
  style: { textSize: 6 },
  data: {
    aDas: csv(aDasCsv, { columns: das, source: src }),
    aTr: csv(aTrCsv, { columns: { t: 's', sta: 'text', v: '', voff: '' }, source: src }),
    bDas: csv(bDasCsv, { columns: das, source: src }),
    bTr: csv(bTrCsv, { columns: { t: 's', sta: 'text', v: '', voff: '' }, source: src }),
    cDas: csv(cDasCsv, { columns: das, source: src }),
    cTr: csv(cTrCsv, { columns: { t: 's', vel: 'um/s' }, source: src }),
    cTrig: csv(cTrigCsv, { columns: { t: 's', y: 'um/s' }, source: src }),
    dDas: csv(dDasCsv, { columns: das, source: src }),
    dTr: csv(dTrCsv, { columns: { t: 's', vel: 'um/s' }, source: src }),
  },
  derived: {
    // a: a source 120 m off the cable at 3,700 m, waves leaving at 0.12 s (acoustic) and 0.45 s (interface)
    xA: '3700 m',
    hA: '120 m',
    vA: '800 m/s',
    vI: '1450 m/s',
    // b: 250 m off the cable at 1,900 m, leaving at 0.05 s; the interface wave at 500 m/s from 0.35 s
    xB: '1900 m',
    hB: '250 m',
    vB: '500 m/s',
    // d: a Scholte wave from 3,800 m at 4 s, 231 ± 45 m/s, and an 800 m/s arrival at 2 s
    xD: '3800 m',
    vS: '231 m/s',
    dvS: '45 m/s',
    vD: '800 m/s',
  },
  layout: {
    cols: [1, 1],
    rows: [0.16, 1, 0.16, 1],
    gap: [16, 3],
    cells: { aT: [0, 0], a: [1, 0], bT: [0, 1], b: [1, 1], cT: [2, 0], c: [3, 0], dT: [2, 1], d: [3, 1] },
  },
  frames: {
    aT: frame({ cell: 'aT', x: { range: ['0 s', '2 s'] }, y: { range: [-0.6, 2.6] } }),
    a: frame({ cell: 'a', x: { range: ['0 s', '2 s'] }, y: { range: ['600 m', '5100 m'] } }),
    // DAS channel = distance / 5 m: the twin axis' range has to be written out (it cannot follow the left one)
    aR: frame({ cell: 'a', x: { range: ['0 s', '2 s'] }, y: { range: [120, 1020] } }),
    bT: frame({ cell: 'bT', x: { range: ['0 s', '2.9 s'] }, y: { range: [-0.6, 2.6] } }),
    b: frame({ cell: 'b', x: { range: ['0 s', '2.9 s'] }, y: { range: ['600 m', '5100 m'] } }),
    bR: frame({ cell: 'b', x: { range: ['0 s', '2.9 s'] }, y: { range: [120, 1020] } }),
    cT: frame({ cell: 'cT', x: { range: ['0 s', '600 s'] }, y: { range: ['-15 um/s', '35 um/s'] } }),
    c: frame({ cell: 'c', x: { range: ['0 s', '600 s'] }, y: { range: ['0 m', '7400 m'] } }),
    dT: frame({ cell: 'dT', x: { range: ['-2 s', '22 s'] }, y: { range: ['-15 um/s', '35 um/s'] } }),
    d: frame({ cell: 'd', x: { range: ['-2 s', '22 s'] }, y: { range: ['0 m', '7300 m'] } }),
    dR: frame({ cell: 'd', x: { range: ['-2 s', '22 s'] }, y: { range: [0, 1460] } }),
  },
  objects: {
    // a: three stations, offset by hand in the data (no offset per group)
    aTraces: dataLine({ frame: 'aT', data: 'aTr', x: 't', y: 'voff', by: 'sta', groups: ['QJT01', 'QJT02', 'QJT03'], colors: { QJT01: '#1f77b4', QJT02: '#ff7f0e', QJT03: '#2ca02c' }, width: 0.5 }),
    aTAx: axes({ frame: 'aT', x: { hidden: true }, y: { hidden: true }, box: false }),
    aNames: directLabels({ frame: 'aT', size: 5, entries: [{ of: 'aTraces' }] }),
    aMap: heatmap({ frame: 'a', data: 'aDas', x: 't', y: 'dist', z: 'z', range: [-1, 1], colormap: 'coolwarm' }),
    aDirUp: plot({ frame: 'a', fn: 'xA + sqrt((vA * (x - 0.12 s))^2 - hA^2)', range: ['0.27 s', '2 s'], stroke: 'black', width: 1, dash: '0.4 0.9' }),
    aDirLo: plot({ frame: 'a', fn: 'xA - sqrt((vA * (x - 0.12 s))^2 - hA^2)', range: ['0.27 s', '2 s'], stroke: 'black', width: 1, dash: '0.4 0.9' }),
    aIntUp: plot({ frame: 'a', fn: 'xA + vI * (x - 0.45 s)', range: ['0.45 s', '2 s'], stroke: 'black', width: 1, dash: '2.5 1' }),
    aIntLo: plot({ frame: 'a', fn: 'xA - vI * (x - 0.45 s)', range: ['0.45 s', '2 s'], stroke: 'black', width: 1, dash: '2.5 1' }),
    aAx: axes({ frame: 'a', x: { unit: 's', ticks: '0.25 s', title: 'Time (s) after 2023-08-14 22:37:06.23 UTC' }, y: { unit: 'm', ticks: '500 m', format: ',', title: 'Optical distance along cable (m)' } }),
    aRAx: axes({ frame: 'aR', y: { side: 'right', ticks: 200, title: 'DAS channel' } }),
    aKey2: legend({ frame: 'a', at: ['0.03 s', '1600 m'], size: 5, entries: [{ of: 'aDirUp', text: 'Synth. direct acoustic wave' }, { of: 'aIntUp', text: 'Synth. interface wave (~{vI in m/s:#.0f} m s⁻¹)' }] }),

    // b: the same for a source near the shore end
    bTraces: dataLine({ frame: 'bT', data: 'bTr', x: 't', y: 'voff', by: 'sta', groups: ['QJT01', 'QJT02', 'QJT03'], colors: { QJT01: '#1f77b4', QJT02: '#ff7f0e', QJT03: '#2ca02c' }, width: 0.5 }),
    bTAx: axes({ frame: 'bT', x: { hidden: true }, y: { hidden: true }, box: false }),
    bNames: directLabels({ frame: 'bT', size: 5, entries: [{ of: 'bTraces' }] }),
    bMap: heatmap({ frame: 'b', data: 'bDas', x: 't', y: 'dist', z: 'z', range: [-1, 1], colormap: 'coolwarm' }),
    bDirUp: plot({ frame: 'b', fn: 'xB + sqrt((vA * (x - 0.05 s))^2 - hB^2)', range: ['0.3625 s', '2.9 s'], stroke: 'black', width: 1, dash: '0.4 0.9' }),
    bDirLo: plot({ frame: 'b', fn: 'xB - sqrt((vA * (x - 0.05 s))^2 - hB^2)', range: ['0.3625 s', '2.9 s'], stroke: 'black', width: 1, dash: '0.4 0.9' }),
    bIntUp: plot({ frame: 'b', fn: 'xB + vB * (x - 0.35 s)', range: ['0.35 s', '2.9 s'], stroke: 'black', width: 1, dash: '2.5 1' }),
    bIntLo: plot({ frame: 'b', fn: 'xB - vB * (x - 0.35 s)', range: ['0.35 s', '2.9 s'], stroke: 'black', width: 1, dash: '2.5 1' }),
    bAx: axes({ frame: 'b', x: { unit: 's', ticks: '0.5 s', title: 'Time (s) after 2023-08-15 02:06:31.30 UTC' }, y: { hidden: true } }),
    bRAx: axes({ frame: 'bR', y: { side: 'right', ticks: 200, title: 'DAS channel' } }),
    bKey: legend({ frame: 'b', at: ['0.05 s', '4950 m'], size: 5, entries: [{ of: 'bDirUp', text: 'Synth. direct acoustic wave' }, { of: 'bIntUp', text: 'Synth. interface wave (~{vB in m/s:#.0f} m s⁻¹)' }] }),

    // c: one station with the detector's triggers, the event window marked in both panels
    cWin: span({ frame: 'cT', x: ['290 s', '312 s'], fill: '#F4B6B6' }),
    cTrace: dataLine({ frame: 'cT', data: 'cTr', x: 't', y: 'vel', stroke: '#1f77b4', width: 0.4 }),
    cTrig: points({ frame: 'cT', data: 'cTrig', x: 't', y: 'y', fill: 'none', edge: 'black', size: 2.2 }),
    cTAx: axes({ frame: 'cT', x: { labels: false, ticks: '100 s' }, y: { unit: 'um/s', ticks: '10 um/s', title: 'Vel.\n(µm s⁻¹)' }, box: false }),
    cKey: legend({ frame: 'cT', at: ['380 s', '34 um/s'], size: 5, entries: [{ of: 'cTrig', text: 'Triggers' }] }),
    cName: directLabels({ frame: 'cT', size: 5, entries: [{ of: 'cTrace', text: 'QJT03-Z' }] }),
    cMap: heatmap({ frame: 'c', data: 'cDas', x: 't', y: 'dist', z: 'z', range: [-1, 1], colormap: 'coolwarm' }),
    cWin2: span({ frame: 'c', x: ['290 s', '312 s'], fill: 'none', stroke: '#D62728', dash: '1.5 0.8', width: 0.8 }),
    cAx: axes({ frame: 'c', x: { unit: 's', ticks: '100 s', title: 'Time (s) after 2023-08-10 01:25:45 UTC' }, y: { unit: 'm', ticks: '1000 m', format: ',', title: 'Optical distance along cable (m)' } }),

    // d: a Scholte wave whose speed carries an uncertainty, drawn as a band of V shapes
    dTrace: dataLine({ frame: 'dT', data: 'dTr', x: 't', y: 'vel', stroke: '#1f77b4', width: 0.5 }),
    dTAx: axes({ frame: 'dT', x: { labels: false, ticks: '5 s' }, y: { side: 'right', unit: 'um/s', ticks: '10 um/s', title: 'Vel.\n(µm s⁻¹)' }, box: false }),
    dMap: heatmap({ frame: 'd', data: 'dDas', x: 't', y: 'dist', z: 'z', range: [-1, 1], colormap: 'coolwarm' }),
    dBandUp: band({ frame: 'd', var: 'x', fn: ['xD + (vS - dvS) * (x - 4 s)', 'xD + (vS + dvS) * (x - 4 s)'], range: ['4 s', '18.7 s'], fill: '#F5A25D', opacity: 0.5 }),
    dBandLo: band({ frame: 'd', var: 'x', fn: ['xD - (vS + dvS) * (x - 4 s)', 'xD - (vS - dvS) * (x - 4 s)'], range: ['4 s', '18.7 s'], fill: '#F5A25D', opacity: 0.5 }),
    dSchUp: plot({ frame: 'd', fn: 'xD + vS * (x - 4 s)', range: ['4 s', '18.7 s'], stroke: '#E8710A', width: 1, dash: '2 1' }),
    dSchLo: plot({ frame: 'd', fn: 'xD - vS * (x - 4 s)', range: ['4 s', '20.4 s'], stroke: '#E8710A', width: 1, dash: '2 1' }),
    dArrUp: plot({ frame: 'd', fn: 'xD + vD * (x - 2 s)', range: ['2 s', '6.2 s'], stroke: '#1f77b4', width: 1, dash: '2 1' }),
    dArrLo: plot({ frame: 'd', fn: 'xD - vD * (x - 2 s)', range: ['2 s', '6.7 s'], stroke: '#1f77b4', width: 1, dash: '2 1' }),
    dAx: axes({ frame: 'd', x: { unit: 's', ticks: '5 s', title: 'Time (s) after 2023-08-10 01:30:38 UTC' }, y: { hidden: true } }),
    dRAx: axes({ frame: 'dR', y: { side: 'right', ticks: 200, title: 'DAS channel' } }),
    dKey: legend({ frame: 'dT', at: ['8 s', '34 um/s'], size: 5, entries: [{ of: 'dSchUp', text: 'Synth. Scholte wave ({vS in m/s:#.0f} ± {dvS in m/s:#.0f} m s⁻¹)' }, { of: 'dArrUp', text: 'Synth. arrival (~{vD in m/s:#.0f} m s⁻¹)' }] }),

    letters: panelLabels({ of: ['aTAx', 'bTAx', 'cTAx', 'dTAx'] }),
  },
});

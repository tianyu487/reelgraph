import { arrow, axes, csv, diagram, fit, frame, label, line, panelLabels, plot, points, type DiagramAsset } from 'reelgraph/diagram';
import aCsv from './data/r01_a.csv?raw';
import bCsv from './data/r01_b.csv?raw';
import cCsv from './data/r01_c.csv?raw';
import dCsv from './data/r01_d.csv?raw';
import eCsv from './data/r01_e.csv?raw';
import fCsv from './data/r01_f.csv?raw';

/**
 * Replica of Nature 2025 (herpes zoster vaccination and dementia), Fig. 1: six regression-discontinuity
 * panels, each from one table: `where` picks the weeks inside the ±104-week window (filled, fitted) and
 * outside it (open circles). Synthetic data (data/make.py). The jump at the cutoff is fitted here: one linear fit per panel
 * with a step at week 0 (`J`), drawn on each side of the cutoff.
 */
const cols = { week: 'week', pct: '' };
const src = 'data/make.py（合成示例数据）';
const MODEL = 'b0 + b1 * week + (J + c * week) * (week / abs(week) + 1) / 2';
const start = (lvl: number) => ({ b0: lvl, b1: '0 week^-1', J: 0, c: '0 week^-1' });

/** One panel: points inside (filled) and outside (open) the ±104-week window, the fit on each side, the cutoff. */
function panel(k: string, title: string, yTitle: string, yMin: number, yMax: number, yTicks: number, textAt: number, arrowsAt: number): DiagramAsset['objects'] {
  return {
    [`${k}Cut`]: line({ frame: k, from: ['0 week', yMin], to: ['0 week', yMax], stroke: 'red', dash: '1.2 0.8', width: 0.7 }),
    // outside the ±104-week window: open circles; inside: the points the fit uses
    [`${k}OutL`]: points({ frame: k, data: k, x: 'week', y: 'pct', where: { week: [null, '-105 week'] }, size: 3.2, fill: 'white', edge: 'gray' }),
    [`${k}OutR`]: points({ frame: k, data: k, x: 'week', y: 'pct', where: { week: ['105 week', null] }, size: 3.2, fill: 'white', edge: 'gray' }),
    [`${k}In`]: points({ frame: k, data: k, x: 'week', y: 'pct', where: { week: ['-104 week', '104 week'] }, size: 3.2, fill: '#8C8C8C', edge: 'gray' }),
    [`${k}L`]: plot({ frame: k, fit: `fit${k}`, range: ['-104 week', '-0.001 week'], width: 1 }),
    [`${k}R`]: plot({ frame: k, fit: `fit${k}`, range: ['0.001 week', '104 week'], width: 1 }),
    [`${k}Older`]: arrow({ frame: k, from: ['-12 week', arrowsAt], to: ['-104 week', arrowsAt], stroke: 'gray', width: 0.5 }),
    [`${k}OlderT`]: label({ frame: k, at: ['-58 week', arrowsAt + yMax * 0.025], text: 'Older age', size: 6, anchor: 'middle', baseline: 'bottom', color: 'gray' }),
    [`${k}Younger`]: arrow({ frame: k, from: ['12 week', arrowsAt], to: ['104 week', arrowsAt], stroke: 'gray', width: 0.5 }),
    [`${k}YoungerT`]: label({ frame: k, at: ['58 week', arrowsAt + yMax * 0.025], text: 'Younger age', size: 6, anchor: 'middle', baseline: 'bottom', color: 'gray' }),
    // as the original: "Coef., 47.2 / 95% CI = 46.1 to 48.7" (Student t with the fit's degrees of freedom)
    [`${k}Coef`]: label({ frame: k, at: ['20 week', textAt], text: `Coef., {${k}J:civ}`, size: 6, anchor: 'start', baseline: 'bottom' }),
    [`${k}CI`]: label({ frame: k, at: ['20 week', textAt], text: `95% CI = {${k}J:cir}`, size: 6, anchor: 'start', baseline: 'top' }),
    [`${k}Title`]: label({ frame: k, at: ['0 week', yMax * 1.04], text: title, size: 6.5, anchor: 'middle', baseline: 'bottom' }),
    [`${k}Ax`]: axes({ frame: k, x: { unit: 'week', ticks: '52 week', title: 'Week of birth (relative to 2 Sep 1933)' }, y: { ticks: yTicks, title: yTitle }, box: false }),
  };
}

const fits = (k: string, lvl: number) => ({ [`fit${k}`]: fit({ data: k, where: { week: ['-104 week', '104 week'] }, x: 'week', y: 'pct', model: MODEL.replace(/\b(b0|b1|J|c)\b/g, `${k}$1`), params: Object.fromEntries(Object.entries(start(lvl)).map(([p, v]) => [`${k}${p}`, v])) }) });

export const vaccine = diagram({
  label: '复刻：断点回归（医学）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 带状疱疹疫苗与痴呆一文图 1 的版式：六个断点回归面板，按出生周（相对 1933 年 9 月 2 日）的结局比例，截断点处红色虚线，两侧各一条拟合直线。数据为合成示例。',
  size: { width: 183, height: 100, unit: 'mm' },
  style: { textSize: 7 },
  data: {
    a: csv(aCsv, { columns: cols, source: src }),
    b: csv(bCsv, { columns: cols, source: src }),
    c: csv(cCsv, { columns: cols, source: src }),
    d: csv(dCsv, { columns: cols, source: src }),
    e: csv(eCsv, { columns: cols, source: src }),
    f: csv(fCsv, { columns: cols, source: src }),
  },
  fits: { ...fits('a', 1), ...fits('b', 13), ...fits('c', 5), ...fits('d', 71), ...fits('e', 74), ...fits('f', 44) },
  layout: { cols: [1, 1, 1], rows: [1, 1], gap: [7, 9], cells: { a: [0, 0], b: [0, 1], c: [0, 2], d: [1, 0], e: [1, 1], f: [1, 2] } },
  frames: {
    a: frame({ cell: 'a', x: { range: ['-170 week', '170 week'] }, y: { range: [-2, 60] } }),
    b: frame({ cell: 'b', x: { range: ['-170 week', '170 week'] }, y: { range: [5, 20] } }),
    c: frame({ cell: 'c', x: { range: ['-170 week', '170 week'] }, y: { range: [0, 20] } }),
    d: frame({ cell: 'd', x: { range: ['-170 week', '170 week'] }, y: { range: [-2, 90] } }),
    e: frame({ cell: 'e', x: { range: ['-170 week', '170 week'] }, y: { range: [-2, 90] } }),
    f: frame({ cell: 'f', x: { range: ['-170 week', '170 week'] }, y: { range: [-2, 60] } }),
  },
  objects: {
    ...panel('a', 'Large discontinuity in zoster vaccine uptake', 'Ever had the zoster vaccine (%)', -2, 60, 10, 30, 52),
    ...panel('b', 'No discontinuity in past shingles diagnoses', 'Had shingles before\nprogram start (%)', 5, 20, 5, 17, 18.2),
    ...panel('c', 'No discontinuity in past dementia diagnoses', 'Had dementia within 7 years\nbefore program start (%)', 0, 20, 5, 13, 17.6),
    ...panel('d', 'No discontinuity in past flu vaccine uptake', 'Had the flu vaccine within 1 year\nbefore program start (%)', -2, 90, 25, 30, 80),
    ...panel('e', 'No discontinuity in past PPV uptake', 'Had the PPV before\nprogram start (%)', -2, 90, 25, 30, 80),
    ...panel('f', 'No discontinuity in past statin use', 'Used a statin drug within 3 months\nbefore program start (%)', -2, 60, 25, 20, 53),
    letters: panelLabels({ of: ['aAx', 'bAx', 'cAx', 'dAx', 'eAx', 'fAx'] }),
  },
});

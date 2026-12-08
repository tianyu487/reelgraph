import { arrow, axes, csv, diagram, fit, frame, label, line, panelLabels, plot, points, type DiagramAsset } from 'reelgraph/diagram';
import aIn from './data/r01_a_in.csv?raw';
import aOut from './data/r01_a_out.csv?raw';
import bIn from './data/r01_b_in.csv?raw';
import bOut from './data/r01_b_out.csv?raw';
import cIn from './data/r01_c_in.csv?raw';
import cOut from './data/r01_c_out.csv?raw';
import dIn from './data/r01_d_in.csv?raw';
import dOut from './data/r01_d_out.csv?raw';
import eIn from './data/r01_e_in.csv?raw';
import eOut from './data/r01_e_out.csv?raw';
import fIn from './data/r01_f_in.csv?raw';
import fOut from './data/r01_f_out.csv?raw';

/**
 * Replica of Nature 2025 (herpes zoster vaccination and dementia), Fig. 1: six regression-discontinuity
 * panels. Synthetic data (data/make.py). The jump at the cutoff is fitted here: one linear fit per panel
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
    [`${k}Out`]: points({ frame: k, data: `${k}o`, x: 'week', y: 'pct', size: 3.2, fill: '#D0D0D0' }), // open circles in the original: markers have no outline here
    [`${k}In`]: points({ frame: k, data: `${k}i`, x: 'week', y: 'pct', size: 3.2, fill: '#8C8C8C' }),
    [`${k}L`]: plot({ frame: k, fit: `fit${k}`, range: ['-104 week', '-0.001 week'], width: 1 }),
    [`${k}R`]: plot({ frame: k, fit: `fit${k}`, range: ['0.001 week', '104 week'], width: 1 }),
    [`${k}Older`]: arrow({ frame: k, from: ['-12 week', arrowsAt], to: ['-104 week', arrowsAt], stroke: 'gray', width: 0.5 }),
    [`${k}OlderT`]: label({ frame: k, at: ['-58 week', arrowsAt + yMax * 0.025], text: 'Older age', size: 6, anchor: 'middle', baseline: 'bottom', color: 'gray' }),
    [`${k}Younger`]: arrow({ frame: k, from: ['12 week', arrowsAt], to: ['104 week', arrowsAt], stroke: 'gray', width: 0.5 }),
    [`${k}YoungerT`]: label({ frame: k, at: ['58 week', arrowsAt + yMax * 0.025], text: 'Younger age', size: 6, anchor: 'middle', baseline: 'bottom', color: 'gray' }),
    // the original writes "Coef., 47.2 / 95% CI = 46.1 to 48.7"; ReelGraph has value(uncertainty) only
    [`${k}Coef`]: label({ frame: k, at: ['20 week', textAt], text: `Coef., {${k}J:u}`, size: 6, anchor: 'start' }),
    [`${k}Title`]: label({ frame: k, at: ['0 week', yMax * 1.04], text: title, size: 6.5, anchor: 'middle', baseline: 'bottom' }),
    [`${k}Ax`]: axes({ frame: k, x: { unit: 'week', ticks: '52 week', title: 'Week of birth (relative to 2 Sep 1933)' }, y: { ticks: yTicks, title: yTitle }, box: false }),
  };
}

const fits = (k: string, lvl: number) => ({ [`fit${k}`]: fit({ data: `${k}i`, x: 'week', y: 'pct', model: MODEL.replace(/\b(b0|b1|J|c)\b/g, `${k}$1`), params: Object.fromEntries(Object.entries(start(lvl)).map(([p, v]) => [`${k}${p}`, v])) }) });

export const vaccine = diagram({
  label: '复刻：断点回归（医学）',
  preset: 'nature-double',
  alt: '复刻 Nature 2025 带状疱疹疫苗与痴呆一文图 1 的版式：六个断点回归面板，按出生周（相对 1933 年 9 月 2 日）的结局比例，截断点处红色虚线，两侧各一条拟合直线。数据为合成示例。',
  size: { width: 183, height: 100, unit: 'mm' },
  style: { textSize: 7 },
  data: {
    ai: csv(aIn, { columns: cols, source: src }), ao: csv(aOut, { columns: cols, source: src }),
    bi: csv(bIn, { columns: cols, source: src }), bo: csv(bOut, { columns: cols, source: src }),
    ci: csv(cIn, { columns: cols, source: src }), co: csv(cOut, { columns: cols, source: src }),
    di: csv(dIn, { columns: cols, source: src }), do: csv(dOut, { columns: cols, source: src }),
    ei: csv(eIn, { columns: cols, source: src }), eo: csv(eOut, { columns: cols, source: src }),
    fi: csv(fIn, { columns: cols, source: src }), fo: csv(fOut, { columns: cols, source: src }),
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
    ...panel('b', 'No discontinuity in past shingles diagnoses', 'Had shingles before (%)', 5, 20, 5, 17, 18.2),
    ...panel('c', 'No discontinuity in past dementia diagnoses', 'Dementia in prior 7 years (%)', 0, 20, 5, 13, 17.6),
    ...panel('d', 'No discontinuity in past flu vaccine uptake', 'Flu vaccine in prior year (%)', -2, 90, 25, 30, 80),
    ...panel('e', 'No discontinuity in past PPV uptake', 'Had the PPV before (%)', -2, 90, 25, 30, 80),
    ...panel('f', 'No discontinuity in past statin use', 'Statin in prior 3 months (%)', -2, 60, 25, 20, 53),
    letters: panelLabels({ of: ['aAx', 'bAx', 'cAx', 'dAx', 'eAx', 'fAx'] }),
  },
});

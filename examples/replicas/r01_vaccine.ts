import { arrow, axes, csv, diagram, fit, label, line, panelLabels, plot, points } from 'reelgraph/diagram';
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
 * with a step at week 0 (`J`), drawn on each side of the cutoff. The six panels are one `facet`.
 */
const cols = { week: 'week', pct: '' };
const src = 'data/make.py（合成示例数据）';
const G = ['a', 'b', 'c', 'd', 'e', 'f'];
/** Per panel: title, y title, y range and ticks, where the coefficient text and the arrows go, the fit's start level. */
const P = {
  title: ['Large discontinuity in zoster vaccine uptake', 'No discontinuity in past shingles diagnoses', 'No discontinuity in past dementia diagnoses', 'No discontinuity in past flu vaccine uptake', 'No discontinuity in past PPV uptake', 'No discontinuity in past statin use'],
  yTitle: ['Ever had the zoster vaccine (%)', 'Had shingles before\nprogram start (%)', 'Had dementia within 7 years\nbefore program start (%)', 'Had the flu vaccine within 1 year\nbefore program start (%)', 'Had the PPV before\nprogram start (%)', 'Used a statin drug within 3 months\nbefore program start (%)'],
  yMin: [-2, 5, 0, -2, -2, -2],
  yMax: [60, 20, 20, 90, 90, 60],
  yTicks: [10, 5, 5, 25, 25, 25],
  textAt: [30, 17, 13, 30, 30, 20],
  arrowsAt: [52, 18.2, 17.6, 80, 80, 53],
  lvl: [1, 13, 5, 71, 74, 44],
};
const per = <T,>(values: T[]): Record<string, T> => Object.fromEntries(G.map((g, i) => [g, values[i]]));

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
  layout: { cols: [1, 1, 1], rows: [1, 1], gap: [7, 9], cells: { a: [0, 0], b: [0, 1], c: [0, 2], d: [1, 0], e: [1, 1], f: [1, 2] } },
  // the six panels are one facet: the same objects and fit for each table, written once (frames panel·a …,
  // objects Ax·a …, fits fit_a …); [[name]] fills in the group's value
  facets: {
    panel: {
      groups: G,
      cells: G,
      frame: { x: { range: ['-170 week', '170 week'] }, y: { range: ['[[yMin]]', '[[yMax]]'] } },
      vars: {
        title: per(P.title),
        yTitle: per(P.yTitle),
        yMin: per(P.yMin),
        yMax: per(P.yMax),
        yTicks: per(P.yTicks),
        textAt: per(P.textAt),
        arrowsAt: per(P.arrowsAt),
        arrowText: per(P.arrowsAt.map((a, i) => a + P.yMax[i] * 0.025)),
        titleAt: per(P.yMax.map((m) => m * 1.04)),
        lvl: per(P.lvl),
      },
      fits: {
        fit: fit({
          data: '[[group]]',
          where: { week: ['-104 week', '104 week'] },
          x: 'week',
          y: 'pct',
          model: '[[group]]b0 + [[group]]b1 * week + ([[group]]J + [[group]]c * week) * (week / abs(week) + 1) / 2',
          params: { '[[group]]b0': '[[lvl]]', '[[group]]b1': '0 week^-1', '[[group]]J': 0, '[[group]]c': '0 week^-1' },
        }),
      },
      objects: {
        Cut: line({ from: ['0 week', '[[yMin]]'], to: ['0 week', '[[yMax]]'], stroke: 'red', dash: '1.2 0.8', width: 0.7 }),
        // outside the ±104-week window: open circles; inside: the points the fit uses
        OutL: points({ data: '[[group]]', x: 'week', y: 'pct', where: { week: [null, '-105 week'] }, size: 3.2, fill: 'white', edge: 'gray' }),
        OutR: points({ data: '[[group]]', x: 'week', y: 'pct', where: { week: ['105 week', null] }, size: 3.2, fill: 'white', edge: 'gray' }),
        In: points({ data: '[[group]]', x: 'week', y: 'pct', where: { week: ['-104 week', '104 week'] }, size: 3.2, fill: '#8C8C8C', edge: 'gray' }),
        L: plot({ fit: 'fit', range: ['-104 week', '-0.001 week'], width: 1 }),
        R: plot({ fit: 'fit', range: ['0.001 week', '104 week'], width: 1 }),
        Older: arrow({ from: ['-12 week', '[[arrowsAt]]'], to: ['-104 week', '[[arrowsAt]]'], stroke: 'gray', width: 0.5 }),
        OlderT: label({ at: ['-58 week', '[[arrowText]]'], text: 'Older age', size: 6, anchor: 'middle', baseline: 'bottom', color: 'gray' }),
        Younger: arrow({ from: ['12 week', '[[arrowsAt]]'], to: ['104 week', '[[arrowsAt]]'], stroke: 'gray', width: 0.5 }),
        YoungerT: label({ at: ['58 week', '[[arrowText]]'], text: 'Younger age', size: 6, anchor: 'middle', baseline: 'bottom', color: 'gray' }),
        // as the original: "Coef., 47.2 / 95% CI = 46.1 to 48.7" (Student t with the fit's degrees of freedom)
        Coef: label({ at: ['20 week', '[[textAt]]'], text: 'Coef., {[[group]]J:civ}', size: 6, anchor: 'start', baseline: 'bottom' }),
        CI: label({ at: ['20 week', '[[textAt]]'], text: '95% CI = {[[group]]J:cir}', size: 6, anchor: 'start', baseline: 'top' }),
        Title: label({ at: ['0 week', '[[titleAt]]'], text: '[[title]]', size: 6.5, anchor: 'middle', baseline: 'bottom' }),
        Ax: axes({ x: { unit: 'week', ticks: '52 week', title: 'Week of birth (relative to 2 Sep 1933)' }, y: { ticks: '[[yTicks]]', title: '[[yTitle]]' }, box: false }),
      },
    },
  },
  objects: {
    // a letter per panel: Ax names each panel's axes (Ax·a … Ax·f)
    letters: panelLabels({ of: ['Ax'] }),
  },
});

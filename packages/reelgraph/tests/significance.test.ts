/**
 * Significance tests and brackets:
 * - P values of Welch's, Student's and paired t tests and the Mann–Whitney U test against scipy
 *   (exact Mann–Whitney P values against exact integer counts), from tests/numeric/significance.py;
 * - Bonferroni, Holm and Benjamini–Hochberg against values worked out by hand;
 * - the `significance` object: P values on the example data (scipy, end to end), bracket geometry
 *   measured on the built scene (group centres, above the data, no overlaps, inside the box), the
 *   message when there is no room, and errors for wrong groups and pairs.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import ref from './numeric/significance.json';
import { adjustP, mannWhitney, mannWhitneyCounts, pairedTest, signedRankCounts, studentTest, welchTest, wilcoxonSignedRank, type Alternative } from '../src/core/numeric/tests';
import { formatP, stars } from '../src/core/diagram/significance';
import {
  axes,
  boxplot,
  buildFigure,
  compileDiagram,
  csv,
  diagram,
  frame,
  label,
  markFaceSourcesSet,
  points,
  prepareDiagram,
  setFaceSources,
  significance,
  type DiagramAsset,
  type Scene,
} from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { textCollisions } from '../src/core/diagram/audit';
import { stats as statsFigure } from '../../../examples/figures/stats';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

/** Relative error, or absolute below 1e-300 (exact zeros). */
const close = (got: number, want: number, rel = 1e-10, abs = 1e-14) => {
  const e = Math.abs(got - want);
  return e <= Math.max(rel * Math.abs(want), Math.min(abs, rel * Math.abs(want) + 1e-300)) || e <= 1e-300;
};

describe('two-sample tests (vs scipy 1.18 and exact counts)', () => {
  let worst = 0;
  const track = (got: number, want: number) => {
    if (want > 0) worst = Math.max(worst, Math.abs(got - want) / want);
  };
  it('Welch, Student and paired t: statistic, df and P to 1e-10 relative', () => {
    for (const c of ref.cases) {
      const alt = c.alternative as Alternative;
      const runs: [string, { t: number; df: number; p: number } | undefined, (a: number[], b: number[], alt: Alternative) => { statistic: number; df?: number; p: number }][] = [
        ['welch', c.welch, welchTest],
        ['student', c.student, studentTest],
        ['paired', (c as { paired?: { t: number; df: number; p: number } }).paired, pairedTest],
      ];
      for (const [name, want, fn] of runs) {
        if (!want) continue;
        const r = fn(c.a, c.b, alt);
        const where = `${name} n=${c.a.length},${c.b.length} ${alt}`;
        expect(Math.abs(r.statistic - want.t) / Math.abs(want.t), where).toBeLessThanOrEqual(1e-12);
        expect(Math.abs(r.df! - want.df) / want.df, where).toBeLessThanOrEqual(1e-12);
        expect(close(r.p, want.p), `${where}: ${r.p} vs ${want.p}`).toBe(true);
        track(r.p, want.p);
      }
    }
  });
  it('Mann–Whitney U: exact (n ≤ 50, no ties) and asymptotic with tie and continuity corrections', () => {
    const kinds = new Set<string>();
    for (const c of ref.cases) {
      const r = mannWhitney(c.a, c.b, c.alternative as Alternative);
      const want = c.mannwhitney;
      kinds.add(want.method);
      expect(r.method).toBe(want.method);
      expect(r.statistic).toBe(want.U);
      expect(close(r.p, want.p), `n=${c.a.length},${c.b.length} ${c.alternative} ${want.method}: ${r.p} vs ${want.p}`).toBe(true);
      track(r.p, want.p);
    }
    expect([...kinds].sort()).toEqual(['asymptotic', 'exact']);
    // the generated cases reach tiny P values (exact, 50 vs 50 far apart)
    expect(Math.min(...ref.cases.map((c) => c.mannwhitney.p))).toBeLessThan(1e-25);
    console.log(`largest relative P error vs reference: ${worst.toExponential(2)}`);
  });
  it('Wilcoxon signed-rank: exact, all sign patterns (ties or zeros, n ≤ 13) and normal approximation', () => {
    const kinds = new Set<string>();
    for (const c of ref.wilcoxon) {
      const r = wilcoxonSignedRank(c.a, c.b, c.alternative as Alternative);
      const where = `n=${c.a.length} ${c.alternative} ${c.method}`;
      kinds.add(c.method);
      expect(r.method, where).toBe(c.method);
      expect(r.statistic, where).toBe(c.Rplus);
      expect(close(r.p, c.p), `${where}: ${r.p} vs ${c.p}`).toBe(true);
      track(r.p, c.p);
    }
    expect([...kinds].sort()).toEqual(['asymptotic', 'exact', 'permutation']);
  });
  it('signed-rank counts: 2^n patterns, symmetric, and the small table', () => {
    // n = 3: subsets of {1, 2, 3} by sum 0…6: {}, {1}, {2}, {3}{1,2}, {1,3}, {2,3}, {1,2,3}
    expect(signedRankCounts(3).map(Number)).toEqual([1, 1, 1, 2, 1, 1, 1]);
    const c = signedRankCounts(50);
    expect(c.reduce((s, x) => s + x, 0n)).toBe(2n ** 50n);
    for (let k = 0; k < c.length; k++) expect(c[k]).toBe(c[c.length - 1 - k]);
    expect(() => wilcoxonSignedRank([1, 2], [1, 2])).toThrow(/全都是 0/);
  });
  it('exact U counts: C(m+n, m) arrangements, symmetric, and the known small table', () => {
    // m = n = 3: counts of U = 0…9 are 1 1 2 3 3 3 3 2 1 1 (Mann & Whitney 1947)
    expect(mannWhitneyCounts(3, 3).map(Number)).toEqual([1, 1, 2, 3, 3, 3, 3, 2, 1, 1]);
    const c = mannWhitneyCounts(50, 50);
    expect(c.reduce((s, x) => s + x, 0n)).toBe(100891344545564193334812497256n); // C(100, 50)
    for (let u = 0; u < c.length; u++) expect(c[u]).toBe(c[c.length - 1 - u]);
  });
  it('rejects degenerate input', () => {
    expect(() => welchTest([1, 1], [1, 1])).toThrow(/方差为 0/);
    expect(() => welchTest([1], [1, 2])).toThrow(/至少要有 2/);
    expect(() => pairedTest([1, 2, 3], [1, 2])).toThrow(/个数要相同/);
    expect(() => welchTest([1, 2], [3, 4], 'both' as Alternative)).toThrow(/alternative/);
  });
});

describe('multiple-comparison adjustment', () => {
  it('worked by hand', () => {
    for (const k of ['holm', 'bh', 'bonferroni'] as const) {
      adjustP(ref.hand.p, k).forEach((x, i) => expect(Math.abs(x - ref.hand[k][i]), k).toBeLessThanOrEqual(1e-15));
    }
  });
  it('the generated sets (definitions computed independently in Python)', () => {
    for (const a of ref.adjust)
      for (const k of ['holm', 'bh', 'bonferroni'] as const) adjustP(a.p, k).forEach((x, i) => expect(Math.abs(x - a[k][i]), `${k} ${a.p}`).toBeLessThanOrEqual(1e-15));
    expect(adjustP([0.2, 0.01], 'none')).toEqual([0.2, 0.01]);
  });
});

describe('P value text', () => {
  it('exact P with two significant digits, P < 0.001 below 0.001', () => {
    expect(formatP(0.0034)).toBe('P = 0.0034');
    expect(formatP(0.003)).toBe('P = 0.003');
    expect(formatP(0.04449)).toBe('P = 0.044');
    expect(formatP(0.001)).toBe('P = 0.001');
    expect(formatP(0.00099)).toBe('P < 0.001');
    expect(formatP(0.39)).toBe('P = 0.39');
    expect(formatP(1)).toBe('P = 1');
  });
  it('stars at 0.05, 0.01, 0.001', () => {
    expect([0.05, 0.0499, 0.01, 0.0099, 0.001, 0.00099, 0.5].map(stars)).toEqual(['n.s.', '*', '*', '**', '**', '***', 'n.s.']);
  });
});

// ---- the diagram object -------------------------------------------------------------------------

const rows = [
  // group, subject, value (mg), position
  ['a', 's1', 10.1, 0.9], ['a', 's2', 11.4, 1.0], ['a', 's3', 9.2, 1.1], ['a', 's4', 10.8, 1.05],
  ['b', 's1', 13.5, 1.9], ['b', 's2', 14.9, 2.0], ['b', 's3', 12.7, 2.1], ['b', 's4', 15.8, 1.95],
  ['c', 's1', 11.0, 2.9], ['c', 's2', 12.6, 3.0], ['c', 's3', 10.3, 3.1], ['c', 's4', 19.5, 3.05],
] as const;
const raw = 'g,s,v,x\n' + rows.map((r) => r.join(',')).join('\n');
const BOX = [20, 10, 60, 50] as const;

function asset(sig: Partial<Parameters<typeof significance>[0]> = {}, yMax = '30 mg', extra: DiagramAsset['objects'] = {}): DiagramAsset {
  return diagram({
    size: { width: 90, height: 72, unit: 'mm' },
    style: { textSize: 7 },
    data: { t: csv(raw, { columns: { g: 'text', s: 'text', v: 'mg', x: '' }, source: 'test' }) },
    frames: { p: frame({ box: [...BOX], x: { range: [0.5, 3.5] }, y: { range: ['5 mg', yMax] } }) },
    objects: {
      box: boxplot({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b', 'c'], width: 0.5 }),
      dots: points({ frame: 'p', data: 't', x: 'x', y: 'v', size: 3 }),
      sig: significance({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a', 'b', 'c'], pairs: [['a', 'b'], ['b', 'c'], ['a', 'c']], adjust: 'holm', ...sig }),
      ax: axes({ frame: 'p', x: { categories: ['A', 'B', 'C'] }, y: { unit: 'mg', ticks: '5 mg' } }),
      ...extra,
    },
  });
}

async function build(a: DiagramAsset): Promise<Scene> {
  const c = compileDiagram(a);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildFigure(c);
}

/** The brackets of an object: every subpath of its line item, as page points. */
function brackets(scene: Scene, id = 'sig') {
  const items = scene.items.filter((i) => i.id === id && i.d && !i.text && !i.transform);
  expect(items).toHaveLength(1);
  return items[0].d!.split('M').filter(Boolean).map((s) => s.split('L').map((p) => p.trim().split(/\s+/).map(Number) as [number, number]));
}

describe('significance brackets', () => {
  it('P values of the example figure match scipy (Welch, Holm), and its caption names the method', async () => {
    const c = compileDiagram(statsFigure);
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const scene = buildFigure(c);
    expect(scene.errors).toEqual([]);
    const texts = scene.texts!.filter((t) => t.id === 'sig').map((t) => t.content);
    const want = ref.treatment.welch.holm.map(formatP);
    expect([...texts].sort()).toEqual([...want].sort());
    expect(scene.texts!.find((t) => t.id === 'method')!.content).toContain('双侧 Welch t 检验，Holm 校正');
    expect(scene.checks.filter((x) => !x.ok)).toEqual([]);
    expect(textCollisions(scene)).toEqual([]);
  });

  it('Mann–Whitney (exact) and Bonferroni on the example data match scipy', async () => {
    const a = { ...statsFigure, objects: { ...statsFigure.objects, sig: { ...(statsFigure.objects.sig as object), test: 'mannwhitney', adjust: 'bonferroni', show: 'p' } } } as unknown as DiagramAsset;
    const c = compileDiagram(a);
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const scene = buildFigure(c);
    const texts = scene.texts!.filter((t) => t.id === 'sig').map((t) => t.content).sort();
    expect(texts).toEqual(ref.treatment.mannwhitney.bonferroni.map(formatP).sort());
    expect(scene.texts!.find((t) => t.id === 'method')!.content).toContain('Mann–Whitney U 检验（精确分布），Bonferroni 校正');
  });

  it('geometry: ends at group centres, above the data, stacked without overlap, inside the box', async () => {
    const scene = await build(asset());
    expect(scene.errors).toEqual([]);
    const br = brackets(scene);
    expect(br).toHaveLength(3);
    const [L, T, W, H] = BOX;
    const yPage = (mg: number) => T + ((30 - mg) / (30 - 5)) * H;
    const xPage = (k: number) => L + ((k - 0.5) / 3) * W;
    const texts = scene.texts!.filter((t) => t.id === 'sig');
    expect(texts).toHaveLength(3);
    const R = (3 * 25.4) / 72 / 2; // marker radius
    for (const b of br) {
      expect(b).toHaveLength(4);
      const [t0, l0, l1, t1] = b;
      // ticks straight down from the line at both ends
      expect(t0[0]).toBe(l0[0]);
      expect(t1[0]).toBe(l1[0]);
      expect(l0[1]).toBe(l1[1]);
      expect(t0[1] - l0[1]).toBeCloseTo(1, 4);
      // at group centres
      const ks = [l0[0], l1[0]].map((x) => [1, 2, 3].find((k) => Math.abs(xPage(k) - x) < 1e-4));
      expect(ks.every(Boolean), `${l0[0]}, ${l1[0]}`).toBe(true);
      // above every value of the groups it spans (marker tops included), with the tick 0.6 mm clear
      const [k0, k1] = [Math.min(...(ks as number[])), Math.max(...(ks as number[]))];
      const highest = Math.min(...rows.filter((r) => r[3] > k0 - 0.5 && r[3] < k1 + 0.5).map((r) => yPage(r[2]) - R));
      expect(t0[1]).toBeLessThanOrEqual(highest - 0.6 + 1e-4);
      // inside the box
      for (const [x, y] of b) {
        expect(x).toBeGreaterThan(L);
        expect(x).toBeLessThan(L + W);
        expect(y).toBeGreaterThan(T);
        expect(y).toBeLessThan(T + H);
      }
    }
    for (const t of texts) {
      expect(t.box.y0).toBeGreaterThanOrEqual(T + 0.5 - 1e-9);
      expect(t.box.x0).toBeGreaterThan(L);
      expect(t.box.x1).toBeLessThan(L + W);
    }
    // the shortest spans lowest; a–c (spanning both) above a–b and b–c
    const level = (k0: number, k1: number) => br.find((b) => Math.abs(b[1][0] - xPage(k0)) < 1e-4 && Math.abs(b[2][0] - xPage(k1)) < 1e-4)![1][1];
    expect(level(1, 3)).toBeLessThan(Math.min(level(1, 2), level(2, 3)));
    // no bracket (line and ticks) or text overlaps another one
    const regions = [...br.map((b) => ({ x0: Math.min(b[0][0], b[3][0]), x1: Math.max(b[0][0], b[3][0]), y0: b[1][1], y1: b[0][1] })), ...texts.map((t) => t.box)];
    for (let i = 0; i < regions.length; i++)
      for (let j = i + 1; j < regions.length; j++) {
        const a = regions[i];
        const b = regions[j];
        const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        // a text sits above its own line, touching nothing: no region may overlap any other
        expect(overlap, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(false);
      }
    // c has an outlier at 19.5 mg: b–c rests on it, a–b on the b values
    expect(level(2, 3)).toBeLessThan(yPage(19.5) - R - 1.6 + 1e-4);
    expect(textCollisions(scene)).toEqual([]);
    // anchors at the middle of each line
    expect(scene.anchors['sig.p1'][0]).toBeCloseTo((xPage(1) + xPage(2)) / 2, 4);
  });

  it('measures what other objects draw: a label in the frame pushes the bracket up', async () => {
    const plain = brackets(await build(asset({ pairs: [['a', 'b']], adjust: undefined })))[0][1][1];
    const withLabel = brackets(await build(asset({ pairs: [['a', 'b']], adjust: undefined }, '30 mg', { note: label({ frame: 'p', at: [1.5, '20 mg'], text: 'note', anchor: 'middle' }) })));
    // the significance object is listed before `note`, so the label is not measured unless named in `above`
    expect(withLabel[0][1][1]).toBe(plain);
    const a = asset({ pairs: [['a', 'b']], adjust: undefined, above: ['box', 'dots', 'note'] }, '30 mg');
    a.objects = { note: label({ frame: 'p', at: [1.5, '20 mg'], text: 'note', anchor: 'middle' }), ...a.objects };
    const scene = await build(a);
    const note = scene.texts!.find((t) => t.id === 'note')!;
    expect(brackets(scene)[0][0][1]).toBeLessThanOrEqual(note.box.y0 - 0.6 + 1e-4);
  });

  it('stars', async () => {
    const scene = await build(asset({ show: 'stars' }));
    const texts = scene.texts!.filter((t) => t.id === 'sig').map((t) => t.content);
    expect(texts.every((t) => ['*', '**', '***', 'n.s.'].includes(t))).toBe(true);
  });

  it('no room: the message says which upper y limit fits, and that limit does', async () => {
    const c = compileDiagram(asset({}, '21 mg'));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const scene = buildFigure(c);
    expect(scene.errors).toHaveLength(1);
    const m = /需要把 y 的上限提高到 ([\d.]+) mg/.exec(scene.errors[0]);
    expect(m, scene.errors[0]).not.toBeNull();
    const fits = await build(asset({}, `${m![1]} mg`));
    expect(fits.errors).toEqual([]);
    // two significant digits, rounded up: one step lower does not fit
    const v = Number(m![1]);
    const step = Math.pow(10, Math.floor(Math.log10(v)) - 1);
    const c2 = compileDiagram(asset({}, `${Number((v - step).toPrecision(6))} mg`));
    await prepareDiagram(c2);
    expect(buildFigure(c2).errors[0]).toMatch(/放不下/);
  });

  it('paired t test pairs rows by a column', async () => {
    const scene = await build(asset({ test: 'paired', paired: 's', pairs: [['a', 'b']], adjust: undefined }));
    const a = rows.filter((r) => r[0] === 'a').map((r) => r[2] * 1e-6);
    const b = rows.filter((r) => r[0] === 'b').map((r) => r[2] * 1e-6);
    expect(scene.texts!.find((t) => t.id === 'sig')!.content).toBe(formatP(pairedTest(a, b).p));
  });

  it('Wilcoxon signed-rank pairs rows by a column; the caption says which distribution', async () => {
    const c = compileDiagram(asset({ test: 'wilcoxon', paired: 's', pairs: [['a', 'b']], adjust: undefined }, '30 mg', { cap: label({ at: ['5 mm', '70 mm'], text: '{sig:method} | {sig:method_zh}', anchor: 'start', size: 6 }) }));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    const scene = buildFigure(c);
    const a = rows.filter((r) => r[0] === 'a').map((r) => r[2] * 1e-6);
    const b = rows.filter((r) => r[0] === 'b').map((r) => r[2] * 1e-6);
    // every b is higher (by 3.4, 3.5, 3.5, 5.0 mg: a tie): R+ = 0, over all 16 sign patterns P = 2 · 1/16
    expect(wilcoxonSignedRank(a, b).p).toBe(0.125);
    // formatP: two significant digits (0.125 → 0.13)
    expect(scene.texts!.find((t) => t.id === 'sig')!.content).toBe('P = 0.13');
    // English by default (figures are in the journal's language), Chinese with method_zh
    expect(scene.texts!.find((t) => t.id === 'cap')!.content).toBe('two-sided Wilcoxon signed-rank test (exact over all sign patterns) | 双侧 Wilcoxon 符号秩检验（对全部符号组合精确计数）');
    expect(compileDiagram(asset({ test: 'wilcoxon', pairs: [['a', 'b']], adjust: undefined })).errors.join()).toMatch(/Wilcoxon 符号秩检验要写 paired/);
  });

  it('P values from a table: drawn as given, the method as written, every row accounted for', async () => {
    const pv = (body: string) => ({ pv: csv('g1,g2,p\n' + body, { columns: { g1: 'text', g2: 'text', p: '' }, source: 'R, lme4' }) });
    const withP = (body: string, sig: Partial<Parameters<typeof significance>[0]>, cap = false) => {
      const a = asset({ test: undefined, p: { data: 'pv', a: 'g1', b: 'g2', p: 'p' }, method: '线性混合模型（R lme4），Tukey 校正', adjust: 'none', ...sig }, '30 mg', cap ? { cap: label({ at: ['5 mm', '70 mm'], text: '{sig:method_zh}', anchor: 'start', size: 6 }) } : {});
      a.data = { ...a.data, ...pv(body) };
      return a;
    };
    const scene = await build(withP('b,a,0.012\nb,c,0.3\na,c,0.0004', {}, true));
    const texts = scene.texts!.filter((t) => t.id === 'sig').map((t) => t.content).sort();
    expect(texts).toEqual(['P < 0.001', 'P = 0.012', 'P = 0.3']);
    expect(scene.texts!.find((t) => t.id === 'cap')!.content).toBe('线性混合模型（R lme4），Tukey 校正');
    // Holm applied here to P values given raw: said after the method
    const holm = await build(withP('a,b,0.01\nb,c,0.04\na,c,0.03', { adjust: 'holm' }, true));
    expect(holm.texts!.filter((t) => t.id === 'sig').map((t) => t.content).sort()).toEqual(adjustP([0.01, 0.04, 0.03], 'holm').map(formatP).sort());
    expect(holm.texts!.find((t) => t.id === 'cap')!.content).toBe('线性混合模型（R lme4），Tukey 校正，Holm 校正');
    const errs = (body: string, sig: Partial<Parameters<typeof significance>[0]> = {}) => compileDiagram(withP(body, sig)).errors.join('\n');
    expect(errs('a,b,0.01\nb,c,0.04')).toMatch(/pairs\[2\]：P 值表里没有 a–c/);
    expect(errs('a,b,0.01\nb,c,0.04\na,c,0.03\nb,a,0.02')).toMatch(/a–b 有 2 行/);
    expect(errs('a,b,0.01\nb,c,0.04\na,c,0.03', { pairs: [['a', 'b'], ['b', 'c']] })).toMatch(/还有 a–c（第 3 行）/);
    expect(errs('a,b,1.2\nb,c,0.04\na,c,0.03')).toMatch(/1\.2 不在 0 到 1 之间/);
    expect(errs('a,b,0.01\nb,c,0.04\na,c,0.03', { method: undefined })).toMatch(/要写 method/);
    expect(errs('a,b,0.01\nb,c,0.04\na,c,0.03', { test: 'welch' })).toMatch(/test 不适用/);
    expect(compileDiagram(asset({ method: 'x' })).errors.join()).toMatch(/method 只在 P 值从表里读/);
  });

  it('box-plot outliers also drawn as points: suggested off, and outliers: false leaves them out', async () => {
    // 30 mg is beyond Q3 + 1.5 IQR of 10, 11, 12, 30 (Q1 10.75, Q3 16.5)
    const mini = (outliers?: boolean) =>
      diagram({
        size: { width: 90, height: 72, unit: 'mm' },
        data: { t: csv('g,v,x\na,10,1\na,11,1\na,12,1\na,30,1', { columns: { g: 'text', v: 'mg', x: '' }, source: 'test' }) },
        frames: { p: frame({ box: [10, 10, 60, 50], x: { range: [0.5, 1.5] }, y: { range: ['5 mg', '35 mg'] } }) },
        objects: { box: boxplot({ frame: 'p', data: 't', column: 'v', by: 'g', groups: ['a'], width: 0.5, outliers }), dots: points({ frame: 'p', data: 't', x: 'x', y: 'v' }) },
      });
    const c = compileDiagram(mini());
    expect(c.notes).toEqual(['箱线图 box 的 1 个离群点也在散点 dots 里画了，会出现两次：给箱线图写 outliers: false']);
    await prepareDiagram(c);
    // box, whiskers, medians and the outlier circle
    expect(buildFigure(c).items.filter((i) => i.id === 'box')).toHaveLength(4);
    const off = compileDiagram(mini(false));
    expect(off.notes).toEqual([]);
    await prepareDiagram(off);
    expect(buildFigure(off).items.filter((i) => i.id === 'box')).toHaveLength(3);
    // the whiskers do not reach 30 mg: the top one stops at the box edge, Q3 = 16.5 mg (no value between)
    const lines = buildFigure(off).items.filter((i) => i.id === 'box')[1].d!;
    const ys = [...lines.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
    const page = (mg: number) => 10 + ((35 - mg) / 30) * 50;
    expect(Math.min(...ys)).toBeCloseTo(page(16.5), 3); // path data has 4 decimals
  });

  it('errors: unknown groups and pairs, missing adjustment, pairing', () => {
    const errs = (sig: Partial<Parameters<typeof significance>[0]>) => compileDiagram(asset(sig)).errors.join('\n');
    expect(errs({ pairs: [['a', 'x']] })).toMatch(/pairs\[0\].*没有组 x/);
    expect(errs({ groups: ['a', 'b'] })).toMatch(/还有组 c/);
    expect(errs({ groups: ['a', 'b', 'c', 'd'] })).toMatch(/没有组 d/);
    expect(errs({ adjust: undefined })).toMatch(/有 3 对比较，要写多重比较校正/);
    expect(errs({ pairs: [['a', 'a']], adjust: undefined })).toMatch(/和自己比较/);
    expect(errs({ pairs: [['a', 'b'], ['b', 'a']] })).toMatch(/比较了两次/);
    expect(errs({ test: 'paired', pairs: [['a', 'b']] })).toMatch(/配对 t 检验要写 paired/);
    expect(errs({ paired: 's' })).toMatch(/只用于 test: 'paired' 或 'wilcoxon'/);
    expect(errs({ column: 'g' })).toMatch(/文字列/);
    expect(errs({ test: 'anova' as never })).toMatch(/test 写/);
    expect(compileDiagram(asset({ pairs: [['a', 'b']], adjust: undefined }, '30 mg', { cap: label({ at: ['5 mm', '70 mm'], text: '{sig:nope}' }) })).errors).toEqual([]);
  });

  it('a wrong placeholder name is reported when drawn', async () => {
    const c = compileDiagram(asset({ pairs: [['a', 'b']], adjust: undefined }, '30 mg', { cap: label({ at: ['5 mm', '68 mm'], text: '{sig:nope}' }) }));
    await prepareDiagram(c);
    expect(buildFigure(c).errors.join('\n')).toMatch(/\{sig:method\}/);
  });
});

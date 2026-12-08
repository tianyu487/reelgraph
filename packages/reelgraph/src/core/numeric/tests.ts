/**
 * Two-sample significance tests and multiple-comparison adjustments, written out (no library) like
 * stats.ts and tested against scipy / exact integer counts (tests/numeric/significance.py →
 * significance.json, compared in tests/significance.test.ts).
 *
 * - welchTest(a, b), studentTest(a, b), pairedTest(a, b): t statistics as scipy.stats.ttest_ind
 *   (equal_var false / true) and ttest_rel, P from Student's t with the regularized incomplete beta.
 * - mannWhitney(a, b): U of the first sample (scipy's `statistic`). Exact null distribution when both
 *   samples have at most 50 values and there are no ties (counts in exact integer arithmetic);
 *   otherwise the normal approximation with tie and continuity corrections, as
 *   scipy.stats.mannwhitneyu(method='asymptotic', use_continuity=True).
 * - wilcoxonSignedRank(a, b): R⁺, the sum of the ranks of |a[i] − b[i]| where a[i] > b[i], zero differences
 *   dropped (Wilcoxon's rule), as scipy.stats.wilcoxon(a, b) with its defaults: exact distribution when
 *   n ≤ 50 with no ties and no zero differences; with ties or zeros and n ≤ 13 the exact conditional
 *   distribution over all 2ⁿ sign patterns (scipy's permutation test, deterministic there); otherwise the
 *   normal approximation with the tie correction and no continuity correction.
 * - adjustP(ps, 'bonferroni' | 'holm' | 'bh' | 'none'): adjusted P values in the input order, as
 *   statsmodels' multipletests (Holm: step-down maxima; BH: step-up minima), capped at 1.
 *
 * `alternative`: 'two-sided' (default), 'less' (mean/location of a below b), 'greater'.
 */
import { betainc, normalCdf } from './stats';

export class TestError extends Error {}

export type Alternative = 'two-sided' | 'less' | 'greater';

export interface TestResult {
  /** t, or U of the first sample. */
  statistic: number;
  /** Degrees of freedom of t tests (Welch's may be fractional). */
  df?: number;
  p: number;
  /** Rank tests: exact distribution, exact over all sign patterns (ties or zeros), or normal approximation. */
  method?: 'exact' | 'permutation' | 'asymptotic';
  /** Mann–Whitney asymptotic: the z value. */
  z?: number;
}

const mean = (x: readonly number[]) => {
  let s = 0;
  for (const v of x) s += v;
  return s / x.length;
};
/** Sample variance (n − 1), two passes. */
const variance = (x: readonly number[], m = mean(x)) => {
  let s = 0;
  for (const v of x) s += (v - m) * (v - m);
  return s / (x.length - 1);
};

const finite = (x: readonly number[], name: string, min: number) => {
  if (!Array.isArray(x) || x.length < min) throw new TestError(`${name} 至少要有 ${min} 个值（这里有 ${x?.length ?? 0} 个）`);
  if (x.some((v) => !Number.isFinite(v))) throw new TestError(`${name} 里有不是有限数的值`);
};

/** P(T ≥ t) for Student's t with ν degrees of freedom, without cancellation in the upper tail. */
export function studentSf(t: number, nu: number): number {
  if (!(nu > 0)) throw new TestError(`t 分布的自由度要大于 0（这里是 ${nu}）`);
  if (t === 0) return 0.5;
  if (!Number.isFinite(t)) return t > 0 ? 0 : 1;
  const tail = 0.5 * betainc(nu / 2, 0.5, nu / (nu + t * t), (t * t) / (nu + t * t));
  return t > 0 ? tail : 1 - tail;
}

/** P(Z ≥ z), standard normal. */
export const normalSf = (z: number) => normalCdf(-z);

const tP = (t: number, df: number, alternative: Alternative) => {
  if (alternative === 'less') return studentSf(-t, df);
  if (alternative === 'greater') return studentSf(t, df);
  return Math.min(1, 2 * studentSf(Math.abs(t), df));
};

const checkAlt = (alternative: Alternative) => {
  if (alternative !== 'two-sided' && alternative !== 'less' && alternative !== 'greater') {
    throw new TestError(`alternative 写 'two-sided'、'less' 或 'greater'（这里是 ${JSON.stringify(alternative)}）`);
  }
};

/** Welch's unequal-variance t test (scipy.stats.ttest_ind(a, b, equal_var=False)). */
export function welchTest(a: readonly number[], b: readonly number[], alternative: Alternative = 'two-sided'): TestResult {
  checkAlt(alternative);
  finite(a, '第一组', 2);
  finite(b, '第二组', 2);
  const ma = mean(a);
  const mb = mean(b);
  const va = variance(a, ma) / a.length;
  const vb = variance(b, mb) / b.length;
  const se2 = va + vb;
  if (!(se2 > 0)) throw new TestError('两组的值都完全相同（方差为 0），t 检验没有意义');
  const t = (ma - mb) / Math.sqrt(se2);
  const df = (se2 * se2) / ((va * va) / (a.length - 1) + (vb * vb) / (b.length - 1));
  return { statistic: t, df, p: tP(t, df, alternative) };
}

/** Student's equal-variance t test (scipy.stats.ttest_ind(a, b)). */
export function studentTest(a: readonly number[], b: readonly number[], alternative: Alternative = 'two-sided'): TestResult {
  checkAlt(alternative);
  finite(a, '第一组', 2);
  finite(b, '第二组', 2);
  const na = a.length;
  const nb = b.length;
  const ma = mean(a);
  const mb = mean(b);
  const df = na + nb - 2;
  const sp2 = ((na - 1) * variance(a, ma) + (nb - 1) * variance(b, mb)) / df;
  if (!(sp2 > 0)) throw new TestError('两组的值都完全相同（方差为 0），t 检验没有意义');
  const t = (ma - mb) / Math.sqrt(sp2 * (1 / na + 1 / nb));
  return { statistic: t, df, p: tP(t, df, alternative) };
}

/** Paired t test on a[i] − b[i] (scipy.stats.ttest_rel(a, b)). */
export function pairedTest(a: readonly number[], b: readonly number[], alternative: Alternative = 'two-sided'): TestResult {
  checkAlt(alternative);
  finite(a, '第一组', 2);
  finite(b, '第二组', 2);
  if (a.length !== b.length) throw new TestError(`配对检验两组的个数要相同（这里是 ${a.length} 和 ${b.length}）`);
  const d = a.map((x, i) => x - b[i]);
  const md = mean(d);
  const v = variance(d, md);
  if (!(v > 0)) throw new TestError('配对差值全都相同（方差为 0），配对 t 检验没有意义');
  const t = md / Math.sqrt(v / d.length);
  const df = d.length - 1;
  return { statistic: t, df, p: tP(t, df, alternative) };
}

/** Average ranks (1-based) of the pooled values, and the sizes of the groups of ties. */
function ranks(x: readonly number[]): { r: number[]; ties: number[] } {
  const idx = x.map((_, i) => i).sort((i, j) => x[i] - x[j]);
  const r = new Array<number>(x.length);
  const ties: number[] = [];
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && x[idx[j + 1]] === x[idx[i]]) j++;
    const avg = (i + j + 2) / 2;
    for (let k = i; k <= j; k++) r[idx[k]] = avg;
    if (j > i) ties.push(j - i + 1);
    i = j + 1;
  }
  return { r, ties };
}

/** a / b for big integers as the nearest double (also when the result is tiny). */
function ratio(a: bigint, b: bigint): number {
  if (a === 0n) return 0;
  const bits = (v: bigint) => v.toString(2).length;
  const shift = bits(b) - bits(a) + 64;
  const q = shift >= 0 ? (a << BigInt(shift)) / b : a / (b << BigInt(-shift));
  return Number(q) * Math.pow(2, -shift);
}

/**
 * Counts of the Mann–Whitney U statistic over all C(m+n, m) arrangements: the coefficients of the
 * Gaussian binomial [m+n choose m]_q = ∏_{i=1..m} (1 − q^{n+i}) / (1 − q^i), in exact integers.
 */
export function mannWhitneyCounts(m: number, n: number): bigint[] {
  const N = m * n;
  let c: bigint[] = new Array<bigint>(N + 1).fill(0n);
  c[0] = 1n;
  for (let i = 1; i <= m; i++) {
    // multiply by (1 − q^{n+i}) (from the top down, in place), then divide by (1 − q^i): running sum with stride i
    const k = n + i;
    for (let u = N; u >= k; u--) c[u] -= c[u - k];
    for (let u = i; u <= N; u++) c[u] += c[u - i];
  }
  return c;
}

/** Exact P(U ≥ u) for samples of sizes m and n without ties. */
function exactSf(u: number, m: number, n: number): number {
  const c = mannWhitneyCounts(Math.min(m, n), Math.max(m, n));
  let tail = 0n;
  let total = 0n;
  for (let k = 0; k < c.length; k++) {
    total += c[k];
    if (k >= u) tail += c[k];
  }
  return ratio(tail, total);
}

/** Largest sample size for the exact Mann–Whitney distribution. */
export const MWU_EXACT_MAX = 50;

/**
 * Mann–Whitney U test (Wilcoxon rank-sum). `statistic` is U of `a`; `method` 'auto' (default) is exact
 * when both samples have ≤ 50 values and no value is tied, else the normal approximation.
 */
export function mannWhitney(a: readonly number[], b: readonly number[], alternative: Alternative = 'two-sided', method: 'auto' | 'exact' | 'asymptotic' = 'auto'): TestResult {
  checkAlt(alternative);
  finite(a, '第一组', 1);
  finite(b, '第二组', 1);
  const n1 = a.length;
  const n2 = b.length;
  const { r, ties } = ranks([...a, ...b]);
  let R1 = 0;
  for (let i = 0; i < n1; i++) R1 += r[i];
  const U1 = R1 - (n1 * (n1 + 1)) / 2;
  const U2 = n1 * n2 - U1;
  const exact = method === 'exact' || (method === 'auto' && !ties.length && n1 <= MWU_EXACT_MAX && n2 <= MWU_EXACT_MAX);
  if (exact && ties.length) throw new TestError('有并列的值，不能用精确分布（请用正态近似）');
  // the statistic whose upper tail is the P value
  const U = alternative === 'greater' ? U1 : alternative === 'less' ? U2 : Math.max(U1, U2);
  const f = alternative === 'two-sided' ? 2 : 1;
  if (exact) {
    return { statistic: U1, p: Math.min(1, f * exactSf(U, n1, n2)), method: 'exact' };
  }
  const N = n1 + n2;
  const tieTerm = ties.reduce((s, t) => s + (t * t * t - t), 0);
  const s = Math.sqrt(((n1 * n2) / 12) * (N + 1 - tieTerm / (N * (N - 1))));
  if (!(s > 0)) throw new TestError('所有的值都相同，秩和检验没有意义');
  const z = (U - (n1 * n2) / 2 - 0.5) / s;
  return { statistic: U1, p: Math.min(1, f * normalSf(z)), method: 'asymptotic', z };
}

/**
 * Counts of the signed-rank statistic for n untied, non-zero differences: c[k] = number of subsets of
 * {1, …, n} summing to k (exact integers).
 */
export function signedRankCounts(n: number): bigint[] {
  const N = (n * (n + 1)) / 2;
  const c = new Array<bigint>(N + 1).fill(0n);
  c[0] = 1n;
  for (let i = 1; i <= n; i++) for (let k = (i * (i + 1)) / 2; k >= i; k--) c[k] += c[k - i];
  return c;
}

/** Largest number of pairs for the exact signed-rank distribution (scipy's 'auto'). */
export const WILCOXON_EXACT_MAX = 50;
/** Largest number of pairs, with ties or zeros, for the enumeration of all sign patterns. */
export const WILCOXON_PERMUTATION_MAX = 13;

/**
 * Wilcoxon signed-rank test on the pairs (a[i], b[i]). `statistic` is R⁺. 'less' / 'greater': a tends
 * to lie below / above b.
 */
export function wilcoxonSignedRank(a: readonly number[], b: readonly number[], alternative: Alternative = 'two-sided'): TestResult {
  checkAlt(alternative);
  finite(a, '第一组', 1);
  finite(b, '第二组', 1);
  if (a.length !== b.length) throw new TestError(`配对检验两组的个数要相同（这里是 ${a.length} 和 ${b.length}）`);
  const n = a.length;
  const d = a.map((x, i) => x - b[i]).filter((x) => x !== 0);
  const zeros = n - d.length;
  const m = d.length;
  if (!m) throw new TestError('配对差值全都是 0，符号秩检验没有意义');
  const { r, ties } = ranks(d.map(Math.abs));
  let rPlus = 0;
  for (let i = 0; i < m; i++) if (d[i] > 0) rPlus += r[i];
  const f = alternative === 'two-sided' ? 2 : 1;
  if (n <= WILCOXON_EXACT_MAX && !ties.length && !zeros) {
    // R⁺ is an integer here; P(T ≥ R⁺) and P(T ≤ R⁺) from the counts
    const c = signedRankCounts(m);
    let ge = 0n;
    let le = 0n;
    let total = 0n;
    for (let k = 0; k < c.length; k++) {
      total += c[k];
      if (k >= rPlus) ge += c[k];
      if (k <= rPlus) le += c[k];
    }
    const pg = ratio(ge, total);
    const pl = ratio(le, total);
    const p = alternative === 'greater' ? pg : alternative === 'less' ? pl : Math.min(1, 2 * Math.min(pg, pl));
    return { statistic: rPlus, p, method: 'exact' };
  }
  if (n <= WILCOXON_PERMUTATION_MAX) {
    // every assignment of signs to the m (average) ranks is equally likely under H0: count them all.
    // Ranks are multiples of 1/2, so sums are compared exactly in units of 1/2.
    const r2 = r.map((x) => Math.round(2 * x));
    const t2 = Math.round(2 * rPlus);
    let ge = 0;
    let le = 0;
    const total = 2 ** m;
    for (let mask = 0; mask < total; mask++) {
      let s = 0;
      for (let i = 0; i < m; i++) if (mask & (1 << i)) s += r2[i];
      if (s >= t2) ge++;
      if (s <= t2) le++;
    }
    const pg = ge / total;
    const pl = le / total;
    const p = alternative === 'greater' ? pg : alternative === 'less' ? pl : Math.min(1, 2 * Math.min(pg, pl));
    return { statistic: rPlus, p, method: 'permutation' };
  }
  const tieTerm = ties.reduce((s, t) => s + (t * t * t - t), 0);
  const se = Math.sqrt((m * (m + 1) * (2 * m + 1) - tieTerm / 2) / 24);
  const z = (rPlus - (m * (m + 1)) / 4) / se;
  const p = alternative === 'greater' ? normalSf(z) : alternative === 'less' ? normalSf(-z) : Math.min(1, f * normalSf(Math.abs(z)));
  return { statistic: rPlus, p, method: 'asymptotic', z };
}

export type Adjust = 'none' | 'bonferroni' | 'holm' | 'bh';

/** Adjusted P values, in the order given. */
export function adjustP(ps: readonly number[], how: Adjust): number[] {
  if (ps.some((p) => !(p >= 0 && p <= 1))) throw new TestError('P 值要在 0 到 1 之间');
  const m = ps.length;
  if (how === 'none') return [...ps];
  if (how === 'bonferroni') return ps.map((p) => Math.min(1, p * m));
  const order = ps.map((_, i) => i).sort((i, j) => ps[i] - ps[j]);
  const out = new Array<number>(m);
  if (how === 'holm') {
    let run = 0;
    order.forEach((i, k) => {
      run = Math.max(run, (m - k) * ps[i]);
      out[i] = Math.min(1, run);
    });
    return out;
  }
  if (how === 'bh') {
    let run = Infinity;
    for (let k = m - 1; k >= 0; k--) {
      const i = order[k];
      run = Math.min(run, (ps[i] * m) / (k + 1));
      out[i] = Math.min(1, run);
    }
    return out;
  }
  throw new TestError(`adjust 写 'holm'、'bonferroni'、'bh' 或 'none'（这里是 ${JSON.stringify(how)}）`);
}

export type TestName = 'welch' | 'student' | 'paired' | 'mannwhitney' | 'wilcoxon';

export function runTest(test: TestName, a: readonly number[], b: readonly number[], alternative: Alternative = 'two-sided'): TestResult {
  switch (test) {
    case 'welch':
      return welchTest(a, b, alternative);
    case 'student':
      return studentTest(a, b, alternative);
    case 'paired':
      return pairedTest(a, b, alternative);
    case 'mannwhitney':
      return mannWhitney(a, b, alternative);
    case 'wilcoxon':
      return wilcoxonSignedRank(a, b, alternative);
    default:
      throw new TestError(`test 写 'welch'、'student'、'paired'、'mannwhitney' 或 'wilcoxon'（这里是 ${JSON.stringify(test)}）`);
  }
}

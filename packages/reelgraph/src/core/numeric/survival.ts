/**
 * Survival analysis: the Kaplan–Meier product-limit estimate and the log-rank test (k groups), with the
 * regularized incomplete gamma function for the χ² tail. Checked against scipy (stats.ecdf on censored
 * data, stats.logrank) and mpmath (gammainc) in tests/numeric-survival.test.ts.
 */
import { lgamma } from './stats';

export class SurvivalError extends Error {}

/**
 * The regularized upper incomplete gamma function Q(a, x) = Γ(a, x) / Γ(a), for a > 0, x ≥ 0: the series
 * for P = 1 − Q when x < a + 1, else Lentz's continued fraction for Q (Numerical Recipes 6.2), to ~1e-15.
 */
export function gammaQ(a: number, x: number): number {
  if (!(a > 0) || !(x >= 0)) throw new SurvivalError(`gammaQ 需要 a > 0、x ≥ 0（这里 a = ${a}，x = ${x}）`);
  if (x === 0) return 1;
  const lead = a * Math.log(x) - x - lgamma(a);
  if (x < a + 1) {
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 10000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-17) break;
    }
    return 1 - sum * Math.exp(lead);
  }
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 10000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-17) break;
  }
  return Math.exp(lead) * h;
}

/** P(X ≥ x) for χ² with `df` degrees of freedom. */
export function chi2Sf(x: number, df: number): number {
  return gammaQ(df / 2, x / 2);
}

export interface KaplanMeier {
  /** Distinct event times, increasing, and the estimate S just after each. */
  times: number[];
  survival: number[];
  /** Censored times (each row), with S at that time. */
  censored: { t: number; s: number }[];
  /** Rows; events. */
  n: number;
  events: number;
}

/**
 * Kaplan–Meier: S(t) = ∏ over event times tⱼ ≤ t of (1 − dⱼ / nⱼ), nⱼ the rows with time ≥ tⱼ (a row censored
 * at tⱼ is still at risk then). `event[i]` is 1 for an event, 0 for censored.
 */
export function kaplanMeier(time: readonly number[], event: readonly number[]): KaplanMeier {
  if (time.length !== event.length || !time.length) throw new SurvivalError('时间和事件的行数要相同，且至少一行');
  time.forEach((t, i) => {
    if (!(Number.isFinite(t) && t >= 0)) throw new SurvivalError(`第 ${i + 1} 个时间不是非负数`);
    if (event[i] !== 0 && event[i] !== 1) throw new SurvivalError(`第 ${i + 1} 个事件标记不是 0 或 1`);
  });
  const order = time.map((_, i) => i).sort((a, b) => time[a] - time[b]);
  const times: number[] = [];
  const survival: number[] = [];
  const censored: { t: number; s: number }[] = [];
  let s = 1;
  let atRisk = time.length;
  for (let k = 0; k < order.length; ) {
    const t = time[order[k]];
    let d = 0;
    let c = 0;
    while (k < order.length && time[order[k]] === t) {
      if (event[order[k]] === 1) d++;
      else c++;
      k++;
    }
    if (d > 0) {
      s *= 1 - d / atRisk;
      times.push(t);
      survival.push(s);
    }
    for (let j = 0; j < c; j++) censored.push({ t, s });
    atRisk -= d + c;
  }
  return { times, survival, censored, n: time.length, events: event.reduce((a, b) => a + b, 0) };
}

/**
 * The log-rank test of k groups: at each event time, observed minus expected events per group and their
 * hypergeometric covariance; χ² = (O − E)ᵀ V⁻¹ (O − E) over the first k − 1 groups, df = k − 1.
 */
export function logRank(groups: readonly { time: readonly number[]; event: readonly number[] }[]): { chi2: number; df: number; p: number } {
  const k = groups.length;
  if (k < 2) throw new SurvivalError('log-rank 检验至少要两组');
  const all = groups.flatMap((g, gi) => g.time.map((t, i) => ({ t, e: g.event[i], g: gi })));
  const eventTimes = [...new Set(all.filter((r) => r.e === 1).map((r) => r.t))].sort((a, b) => a - b);
  const m = k - 1;
  const OE = new Array(m).fill(0);
  const V = [...Array(m)].map(() => new Array(m).fill(0));
  for (const t of eventTimes) {
    const n = groups.map((g) => g.time.filter((x) => x >= t).length);
    const d = groups.map((g) => g.time.filter((x, i) => x === t && g.event[i] === 1).length);
    const N = n.reduce((a, b) => a + b, 0);
    const D = d.reduce((a, b) => a + b, 0);
    if (N < 2) {
      for (let i = 0; i < m; i++) OE[i] += d[i] - (D * n[i]) / N;
      continue;
    }
    const f = (D * (N - D)) / (N * N * (N - 1));
    for (let i = 0; i < m; i++) {
      OE[i] += d[i] - (D * n[i]) / N;
      for (let j = 0; j < m; j++) V[i][j] += f * n[i] * ((i === j ? N : 0) - n[j]);
    }
  }
  // solve V x = OE (Gaussian elimination with partial pivoting); χ² = OEᵀ x
  const A = V.map((row, i) => [...row, OE[i]]);
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (!(Math.abs(A[p][c]) > 1e-300)) throw new SurvivalError('log-rank：方差矩阵奇异（有一组没有任何人处在风险中）');
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const q = A[r][c] / A[c][c];
      for (let j = c; j <= m; j++) A[r][j] -= q * A[c][j];
    }
  }
  const x = A.map((row, i) => row[m] / row[i]);
  const chi2 = OE.reduce((s, v, i) => s + v * x[i], 0);
  return { chi2, df: m, p: chi2Sf(chi2, m) };
}

/**
 * Integrals.
 *
 * - `integrate(f, a, b)`: a function, by globally adaptive Gauss–Kronrod 7–15
 *   quadrature (the QUADPACK QAG scheme: bisect the interval with the largest error
 *   estimate until the sum of the estimates meets the tolerance). Returns the value
 *   and an error estimate; refuses rather than returns a number it cannot vouch for.
 * - `integrateTabulated(x, y)`: tabulated data joined by straight lines, integrated
 *   exactly (the trapezoid rule is exact for the piecewise-linear curve).
 * - `integrateTabulatedProduct(xa, ya, xb, yb)`: ∫ f·g of two tabulated curves on their
 *   own grids (e.g. ΔEQE(λ) × photon flux(λ)), exact for the two piecewise-linear curves.
 *
 * Units are the caller's concern: values are plain numbers (the caller passes SI).
 * Sums are compensated (Neumaier), so long tables lose no digits to rounding.
 */

export class QuadError extends Error {}

/** Gauss–Kronrod 7–15 nodes on [−1, 1] (QUADPACK qk15), from the outermost in; xgk[7] = 0. */
const XGK = [
  0.991455371120812639206854697526329, 0.949107912342758524526189684047851, 0.864864423359769072789712788640926,
  0.741531185599394439863864773280788, 0.586087235467691130294144845693013, 0.405845151377397166906606412076961,
  0.207784955007898467600689403773245, 0,
];
/** Kronrod weights of XGK. */
const WGK = [
  0.02293532201052922496373200805897, 0.063092092629978553290700663189204, 0.104790010322250183839876322541518,
  0.140653259715525918745189590510238, 0.16900472663926790282658342659855, 0.190350578064785409913256402421014,
  0.204432940075298892414161999234649, 0.209482141084727828012999174891714,
];
/** Gauss 7-point weights of XGK[1], XGK[3], XGK[5], XGK[7]. */
const WG = [0.129484966168869693270611432679082, 0.27970539148927666790146777142378, 0.381830050505118944950369775488975, 0.417959183673469387755102040816327];

const EPS = Number.EPSILON;

/** Neumaier-compensated sum. */
export function sum(values: Iterable<number>): number {
  let s = 0;
  let c = 0;
  for (const v of values) {
    const t = s + v;
    c += Math.abs(s) >= Math.abs(v) ? s - t + v : v - t + s;
    s = t;
  }
  return s + c;
}

const fmt = (x: number) => String(Number(x.toPrecision(6)));

export interface RuleResult {
  /** The 15-point Kronrod value. */
  value: number;
  /** QUADPACK's error estimate for it. */
  error: number;
  /** ∫|f| by the same rule (for the rounding limit). */
  abs: number;
}

/**
 * One Gauss–Kronrod 7–15 rule on [a, b]. The error estimate is QUADPACK's:
 * |K15 − G7| scaled by (200·|K15 − G7| / I_asc)^1.5 against I_asc = ∫|f − mean|,
 * and never below 50·ε·∫|f| (rounding).
 */
export function gaussKronrod15(f: (x: number) => number, a: number, b: number): RuleResult {
  const c = 0.5 * (a + b);
  const h = 0.5 * (b - a);
  const fv = new Float64Array(15); // fv[0..6]: c − h·x, fv[7]: centre, fv[8..14]: c + h·x
  const at = (x: number) => {
    const y = f(x);
    if (!Number.isFinite(y)) throw new QuadError(`被积函数在 x = ${fmt(x)} 处的值是 ${y}，不是有限数：积分无法计算（端点奇异时把积分区间避开该点，或换元）`);
    return y;
  };
  for (let j = 0; j < 7; j++) {
    fv[j] = at(c - h * XGK[j]);
    fv[14 - j] = at(c + h * XGK[j]);
  }
  fv[7] = at(c);
  let k = WGK[7] * fv[7];
  let g = WG[3] * fv[7];
  let kabs = Math.abs(k);
  for (let j = 0; j < 7; j++) {
    const pair = fv[j] + fv[14 - j];
    k += WGK[j] * pair;
    kabs += WGK[j] * (Math.abs(fv[j]) + Math.abs(fv[14 - j]));
    if (j % 2 === 1) g += WG[(j - 1) / 2] * pair;
  }
  const mean = 0.5 * k;
  let asc = WGK[7] * Math.abs(fv[7] - mean);
  for (let j = 0; j < 7; j++) asc += WGK[j] * (Math.abs(fv[j] - mean) + Math.abs(fv[14 - j] - mean));
  const ah = Math.abs(h);
  const value = k * h;
  const abs = kabs * ah;
  asc *= ah;
  let error = Math.abs((k - g) * h);
  if (asc !== 0 && error !== 0) error = asc * Math.min(1, (200 * error / asc) ** 1.5);
  const floor = 50 * EPS * abs;
  if (error < floor) error = floor;
  return { value, error, abs };
}

export interface QuadOptions {
  /** Absolute tolerance (default 0). */
  epsabs?: number;
  /** Relative tolerance (default 1e-12). */
  epsrel?: number;
  /** Most subintervals before giving up (default 2000). */
  maxIntervals?: number;
}

export interface QuadResult {
  value: number;
  /** Estimated absolute error (an upper estimate, QUADPACK style). */
  error: number;
  /** Function evaluations. */
  evaluations: number;
  intervals: number;
}

/**
 * ∫ₐᵇ f(x) dx by adaptive Gauss–Kronrod 7–15.
 *
 * Converged when the summed error estimate ≤ max(epsabs, epsrel·|I|), or when it is
 * down to the rounding limit (100·ε·∫|f|; an integral that cancels to ≈ 0 cannot
 * be known relative to itself). Throws QuadError when
 * - a or b is not finite (infinite ranges are not supported: transform first),
 * - f returns NaN or ±∞ anywhere it is sampled (nodes never include a or b, so an
 *   integrable endpoint singularity such as 1/√x is fine),
 * - the tolerance is not met within maxIntervals (divergent or too singular), or the
 *   bisection closes in on a point where f overflows (∫₀¹ 1/x; also x^−0.99, integrable
 *   but too singular for this rule), or an interval becomes too short to split in
 *   floating point; the message gives the estimate reached and where the trouble is.
 * a > b gives −∫ᵇₐ; a = b gives 0.
 */
export function integrate(f: (x: number) => number, a: number, b: number, options: QuadOptions = {}): QuadResult {
  const epsabs = options.epsabs ?? 0;
  const epsrel = options.epsrel ?? 1e-12;
  const maxIntervals = options.maxIntervals ?? 2000;
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new QuadError(`积分上下限必须是有限数（这里是 ${a} 到 ${b}）；无穷区间请先换元`);
  if (!(epsabs >= 0) || !(epsrel >= 0) || (epsabs === 0 && epsrel === 0)) throw new QuadError('积分容差要非负，且 epsabs、epsrel 不能都为 0');
  if (epsabs === 0 && epsrel < 50 * EPS) throw new QuadError(`相对容差 ${epsrel} 小于双精度能达到的 ${fmt(50 * EPS)}`);
  if (a === b) return { value: 0, error: 0, evaluations: 0, intervals: 0 };
  if (a > b) {
    const r = integrate(f, b, a, options);
    return { ...r, value: -r.value };
  }
  type Piece = { a: number; b: number } & RuleResult;
  const first = gaussKronrod15(f, a, b);
  const pieces: Piece[] = [{ a, b, ...first }];
  let evaluations = 15;
  for (;;) {
    const value = sum(pieces.map((p) => p.value));
    const error = sum(pieces.map((p) => p.error));
    const absTotal = sum(pieces.map((p) => p.abs));
    if (error <= Math.max(epsabs, epsrel * Math.abs(value), 100 * EPS * absTotal)) return { value, error, evaluations, intervals: pieces.length };
    let worst = 0;
    for (let i = 1; i < pieces.length; i++) if (pieces[i].error > pieces[worst].error) worst = i;
    const p = pieces[worst];
    const where = `[${fmt(p.a)}, ${fmt(p.b)}]`;
    const reached = `已算到 ${fmt(value)}，误差估计 ${fmt(error)}`;
    if (pieces.length >= maxIntervals) {
      throw new QuadError(`积分在 ${maxIntervals} 个子区间内未达到精度（${reached}），误差集中在 ${where}：被积函数可能发散、在该处奇异或剧烈振荡`);
    }
    const m = 0.5 * (p.a + p.b);
    if (!(m > p.a && m < p.b) || p.b - p.a <= 4 * EPS * Math.max(Math.abs(p.a), Math.abs(p.b))) {
      throw new QuadError(`积分无法达到精度（${reached}）：子区间 ${where} 已短到双精度无法再分，被积函数在该处可能不连续或奇异`);
    }
    let left: RuleResult;
    let right: RuleResult;
    try {
      left = gaussKronrod15(f, p.a, m);
      right = gaussKronrod15(f, m, p.b);
    } catch (err) {
      // bisection homing in on a point until f overflows there: a singularity, not a bad sample
      if (err instanceof QuadError && p.b - p.a < EPS * (b - a)) {
        throw new QuadError(`积分不收敛（${reached}）：误差集中在宽度仅 ${fmt(p.b - p.a)} 的子区间 ${where}，被积函数在该处发散（不可积）或奇异性太强，无法给出可靠的值`);
      }
      throw err;
    }
    evaluations += 30;
    pieces.splice(worst, 1, { a: p.a, b: m, ...left }, { a: m, b: p.b, ...right });
  }
}

function checkTable(x: ArrayLike<number>, y: ArrayLike<number>, what: string) {
  if (x.length !== y.length) throw new QuadError(`${what}：x 有 ${x.length} 个值，y 有 ${y.length} 个，个数要相同`);
  if (x.length < 2) throw new QuadError(`${what}：至少要两个点才能积分`);
  for (let i = 0; i < x.length; i++) {
    if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) throw new QuadError(`${what}：第 ${i + 1} 个点 (${x[i]}, ${y[i]}) 不是有限数`);
    if (i > 0 && !(x[i] > x[i - 1])) throw new QuadError(`${what}：x 必须严格递增，第 ${i} 和第 ${i + 1} 个点是 ${fmt(x[i - 1])}、${fmt(x[i])}（请先排序并合并重复的 x）`);
  }
}

/** The piecewise-linear curve through (x, y) at t, x[0] ≤ t ≤ x[n−1]; `i` is a segment hint. */
function linearAt(x: ArrayLike<number>, y: ArrayLike<number>, t: number, i: number): number {
  if (t === x[i]) return y[i];
  if (t === x[i + 1]) return y[i + 1];
  const s = (t - x[i]) / (x[i + 1] - x[i]);
  return y[i] + s * (y[i + 1] - y[i]);
}

/** Index i ≤ n−2 of the segment [x[i], x[i+1]] containing t (the last one for t = x[n−1]). */
function segment(x: ArrayLike<number>, t: number): number {
  let lo = 0;
  let hi = x.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (x[mid] <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * ∫ of the straight-line curve through the points (x strictly increasing), from `from`
 * to `to` (default: the whole table). Exact for that curve (trapezoid rule); a limit
 * inside a segment is placed on the line. Limits outside the table are refused (no
 * extrapolation); from > to gives the negative.
 */
export function integrateTabulated(x: ArrayLike<number>, y: ArrayLike<number>, from?: number, to?: number): number {
  checkTable(x, y, '表格积分');
  const n = x.length;
  const a = from ?? x[0];
  const b = to ?? x[n - 1];
  for (const lim of [a, b])
    if (!(lim >= x[0] && lim <= x[n - 1])) throw new QuadError(`表格积分：积分限 ${fmt(lim)} 不在数据范围 [${fmt(x[0])}, ${fmt(x[n - 1])}] 内（不外推）`);
  if (a === b) return 0;
  if (a > b) return -integrateTabulated(x, y, b, a);
  const ia = segment(x, a);
  const ib = segment(x, b);
  const terms: number[] = [];
  // knots strictly between a and b, plus the two limits
  const xs: number[] = [a];
  const ys: number[] = [linearAt(x, y, a, ia)];
  for (let i = ia + 1; i <= ib; i++) {
    if (x[i] > a && x[i] < b) {
      xs.push(x[i]);
      ys.push(y[i]);
    }
  }
  xs.push(b);
  ys.push(linearAt(x, y, b, ib));
  for (let i = 0; i + 1 < xs.length; i++) terms.push(0.5 * (xs[i + 1] - xs[i]) * (ys[i] + ys[i + 1]));
  return sum(terms);
}

/**
 * ∫ f(x)·g(x) dx where f and g are the straight-line curves through two tables on
 * their own grids (e.g. ΔEQE(λ) and a solar photon-flux spectrum). On every piece
 * between the merged knots the product is a quadratic, integrated exactly by Simpson's
 * rule. The range is [from, to] (default: the overlap of the two tables); a range
 * reaching outside either table is refused. Returns the value and the range used.
 */
export function integrateTabulatedProduct(
  xa: ArrayLike<number>,
  ya: ArrayLike<number>,
  xb: ArrayLike<number>,
  yb: ArrayLike<number>,
  from?: number,
  to?: number,
): { value: number; from: number; to: number } {
  checkTable(xa, ya, '乘积积分（第一组）');
  checkTable(xb, yb, '乘积积分（第二组）');
  const lo = Math.max(xa[0], xb[0]);
  const hi = Math.min(xa[xa.length - 1], xb[xb.length - 1]);
  if (!(lo < hi)) throw new QuadError(`乘积积分：两组数据的 x 范围 [${fmt(xa[0])}, ${fmt(xa[xa.length - 1])}] 与 [${fmt(xb[0])}, ${fmt(xb[xb.length - 1])}] 不重叠`);
  const a = from ?? lo;
  const b = to ?? hi;
  for (const lim of [a, b])
    if (!(lim >= lo && lim <= hi)) throw new QuadError(`乘积积分：积分限 ${fmt(lim)} 不在两组数据共同的范围 [${fmt(lo)}, ${fmt(hi)}] 内（不外推）`);
  if (a === b) return { value: 0, from: a, to: b };
  if (a > b) {
    const r = integrateTabulatedProduct(xa, ya, xb, yb, b, a);
    return { value: -r.value, from: a, to: b };
  }
  const knots = new Set<number>([a, b]);
  for (const xs of [xa, xb]) for (let i = 0; i < xs.length; i++) if (xs[i] > a && xs[i] < b) knots.add(xs[i]);
  const k = [...knots].sort((p, q) => p - q);
  const terms: number[] = [];
  for (let i = 0; i + 1 < k.length; i++) {
    const l = k[i];
    const r = k[i + 1];
    // both lines are evaluated within the same segment of each table (no knot inside [l, r])
    const sa = segment(xa, l);
    const sb = segment(xb, l);
    const m = 0.5 * (l + r);
    const pl = linearAt(xa, ya, l, sa) * linearAt(xb, yb, l, sb);
    const pr = linearAt(xa, ya, r, sa) * linearAt(xb, yb, r, sb);
    const pm = linearAt(xa, ya, m, sa) * linearAt(xb, yb, m, sb);
    terms.push(((r - l) / 6) * (pl + 4 * pm + pr));
  }
  return { value: sum(terms), from: a, to: b };
}

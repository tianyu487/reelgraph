/**
 * Nonlinear least squares: Levenberg–Marquardt with Marquardt's diagonal
 * scaling (J. J. Moré, "The Levenberg–Marquardt algorithm: implementation
 * and theory", 1978). Each step solves the damped problem
 *     min ‖J δ + r‖² + λ‖D δ‖²
 * by Householder QR of the stacked matrix [J; √λ D], never by forming JᵀJ,
 * so ill-conditioned problems keep their precision. The damping follows
 * Nielsen's update (H. B. Nielsen, IMM-REP-1999-05).
 *
 * The Jacobian is by finite differences, 4th-order (Richardson-extrapolated
 * central differences), relative error ~1e-12.
 *
 * Uncertainties: the covariance comes from the singular value decomposition
 * of the column-scaled Jacobian at the solution. With measurement errors σ
 * given, it is (JᵀJ)⁻¹ ("absolute sigma"); without, it is scaled by the
 * reduced χ², matching SciPy's curve_fit `absolute_sigma` conventions and
 * the NIST StRD certified standard deviations.
 */
import { lstsq, svd } from './linalg';

export class FitError extends Error {}

export interface FitProblem {
  /** Model value at x for parameters p. May throw (e.g. outside its domain). */
  model: (x: number, p: Float64Array) => number;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  /** Measurement standard deviations. Omitted: unknown, estimated from the scatter. */
  sigma?: ArrayLike<number>;
  /** Parameter names, for messages. */
  names?: string[];
}

export interface FitOptions {
  /** Starting points; the best converged result is returned. */
  starts: number[][];
  maxIterations?: number;
  /** Condition number (column-scaled) above which parameters count as undetermined. Default 1e12. */
  maxCondition?: number;
}

export interface FitResult {
  p: Float64Array;
  /** Covariance matrix, n × n, row-major. */
  cov: Float64Array;
  /** Standard uncertainties √diag(cov). */
  stderr: Float64Array;
  chi2: number;
  dof: number;
  redchi2: number;
  /** True when σ was given (covariance not scaled by the reduced χ²). */
  absoluteSigma: boolean;
  /** Column-scaled condition number of the Jacobian at the solution. */
  condition: number;
  iterations: number;
  evaluations: number;
  /** Which start the result came from. */
  start: number;
  /** Starts that did not converge, with why. */
  failures: { start: number; reason: string }[];
}

interface Run {
  p: Float64Array;
  S: number;
  iterations: number;
}

export function levmar(problem: FitProblem, options: FitOptions): FitResult {
  const m = problem.x.length;
  const n = options.starts[0]?.length ?? 0;
  const names = problem.names ?? Array.from({ length: n }, (_, i) => `p${i + 1}`);
  if (problem.y.length !== m) throw new FitError('x 和 y 的数据点个数不同');
  if (n === 0) throw new FitError('没有要拟合的参数');
  if (m <= n) throw new FitError(`数据点（${m} 个）必须多于参数（${n} 个）`);
  const sigma = problem.sigma;
  if (sigma) {
    if (sigma.length !== m) throw new FitError('σ 和数据点个数不同');
    for (let i = 0; i < m; i++) if (!(sigma[i] > 0)) throw new FitError(`第 ${i + 1} 个数据点的 σ 必须大于 0（这里是 ${sigma[i]}）`);
  }
  const w = Float64Array.from({ length: m }, (_, i) => (sigma ? 1 / sigma[i] : 1));
  let evaluations = 0;

  const residuals = (p: Float64Array, r: Float64Array): void => {
    for (let i = 0; i < m; i++) {
      const f = problem.model(problem.x[i], p);
      evaluations++;
      if (!Number.isFinite(f)) throw new FitError(`模型在第 ${i + 1} 个数据点算出 ${f}`);
      r[i] = (f - problem.y[i]) * w[i];
    }
  };
  const sumsq = (r: Float64Array) => {
    let s = 0;
    for (let i = 0; i < m; i++) s += r[i] * r[i];
    return s;
  };

  const jacobian = (p: Float64Array, scale: Float64Array, J: Float64Array): void => {
    const q = Float64Array.from(p);
    const r1 = new Float64Array(m), r2 = new Float64Array(m), r3 = new Float64Array(m), r4 = new Float64Array(m);
    for (let j = 0; j < n; j++) {
      const h = 2 ** Math.round(Math.log2(Math.max(Math.abs(p[j]), scale[j]) * 1e-3)); // exact in binary
      const at = (d: number, r: Float64Array) => {
        q[j] = p[j] + d;
        residuals(q, r);
      };
      at(h, r1);
      at(-h, r2);
      at(2 * h, r3);
      at(-2 * h, r4);
      q[j] = p[j];
      for (let i = 0; i < m; i++) J[i * n + j] = (8 * (r1[i] - r2[i]) - (r3[i] - r4[i])) / (12 * h);
    }
  };

  /**
   * Small steps alone do not prove convergence: heavy damping also makes
   * steps small, far from a minimum (a crawl along a curved valley). So at a
   * candidate the undamped Gauss–Newton step is computed too:
   * - negligible (‖D δ‖ ≤ 1e-10·‖D p‖): converged;
   * - it lowers χ²: taken ('moved'), and iteration goes on;
   * - otherwise, if it is small (≤ 1e-6): converged to the precision the
   *   rounding of the residuals allows; if not: not converged ('stuck').
   */
  const gaussNewton = (p: Float64Array, r: Float64Array, S: number): { verdict: 'converged' | 'moved' | 'stuck'; S: number } => {
    const J = new Float64Array(m * n);
    jacobian(p, Float64Array.from(p, (v) => (v !== 0 ? Math.abs(v) : 1)), J);
    const c = new Float64Array(n);
    for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) c[j] = Math.hypot(c[j], J[i * n + j]);
    const d = lstsq(J, Float64Array.from(r, (v) => -v), m, n);
    if (!d) return { verdict: 'stuck', S };
    let dn = 0, pn = 0;
    for (let j = 0; j < n; j++) {
      dn = Math.hypot(dn, c[j] * d[j]);
      pn = Math.hypot(pn, c[j] * p[j]);
    }
    if (dn <= 1e-10 * pn) return { verdict: 'converged', S };
    const q = Float64Array.from(p, (v, j) => v + d[j]);
    const rq = new Float64Array(m);
    try {
      residuals(q, rq);
      const Sq = sumsq(rq);
      if (Sq < S) {
        p.set(q);
        r.set(rq);
        return { verdict: 'moved', S: Sq };
      }
    } catch {
      // outside the model's domain
    }
    return { verdict: dn <= 1e-6 * pn ? 'converged' : 'stuck', S };
  };

  const maxCond = options.maxCondition ?? 1e12;
  /** Condition number of the column-scaled Jacobian at p, and the parameters in its weakest direction. */
  const weakness = (p: Float64Array): { cond: number; weak: string[] } | null => {
    try {
      const J = new Float64Array(m * n);
      jacobian(p, Float64Array.from(p, (v) => (v !== 0 ? Math.abs(v) : 1)), J);
      const c = new Float64Array(n);
      for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) c[j] = Math.hypot(c[j], J[i * n + j]);
      if (c.some((v) => v === 0)) return null;
      const { s, V } = svd(Float64Array.from(J, (v, k) => v / c[k % n]), m, n);
      const weak = Array.from({ length: n }, (_, j) => j).filter((j) => Math.abs(V[j * n + n - 1]) > 0.1).map((j) => names[j]);
      return { cond: s[0] / s[n - 1], weak };
    } catch {
      return null;
    }
  };
  const undetermined = (cond: number, weak: string[]) =>
    new FitError(
      `参数无法确定：雅可比矩阵的条件数 ${cond.toExponential(1)} 超过 ${maxCond.toExponential(0)}，数据不能区分 ${weak.join('、')}（它们的变化几乎可以互相抵消）。去掉或固定其中一个`,
    );
  /** For a failure message: where it stopped, and what is nearly interchangeable there. */
  const diagnose = (p: Float64Array): string => {
    const w = weakness(p);
    if (!w || !(w.cond > 1e6)) return '';
    const at = Array.from(p, (v, j) => `${names[j]} = ${Number(v.toPrecision(4))}`).join('，');
    return `：停在 ${at}，这里 ${w.weak.join('、')} 几乎可以互相抵消（条件数 ${w.cond.toExponential(1)}）。换一组初值再试`;
  };

  const maxIter = options.maxIterations ?? 1000;
  const runFrom = (start: number[]): Run => {
    const p = Float64Array.from(start);
    if (!p.every(Number.isFinite)) throw new FitError('初值必须是有限数');
    const scale = Float64Array.from(p, (v) => (v !== 0 ? Math.abs(v) : 1));
    const r = new Float64Array(m);
    residuals(p, r);
    let S = sumsq(r);
    const J = new Float64Array(m * n);
    const D = new Float64Array(n);
    let lambda = 1e-3;
    let nu = 2;
    for (let iter = 1; iter <= maxIter; iter++) {
      if (S === 0) return { p, S, iterations: iter };
      jacobian(p, scale, J);
      for (let j = 0; j < n; j++) {
        let c = 0;
        for (let i = 0; i < m; i++) c = Math.hypot(c, J[i * n + j]);
        D[j] = Math.max(D[j], c);
        if (D[j] === 0) throw new FitError(`在 ${names[j]} = ${Number(p[j].toPrecision(4))} 处模型对 ${names[j]} 的偏导数为 0，迭代无法继续${diagnose(p)}`);
      }
      // inner loop: find an acceptable λ
      for (;;) {
        const A = new Float64Array((m + n) * n);
        A.set(J);
        const sl = Math.sqrt(lambda);
        for (let j = 0; j < n; j++) A[(m + j) * n + j] = sl * D[j];
        const b = new Float64Array(m + n);
        for (let i = 0; i < m; i++) b[i] = -r[i];
        const delta = lstsq(A, b, m + n, n);
        if (!delta) throw new FitError('阻尼方程奇异');
        // predicted residual ‖r + J δ‖²
        let pred = 0;
        for (let i = 0; i < m; i++) {
          let s = r[i];
          for (let j = 0; j < n; j++) s += J[i * n + j] * delta[j];
          pred += s * s;
        }
        const prered = S - pred;
        let dnorm = 0, pnorm = 0;
        for (let j = 0; j < n; j++) {
          dnorm = Math.hypot(dnorm, D[j] * delta[j]);
          pnorm = Math.hypot(pnorm, D[j] * p[j]);
        }
        const pNew = Float64Array.from(p, (v, j) => v + delta[j]);
        const rNew = new Float64Array(m);
        let SNew = Infinity;
        try {
          residuals(pNew, rNew);
          SNew = sumsq(rNew);
        } catch {
          SNew = Infinity; // outside the model's domain: treat as a failed step
        }
        const actred = S - SNew;
        const rho = prered > 0 ? actred / prered : -1;
        // converged: the step changes nothing that matters (relative to the parameters
        // or to χ²), and it was a good step or there is nothing left to gain
        const tinyStep = dnorm <= 1e-13 * (pnorm + 1e-300);
        const tinyGain = prered <= 1e-15 * S;
        if (rho > 1e-4) {
          p.set(pNew);
          r.set(rNew);
          S = SNew;
          lambda *= Math.max(1 / 3, 1 - (2 * rho - 1) ** 3);
          nu = 2;
          if (tinyStep || (tinyGain && Math.abs(actred) <= 1e-15 * S)) {
            const gn = gaussNewton(p, r, S);
            S = gn.S;
            if (gn.verdict === 'converged') return { p, S, iterations: iter };
            if (gn.verdict === 'stuck') {
              const w = weakness(p);
              if (w && w.cond > maxCond) throw undetermined(w.cond, w.weak);
              D.fill(0); // rescale from the current Jacobian
            }
          }
          break;
        }
        // rejected: converged only if even a step this small cannot reduce χ²
        if (tinyStep) {
          const gn = gaussNewton(p, r, S);
          S = gn.S;
          if (gn.verdict === 'converged') return { p, S, iterations: iter };
          // a crawl, not a minimum: rescale from the current Jacobian and damp afresh
          const w = weakness(p);
          if (w && w.cond > maxCond) throw undetermined(w.cond, w.weak);
          D.fill(0);
          lambda = 1e-3;
          nu = 2;
          break;
        }
        lambda *= nu;
        nu *= 2;
        if (!(lambda < 1e300)) throw new FitError('阻尼系数发散，找不到能减小残差的方向');
      }
    }
    throw new FitError(`${maxIter} 次迭代后仍未收敛${diagnose(p)}`);
  };

  const failures: { start: number; reason: string }[] = [];
  let best: (Run & { start: number }) | null = null;
  options.starts.forEach((start, k) => {
    if (start.length !== n) throw new FitError('每个起点的参数个数必须相同');
    try {
      const run = runFrom(start);
      if (!best || run.S < best.S) best = { ...run, start: k };
    } catch (e) {
      failures.push({ start: k, reason: e instanceof Error ? e.message : String(e) });
    }
  });
  if (!best) {
    const all = failures.map((f) => (options.starts.length > 1 ? `从第 ${f.start + 1} 组初值，` : '') + f.reason).join('；');
    throw new FitError(failures.every((f) => f.reason.startsWith('参数无法确定')) ? all : `拟合没有收敛：${all}`);
  }
  const sol = best as Run & { start: number };

  // covariance from the SVD of the column-scaled Jacobian at the solution
  const J = new Float64Array(m * n);
  jacobian(sol.p, Float64Array.from(sol.p, (v) => (v !== 0 ? Math.abs(v) : 1)), J);
  const c = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < m; i++) c[j] = Math.hypot(c[j], J[i * n + j]);
    if (c[j] === 0) throw new FitError(`参数无法确定：在解处模型对 ${names[j]} 的偏导数为 0`);
  }
  const Js = Float64Array.from(J, (v, k) => v / c[k % n]);
  const { s, V } = svd(Js, m, n);
  const condition = s[0] / s[n - 1];
  if (!(condition <= maxCond)) {
    const weak = Array.from({ length: n }, (_, j) => j).filter((j) => Math.abs(V[j * n + n - 1]) > 0.1).map((j) => names[j]);
    throw undetermined(condition, weak);
  }
  const dof = m - n;
  const absoluteSigma = !!sigma;
  const factor = absoluteSigma ? 1 : sol.S / dof;
  const cov = new Float64Array(n * n);
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++) {
      let v = 0;
      for (let k = 0; k < n; k++) v += (V[a * n + k] * V[b * n + k]) / (s[k] * s[k]);
      cov[a * n + b] = (v / (c[a] * c[b])) * factor;
    }
  return {
    p: sol.p,
    cov,
    stderr: Float64Array.from({ length: n }, (_, j) => Math.sqrt(cov[j * n + j])),
    chi2: sol.S,
    dof,
    redchi2: sol.S / dof,
    absoluteSigma,
    condition,
    iterations: sol.iterations,
    evaluations,
    start: sol.start,
    failures,
  };
}

/**
 * A value with its standard uncertainty, rounded by the Particle Data Group
 * rule (Review of Particle Physics, Introduction §5.3): look at the three
 * leading digits of the uncertainty; 100–354 → keep two significant digits,
 * 355–949 → one, 950–999 → round up to 1000 and keep two. The value is
 * rounded to the same decimal place.
 * Returns e.g. { value: '0.452', unc: '0.007', short: '0.452(7)', exponent: 0 }.
 * Outside 1e-3 ≤ |value| < 1e5 a power of ten is factored out (exponent ≠ 0), unless `plain`.
 */
export function formatUncertain(value: number, unc: number, options: { plain?: boolean } = {}): { value: string; unc: string; short: string; exponent: number } {
  if (!(unc > 0) || !Number.isFinite(unc) || !Number.isFinite(value)) throw new FitError(`不确定度必须是正的有限数，这里是 ${unc}`);
  const ref = Math.abs(value) > 0 ? Math.abs(value) : unc;
  const exponent = options.plain || (ref >= 1e-3 && ref < 1e5) ? 0 : Math.floor(Math.log10(ref));
  const v = value / 10 ** exponent;
  const u = unc / 10 ** exponent;
  let e = Math.floor(Math.log10(u)); // decade of the leading digit
  let three = Math.round(u / 10 ** (e - 2));
  if (three >= 1000) {
    e += 1;
    three = Math.round(three / 10);
  }
  let digits: number;
  if (three <= 354) digits = 2;
  else if (three <= 949) digits = 1;
  else {
    digits = 2;
    e += 1; // 950–999 → 1000: two digits, "10" at the next decade
  }
  const place = e - digits + 1; // decimal place of the last kept digit (10^place)
  const decimals = Math.max(0, -place);
  const roundTo = (x: number) => {
    const q = Math.round(Math.abs(x) / 10 ** place) * 10 ** place;
    return (x < 0 ? '-' : '') + q.toFixed(decimals);
  };
  const uq = Math.round(u / 10 ** place);
  const valueText = roundTo(v);
  const uncText = roundTo(u);
  // short form: the uncertainty in units of the last digit kept, e.g. 0.452(7), 12.3(15)
  const short = `${valueText}(${place < 0 ? uq : uncText})`;
  return { value: valueText, unc: uncText, short, exponent };
}

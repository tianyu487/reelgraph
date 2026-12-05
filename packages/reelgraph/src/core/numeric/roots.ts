/**
 * Root finding on a bracket: Brent's method (R. P. Brent, "Algorithms for
 * Minimization without Derivatives", 1973, ch. 4 — the zeroin algorithm).
 * It never leaves the bracket, so it always converges, and is superlinear
 * on smooth functions.
 */

export class RootError extends Error {}

/**
 * A root of f in [a, b], where f(a) and f(b) have opposite signs (or one is 0).
 * Stops when the bracket is narrower than 2·(4·eps·|x| + xtol).
 */
export function brent(f: (x: number) => number, a: number, b: number, xtol = 0, maxIter = 200): number {
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return a;
  if (fb === 0) return b;
  if (!(Number.isFinite(fa) && Number.isFinite(fb))) throw new RootError(`区间端点的函数值不是有限数：f(${a}) = ${fa}，f(${b}) = ${fb}`);
  if (Math.sign(fa) === Math.sign(fb)) throw new RootError(`区间 [${a}, ${b}] 两端函数值同号，没有夹住根`);
  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;
  for (let iter = 0; iter < maxIter; iter++) {
    if (Math.sign(fb) === Math.sign(fc)) {
      c = a;
      fc = fa;
      d = e = b - a;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }
    const tol = 2 * Number.EPSILON * Math.abs(b) + 0.5 * xtol;
    const m = 0.5 * (c - b);
    if (Math.abs(m) <= tol || fb === 0) return b;
    if (Math.abs(e) >= tol && Math.abs(fa) > Math.abs(fb)) {
      // inverse quadratic interpolation, or secant when only two points differ
      let p: number;
      let q: number;
      const s = fb / fa;
      if (a === c) {
        p = 2 * m * s;
        q = 1 - s;
      } else {
        const qq = fa / fc;
        const r = fb / fc;
        p = s * (2 * m * qq * (qq - r) - (b - a) * (r - 1));
        q = (qq - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      else p = -p;
      if (2 * p < Math.min(3 * m * q - Math.abs(tol * q), Math.abs(e * q))) {
        e = d;
        d = p / q;
      } else {
        d = m;
        e = m;
      }
    } else {
      d = m;
      e = m;
    }
    a = b;
    fa = fb;
    b += Math.abs(d) > tol ? d : m > 0 ? tol : -tol;
    fb = f(b);
    if (!Number.isFinite(fb)) throw new RootError(`求根时函数值不是有限数：f(${b}) = ${fb}`);
  }
  throw new RootError(`求根在 ${maxIter} 次迭代内没有收敛`);
}

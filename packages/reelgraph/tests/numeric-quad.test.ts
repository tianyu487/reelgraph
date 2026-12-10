/**
 * Integrals (src/core/numeric/quad.ts) against closed forms and mpmath.
 * The mpmath values were computed with mpmath 1.4.1 at mp.dps = 40, e.g.
 *   mp.quad(lambda x: x**x, [0, 1])
 *   mp.quad(lambda x: mp.sin(x*x), mp.linspace(0, 20, 400))
 *   mp.quad(lambda x: x**2/mp.expm1(x), [0.5, 20])
 *   mp.quad(lambda x: mp.exp(mp.sin(x)), [0, mp.pi])
 *   mp.quad(lambda x: mp.cos(50*x)*mp.exp(-x/10), mp.linspace(0, 100, 800))
 *   mp.quad(lambda x: mp.besselj(0, x), mp.linspace(0, 50, 100))
 * (literals below are those values to 22 digits; Number() takes the nearest double).
 */
import { describe, expect, it } from 'vitest';
import { gaussKronrod15, integrate, integrateTabulated, integrateTabulatedProduct, QuadError } from '../src/core/numeric/quad';
import { besselj0 } from '../src/core/numeric/special';

const rel = (got: number, want: number) => Math.abs(got - want) / Math.abs(want);

describe('Gauss–Kronrod 7–15 rule', () => {
  it('is exact for polynomials up to degree 22 (Kronrod) and its Gauss part to degree 13', () => {
    for (let k = 0; k <= 22; k++) {
      // ∫₋₁¹ x^k = 2/(k+1) for even k, 0 for odd
      const r = gaussKronrod15((x) => x ** k, -1, 1);
      const want = k % 2 ? 0 : 2 / (k + 1);
      expect(Math.abs(r.value - want), `x^${k}`).toBeLessThanOrEqual(4e-16);
      // on [0, 1]: 1/(k+1), and the K15 − G7 difference vanishes up to degree 13
      const r01 = gaussKronrod15((x) => x ** k, 0, 1);
      expect(rel(r01.value, 1 / (k + 1)), `x^${k} on [0, 1]`).toBeLessThanOrEqual(1e-15);
      if (k <= 13) expect(r01.error, `error estimate for x^${k}`).toBeLessThanOrEqual(2e-14); // the rounding floor 50·ε·∫|f|
    }
    // degree 30 is not exact: the estimate must notice
    expect(gaussKronrod15((x) => x ** 30, 0, 1).error).toBeGreaterThan(1e-10);
  });
});

describe('adaptive integration (default relative tolerance 1e-12)', () => {
  const cases: [string, (x: number) => number, number, number, number][] = [
    ['polynomial', (x) => 3 * x * x - 2 * x + 1, -2, 3, 35],
    ['exp', Math.exp, 0, 10, Math.expm1(10)],
    ['sin over [0, π]', Math.sin, 0, Math.PI, 2],
    ['1/(1+x²)', (x) => 1 / (1 + x * x), 0, 1e3, Math.atan(1e3)],
    ['Lorentzian peak, width 1e-3', (x) => 1 / (1e-6 + (x - 0.3) ** 2), 0, 1, (Math.atan(0.7e3) + Math.atan(0.3e3)) * 1e3],
    ['Gaussian peak, σ = 1e-3', (x) => Math.exp(-(((x - 0.37) / 1e-3) ** 2) / 2), 0, 1, Math.sqrt(2 * Math.PI) * 1e-3],
    ['x^x (mpmath)', (x) => x ** x, 0, 1, Number('0.7834305107121344070593')],
    ['sin(x²) on [0, 20] (chirp, mpmath)', (x) => Math.sin(x * x), 0, 20, Number('0.6398160061758328890016')],
    ['x²/(eˣ−1) on [0.5, 20] (photon flux, mpmath)', (x) => (x * x) / Math.expm1(x), 0.5, 20, Number('2.298647746120879861073')],
    ['exp(sin x) on [0, π] (mpmath)', (x) => Math.exp(Math.sin(x)), 0, Math.PI, Number('6.208758035711110196364')],
    ['J0 on [0, 50] (mpmath)', besselj0, 0, 50, Number('0.9014121225818346118389')],
  ];
  for (const [name, f, a, b, want] of cases)
    it(name, () => {
      const r = integrate(f, a, b);
      expect(rel(r.value, want)).toBeLessThanOrEqual(1e-12);
      // the error estimate covers the true error
      expect(Math.abs(r.value - want)).toBeLessThanOrEqual(Math.max(r.error, 4 * Number.EPSILON * Math.abs(want)));
      expect(r.error).toBeLessThanOrEqual(1e-12 * Math.abs(r.value) * 1.0000001);
    });

  it('oscillatory: cos(50x)·e^(−x/10) on [0, 100], whose value cancels to 4e-5 of ∫|f|', () => {
    const want = Number('0.00003910249057409254117776');
    const r = integrate((x) => Math.cos(50 * x) * Math.exp(-x / 10), 0, 100);
    // ∫|f| ≈ 6.4: the absolute error can only be ~ε·∫|f|, i.e. ~1e-9 relative to the value
    expect(Math.abs(r.value - want)).toBeLessThanOrEqual(1e-13);
    expect(Math.abs(r.value - want)).toBeLessThanOrEqual(r.error);
  });

  it('a cancelling integral (∫ sin over two periods = 0) stops at the rounding limit', () => {
    const r = integrate(Math.sin, 0, 4 * Math.PI);
    expect(Math.abs(r.value)).toBeLessThanOrEqual(1e-14);
    expect(r.error).toBeLessThanOrEqual(1e-12);
  });

  it('integrable endpoint singularities converge: 1/√x, ln x, √x·ln x, x^−0.9', () => {
    const sing: [(x: number) => number, number][] = [
      [(x) => 1 / Math.sqrt(x), 2],
      [Math.log, -1],
      [(x) => Math.sqrt(x) * Math.log(x), -4 / 9],
      [(x) => x ** -0.9, 10],
    ];
    for (const [f, want] of sing) {
      const r = integrate(f, 0, 1);
      expect(rel(r.value, want), String(want)).toBeLessThanOrEqual(1e-11);
      expect(Math.abs(r.value - want)).toBeLessThanOrEqual(r.error);
    }
  });

  it('a jump inside the range converges', () => {
    const r = integrate((x) => (x < 1 / 3 ? 1 : 2), 0, 1);
    expect(rel(r.value, 1 / 3 + 4 / 3)).toBeLessThanOrEqual(1e-12);
  });

  it('a > b gives the negative, a = b zero, epsabs is honoured', () => {
    expect(integrate(Math.exp, 1, 0).value).toBeCloseTo(-(Math.E - 1), 14);
    expect(integrate(Math.exp, 2, 2)).toEqual({ value: 0, error: 0, evaluations: 0, intervals: 0 });
    const r = integrate((x) => 1 / Math.sqrt(x), 0, 1, { epsabs: 1e-6, epsrel: 0 });
    expect(r.error).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(r.value - 2)).toBeLessThanOrEqual(1e-6);
  });

  it('refuses what it cannot vouch for, with a message', () => {
    // divergent: ∫₀¹ 1/x
    expect(() => integrate((x) => 1 / x, 0, 1)).toThrow(QuadError);
    expect(() => integrate((x) => 1 / x, 0, 1)).toThrow(/积分不收敛.*发散（不可积）或奇异性太强/);
    // integrable (= 100) but too singular for bisection in doubles: reported, not returned
    expect(() => integrate((x) => x ** -0.99, 0, 1)).toThrow(/积分不收敛/);
    // non-finite values
    expect(() => integrate((x) => 1 / (x - 0.5), 0, 1)).toThrow(/x = 0\.5 处的值是 (-)?Infinity/);
    expect(() => integrate((x) => Math.sqrt(x - 0.5), 0, 1)).toThrow(/NaN/);
    expect(() => integrate(Math.exp, 0, Infinity)).toThrow(/有限数/);
    expect(() => integrate(Math.exp, 0, 1, { epsrel: 1e-17 })).toThrow(/双精度/);
    // a too-tight subdivision limit is reported, not returned
    expect(() => integrate((x) => Math.sin(x * x), 0, 20, { maxIntervals: 3 })).toThrow(/3 个子区间内未达到精度/);
  });
});

describe('tabulated data (piecewise linear, exact)', () => {
  it('trapezoid on the whole table and on a sub-range', () => {
    const x = [0, 1, 3, 4];
    const y = [0, 2, 2, 0];
    expect(integrateTabulated(x, y)).toBe(1 + 4 + 1);
    // from 0.5 (y = 1) to 3.5 (y = 1): 0.75 + 4 + 0.75
    expect(integrateTabulated(x, y, 0.5, 3.5)).toBe(5.5);
    expect(integrateTabulated(x, y, 3.5, 0.5)).toBe(-5.5);
    expect(integrateTabulated(x, y, 2, 2)).toBe(0);
    // a limit inside one segment only
    expect(integrateTabulated(x, y, 0.25, 0.75)).toBeCloseTo(0.5, 15);
  });

  it('is exact for a straight line on a fine grid, without rounding drift', () => {
    const n = 100001;
    const x = Array.from({ length: n }, (_, i) => i / (n - 1));
    const y = x.map((t) => 3 * t + 1);
    expect(rel(integrateTabulated(x, y), 2.5)).toBeLessThanOrEqual(2e-16);
  });

  it('converges to the integral of the sampled function at second order', () => {
    const tab = (n: number) => {
      const x = Array.from({ length: n + 1 }, (_, i) => (i * Math.PI) / n);
      return integrateTabulated(x, x.map(Math.sin));
    };
    // trapezoid error for sin on [0, π]: π²/(6n²)·… → error ratio 4 when n doubles
    const e1 = 2 - tab(100);
    const e2 = 2 - tab(200);
    expect(e1 / e2).toBeCloseTo(4, 3);
  });

  it('refuses unsorted, duplicated, mismatched, non-finite data and limits outside the table', () => {
    expect(() => integrateTabulated([0, 2, 1], [1, 1, 1])).toThrow(/严格递增/);
    expect(() => integrateTabulated([0, 1, 1], [1, 1, 1])).toThrow(/严格递增/);
    expect(() => integrateTabulated([0, 1], [1])).toThrow(/个数要相同/);
    expect(() => integrateTabulated([0], [1])).toThrow(/两个点/);
    expect(() => integrateTabulated([0, 1], [1, NaN])).toThrow(/有限数/);
    expect(() => integrateTabulated([0, 1], [1, 1], -0.1, 1)).toThrow(/不外推/);
  });

  it('∫ f·g of two tables on different grids is exact for the two straight-line curves', () => {
    // f = x on [0, 2] (grid 0, 0.7, 2); g = 1 − x/4 on [0.5, 3] (grid 0.5, 1.3, 3)
    const xa = [0, 0.7, 2];
    const xb = [0.5, 1.3, 3];
    const r = integrateTabulatedProduct(xa, xa, xb, xb.map((t) => 1 - t / 4));
    // overlap [0.5, 2]: ∫ x − x²/4 = [x²/2 − x³/12] = (2 − 8/12) − (0.125 − 0.125/12)
    expect(r.from).toBe(0.5);
    expect(r.to).toBe(2);
    expect(rel(r.value, 2 - 8 / 12 - (0.125 - 0.125 / 12))).toBeLessThanOrEqual(4e-16);
    // a kink in each: |x − 1| × (x ≤ 1.5 ? 1 : 2 − (x − 1.5)·2) on [0, 2], vs a fine adaptive integral of the same lines
    const fa = { x: [0, 1, 2], y: [1, 0, 1] };
    const fb = { x: [0, 1.5, 2], y: [1, 1, 0] };
    const lin = (t: { x: number[]; y: number[] }) => (u: number) => {
      const i = u <= t.x[1] ? 0 : 1;
      return t.y[i] + ((u - t.x[i]) / (t.x[i + 1] - t.x[i])) * (t.y[i + 1] - t.y[i]);
    };
    const want = integrate((u) => lin(fa)(u) * lin(fb)(u), 0, 1).value + integrate((u) => lin(fa)(u) * lin(fb)(u), 1, 1.5).value + integrate((u) => lin(fa)(u) * lin(fb)(u), 1.5, 2).value;
    // closed form: ∫₀¹(1−x) + ∫₁^1.5 (x−1) + ∫_1.5^2 (x−1)(4−2x) = 1/2 + 1/8 + 1/6
    expect(rel(want, 0.5 + 0.125 + 1 / 6)).toBeLessThanOrEqual(1e-14);
    expect(rel(integrateTabulatedProduct(fa.x, fa.y, fb.x, fb.y).value, 0.5 + 0.125 + 1 / 6)).toBeLessThanOrEqual(4e-16);
    // explicit range, reversed range, and refusals
    expect(rel(integrateTabulatedProduct(fa.x, fa.y, fb.x, fb.y, 0, 1).value, 0.5)).toBeLessThanOrEqual(4e-16);
    expect(integrateTabulatedProduct(fa.x, fa.y, fb.x, fb.y, 1, 0).value).toBeCloseTo(-0.5, 15);
    expect(() => integrateTabulatedProduct([0, 1], [1, 1], [2, 3], [1, 1])).toThrow(/不重叠/);
    expect(() => integrateTabulatedProduct(xa, xa, xb, xb, 0, 2)).toThrow(/共同的范围/);
  });
});

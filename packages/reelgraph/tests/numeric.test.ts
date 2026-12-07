/**
 * The numerical foundation, against references computed independently:
 * - special functions against 50-digit mpmath values (numeric/reference.json);
 * - the ODE solver against closed-form solutions and the exact pendulum period;
 * - the fitter against the NIST StRD certified values;
 * - fitted uncertainties by a coverage experiment.
 */
import { describe, expect, it } from 'vitest';
import ref from './numeric/reference.json';
import { datasets } from './numeric/nist';
import { besselj0, besselj1, ellipe, ellipk, fresnel } from '../src/core/numeric/special';
import { brent } from '../src/core/numeric/roots';
import { normalCdf, normalQuantile, studentCdf, studentQuantile } from '../src/core/numeric/stats';
import { OdeError, solveOde } from '../src/core/numeric/ode';
import { FitError, formatUncertain, levmar } from '../src/core/numeric/fit';

describe('special functions (vs mpmath, 50 digits)', () => {
  it('J0 and J1: absolute error ≤ 1e-15; relative ≤ 1e-12 where |J| ≥ 1e-3', () => {
    for (const [x, j0, j1] of ref.bessel) {
      for (const [got, want] of [
        [besselj0(x), j0],
        [besselj1(x), j1],
      ]) {
        expect(Math.abs(got - want), `x = ${x}`).toBeLessThanOrEqual(1e-15);
        if (Math.abs(want) >= 1e-3) expect(Math.abs(got - want) / Math.abs(want), `x = ${x}`).toBeLessThanOrEqual(1e-12);
      }
    }
  });
  it('Fresnel C and S: relative error ≤ 1e-12', () => {
    for (const [x, c, s] of ref.fresnel) {
      const [C, S] = fresnel(x);
      expect(Math.abs(C - c) / Math.abs(c), `C(${x})`).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(S - s) / Math.abs(s), `S(${x})`).toBeLessThanOrEqual(1e-12);
    }
  });
  it('K(m) and E(m): relative error ≤ 1e-14', () => {
    for (const [m, k, e] of ref.ellip) {
      expect(Math.abs(ellipk(m) - k) / k, `K(${m})`).toBeLessThanOrEqual(1e-14);
      expect(Math.abs(ellipe(m) - e) / e, `E(${m})`).toBeLessThanOrEqual(1e-14);
    }
    expect(() => ellipk(1)).toThrow(/m < 1/);
    expect(ellipe(1)).toBe(1);
  });
});

describe('normal and Student t distributions (vs mpmath, 50 digits)', () => {
  // relative error of the smaller tail, which is what a confidence level depends on
  const rel = (got: number, want: number) => Math.abs(got - want) / Math.abs(want);
  it('cumulative distributions', () => {
    for (const [z, want] of ref.normalCdf) {
      const tail = (p: number) => Math.min(p, 1 - p);
      expect(rel(tail(normalCdf(z)), tail(want)), `Φ(${z})`).toBeLessThanOrEqual(z < 0 ? 1e-13 : 1e-12);
    }
    for (const [t, nu, want] of ref.studentCdf) expect(Math.abs(studentCdf(t, nu) - want), `F(${t}; ${nu})`).toBeLessThanOrEqual(2e-15);
  });
  it('quantiles to 1e-12 (relative)', () => {
    for (const [p, want] of ref.normalQuantile) expect(rel(normalQuantile(p), want), `Φ⁻¹(${p})`).toBeLessThanOrEqual(1e-12);
    for (const [p, nu, want] of ref.studentQuantile) expect(rel(studentQuantile(p, nu), want), `t(${p}; ${nu})`).toBeLessThanOrEqual(1e-12);
    expect(studentQuantile(0.5, 3)).toBe(0);
    expect(() => studentQuantile(1, 3)).toThrow(/0 和 1/);
  });
});

describe('Brent root finding', () => {
  it('finds roots to the last bits and refuses a bracket without a sign change', () => {
    expect(brent((x) => x * x - 2, 0, 2)).toBeCloseTo(Math.SQRT2, 15);
    expect(Math.abs(brent(Math.cos, 1, 2) - Math.PI / 2)).toBeLessThanOrEqual(4e-16);
    expect(() => brent((x) => x * x + 1, -1, 1)).toThrow(/同号/);
  });
});

describe('ODE solver: Dormand–Prince 5(4)', () => {
  const sho = (w: number) => (_t: number, y: Float64Array, d: Float64Array) => {
    d[0] = y[1];
    d[1] = -w * w * y[0];
  };
  const pendulum = (g: number, L: number) => (_t: number, y: Float64Array, d: Float64Array) => {
    d[0] = y[1];
    d[1] = (-g / L) * Math.sin(y[0]);
  };
  const exactPeriod = (deg: number, g: number, L: number) => 4 * Math.sqrt(L / g) * ellipk(Math.sin((deg * Math.PI) / 360) ** 2);

  it('simple harmonic motion and exponential decay match the closed forms to 1e-10 (rtol 1e-12)', () => {
    const w = 2.3;
    const s = solveOde(sho(w), 0, 20, [1, 0], { rtol: 1e-12, atol: 1e-12 });
    const d = solveOde((_t, y, dy) => (dy[0] = -0.7 * y[0]), 0, 20, [3], { rtol: 1e-12, atol: 1e-15 });
    for (let i = 0; i <= 4000; i++) {
      const t = i * 0.005; // also between steps: the continuous output
      expect(Math.abs(s.at(t)[0] - Math.cos(w * t))).toBeLessThanOrEqual(1e-10);
      expect(Math.abs(s.at(t)[1] + w * Math.sin(w * t))).toBeLessThanOrEqual(1e-10 * w);
      const exact = 3 * Math.exp(-0.7 * t);
      expect(Math.abs(d.at(t)[0] - exact) / exact).toBeLessThanOrEqual(1e-10);
    }
  });

  it('large-angle pendulum: period from an event matches 4√(L/g)·K(sin²(θ0/2)) to 1e-10 (rtol 1e-12)', () => {
    const g = 9.81, L = 0.75;
    for (const deg of [5, 30, 60, 90, 120, 150, 170]) {
      const th0 = (deg * Math.PI) / 180;
      const T = exactPeriod(deg, g, L);
      // released from rest at +θ0: ω returns to 0 going from + to − once per period
      const sol = solveOde(pendulum(g, L), 0, 1.05 * T, [th0, 0], { rtol: 1e-12, atol: 1e-12, events: [{ g: (_t, y) => y[1], direction: 'down' }] });
      expect(Math.abs(sol.events[0][0] - T) / T, `${deg}°`).toBeLessThanOrEqual(1e-10);
    }
  });

  it('the tolerance/10 self-check bounds the actual error (default rtol 1e-10), up to 179°', () => {
    const g = 9.81, L = 1;
    for (const deg of [30, 90, 150, 170, 179]) {
      const th0 = (deg * Math.PI) / 180;
      const T = exactPeriod(deg, g, L);
      const period = (rtol: number) =>
        solveOde(pendulum(g, L), 0, 1.05 * T, [th0, 0], { rtol, atol: rtol, events: [{ g: (_t, y) => y[1], direction: 'down' }] }).events[0][0];
      const coarse = period(1e-10);
      const fine = period(1e-11);
      const actual = Math.abs(coarse - T);
      const estimate = Math.abs(coarse - fine);
      expect(actual, `${deg}°`).toBeLessThanOrEqual(1.5 * estimate);
      expect(actual, `${deg}°`).toBeGreaterThanOrEqual(0.5 * estimate);
    }
  });

  it('Kepler orbit (e = 0.6): period from an event and energy conserved', () => {
    const mu = 1, a = 1, e = 0.6;
    // start at perihelion
    const r0 = a * (1 - e);
    const v0 = Math.sqrt((mu * (1 + e)) / (a * (1 - e)));
    const energy = (y: ArrayLike<number>) => 0.5 * (y[2] ** 2 + y[3] ** 2) - mu / Math.hypot(y[0], y[1]);
    const T = 2 * Math.PI * Math.sqrt(a ** 3 / mu);
    const sol = solveOde(
      (_t, y, d) => {
        const r3 = Math.hypot(y[0], y[1]) ** 3;
        d[0] = y[2];
        d[1] = y[3];
        d[2] = (-mu * y[0]) / r3;
        d[3] = (-mu * y[1]) / r3;
      },
      0,
      3.2 * T,
      [r0, 0, 0, v0],
      { rtol: 1e-12, atol: 1e-14, events: [{ g: (_t, y) => y[1], direction: 'up' }] },
    );
    // y crosses 0 upward at each perihelion passage: T, 2T, 3T
    expect(sol.events[0].length).toBe(3);
    sol.events[0].forEach((te, k) => expect(Math.abs(te - (k + 1) * T) / T).toBeLessThanOrEqual(1e-9));
    const E0 = energy([r0, 0, 0, v0]);
    for (let i = 0; i <= 320; i++) expect(Math.abs(energy(sol.at((i / 100) * T)) - E0) / Math.abs(E0)).toBeLessThanOrEqual(1e-9);
  });

  it('terminal events stop the integration exactly there', () => {
    // a ball dropped from 2 m lands at √(2h/g)
    const g = 9.81, h = 2;
    const sol = solveOde((_t, y, d) => ((d[0] = y[1]), (d[1] = -g)), 0, 10, [h, 0], {
      rtol: 1e-10,
      atol: 1e-12,
      events: [{ g: (_t, y) => y[0], direction: 'down', terminal: true }],
    });
    expect(Math.abs(sol.tEnd - Math.sqrt((2 * h) / g))).toBeLessThanOrEqual(1e-13);
    expect(() => sol.at(sol.tEnd + 0.01)).toThrow(/不在求解区间/);
  });

  it('fails loudly instead of returning a wrong curve', () => {
    // y' = y², y(0) = 1 blows up at t = 1
    expect(() => solveOde((_t, y, d) => (d[0] = y[0] * y[0]), 0, 2, [1], { rtol: 1e-10, atol: 1e-12 })).toThrow(OdeError);
    expect(() => solveOde((_t, y, d) => (d[0] = Math.sqrt(-1 - y[0])), 0, 1, [0], { rtol: 1e-10, atol: 1e-12 })).toThrow(/不是有限数/);
    expect(() => solveOde(sho(1), 0, 1000, [1, 0], { rtol: 1e-10, atol: 1e-12, maxSteps: 100 })).toThrow(/超过 100 步/);
  });

  it('reports stiffness', () => {
    const sol = solveOde((t, y, d) => (d[0] = -1e4 * (y[0] - Math.cos(t))), 0, 1, [0], { rtol: 1e-6, atol: 1e-9 });
    expect(sol.stiff).toBe(true);
    expect(solveOde(sho(1), 0, 10, [1, 0], { rtol: 1e-10, atol: 1e-12 }).stiff).toBe(false);
  });
});

describe('Levenberg–Marquardt against the NIST StRD certified values', () => {
  const all = datasets(new URL('./numeric/nist', import.meta.url).pathname);
  // log relative error: the number of agreeing significant digits
  const lre = (got: number, want: number) => -Math.log10(Math.abs(got - want) / Math.abs(want));
  const run = (d: (typeof all)[number], k: number) =>
    levmar({ model: (i, p) => d.model(i, p), x: d.y.map((_, i) => i), y: d.y, names: d.certified.map((_, j) => `b${j + 1}`) }, { starts: [d.starts[k]] });

  for (const d of all.filter((d) => d.difficulty !== 'Higher')) {
    for (const k of [0, 1]) {
      if (d.name === 'MGH17' && k === 0) continue; // below
      it(`${d.name} (${d.difficulty}), start ${k + 1}: ≥ 6 digits`, () => {
        const r = run(d, k);
        d.certified.forEach((c, j) => expect(lre(r.p[j], c), `b${j + 1}`).toBeGreaterThanOrEqual(6));
        // the certified standard deviations come from s²(JᵀJ)⁻¹ — our covariance without σ;
        // Lanczos1's residuals (~1e-13) sit at the rounding of its data, so s² has only ~3 digits there
        const digits = d.name === 'Lanczos1' ? 2.5 : 6;
        d.certifiedSd.forEach((c, j) => expect(lre(r.stderr[j], c), `sd(b${j + 1})`).toBeGreaterThanOrEqual(digits));
        expect(r.absoluteSigma).toBe(false);
      });
    }
  }

  it('MGH17 start 1 ("difficult for some very good algorithms", NIST) is reported, not answered wrongly', () => {
    const d = all.find((x) => x.name === 'MGH17')!;
    expect(() => run(d, 0)).toThrow(FitError);
    expect(() => run(d, 0)).toThrow(/没有收敛[\s\S]*几乎可以互相抵消/);
    // with a second start the best converged result wins
    const r = levmar({ model: (i, p) => d.model(i, p), x: d.y.map((_, i) => i), y: d.y }, { starts: d.starts });
    d.certified.forEach((c, j) => expect(lre(r.p[j], c)).toBeGreaterThanOrEqual(6));
    expect(r.start).toBe(1);
    expect(r.failures.map((f) => f.start)).toEqual([0]);
  });

  it('higher difficulty: a converged answer is always right (to 6 digits); otherwise an error', () => {
    for (const d of all.filter((x) => x.difficulty === 'Higher')) {
      for (const k of [0, 1]) {
        let r;
        try {
          r = run(d, k);
        } catch (e) {
          expect(e).toBeInstanceOf(FitError);
          continue;
        }
        d.certified.forEach((c, j) => expect(lre(r.p[j], c), `${d.name} start ${k + 1} b${j + 1}`).toBeGreaterThanOrEqual(6));
      }
    }
  });
});

describe('fitted uncertainties', () => {
  // seeded noise: mulberry32 + Box–Muller
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = (u: () => number) => () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());

  it('coverage: the true value lies within ±1σ in 68.3 % of repeated experiments (±3 binomial s.d.)', () => {
    const truth = [1, 0.4, 3, 0.3];
    const model = (x: number, p: Float64Array) => p[0] * Math.exp(-p[1] * x) * Math.cos(p[2] * x + p[3]);
    const x = Array.from({ length: 40 }, (_, i) => (i * 5) / 39);
    const sigma = 0.05;
    const noise = gauss(rng(0x5eed));
    const trials = 1000;
    const hits = { absolute: [0, 0, 0, 0], scaled: [0, 0, 0, 0] };
    for (let k = 0; k < trials; k++) {
      const y = x.map((xi) => model(xi, Float64Array.from(truth)) + sigma * noise());
      const a = levmar({ model, x, y, sigma: x.map(() => sigma) }, { starts: [[0.8, 0.5, 2.9, 0.2]] });
      const s = levmar({ model, x, y }, { starts: [[0.8, 0.5, 2.9, 0.2]] });
      truth.forEach((v, j) => {
        if (Math.abs(a.p[j] - v) <= a.stderr[j]) hits.absolute[j]++;
        if (Math.abs(s.p[j] - v) <= s.stderr[j]) hits.scaled[j]++;
      });
    }
    const tol = 3 * Math.sqrt((0.6827 * 0.3173) / trials);
    for (const j of [0, 1, 2, 3]) {
      expect(Math.abs(hits.absolute[j] / trials - 0.6827), `absolute σ, p${j + 1}`).toBeLessThanOrEqual(tol);
      // with σ estimated from 36 degrees of freedom the expected coverage is P(|t₃₆| < 1) = 0.6763
      expect(Math.abs(hits.scaled[j] / trials - 0.6763), `scaled, p${j + 1}`).toBeLessThanOrEqual(tol);
    }
  }, 60000);

  it('parameters the data cannot separate are reported as undetermined', () => {
    // A·exp(−(t − t0)/τ) with both A and t0: only A·exp(t0/τ) is determined
    const x = Array.from({ length: 20 }, (_, i) => i / 4);
    const y = x.map((v) => 2 * Math.exp(-v / 1.5));
    expect(() =>
      levmar({ model: (v, p) => p[0] * Math.exp(-(v - p[1]) / p[2]), x, y, names: ['A', 't0', 'tau'] }, { starts: [[1, 0.3, 1]] }),
    ).toThrow(/参数无法确定[\s\S]*A、t0/);
  });

  it('PDG rounding of value(uncertainty)', () => {
    expect(formatUncertain(0.45213, 0.0071).short).toBe('0.452(7)');
    expect(formatUncertain(0.45213, 0.0031).short).toBe('0.4521(31)');
    expect(formatUncertain(0.45213, 0.00354).short).toBe('0.4521(35)');
    expect(formatUncertain(0.45213, 0.00355).short).toBe('0.452(4)');
    expect(formatUncertain(0.45213, 0.0097).short).toBe('0.452(10)');
    expect(formatUncertain(12.34, 1.5).short).toBe('12.3(15)');
    expect(formatUncertain(1234.5, 56)).toMatchObject({ value: '1230', unc: '60', short: '1230(60)' });
    expect(formatUncertain(5.5015643e-4, 7.2668688e-6)).toMatchObject({ short: '5.50(7)', exponent: -4 });
    expect(formatUncertain(5.5015643e-4, 3.2668688e-6)).toMatchObject({ short: '5.502(33)', exponent: -4 });
    expect(formatUncertain(-2.5, 0.12).short).toBe('-2.50(12)');
  });
});

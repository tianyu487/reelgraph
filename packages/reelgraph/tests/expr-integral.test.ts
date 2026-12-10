/**
 * integral(f, u, a, b) in expressions, and `integrals` of tabulated data in the model (GAPS.md G14).
 * Reference values: closed forms, hand-computed trapezoid sums, and Python (numpy / exact fractions)
 * values pasted as literals (the script is described next to each).
 */
import { describe, expect, it } from 'vitest';
import { compileModel, formatTemplate, ModelError, type ModelInput } from '../src/core/expr';
import { constantQuantity } from '../src/core/expr/frame';

const rel = (got: number, want: number, tol: number) => expect(Math.abs(got - want)).toBeLessThanOrEqual(tol * Math.abs(want));

/** One derived quantity `out` = src, its value (SI) and dims. */
function value(src: string, params: ModelInput['params'] = {}) {
  const m = compileModel({ params, derived: { out: src } });
  expect(m.errors.map((e) => e.message)).toEqual([]);
  return { v: m.evaluate(0).out, dims: m.quantities.get('out')!.dims, model: m };
}

function errorsOf(input: ModelInput): string[] {
  return compileModel(input).errors.map((e) => e.message);
}

describe('integral(f, u, a, b): closed forms', () => {
  it('a polynomial with units', () => {
    const r = value('integral(x^2, x, 0 m, 2 m)');
    rel(r.v, 8 / 3, 1e-14);
    expect(r.dims).toEqual([3, 0, 0, 0, 0, 0, 0]);
    // ∫₀¹ (3 N/m · x + 2 N) dx = 1.5 J + 2 J
    const w = value('integral(3 N/m * x + 2 N, x, 0 m, 1 m)');
    rel(w.v, 3.5, 1e-14);
    expect(w.dims).toEqual([2, 1, -2, 0, 0, 0, 0]);
    // cubic over a non-symmetric range: [x⁴/4 − x]₋₁³ = (81/4 − 3) − (1/4 + 1)
    rel(value('integral(u^3 - 1, u, -1, 3)').v, 16, 1e-14);
  });

  it('exp and sin with parameters, limits read from quantities', () => {
    const params = { tau: { value: 2, unit: 's' }, T: { value: 3, unit: 's' }, A: { value: 5, unit: 'cm' }, omega: { value: 4, unit: 'rad/s' } };
    const e = value('integral(exp(-u / tau), u, 0 s, T)', params);
    rel(e.v, 2 * (1 - Math.exp(-1.5)), 1e-13);
    expect(e.dims).toEqual([0, 0, 1, 0, 0, 0, 0]);
    // ∫₀^{π/ω} A sin(ω u) du = 2A/ω, in m·s
    const s = value('integral(A * sin(omega * u), u, 0 s, pi / omega)', params);
    rel(s.v, (2 * 0.05) / 4, 1e-13);
    expect(s.dims).toEqual([1, 0, 1, 0, 0, 0, 0]);
    // Gaussian over ±3σ: erf(3/√2)·√(2π) (erf(3/√2) = 0.99730020393673981, mpmath)
    rel(value('integral(exp(-z^2 / 2), z, -3, 3)').v, 0.99730020393673981 * Math.sqrt(2 * Math.PI), 1e-13);
  });

  it('reversed limits give the negative; equal limits give 0', () => {
    rel(value('integral(x^2, x, 2 m, 0 m)').v, -8 / 3, 1e-14);
    expect(value('integral(x^2, x, 1 m, 1 m)').v).toBe(0);
  });

  it('a jump inside the range (adaptive bisection still meets the tolerance)', () => {
    rel(value('integral(step(x - 0.3), x, 0, 1)').v, 0.7, 1e-12);
  });

  it('nested integrals: the inner limit may be the outer variable', () => {
    // ∫₀¹ ∫₀ᵘ u·v dv du = ∫₀¹ u³/2 du = 1/8, in m⁴
    const r = value('integral(integral(u * v, v, 0 m, u), u, 0 m, 1 m)');
    rel(r.v, 1 / 8, 1e-12);
    expect(r.dims).toEqual([4, 0, 0, 0, 0, 0, 0]);
  });

  it('°C limits: the variable is then an absolute temperature (in K), exactly', () => {
    rel(value('integral(1, T, 20 degC, 30 degC)').v, 10, 1e-13);
    // ∫ T dT from 273.15 K to 283.15 K = (283.15² − 273.15²)/2 = 2781.5 K²
    const r = value('integral(T, T, 0 degC, 10 degC)');
    rel(r.v, 2781.5, 1e-13);
    expect(r.dims).toEqual([0, 0, 0, 0, 2, 0, 0]);
    // in the integrand a °C literal is arithmetic, refused as everywhere
    expect(errorsOf({ derived: { v: 'integral(x + 5 degC, x, 0 K, 1 K)' } }).join()).toMatch(/摄氏温度/);
  });

  it('works in a constant (frame range) and in a plot function with a local variable', () => {
    rel(constantQuantity('integral(1, u, 0 m, 2 m)').value, 2, 1e-15);
    const m = compileModel({});
    const fn = m.expression('objects.p.fn', 'integral(exp(-u), u, 0, x)', { x: [0, 0, 0, 0, 0, 0, 0] });
    expect(fn.errors).toEqual([]);
    rel(fn.run({ x: 1 }) as number, 1 - Math.exp(-1), 1e-14);
    expect(fn.reads).toEqual(['x']);
    // the plot's variable cannot be the integration variable
    const clash = m.expression('objects.p.fn', 'integral(x, x, 0, 1)', { x: [0, 0, 0, 0, 0, 0, 0] });
    expect(clash.errors[0].message).toMatch(/已经有叫 x 的量/);
  });
});

describe('integral(): dependencies', () => {
  it('reads what the integrand and limits read, not the variable', () => {
    const m = compileModel({
      params: { k: { value: 2, unit: 'N/m' }, L: { value: 1, unit: 'm' } },
      derived: { W: 'integral(k * x, x, 0 m, L)', W2: '2 * W' },
    });
    expect(m.errors).toEqual([]);
    expect(m.quantities.get('W')!.reads).toEqual(['k', 'L']);
    expect(m.downstream('L')).toEqual(['W', 'W2']);
    expect(m.upstreamParams('W2').sort()).toEqual(['L', 'k']);
    rel(m.evaluate(0).W, 1, 1e-14);
    const ev = m.evaluator();
    ev.set('L', 3); // W = k L²/2 = 9 J
    rel(ev.at(0).W2, 18, 1e-14);
  });

  it('a derived quantity read in the integrand is computed first; t makes it time-dependent', () => {
    const m = compileModel({ derived: { v: 'integral(c * x, x, 0, 1)', c: '4', w: 'integral(x * t, x, 0, 2)' } });
    expect(m.errors).toEqual([]);
    expect(m.order.indexOf('c')).toBeLessThan(m.order.indexOf('v'));
    rel(m.evaluate(0).v, 2, 1e-14);
    expect(m.quantities.get('w')!.usesTime).toBe(true);
    rel(m.evaluate(1.5).w, 3, 1e-14);
  });
});

describe('integral(): errors', () => {
  it('dimension errors are reported at compile time, with the place', () => {
    const lim = errorsOf({ derived: { v: 'integral(x, x, 0, 1 m)' } });
    expect(lim[0]).toMatch(/derived\.v 第 1 行第 1 列/);
    expect(lim[0]).toMatch(/上下限量纲不同.*0 也要写单位/);
    // inside the integrand x is a length
    const add = errorsOf({ derived: { v: 'integral(x + 1 s, x, 0 m, 1 m)' } });
    expect(add[0]).toMatch(/第 1 行第 12 列/);
    expect(add[0]).toMatch(/不能把 长度.*和 时间.*相加/);
    expect(errorsOf({ derived: { v: 'integral(sin(x), x, 0 m, 1 m)' } })[0]).toMatch(/sin 的参数必须/);
    expect(errorsOf({ derived: { v: 'integral(x < 1, x, 0, 2)' } })[0]).toMatch(/被积式需要一个数/);
    // the result's dimension is checked against a declared unit
    expect(errorsOf({ derived: { v: { expr: 'integral(1 N, x, 0 m, 1 m)', unit: 'N' } } })[0]).toMatch(/声明的单位 N/);
  });

  it('the variable must be a new name', () => {
    const params = { A: { value: 1 } };
    expect(errorsOf({ params, derived: { v: 'integral(A * 2, A, 0, 1)' } })[0]).toMatch(/已经有叫 A 的量，积分变量要用一个新名字/);
    expect(errorsOf({ derived: { v: 'integral(t, t, 0 s, 1 s)' } })[0]).toMatch(/已经有叫 t 的量/);
    expect(errorsOf({ derived: { w: '1', v: 'integral(w, w, 0, 1)' } })[0]).toMatch(/已经有叫 w 的量/);
    expect(errorsOf({ derived: { v: 'integral(pi, pi, 0, 1)' } })[0]).toMatch(/pi 是常数/);
    expect(errorsOf({ derived: { v: 'integral(integral(x, x, 0, 1), x, 0, 1)' } })[0]).toMatch(/外层的积分已经用 x/);
    expect(errorsOf({ derived: { v: 'integral(x, 2, 0, 1)' } })[0]).toMatch(/第 2 个参数是积分变量/);
    expect(errorsOf({ derived: { v: 'integral(x, x, 0)' } })[0]).toMatch(/integral 要写成 .* 3 个参数/);
    // the variable is not visible in the limits or outside the integrand
    expect(errorsOf({ derived: { v: 'integral(x, x, 0, x)' } })[0]).toMatch(/没有 x 这个量/);
    expect(errorsOf({ derived: { v: 'integral(x, x, 0, 1) + x' } })[0]).toMatch(/没有 x 这个量/);
    // a quantity may not be named like a function
    expect(errorsOf({ params: { integral: { value: 1 } } })[0]).toMatch(/保留的名字/);
  });

  it('a divergent integral is refused with where it is, not given a number', () => {
    const caught = (src: string) => {
      const m = compileModel({ derived: { v: src } });
      expect(m.errors).toEqual([]);
      try {
        m.evaluate(0);
      } catch (e) {
        expect(e).toBeInstanceOf(ModelError);
        return (e as ModelError).message;
      }
      return 'no error';
    };
    // bisection closes in on x = 0 until 1/x overflows there: the division names the variable's value
    expect(caught('integral(1 / x, x, 0 m, 1 m)')).toMatch(/^derived\.v 第 1 行第 10 列：除法的结果是 \+∞（积分变量 x = \d.*e-\d+ m 处）/);
    // ∫₀¹ x^−0.99 is integrable but too singular: refused where x^−0.99 overflows
    expect(caught('integral(x^-0.99, x, 0, 1)')).toMatch(/乘方的结果是 \+∞（积分变量 x = /);
    // too fast an oscillation for 2000 subintervals: refused by the quadrature, located at the integral
    expect(caught('integral(sin(1e7 * x), x, 0, 1)')).toMatch(/^derived\.v 第 1 行第 1 列：对 x 从 0 到 1 积分：积分在 2000 个子区间内未达到精度/);
    // an integrable endpoint singularity is fine: ∫₀¹ x^−1/2 dx = 2
    rel(value('integral(1 / sqrt(x), x, 0, 1)').v, 2, 1e-12);
  });

  it('an error in the integrand names the value of the variable', () => {
    const m = compileModel({ derived: { v: 'integral(sqrt(x - 0.5 m), x, 0 m, 1 m)' } });
    expect(() => m.evaluate(0)).toThrow(/sqrt 的参数不能是负数.*（积分变量 x = 0\.\d+ m 处）/);
  });
});

// ---- integrals of tabulated data -------------------------------------------------------------
// r02-like synthetic data: EQE of two devices on a 5 nm grid, a photon flux on a 3.5 nm grid.
const lam1 = Array.from({ length: 31 }, (_, k) => 700 + 5 * k);
const eqe1 = [0.8699, 0.8699, 0.8698, 0.8696, 0.8694, 0.8689, 0.8681, 0.8666, 0.8642, 0.8599, 0.8525, 0.84, 0.8191, 0.7849, 0.7318, 0.6545, 0.5528, 0.435, 0.3172, 0.2155, 0.1382, 0.0851, 0.0509, 0.03, 0.0175, 0.0101, 0.0058, 0.0034, 0.0019, 0.0011, 0.0006];
const eqe3 = [0.87, 0.87, 0.87, 0.87, 0.8699, 0.8699, 0.8698, 0.8696, 0.8693, 0.8687, 0.8676, 0.8655, 0.8616, 0.8544, 0.8412, 0.8177, 0.7772, 0.7113, 0.614, 0.4891, 0.3544, 0.234, 0.1431, 0.083, 0.0465, 0.0255, 0.0138, 0.0075, 0.004, 0.0022, 0.0012];
const lam2 = Array.from({ length: 46 }, (_, k) => 695 + 3.5 * k);
const flux = [3.2361e18, 3.3109e18, 3.4152e18, 3.5312e18, 3.6379e18, 3.7161e18, 3.7535e18, 3.7475e18, 3.7064e18, 3.6472e18, 3.5916e18, 3.5609e18, 3.5705e18, 3.6261e18, 3.7221e18, 3.843e18, 3.9667e18, 4.0701e18, 4.1348e18, 4.1516e18, 4.1232e18, 4.0632e18, 3.9934e18, 3.9384e18, 3.9194e18, 3.949e18, 4.028e18, 4.1452e18, 4.2795e18, 4.4055e18, 4.4995e18, 4.5451e18, 4.5379e18, 4.4864e18, 4.4101e18, 4.3348e18, 4.2866e18, 4.2852e18, 4.339e18, 4.4428e18, 4.5792e18, 4.7224e18, 4.8445e18, 4.9227e18, 4.9444e18, 4.9111e18];
const dEQE = eqe3.map((v, i) => v - eqe1[i]);
const data: ModelInput['data'] = {
  eqe: { columns: { lambda: { unit: 'nm', values: lam1 }, eqe1: { unit: '', values: eqe1 }, eqe3: { unit: '', values: eqe3 }, dEQE: { unit: '', values: dEQE } } },
  am15: { columns: { lambda: { unit: 'nm', values: lam2 }, flux: { unit: 'm^-2 s^-1 nm^-1', values: flux } } },
};
const q = { value: 1.602176634e-19, unit: 'C', source: 'SI 2019 (exact)' };
/**
 * ∫ ΔEQE·flux dλ over the overlap [700, 850] nm, in m⁻² s⁻¹: exact for the two straight-line curves,
 * computed in Python with fractions.Fraction from the decimals as written (merged knots, Simpson on each
 * piece, all rational): 4.380114716113095e19. A numpy check, np.trapezoid of np.interp products on
 * 3 000 001 points, gives 4.380114716113037e19 (relative difference 1.3e-14).
 */
const PRODUCT = 4.380114716113095e19;

describe('integrals of tabulated data', () => {
  it('one column: the trapezoid sum, by hand and against numpy', () => {
    // by hand: rows (0, 0), (1, 2), (3, 2), (4, 0) → 1 + 4 + 1 = 6 (m·s)
    const m = compileModel({
      data: { d: { columns: { x: { unit: 'm', values: [0, 1, 3, 4] }, y: { unit: 's', values: [0, 2, 2, 0] } } } },
      integrals: { area: { data: 'd', x: 'x', y: 'y' }, part: { data: 'd', x: 'x', y: 'y', from: '0.5 m', to: '3.5 m' } },
    });
    expect(m.errors).toEqual([]);
    const v = m.evaluate(0);
    expect(v.area).toBe(6);
    // 0.5…1: (1 + 2)/2·0.5 = 0.75; 1…3: 4; 3…3.5: (2 + 1)/2·0.5 = 0.75
    expect(v.part).toBe(5.5);
    expect(m.quantities.get('area')!.dims).toEqual([1, 0, 1, 0, 0, 0, 0]);
    expect(m.quantities.get('area')!.kind).toBe('integral');
    // numpy: np.trapezoid(eqe3 - eqe1, lam1) = 10.437250000000002 nm (exactly 10.43725 nm with fractions)
    const e = compileModel({ data, integrals: { dif: { data: 'eqe', x: 'lambda', y: 'eqe3 - eqe1' }, col: { data: 'eqe', x: 'lambda', y: 'dEQE' } } });
    expect(e.errors).toEqual([]);
    const ev = e.evaluate(0);
    rel(ev.dif, 10.43725e-9, 1e-14);
    rel(ev.col, 10.43725e-9, 1e-14);
  });

  it('a decreasing x column is read backwards (same value)', () => {
    const rev: ModelInput['data'] = { r: { columns: { x: { unit: 'm', values: [4, 3, 1, 0] }, y: { unit: 's', values: [0, 2, 2, 0] } } } };
    const m = compileModel({ data: rev, integrals: { area: { data: 'r', x: 'x', y: 'y' } } });
    expect(m.errors).toEqual([]);
    expect(m.evaluate(0).area).toBe(6);
  });

  it('ΔEQE × photon flux on two grids, exact; the gain as a current density in a label', () => {
    const m = compileModel({
      params: { q },
      data,
      integrals: {
        photons: { data: 'eqe', x: 'lambda', y: 'eqe3 - eqe1', times: { data: 'am15', y: 'flux' }, label: '增益的光子数' },
        window: { data: 'eqe', x: 'lambda', y: 'dEQE', times: { data: 'am15', y: 'flux' }, from: '720 nm', to: '0.8125 um' },
      },
      derived: { gain: { expr: 'q * photons', unit: 'mA/cm^2' } },
    });
    expect(m.errors).toEqual([]);
    const v = m.evaluate(0);
    rel(v.photons, PRODUCT, 1e-13);
    expect(m.quantities.get('photons')!.dims).toEqual([-2, 0, -1, 0, 0, 0, 0]);
    // the same, Fraction-exact, over [720, 812.5] nm: 4.120194296135714e19
    rel(v.window, 4.120194296135714e19, 1e-13);
    // q × PRODUCT = 0.7017717452395944 mA/cm² (Python, exact fractions)
    rel(v.gain, 7.017717452395944, 1e-13); // SI: A/m²
    expect(formatTemplate('+{gain in mA/cm^2:.2f}', m, v)).toBe('+0.70\u202fmA/cm²');
    expect(m.quantities.get('gain')!.reads).toEqual(['q', 'photons']);
  });

  it('the integral follows a parameter in its integrand and limits', () => {
    const m = compileModel({
      params: { s: { value: 2 }, hi: { value: 3, unit: 'm' } },
      data: { d: { columns: { x: { unit: 'm', values: [0, 1, 3, 4] }, y: { unit: 's', values: [0, 2, 2, 0] } } } },
      integrals: { a: { data: 'd', x: 'x', y: 's * y', to: 'hi', unit: 'm*s' } },
    });
    expect(m.errors).toEqual([]);
    expect(m.quantities.get('a')!.reads).toEqual(['s', 'hi']);
    expect(m.evaluate(0).a).toBe(10); // 2 × (1 + 4)
    const ev = m.evaluator();
    ev.set('s', 3);
    ev.set('hi', 4);
    expect(ev.at(0).a).toBe(18);
  });

  it('errors: units, columns, ranges, order, where', () => {
    const d: ModelInput['data'] = {
      d: { columns: { x: { unit: 'm', values: [0, 1, 1, 4] }, y: { unit: 's', values: [0, 2, 2, 0] }, g: { unit: 'text', values: [0, 0, 0, 0] } } },
      ok: { columns: { x: { unit: 'm', values: [0, 1, 3, 4] }, y: { unit: 's', values: [0, 2, 2, 0] }, z: { unit: 's', values: [1, 1, 1, 1] } } },
      other: { columns: { w: { unit: 's', values: [0, 1] }, y: { unit: '', values: [1, 1] } } },
    };
    const e = (integrals: ModelInput['integrals'], extra: Partial<ModelInput> = {}) => errorsOf({ data: d, integrals, ...extra }).join('\n');
    expect(e({ a: { data: 'd', x: 'x', y: 'y' } })).toMatch(/integrals\.a\.x：x 列要严格单调.*第 2 行（x = 1 m） 和第 3 行（x = 1 m）/);
    expect(e({ a: { data: 'nope', x: 'x', y: 'y' } })).toMatch(/integrals\.a\.data：没有名为 nope 的数据/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'q' } })).toMatch(/没有 q 这个量/);
    expect(e({ a: { data: 'd', x: 'g', y: 'y' } })).toMatch(/"g" 是文字列/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y + x' } })).toMatch(/不能把 时间.*和 长度.*相加/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y', from: '1 s' } })).toMatch(/积分限要和 x 列（x）一样是 长度/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y', unit: 's' } })).toMatch(/声明的单位 s 是 时间.*但积分是/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y', times: { data: 'other', x: 'w', y: 'y' } } })).toMatch(/两条曲线的 x 量纲不同/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y', where: { x: [null, '2 m'] } } })).toMatch(/where 要在编译模型之前由图示选出行/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'z' } }, { params: { z: { value: 1, unit: 's' } } })).toMatch(/"z" 既是数据 ok 的列，又是模型里的量/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y * t' } })).toMatch(/既是数据|不能读随时间变化的量 t/);
    expect(e({ a: { data: 'ok', x: 'x', y: 'y' }, b: { data: 'ok', x: 'x', y: 'y' } }, { derived: { a: '1' } })).toMatch(/已经有叫 a 的量/);
    // a limit outside the data is refused at evaluation (no extrapolation)
    const m = compileModel({ data: d, integrals: { a: { data: 'ok', x: 'x', y: 'y', to: '5 m' } } });
    expect(m.errors).toEqual([]);
    expect(() => m.evaluate(0)).toThrow(/integrals\.a：积分无法计算.*积分限 5 不在数据范围 \[0, 4\] 内（不外推）/);
    // a non-finite integrand value names its row
    const nan = compileModel({ data: { n: { columns: { x: { unit: 'm', values: [0, 1, 2] }, y: { unit: '', values: [1, NaN, 1] } }, rows: [10, 12, 15] } }, integrals: { a: { data: 'n', x: 'x', y: 'y' } } });
    expect(() => nan.evaluate(0)).toThrow(/数据 n 第 12 行的被积值是 NaN/);
  });

  it('a cycle through an integral is reported', () => {
    const m = compileModel({ data: { d: { columns: { x: { unit: 'm', values: [0, 1] }, y: { unit: '', values: [1, 1] } } } }, integrals: { a: { data: 'd', x: 'x', y: 'y * b' } }, derived: { b: 'a / 1 m' } });
    expect(m.errors.map((e) => e.message).join()).toMatch(/循环依赖/);
  });
});

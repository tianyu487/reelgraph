/**
 * Units and functions added for the replica gaps (examples/replicas/GAPS.md):
 * % and ‰ (G7), °C (G40), mrad and counts (G18), years / ka / Ma / Ga (G29),
 * units written with spaces (G11), '0 1/week' (G8), step / if / piecewise (G10, G21),
 * hyperbolic functions (G55). Expected values are worked out by hand or with mpmath
 * (quoted next to each literal).
 */
import { describe, expect, it } from 'vitest';
import {
  analyze,
  compile,
  compileModel,
  constantQuantity,
  ExprError,
  fromSI,
  fromSIDelta,
  locate,
  param,
  parseExpr,
  parseScale,
  parseUnit,
  toSI,
  toSIDelta,
  type Dims,
} from '../src/core/expr';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);

const ONE: Dims = [0, 0, 0, 0, 0, 0, 0];
const L: Dims = [1, 0, 0, 0, 0, 0, 0];
const T: Dims = [0, 0, 1, 0, 0, 0, 0];
const TEMP: Dims = [0, 0, 0, 0, 1, 0, 0];

/** Evaluates an expression; names are given in SI with their dimension. */
function value(src: string, names: Record<string, [number, Dims]> = {}): number | boolean {
  const node = parseExpr(src);
  const { errors, types } = analyze(node, (n) => (names[n] ? { kind: 'num', dims: names[n][1] } : undefined));
  if (errors.length) throw errors[0];
  return compile(node, (n) => (types.get(n) as { dims?: Dims } | undefined)?.dims)((n) => names[n][0]);
}

/** The dimension of an expression. */
function dimsOf(src: string, names: Record<string, Dims> = {}): Dims | 'bool' | null {
  const { type } = analyze(parseExpr(src), (n) => (names[n] ? { kind: 'num', dims: names[n] } : undefined));
  return type ? (type.kind === 'bool' ? 'bool' : type.dims) : null;
}

/** The first error with its column, or 'ok'. */
function problem(src: string, names: Record<string, Dims> = {}): string {
  try {
    const node = parseExpr(src);
    const { errors } = analyze(node, (n) => (names[n] ? { kind: 'num', dims: names[n] } : undefined));
    if (!errors.length) return 'ok';
    return `${locate(src, errors[0].span.start).col}: ${errors[0].message}`;
  } catch (err) {
    if (!(err instanceof ExprError)) throw err;
    return `${locate(src, err.span.start).col}: ${err.message}`;
  }
}

/** The error of evaluating, or 'ok'. */
function runError(src: string, names: Record<string, [number, Dims]> = {}): string {
  try {
    value(src, names);
    return 'ok';
  } catch (err) {
    return (err as Error).message;
  }
}

describe('% and other dimensionless units (G7, G18)', () => {
  it('reads % as 1/100 with or without a space', () => {
    expect(value('50 %')).toBe(0.5);
    expect(value('50%')).toBe(0.5);
    expect(value('12.5 %')).toBe(0.125); // 12.5/100, exact in binary
    expect(value('3 ‰')).toBe(0.003); // 3/1000: one correctly rounded division
    expect(value('2 ppm')).toBe(2e-6);
    expect(dimsOf('50 %')).toEqual(ONE);
    expect(value('50 % + 0.25')).toBe(0.75);
    expect(value('x * 20 %', { x: [3, L] })).toBe(0.6000000000000001); // 3 * 0.2 in doubles (0.2 = 20/100 rounded)
  });

  it('converts % in parseUnit both ways exactly', () => {
    const pct = parseUnit('%');
    expect(pct).toEqual({ mul: 1, div: 100, dims: ONE });
    expect(toSI(50, pct)).toBe(0.5);
    expect(fromSI(0.5, pct)).toBe(50);
    expect(fromSI(0.07, pct)).toBe(7.000000000000001); // 0.07 * 100 in doubles; formatting rounds this
    expect(parseUnit('%/min').dims).toEqual([0, 0, -1, 0, 0, 0, 0]);
    expect(problem('%')).toBe('1: "%" 是单位，要跟在数后面，例如 50 %');
  });

  it('has mrad and counts', () => {
    expect(value('5 mrad')).toBe(0.005);
    expect(value('5 μrad')).toBe(5e-6);
    expect(value('5 urad')).toBe(5e-6);
    expect(dimsOf('5 mrad')).toEqual(ONE);
    expect(value('120 counts')).toBe(120);
    expect(value('120 cts')).toBe(120);
    expect(value('2.5 kcts')).toBe(2500);
    expect(toSI(3, parseUnit('kcts/s'))).toBe(3000);
    expect(parseUnit('kcts/s').dims).toEqual(parseUnit('Hz').dims);
  });
});

describe('years and geological ages (G29)', () => {
  // the Julian year: 365.25 × 86400 s = 31 557 600 s
  it('uses the Julian year exactly', () => {
    expect(value('1 yr')).toBe(31557600);
    expect(value('1 ka')).toBe(31557600000);
    expect(value('1 kyr')).toBe(31557600000);
    expect(value('2 Ma')).toBe(63115200000000);
    expect(value('1 Myr')).toBe(31557600000000);
    expect(value('4.5 Ga')).toBe(1.420092e17); // 4.5 × 31 557 600 × 1e9 = 142 009 200 000 000 000
    expect(value('1 Gyr')).toBe(31557600000000000);
    expect(value('1 yr') === value('365.25 d')).toBe(true);
    expect(fromSI(value('3 Ma') as number, parseUnit('ka'))).toBe(3000);
    expect(dimsOf('1 Ma')).toEqual(T);
    expect(dimsOf('1 mA')).toEqual([0, 0, 0, 1, 0, 0, 0]); // milliampere, not mega-annum
  });

  it('has no bare "a", which would hide a missing *', () => {
    expect(problem('2 a', { a: ONE })).toMatch(/"a" 不是认识的单位；如果是要相乘，请写成 2 \* a/);
  });
});

describe('units with spaces, as journals write them (G11)', () => {
  it('reads a space as multiplication in a unit string', () => {
    expect(parseUnit('mA cm^-2')).toEqual({ mul: 1e4, div: 1000, dims: [-2, 0, 0, 1, 0, 0, 0] });
    expect(toSI(20, parseUnit('mA cm^-2'))).toBe(200); // 20 mA/cm² = 200 A/m²
    expect(toSI(20, parseUnit('mA cm^-2'))).toBe(toSI(20, parseUnit('mA/cm^2')));
    expect(toSI(150, parseUnit('mAh g^-1'))).toBe(540000); // 150 × 3.6 C / 1e-3 kg
    expect(parseUnit('W m^-2 K^-1').dims).toEqual([0, 1, -3, 0, -1, 0, 0]);
    expect(parseUnit('kg m/s^2').dims).toEqual(parseUnit('N').dims);
    expect(parseUnit('m / s').dims).toEqual(parseUnit('m/s').dims);
    expect(parseUnit('kg·m·s⁻²').dims).toEqual(parseUnit('N').dims);
    expect(toSI(1, parseUnit('cm⁻¹'))).toBe(100);
    expect(toSI(1, parseUnit('m^−1'))).toBe(1); // the minus sign U+2212
  });

  it('refuses a space after /', () => {
    expect(() => parseUnit('J/kg K')).toThrow('单位 "J/kg K" 在 / 后面又用空格相乘，含义不明确：请写成 J/kg/K（/ 后面都在分母）或 J kg^-1 K^-1');
    expect(() => parseUnit('m s')).not.toThrow();
    expect(() => parseUnit('m  foo')).toThrow('不认识的单位 "foo"');
  });

  it('continues a unit after a number across a space only before an exponent', () => {
    expect(value('20 mA cm^-2')).toBe(200);
    expect(value('5 W m^-2 K^-1')).toBe(5);
    expect(dimsOf('5 W m^-2 K^-1')).toEqual([0, 1, -3, 0, -1, 0, 0]);
    expect(value('150 mAh g⁻¹')).toBe(540000);
    expect(value('5 cm²')).toBe(0.0005);
    expect(value('2 cm⁻¹')).toBe(200);
    // unchanged: "2 cm" alone, "3 cm / m" divides by the name m, "2 s*k" multiplies by k
    expect(value('2 cm')).toBe(0.02);
    expect(parseExpr('3 cm / m').k).toBe('bin');
    expect(parseExpr('2 s*k').k).toBe('bin');
    // without an exponent the second word could be a name: still an error
    expect(problem('2 m g', { g: ONE })).toMatch(/^5: 这里缺少运算符/);
    expect(problem('2 mA/cm^2 s^-1')).toMatch(/^11: 单位在 \/ 后面又用空格相乘，含义不明确/);
  });
});

describe("'0 1/week' (G8)", () => {
  it('reads 1/unit after a number', () => {
    expect(value('0 1/week')).toBe(0);
    expect(value('2 1/week')).toBe(2 / 604800);
    expect(value('2 1/week')).toBe(value('2 week^-1'));
    expect(dimsOf('0 1/week')).toEqual([0, 0, -1, 0, 0, 0, 0]);
    expect(value('3 1/s')).toBe(3);
    expect(problem('2 1/foo')).toBe('5: "foo" 不是认识的单位（倒数单位写成 2 1/s 或 2 s^-1）');
  });

  it('works as a fit start value', () => {
    const r = compileModel({
      data: { d: { columns: { t: { unit: 'week', values: [0, 1, 2, 3] }, y: { unit: '', values: [1, 2, 3, 4] } } } },
      fits: { f: { data: 'd', x: 't', y: 'y', model: 'a + b * t', params: { a: '0', b: '0 1/week' } } },
    } as never);
    expect(r.errors.map((e) => e.message)).toEqual([]);
  });
});

describe('degrees Celsius (G40)', () => {
  it('reads an absolute temperature with the offset, exactly', () => {
    expect(value('20 degC')).toBe(293.15);
    expect(value('20 °C')).toBe(293.15);
    expect(value('20°C')).toBe(293.15);
    expect(value('20 ℃')).toBe(293.15);
    expect(value('0 degC')).toBe(273.15);
    expect(value('100 degC')).toBe(373.15);
    // −40 + 273.15 in plain doubles is 233.14999999999998; the sum is taken in decimal and rounded once
    expect(value('-40 degC')).toBe(233.15);
    expect(value('-10 degC')).toBe(263.15);
    expect(value('-(10 degC)')).toBe(263.15);
    expect(value('-273.15 degC')).toBe(0);
    expect(dimsOf('20 degC')).toEqual(TEMP);
    expect(value('30°')).toBe(value('30 deg')); // the degree sign alone is still the angle
  });

  it('allows comparisons and value-passing functions', () => {
    expect(value('T > 20 degC', { T: [300, TEMP] })).toBe(true);
    expect(value('T < -5 degC', { T: [268, TEMP] })).toBe(true); // −5 °C = 268.15 K
    expect(value('T < -5 degC', { T: [268.2, TEMP] })).toBe(false);
    expect(value('max(T, 0 degC)', { T: [250, TEMP] })).toBe(273.15);
    expect(value('clamp(T, 0 degC, 100 degC)', { T: [400, TEMP] })).toBe(373.15);
    expect(value('if(T > 0 degC, T, 0 degC)', { T: [260, TEMP] })).toBe(273.15);
    // an absolute temperature stored in SI (K) is ordinary in arithmetic
    expect(value('T + 5 K', { T: [293.15, TEMP] })).toBe(298.15);
  });

  it('refuses °C in arithmetic, where it would be taken for a difference', () => {
    const msg =
      '是摄氏温度（绝对温度 278.15 K），只能单独写、用于比较，或作 min/max/clamp/if/piecewise 的值；在运算里请用 K：温差 1 °C = 1 K（如 T + 5 K），绝对温度写成 278.15 K';
    expect(problem('T + 5 degC', { T: TEMP })).toBe(`5: 5 degC ${msg}`);
    expect(problem('T - 5 degC', { T: TEMP })).toMatch(/^5: 5 degC 是摄氏温度/);
    expect(problem('2 * 20 degC')).toMatch(/^5: 20 degC 是摄氏温度（绝对温度 293.15 K）/);
    expect(problem('(20 degC)^2')).toMatch(/是摄氏温度/);
    expect(problem('max(20 degC, T) + 1 K', { T: TEMP })).toMatch(/^5: 20 degC 是摄氏温度/);
    expect(problem('sqrt(20 degC)')).toMatch(/是摄氏温度/);
  });

  it('refuses °C inside a compound unit', () => {
    const msg = '°C（degC）是带零点的温度（0 °C = 273.15 K），只能单独作单位；组合单位（如 °C/s、J/°C、°C^2）里的温度只能是温差，请用 K 写，例如 K/s、J/K（温差 1 °C = 1 K）';
    expect(problem('5 degC/s')).toBe(`3: ${msg}`);
    expect(problem('5 J/degC')).toBe(`5: ${msg}`);
    expect(problem('5 degC^2')).toBe(`3: ${msg}`);
    expect(problem('5 m degC^2')).toMatch(/只能单独作单位/);
    expect(() => parseUnit('degC/s', { affine: true })).toThrow(msg);
    expect(() => parseUnit('J/degC', { affine: true })).toThrow(msg);
    expect(() => parseUnit('degC^2', { affine: true })).toThrow(msg);
    expect(() => parseUnit('W m^-2 degC^-1', { affine: true })).toThrow(msg);
  });

  it('gives an offset only to callers that ask for it', () => {
    expect(() => parseUnit('degC')).toThrow(
      '°C（degC）是带零点的温度（0 °C = 273.15 K），这里只能用按比例换算的单位；温度请用 K，温差也用 K（温差 1 °C = 1 K）',
    );
    const c = parseUnit('degC', { affine: true });
    expect(c).toEqual({ mul: 1, div: 1, dims: TEMP, offset: 273.15 });
    expect(parseUnit('°C', { affine: true })).toEqual(c);
    expect(parseUnit('K', { affine: true })).toEqual({ mul: 1, div: 1, dims: TEMP }); // no offset key on ordinary units
    expect(toSI(20, c)).toBe(293.15);
    expect(toSI(-40, c)).toBe(233.15);
    expect(fromSI(293.15, c)).toBe(20);
    expect(fromSI(233.15, c)).toBe(-40);
    expect(fromSI(0, c)).toBe(-273.15);
    expect(fromSI(373.15, c)).toBe(100);
    // differences: no offset
    expect(toSIDelta(5, c)).toBe(5);
    expect(fromSIDelta(5, c)).toBe(5);
    expect(() => toSI(1, c, 2)).toThrow(/只能单独作单位/);
    // every axis tick from −40 to 100 °C in steps of 10 goes to K and back exactly
    for (let x = -40; x <= 100; x += 10) {
      const k = toSI(x, c);
      expect(k).toBe(Number(((x * 100 + 27315) / 100).toFixed(2))); // x + 273.15, exact decimal
      expect(fromSI(k, c)).toBe(x);
    }
    expect(toSI(36.6, c)).toBe(309.75);
    expect(fromSI(309.75, c)).toBe(36.6);
  });

  it('works for parameters, bounds, steps, data and axis ranges', () => {
    const m = compileModel({ params: { T: param(20, 'degC', { min: '-10 degC', max: 100, step: 0.5 }) } });
    expect(m.errors).toEqual([]);
    // value 20 °C, min −10 °C (with unit), max 100 (bare: in the parameter's unit), step 0.5 K (a difference)
    expect(m.quantities.get('T')).toMatchObject({ value: 293.15, min: 263.15, max: 373.15, step: 0.5 });
    const ev = m.evaluator();
    ev.set('T', 37);
    expect(ev.at(0).T).toBe(310.15);
    expect(compileModel({ params: { T: param(200, 'degC', { max: '100 degC' }) } }).errors.map((e) => e.message)).toEqual([
      'params.T.value：值 200 degC 超出范围 [−∞, 100 degC]',
    ]);
    const bad = compileModel({ params: { r: param(1, 'degC/s') } }).errors.map((e) => e.message);
    expect(bad[0]).toMatch(/^params\.r\.unit：°C（degC）是带零点的温度/);
    expect(constantQuantity('-40 degC')).toEqual({ value: 233.15, dims: TEMP });
    expect(() => parseScale('1 degC = 5 mm')).toThrow('比例 "1 degC = 5 mm" 左边是温差，请用 K 写，例如 1 K = 5 mm（温差 1 °C = 1 K）');
    expect(parseScale('1 K = 5 mm').factor).toBe(5);
  });
});

describe('parameter bounds with a unit (fixed while adding %)', () => {
  it('converts a bound written with a dimensionless unit once', () => {
    const m = compileModel({ params: { f: param(50, '%', { min: '10 %', max: 100, step: 1 }), a: param(30, 'deg', { max: '90 deg' }) } });
    expect(m.errors).toEqual([]);
    expect(m.quantities.get('f')).toMatchObject({ value: 0.5, min: 0.1, max: 1, step: 0.01 });
    expect(m.quantities.get('a')!.max).toBe((90 * Math.PI) / 180);
    // a constant expression with a unit is now evaluated (it used to need a plain literal)
    expect(compileModel({ params: { x: param(0, 'cm', { min: '-5 cm', max: '2 * 5 cm' }) } }).quantities.get('x')).toMatchObject({ min: -0.05, max: 0.1 });
  });
});

describe('step, if and piecewise (G10, G21)', () => {
  it('step is Heaviside with 1/2 at 0', () => {
    expect(value('step(-2)')).toBe(0);
    expect(value('step(3)')).toBe(1);
    expect(value('step(0)')).toBe(0.5);
    expect(value('step(-0)')).toBe(0.5);
    expect(value('step(0, 1)')).toBe(1);
    expect(value('step(0, 0)')).toBe(0);
    expect(value('step(1e-300)')).toBe(1);
    // any dimension: the sign of t − t0 does not depend on the unit
    expect(value('step(t - 2 s)', { t: [2, T] })).toBe(0.5);
    expect(value('A * step(t - 2 s)', { t: [2.5, T], A: [3, L] })).toBe(3);
    expect(dimsOf('step(t - 2 s)', { t: T })).toEqual(ONE);
    expect(problem('step(t, 1 s)', { t: T })).toBe('9: step(x, h0) 的 h0（x = 0 处的值）必须是无量纲的数，这里是 时间（s）');
    expect(problem('step()')).toBe('1: step 需要 1 到 2 个参数，这里有 0 个');
  });

  it('if chooses a value and computes only that one', () => {
    expect(value('if(x > 0 m, x, -x)', { x: [-3, L] })).toBe(3);
    expect(problem('if(x > 0, x, -x)', { x: L })).toBe('6: 比较的两边量纲不同：长度（m） 和 无量纲');
    expect(value('if(x != 0, 1 / x, 0)', { x: [0, ONE] })).toBe(0); // no division by zero
    expect(value('if(x < 1, 1 m, 2 m)', { x: [5, ONE] })).toBe(2);
    expect(value('if(x > 0 and x < 1, 1, 0)', { x: [0.5, ONE] })).toBe(1);
    expect(dimsOf('if(x > 0 m, x, 0 m)', { x: L })).toEqual(L);
    expect(dimsOf('if(x > 0, x > 1, x < -1)', { x: ONE })).toBe('bool');
  });

  it('piecewise takes the first true condition, else the last value', () => {
    const src = 'piecewise(x < 0 s, 0 m, x < 1 s, 2 m/s * x, 2 m)';
    expect(value(src, { x: [-1, T] })).toBe(0);
    expect(value(src, { x: [0.25, T] })).toBe(0.5);
    expect(value(src, { x: [1, T] })).toBe(2);
    expect(value(src, { x: [7, T] })).toBe(2);
    expect(dimsOf(src, { x: T })).toEqual(L);
    expect(value('piecewise(1 < 0, 1, 2)')).toBe(2);
  });

  it('checks conditions and dimensions', () => {
    expect(problem('if(x, 1, 2)', { x: ONE })).toBe('4: if 的第 1 个参数应是条件（如 x < 0），这里是 无量纲');
    expect(problem('if(x > 0, 1 m, 2 s)', { x: ONE })).toBe('16: if 的各个值量纲必须相同：长度（m） 和 时间（s）');
    expect(problem('if(x > 0, 1 m, x > 2)', { x: ONE })).toBe('16: if 的各个值量纲必须相同：长度（m） 和 真假判断');
    expect(problem('if(x > 0, 1)', { x: ONE })).toBe('1: if 要写成 if(条件, 条件成立时的值, 否则的值)，这里有 2 个参数');
    expect(problem('if(x > 1 s, 1, 2)', { x: L })).toBe('6: 比较的两边量纲不同：长度（m） 和 时间（s）');
    expect(problem('piecewise(x < 0, 1, x < 1, 2)', { x: ONE })).toBe(
      '1: piecewise 要写成 piecewise(条件1, 值1, 条件2, 值2, …, 其余情况的值)，这里有 4 个参数（最后要有一个“其余情况”的值）',
    );
    expect(problem('piecewise(x < 0, 1 m, x, 2 m, 3 m)', { x: ONE })).toBe('23: piecewise 的第 3 个参数应是条件（如 x < 0），这里是 无量纲');
    expect(problem('piecewise(x < 0, 1 m, x < 1, 2 m, 3)', { x: ONE })).toBe('35: piecewise 的各个值量纲必须相同：长度（m） 和 无量纲');
    expect(problem('if(x > 0, 1, 2) + 1 m', { x: ONE })).toMatch(/不能把 无量纲 和 长度（m） 相加/);
  });
});

describe('hyperbolic functions (G55)', () => {
  // references: mpmath at 30 digits; Math.sinh etc. are within 1 ulp (relative 2.3e-16 at most)
  it('match mpmath', () => {
    expect(rel(value('sinh(0.5)') as number, 0.52109530549374736162)).toBeLessThan(2.3e-16);
    expect(rel(value('cosh(0.5)') as number, 1.1276259652063807852)).toBeLessThan(2.3e-16);
    expect(rel(value('tanh(0.5)') as number, 0.4621171572600097585)).toBeLessThan(2.3e-16);
    expect(rel(value('sinh(-3)') as number, -10.017874927409901899)).toBeLessThan(2.3e-16);
    expect(rel(value('tanh(1e-10)') as number, 1.0000000000000000364e-10)).toBeLessThan(2.3e-16);
    expect(value('tanh(20)')).toBe(1); // 0.9999999999999999915 rounds to 1
    expect(rel(value('asinh(2)') as number, 1.4436354751788103425)).toBeLessThan(2.3e-16);
    expect(rel(value('acosh(2)') as number, 1.3169578969248167086)).toBeLessThan(2.3e-16);
    expect(rel(value('atanh(0.5)') as number, 0.5493061443340548457)).toBeLessThan(2.3e-16);
    expect(value('sinh(0)')).toBe(0);
    expect(value('cosh(0)')).toBe(1);
  });

  it('need dimensionless arguments and stay in their domain', () => {
    expect(problem('tanh(x)', { x: L })).toBe('6: tanh 的参数必须是无量纲的数，这里是 长度（m）');
    expect(problem('sinh(2 s / 1 s)')).toBe('ok');
    expect(runError('acosh(0.5)')).toBe('acosh 的参数必须 ≥ 1，这里是 0.5');
    expect(runError('atanh(1)')).toBe('atanh 的参数必须在 −1 到 1 之间（不含两端），这里是 1');
    expect(runError('cosh(1000)')).toBe('cosh()的结果是 +∞');
  });
});

describe('SI prefixes, molar concentration, tesla, steradian and powers of ten (round 2: G-units)', () => {
  const si = (u: string, v = 1) => toSI(v, parseUnit(u));
  it('prefixes on the coherent units, exact decimal factors, one rounding', () => {
    expect(si('μM')).toBe(1e-3); // mol/m³
    expect(si('mM')).toBe(1);
    expect(si('nM', 5)).toBe(5e-6);
    expect(si('µM', 2.5)).toBe(2.5 / 1000);
    expect(parseUnit('μM')).toEqual({ mul: 1, div: 1000, dims: [-3, 0, 0, 0, 0, 1, 0] });
    expect(parseUnit('M').dims).toEqual([-3, 0, 0, 0, 0, 1, 0]);
    expect(si('nT', 7)).toBe(7e-9);
    expect(si('μT')).toBe(1e-6);
    expect(si('MW', 3)).toBe(3e6);
    expect(si('GHz')).toBe(1e9);
    expect(si('fF')).toBe(1e-15);
    expect(si('μL', 20)).toBe(20 / 1e9);
    expect(si('kmol')).toBe(1000);
    expect(si('mS/cm')).toBe(0.1);
    expect(parseUnit('sr').dims).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(si('W m^-2 sr^-1 μm^-1')).toBe(1e6);
  });
  it('listed symbols win, and units that take no prefix stay as they are', () => {
    expect(si('min')).toBe(60);
    expect(si('pt')).toBe(254 / 720000);
    expect(si('cd')).toBe(1); // candela, not centi-day
    expect(si('ms')).toBe(1e-3);
    expect(() => parseUnit('kmin')).toThrow(/不认识的单位/);
    expect(() => parseUnit('mft')).toThrow(/不认识的单位/);
    expect(() => parseUnit('k%')).toThrow();
  });
  it('a power of ten in front of a unit: 10^-10 A m^2 (columns scaled for printing)', () => {
    for (const u of ['10^-10 A m^2', '10⁻¹⁰ A m²', '1e-10 A m^2', '10^-10 * A m^2']) expect(si(u, 3)).toBeCloseTo(3e-10, 25);
    expect(parseUnit('10^-10 A m^2')).toEqual({ mul: 1, div: 1e10, dims: [2, 0, 0, 1, 0, 0, 0] });
    expect(si('10^3 s')).toBe(1000);
    expect(() => parseUnit('10^-3')).toThrow(/后面要有单位/);
  });
  it('in expressions: numbers with prefixed units', () => {
    const m = compileModel({ params: { c: param(50, 'μM') }, derived: { n: 'c * 2 μL' } });
    expect(m.evaluate(0).n).toBeCloseTo(50e-3 * 2e-9, 25);
  });
});

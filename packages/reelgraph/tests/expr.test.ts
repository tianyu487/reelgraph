import { describe, expect, it } from 'vitest';
import {
  analyze,
  compile,
  compileModel,
  describeDims,
  ExprError,
  formatTemplate,
  formatValue,
  FormatError,
  FrameError,
  locate,
  makeFrame,
  ModelError,
  param,
  parseExpr,
  parseScale,
  parseUnit,
  toSI,
  type Dims,
  type ModelInput,
} from '../src/core/expr';

const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);

/** Evaluates a constant expression (no names). */
function value(src: string): number {
  const node = parseExpr(src);
  const { errors, types } = analyze(node, () => undefined);
  if (errors.length) throw errors[0];
  return compile(node, (n) => (types.get(n) as { dims?: Dims } | undefined)?.dims)(() => NaN) as number;
}

/** The first error of an expression, with its column. */
function problem(src: string, names: Record<string, Dims> = {}): string {
  try {
    const node = parseExpr(src);
    const { errors } = analyze(node, (n) => (names[n] ? { kind: 'num', dims: names[n] } : undefined));
    if (!errors.length) return 'ok';
    const { col } = locate(src, errors[0].span.start);
    return `${col}: ${errors[0].message}`;
  } catch (err) {
    if (!(err instanceof ExprError)) throw err;
    return `${locate(src, err.span.start).col}: ${err.message}`;
  }
}

const L: Dims = [1, 0, 0, 0, 0, 0, 0];
const T: Dims = [0, 0, 1, 0, 0, 0, 0];
const ONE: Dims = [0, 0, 0, 0, 0, 0, 0];

describe('units', () => {
  it('compound units have the right dimension', () => {
    expect(describeDims(parseUnit('N/m').dims)).toBe('劲度系数（kg/s²）');
    expect(describeDims(parseUnit('m/s^2').dims)).toBe('加速度（m/s²）');
    expect(parseUnit('kg*m/s^2').dims).toEqual(parseUnit('N').dims);
    expect(parseUnit('J/kg/K').dims).toEqual([2, 0, -2, 0, -1, 0, 0]); // everything after / is below the line
    expect(parseUnit('1/s').dims).toEqual(parseUnit('Hz').dims);
    expect(parseUnit('rad/s').dims).toEqual(parseUnit('Hz').dims); // angles are dimensionless (SI)
    expect(parseUnit('Ω').dims).toEqual(parseUnit('V/A').dims);
    expect(parseUnit('').dims).toEqual(ONE);
  });

  it('converts by exact decimal definitions, with one rounding', () => {
    // 3 cm is 3 / 100, the double closest to 0.03, not 3 * 0.01
    expect(value('3 cm')).toBe(0.03);
    expect(value('7 cm')).toBe(0.07);
    expect(value('1 in')).toBe(0.0254);
    expect(value('72 pt')).toBe(0.0254);
    expect(value('5 cm^2')).toBe(0.0005);
    expect(value('1 km')).toBe(1000);
    expect(value('2 min')).toBe(120);
    expect(value('1 eV')).toBe(1.602176634e-19);
    expect(rel(value('180 deg'), Math.PI)).toBeLessThan(1e-15);
    expect(value('30°')).toBe(value('30 deg'));
    expect(problem('°')).toMatch(/这里应是一个数、名字或括号/);
    expect(toSI(2, parseUnit('cm'), 2)).toBe(0.0002);
  });

  it('reports unknown units with their place', () => {
    expect(() => parseUnit('N/foo')).toThrow('不认识的单位 "foo"');
    expect(() => parseUnit('m^x')).toThrow('^ 后面应是整数');
    expect(() => parseUnit('m+s')).toThrow('无法识别的字符 "+"');
  });
});

describe('parsing', () => {
  it('follows the usual precedence', () => {
    expect(value('2 + 3 * 4')).toBe(14);
    expect(value('10 - 4 - 3')).toBe(3);
    expect(value('2 ^ 3 ^ 2')).toBe(512);
    expect(value('-2 ^ 2')).toBe(-4);
    expect(value('2 ^ -1')).toBe(0.5);
    expect(value('(1 + 2) * 3')).toBe(9);
    expect(value('2 · 3 × 4')).toBe(24);
    expect(value('5 − 2')).toBe(3);
  });

  it('requires multiplication to be written out', () => {
    expect(problem('A cos(x)', { A: L, x: ONE })).toBe('3: 这里缺少运算符：两个量相乘要写 *，例如 A * cos(x)、2 * pi');
    expect(problem('2pi')).toMatch(/^2: "pi" 不是认识的单位；如果是要相乘，请写成 2 \* pi/);
    expect(problem('2 (3)')).toMatch(/^3: 这里缺少运算符/);
    expect(problem('(a)(b)', { a: ONE, b: ONE })).toMatch(/^4: 这里缺少运算符/);
    expect(problem('a b', { a: ONE, b: ONE })).toMatch(/^3: 这里缺少运算符/);
  });

  it('reads units after numbers, compound only without spaces', () => {
    expect(value('20 N/m')).toBe(20);
    expect(value('9.81 m/s^2')).toBe(9.81);
    expect(value('3 cm/s')).toBe(0.03);
    // "2 s*k": s is a unit, k is not, so it is 2 s times k
    const node = parseExpr('2 s*k');
    expect(node.k).toBe('bin');
    expect(analyze(node, () => ({ kind: 'num', dims: L })).type).toEqual({ kind: 'num', dims: [1, 0, 1, 0, 0, 0, 0] });
    // "3 cm / m" with spaces: divides by the quantity m
    expect(parseExpr('3 cm / m').k).toBe('bin');
    expect(problem('2 foo')).toMatch(/"foo" 不是认识的单位/);
  });

  it('explains common mistakes', () => {
    expect(problem('x ** 2', { x: ONE })).toMatch(/乘方请写 \^/);
    expect(problem('a = b', { a: ONE, b: ONE })).toMatch(/比较是否相等请写 ==/);
    expect(problem('a < b < c', { a: ONE, b: ONE, c: ONE })).toMatch(/比较不能连写/);
    expect(problem('foo(1)')).toMatch(/没有 foo 这个函数/);
    expect(problem('cos')).toMatch(/cos 是函数/);
    expect(problem('(1 + 2')).toMatch(/缺少 右括号/);
    expect(problem('1 + 2)')).toMatch(/多了一个右括号/);
    expect(problem('1 +')).toMatch(/后面缺少一个量/);
    expect(problem('')).toMatch(/表达式是空的/);
    expect(problem('1 # 2')).toMatch(/无法识别的字符 "#"/);
  });

  it('points at the right line and column in multi-line expressions', () => {
    const src = 'A * cos(\n  omega * t + foo)';
    expect(problem(src, { A: L, omega: [0, 0, -1, 0, 0, 0, 0], t: T })).toBe('ok'); // foo unknown is the caller's to report
    const err = (() => {
      try {
        parseExpr('1 +\n  2 +\n  ) ');
      } catch (e) {
        return e as ExprError;
      }
    })()!;
    expect(locate('1 +\n  2 +\n  ) ', err.span.start)).toEqual({ line: 3, col: 3 });
  });
});

describe('dimensions', () => {
  const env = { A: L, t: T, omega: [0, 0, -1, 0, 0, 0, 0] as Dims, phi: ONE, k: [0, 1, -2, 0, 0, 0, 0] as Dims, m: [0, 1, 0, 0, 0, 0, 0] as Dims };
  const typeOf = (src: string) => analyze(parseExpr(src), (n) => ({ kind: 'num', dims: env[n as keyof typeof env] })).type;

  it('infers dimensions', () => {
    expect(typeOf('sqrt(k / m)')).toEqual({ kind: 'num', dims: [0, 0, -1, 0, 0, 0, 0] });
    expect(typeOf('A * cos(omega * t + phi)')).toEqual({ kind: 'num', dims: L });
    expect(typeOf('sqrt(A ^ 2)')).toEqual({ kind: 'num', dims: L });
    expect(typeOf('A ^ (1/2)')).toEqual({ kind: 'num', dims: [0.5, 0, 0, 0, 0, 0, 0] });
    expect(typeOf('A < 3 cm and t > 0 s')).toEqual({ kind: 'bool' });
  });

  it('rejects what does not add up, at the operator', () => {
    expect(problem('A + t', env)).toBe('3: 不能把 长度（m） 和 时间（s） 相加');
    expect(problem('sin(A)', env)).toBe('5: sin 的参数必须是角度（rad、deg）或无量纲的数，这里是 长度（m）');
    expect(problem('A ^ t', env)).toBe('5: 指数必须是无量纲的数，这里是 时间（s）');
    expect(problem('A ^ phi', env)).toMatch(/^5: 有量纲的量（长度（m））只能取常数次方/);
    expect(problem('A < t', env)).toMatch(/^3: 比较的两边量纲不同/);
    expect(problem('max(A, t)', env)).toMatch(/^8: max 的参数量纲必须相同/);
    expect(problem('clamp(A, 0 m)', env)).toMatch(/clamp 需要 3 个参数，这里有 2 个/);
    expect(problem('A and t', env)).toMatch(/and 两边都必须是真假判断/);
    expect(problem('(A < 1 m) + 1', env)).toMatch(/需要一个数，这里是真假判断/);
    expect(problem('ln(A)', env)).toMatch(/ln 的参数必须是无量纲的数/);
  });

  it('one mistake gives one message', () => {
    const { errors } = analyze(parseExpr('(A + t) * 2 + 3 s'), (n) => ({ kind: 'num', dims: env[n as keyof typeof env] }));
    expect(errors).toHaveLength(1);
  });
});

describe('evaluation', () => {
  const spring: ModelInput = {
    params: {
      m: param(0.5, 'kg', { min: 0.1, max: 2 }),
      k: param(20, 'N/m', { min: 1, max: 100 }),
      A: param(0.03, 'm', { min: 0, max: 0.04, show: 'cm' }),
      phi: param(0, 'rad', { min: '-pi', max: 'pi' }),
      L0: param(0.06, 'm', { min: 0.06, max: 0.08 }),
    },
    derived: {
      x: 'A * cos(omega * t + phi)',
      omega: 'sqrt(k / m)',
      T: { expr: '2 * pi / omega', unit: 's' },
      blockLeft: 'L0 + x',
    },
  };

  it('matches values computed independently, to 1e-12', () => {
    const model = compileModel(spring);
    expect(model.errors).toEqual([]);
    const omega = Math.sqrt(20 / 0.5);
    for (const t of [0, 0.1, 0.25, 0.5, 1, 3.7]) {
      const v = model.evaluate(t);
      expect(rel(v.omega, omega)).toBeLessThan(1e-12);
      expect(rel(v.T, 2 * Math.PI * Math.sqrt(0.5 / 20))).toBeLessThan(1e-12);
      expect(Math.abs(v.x - 0.03 * Math.cos(omega * t))).toBeLessThan(1e-15);
      expect(Math.abs(v.blockLeft - (0.06 + 0.03 * Math.cos(omega * t)))).toBeLessThan(1e-15);
    }
    // a projectile, in degrees and km/h
    const shot = compileModel({
      params: { v0: param(72, 'km/h'), theta: param(30, 'deg'), g: param(9.80665, 'm/s^2', { fixed: true, source: 'CGPM 1901 standard gravity' }) },
      derived: { range: 'v0^2 * sin(2 * theta) / g', apex: '(v0 * sin(theta))^2 / (2 * g)' },
    });
    expect(shot.errors).toEqual([]);
    const v0 = 20; // 72 km/h
    const r = shot.evaluate(0);
    expect(rel(r.range, (v0 ** 2 * Math.sin(Math.PI / 3)) / 9.80665)).toBeLessThan(1e-12);
    expect(rel(r.apex, (v0 * 0.5) ** 2 / (2 * 9.80665))).toBeLessThan(1e-12);
  });

  it('is deterministic, and depends only on t (not on the frame rate)', () => {
    const a = compileModel(spring);
    const b = compileModel(spring);
    for (let frame = 0; frame < 90; frame++) {
      const at30 = a.evaluate(frame / 30);
      const at60 = b.evaluate((2 * frame) / 60);
      expect(Object.is(at30.x, at60.x)).toBe(true);
      expect(a.evaluate(frame / 30)).toEqual(at30);
    }
  });

  it('stops with a located error instead of NaN or Infinity', () => {
    const model = compileModel({
      params: { a: param(0, 'm'), b: param(-4, 'm^2'), c: param(2) },
      derived: { q: '1 m / a', r: 'sqrt(b)', s: 'asin(c)', u: 'ln(c - 2)', w: 'exp(1000 * c)' },
    });
    expect(model.errors).toEqual([]);
    const run = (name: string) => {
      try {
        model.expression(`derived.${name}`, (model.quantities.get(name) as { expr?: string }).expr!).run({ a: 0, b: -4, c: 2 });
        return 'ok';
      } catch (err) {
        return (err as Error).message;
      }
    };
    expect(run('q')).toBe('derived.q 第 1 行第 7 列：除以零');
    expect(run('r')).toBe('derived.r 第 1 行第 6 列：sqrt 的参数不能是负数，这里是 -4 m²');
    expect(run('s')).toBe('derived.s 第 1 行第 6 列：asin 的参数必须在 −1 到 1 之间，这里是 2');
    expect(run('u')).toMatch(/ln 的参数必须大于 0，这里是 0/);
    expect(run('w')).toMatch(/exp\(\)的结果是 \+∞/);
    expect(() => model.evaluate(0)).toThrow(ModelError);
  });

  it('rounds half away from zero', () => {
    expect(value('round(2.5)')).toBe(3);
    expect(value('round(-2.5)')).toBe(-3);
    expect(value('round(0.49)')).toBe(0);
  });
});

describe('the model', () => {
  const messages = (input: ModelInput) => compileModel(input).errors.map((e) => e.message);

  it('checks parameters', () => {
    expect(messages({ params: { t: param(1) } })).toEqual(['params.t："t" 是保留的名字（时间 t、常数、函数名或 and/or/not），请换一个']);
    expect(messages({ params: { 'a-b': param(1) } })[0]).toMatch(/不能作为名字/);
    expect(messages({ params: { A: { value: '3 cm' as unknown as number, unit: 'm' } } })[0]).toMatch(/params\.A\.value：参数的值必须是一个写出来的数字/);
    expect(messages({ params: { A: param(5, 'cm', { min: 0, max: 4 }) } })).toEqual(['params.A.value：值 5 cm 超出范围 [0, 4]']);
    expect(messages({ params: { A: param(1, 'm', { show: 's' }) } })[0]).toMatch(/显示单位 s 是 时间（s），和参数的 长度（m） 不一致/);
    expect(messages({ params: { A: param(1, 'm', { min: '2 s' }) } })[0]).toMatch(/params\.A\.min：2 s 是 时间/);
    expect(messages({ params: { A: param(1, 'm', { min: 'B' }) } })[0]).toMatch(/只能是数字或常数表达式/);
    expect(messages({ params: { A: param(1, 'foo') } })).toEqual(['params.A.unit：不认识的单位 "foo"']);
    // a bound with a unit is converted; a bare one is in the parameter's unit
    const ok = compileModel({ params: { A: param(3, 'cm', { min: '1 cm', max: 5 }) } });
    expect(ok.errors).toEqual([]);
    expect(ok.quantities.get('A')).toMatchObject({ value: 0.03, min: 0.01, max: 0.05 });
  });

  it('checks derived quantities', () => {
    expect(messages({ params: { A: param(1, 'm') }, derived: { w: 'q * 2' } })).toEqual(['derived.w 第 1 行第 1 列：没有 q 这个量']);
    expect(messages({ params: { amplitude: param(1, 'm') }, derived: { w: 'amplitud * 2' } })).toEqual([
      'derived.w 第 1 行第 1 列：没有 amplitud 这个量，是不是 amplitude？',
    ]);
    expect(messages({ derived: { a: 'b + 1', b: 'c * 2', c: 'a' } })).toEqual(['derived.a：循环依赖：a → b → c → a']);
    expect(messages({ params: { A: param(1, 'm') }, derived: { A: '2 m' } })[0]).toMatch(/A 已经是参数/);
    expect(messages({ params: { A: param(1, 'm') }, derived: { v: { expr: 'A / t', unit: 'm/s^2' } } })[0]).toMatch(
      /声明的单位 m\/s\^2 是 加速度（m\/s²），但表达式算出来是 速度（m\/s）/,
    );
    expect(messages({ derived: { p: 'block.left.x' } })[0]).toMatch(/对象锚点在图示里才能使用/);
    // an error in one derived quantity is reported once, not again in those that read it
    expect(messages({ params: { A: param(1, 'm') }, derived: { a: 'A + t', b: 'a * 2', c: 'b + 1 m' } })).toHaveLength(1);
  });

  it('knows what depends on what', () => {
    const model = compileModel({
      params: { m: param(0.5, 'kg'), k: param(20, 'N/m'), A: param(0.03, 'm'), L0: param(0.06, 'm') },
      derived: { omega: 'sqrt(k / m)', x: 'A * cos(omega * t)', left: 'L0 + x', T: '2 * pi / omega' },
    });
    expect(model.downstream('k')).toEqual(['omega', 'x', 'left', 'T']);
    expect(model.downstream('L0')).toEqual(['left']);
    expect(model.upstreamParams('left').sort()).toEqual(['A', 'L0', 'k', 'm']);
    expect(model.quantities.get('x')!.usesTime).toBe(true);
    expect(model.quantities.get('T')!.usesTime).toBe(false);
  });

  it('the incremental evaluator gives exactly what a full evaluation gives', () => {
    const input: ModelInput = {
      params: { m: param(0.5, 'kg', { min: 0.1, max: 2 }), k: param(20, 'N/m'), A: param(3, 'cm', { max: 4 }), L0: param(0.06, 'm') },
      derived: { omega: 'sqrt(k / m)', x: 'A * cos(omega * t)', left: 'L0 + x', T: '2 * pi / omega' },
    };
    const model = compileModel(input);
    const ev = model.evaluator();
    expect(ev.at(0.3)).toEqual(model.evaluate(0.3));
    ev.set('k', 80);
    ev.set('A', 2.5); // in the parameter's unit, cm
    expect(ev.at(0.7)).toEqual(model.evaluate(0.7, { k: 80, A: 0.025 }));
    expect(ev.at(0.7).T).toBeCloseTo(0.4967, 4);
    expect(() => ev.set('A', 5)).toThrow('值 5 cm 超出范围');
    expect(() => ev.set('omega', 1)).toThrow('没有 omega 这个参数');
  });

  it('compiles extra expressions (assertions, labels) against the model', () => {
    const model = compileModel({ params: { A: param(3, 'cm'), L0: param(6, 'cm') } });
    const check = model.expression('checks[0]', 'L0 - A > 1 cm');
    expect(check.errors).toEqual([]);
    expect(check.type).toEqual({ kind: 'bool' });
    expect(check.run(model.evaluate(0))).toBe(true);
    expect(model.expression('checks[1]', 'L0 - A > 1 s').errors[0].message).toMatch(/^checks\[1\] 第 1 行第 8 列：比较的两边量纲不同/);
  });
});

describe('formatting', () => {
  const f = (x: number, spec?: string, unit = '') => formatValue(x, unit, spec);

  it('rounds the shortest decimal form, half away from zero', () => {
    expect(f(2.675, '.2f')).toBe('2.68'); // toFixed gives 2.67
    expect(f(1.005, '.2f')).toBe('1.01');
    expect(f(0.125, '.2f')).toBe('0.13');
    expect(f(-1.5, '.0f')).toBe('−2');
    expect(f(9.995, '.2f')).toBe('10.00');
    expect(f(0.5, '.0f')).toBe('1');
    expect(f(0.0049, '.2f')).toBe('0.00');
    expect(f(1234.5, '.0f')).toBe('1235');
    expect(f(1e-7, '.8f')).toBe('0.00000010');
    expect(f(1.5e21, '.0f')).toBe('1500000000000000000000');
  });

  it('counts significant digits', () => {
    expect(f(0.000123456, '.3g')).toBe('0.000123');
    expect(f(12345, '.3g')).toBe('12300');
    expect(f(9.999, '.3g')).toBe('10.0');
    expect(f(0.99345882657961, '.3g')).toBe('0.993');
    expect(f(0, '.3g')).toBe('0.00');
    expect(f(512, '.1g')).toBe('500');
    expect(f(950, '.1g')).toBe('1000');
  });

  it('writes signs and units the typographic way', () => {
    expect(f(-0.004, '.2f')).toBe('0.00'); // no "−0.00"
    expect(f(-2.5, '.1f')).toBe('−2.5');
    expect(f(0.99345882657961, '.2f', 's')).toBe('0.99 s');
    expect(f(Math.PI / 6, '.0f', 'deg')).toBe('30°');
    expect(f(9.81, '.2f', 'm/s^2')).toBe('9.81 m/s²');
    expect(f(0.03, '.1f', 'cm')).toBe('3.0 cm');
    expect(() => f(1, '%2f')).toThrow(FormatError);
  });

  it('fills labels, and refuses a number without its unit', () => {
    const model = compileModel({ params: { m: param(0.5, 'kg'), k: param(20, 'N/m'), n: param(3) }, derived: { T: '2 * pi * sqrt(m / k)' } });
    const v = model.evaluate(0);
    expect(formatTemplate('T = {T in s:.2f}（{T in ms:.0f}）, n = {n}, {{literal}}', model, v)).toBe('T = 0.99 s（993 ms）, n = 3.00, {literal}');
    expect(() => formatTemplate('T = {T:.2f} s', model, v)).toThrow('要写明显示单位，例如 {T in SI 单位:.2f}');
    expect(() => formatTemplate('{T in cm}', model, v)).toThrow('T 是 时间（s），不能用 cm（长度（m））显示');
    expect(() => formatTemplate('{Q}', model, v)).toThrow('Q 不存在');
    expect(() => formatTemplate('{T in s:x}', model, v)).toThrow('格式 "x" 无法识别');
  });
});

describe('frames', () => {
  it('parses scales', () => {
    expect(parseScale('1 cm = 7 mm')).toMatchObject({ factor: 700, page: 'mm' });
    expect(parseScale('1 s = 2 cm')).toMatchObject({ factor: 20, page: 'mm', dims: T });
    expect(parseScale('1 m = 100 px')).toMatchObject({ factor: 100, page: 'px' });
    expect(() => parseScale('1 cm : 7 mm')).toThrow(FrameError);
    expect(() => parseScale('1 cm = 7 furlong')).toThrow('右边应是页面上的长度');
    expect(() => parseScale('A = 7 mm')).toThrow('左边应是一个带单位的正数');
  });

  it('maps physical coordinates with y up, and back', () => {
    const f = makeFrame({ origin: [12, 42], scale: '1 cm = 7 mm', yUp: true });
    expect(f.toPage([0.11, 0.02])).toEqual([89, 28]);
    expect(f.fromPage(f.toPage([0.037, -0.012]))).toEqual([0.037, -0.012].map((x) => expect.closeTo(x, 15)));
    const page = makeFrame({ origin: [0, 0], scale: '1 mm = 1 mm' });
    expect(page.toPage([0.01, 0.02])).toEqual([10, 20]);
  });

  it('turns counter-clockwise angles into SVG rotations in one place', () => {
    const up = makeFrame({ origin: [0, 0], scale: '1 cm = 7 mm', yUp: true });
    const down = makeFrame({ origin: [0, 0], scale: '1 cm = 7 mm' });
    expect(up.angleToPage(Math.PI / 6)).toBeCloseTo(-30, 12); // a 30° incline rises to the right
    expect(down.angleToPage(Math.PI / 6)).toBeCloseTo(30, 12);
    // a 30° incline drawn in both frames: its far end is above the start only with y up
    const end = (f: typeof up) => f.toPage([Math.cos(Math.PI / 6) * 0.1, Math.sin(Math.PI / 6) * 0.1]);
    expect(end(up)[1]).toBeLessThan(0);
    expect(end(down)[1]).toBeGreaterThan(0);
    // unequal scales bend directions: 45° in a 2:1 frame
    const squashed = makeFrame({ origin: [0, 0], scale: { x: '1 m = 2 mm', y: '1 m = 1 mm' }, yUp: true });
    expect(squashed.angleToPage(Math.PI / 4)).toBeCloseTo((-Math.atan(0.5) * 180) / Math.PI, 12);
    const mixed = makeFrame({ origin: [0, 0], scale: { x: '1 s = 10 mm', y: '1 m = 10 mm' } });
    expect(() => mixed.angleToPage(0.1)).toThrow('量纲不同，不能用角度表示方向');
  });
});

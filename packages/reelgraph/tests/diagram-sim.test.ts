/**
 * Differential equations and fits inside diagrams (phase 5). Values are
 * compared with closed forms or with the solver run independently here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  axes,
  buildScene,
  circle,
  compileDiagram,
  csv,
  CURVE_TOLERANCE,
  diagram,
  fit,
  frame,
  holds,
  line,
  markFaceSourcesSet,
  maxDeviation,
  ode,
  param,
  plot,
  points,
  prepareDiagram,
  setFaceSources,
  type DiagramAsset,
} from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { run, scanRange, scanTime } from '../src/core/diagram/scan';
import { pendulum as pendulumExample } from '../../../examples/figures/pendulum';
import { fitting } from '../../../examples/figures/fitting';
import { formatTemplate } from '../src/core/expr';
import { solveOde } from '../src/core/numeric/ode';
import { ellipk } from '../src/core/numeric/special';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const pendulum = (extra: Partial<DiagramAsset> = {}, odeExtra: Record<string, unknown> = {}): DiagramAsset =>
  diagram({
    size: { width: 100, height: 80, unit: 'mm' },
    params: {
      theta0: param(150, 'deg', { min: 5, max: 170 }),
      L: param(0.6, 'm', { min: 0.3, max: 1 }),
      g: param(9.81, 'm/s^2', { fixed: true }),
    },
    odes: {
      swing: ode({
        init: { theta: 'theta0', omega: '0 rad/s' },
        rates: { theta: 'omega', omega: '-g/L * sin(theta)' },
        to: '6 s',
        events: { T: { when: 'omega', direction: 'down' }, Thalf: { when: 'omega', direction: 'up' } },
        ...odeExtra,
      }),
    },
    derived: { Texact: '4 * sqrt(L/g) * ellipk(sin(theta0/2)^2)' },
    frames: { f: frame({ origin: [50, 8], scale: '1 m = 60 mm', yUp: true }) },
    objects: {
      rod: line({ frame: 'f', from: [0, 0], to: ['L*sin(theta)', '-L*cos(theta)'] }),
      bob: circle({ frame: 'f', center: ['L*sin(theta)', '-L*cos(theta)'], r: '0.04 m' }),
    },
    checks: [holds('abs(T - Texact) < 1e-6 s', '周期与椭圆积分一致')],
    ...extra,
  });

async function compiled(asset: DiagramAsset) {
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return c;
}

describe('ODEs in a diagram', () => {
  it('the event time equals the exact large-angle period 4√(L/g)·K(sin²(θ0/2))', async () => {
    const c = await compiled(pendulum());
    for (const [deg, L] of [
      [150, 0.6],
      [30, 0.9],
      [170, 0.3],
    ]) {
      const v = c.model.evaluate(0, { theta0: (deg * Math.PI) / 180, L });
      const T = 4 * Math.sqrt(L / 9.81) * ellipk(Math.sin((deg * Math.PI) / 360) ** 2);
      // default rtol 1e-10; near 180° the period is ill-conditioned and the error grows (1e-9 at 150°, ~2e-9 at 170°)
      const bound = deg >= 170 ? 5e-9 : 1e-9;
      expect(Math.abs(v.T - T) / T, `${deg}°`).toBeLessThanOrEqual(bound);
      expect(Math.abs(v.Thalf - T / 2) / T, `${deg}°`).toBeLessThanOrEqual(bound);
    }
    const s = buildScene(c, 1);
    expect(s.errors).toEqual([]);
    expect(s.checks.find((r) => r.index === 0)?.ok).toBe(true);
  });

  it('states at any time match an independent solution at rtol 1e-13, and the drawing follows them', async () => {
    const c = await compiled(pendulum());
    const th0 = (150 * Math.PI) / 180;
    const ref = solveOde((_t, y, d) => ((d[0] = y[1]), (d[1] = (-9.81 / 0.6) * Math.sin(y[0]))), 0, 6, [th0, 0], { rtol: 1e-13, atol: 1e-15 });
    for (const t of [0, 0.123, 1.5, 2.71828, 5.999]) {
      const v = c.model.evaluate(t);
      const [theta, omega] = ref.at(t);
      // default rtol 1e-10: the global error grows over the 2½ periods to a few 1e-8
      expect(Math.abs(v.theta - theta), `θ at ${t}`).toBeLessThanOrEqual(1e-7);
      expect(Math.abs(v.omega - omega), `ω at ${t}`).toBeLessThanOrEqual(1e-5); // |ω| up to 7.8 rad/s
      const s = buildScene(c, t);
      // independent: origin (50, 8) mm, 1 m = 60 mm, y up
      const [cx, cy] = s.anchors['bob.center'];
      expect(Math.abs(cx - (50 + 0.6 * Math.sin(theta) * 60))).toBeLessThanOrEqual(1e-5);
      expect(Math.abs(cy - (8 + 0.6 * Math.cos(theta) * 60))).toBeLessThanOrEqual(1e-5);
    }
  });

  it('adds the accuracy self-check: a tenth of the tolerance changes the page by ≤ 0.01 mm', async () => {
    const c = await compiled(pendulum());
    const s = buildScene(c, 4.2);
    const self = s.checks.find((r) => r.kind === 'odeAccuracy')!;
    expect(self.ok).toBe(true);
    expect(self.index).toBeLessThan(0);
    expect(self.objects).toEqual(['rod', 'bob']);
    expect(self.message).toMatch(/容差减为十分之一后，图上最大相差 .* mm，不超过 0.01 mm/);
    expect(self.margin!).toBeGreaterThan(0.0099);
  });

  it('the self-check fails when the tolerance is too loose for the page', async () => {
    // 1000 periods at rtol 1e-6: the phase drifts by far more than 0.01 mm on a 30 mm amplitude
    const fast = diagram({
      size: { width: 100, height: 40, unit: 'mm' },
      params: { f0: param(100, 'Hz', { fixed: true }) },
      odes: {
        osc: ode({ init: { x: '1 m', v: '0 m/s' }, rates: { x: 'v', v: '-(2*pi*f0)^2 * x' }, to: '10.2 s', rtol: 1e-6 }),
      },
      frames: { f: frame({ origin: [50, 20], scale: '1 m = 30 mm' }) },
      objects: { mass: circle({ frame: 'f', center: ['x', 0], r: '0.05 m' }) },
    });
    const c = await compiled(fast);
    const s = buildScene(c, 10.1);
    const self = s.checks.find((r) => r.kind === 'odeAccuracy')!;
    expect(self.ok).toBe(false);
    expect(self.message).toMatch(/超过 0.01 mm/);
    expect(self.margin!).toBeLessThan(0);
  });

  it('events can end the solution; the states then keep their final values', async () => {
    const drop = diagram({
      size: { width: 60, height: 60, unit: 'mm' },
      params: { h: param(2, 'm', { min: 0.5, max: 3 }), g: param(9.81, 'm/s^2', { fixed: true }) },
      odes: { fall: ode({ init: { y: 'h', vy: '0 m/s' }, rates: { y: 'vy', vy: '-g' }, to: '5 s', events: { land: { when: 'y', direction: 'down', stop: true } } }) },
      frames: { f: frame({ origin: [30, 55], scale: '1 m = 15 mm', yUp: true }) },
      objects: { ball: circle({ frame: 'f', center: [0, 'y'], r: '0.1 m' }) },
    });
    const c = await compiled(drop);
    const v = c.model.evaluate(3);
    expect(Math.abs(v.land - Math.sqrt(4 / 9.81))).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(v.y)).toBeLessThanOrEqual(1e-12);
  });

  it('reports problems with their place', () => {
    const errs = (a: DiagramAsset) => compileDiagram(a).errors.join('\n');
    // a rate with the wrong unit
    expect(errs(pendulum({}, { rates: { theta: 'omega', omega: '-g' } }))).toMatch(
      /odes\.swing\.rates\.omega：omega 的变化率应当是 .*（状态量除以时间），这里是/,
    );
    // a missing rate, an extra one
    const missing = errs(pendulum({}, { rates: { theta: 'omega', phi: '1 rad/s' } }));
    expect(missing).toMatch(/缺少 omega 的变化率/);
    expect(missing).toMatch(/phi 不是状态量/);
    // reading something that changes with time
    expect(errs(pendulum({ derived: { Texact: '1 s', drive: 'sin(t / 1 s)' } }, { rates: { theta: 'omega', omega: '-g/L * sin(theta) + drive / 1 s^2' } }))).toMatch(
      /不能读随时间变化的量 drive/,
    );
    // a name taken twice
    expect(errs(pendulum({ derived: { Texact: '1 s', theta: '1 rad' } }))).toMatch(/已经有叫 theta 的量/);
    // no end time
    expect(errs(pendulum({}, { to: undefined }))).toMatch(/要写求解到什么时候/);
  });

  it('fails at draw time with a clear message instead of drawing something wrong', async () => {
    const c = await compiled(pendulum());
    expect(buildScene(c, 7).errors.join('')).toMatch(/t = 7 s 不在求解区间 \[0, 6\] s 内，theta 没有值/);
    // the third swing back does not happen within 6 s at 170° and L = 1 m
    const c2 = await compiled(pendulum({}, { events: { T: { when: 'omega', direction: 'down', occurrence: 3 }, Thalf: { when: 'omega', direction: 'up' } } }));
    expect(buildScene(c2, 1, { theta0: 170, L: 1 }).errors.join('')).toMatch(/odes\.swing\.events\.T：在 \[0, 6\] s 内 omega 过零第 3 次只发生了 1 次/);
  });

  it('special functions are available in expressions, with their domains checked', async () => {
    const c = await compiled(
      diagram({
        size: { width: 10, height: 10, unit: 'mm' },
        params: { m: param(0.5, '', { min: 0, max: 2 }) },
        derived: { K: 'ellipk(m)', J: 'besselj1(3.8317)', C: 'fresnelc(1)' },
        objects: {},
      }),
    );
    const v = c.model.evaluate(0);
    expect(v.K).toBeCloseTo(1.8540746773013719, 15);
    expect(Math.abs(v.J)).toBeLessThan(1e-4);
    expect(v.C).toBeCloseTo(0.7798934003768228, 15);
    expect(() => c.model.evaluate(0, { m: 1.5 })).toThrow(/ellipk\(m\) 只对 m < 1 有定义/);
  });
});

describe('fits in a diagram', () => {
  // y = A·exp(−γt)·cos(ωt + φ), A = 2.4 cm, γ = 0.45 1/s, ω = 3.9 rad/s, φ = 0.2 rad; σ = 0.05 cm
  const truth = { A: 0.024, gamma: 0.45, omega: 3.9, phi: 0.2 };
  const f = (t: number) => truth.A * Math.exp(-truth.gamma * t) * Math.cos(truth.omega * t + truth.phi);
  const ts = Array.from({ length: 41 }, (_, i) => i * 0.1);
  let seed = 7;
  const noise = () => {
    // fixed-seed uniform → approximately normal (sum of 12 uniforms − 6)
    let s = 0;
    for (let k = 0; k < 12; k++) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      s += seed / 2 ** 31;
    }
    return s - 6;
  };
  const noisy = ts.map((t) => [t, ((f(t) + 0.0005 * noise()) * 100).toFixed(4)]);
  const table = (rows: (number | string)[][], withSigma: boolean) =>
    csv(`t,x${withSigma ? ',dx' : ''}\n${rows.map((r) => `${r[0]},${r[1]}${withSigma ? ',0.05' : ''}`).join('\n')}\n`, {
      columns: { t: 's', x: 'cm', ...(withSigma ? { dx: 'cm' } : {}) },
    });
  const asset = (rows: (number | string)[][], withSigma = true, extra: Partial<DiagramAsset> = {}) =>
    diagram({
      size: { width: 120, height: 70, unit: 'mm' },
      data: { run: table(rows, withSigma) },
      fits: {
        damp: fit({
          data: 'run',
          x: 't',
          y: 'x',
          ...(withSigma ? { sigma: 'dx' } : {}),
          model: 'A * exp(-gamma*t) * cos(omega*t + phi)',
          params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' },
        }),
      },
      frames: { p: frame({ origin: [15, 35], scale: { x: '1 s = 24 mm', y: '1 cm = 10 mm' }, yUp: true }) },
      objects: {
        axes: axes({ frame: 'p', x: { range: ['0 s', '4.2 s'] }, y: { range: ['-3 cm', '3 cm'] } }),
        data: points({ frame: 'p', data: 'run', x: 't', y: 'x', ...(withSigma ? { yerr: 'dx' } : {}) }),
        curve: plot({ frame: 'p', fit: 'damp' }),
        res: points({ frame: 'p', data: 'run', x: 't', y: 'x', residual: 'damp', marker: 'cross' }),
      },
      ...extra,
    });

  it('recovers the parameters of exact data to 1e-9', async () => {
    const exact = ts.map((t) => [t, (f(t) * 100).toPrecision(17)]);
    const c = await compiled(asset(exact));
    const v = c.model.evaluate(0);
    for (const [k, want] of Object.entries(truth)) expect(Math.abs(v[k] - want) / Math.abs(want), k).toBeLessThanOrEqual(1e-9);
    expect(v.damp_dof).toBe(41 - 4);
  });

  it('draws the fitted curve within 0.01 mm, error bars at ±σ, residuals as y − fit', async () => {
    const c = await compiled(asset(noisy));
    const s = buildScene(c);
    expect(s.errors).toEqual([]);
    const v = c.model.evaluate(0);
    const model = (t: number) => v.A * Math.exp(-v.gamma * t) * Math.cos(v.omega * t + v.phi);
    // independent: origin (15, 35) mm, 1 s = 24 mm, 1 cm = 10 mm, y up; drawn over the data range 0–4 s
    const page = (t: number) => [15 + t * 24, 35 - model(t) * 1000] as const;
    expect(maxDeviation(page, 0, 4, s.paths.curve, 20000)).toBeLessThanOrEqual(CURVE_TOLERANCE);
    // error bar of the 11th point: from y − 0.05 cm to y + 0.05 cm
    const bars = s.items.find((i) => i.id === 'data' && i.fill === 'none')!.d!;
    const y10 = Number(noisy[10][1]) / 100;
    const nums = bars.match(/M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)/g)![10].match(/[-\d.]+/g)!.map(Number);
    expect(Math.abs(nums[1] - (35 - (y10 - 0.0005) * 1000))).toBeLessThanOrEqual(1e-3);
    expect(Math.abs(nums[3] - (35 - (y10 + 0.0005) * 1000))).toBeLessThanOrEqual(1e-3);
    // residuals are small: within ±4σ of zero on the page (y = 35 mm)
    expect(s.boxes.res.y0).toBeGreaterThan(35 - 4 * 0.05 * 10 - 1);
    expect(s.boxes.res.y1).toBeLessThan(35 + 4 * 0.05 * 10 + 1);
  });

  it('writes value(uncertainty) and how the uncertainty was obtained', async () => {
    const c = await compiled(asset(noisy));
    const v = c.model.evaluate(0);
    const text = formatTemplate('γ = {gamma in 1/s:u}; {damp:method}', c.model, v);
    expect(text).toMatch(/^γ = 0\.4\d\d?\(\d\d?\) 1\/s; uncertainties from the given measurement errors$/);
    // English by default; method_zh in Chinese
    expect(formatTemplate('{damp:method_zh}', c.model, v)).toBe('不确定度按给定的测量误差计算');
    const res = c.model.fits.get('damp')!.result(v);
    expect(res.absoluteSigma).toBe(true);
    // the uncertainty printed is the standard error, rounded by the PDG rule
    const u = res.stderr[1];
    expect(u).toBeGreaterThan(0);
    const c2 = await compiled(asset(noisy, false));
    expect(formatTemplate('{damp:method_en}', c2.model, c2.model.evaluate(0))).toBe('uncertainties scaled by the reduced chi-squared');
    const cp = await compiled(pendulum());
    expect(() => formatTemplate('{L in m:u}', cp.model, cp.model.evaluate(0))).toThrow(/不是拟合参数/);
  });

  it('reports fits that cannot be done', async () => {
    const errs = (a: DiagramAsset) => compileDiagram(a).errors.join('\n');
    const bad = asset(noisy);
    bad.fits!.damp = { ...bad.fits!.damp, model: 'A * exp(-gamma*t)' + ' * omega' };
    expect(errs(bad)).toMatch(/fits\.damp\.model：模型算出来是 .*，但 y 列是 长度/);
    const noCol = asset(noisy);
    noCol.fits!.damp = { ...noCol.fits!.damp, y: 'z' };
    expect(errs(noCol)).toMatch(/数据 run 里没有 "z" 列/);
    // A and B cannot be told apart
    const degenerate = asset(noisy);
    degenerate.fits!.damp = { ...degenerate.fits!.damp, model: '(A + B) * exp(-gamma*t) * cos(omega*t + phi)', params: { ...degenerate.fits!.damp.params, B: '1 cm' } };
    const c = await compiled(degenerate);
    expect(buildScene(c).errors.join('')).toMatch(/fits\.damp：参数无法确定[\s\S]*A、B/);
  });
});

describe('the examples (examples/figures/pendulum.ts and fitting.ts)', () => {
  it('pendulum: θ(t) is drawn within 0.01 mm of an independent solution; checks hold over time and parameter ranges', async () => {
    const c = await compiled(pendulumExample);
    const s = buildScene(c, 0.3);
    expect(s.errors).toEqual([]);
    expect(s.checks.every((r) => r.ok)).toBe(true);
    // the accuracy self-check covers the curve over t as well as the swinging rod
    expect(s.checks.find((r) => r.kind === 'odeAccuracy')!.objects).toEqual(expect.arrayContaining(['rod', 'bob', 'angle', 'exact']));
    const th0 = (150 * Math.PI) / 180;
    const ref = solveOde((_t, y, d) => ((d[0] = y[1]), (d[1] = (-9.80665 / 0.5) * Math.sin(y[0]))), 0, 4.2, [th0, 0], { rtol: 1e-13, atol: 1e-15 });
    // independent: origin (91, 46) mm, 1 s = 17 mm, 1 rad = 8.5 mm, y up
    const page = (t: number) => [91 + 17 * t, 46 - 8.5 * ref.at(t)[0]] as const;
    expect(maxDeviation(page, 0, 4.2, s.paths.exact, 20000)).toBeLessThanOrEqual(CURVE_TOLERANCE);
    expect(run(scanTime(c, { from: 0, to: 4.2 })).failures).toEqual([]);
    expect(run(scanRange(c, { times: [0, 0.3, 1.1, 2.6] })).failures).toEqual([]);
  }, 60000);

  it('fitting: the legend values come from the fit, and the checks hold', async () => {
    const c = await compiled(fitting);
    const s = buildScene(c);
    expect(s.errors).toEqual([]);
    expect(s.checks.every((r) => r.ok)).toBe(true);
    const v = c.model.evaluate(0);
    expect(formatTemplate('{gamma in 1/s:u}，{omega in rad/s:u}，{damp_redchi2:.2f}，{damp_dof:.0f}', c.model, v)).toBe('0.444(10) 1/s，3.911(10) rad/s，0.83，37');
    // the synthetic data were made with γ = 0.450 1/s and ω = 3.90 rad/s: within 1σ–2σ, as noise allows
    const r = c.model.fits.get('damp')!.result(v);
    expect(Math.abs(v.gamma - 0.45) / r.stderr[1]).toBeLessThan(2);
    expect(Math.abs(v.omega - 3.9) / r.stderr[2]).toBeLessThan(2);
  });
});

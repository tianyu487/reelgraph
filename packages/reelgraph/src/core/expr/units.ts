/**
 * Units and dimensions.
 *
 * A dimension is a vector of exponents over the seven SI base quantities.
 * Angles are dimensionless, as in SI (1 rad = 1): ω = √(k/m) comes out in 1/s,
 * and ωt + φ must be addable to a phase in rad. `deg` is a unit of the
 * dimensionless quantity worth π/180 rad.
 *
 * Every unit converts to the SI coherent unit by an exact decimal definition
 * (1 in = 0.0254 m), except those defined through π (deg).
 * Celsius and Fahrenheit are not supported: they are affine, not a factor.
 */

/** Exponents of [length, mass, time, current, temperature, amount, luminous intensity]. */
export type Dims = readonly [number, number, number, number, number, number, number];

export const DIMENSIONLESS: Dims = [0, 0, 0, 0, 0, 0, 0];

const BASE_NAMES = ['长度', '质量', '时间', '电流', '温度', '物质的量', '发光强度'] as const;
const BASE_SYMBOLS = ['m', 'kg', 's', 'A', 'K', 'mol', 'cd'] as const;

const d = (L = 0, M = 0, T = 0, I = 0, Th = 0, N = 0, J = 0): Dims => [L, M, T, I, Th, N, J];

export interface UnitDef {
  /**
   * A value in this unit is `value * mul / div` in SI. Prefixes below one are a
   * divisor (cm: div 100), so converting is one correctly rounded division
   * instead of a multiplication by an inexact 0.01.
   */
  mul: number;
  div: number;
  dims: Dims;
}

/** A value written in `unit^exp`, in SI. */
export function toSI(value: number, unit: { mul: number; div: number }, exp = 1): number {
  const m = unit.mul ** Math.abs(exp);
  const q = unit.div ** Math.abs(exp);
  return exp >= 0 ? (value * m) / q : (value * q) / m;
}

/** The SI value expressed in `unit` (the inverse of toSI). */
export const fromSI = (si: number, unit: { mul: number; div: number }): number => (si * unit.div) / unit.mul;

const LENGTH = d(1);
const MASS = d(0, 1);
const TIME = d(0, 0, 1);
const CURRENT = d(0, 0, 0, 1);
const FORCE = d(1, 1, -2);
const ENERGY = d(2, 1, -2);
const POWER = d(2, 1, -3);
const PRESSURE = d(-1, 1, -2);
const CHARGE = d(0, 0, 1, 1);
const VOLTAGE = d(2, 1, -3, -1);
const RESISTANCE = d(2, 1, -3, -2);
const CAPACITANCE = d(-2, -1, 4, 2);
const INDUCTANCE = d(2, 1, -2, -2);
const FLUX_DENSITY = d(0, 1, -2, -1);
const VOLUME = d(3);

/** Units by symbol. Prefixed forms are listed one by one, so `min` can never mean milli-inch. */
export const UNITS: Readonly<Record<string, UnitDef>> = {
  // length
  m: { mul: 1, div: 1, dims: LENGTH },
  km: { mul: 1e3, div: 1, dims: LENGTH },
  cm: { mul: 1, div: 100, dims: LENGTH },
  mm: { mul: 1, div: 1000, dims: LENGTH },
  um: { mul: 1, div: 1e6, dims: LENGTH },
  μm: { mul: 1, div: 1e6, dims: LENGTH },
  nm: { mul: 1, div: 1e9, dims: LENGTH },
  pm: { mul: 1, div: 1e12, dims: LENGTH },
  Å: { mul: 1, div: 1e10, dims: LENGTH },
  in: { mul: 254, div: 10000, dims: LENGTH },
  ft: { mul: 3048, div: 10000, dims: LENGTH },
  pt: { mul: 254, div: 720000, dims: LENGTH },
  // mass
  kg: { mul: 1, div: 1, dims: MASS },
  g: { mul: 1, div: 1000, dims: MASS },
  mg: { mul: 1, div: 1e6, dims: MASS },
  // time and frequency
  s: { mul: 1, div: 1, dims: TIME },
  ms: { mul: 1, div: 1000, dims: TIME },
  us: { mul: 1, div: 1e6, dims: TIME },
  μs: { mul: 1, div: 1e6, dims: TIME },
  ns: { mul: 1, div: 1e9, dims: TIME },
  min: { mul: 60, div: 1, dims: TIME },
  h: { mul: 3600, div: 1, dims: TIME },
  // calendar units for timelines: exact multiples of the second (no years or months: their length varies)
  d: { mul: 86400, div: 1, dims: TIME },
  week: { mul: 604800, div: 1, dims: TIME },
  Hz: { mul: 1, div: 1, dims: d(0, 0, -1) },
  kHz: { mul: 1e3, div: 1, dims: d(0, 0, -1) },
  MHz: { mul: 1e6, div: 1, dims: d(0, 0, -1) },
  // angle (dimensionless)
  rad: { mul: 1, div: 1, dims: DIMENSIONLESS },
  deg: { mul: Math.PI, div: 180, dims: DIMENSIONLESS },
  '°': { mul: Math.PI, div: 180, dims: DIMENSIONLESS },
  // mechanics
  N: { mul: 1, div: 1, dims: FORCE },
  kN: { mul: 1e3, div: 1, dims: FORCE },
  mN: { mul: 1, div: 1000, dims: FORCE },
  J: { mul: 1, div: 1, dims: ENERGY },
  kJ: { mul: 1e3, div: 1, dims: ENERGY },
  eV: { mul: 1.602176634e-19, div: 1, dims: ENERGY },
  W: { mul: 1, div: 1, dims: POWER },
  kW: { mul: 1e3, div: 1, dims: POWER },
  mW: { mul: 1, div: 1000, dims: POWER },
  Pa: { mul: 1, div: 1, dims: PRESSURE },
  kPa: { mul: 1e3, div: 1, dims: PRESSURE },
  MPa: { mul: 1e6, div: 1, dims: PRESSURE },
  bar: { mul: 1e5, div: 1, dims: PRESSURE },
  atm: { mul: 101325, div: 1, dims: PRESSURE },
  L: { mul: 1, div: 1000, dims: VOLUME },
  mL: { mul: 1, div: 1e6, dims: VOLUME },
  // electromagnetism
  A: { mul: 1, div: 1, dims: CURRENT },
  mA: { mul: 1, div: 1000, dims: CURRENT },
  μA: { mul: 1, div: 1e6, dims: CURRENT },
  uA: { mul: 1, div: 1e6, dims: CURRENT },
  C: { mul: 1, div: 1, dims: CHARGE },
  V: { mul: 1, div: 1, dims: VOLTAGE },
  mV: { mul: 1, div: 1000, dims: VOLTAGE },
  kV: { mul: 1e3, div: 1, dims: VOLTAGE },
  Ω: { mul: 1, div: 1, dims: RESISTANCE },
  ohm: { mul: 1, div: 1, dims: RESISTANCE },
  kΩ: { mul: 1e3, div: 1, dims: RESISTANCE },
  MΩ: { mul: 1e6, div: 1, dims: RESISTANCE },
  F: { mul: 1, div: 1, dims: CAPACITANCE },
  mF: { mul: 1, div: 1000, dims: CAPACITANCE },
  μF: { mul: 1, div: 1e6, dims: CAPACITANCE },
  uF: { mul: 1, div: 1e6, dims: CAPACITANCE },
  nF: { mul: 1, div: 1e9, dims: CAPACITANCE },
  pF: { mul: 1, div: 1e12, dims: CAPACITANCE },
  H: { mul: 1, div: 1, dims: INDUCTANCE },
  mH: { mul: 1, div: 1000, dims: INDUCTANCE },
  T: { mul: 1, div: 1, dims: FLUX_DENSITY },
  mT: { mul: 1, div: 1000, dims: FLUX_DENSITY },
  // others
  K: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 1) },
  mol: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 1) },
  cd: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 0, 1) },
};

/** Units whose symbol is not made of letters, glued to the number: `30°`. */
export const GLUED_UNITS = new Set(['°']);

const EPS = 1e-9;

export function dimsEqual(a: Dims, b: Dims): boolean {
  return a.every((x, i) => Math.abs(x - b[i]) < EPS);
}

export const isDimensionless = (a: Dims) => dimsEqual(a, DIMENSIONLESS);

export const mulDims = (a: Dims, b: Dims): Dims => a.map((x, i) => x + b[i]) as unknown as Dims;
export const divDims = (a: Dims, b: Dims): Dims => a.map((x, i) => x - b[i]) as unknown as Dims;
export const powDims = (a: Dims, n: number): Dims => a.map((x) => x * n) as unknown as Dims;

/** Exponent as written: 2, -1, 1/2, 3/2. */
function exponentText(x: number): string {
  if (Number.isInteger(x)) return String(x);
  for (const den of [2, 3, 4, 6]) {
    const num = x * den;
    if (Math.abs(num - Math.round(num)) < EPS) return `${Math.round(num)}/${den}`;
  }
  return String(Number(x.toPrecision(6)));
}

const SUPER: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

/** In SI base units, e.g. "kg·m/s²", or "1" for dimensionless. */
export function dimsSymbol(a: Dims): string {
  const up: string[] = [];
  const down: string[] = [];
  a.forEach((x, i) => {
    if (Math.abs(x) < EPS) return;
    const e = exponentText(Math.abs(x));
    const sym = BASE_SYMBOLS[i] + (e === '1' ? '' : /^\d+$/.test(e) ? [...e].map((c) => SUPER[c]).join('') : `^(${e})`);
    (x > 0 ? up : down).push(sym);
  });
  if (!up.length && !down.length) return '1';
  const num = up.length ? up.join('·') : '1';
  return down.length ? `${num}/${down.length > 1 ? `(${down.join('·')})` : down[0]}` : num;
}

const NAMED: [Dims, string][] = [
  [DIMENSIONLESS, '无量纲'],
  [LENGTH, '长度'],
  [MASS, '质量'],
  [TIME, '时间'],
  [d(0, 0, -1), '频率'],
  [d(1, 0, -1), '速度'],
  [d(1, 0, -2), '加速度'],
  [FORCE, '力'],
  [ENERGY, '能量'],
  [POWER, '功率'],
  [PRESSURE, '压强'],
  [d(0, 1, -2), '劲度系数'],
  [d(2), '面积'],
  [VOLUME, '体积'],
  [CHARGE, '电荷'],
  [VOLTAGE, '电压'],
  [RESISTANCE, '电阻'],
  [CURRENT, '电流'],
];

/** A name a reader recognises: "长度（m）", "劲度系数（kg/s²）", or just the SI form. */
export function describeDims(a: Dims): string {
  const named = NAMED.find(([dims]) => dimsEqual(dims, a));
  if (named) return isDimensionless(a) ? named[1] : `${named[1]}（${dimsSymbol(a)}）`;
  const single = a.findIndex((x) => Math.abs(x - 1) < EPS);
  if (single >= 0 && a.every((x, i) => i === single || Math.abs(x) < EPS)) return `${BASE_NAMES[single]}（${dimsSymbol(a)}）`;
  return dimsSymbol(a);
}

export class UnitError extends Error {
  constructor(
    message: string,
    /** 0-based offset in the unit text. */
    public offset = 0,
  ) {
    super(message);
  }
}

/**
 * A unit as written in a parameter or after a number: "m", "N/m", "m/s^2",
 * "kg*m/s^2", "rad/s", "1/s". Written without spaces. "" and "1" mean dimensionless.
 * Everything after a "/" is in the denominator: "J/kg/K" = J/(kg·K).
 */
export function parseUnit(text: string): UnitDef {
  // the micro sign (µ, U+00B5, what keyboards type) and the Greek mu (μ, U+03BC) are the same prefix
  const src = text.trim().replace(/\u00b5/g, '\u03bc');
  if (src === '' || src === '1') return { mul: 1, div: 1, dims: DIMENSIONLESS };
  let mul = 1;
  let div = 1;
  let dims: Dims = DIMENSIONLESS;
  let i = 0;
  let sign = 1;
  let first = true;
  if (src.startsWith('1/')) {
    i = 1; // "1/s": the rest is all denominator
    first = false;
  }
  while (i < src.length) {
    if (!first) {
      const op = src[i];
      if (op === '/') sign = -1;
      else if (op !== '*' && op !== '·') throw new UnitError(`单位 "${src}" 里有无法识别的字符 "${op}"`, i);
      i++;
    }
    first = false;
    const start = i;
    while (i < src.length && /[\p{L}°Ω]/u.test(src[i])) i++;
    const name = src.slice(start, i);
    if (!name) throw new UnitError(`单位 "${src}" 的第 ${start + 1} 个字符处缺少单位名`, start);
    const unit = UNITS[name];
    if (!unit) throw new UnitError(`不认识的单位 "${name}"`, start);
    let exp = 1;
    if (src[i] === '^') {
      const m = /^\^(-?\d+)/.exec(src.slice(i));
      if (!m) throw new UnitError(`单位 "${src}" 里 ^ 后面应是整数`, i);
      exp = Number(m[1]);
      i += m[0].length;
    } else if (/[²³]/.test(src[i] ?? '')) {
      exp = src[i] === '²' ? 2 : 3;
      i++;
    }
    const e = exp * sign;
    if (e > 0) {
      mul *= unit.mul ** e;
      div *= unit.div ** e;
    } else {
      mul *= unit.div ** -e;
      div *= unit.mul ** -e;
    }
    dims = mulDims(dims, powDims(unit.dims, e));
  }
  return { mul, div, dims };
}

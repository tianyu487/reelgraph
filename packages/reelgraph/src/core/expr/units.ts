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
 *
 * Degrees Celsius (degC, °C, ℃) are affine: 20 °C is the absolute temperature
 * 293.15 K, while a temperature *difference* of 1 °C is 1 K. The rule here:
 * - °C names an absolute temperature only, and only on its own (exponent 1, no
 *   other factor): a parameter or column unit, an axis unit, '20 degC'.
 * - In a compound unit (degC/s, J/degC, degC^2) the temperature could only be a
 *   difference, which is written in K; such units are refused, never guessed.
 * - parseUnit refuses °C unless the caller passes `{ affine: true }`: a caller
 *   that converts with `(si * div) / mul` (no offset) or converts a difference
 *   (a step, an uncertainty, "SI per unit") must not silently get 273.15 wrong.
 * Fahrenheit is not supported.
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
  /**
   * Affine units only (°C): the SI value of this unit's zero, so an absolute value
   * is `value * mul / div + offset` (20 °C = 293.15 K). Absent for every ordinary unit.
   * A difference (a step, an uncertainty, a tick spacing) never gets the offset:
   * use toSIDelta / fromSIDelta for those.
   */
  offset?: number;
}

/** Celsius: the zero of the scale is 273.15 K (exact, by the definition of the kelvin). */
const CELSIUS_ZERO = 273.15;

/** Sum of two doubles taken as the decimals they print as, rounded once: 20 + 273.15 → 293.15, -40 + 273.15 → 233.15. */
function decimalSum(a: number, b: number): number {
  const parse = (x: number): [bigint, number] => {
    const m = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(x));
    if (!m) return [0n, 0];
    const frac = m[3] ?? '';
    const digits = BigInt(m[1] + m[2] + frac);
    return [digits, frac.length - Number(m[4] ?? 0)]; // value = digits × 10^-scale
  };
  if (!Number.isFinite(a) || !Number.isFinite(b)) return a + b;
  const [da, sa] = parse(a);
  const [db, sb] = parse(b);
  const scale = Math.max(sa, sb);
  const sum = da * 10n ** BigInt(scale - sa) + db * 10n ** BigInt(scale - sb);
  return Number(`${sum}e${-scale}`); // one correct rounding of the exact decimal sum
}

/** True for a unit with a zero offset (°C). */
export const isAffine = (unit: { offset?: number }): boolean => unit.offset !== undefined && unit.offset !== 0;

/**
 * A value written in `unit^exp`, in SI. For an affine unit (°C) the value is an
 * absolute temperature and gets the offset (20 → 293.15); only exp = 1 is allowed then.
 * For a difference in the unit, use toSIDelta.
 */
export function toSI(value: number, unit: { mul: number; div: number; offset?: number }, exp = 1): number {
  if (isAffine(unit)) {
    if (exp !== 1) throw new UnitError(AFFINE_COMPOUND);
    return decimalSum((value * unit.mul) / unit.div, unit.offset!);
  }
  return toSIDelta(value, unit, exp);
}

/** A difference (step, uncertainty, spacing) written in `unit^exp`, in SI: never an offset (5 °C apart = 5 K). */
export function toSIDelta(value: number, unit: { mul: number; div: number }, exp = 1): number {
  const m = unit.mul ** Math.abs(exp);
  const q = unit.div ** Math.abs(exp);
  return exp >= 0 ? (value * m) / q : (value * q) / m;
}

/** The SI value expressed in `unit` (the inverse of toSI; 293.15 K → 20 in °C). */
export const fromSI = (si: number, unit: { mul: number; div: number; offset?: number }): number =>
  isAffine(unit) ? (decimalSum(si, -unit.offset!) * unit.div) / unit.mul : (si * unit.div) / unit.mul;

/** An SI difference expressed in `unit` (the inverse of toSIDelta; no offset). */
export const fromSIDelta = (si: number, unit: { mul: number; div: number }): number => (si * unit.div) / unit.mul;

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
const TEMPERATURE = d(0, 0, 0, 0, 1);
/** The Julian year, 365.25 d = 31 557 600 s exactly (IAU; the year of 'ka', 'Ma', 'Ga'). */
const YEAR = 31557600;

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
  // calendar units for timelines: exact multiples of the second (no calendar years or months: their length varies)
  d: { mul: 86400, div: 1, dims: TIME },
  week: { mul: 604800, div: 1, dims: TIME },
  // years: the Julian year (365.25 d) for ages and durations, e.g. geological ages in ka / Ma / Ga.
  // Not a calendar year. The bare symbol 'a' is left out: '2 a' would otherwise hide a missing '*'.
  yr: { mul: YEAR, div: 1, dims: TIME },
  kyr: { mul: YEAR * 1e3, div: 1, dims: TIME },
  Myr: { mul: YEAR * 1e6, div: 1, dims: TIME },
  Gyr: { mul: YEAR * 1e9, div: 1, dims: TIME },
  ka: { mul: YEAR * 1e3, div: 1, dims: TIME },
  Ma: { mul: YEAR * 1e6, div: 1, dims: TIME },
  Ga: { mul: YEAR * 1e9, div: 1, dims: TIME },
  Hz: { mul: 1, div: 1, dims: d(0, 0, -1) },
  kHz: { mul: 1e3, div: 1, dims: d(0, 0, -1) },
  MHz: { mul: 1e6, div: 1, dims: d(0, 0, -1) },
  // angle (dimensionless)
  rad: { mul: 1, div: 1, dims: DIMENSIONLESS },
  mrad: { mul: 1, div: 1000, dims: DIMENSIONLESS },
  μrad: { mul: 1, div: 1e6, dims: DIMENSIONLESS },
  urad: { mul: 1, div: 1e6, dims: DIMENSIONLESS },
  deg: { mul: Math.PI, div: 180, dims: DIMENSIONLESS },
  '°': { mul: Math.PI, div: 180, dims: DIMENSIONLESS },
  // ratios and counts (dimensionless numbers): 50 % = 0.5, 3 ‰ = 0.003; counts are plain numbers, kcts = 1000
  '%': { mul: 1, div: 100, dims: DIMENSIONLESS },
  '‰': { mul: 1, div: 1000, dims: DIMENSIONLESS },
  ppm: { mul: 1, div: 1e6, dims: DIMENSIONLESS },
  // levels on a logarithmic scale (decibels): numbers as written, factor 1. They are not converted to or from
  // ratios (3 dB is not 2): use 10^(x/10) yourself. dBm (relative to 1 mW) and dBc (to the carrier) likewise.
  dB: { mul: 1, div: 1, dims: DIMENSIONLESS },
  dBm: { mul: 1, div: 1, dims: DIMENSIONLESS },
  dBc: { mul: 1, div: 1, dims: DIMENSIONLESS },
  counts: { mul: 1, div: 1, dims: DIMENSIONLESS },
  cts: { mul: 1, div: 1, dims: DIMENSIONLESS },
  kcts: { mul: 1e3, div: 1, dims: DIMENSIONLESS },
  // mechanics
  N: { mul: 1, div: 1, dims: FORCE },
  kN: { mul: 1e3, div: 1, dims: FORCE },
  mN: { mul: 1, div: 1000, dims: FORCE },
  J: { mul: 1, div: 1, dims: ENERGY },
  kJ: { mul: 1e3, div: 1, dims: ENERGY },
  eV: { mul: 1.602176634e-19, div: 1, dims: ENERGY },
  Wh: { mul: 3600, div: 1, dims: ENERGY },
  kWh: { mul: 3.6e6, div: 1, dims: ENERGY },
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
  Ah: { mul: 3600, div: 1, dims: CHARGE },
  mAh: { mul: 18, div: 5, dims: CHARGE }, // 3.6 C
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
  K: { mul: 1, div: 1, dims: TEMPERATURE },
  mK: { mul: 1, div: 1000, dims: TEMPERATURE },
  // absolute temperatures on the Celsius scale (affine: see the top of this file)
  degC: { mul: 1, div: 1, dims: TEMPERATURE, offset: CELSIUS_ZERO },
  '°C': { mul: 1, div: 1, dims: TEMPERATURE, offset: CELSIUS_ZERO },
  '℃': { mul: 1, div: 1, dims: TEMPERATURE, offset: CELSIUS_ZERO },
  mol: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 1) },
  cd: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 0, 1) },
};

/**
 * SI prefixes for units not listed one by one above: they apply only to the coherent SI units (and L, M,
 * eV) in PREFIXABLE, never to min, h, d, yr, in, ft, pt, %, ° or the like, so `pt` stays the point and
 * `min` the minute. A listed symbol always wins (`mm`, `cd`, `Pa`, `ms`, `Ma`). Factors of ten below one
 * divide, so every conversion stays one correctly rounded operation.
 */
const PREFIXES: [string, number][] = [
  ['Q', 1e30], ['R', 1e27], ['Y', 1e24], ['Z', 1e21], ['E', 1e18], ['P', 1e15], ['T', 1e12], ['G', 1e9], ['M', 1e6], ['k', 1e3], ['h', 1e2], ['da', 1e1],
  ['d', 1e-1], ['c', 1e-2], ['m', 1e-3], ['μ', 1e-6], ['u', 1e-6], ['n', 1e-9], ['p', 1e-12], ['f', 1e-15], ['a', 1e-18], ['z', 1e-21], ['y', 1e-24], ['r', 1e-27], ['q', 1e-30],
];
const PREFIXABLE: Readonly<Record<string, UnitDef>> = {
  m: { mul: 1, div: 1, dims: d(1) },
  g: { mul: 1, div: 1000, dims: d(0, 1) },
  s: { mul: 1, div: 1, dims: d(0, 0, 1) },
  A: { mul: 1, div: 1, dims: d(0, 0, 0, 1) },
  K: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 1) },
  mol: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 1) },
  cd: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 0, 1) },
  Hz: { mul: 1, div: 1, dims: d(0, 0, -1) },
  N: { mul: 1, div: 1, dims: d(1, 1, -2) },
  J: { mul: 1, div: 1, dims: d(2, 1, -2) },
  W: { mul: 1, div: 1, dims: d(2, 1, -3) },
  Pa: { mul: 1, div: 1, dims: d(-1, 1, -2) },
  C: { mul: 1, div: 1, dims: d(0, 0, 1, 1) },
  V: { mul: 1, div: 1, dims: d(2, 1, -3, -1) },
  Ω: { mul: 1, div: 1, dims: d(2, 1, -3, -2) },
  ohm: { mul: 1, div: 1, dims: d(2, 1, -3, -2) },
  S: { mul: 1, div: 1, dims: d(-2, -1, 3, 2) },
  F: { mul: 1, div: 1, dims: d(-2, -1, 4, 2) },
  H: { mul: 1, div: 1, dims: d(2, 1, -2, -2) },
  T: { mul: 1, div: 1, dims: d(0, 1, -2, -1) },
  Wb: { mul: 1, div: 1, dims: d(2, 1, -2, -1) },
  Bq: { mul: 1, div: 1, dims: d(0, 0, -1) },
  lm: { mul: 1, div: 1, dims: d(0, 0, 0, 0, 0, 0, 1) },
  lx: { mul: 1, div: 1, dims: d(-2, 0, 0, 0, 0, 0, 1) },
  rad: { mul: 1, div: 1, dims: DIMENSIONLESS },
  sr: { mul: 1, div: 1, dims: DIMENSIONLESS },
  eV: { mul: 1.602176634e-19, div: 1, dims: d(2, 1, -2) },
  // the litre (exactly 1 dm³) and the molar concentration M = mol/L (IUPAC; 1 M = 1000 mol/m³)
  L: { mul: 1, div: 1000, dims: d(3) },
  M: { mul: 1000, div: 1, dims: d(-3, 0, 0, 0, 0, 1) },
};

/** A unit symbol: listed, or an SI prefix on a PREFIXABLE unit (μM, nT, MW, GHz, fF, kmol). */
export function unitOf(name: string): UnitDef | undefined {
  const listed = UNITS[name] ?? PREFIXABLE[name];
  if (listed) return listed;
  for (const [p, f] of PREFIXES) {
    if (!name.startsWith(p)) continue;
    const base = PREFIXABLE[name.slice(p.length)];
    if (!base) continue;
    // exact integers where the factor is ≥ 1, an exact divisor where it is below
    let mul = f >= 1 ? base.mul * f : base.mul;
    let div = f >= 1 ? base.div : base.div * Math.round(1 / f);
    // common powers of ten cancelled (μM: 1000 / 10⁶ → 1 / 1000), so the conversion is one rounding
    while (Number.isInteger(mul) && Number.isInteger(div) && mul % 10 === 0 && div % 10 === 0) {
      mul /= 10;
      div /= 10;
    }
    return { mul, div, dims: base.dims };
  }
  return undefined;
}

/** Units whose symbol is not made of letters, glued to the number: `30°`. */
export const GLUED_UNITS = new Set(['°']);

/** Units whose symbol is one non-letter character, after a number with or without a space: `50 %`, `50%`, `20 ℃`. */
export const SYMBOL_UNITS = new Set(['%', '‰', '℃']);

/** Why °C cannot be part of a compound unit. */
export const AFFINE_COMPOUND =
  '°C（degC）是带零点的温度（0 °C = 273.15 K），只能单独作单位；组合单位（如 °C/s、J/°C、°C^2）里的温度只能是温差，请用 K 写，例如 K/s、J/K（温差 1 °C = 1 K）';

/** Why a caller that only knows factors refuses °C. */
export const AFFINE_HERE =
  '°C（degC）是带零点的温度（0 °C = 273.15 K），这里只能用按比例换算的单位；温度请用 K，温差也用 K（温差 1 °C = 1 K）';

const SUPER_DIGITS: Record<string, number> = { '⁰': 0, '¹': 1, '²': 2, '³': 3, '⁴': 4, '⁵': 5, '⁶': 6, '⁷': 7, '⁸': 8, '⁹': 9 };

/**
 * An integer exponent written right after a unit at `i`: ^2, ^-1, ^−1, or superscripts ², ⁻², ⁻¹².
 * Returns null when there is none; throws on a malformed one ("m^x").
 */
export function readExponent(src: string, i: number): { exp: number; length: number } | null {
  if (src[i] === '^') {
    const m = /^\^([-−]?)(\d+)/.exec(src.slice(i));
    if (!m) return { exp: NaN, length: 1 };
    return { exp: (m[1] ? -1 : 1) * Number(m[2]), length: m[0].length };
  }
  const m = /^(⁻?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/.exec(src.slice(i));
  if (!m) return null;
  const n = [...m[2]].reduce((acc, c) => acc * 10 + SUPER_DIGITS[c], 0);
  return { exp: m[1] ? -n : n, length: m[0].length };
}

/** The unit symbol starting at `i` in `src` ('' if none): a run of letters, '°C', '°', or one of SYMBOL_UNITS. */
export function unitNameAt(src: string, i: number): string {
  const c = src[i] ?? '';
  if (SYMBOL_UNITS.has(c)) return c;
  if (c === '°') return src[i + 1] === 'C' && !/[\p{L}\p{N}_]/u.test(src[i + 2] ?? '') ? '°C' : '°';
  let j = i;
  while (j < src.length && /[\p{L}Ω]/u.test(src[j])) j++;
  return src.slice(i, j);
}

const EPS = 1e-9;

export function dimsEqual(a: Dims, b: Dims): boolean {
  return a.every((x, i) => Math.abs(x - b[i]) < EPS);
}

export const isDimensionless = (a: Dims) => dimsEqual(a, DIMENSIONLESS);

/**
 * Levels in decibels (dB, dBm, dBc) are dimensionless numbers as written, like %, rad or counts, but a level and a
 * ratio are not interchangeable: 10 % plotted on a dB axis would land at 0.1 dB. The dimension cannot tell them apart,
 * so axes in dB carry their own dims array, registered here, and columns and axis units are compared by kind.
 */
export const LEVEL_UNITS = new Set(['dB', 'dBm', 'dBc']);
export const LEVEL_DIMS = new WeakSet<Dims>();
/** The kind of a unit written alone or after a number: 'level' (dB…), 'other' (%, rad, counts…), or null (no unit). */
export function unitKind(text: unknown): 'level' | 'other' | null {
  if (typeof text !== 'string') return null;
  const m = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*(.*)$/.exec(text);
  const u = (m ? m[1] : text).trim();
  if (!u) return null;
  return LEVEL_UNITS.has(u) ? 'level' : 'other';
}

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
 * A unit as written in a parameter, a column, an axis or after a number: "m", "N/m",
 * "m/s^2", "kg*m/s^2", "kg·m/s²", "rad/s", "1/s", "%", and as journals write them,
 * with a space for multiplication: "mA cm^-2", "W m^-2 K^-1", "mAh g⁻¹".
 * "" and "1" mean dimensionless. Everything after a "/" is in the denominator:
 * "J/kg/K" = J/(kg·K). A space after a "/" ("J/kg K") is refused as ambiguous.
 *
 * °C (degC, ℃) is accepted only on its own and only with `{ affine: true }`: the result
 * then carries `offset` (273.15 K), which callers must apply (toSI / fromSI do).
 */
export function parseUnit(text: string, options: { affine?: boolean } = {}): UnitDef {
  // the micro sign (µ, U+00B5, what keyboards type) and the Greek mu (μ, U+03BC) are the same prefix
  const src = text.trim().replace(/\u00b5/g, '\u03bc');
  if (src === '' || src === '1') return { mul: 1, div: 1, dims: DIMENSIONLESS };
  let mul = 1;
  let div = 1;
  let dims: Dims = DIMENSIONLESS;
  let i = 0;
  let sign = 1;
  let first = true;
  let factors = 0;
  let affine: UnitDef | null = null;
  let slash = false;
  // a power of ten in front: "10^-10 A m^2", "10⁻¹⁰ A m²", "1e-10 A m^2" (a column scaled for printing)
  const pow = /^(?:10\^([-−]?\d+)|10([⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)|1e([-+]?\d+))(?:\s*[*·]\s*|\s+|(?=\s*\/)|$)/.exec(src);
  if (pow) {
    const k = pow[1] !== undefined ? Number(pow[1].replace('−', '-')) : pow[2] !== undefined ? readExponent(pow[2], 0)!.exp : Number(pow[3]);
    if (Math.abs(k) > 300) throw new UnitError(`单位 "${src}" 的 10 的幂太大`, 0);
    if (k >= 0) mul *= 10 ** k;
    else div *= 10 ** -k;
    i = pow[0].length;
    if (/^\s*\//.test(src.slice(i))) {
      i += src.slice(i).indexOf('/');
      first = false;
    } else if (i >= src.length) throw new UnitError(`单位 "${src}"：10 的幂后面要有单位（无量纲写 1）`, i);
  } else if (/^1\s*\//.test(src)) {
    i = src.indexOf('/'); // "1/s": the rest is all denominator
    first = false;
  }
  while (i < src.length) {
    if (!first) {
      // a separator: "*", "·", "/" (spaces around them allowed), or spaces alone (multiplication)
      const at = i;
      while (/\s/.test(src[i] ?? '')) i++;
      const op = src[i];
      if (op === '/' || op === '*' || op === '·') {
        if (op === '/') {
          sign = -1;
          slash = true;
        }
        i++;
        while (/\s/.test(src[i] ?? '')) i++;
      } else if (i > at) {
        if (slash) {
          throw new UnitError(`单位 "${src}" 在 / 后面又用空格相乘，含义不明确：请写成 J/kg/K（/ 后面都在分母）或 J kg^-1 K^-1`, at);
        }
      } else throw new UnitError(`单位 "${src}" 里有无法识别的字符 "${op}"`, i);
    }
    first = false;
    const start = i;
    const name = unitNameAt(src, i);
    i += name.length;
    if (!name) {
      if (i >= src.length) throw new UnitError(`单位 "${src}" 的第 ${start + 1} 个字符处缺少单位名`, start);
      throw new UnitError(`单位 "${src}" 里有无法识别的字符 "${src[i]}"`, i);
    }
    const unit = unitOf(name);
    if (!unit) throw new UnitError(`不认识的单位 "${name}"`, start);
    let exp = 1;
    const e0 = readExponent(src, i);
    if (e0) {
      if (!Number.isFinite(e0.exp)) throw new UnitError(`单位 "${src}" 里 ^ 后面应是整数`, i);
      exp = e0.exp;
      i += e0.length;
    }
    const e = exp * sign;
    factors++;
    if (isAffine(unit)) {
      if (e !== 1) throw new UnitError(AFFINE_COMPOUND, start);
      affine = unit;
    }
    if (e > 0) {
      mul *= unit.mul ** e;
      div *= unit.div ** e;
    } else {
      mul *= unit.div ** -e;
      div *= unit.mul ** -e;
    }
    dims = mulDims(dims, powDims(unit.dims, e));
  }
  if (affine) {
    if (factors > 1 || sign < 0) throw new UnitError(AFFINE_COMPOUND, 0);
    if (!options.affine) throw new UnitError(AFFINE_HERE, 0);
    return { mul, div, dims, offset: affine.offset };
  }
  return { mul, div, dims };
}

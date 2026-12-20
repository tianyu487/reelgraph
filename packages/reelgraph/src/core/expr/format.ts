/**
 * Numbers written into labels: `T = {T in s:.2f}` → "T = 0.99 s".
 *
 * Rules (each has a test):
 * - A quantity with a dimension must name its display unit (`{T in s}`), so a
 *   number can never appear next to the wrong unit. Dimensionless ones may omit it.
 * - Rounding is half away from zero, applied to the shortest decimal form of the
 *   double (the digits JavaScript prints): 2.675 → "2.68", 1.005 → "1.01".
 * - Negative numbers use the minus sign "−" (U+2212); a result that rounds to zero
 *   has no sign. Number and unit are separated by a narrow no-break space (U+202F);
 *   degrees are written "30°".
 * - `.Nf` = N decimals; `.Ng` = N significant digits; default `.3g`. No exponent notation.
 * - `u` (fitted parameters): value(uncertainty), PDG rounding, e.g. `{gamma in 1/s:u}` → "0.452(7) 1/s".
 * - `ci` (fitted parameters): the value with its confidence interval (formatConfidenceInterval),
 *   `{k in 1/s:ci}` → "0.452 1/s (95% CI 0.437 to 0.467 1/s)"; `ci99`, `ci90`, `ci99.9` set the level;
 *   suffix `b` writes brackets "0.452 [0.437, 0.467] 1/s", suffix `r` the range only "0.437 to 0.467 1/s".
 * - `{fit:method}` says how a fit's uncertainties were obtained, in English (`method_zh`: in Chinese; `method_en` = `method`).
 */
import type { CompiledModel } from './model';
import { UnitError, describeDims, dimsEqual, fromSI, fromSIDelta, parseUnit } from './units';
import { formatUncertain } from '../numeric/fit';
import { normalQuantile, studentQuantile } from '../numeric/stats';

export class FormatError extends Error {}

/** What `{fit:method}`, `{fit:method_en}` and `{fit:method_zh}` write: how the fit's uncertainties were obtained. */
export const FIT_METHOD_TEXT = {
  // figure text is English by default (the journal's language); method_zh for a figure in Chinese
  method: { absolute: 'uncertainties from the given measurement errors', scaled: 'uncertainties scaled by the reduced chi-squared' },
  method_en: { absolute: 'uncertainties from the given measurement errors', scaled: 'uncertainties scaled by the reduced chi-squared' },
  method_zh: { absolute: '不确定度按给定的测量误差计算', scaled: '不确定度由残差的离散程度估计（按约化卡方缩放）' },
} as const;

/** The digits of |x| as a plain decimal string, from its shortest representation. */
function plainDigits(x: number): string {
  const s = String(Math.abs(x));
  const m = /^(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const digits = m[1] + (m[2] ?? '');
  const point = m[1].length + Number(m[3]);
  if (point <= 0) return `0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length);
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}

/**
 * Rounds a plain decimal string to `decimals` places, half away from zero.
 * `decimals` may be negative (round to tens, hundreds, ...).
 */
function roundPlain(s: string, decimals: number): string {
  const [int, frac = ''] = s.split('.');
  const digits = int + frac;
  const keep = int.length + decimals; // how many leading digits survive
  let kept: string;
  if (keep >= digits.length) kept = digits + '0'.repeat(keep - digits.length);
  else if (keep < 0) kept = '';
  else {
    kept = digits.slice(0, keep);
    if (digits[keep] >= '5') {
      // add one in the last kept place, carrying to the left
      const arr = ('0' + kept).split('').map(Number);
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i] === 9) arr[i] = 0;
        else {
          arr[i]++;
          break;
        }
      }
      kept = arr.join('');
    }
  }
  // kept × 10^-decimals
  if (decimals > 0) {
    const whole = kept.padStart(decimals + 1, '0');
    const head = whole.slice(0, whole.length - decimals).replace(/^0+(?=\d)/, '');
    return `${head}.${whole.slice(-decimals)}`;
  }
  return ((kept.replace(/^0+(?=\d)/, '') || '0') + (kept && /[1-9]/.test(kept) ? '0'.repeat(-decimals) : '')).replace(/^0+(?=\d)/, '');
}

/** `x` rounded and written as text, without a sign. */
function digitsFor(x: number, spec: { kind: 'f' | 'g'; n: number }): string {
  const plain = plainDigits(x);
  if (spec.kind === 'f') return roundPlain(plain, spec.n);
  if (x === 0) return spec.n > 1 ? `0.${'0'.repeat(spec.n - 1)}` : '0';
  // position of the first significant digit relative to the decimal point
  const exp = Math.floor(Math.log10(Math.abs(x)));
  let decimals = spec.n - 1 - exp;
  let out = roundPlain(plain, decimals);
  // rounding up can add a digit (9.99 → 10.0): keep the count of significant digits
  const sig = out.replace('.', '').replace(/^0+/, '').length;
  if (decimals > 0 && sig > spec.n) out = roundPlain(plain, --decimals);
  return out;
}

const SUPER: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
/** The SI unit of a dimension as a unit string the parser reads: 'm^2 kg s^-2'. */
export const siText = (dims: readonly number[]) =>
  ['m', 'kg', 's', 'A', 'K', 'mol', 'cd']
    .flatMap((b, i) => (dims[i] ? [dims[i] === 1 ? b : `${b}^${dims[i]}`] : []))
    .join(' ');

const pretty = (unit: string) =>
  unit
    .replace(/\bdegC\b|℃/g, '°C')
    .replace(/\^([-−]?\d+)\b/g, (_, e: string) => [...e.replace('−', '-')].map((c) => SUPER[c]).join(''))
    .replace(/\*/g, '·');

/**
 * One value written in a unit.
 * @param si     the value in SI
 * @param unit   display unit as written ('cm', 'N/m', 'deg', '' for none)
 * @param format '.2f', '.3g' or undefined
 */
export function formatValue(si: number, unit: string, format?: string): string {
  const spec = parseSpec(format);
  let u;
  try {
    u = parseUnit(unit, { affine: true });
  } catch (err) {
    throw new FormatError(err instanceof UnitError ? err.message : String(err));
  }
  const v = fromSI(si, u);
  const raw = digitsFor(v, spec);
  // ',' groups the whole part by thousands: 12,500 (journals such as Nature write numbers so)
  const text = spec.group ? raw.replace(/^\d+/, (w) => w.replace(/\B(?=(\d{3})+$)/g, ',')) : raw;
  const zero = /^[0.]*$/.test(raw);
  const sign = v < 0 && !zero ? '−' : '';
  if (!unit || unit === '1') return sign + text;
  if (unit === 'deg' || unit === '°') return `${sign}${text}°`;
  return `${sign}${text} ${pretty(unit)}`;
}

/**
 * A fitted value with its standard uncertainty in parentheses, rounded by the
 * Particle Data Group rule (formatUncertain), as a plain decimal like every
 * number in a label: `0.452(7) 1/s`, `0.000550(7) m`. Choose the display unit
 * to keep it short.
 */
export function formatWithUncertainty(si: number, uncSI: number, unit: string): string {
  let u;
  try {
    u = parseUnit(unit, { affine: true });
  } catch (err) {
    throw new FormatError(err instanceof UnitError ? err.message : String(err));
  }
  const r = formatUncertain(fromSI(si, u), Math.abs(fromSIDelta(uncSI, u)), { plain: true });
  const body = r.short.replace(/^-/, '−');
  if (!unit || unit === '1') return body;
  if (unit === 'deg' || unit === '°') return `${body}°`;
  return `${body} ${pretty(unit)}`;
}

/**
 * The decimal place 10^place of the last digit kept for a standard uncertainty `unc`
 * by the Particle Data Group rule, exactly as formatUncertain (numeric/fit.ts) decides
 * it: three leading digits 100–354 → two significant digits, 355–949 → one,
 * 950–999 → rounded up to 1000, two digits.
 */
export function pdgPlace(unc: number): number {
  if (!(unc > 0) || !Number.isFinite(unc)) throw new FormatError(`不确定度必须是正的有限数，这里是 ${unc}`);
  let e = Math.floor(Math.log10(unc));
  let three = Math.round(unc / 10 ** (e - 2));
  if (three >= 1000) {
    e += 1;
    three = Math.round(three / 10);
  }
  let digits: number;
  if (three <= 354) digits = 2;
  else if (three <= 949) digits = 1;
  else {
    digits = 2;
    e += 1;
  }
  return e - digits + 1;
}

/** `x` rounded to 10^place (half away from zero, on its shortest decimal form), with the sign "−". */
function roundedAt(x: number, place: number): string {
  const text = roundPlain(plainDigits(x), -place);
  return x < 0 && !/^[0.]*$/.test(text) ? `−${text}` : text;
}

export interface CiOptions {
  /** Confidence level in (0, 1), e.g. 0.95. */
  level: number;
  /**
   * Degrees of freedom of Student's t (a fit's m − n, when its uncertainties were scaled by
   * the reduced χ²); null for the normal quantile (σ of the data given: covariance not
   * estimated from the scatter). The same choice as the fit confidence bands (build.ts).
   */
  dof: number | null;
  /**
   * 'text' (default): "47.2 (95% CI 46.1 to 48.7)"; 'brackets': "47.2 [46.1, 48.7]"; 'range': "46.1 to 48.7";
   * 'value': "47.2", the value alone at the interval's place (to write it apart from the range, e.g. on two lines).
   */
  style?: 'text' | 'brackets' | 'range' | 'value';
}

/** The two-sided quantile the interval spans in standard errors: t_{(1+level)/2, dof} or z_{(1+level)/2}. */
export function ciFactor(level: number, dof: number | null): number {
  if (!(level > 0 && level < 1)) throw new FormatError(`置信水平要在 0 和 1 之间（这里是 ${level}）`);
  if (dof === null) return normalQuantile((1 + level) / 2);
  if (!(dof > 0) || !Number.isFinite(dof)) throw new FormatError(`拟合的自由度是 ${dof}：数据点数不多于参数个数，无法给出置信区间`);
  return studentQuantile((1 + level) / 2, dof);
}

/**
 * A fitted value with its confidence interval: value ± q·σ, q = t_{(1+level)/2, dof}
 * (or the normal quantile when dof is null; see CiOptions.dof).
 *
 * Rounding: the place is the one the PDG rule gives for the standard uncertainty σ
 * (pdgPlace, the same place `{x:u}` uses), and the value and both bounds are rounded to
 * it, half away from zero; the bounds are computed from the unrounded value and σ.
 * Negative numbers take "−". Bounds are joined by "to" (never a dash, which would read
 * as a minus sign before a negative bound). The unit follows the value and the upper
 * bound ("47.2 s (95% CI 46.1 to 48.7 s)", narrow no-break space before the unit as in
 * formatValue); degrees attach "°" to every number.
 */
export function formatConfidenceInterval(si: number, uncSI: number, unit: string, options: CiOptions): string {
  let u;
  try {
    u = parseUnit(unit, { affine: true });
  } catch (err) {
    throw new FormatError(err instanceof UnitError ? err.message : String(err));
  }
  const q = ciFactor(options.level, options.dof);
  const v = fromSI(si, u);
  const s = Math.abs(fromSIDelta(uncSI, u));
  if (!Number.isFinite(v)) throw new FormatError(`拟合值不是有限数（${v}）`);
  const place = pdgPlace(s);
  const h = q * s;
  const deg = unit === 'deg' || unit === '°';
  const bare = !unit || unit === '1';
  const n = (x: number) => roundedAt(x, place) + (deg ? '°' : '');
  const tail = bare || deg ? '' : `\u202f${pretty(unit)}`; // narrow no-break space, as formatValue
  const range = `${n(v - h)} to ${n(v + h)}`;
  const pct = `${Number((options.level * 100).toPrecision(12))}%`;
  switch (options.style ?? 'text') {
    case 'range':
      return range + tail;
    case 'value':
      return n(v) + tail;
    case 'brackets':
      return `${n(v)} [${n(v - h)}, ${n(v + h)}]${tail}`;
    default:
      return `${n(v)}${tail} (${pct} CI ${range}${tail})`;
  }
}

/** `ci`, `ci95`, `ci99.9b`, `ci90r`, `civ` → level and style; undefined for any other format. */
export function parseCiFormat(format: string | undefined): { level: number; style: 'text' | 'brackets' | 'range' | 'value' } | undefined {
  const m = /^ci(\d+(?:\.\d+)?)?([brv]?)$/.exec(format ?? '');
  if (!m) return undefined;
  const pct = m[1] === undefined ? 95 : Number(m[1]);
  if (!(pct > 0 && pct < 100)) throw new FormatError(`置信水平 ${m[1]}% 要在 0 和 100 之间，例如 ci95、ci99`);
  return { level: Number((pct / 100).toPrecision(15)), style: m[2] === 'b' ? 'brackets' : m[2] === 'r' ? 'range' : m[2] === 'v' ? 'value' : 'text' };
}

function parseSpec(format: string | undefined): { kind: 'f' | 'g'; n: number; group: boolean } {
  if (format === undefined || format === '') return { kind: 'g', n: 3, group: false };
  const m = /^(,?)\.(\d{1,2})([fg])$/.exec(format);
  if (!m) throw new FormatError(`格式 "${format}" 无法识别：写 .2f（两位小数）、.3g（三位有效数字），前加逗号按千分位分组（,.0f → 12,500），拟合参数可写 u（带不确定度）或 ci（95% 置信区间；ci99、ci95b 方括号、ci95r 只写区间）`);
  const n = Number(m[2]);
  if (m[3] === 'g' && n < 1) throw new FormatError('.g 至少要 1 位有效数字');
  return { kind: m[3] as 'f' | 'g', n, group: m[1] === ',' };
}

/**
 * Fills `{name}`, `{name:.2f}`, `{name in unit}`, `{name in unit:.3g}` in a label.
 * `{{` and `}}` are literal braces. Throws FormatError naming the placeholder.
 */
export function formatTemplate(template: string, model: CompiledModel, values: Record<string, number>): string {
  return template.replace(/\{\{|\}\}|\{([^{}]*)\}/g, (whole, inner: string | undefined) => {
    if (whole === '{{') return '{';
    if (whole === '}}') return '}';
    // the unit may hold spaces, as journals write them ({J in mA cm^-2:.2f}): everything up to the format's ':'
    const m = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*(?:in\s+([^:]*?))?\s*(?::\s*(\S+))?\s*$/u.exec(inner ?? '');
    if (!m) throw new FormatError(`{${inner}} 不是占位符（占位符写 {T in s:.2f}）；要写花括号本身，写成 {{${inner}}}`);
    const [, name, unitWritten, formatWritten] = m;
    // '#': the number alone (a table column whose header names the unit), with any format after it: #.2f, #u, #ci
    const bare = formatWritten?.startsWith('#') ?? false;
    const format = bare ? formatWritten!.slice(1) || undefined : formatWritten;
    let unit = unitWritten;
    const fit = model.fits.get(name);
    if (fit && (format === 'method' || format === 'method_en' || format === 'method_zh') && unit === undefined) {
      return FIT_METHOD_TEXT[format][fit.absoluteSigma ? 'absolute' : 'scaled'];
    }
    const q = model.quantities.get(name);
    if (!q) throw new FormatError(`占位符 {${inner}} 里的 ${name} 不存在`);
    if (unit === undefined) {
      if (!dimsEqual(q.dims, [0, 0, 0, 0, 0, 0, 0])) {
        throw new FormatError(`占位符 {${inner}}：${name} 是 ${describeDims(q.dims)}，要写明显示单位，例如 {${name} in ${q.show.text || siText(q.dims)}${format ? `:${format}` : ''}}`);
      }
      // a dimensionless quantity declared in deg, % and the like is shown in that unit, never silently in
      // radians or as a fraction
      if (q.show.text && q.show.text !== '1') unit = q.show.text;
    } else {
      let u;
      try {
        u = parseUnit(unit, { affine: true });
      } catch (err) {
        throw new FormatError(`占位符 {${inner}}：${err instanceof Error ? err.message : err}`);
      }
      if (!dimsEqual(u.dims, q.dims)) {
        throw new FormatError(`占位符 {${inner}}：${name} 是 ${describeDims(q.dims)}，不能用 ${unit}（${describeDims(u.dims)}）显示`);
      }
    }
    try {
      const strip = (text: string) => {
        if (!bare || !unit || unit === '1') return text;
        // the unit follows the number after a space or a narrow no-break space (the interval forms use the latter)
        return unit === 'deg' || unit === '°' ? text.split('°').join('') : text.split(` ${pretty(unit)}`).join('').split(`\u202f${pretty(unit)}`).join('');
      };
      if (format === 'u') {
        const unc = model.uncertainty(name, values);
        if (unc === undefined) throw new FormatError(`${name} 不是拟合参数，没有不确定度`);
        return strip(formatWithUncertainty(values[name], unc, unit ?? ''));
      }
      const ci = parseCiFormat(format);
      if (ci) {
        const owner = [...model.fits.values()].find((f) => f.params.includes(name));
        if (!owner || q.kind !== 'fit') throw new FormatError(`${name} 不是拟合参数，没有置信区间`);
        const r = owner.result(values);
        const se = r.stderr[owner.params.indexOf(name)];
        return strip(formatConfidenceInterval(values[name], se, unit ?? '', { ...ci, dof: r.absoluteSigma ? null : r.dof }));
      }
      if (bare) {
        if (unit === undefined) return formatValue(values[name], '', format);
        return formatValue(fromSI(values[name], parseUnit(unit, { affine: true })), '', format);
      }
      return formatValue(values[name], unit ?? '', format);
    } catch (err) {
      throw new FormatError(`占位符 {${inner}}：${err instanceof Error ? err.message : err}`);
    }
  });
}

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
 * - `{fit:method}` / `{fit:method_en}` says how a fit's uncertainties were obtained.
 */
import type { CompiledModel } from './model';
import { UnitError, describeDims, dimsEqual, fromSI, parseUnit } from './units';
import { formatUncertain } from '../numeric/fit';

export class FormatError extends Error {}

/** What `{fit:method}` and `{fit:method_en}` write: how the fit's uncertainties were obtained. */
export const FIT_METHOD_TEXT = {
  method: { absolute: '不确定度按给定的测量误差计算', scaled: '不确定度由残差的离散程度估计（按约化卡方缩放）' },
  method_en: { absolute: 'uncertainties from the given measurement errors', scaled: 'uncertainties scaled by the reduced chi-squared' },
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

const pretty = (unit: string) =>
  unit
    .replace(/\^-1\b/g, '⁻¹')
    .replace(/\^2\b/g, '²')
    .replace(/\^3\b/g, '³')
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
    u = parseUnit(unit);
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
    u = parseUnit(unit);
  } catch (err) {
    throw new FormatError(err instanceof UnitError ? err.message : String(err));
  }
  const r = formatUncertain(fromSI(si, u), Math.abs(fromSI(uncSI, u) - fromSI(0, u)), { plain: true });
  const body = r.short.replace(/^-/, '−');
  if (!unit || unit === '1') return body;
  if (unit === 'deg' || unit === '°') return `${body}°`;
  return `${body} ${pretty(unit)}`;
}

function parseSpec(format: string | undefined): { kind: 'f' | 'g'; n: number; group: boolean } {
  if (format === undefined || format === '') return { kind: 'g', n: 3, group: false };
  const m = /^(,?)\.(\d{1,2})([fg])$/.exec(format);
  if (!m) throw new FormatError(`格式 "${format}" 无法识别：写 .2f（两位小数）、.3g（三位有效数字），前加逗号按千分位分组（,.0f → 12,500），拟合参数可写 u（带不确定度）`);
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
    const m = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*(?:in\s+([^:\s]+))?\s*(?::\s*(\S+))?\s*$/u.exec(inner ?? '');
    if (!m) throw new FormatError(`占位符 {${inner}} 写法不对，例如 {T in s:.2f}`);
    const [, name, unit, format] = m;
    const fit = model.fits.get(name);
    if (fit && (format === 'method' || format === 'method_en') && unit === undefined) {
      return FIT_METHOD_TEXT[format][fit.absoluteSigma ? 'absolute' : 'scaled'];
    }
    const q = model.quantities.get(name);
    if (!q) throw new FormatError(`占位符 {${inner}} 里的 ${name} 不存在`);
    if (unit === undefined) {
      if (!dimsEqual(q.dims, [0, 0, 0, 0, 0, 0, 0])) {
        throw new FormatError(`占位符 {${inner}}：${name} 是 ${describeDims(q.dims)}，要写明显示单位，例如 {${name} in ${q.show.text || 'SI 单位'}${format ? `:${format}` : ''}}`);
      }
    } else {
      let u;
      try {
        u = parseUnit(unit);
      } catch (err) {
        throw new FormatError(`占位符 {${inner}}：${err instanceof Error ? err.message : err}`);
      }
      if (!dimsEqual(u.dims, q.dims)) {
        throw new FormatError(`占位符 {${inner}}：${name} 是 ${describeDims(q.dims)}，不能用 ${unit}（${describeDims(u.dims)}）显示`);
      }
    }
    try {
      if (format === 'u') {
        const unc = model.uncertainty(name, values);
        if (unc === undefined) throw new FormatError(`${name} 不是拟合参数，没有不确定度`);
        return formatWithUncertainty(values[name], unc, unit ?? '');
      }
      return formatValue(values[name], unit ?? '', format);
    } catch (err) {
      throw new FormatError(`占位符 {${inner}}：${err instanceof Error ? err.message : err}`);
    }
  });
}

/**
 * Confidence intervals of fitted parameters in labels (`{k in unit:ci}`, src/core/expr/format.ts).
 * Expected strings were computed independently with mpmath (50 digits) and Python's Decimal
 * (ROUND_HALF_UP, i.e. half away from zero):
 *   t quantile: root of betainc(ν/2, 1/2, 0, ν/(ν+t²))/2 = 1 − p;  z = √2·erfinv(2p − 1);
 *   place: the PDG rule on σ; value, v − qσ and v + qσ rounded to that place.
 * The fit cases are ordinary least squares worked out in mpmath for the same table.
 */
import { describe, expect, it } from 'vitest';
import { compileModel, formatTemplate, param } from '../src/core/expr';
import { ciFactor, formatConfidenceInterval, parseCiFormat, pdgPlace, FormatError } from '../src/core/expr/format';
import { formatUncertain } from '../src/core/numeric/fit';
import { fit } from '../src/core/diagram';

// number and unit are separated by a narrow no-break space (U+202F), as in formatValue
describe('formatConfidenceInterval', () => {
  it('quantiles: Student t with the given dof, normal for null (vs mpmath)', () => {
    expect(Math.abs(ciFactor(0.95, 10) - 2.2281388519862747484) / 2.2281388519862747484).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(ciFactor(0.99, 4) - 4.6040948713499932254) / 4.6040948713499932254).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(ciFactor(0.95, null) - 1.9599639845400542355) / 1.9599639845400542355).toBeLessThanOrEqual(1e-12);
  });

  it('rounds the value and both bounds to the PDG place of σ (vs mpmath + Decimal)', () => {
    const ci = (v: number, s: number, dof: number | null, level: number) => formatConfidenceInterval(v, s, '', { level, dof, style: 'brackets' });
    expect(ci(47.2, 0.6, 10, 0.95)).toBe('47.2 [45.9, 48.5]');
    expect(ci(-0.0123, 0.00045, 4, 0.99)).toBe('−0.0123 [−0.0144, −0.0102]');
    // 12345 is a tie at the tens: half away from zero → 12350
    expect(ci(12345, 160, null, 0.95)).toBe('12350 [12030, 12660]');
    expect(ci(0.452, 0.0071, 37, 0.95)).toBe('0.452 [0.438, 0.466]');
    expect(ci(-1.5, 2.3, 7, 0.9)).toBe('−1.5 [−5.9, 2.9]');
    expect(ci(3.14159, 0.000962, 20, 0.999)).toBe('3.1416 [3.1379, 3.1453]');
  });

  it('styles, units, degrees and the level text', () => {
    const o = { level: 0.95, dof: 10 };
    expect(formatConfidenceInterval(47.2, 0.6, '', o)).toBe('47.2 (95% CI 45.9 to 48.5)');
    expect(formatConfidenceInterval(47.2, 0.6, '', { ...o, style: 'range' })).toBe('45.9 to 48.5');
    // SI in, display unit out: 47.2\u202fmA/cm² = 472 A/m²
    expect(formatConfidenceInterval(472, 6, 'mA/cm^2', o)).toBe('47.2\u202fmA/cm² (95% CI 45.9 to 48.5\u202fmA/cm²)');
    expect(formatConfidenceInterval(472, 6, 'mA/cm^2', { ...o, style: 'brackets' })).toBe('47.2 [45.9, 48.5]\u202fmA/cm²');
    expect(formatConfidenceInterval((47.2 * Math.PI) / 180, (0.6 * Math.PI) / 180, 'deg', o)).toBe('47.2° (95% CI 45.9° to 48.5°)');
    expect(formatConfidenceInterval(47.2, 0.6, '', { level: 0.999, dof: 10, style: 'text' })).toMatch(/^47\.2 \(99\.9% CI /);
    // a bound that rounds to zero has no sign
    expect(formatConfidenceInterval(0.5, 0.25, '', { level: 0.95, dof: null, style: 'range' })).toBe('0.01 to 0.99');
    expect(formatConfidenceInterval(-0.49, 0.25, '', { level: 0.95, dof: null, style: 'range' })).toBe('−0.98 to 0.00');
  });

  it('uses the same place and value text as value(uncertainty)', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 3000; i++) {
      const s = 10 ** (rnd() * 12 - 7) * (1 + rnd());
      const v = (rnd() - 0.5) * s * 10 ** (rnd() * 6);
      const want = formatUncertain(v, s, { plain: true }).value.replace(/^-/, '−');
      const got = formatConfidenceInterval(v, s, '', { level: 0.95, dof: null, style: 'brackets' }).split(' ')[0];
      // formatUncertain keeps "−0.00" for a tiny negative value; the label rule writes 0 without sign
      expect(got, `v = ${v}, σ = ${s}`).toBe(want.replace(/^−(?=[0.]*$)/, ''));
      const place = pdgPlace(s);
      if (place <= 0) expect(want.split('.')[1]?.length ?? 0).toBe(-place + 0);
    }
  });

  it('parses ci formats and refuses bad ones', () => {
    expect(parseCiFormat('ci')).toEqual({ level: 0.95, style: 'text' });
    expect(parseCiFormat('ci99')).toEqual({ level: 0.99, style: 'text' });
    expect(parseCiFormat('ci99.9b')).toEqual({ level: 0.999, style: 'brackets' });
    expect(parseCiFormat('ci90r')).toEqual({ level: 0.9, style: 'range' });
    expect(parseCiFormat('.2f')).toBeUndefined();
    expect(() => parseCiFormat('ci100')).toThrow(/0 和 100/);
    expect(() => formatConfidenceInterval(1, 0.1, '', { level: 0.95, dof: 0 })).toThrow(/自由度/);
    expect(() => formatConfidenceInterval(1, 0, '', { level: 0.95, dof: 3 })).toThrow(FormatError);
  });
});

describe('{name in unit:ci} in a label, from a real fit', () => {
  const t = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const y = [1.02, 3.51, 5.97, 8.62, 10.95, 13.58, 15.99, 18.47, 21.06, 23.44];
  const model = (sigma: boolean) =>
    compileModel({
      fits: { line: { data: 'run', x: 't', y: 'y', ...(sigma ? { sigma: 's' } : {}), model: 'a + b*t', params: { a: '0 mm', b: '1 mm/s' } } },
      data: { run: { columns: { t: { unit: 's', values: t }, y: { unit: 'mm', values: y }, s: { unit: 'mm', values: t.map(() => 0.2) } } } },
    });

  it('scaled uncertainties: Student t with the fit’s 8 degrees of freedom', () => {
    const m = model(false);
    expect(m.errors).toEqual([]);
    const v = m.evaluate(0);
    expect(formatTemplate('{b in mm/s:ci}', m, v)).toBe('2.496\u202fmm/s (95% CI 2.481 to 2.512\u202fmm/s)');
    expect(formatTemplate('{b in mm/s:ci99b}', m, v)).toBe('2.496 [2.473, 2.519]\u202fmm/s');
    expect(formatTemplate('Coef., {a in mm:.3g} / 95% CI = {a in mm:ci95r}', m, v)).toBe('Coef., 1.03\u202fmm / 95% CI = 0.94 to 1.11\u202fmm');
    expect(formatTemplate('{a in mm:ci99}', m, v)).toBe('1.03\u202fmm (99% CI 0.91 to 1.15\u202fmm)');
    // value text agrees with {a in mm:u}
    expect(formatTemplate('{a in mm:u}', m, v)).toBe('1.03(4) mm');
  });

  it('given σ of the data: the normal quantile', () => {
    const m = model(true);
    expect(m.errors).toEqual([]);
    expect(formatTemplate('{b in mm/s:cib}', m, m.evaluate(0))).toBe('2.496 [2.453, 2.539]\u202fmm/s');
  });

  it('refuses a quantity that is not fitted, and a missing unit', () => {
    const m = compileModel({ params: { L: param(1, 'm') } });
    expect(() => formatTemplate('{L in m:ci}', m, m.evaluate(0))).toThrow(/不是拟合参数，没有置信区间/);
    const f = model(false);
    expect(() => formatTemplate('{b:ci}', f, f.evaluate(0))).toThrow(/要写明显示单位/);
  });
});

describe('civ: the value alone, at the place of its interval', () => {
  it('rounds the value as the range is rounded', () => {
    // σ = 0.32 → PDG keeps two digits (0.32), so the place is 0.01
    expect(formatConfidenceInterval(47.2468, 0.32, '', { level: 0.95, dof: null, style: 'value' })).toBe('47.25');
    expect(parseCiFormat('civ')).toEqual({ level: 0.95, style: 'value' });
  });
});

describe('units with spaces in placeholders', () => {
  it('{J in mA cm^-2:.2f} reads the whole unit up to the format, as mA/cm^2 does', () => {
    const m = compileModel({ params: { J: param(7.2, 'A/m^2') } });
    const v = m.evaluate(0);
    expect(formatTemplate('{J in mA cm^-2:.2f}', m, v)).toBe(formatTemplate('{J in mA/cm^2:.2f}', m, v).replace('mA/cm^2', 'mA cm^-2').replace('mA/cm²', 'mA cm⁻²'));
    expect(formatTemplate('{J in mA cm^-2:#.3f}', m, v)).toBe('0.720');
    expect(formatTemplate('{J in  mA cm^-2 }', m, v)).toBe(formatTemplate('{J in mA cm^-2}', m, v));
    expect(() => formatTemplate('{J in mA cm^-3}', m, v)).toThrow(/不能用/);
  });
});

describe('final round: declared units and bare numbers', () => {
  it('a dimensionless quantity declared in deg or % is shown in that unit, with or without a format', () => {
    const m = compileModel({ params: { theta: param(25, 'deg'), eff: param(12.5, '%'), n: param(3, '') } });
    const v = m.evaluate(0);
    expect(formatTemplate('{theta:.3f} | {theta} | {eff:.1f} | {n:.1f} | {theta in rad:.4f} | {theta:#.1f}', m, v).replace(/\s/gu, ' ')).toBe('25.000° | 25.0° | 12.5 % | 3.0 | 0.4363 rad | 25.0');
  });
  it('#u and #ci: value with uncertainty or interval, without the unit (a table column whose header has it)', () => {
    const m = compileModel({
      data: { t: { type: 'table', columns: { x: { unit: 's', values: [0, 1, 2, 3, 4] }, y: { unit: 'mm', values: [0.1, 1.9, 4.2, 5.8, 8.1] } } } },
      fits: { f: fit({ data: 't', x: 'x', y: 'y', model: 'a0 + b0 * x', params: { a0: '0 m', b0: '1 mm/s' } }) },
    } as never);
    const v = m.evaluate(0);
    const withUnit = formatTemplate('{b0 in mm/s:u}', m, v);
    expect(withUnit.endsWith(' mm/s')).toBe(true);
    expect(formatTemplate('{b0 in mm/s:#u}', m, v)).toBe(withUnit.slice(0, -' mm/s'.length));
    // the interval forms put a narrow no-break space before the unit: the bare forms must have no unit at all
    const ci = formatTemplate('{b0 in mm/s:ci}', m, v);
    expect(ci).toContain('\u202fmm/s');
    for (const f of ['#ci', '#ci95r', '#ci95b', '#ci99']) expect(formatTemplate(`{b0 in mm/s:${f}}`, m, v)).not.toMatch(/mm\/s/);
    expect(formatTemplate('{b0 in mm/s:#ci}', m, v)).toBe(ci.split('\u202fmm/s').join(''));
    expect(formatTemplate('{b0 in mm/s:#ci95r}', m, v)).toBe(formatTemplate('{b0 in mm/s:ci95r}', m, v).replace('\u202fmm/s', ''));
    expect(formatTemplate('{b0 in mm/s:#ci95r}', m, v)).toMatch(/^[\d.]+ to [\d.]+$/);
  });
});

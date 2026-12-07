/**
 * Tick positions for plot axes. Everything is computed in the unit the numbers
 * are written in (so a log axis in kHz has its decades at 1, 10, 100 kHz) and
 * converted to SI by the caller.
 */

export interface Tick {
  /** Value in the display unit. */
  value: number;
  major: boolean;
  /** The label of a major tick (plain text, or TeX between $). */
  label?: string;
}

/** 1, 2, 2.5, 5 × 10^k: the step closest to (hi − lo) / target. */
export function niceStep(lo: number, hi: number, target = 5): number {
  const raw = (hi - lo) / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  let best = p;
  for (const m of [1, 2, 2.5, 5, 10]) if (Math.abs(Math.log(m * p / raw)) < Math.abs(Math.log(best / raw))) best = m * p;
  return best;
}

/** Decimals needed to write multiples of `step` exactly (0.25 → 2, 5 → 0). */
export function decimalsFor(step: number): number {
  for (let d = 0; d <= 12; d++) {
    const scaled = step * Math.pow(10, d);
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9 * Math.max(1, scaled)) return d;
  }
  return 12;
}

/**
 * Linear ticks between lo and hi (display unit). `step` defaults to a nice one;
 * `minor` divides each step into that many parts.
 */
export function linearTicks(lo: number, hi: number, step = niceStep(lo, hi), minor = 0): Tick[] {
  if (!(step > 0)) throw new Error('刻度间距必须是正数');
  const k0 = Math.ceil(lo / step - 1e-9);
  const k1 = Math.floor(hi / step + 1e-9);
  if (k1 - k0 > 200) throw new Error('刻度太密（超过 200 个）');
  const out: Tick[] = [];
  const sub = minor > 1 ? step / minor : 0;
  for (let k = k0 - 1; k <= k1; k++) {
    const v = k * step;
    // written as k·step so 0.1 + 0.2 never shows up
    if (k >= k0) out.push({ value: v === 0 ? 0 : v, major: true });
    if (sub) {
      for (let j = 1; j < minor; j++) {
        const m = v + j * sub;
        if (m >= lo - 1e-9 * step && m <= hi + 1e-9 * step) out.push({ value: m, major: false });
      }
    }
  }
  return out.sort((a, b) => a.value - b.value);
}

/**
 * Log ticks: majors at the powers of ten inside [lo, hi], minors at 2…9 times
 * them. A range of less than one decade gets majors at 1, 2, 5 × 10^k instead.
 */
export function logTicks(lo: number, hi: number, minor = true): Tick[] {
  if (!(lo > 0 && hi > lo)) throw new Error('对数轴的范围必须是正数且从小到大');
  const e0 = Math.floor(Math.log10(lo) + 1e-12);
  const e1 = Math.ceil(Math.log10(hi) - 1e-12);
  if (e1 - e0 > 60) throw new Error('对数轴跨度太大（超过 60 个数量级）');
  const inside = (v: number) => v >= lo * (1 - 1e-12) && v <= hi * (1 + 1e-12);
  const decades: number[] = [];
  for (let e = e0; e <= e1; e++) decades.push(e);
  const powers = decades.filter((e) => inside(Math.pow(10, e)));
  const out: Tick[] = [];
  if (powers.length >= 2) {
    for (const e of decades) {
      const p = Math.pow(10, e);
      if (inside(p)) out.push({ value: p, major: true, label: `$10^{${e}}$` });
      if (minor) for (let m = 2; m <= 9; m++) if (inside(m * p)) out.push({ value: m * p, major: false });
    }
  } else {
    // less than a decade: 1, 2, 5 × 10^k as majors, written out
    for (const e of decades) {
      const p = Math.pow(10, e);
      for (let m = 1; m <= 9; m++) {
        const v = m * p;
        if (!inside(v)) continue;
        const major = m === 1 || m === 2 || m === 5;
        if (major || minor) out.push({ value: v, major, ...(major ? { label: plain(m, e) } : {}) });
      }
    }
  }
  return out.sort((a, b) => a.value - b.value);
}

/** m × 10^e written without exponent: 2, 50, 0.005. */
function plain(m: number, e: number): string {
  if (e >= 0) return String(m * Math.pow(10, e));
  return `${m < 0 ? '−' : ''}0.${'0'.repeat(-e - 1)}${Math.abs(m)}`;
}

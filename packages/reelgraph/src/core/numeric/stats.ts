/**
 * Distribution functions for confidence levels: the standard normal and Student's t, their
 * cumulative distributions and quantiles. Written out (no library) like special.ts, and tested
 * against 50-digit mpmath values (tests/numeric/reference.json).
 *
 * - normalCdf(z) = Φ(z), normalQuantile(p) = Φ⁻¹(p)
 * - studentCdf(t, ν), studentQuantile(p, ν): Student's t with ν degrees of freedom (ν > 0, real)
 */
import { brent } from './roots';
import { SpecialError } from './special';

// Lanczos approximation, g = 7, 9 terms: Γ(x) = √(2π) (x + g − ½)^(x − ½) e^−(x + g − ½) A(x)
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
const G = 7;
const lanczosSum = (x: number) => {
  let a = LANCZOS[0];
  for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x - 1 + i);
  return a;
};

/** ln Γ(x) for x > 0 (relative error ~1e-15). */
export function lgamma(x: number): number {
  if (!(x > 0)) throw new SpecialError(`lgamma 需要 x > 0（这里是 ${x}）`);
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x);
  const t = x + G - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (x - 0.5) * Math.log(t) - t + Math.log(lanczosSum(x));
}

/**
 * ln B(a, b) = ln Γ(a) + ln Γ(b) − ln Γ(a + b), combined inside the Lanczos form so that large a
 * with small b (many degrees of freedom) does not lose digits to cancellation.
 */
export function lbeta(a: number, b: number): number {
  if (a < b) [a, b] = [b, a];
  if (b < 0.5 || !(a > 0)) return lgamma(a) + lgamma(b) - lgamma(a + b);
  const c = a + b;
  const bgh = b + G - 0.5;
  const cgh = c + G - 0.5;
  return (
    0.5 * Math.log(2 * Math.PI) +
    Math.log((lanczosSum(a) * lanczosSum(b)) / lanczosSum(c)) +
    (a - 0.5) * Math.log1p(-b / cgh) +
    (b - 0.5) * Math.log(bgh) -
    b * Math.log(cgh) -
    (G - 0.5)
  );
}

/** Continued fraction for the incomplete beta function (modified Lentz). */
function betacf(a: number, b: number, x: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 1000; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + aa / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-16) return h;
  }
  throw new SpecialError('不完全 beta 函数的连分式没有收敛');
}

/**
 * Regularized incomplete beta I_x(a, b), 0 ≤ x ≤ 1. `y` = 1 − x when the caller has it exactly
 * (x close to 1 would lose digits in 1 − x).
 */
export function betainc(a: number, b: number, x: number, y = 1 - x): number {
  if (!(a > 0 && b > 0)) throw new SpecialError('betainc 需要 a > 0、b > 0');
  if (!(x >= 0 && x <= 1)) throw new SpecialError('betainc 需要 0 ≤ x ≤ 1');
  if (x === 0 || x === 1) return x;
  // ln of the one closer to 1 from the other one's log1p: a large a times ln x keeps its digits
  const lnx = x > 0.5 ? Math.log1p(-y) : Math.log(x);
  const lny = y > 0.5 ? Math.log1p(-x) : Math.log(y);
  const lnFront = -lbeta(a, b) + a * lnx + b * lny;
  // the continued fraction converges fast for x < (a+1)/(a+b+2); use the symmetry otherwise
  if (x < (a + 1) / (a + b + 2)) return (Math.exp(lnFront) * betacf(a, b, x)) / a;
  return 1 - (Math.exp(lnFront) * betacf(b, a, y)) / b;
}

/** Regularized lower incomplete gamma P(a, x) and upper Q(a, x) = 1 − P, computed without cancellation. */
function gammaPQ(a: number, x: number): { P: number; Q: number } {
  if (x <= 0) return { P: 0, Q: 1 };
  const lnFront = a * Math.log(x) - x - lgamma(a);
  if (x < a + 1) {
    // series
    let sum = 1 / a;
    let term = sum;
    for (let n = 1; n < 2000; n++) {
      term *= x / (a + n);
      sum += term;
      if (Math.abs(term) < Math.abs(sum) * 1e-17) break;
    }
    const P = Math.exp(lnFront) * sum;
    return { P, Q: 1 - P };
  }
  // continued fraction (modified Lentz) for Q
  const tiny = 1e-300;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 2000; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-16) break;
  }
  const Q = Math.exp(lnFront) * h;
  return { P: 1 - Q, Q };
}

/** Φ(z), the standard normal distribution: ½·erfc(−z/√2), with erfc from Q(½, z²/2). */
export function normalCdf(z: number): number {
  if (z === 0) return 0.5;
  const { P, Q } = gammaPQ(0.5, (z * z) / 2);
  return z > 0 ? 0.5 + 0.5 * P : 0.5 * Q;
}

/** Student's t distribution with ν degrees of freedom: P(T ≤ t). */
export function studentCdf(t: number, nu: number): number {
  if (!(nu > 0)) throw new SpecialError(`t 分布的自由度要大于 0（这里是 ${nu}）`);
  if (t === 0) return 0.5;
  // x = ν/(ν + t²) and 1 − x = t²/(ν + t²), both without cancellation
  const tail = 0.5 * betainc(nu / 2, 0.5, nu / (nu + t * t), (t * t) / (nu + t * t));
  return t > 0 ? 1 - tail : tail;
}

/** The root of cdf(x) = p on x ≥ 0 for p ≥ ½ (by Brent, bracket grown as needed); symmetric below. */
function quantile(cdf: (x: number) => number, p: number, name: string): number {
  if (!(p > 0 && p < 1)) throw new SpecialError(`${name} 的概率要在 0 和 1 之间（这里是 ${p}）`);
  if (p === 0.5) return 0;
  if (p < 0.5) return -quantile(cdf, 1 - p, name);
  let hi = 1;
  while (cdf(hi) < p) {
    hi *= 2;
    if (hi > 1e12) throw new SpecialError(`${name}：概率 ${p} 太接近 1`);
  }
  return brent((x) => cdf(x) - p, 0, hi, 1e-15);
}

/** Φ⁻¹(p). */
export const normalQuantile = (p: number) => quantile(normalCdf, p, '正态分布分位数');

/** The t value with P(T ≤ t) = p for ν degrees of freedom. */
export const studentQuantile = (p: number, nu: number) => quantile((t) => studentCdf(t, nu), p, 't 分布分位数');

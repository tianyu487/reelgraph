/**
 * Initial value problems y' = f(t, y): the Dormand–Prince 5(4) pair with
 * step-size control and 4th-order continuous output, as in DOPRI5
 * (E. Hairer, S. P. Nørsett, G. Wanner, "Solving Ordinary Differential
 * Equations I", 2nd ed., Springer 1993, §II.5 and the DOPRI5 code).
 *
 * Events: after each accepted step every event function g(t, y) is checked
 * for a sign change; the crossing is found with Brent's method on the
 * continuous output, to the precision of the doubles.
 *
 * Failure is reported, never papered over: a step size below the resolution
 * of t, too many steps, or a non-finite derivative stop with an OdeError.
 */
import { brent } from './roots';

export class OdeError extends Error {
  constructor(
    message: string,
    /** Time where it happened, s. */
    public t?: number,
  ) {
    super(message);
  }
}

export type Rhs = (t: number, y: Float64Array, dy: Float64Array) => void;

export interface EventSpec {
  g: (t: number, y: Float64Array) => number;
  /** 'up': g goes from negative to positive; 'down': the reverse; 'both' (default). */
  direction?: 'up' | 'down' | 'both';
  /** Stop integrating at the first occurrence. */
  terminal?: boolean;
}

export interface OdeOptions {
  rtol: number;
  /** One per component, or one for all. */
  atol: number | ArrayLike<number>;
  /** Largest step, s (default: the whole span). */
  hmax?: number;
  /** Default 1e6. */
  maxSteps?: number;
  events?: EventSpec[];
}

export interface OdeSolution {
  t0: number;
  /** Where integration ended (t1, or the time of a terminal event). */
  tEnd: number;
  /** State at time t (t0 ≤ t ≤ tEnd), from the continuous output. */
  at(t: number, out?: Float64Array): Float64Array;
  /** Times of each event's occurrences, in order. */
  events: number[][];
  steps: number;
  rejected: number;
  evaluations: number;
  /** The last 15 accepted steps all looked stiff (Hairer's test); results are still within tolerance. */
  stiff: boolean;
}

// Dormand & Prince (1980) coefficients
const C2 = 1 / 5, C3 = 3 / 10, C4 = 4 / 5, C5 = 8 / 9;
const A21 = 1 / 5;
const A31 = 3 / 40, A32 = 9 / 40;
const A41 = 44 / 45, A42 = -56 / 15, A43 = 32 / 9;
const A51 = 19372 / 6561, A52 = -25360 / 2187, A53 = 64448 / 6561, A54 = -212 / 729;
const A61 = 9017 / 3168, A62 = -355 / 33, A63 = 46732 / 5247, A64 = 49 / 176, A65 = -5103 / 18656;
const A71 = 35 / 384, A73 = 500 / 1113, A74 = 125 / 192, A75 = -2187 / 6784, A76 = 11 / 84;
const E1 = 71 / 57600, E3 = -71 / 16695, E4 = 71 / 1920, E5 = -17253 / 339200, E6 = 22 / 525, E7 = -1 / 40;
// continuous output (Hairer's contd5)
const D1 = -12715105075 / 11282082432, D3 = 87487479700 / 32700410799, D4 = -10690763975 / 1880347072;
const D5 = 701980252875 / 199316789632, D6 = -1453857185 / 822651844, D7 = 69997945 / 29380423;

interface Segment {
  t: number;
  h: number;
  /** 5 × n coefficients of the interpolating polynomial. */
  r: Float64Array;
}

export function solveOde(f: Rhs, t0: number, t1: number, y0: ArrayLike<number>, opts: OdeOptions): OdeSolution {
  const n = y0.length;
  if (!(t1 > t0)) throw new OdeError(`求解区间的终点（${t1} s）必须大于起点（${t0} s）`);
  if (!(opts.rtol > 0)) throw new OdeError('rtol 必须大于 0');
  const atol = new Float64Array(n);
  for (let i = 0; i < n; i++) atol[i] = typeof opts.atol === 'number' ? opts.atol : opts.atol[i];
  if (!atol.every((a) => a > 0)) throw new OdeError('atol 必须大于 0');
  const rtol = opts.rtol;
  const hmax = Math.min(opts.hmax ?? Infinity, t1 - t0);
  const maxSteps = opts.maxSteps ?? 1_000_000;
  const events = opts.events ?? [];

  let evaluations = 0;
  const call = (t: number, y: Float64Array, dy: Float64Array) => {
    f(t, y, dy);
    evaluations++;
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(dy[i])) throw new OdeError(`t = ${fmt(t)} s 时第 ${i + 1} 个变化率不是有限数（${dy[i]}）`, t);
    }
  };

  const y = Float64Array.from(y0);
  if (!y.every(Number.isFinite)) throw new OdeError('初值必须是有限数');
  const k1 = new Float64Array(n), k2 = new Float64Array(n), k3 = new Float64Array(n), k4 = new Float64Array(n);
  const k5 = new Float64Array(n), k6 = new Float64Array(n), k7 = new Float64Array(n);
  const y1 = new Float64Array(n), ys = new Float64Array(n);
  const sc = (i: number, a: number, b: number) => atol[i] + rtol * Math.max(Math.abs(a), Math.abs(b));

  call(t0, y, k1);

  // initial step (Hairer, Nørsett & Wanner, §II.4)
  let h: number;
  {
    let d0 = 0, d1 = 0;
    for (let i = 0; i < n; i++) {
      const s = atol[i] + rtol * Math.abs(y[i]);
      d0 += (y[i] / s) ** 2;
      d1 += (k1[i] / s) ** 2;
    }
    d0 = Math.sqrt(d0 / n);
    d1 = Math.sqrt(d1 / n);
    let h0 = d0 < 1e-10 || d1 < 1e-10 ? 1e-6 : 0.01 * (d0 / d1);
    h0 = Math.min(h0, hmax);
    for (let i = 0; i < n; i++) ys[i] = y[i] + h0 * k1[i];
    call(t0 + h0, ys, k2);
    let d2 = 0;
    for (let i = 0; i < n; i++) d2 += ((k2[i] - k1[i]) / (atol[i] + rtol * Math.abs(y[i]))) ** 2;
    d2 = Math.sqrt(d2 / n) / h0;
    const h1 = Math.max(d1, d2) <= 1e-15 ? Math.max(1e-6, h0 * 1e-3) : (0.01 / Math.max(d1, d2)) ** (1 / 5);
    h = Math.min(100 * h0, h1, hmax);
  }

  const segments: Segment[] = [];
  const eventTimes: number[][] = events.map(() => []);
  const gPrev = events.map((e) => e.g(t0, y));
  let t = t0;
  let steps = 0;
  let rejected = 0;
  let lastRejected = false;
  let errOld = 1e-4;
  let stiffCount = 0;
  let nonStiff = 0;
  let stiff = false;
  let done = false;

  while (!done) {
    if (steps + rejected >= maxSteps) throw new OdeError(`超过 ${maxSteps} 步仍未算到 t = ${fmt(t1)} s（停在 ${fmt(t)} s），方程可能是刚性的或有奇点`, t);
    const last = t + 1.01 * h >= t1;
    if (last) h = t1 - t;
    if (h < 16 * Number.EPSILON * Math.max(Math.abs(t), 1e-300) || h <= 0) {
      throw new OdeError(`t = ${fmt(t)} s 处步长缩到 ${h.toExponential(2)} s，低于时间的分辨率；方程在这里可能有奇点`, t);
    }

    for (let i = 0; i < n; i++) ys[i] = y[i] + h * A21 * k1[i];
    call(t + C2 * h, ys, k2);
    for (let i = 0; i < n; i++) ys[i] = y[i] + h * (A31 * k1[i] + A32 * k2[i]);
    call(t + C3 * h, ys, k3);
    for (let i = 0; i < n; i++) ys[i] = y[i] + h * (A41 * k1[i] + A42 * k2[i] + A43 * k3[i]);
    call(t + C4 * h, ys, k4);
    for (let i = 0; i < n; i++) ys[i] = y[i] + h * (A51 * k1[i] + A52 * k2[i] + A53 * k3[i] + A54 * k4[i]);
    call(t + C5 * h, ys, k5);
    for (let i = 0; i < n; i++) ys[i] = y[i] + h * (A61 * k1[i] + A62 * k2[i] + A63 * k3[i] + A64 * k4[i] + A65 * k5[i]);
    const tph = last ? t1 : t + h;
    call(tph, ys, k6);
    for (let i = 0; i < n; i++) y1[i] = y[i] + h * (A71 * k1[i] + A73 * k3[i] + A74 * k4[i] + A75 * k5[i] + A76 * k6[i]);
    call(tph, y1, k7);

    let err = 0;
    for (let i = 0; i < n; i++) {
      const e = h * (E1 * k1[i] + E3 * k3[i] + E4 * k4[i] + E5 * k5[i] + E6 * k6[i] + E7 * k7[i]);
      err += (e / sc(i, y[i], y1[i])) ** 2;
    }
    err = Math.sqrt(err / n);

    if (!(err <= 1)) {
      // rejected (also when err is NaN)
      rejected++;
      lastRejected = true;
      const fac = Number.isFinite(err) ? Math.max(0.2, 0.9 * err ** -0.2) : 0.1;
      h *= Math.min(1, fac);
      continue;
    }

    // stiffness test (Hairer's DOPRI5): h·|λ| estimated from k7 − k6 against y1 − ys
    let num = 0, den = 0;
    for (let i = 0; i < n; i++) {
      num += (k7[i] - k6[i]) ** 2;
      den += (y1[i] - ys[i]) ** 2;
    }
    if (den > 0 && h * Math.sqrt(num / den) > 3.25) {
      nonStiff = 0;
      if (++stiffCount >= 15) stiff = true;
    } else if (++nonStiff >= 6) stiffCount = 0;

    // continuous output on [t, t + h]
    const r = new Float64Array(5 * n);
    for (let i = 0; i < n; i++) {
      const dy = y1[i] - y[i];
      const bspl = h * k1[i] - dy;
      r[i] = y[i];
      r[n + i] = dy;
      r[2 * n + i] = bspl;
      r[3 * n + i] = dy - h * k7[i] - bspl;
      r[4 * n + i] = h * (D1 * k1[i] + D3 * k3[i] + D4 * k4[i] + D5 * k5[i] + D6 * k6[i] + D7 * k7[i]);
    }
    const seg: Segment = { t, h: tph - t, r };
    segments.push(seg);
    steps++;

    // events
    let stopAt: number | null = null;
    for (let e = 0; e < events.length; e++) {
      const ev = events[e];
      const g1 = ev.g(tph, y1);
      const g0 = gPrev[e];
      gPrev[e] = g1;
      const dir = ev.direction ?? 'both';
      const up = g0 < 0 && g1 >= 0;
      const down = g0 > 0 && g1 <= 0;
      if (!((up && dir !== 'down') || (down && dir !== 'up'))) continue;
      const tmp = new Float64Array(n);
      const te = g1 === 0 ? tph : brent((tt) => ev.g(tt, interp(seg, n, tt, tmp)), t, tph);
      eventTimes[e].push(te);
      if (ev.terminal && (stopAt === null || te < stopAt)) stopAt = te;
    }

    t = tph;
    y.set(y1);
    k1.set(k7); // first-same-as-last
    if (stopAt !== null || last) {
      done = true;
      if (stopAt !== null) {
        t = stopAt;
        for (const list of eventTimes) while (list.length && list[list.length - 1] > stopAt) list.pop();
      }
      break;
    }

    // next step size (PI control, β = 0.04, as in DOPRI5)
    const beta = 0.04;
    let fac = err === 0 ? 10 : 0.9 * err ** (-0.2 + 0.75 * beta) * errOld ** beta;
    fac = Math.min(lastRejected ? 1 : 10, Math.max(0.2, fac));
    errOld = Math.max(err, 1e-4);
    lastRejected = false;
    h = Math.min(h * fac, hmax);
  }

  const tEnd = t;
  return {
    t0,
    tEnd,
    events: eventTimes,
    steps,
    rejected,
    evaluations,
    stiff,
    at(tq, out = new Float64Array(n)) {
      if (!(tq >= t0 && tq <= tEnd)) throw new OdeError(`t = ${fmt(tq)} s 不在求解区间 [${fmt(t0)}, ${fmt(tEnd)}] s 内`, tq);
      // binary search for the segment
      let lo = 0;
      let hi = segments.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (segments[mid].t <= tq) lo = mid;
        else hi = mid - 1;
      }
      return interp(segments[lo], n, tq, out);
    },
  };
}

function interp(seg: Segment, n: number, t: number, out: Float64Array): Float64Array {
  const th = seg.h === 0 ? 0 : (t - seg.t) / seg.h;
  const th1 = 1 - th;
  const r = seg.r;
  for (let i = 0; i < n; i++) {
    out[i] = r[i] + th * (r[n + i] + th1 * (r[2 * n + i] + th * (r[3 * n + i] + th1 * r[4 * n + i])));
  }
  return out;
}

const fmt = (x: number) => String(Number(x.toPrecision(6)));

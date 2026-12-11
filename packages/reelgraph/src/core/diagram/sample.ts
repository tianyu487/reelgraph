/**
 * Adaptive sampling of a curve into a polyline whose distance from the true
 * curve is below a tolerance (in page mm).
 *
 * Each segment is accepted only when the curve at three interior points
 * (¼, ½, ¾) lies within the tolerance of the chord; otherwise it is split.
 * Where the function fails (NaN, a thrown error) or jumps (tan at π/2, floor, a
 * step), the path is broken instead of drawing a false vertical line.
 */
export type CurveFn = (u: number) => readonly [number, number] | null;

const MAX_DEPTH = 22;
const INITIAL = 64;

function distToChord(p: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let s = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  s = Math.max(0, Math.min(1, s));
  return Math.hypot(p[0] - (a[0] + s * dx), p[1] - (a[1] + s * dy));
}

/** Whether p projects onto the chord a–b within 2 % of one of its ends. */
function atAnEnd(p: readonly [number, number], a: readonly [number, number], b: readonly [number, number]): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const s = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return s < 0.02 || s > 0.98;
}

const safe = (f: CurveFn, u: number): readonly [number, number] | null => {
  try {
    const p = f(u);
    return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? p : null;
  } catch {
    return null;
  }
};

/** Pieces of polyline (a break starts a new piece). */
export function sampleCurve(f: CurveFn, a: number, b: number, tolerance: number): [number, number][][] {
  const pieces: [number, number][][] = [];
  let current: [number, number][] = [];
  const flush = () => {
    if (current.length > 1) pieces.push(current);
    current = [];
  };
  const emit = (p: readonly [number, number]) => {
    const last = current[current.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) current.push([p[0], p[1]]);
  };

  const refine = (u0: number, p0: readonly [number, number], u1: number, p1: readonly [number, number], depth: number) => {
    const h = u1 - u0;
    const pm = safe(f, u0 + h / 2);
    const q1 = safe(f, u0 + h / 4);
    const q3 = safe(f, u0 + (3 * h) / 4);
    if (!pm || !q1 || !q3) {
      if (depth >= MAX_DEPTH) {
        flush(); // undefined in here: break the path
        return;
      }
      if (pm) {
        refine(u0, p0, u0 + h / 2, pm, depth + 1);
        emit(pm);
        refine(u0 + h / 2, pm, u1, p1, depth + 1);
      } else {
        flush();
      }
      return;
    }
    const dev = Math.max(distToChord(pm, p0, p1), distToChord(q1, p0, p1), distToChord(q3, p0, p1));
    // a jump (floor, a step, if): every interior point sits at one end of a long chord, so the chord "fits"
    // once the interval is narrower than the tolerance. Such a chord is refined to the finest level and
    // then broken: a discontinuity is not joined by a vertical line.
    const jump = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 100 * tolerance && [q1, pm, q3].every((q) => atAnEnd(q, p0, p1));
    if (dev <= tolerance && !jump) return; // the chord p0–p1 is good enough
    if (depth >= MAX_DEPTH) {
      // still not converging at the finest level: a jump (tan at π/2). Break here.
      if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 100 * tolerance) {
        flush();
        emit(p1);
      }
      return;
    }
    refine(u0, p0, u0 + h / 2, pm, depth + 1);
    emit(pm);
    refine(u0 + h / 2, pm, u1, p1, depth + 1);
  };

  let u0 = a;
  let p0 = safe(f, a);
  if (p0) emit(p0);
  for (let i = 1; i <= INITIAL; i++) {
    const u1 = i === INITIAL ? b : a + ((b - a) * i) / INITIAL;
    const p1 = safe(f, u1);
    if (p0 && p1) {
      refine(u0, p0, u1, p1, 0);
      emit(p1);
    } else if (p1) {
      flush();
      emit(p1);
    } else flush();
    u0 = u1;
    p0 = p1;
  }
  flush();
  return pieces;
}

/** Largest distance from the true curve to the polyline, measured at `n` points. For tests. */
export function maxDeviation(f: CurveFn, a: number, b: number, pieces: [number, number][][], n = 20000): number {
  let worst = 0;
  const segs = pieces.flatMap((p) => p.slice(1).map((q, i) => [p[i], q] as const));
  for (let i = 0; i <= n; i++) {
    const p = safe(f, a + ((b - a) * i) / n);
    if (!p) continue;
    let best = Infinity;
    for (const [s, e] of segs) best = Math.min(best, distToChord(p, s, e));
    worst = Math.max(worst, best);
  }
  return worst;
}

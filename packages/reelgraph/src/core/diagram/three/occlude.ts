/**
 * Lines among solids (`layer: 'depth'`): which parts of a world segment the solids hide.
 *
 * A point p is hidden by a convex solid K when the ray from p toward the viewer (direction d) runs through
 * K: when f(p) = max{s : p + s d ∈ K} > ε. Along a segment p(t) = A + t (B − A):
 * - the ray meets K only for t in an interval D (the segment's page image against K's page outline, both
 *   convex). D is found from the outline polygon inside the true outline (within 1e-4 page units, as for
 *   the paint order) and widened by bisection on "the ray meets K" up to 2e-4 page units on both sides;
 * - on D, f(t) is concave (the set {(p, s) : p + s d ∈ K} is convex, f its upper boundary), so the hidden
 *   set {f > ε} is one interval: its maximum by golden-section search, its ends by bisection, to 1e-12 of t.
 * The hidden intervals of all solids are merged; the rest is drawn. ε = 1e-7 m (0.1 µm in the world):
 * a line lying on a solid's front face is not hidden by it. A box counts as full here: a line seen through
 * one of its holes is drawn as hidden.
 */
import { rayInterval, type Solid } from './solids';
import { add, mul, project, sub, type V2, type V3, type View } from './math';

const EPS = 1e-7;

/** t range (in [0, 1]) of a page segment inside a convex polygon (Cyrus–Beck); null if none. */
function clipSegment(a: V2, b: V2, poly: V2[]): [number, number] | null {
  if (poly.length < 3) return null;
  // orientation of the polygon
  let area = 0;
  for (let i = 0; i < poly.length; i++) area += poly[i][0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * poly[i][1];
  const sgn = area > 0 ? 1 : -1;
  let t0 = 0;
  let t1 = 1;
  const d: V2 = [b[0] - a[0], b[1] - a[1]];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    // inside: sgn * cross(q − p, x − p) ≥ 0
    const e: V2 = [q[0] - p[0], q[1] - p[1]];
    const num = sgn * (e[0] * (a[1] - p[1]) - e[1] * (a[0] - p[0]));
    const den = sgn * (e[0] * d[1] - e[1] * d[0]);
    if (Math.abs(den) < 1e-18) {
      if (num < 0) return null;
      continue;
    }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

/** The parts of segment A→B (t in [0, 1]) hidden by the solids, merged and sorted. */
export function hiddenIntervals(V: View, solids: Solid[], outlines: V2[][], A: V3, B: V3): [number, number][] {
  const AB = sub(B, A);
  const at = (t: number): V3 => add(A, mul(AB, t));
  const pa = project(V, A);
  const pb = project(V, B);
  const pageLen = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
  const out: [number, number][] = [];
  solids.forEach((s, k) => {
    const f = (t: number) => {
      const r = rayInterval(s, at(t), V.d);
      return r ? r[1] : -Infinity;
    };
    const meets = (t: number) => rayInterval(s, at(t), V.d) !== null;
    let D: [number, number] | null;
    if (pageLen < 1e-12) {
      // the segment points at the viewer: one page point, hidden where the solid lies in front of it
      D = meets(0) ? [0, 1] : null;
    } else {
      D = clipSegment(pa, pb, outlines[k]);
      if (!D) return;
      // widen to the true outline: at most 2e-4 page units beyond the polygon on each side
      const reach = 2e-4 / pageLen;
      const widen = (inside: number, outside: number) => {
        if (meets(outside)) return outside;
        let i = inside;
        let o = outside;
        for (let n = 0; n < 60; n++) {
          const m = (i + o) / 2;
          if (meets(m)) i = m;
          else o = m;
        }
        return i;
      };
      D = [widen(D[0], Math.max(0, D[0] - reach)), widen(D[1], Math.min(1, D[1] + reach))];
    }
    if (!D) return;
    const [d0, d1] = D;
    // the maximum of the concave f on D (golden section)
    let lo = d0;
    let hi = d1;
    const g = (Math.sqrt(5) - 1) / 2;
    let x1 = hi - g * (hi - lo);
    let x2 = lo + g * (hi - lo);
    let f1 = f(x1);
    let f2 = f(x2);
    for (let n = 0; n < 100 && hi - lo > 1e-13; n++) {
      if (f1 < f2) {
        lo = x1;
        x1 = x2;
        f1 = f2;
        x2 = lo + g * (hi - lo);
        f2 = f(x2);
      } else {
        hi = x2;
        x2 = x1;
        f2 = f1;
        x1 = hi - g * (hi - lo);
        f1 = f(x1);
      }
    }
    const tm = (lo + hi) / 2;
    const fm = Math.max(f(tm), f(d0), f(d1));
    if (!(fm > EPS)) return;
    const peak = f(tm) > EPS ? tm : f(d0) > EPS ? d0 : d1;
    // ends of {f > EPS}: bisection on each side of the peak
    const edge = (inside: number, outside: number) => {
      if (f(outside) > EPS) return outside;
      let i = inside;
      let o = outside;
      for (let n = 0; n < 60; n++) {
        const m = (i + o) / 2;
        if (f(m) > EPS) i = m;
        else o = m;
      }
      return (i + o) / 2;
    };
    out.push([edge(peak, d0), edge(peak, d1)]);
  });
  out.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const iv of out) {
    const last = merged[merged.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else merged.push([...iv]);
  }
  return merged;
}

/** The visible pieces of [0, 1] (each [t0, t1]), dropping pieces shorter than 1e-9. */
export function visiblePieces(hidden: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  let t = 0;
  for (const [a, b] of hidden) {
    if (a > t + 1e-9) out.push([t, a]);
    t = Math.max(t, b);
  }
  if (t < 1 - 1e-9) out.push([t, 1]);
  return out;
}

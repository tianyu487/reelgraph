/**
 * Vector helpers, the orthographic view, GJK distances between convex sets given by support functions, and
 * convex polygons on the page (hull, clipping, area). Used by the 3-D scenes (`three.ts`).
 *
 * World coordinates are SI metres, right-handed (x, y, z). Page coordinates are page units (mm or px), x to
 * the right, y down, as everywhere else in diagrams.
 */

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => mul(a, 1 / len(a));

/**
 * An orthographic view. `d` points from the scene toward the viewer, `r` is page-right, `u` page-up;
 * (r, u, d) is a right-handed orthonormal basis. For azimuth az and elevation el (radians):
 *   d = (cos el cos az, cos el sin az, sin el),  r = (−sin az, cos az, 0),  u = d × r.
 * +z always points up the page (u·z = cos el ≥ 0). The isometric view is az = 45°, el = atan(1/√2):
 * +x goes to the lower left, +y to the lower right (both 30° below horizontal), +z straight up, and every
 * axis is shortened by √(2/3).
 * A world point p (m) is on the page at (o_x + s p·r, o_y − s p·u); `s` is page units per metre.
 */
export interface View {
  r: V3;
  u: V3;
  d: V3;
  s: number;
  o: V2;
}

export const ISO_AZIMUTH = Math.PI / 4;
export const ISO_ELEVATION = Math.atan(Math.SQRT1_2);

export function makeView(azimuth: number, elevation: number, s: number, o: V2): View {
  const ca = Math.cos(azimuth);
  const sa = Math.sin(azimuth);
  const ce = Math.cos(elevation);
  const se = Math.sin(elevation);
  const d: V3 = [ce * ca, ce * sa, se];
  const r: V3 = [-sa, ca, 0];
  return { r, u: cross(d, r), d, s, o };
}

export const project = (V: View, p: V3): [number, number] => [V.o[0] + V.s * dot(p, V.r), V.o[1] - V.s * dot(p, V.u)];
/** A world vector as a page vector. */
export const pageVec = (V: View, w: V3): [number, number] => [V.s * dot(w, V.r), -V.s * dot(w, V.u)];
/** The world direction whose dot product with points gives the page dot product with `w`: Mᵀw. */
export const worldDir = (V: View, w: V2): V3 => sub(mul(V.r, w[0]), mul(V.u, w[1]));
/** The point of the line through page point q (along d) in the plane through the world origin ⊥ d. */
export const unproject = (V: View, q: V2): V3 => add(mul(V.r, (q[0] - V.o[0]) / V.s), mul(V.u, -(q[1] - V.o[1]) / V.s));

// ---- GJK ---------------------------------------------------------------------------------------------

type Support = (w: V3) => V3;

/** Closest point to the origin of the convex hull of ≤ 4 points, and the smallest subset spanning it. */
function closestOnSimplex(pts: V3[]): { p: V3; set: V3[] } {
  let best: { p: V3; set: V3[]; d: number } | null = null;
  const n = pts.length;
  for (let mask = 1; mask < 1 << n; mask++) {
    const set = pts.filter((_, i) => mask & (1 << i));
    const k = set.length - 1;
    const p0 = set[0];
    const e = set.slice(1).map((q) => sub(q, p0));
    // minimise |p0 + Σ μ_j e_j|²: G μ = −Eᵀ p0
    const G = e.map((a) => e.map((b) => dot(a, b)));
    const rhs = e.map((a) => -dot(a, p0));
    const mu = solve(G, rhs);
    if (k > 0 && !mu) continue;
    const lam = [1 - (mu ?? []).reduce((s, x) => s + x, 0), ...(mu ?? [])];
    if (lam.some((l) => l < -1e-12)) continue;
    let p = p0;
    (mu ?? []).forEach((m, j) => (p = add(p, mul(e[j], m))));
    const d = dot(p, p);
    if (!best || d < best.d * (1 - 1e-12) || (d <= best.d * (1 + 1e-12) && set.length < best.set.length)) best = { p, set, d };
  }
  return best ?? { p: pts[0], set: [pts[0]] };
}

/** Gaussian elimination with partial pivoting; null when (numerically) singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  const scale = Math.max(1e-300, ...A.map((row, i) => Math.abs(row[i])));
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) <= 1e-12 * scale) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * The distance between two convex sets given by their support functions (GJK with an exact closest-point
 * step over every face of the simplex). Returns an upper bound `distance` and a lower bound `lower` with
 * distance − lower ≤ `tol` (or 0 for both when the sets meet). Planar sets (page outlines, z = 0) work too.
 */
export function gjk(sa: Support, sb: Support, tol: number): { distance: number; lower: number } {
  const S = (w: V3) => sub(sa(w), sb(mul(w, -1)));
  let v = S([1, 0, 0]);
  let simplex: V3[] = [v];
  let lower = 0;
  for (let it = 0; it < 500; it++) {
    const vv = dot(v, v);
    const dist = Math.sqrt(vv);
    if (dist <= tol * 1e-3) return { distance: 0, lower: 0 };
    const w = S(mul(v, -1));
    lower = Math.max(lower, dot(v, w) / dist);
    if (dist - lower <= tol) return { distance: dist, lower: Math.max(0, lower) };
    if (simplex.some((q) => q[0] === w[0] && q[1] === w[1] && q[2] === w[2])) return { distance: dist, lower: Math.max(0, lower) };
    const c = closestOnSimplex([...simplex, w]);
    simplex = c.set;
    v = c.p;
    if (simplex.length === 4) return { distance: 0, lower: 0 };
  }
  const dist = len(v);
  return { distance: dist, lower: Math.max(0, lower) };
}

// ---- convex polygons on the page -----------------------------------------------------------------------

const cross2 = (o: V2, a: V2, b: V2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Convex hull, counter-clockwise in (x, y) with positive signed area (monotone chain). */
export function hull(points: V2[]): V2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const lower: V2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross2(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: V2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross2(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** The part of convex polygon `a` inside convex polygon `b` (both with positive signed area). */
export function clip(a: V2[], b: V2[]): V2[] {
  let out = a;
  for (let i = 0; i < b.length && out.length; i++) {
    const p = b[i];
    const q = b[(i + 1) % b.length];
    const inp = out;
    out = [];
    for (let j = 0; j < inp.length; j++) {
      const s = inp[j];
      const e = inp[(j + 1) % inp.length];
      const cs = cross2(p, q, s);
      const ce = cross2(p, q, e);
      if (cs >= 0) out.push(s);
      if ((cs >= 0) !== (ce >= 0)) {
        const t = cs / (cs - ce);
        out.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]);
      }
    }
  }
  return out;
}

/** Signed area and centroid of a polygon. */
export function areaCentroid(p: V2[]): { area: number; c: V2 } {
  let A = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const k = a[0] * b[1] - b[0] * a[1];
    A += k;
    cx += (a[0] + b[0]) * k;
    cy += (a[1] + b[1]) * k;
  }
  A /= 2;
  return { area: A, c: A !== 0 ? [cx / (6 * A), cy / (6 * A)] : p[0] ?? [0, 0] };
}

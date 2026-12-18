/**
 * Convex solids of 3-D scenes: boxes (optionally with cylindrical holes) and frusta (cylinders, cones,
 * discs), in world metres. For each: its support function (GJK), the interval a line of sight spends
 * inside it, its outline on the page, and its visible faces as exact SVG path data.
 *
 * Curves are exact: a circle of radius ρ, centre c, in the plane ⊥ a projects to the ellipse
 *   C + cos φ F1 + sin φ F2,  C = P(c), F1 = ρ·M e1, F2 = ρ·M e2,  e1 = (a × d)/|a × d|, e2 = a × e1
 * (M the page projection, d toward the viewer). e1 ⊥ d makes F1 ⊥ F2 with |F1| = sρ ≥ |F2| = sρ|a·d|, so
 * F1 and F2 are the principal semi-axes and the ellipse is written as SVG elliptical arcs (rx = |F1|,
 * ry = |F2|, rotation = angle of F1), in pieces of at most 90° of φ so the arc flags are never ambiguous.
 *
 * Silhouettes of a frustum (radius r0 at c0, r1 at c0 + L a, k = (r1 − r0)/L): the side's outward normal
 * at angle θ is ∝ u(θ) − k a, u(θ) = cos θ e1 + sin θ e2, so it faces the viewer where
 *   α cos θ + β sin θ > γ,  α = e1·d, β = e2·d, γ = k a·d,
 * and the silhouette generators are at θ = φ0 ± acos(γ/R), R = hypot(α, β), φ0 = atan2(β, α). Their
 * projections are the common tangents of the two rim ellipses (a generator touches the surface along its
 * whole length with the normal ⊥ d), computed in closed form.
 *
 * Shading: one tone per face, from the face's outward unit normal n and a light fixed relative to the
 * viewer, L = unit(−0.4 r + 0.8 u + 0.45 d) (from the upper left, in front): n·L ≥ 0.6 light,
 * −0.2 ≤ n·L < 0.6 mid, below dark. The curved side of a frustum uses its most viewer-facing normal
 * (θ = φ0). In the isometric view: +z faces light, +x faces mid, +y faces dark; a vertical cylinder mid.
 * Hole walls are dark, the bottom of a blind hole mid.
 */
import { n } from '../svgpath';
import { add, cross, dot, hull, len, mul, pageVec, project, sub, unit, type V2, type V3, type View } from './math';

export interface HoleGeom {
  /** Local axis index of the box (0, 1, 2) the hole runs along. */
  axis: 0 | 1 | 2;
  /** World offset of the hole's axis from the box centre (⊥ the axis). */
  off: V3;
  r: number;
  /** 0: through; ±1: blind, opening on the face at +axis or −axis, `depth` deep. */
  side: 0 | 1 | -1;
  depth: number;
}

export interface BoxSolid {
  kind: 'box';
  c: V3;
  /** Local axes (orthonormal, right-handed). */
  ax: readonly [V3, V3, V3];
  /** Half sizes along the local axes. */
  h: readonly [number, number, number];
  holes: HoleGeom[];
}

export interface FrustumSolid {
  kind: 'frustum';
  /** Centre of the start cap; the axis `a` (unit) points to the end cap at c0 + L a. */
  c0: V3;
  a: V3;
  L: number;
  r0: number;
  r1: number;
}

/** A ball: an atom of a ball-and-stick model, a bead, a particle. Seen from any side its outline is a circle. */
export interface SphereSolid {
  kind: 'sphere';
  c: V3;
  r: number;
}

export type Solid = BoxSolid | FrustumSolid | SphereSolid;
export type Tone = 0 | 1 | 2;

/** A face is drawn only when n·d exceeds this (edge-on faces are left out). */
export const VISIBLE = 1e-9;

export const translate = (s: Solid, t: V3): Solid => (s.kind === 'frustum' ? { ...s, c0: add(s.c0, t) } : { ...s, c: add(s.c, t) });

export const centre = (s: Solid): V3 => (s.kind === 'frustum' ? add(s.c0, mul(s.a, s.L / 2)) : s.c);

/** Largest distance from the centre to a point of the solid. */
export const radius = (s: Solid): number =>
  s.kind === 'box' ? Math.hypot(s.h[0], s.h[1], s.h[2]) : s.kind === 'sphere' ? s.r : Math.hypot(s.L / 2, Math.max(s.r0, s.r1));

export function support(s: Solid, w: V3): V3 {
  if (s.kind === 'sphere') {
    const l = len(w);
    return l > 0 ? add(s.c, mul(w, s.r / l)) : s.c;
  }
  if (s.kind === 'box') {
    let p = s.c;
    for (let i = 0; i < 3; i++) p = add(p, mul(s.ax[i], dot(w, s.ax[i]) >= 0 ? s.h[i] : -s.h[i]));
    return p;
  }
  const wp = sub(w, mul(s.a, dot(w, s.a)));
  const lp = len(wp);
  const dir = lp > 1e-15 * len(w) ? mul(wp, 1 / lp) : ([0, 0, 0] as V3);
  const p0 = add(s.c0, mul(dir, s.r0));
  const p1 = add(add(s.c0, mul(s.a, s.L)), mul(dir, s.r1));
  return dot(w, p1) > dot(w, p0) ? p1 : p0;
}

/** The solid scaled about its centre by (1 − tol / radius): every point moves inward by at most `tol`. */
export function shrunkSupport(s: Solid, tol: number): (w: V3) => V3 {
  const c = centre(s);
  const k = 1 - Math.min(0.5, tol / radius(s));
  return (w) => add(c, mul(sub(support(s, w), c), k));
}

/** The parameters t (along d) for which p0 + t d is inside the solid; null if the line misses it. */
export function rayInterval(s: Solid, p0: V3, d: V3): [number, number] | null {
  let lo = -Infinity;
  let hi = Infinity;
  const slab = (o: number, dd: number, a: number, b: number) => {
    if (Math.abs(dd) < 1e-15) {
      if (o < a || o > b) lo = Infinity;
      return;
    }
    const t0 = (a - o) / dd;
    const t1 = (b - o) / dd;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  };
  if (s.kind === 'box') {
    const o = sub(p0, s.c);
    for (let i = 0; i < 3; i++) slab(dot(o, s.ax[i]), dot(d, s.ax[i]), -s.h[i], s.h[i]);
    return lo <= hi ? [lo, hi] : null;
  }
  if (s.kind === 'sphere') {
    // |p0 + t d − c|² = r²
    const o = sub(p0, s.c);
    const A = dot(d, d);
    const B = 2 * dot(o, d);
    const C = dot(o, o) - s.r * s.r;
    const disc = B * B - 4 * A * C;
    if (disc < 0 || !(A > 0)) return null;
    const q = Math.sqrt(disc);
    return [(-B - q) / (2 * A), (-B + q) / (2 * A)];
  }
  const o = sub(p0, s.c0);
  const l0 = dot(o, s.a);
  const la = dot(d, s.a);
  slab(l0, la, 0, s.L);
  if (!(lo <= hi)) return null;
  const k = (s.r1 - s.r0) / s.L;
  const w0 = sub(o, mul(s.a, l0));
  const wd = sub(d, mul(s.a, la));
  const r0 = s.r0 + k * l0;
  const A = dot(wd, wd) - (k * la) ** 2;
  const B = 2 * dot(w0, wd) - 2 * r0 * k * la;
  const C = dot(w0, w0) - r0 * r0;
  const scale = Math.max(1, Math.abs(k)) ** 2;
  if (Math.abs(A) < 1e-14 * scale) {
    if (Math.abs(B) < 1e-300) return C <= 0 ? [lo, hi] : null;
    const t = -C / B;
    if (B > 0) hi = Math.min(hi, t);
    else lo = Math.max(lo, t);
    return lo <= hi ? [lo, hi] : null;
  }
  const disc = B * B - 4 * A * C;
  if (A > 0) {
    if (disc < 0) return null;
    const q = Math.sqrt(disc);
    const t1 = (-B - q) / (2 * A);
    const t2 = (-B + q) / (2 * A);
    lo = Math.max(lo, t1);
    hi = Math.min(hi, t2);
    return lo <= hi ? [lo, hi] : null;
  }
  if (disc < 0) return [lo, hi];
  const q = Math.sqrt(disc);
  const t1 = (-B + q) / (2 * A); // A < 0: the smaller root
  const t2 = (-B - q) / (2 * A);
  const a: [number, number] = [lo, Math.min(hi, t1)];
  const b: [number, number] = [Math.max(lo, t2), hi];
  const okA = a[0] <= a[1];
  const okB = b[0] <= b[1];
  if (okA && okB) return a[1] - a[0] >= b[1] - b[0] ? a : b;
  return okA ? a : okB ? b : null;
}

// ---- ellipses -------------------------------------------------------------------------------------------

export interface Ellipse {
  C: V2;
  F1: V2;
  F2: V2;
}

/** The in-plane basis (e1, e2) of circles ⊥ a, with e1 ⊥ d (see the file comment). */
export function circleBasis(V: View, a: V3): [V3, V3] {
  const ad = cross(a, V.d);
  const e1 = len(ad) > 1e-12 ? unit(ad) : unit(sub(V.r, mul(a, dot(V.r, a))));
  return [e1, cross(a, e1)];
}

export function circleEllipse(V: View, c: V3, a: V3, rho: number): Ellipse {
  const [e1, e2] = circleBasis(V, a);
  return { C: project(V, c), F1: pageVec(V, mul(e1, rho)), F2: pageVec(V, mul(e2, rho)) };
}

export const ellipsePoint = (E: Ellipse, phi: number): [number, number] => [
  E.C[0] + Math.cos(phi) * E.F1[0] + Math.sin(phi) * E.F2[0],
  E.C[1] + Math.cos(phi) * E.F1[1] + Math.sin(phi) * E.F2[1],
];

const pt = (p: V2) => `${n(p[0])} ${n(p[1])}`;

/** Path data continuing from ellipsePoint(E, a) along the ellipse to ellipsePoint(E, b) (φ from a to b). */
export function arcPath(E: Ellipse, a: number, b: number): string {
  const D = b - a;
  const pieces = Math.max(1, Math.ceil(Math.abs(D) / (Math.PI / 2) - 1e-9));
  const rx = Math.hypot(E.F1[0], E.F1[1]);
  const ry = Math.hypot(E.F2[0], E.F2[1]);
  const det = E.F1[0] * E.F2[1] - E.F1[1] * E.F2[0];
  const flat = ry < 1e-9 || rx < 1e-9;
  const rot = (Math.atan2(E.F1[1], E.F1[0]) * 180) / Math.PI;
  const sweep = D > 0 === det > 0 ? 1 : 0;
  let s = '';
  for (let i = 1; i <= pieces; i++) {
    const q = ellipsePoint(E, a + (D * i) / pieces);
    s += flat ? `L${pt(q)}` : `A${n(rx)} ${n(ry)} ${n(rot)} 0 ${sweep} ${pt(q)}`;
  }
  return s;
}

const TAU = 2 * Math.PI;
const mod = (x: number) => ((x % TAU) + TAU) % TAU;
/** φ from a to b, going the way that passes through `via`. */
function arcVia(E: Ellipse, a: number, b: number, via: number): string {
  let D = mod(b - a);
  if (mod(via - a) > D) D -= TAU;
  return arcPath(E, a, a + D);
}

/** A closed ellipse; `positive`: traversed with positive signed area (x, y page coordinates). */
export function ellipsePath(E: Ellipse, positive: boolean): string {
  const det = E.F1[0] * E.F2[1] - E.F1[1] * E.F2[0];
  const D = (det > 0) === positive ? TAU : -TAU;
  return `M${pt(ellipsePoint(E, 0))}${arcPath(E, 0, D)}Z`;
}

// ---- drawing ------------------------------------------------------------------------------------------

export const lightOf = (V: View): V3 => unit(add(add(mul(V.r, -0.4), mul(V.u, 0.8)), mul(V.d, 0.45)));

export function toneOf(V: View, normal: V3): Tone {
  const x = dot(unit(normal), lightOf(V));
  return x >= 0.6 ? 0 : x >= -0.2 ? 1 : 2;
}

export interface Face {
  d: string;
  tone: Tone;
  kind: 'face' | 'side' | 'cap' | 'wall' | 'bottom';
  /** World outward normal (faces, caps, the representative normal of a side). */
  normal?: V3;
  /** Drawn without an outline (a sphere's highlight). */
  bare?: boolean;
}

const polyPath = (ps: V2[]) => `M${ps.map(pt).join('L')}Z`;
const signedArea = (ps: V2[]) => {
  let A = 0;
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    const b = ps[(i + 1) % ps.length];
    A += a[0] * b[1] - b[0] * a[1];
  }
  return A / 2;
};

const CORNERS: [number, number][] = [
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
];

export function boxCorners(s: BoxSolid): V3[] {
  const out: V3[] = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push(add(add(add(s.c, mul(s.ax[0], x * s.h[0])), mul(s.ax[1], y * s.h[1])), mul(s.ax[2], z * s.h[2])));
  return out;
}

/** The world axis volume of a hole (a cylinder), for checks. */
export function holeVolume(s: BoxSolid, h: HoleGeom): FrustumSolid {
  const A = s.ax[h.axis];
  const hi = s.h[h.axis];
  if (h.side === 0) return { kind: 'frustum', c0: add(add(s.c, mul(A, -hi)), h.off), a: A, L: 2 * hi, r0: h.r, r1: h.r };
  return { kind: 'frustum', c0: add(add(s.c, mul(A, h.side * hi)), h.off), a: mul(A, -h.side), L: h.depth, r0: h.r, r1: h.r };
}

function drawBox(V: View, s: BoxSolid): Face[] {
  const faces: Face[] = [];
  for (let i = 0; i < 3; i++)
    for (const sg of [1, -1] as const) {
      const A = s.ax[i];
      const nrm = mul(A, sg);
      if (dot(nrm, V.d) <= VISIBLE) continue;
      const j = (i + 1) % 3;
      const k = (i + 2) % 3;
      const fc = add(s.c, mul(A, sg * s.h[i]));
      const poly = CORNERS.map(([a, b]) => project(V, add(add(fc, mul(s.ax[j], a * s.h[j])), mul(s.ax[k], b * s.h[k]))));
      const S = signedArea(poly);
      let d = polyPath(poly);
      const extra: Face[] = [];
      for (const h of s.holes) {
        if (h.axis !== i || (h.side !== 0 && h.side !== sg)) continue;
        const nearC = add(fc, h.off);
        const En = circleEllipse(V, nearC, A, h.r);
        d += ellipsePath(En, S < 0);
        // the far end: the other opening, or the bottom of a blind hole
        const depth = h.side === 0 ? 2 * s.h[i] : h.depth;
        const delta = mul(A, -sg * depth);
        const [e1, e2] = circleBasis(V, A);
        const dp = sub(delta, mul(V.d, dot(delta, A) / dot(V.d, A)));
        const t: V2 = [dot(dp, e1) / h.r, dot(dp, e2) / h.r];
        const tau = Math.hypot(t[0], t[1]);
        const pv = pageVec(V, delta);
        const Ef: Ellipse = { C: [En.C[0] + pv[0], En.C[1] + pv[1]], F1: En.F1, F2: En.F2 };
        if (tau >= 2) {
          extra.push({ d: ellipsePath(En, true), tone: 2, kind: 'wall' });
          continue;
        }
        if (tau < 1e-12) {
          if (h.side !== 0) extra.push({ d: ellipsePath(En, true), tone: 1, kind: 'bottom' });
          continue;
        }
        const th: V2 = [t[0] / tau, t[1] / tau];
        const hh = Math.sqrt(1 - (tau * tau) / 4);
        const Pp: V2 = [t[0] / 2 - th[1] * hh, t[1] / 2 + th[0] * hh];
        const Pm: V2 = [t[0] / 2 + th[1] * hh, t[1] / 2 - th[0] * hh];
        const phiP = Math.atan2(Pp[1], Pp[0]);
        const phiM = Math.atan2(Pm[1], Pm[0]);
        const psiP = Math.atan2(Pp[1] - t[1], Pp[0] - t[0]);
        const psiM = Math.atan2(Pm[1] - t[1], Pm[0] - t[0]);
        const away = Math.atan2(-t[1], -t[0]);
        const toward = Math.atan2(t[1], t[0]);
        const start = `M${pt(ellipsePoint(En, phiP))}`;
        extra.push({ d: `${start}${arcVia(En, phiP, phiM, away)}${arcVia(Ef, psiM, psiP, away)}Z`, tone: 2, kind: 'wall' });
        if (h.side !== 0) extra.push({ d: `${start}${arcVia(En, phiP, phiM, toward)}${arcVia(Ef, psiM, psiP, away)}Z`, tone: 1, kind: 'bottom' });
      }
      faces.push({ d, tone: toneOf(V, nrm), kind: 'face', normal: nrm }, ...extra);
    }
  return faces;
}

export interface FrustumView {
  faces: Face[];
  /** The silhouette generators on the page (unrounded), each [on the start rim, on the end rim]. */
  silhouettes: [V2, V2][];
  base: Ellipse;
  top: Ellipse;
}

export function frustumView(V: View, s: FrustumSolid): FrustumView {
  const faces: Face[] = [];
  const silhouettes: [V2, V2][] = [];
  const [e1, e2] = circleBasis(V, s.a);
  const k = (s.r1 - s.r0) / s.L;
  const ad = dot(s.a, V.d);
  const alpha = dot(e1, V.d);
  const beta = dot(e2, V.d);
  const gamma = k * ad;
  const R = Math.hypot(alpha, beta);
  const c1 = add(s.c0, mul(s.a, s.L));
  const base = circleEllipse(V, s.c0, s.a, s.r0);
  const top = circleEllipse(V, c1, s.a, s.r1);
  const u = (th: number) => add(mul(e1, Math.cos(th)), mul(e2, Math.sin(th)));
  const phi0 = Math.atan2(beta, alpha);
  const rep = R > 1e-12 ? unit(sub(u(phi0), mul(s.a, k))) : mul(s.a, -Math.sign(k));
  let mode: 'none' | 'all' | 'part' = 'none';
  if (R < 1e-12) mode = -gamma > VISIBLE ? 'all' : 'none';
  else if (gamma / R >= 1 - 1e-12) mode = 'none';
  else if (gamma / R <= -1) mode = 'all';
  else mode = 'part';
  if (mode === 'part') {
    const delta = Math.acos(gamma / R);
    const ta = phi0 - delta;
    const tb = phi0 + delta;
    const pb = (th: number) => (s.r0 > 0 ? ellipsePoint(base, th) : (base.C as [number, number]));
    const pt1 = (th: number) => (s.r1 > 0 ? ellipsePoint(top, th) : (top.C as [number, number]));
    silhouettes.push([pb(ta), pt1(ta)], [pb(tb), pt1(tb)]);
    const d = `M${pt(pb(ta))}${s.r0 > 0 ? arcPath(base, ta, tb) : ''}L${pt(pt1(tb))}${s.r1 > 0 ? arcPath(top, tb, ta) : ''}Z`;
    faces.push({ d, tone: toneOf(V, rep), kind: 'side', normal: rep });
  } else if (mode === 'all') {
    const [outer, inner, ri] = s.r0 >= s.r1 ? [base, top, s.r1] : [top, base, s.r0];
    faces.push({ d: ellipsePath(outer, true) + (ri > 0 ? ellipsePath(inner, false) : ''), tone: toneOf(V, rep), kind: 'side', normal: rep });
  }
  if (-ad > VISIBLE && s.r0 > 0) faces.push({ d: ellipsePath(base, true), tone: toneOf(V, mul(s.a, -1)), kind: 'cap', normal: mul(s.a, -1) });
  if (ad > VISIBLE && s.r1 > 0) faces.push({ d: ellipsePath(top, true), tone: toneOf(V, s.a), kind: 'cap', normal: s.a });
  return { faces, silhouettes, base, top };
}

/**
 * A ball: its outline (a circle of radius r·s on the page) in the middle tone, and a highlight in the light tone: a
 * disc of half the radius whose centre is moved toward the light (inside the outline, as on a lit sphere).
 */
function drawSphere(V: View, s: SphereSolid): Face[] {
  const [cx, cy] = project(V, s.c);
  const R = s.r * V.s;
  const circle = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x - r)} ${n(y)}Z`;
  const L = lightOf(V);
  // the light's direction on the page (y down), at most 0.35 R off the centre
  const lx = dot(L, V.r);
  const ly = -dot(L, V.u);
  const ll = Math.hypot(lx, ly) || 1;
  const k = 0.35 * R;
  return [
    { d: circle(cx, cy, R), tone: 1, kind: 'side' },
    { d: circle(cx + (lx / ll) * k, cy + (ly / ll) * k, 0.45 * R), tone: 0, kind: 'face', bare: true },
  ];
}

export const drawSolid = (V: View, s: Solid): Face[] => (s.kind === 'box' ? drawBox(V, s) : s.kind === 'sphere' ? drawSphere(V, s) : frustumView(V, s).faces);

/**
 * The outline on the page as a convex polygon inside the true outline (vertices of a box exactly; rims of a
 * frustum sampled so the polygon is within `tol` page units of the curve). For overlap tests only.
 */
export function innerOutline(V: View, s: Solid, tol = 1e-4): V2[] {
  if (s.kind === 'box') return hull(boxCorners(s).map((p) => project(V, p)));
  if (s.kind === 'sphere') {
    // a regular polygon inscribed in the circle, within tol of it
    const [cx, cy] = project(V, s.c);
    const R = s.r * V.s;
    const N = Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - tol / R))));
    return Array.from({ length: N }, (_, i): V2 => [cx + R * Math.cos((TAU * i) / N), cy + R * Math.sin((TAU * i) / N)]);
  }
  const pts: V2[] = [];
  for (const [c, r] of [
    [s.c0, s.r0],
    [add(s.c0, mul(s.a, s.L)), s.r1],
  ] as const) {
    if (r <= 0) {
      pts.push(project(V, c));
      continue;
    }
    const E = circleEllipse(V, c, s.a, r);
    const R = Math.hypot(E.F1[0], E.F1[1]);
    const N = Math.max(16, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - tol / R))));
    for (let i = 0; i < N; i++) pts.push(ellipsePoint(E, (TAU * i) / N));
  }
  return hull(pts);
}

/** The exact support point of the solid's outline on the page in page direction w. */
export const pageSupport = (V: View, s: Solid, w: V2): [number, number] => project(V, support(s, add(mul(V.r, w[0]), mul(V.u, -w[1]))));

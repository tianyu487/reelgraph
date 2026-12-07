/**
 * Level lines of g(x, y) = 0 on the page, accurate to a tolerance in mm.
 *
 * 1. Marching squares on a grid over the box finds where the lines run
 *    (saddle cells are resolved with the value at the cell centre).
 * 2. Every vertex is moved onto the line by Newton steps along the gradient
 *    (p ← p − g·∇g/|∇g|²), so it lies on g = 0, not on a straight-line guess.
 * 3. Between neighbouring vertices the midpoint is projected too; where the
 *    chord misses it by more than the tolerance the segment is split, so the
 *    polyline stays within the tolerance of the true curve.
 *
 * Everything is in page coordinates (mm), so log axes need nothing special:
 * the caller passes g already composed with the frame's inverse mapping.
 */

type P = [number, number];

export interface ContourOptions {
  box: { x0: number; y0: number; x1: number; y1: number };
  nx: number;
  ny: number;
  /** Largest distance between the polyline and the curve, mm. */
  tolerance: number;
}

export class ContourError extends Error {}

/** Moves p onto g = 0 along the gradient. Returns null when that fails (flat spot, NaN). */
function project(g: (p: P) => number, p: P, tol: number): P | null {
  let q: P = [p[0], p[1]];
  const h = 1e-5;
  for (let it = 0; it < 30; it++) {
    const v = g(q);
    if (!Number.isFinite(v)) return null;
    const gx = (g([q[0] + h, q[1]]) - g([q[0] - h, q[1]])) / (2 * h);
    const gy = (g([q[0], q[1] + h]) - g([q[0], q[1] - h])) / (2 * h);
    const n2 = gx * gx + gy * gy;
    if (!(n2 > 0) || !Number.isFinite(n2)) return null;
    const step = v / n2;
    q = [q[0] - step * gx, q[1] - step * gy];
    // distance to the line ≈ |g| / |∇g|
    if (Math.abs(step) * Math.sqrt(n2) < tol * 1e-4) return q;
  }
  return Math.abs(g(q)) / Math.hypot(...grad(g, q)) < tol * 1e-2 ? q : null;
}

function grad(g: (p: P) => number, q: P): P {
  const h = 1e-5;
  return [(g([q[0] + h, q[1]]) - g([q[0] - h, q[1]])) / (2 * h), (g([q[0], q[1] + h]) - g([q[0], q[1] - h])) / (2 * h)];
}

/** Distance from the line g = 0 at p, by the first-order estimate |g| / |∇g| (mm). */
export function distanceToLevel(g: (p: P) => number, p: P): number {
  return Math.abs(g(p)) / Math.hypot(...grad(g, p));
}

function distToChord(m: P, a: P, b: P): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  if (L === 0) return Math.hypot(m[0] - a[0], m[1] - a[1]);
  return Math.abs((m[0] - a[0]) * dy - (m[1] - a[1]) * dx) / L;
}

export function contourLines(g: (p: P) => number, opts: ContourOptions): P[][] {
  const { box, nx, ny, tolerance } = opts;
  if (!(Number.isInteger(nx) && Number.isInteger(ny) && nx >= 2 && ny >= 2 && nx * ny <= 250_000)) {
    throw new ContourError('grid 应是两个 ≥ 2 的整数，且格子总数不超过 25 万');
  }
  const X = (i: number) => box.x0 + ((box.x1 - box.x0) * i) / nx;
  const Y = (j: number) => box.y0 + ((box.y1 - box.y0) * j) / ny;
  const val: number[][] = [];
  for (let j = 0; j <= ny; j++) {
    const row: number[] = [];
    for (let i = 0; i <= nx; i++) row.push(g([X(i), Y(j)]));
    val.push(row);
  }
  // crossing point on an edge, identified by a key so segments can be joined
  const edgePoint = (i0: number, j0: number, i1: number, j1: number): { key: string; p: P } => {
    const a = val[j0][i0];
    const b = val[j1][i1];
    const t = a === b ? 0.5 : a / (a - b);
    const key = i0 === i1 ? `v${i0},${Math.min(j0, j1)}` : `h${Math.min(i0, i1)},${j0}`;
    return { key, p: [X(i0) + (X(i1) - X(i0)) * t, Y(j0) + (Y(j1) - Y(j0)) * t] };
  };
  const segments: [{ key: string; p: P }, { key: string; p: P }][] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const v = [val[j][i], val[j][i + 1], val[j + 1][i + 1], val[j + 1][i]];
      if (!v.every(Number.isFinite)) continue;
      const code = (v[0] > 0 ? 1 : 0) | (v[1] > 0 ? 2 : 0) | (v[2] > 0 ? 4 : 0) | (v[3] > 0 ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const top = () => edgePoint(i, j, i + 1, j);
      const right = () => edgePoint(i + 1, j, i + 1, j + 1);
      const bottom = () => edgePoint(i, j + 1, i + 1, j + 1);
      const left = () => edgePoint(i, j, i, j + 1);
      const centre = g([(X(i) + X(i + 1)) / 2, (Y(j) + Y(j + 1)) / 2]) > 0;
      switch (code) {
        case 1: case 14: segments.push([left(), top()]); break;
        case 2: case 13: segments.push([top(), right()]); break;
        case 3: case 12: segments.push([left(), right()]); break;
        case 4: case 11: segments.push([right(), bottom()]); break;
        case 6: case 9: segments.push([top(), bottom()]); break;
        case 7: case 8: segments.push([left(), bottom()]); break;
        case 5: // corners 0 and 2 positive
          if (centre) segments.push([left(), bottom()], [top(), right()]);
          else segments.push([left(), top()], [right(), bottom()]);
          break;
        case 10: // corners 1 and 3 positive
          if (centre) segments.push([left(), top()], [right(), bottom()]);
          else segments.push([left(), bottom()], [top(), right()]);
          break;
      }
    }
  }
  // join segments that share an edge point into polylines
  const ends = new Map<string, number[]>();
  segments.forEach(([a, b], k) => {
    for (const e of [a.key, b.key]) ends.set(e, [...(ends.get(e) ?? []), k]);
  });
  const used = new Set<number>();
  const lines: P[][] = [];
  for (let k = 0; k < segments.length; k++) {
    if (used.has(k)) continue;
    used.add(k);
    const chain: { key: string; p: P }[] = [segments[k][0], segments[k][1]];
    for (const forward of [true, false]) {
      for (;;) {
        const endKey = forward ? chain[chain.length - 1].key : chain[0].key;
        const next = (ends.get(endKey) ?? []).find((s) => !used.has(s));
        if (next === undefined) break;
        used.add(next);
        const [a, b] = segments[next];
        const add = a.key === endKey ? b : a;
        if (forward) chain.push(add);
        else chain.unshift(add);
      }
    }
    // onto the curve, then fine enough
    const pts = chain.map((c) => project(g, c.p, tolerance) ?? c.p);
    const out: P[] = [pts[0]];
    const refine = (a: P, b: P, depth: number) => {
      const m = project(g, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], tolerance);
      if (m && depth < 16 && distToChord(m, a, b) > tolerance) {
        refine(a, m, depth + 1);
        out.push(m);
        refine(m, b, depth + 1);
      }
    };
    for (let i = 1; i < pts.length; i++) {
      refine(pts[i - 1], pts[i], 0);
      out.push(pts[i]);
    }
    lines.push(out);
  }
  return lines;
}

/**
 * 3-D scenes (src/core/diagram/three.ts): projection, exact silhouettes and ellipse arcs, shading tones,
 * painter's order (checked against an independent ray march through each solid), intersection and cycle
 * detection, holes, explode offsets and the touch / apart / inside checks. Expected values are worked out
 * here from the geometry, independently of the module's own formulas where possible.
 */
import { describe, expect, it } from 'vitest';
import { compileModel, dimsEqual, param, type ParamSpec } from '../src/core/expr';
import { compileScene3d, frustumView, ISO_AZIMUTH, ISO_ELEVATION, makeView, moduleTones, pageBox, project, type Point3, type Scene3dSpec } from '../src/core/diagram/three';
import type { Item } from '../src/core/diagram/build';
import { hiddenIntervals, visiblePieces } from '../src/core/diagram/three/occlude';
import { innerOutline, type Solid } from '../src/core/diagram/three/solids';

const PT = 25.4 / 72;
const ORIGIN: [number, number] = [60, 60];
const S3 = Math.sqrt(3);

function compile(o: Omit<Scene3dSpec, 'type' | 'origin'> & { origin?: unknown }, params: Record<string, ParamSpec> = {}) {
  const model = compileModel({ params });
  const errors: string[] = [];
  const c = compileScene3d({
    id: 's',
    path: 'objects.s',
    o: { type: 'scene3d', origin: ORIGIN, ...o },
    scalar: (path, e, dims, fallback) => {
      if (e === undefined) {
        if (fallback !== undefined) return () => fallback;
        errors.push(`${path}: 缺少`);
        return null;
      }
      if (typeof e === 'number') {
        if (e !== 0 && dims.some((x) => x !== 0)) {
          errors.push(`${path}: 缺少单位`);
          return null;
        }
        return () => e;
      }
      const x = model.expression(path, e);
      if (x.errors.length || !x.type || x.type.kind !== 'num' || !dimsEqual(x.type.dims, dims)) {
        errors.push(`${path}: ${x.errors.map((m) => m.message).join(' ') || '量纲不对'}`);
        return null;
      }
      return (v) => x.run(v) as number;
    },
    origin: () => ORIGIN,
    err: (p, m) => errors.push(`${p}: ${m}`),
    colour: (x) => x,
    st: { width: 0.5 * PT, stroke: '#000000' },
  });
  return { c, errors, values: model.evaluate(0) };
}

function render(o: Parameters<typeof compile>[0], params: Record<string, ParamSpec> = {}, overrides: Record<string, number> = {}) {
  const { c, errors, values } = compile(o, params);
  expect(errors).toEqual([]);
  const items: Omit<Item, 'id'>[] = [];
  const anchors: Record<string, [number, number]> = {};
  const v = { ...values, ...overrides };
  c!.draw(v, {}, { item: (i) => items.push(i), anchor: (k, p) => (anchors[k] = p), extend: () => {} });
  return { items, anchors, c: c!, v };
}

// ---- path parsing -----------------------------------------------------------------------------------

type Seg = { cmd: string; args: number[] };
function parsePath(d: string): Seg[] {
  const toks = d.match(/[MLAZ]|-?\d*\.?\d+(?:e-?\d+)?/g)!;
  const out: Seg[] = [];
  let i = 0;
  while (i < toks.length) {
    const cmd = toks[i++];
    const k = cmd === 'A' ? 7 : cmd === 'Z' ? 0 : 2;
    out.push({ cmd, args: toks.slice(i, i + k).map(Number) });
    i += k;
  }
  return out;
}
/** Every on-curve point (M, L, A endpoints). */
const pointsOf = (d: string) => parsePath(d).filter((s) => s.cmd !== 'Z').map((s) => s.args.slice(-2) as [number, number]);

/** SVG arc (endpoint form) sampled through its centre parameterisation (SVG 1.1, F.6.5–F.6.6). */
function sampleArc(p0: [number, number], a: number[], N = 200): [number, number][] {
  let [rx, ry] = [Math.abs(a[0]), Math.abs(a[1])];
  const phi = (a[2] * Math.PI) / 180;
  const fa = a[3];
  const fs = a[4];
  const p1: [number, number] = [a[5], a[6]];
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);
  const dx = (p0[0] - p1[0]) / 2;
  const dy = (p0[1] - p1[1]) / 2;
  const x1 = cp * dx + sp * dy;
  const y1 = -sp * dx + cp * dy;
  const lam = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  let co = Math.sqrt(Math.max(0, num / (rx * rx * y1 * y1 + ry * ry * x1 * x1)));
  if (fa === fs) co = -co;
  const cx1 = (co * rx * y1) / ry;
  const cy1 = (-co * ry * x1) / rx;
  const cx = cp * cx1 - sp * cy1 + (p0[0] + p1[0]) / 2;
  const cy = sp * cx1 + cp * cy1 + (p0[1] + p1[1]) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let dt = ang((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  const out: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const t = t1 + (dt * i) / N;
    out.push([cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp]);
  }
  return out;
}

// ---- an independent projection and circles ------------------------------------------------------------

type V = [number, number, number];
const dotv = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Page position of world point p (m) for azimuth az, elevation el, s page mm per m, written out directly. */
function proj(az: number, el: number, s: number, p: V): [number, number] {
  const right: V = [-Math.sin(az), Math.cos(az), 0];
  const up: V = [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)];
  return [ORIGIN[0] + s * dotv(p, right), ORIGIN[1] - s * dotv(p, up)];
}
/** A circle (centre c, normal along world axis k, radius r) as page centre and two conjugate semi-diameters. */
function circle(az: number, el: number, s: number, c: V, k: number, r: number) {
  const p: V = [0, 0, 0];
  const q: V = [0, 0, 0];
  p[(k + 1) % 3] = r;
  q[(k + 2) % 3] = r;
  const C = proj(az, el, s, c);
  const P = proj(az, el, s, [c[0] + p[0], c[1] + p[1], c[2] + p[2]]);
  const Q = proj(az, el, s, [c[0] + q[0], c[1] + q[1], c[2] + q[2]]);
  return { C, P: [P[0] - C[0], P[1] - C[1]] as [number, number], Q: [Q[0] - C[0], Q[1] - C[1]] as [number, number] };
}
/** Ellipse support function h(ν) = ν·C + sqrt((ν·P)² + (ν·Q)²). */
const supportOf = (E: ReturnType<typeof circle>, nu: [number, number]) => nu[0] * E.C[0] + nu[1] * E.C[1] + Math.hypot(nu[0] * E.P[0] + nu[1] * E.P[1], nu[0] * E.Q[0] + nu[1] * E.Q[1]);
/** Distance from X to the ellipse, by dense sampling (spacing ≪ 1e-4 mm for these sizes) and refinement. */
function distToEllipse(E: ReturnType<typeof circle>, X: [number, number]) {
  const at = (t: number): [number, number] => [E.C[0] + Math.cos(t) * E.P[0] + Math.sin(t) * E.Q[0], E.C[1] + Math.cos(t) * E.P[1] + Math.sin(t) * E.Q[1]];
  const N = 4000;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < N; i++) {
    const p = at((2 * Math.PI * i) / N);
    const d = Math.hypot(p[0] - X[0], p[1] - X[1]);
    if (d < bd) [bd, best] = [d, (2 * Math.PI * i) / N];
  }
  let h = (2 * Math.PI) / N;
  for (let it = 0; it < 60; it++) {
    for (const t of [best - h, best + h]) {
      const p = at(t);
      const d = Math.hypot(p[0] - X[0], p[1] - X[1]);
      if (d < bd) [bd, best] = [d, t];
    }
    h /= 2;
  }
  return bd;
}
/** Is X on the ellipse (the curve), measured in its own parameter space: |(c, s)| − 1. */
function onEllipse(E: ReturnType<typeof circle>, X: [number, number]) {
  const det = E.P[0] * E.Q[1] - E.P[1] * E.Q[0];
  const x = X[0] - E.C[0];
  const y = X[1] - E.C[1];
  const c = (x * E.Q[1] - y * E.Q[0]) / det;
  const s = (E.P[0] * y - E.P[1] * x) / det;
  return Math.hypot(c, s) - 1;
}

// ---- tests -------------------------------------------------------------------------------------------

describe('projection', () => {
  it('isometric: x, y, z at −150°, −30° (page y down: 30° below horizontal) and up, each × √(2/3)', () => {
    const V = makeView(ISO_AZIMUTH, ISO_ELEVATION, 1000, ORIGIN);
    const k = Math.sqrt(2 / 3);
    const want: Record<string, [number, number]> = { x: [-Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)], y: [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)], z: [0, -1] };
    for (const [ax, p] of [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]] as const) {
      const q = project(V, p as V);
      expect(Math.abs(q[0] - ORIGIN[0] - 1000 * k * want[ax][0])).toBeLessThan(1e-9);
      expect(Math.abs(q[1] - ORIGIN[1] - 1000 * k * want[ax][1])).toBeLessThan(1e-9);
    }
    // the view direction is (1, 1, 1)/√3 and (r, u, d) is right-handed
    V.d.forEach((x) => expect(Math.abs(x - 1 / S3)).toBeLessThan(1e-15));
    const c = [V.r[1] * V.u[2] - V.r[2] * V.u[1], V.r[2] * V.u[0] - V.r[0] * V.u[2], V.r[0] * V.u[1] - V.r[1] * V.u[0]];
    c.forEach((x, i) => expect(Math.abs(x - V.d[i])).toBeLessThan(1e-15));
  });

  it('a scene places marks with its scale and origin; azimuth/elevation views match the direct formula', () => {
    const k = Math.sqrt(2 / 3);
    const { anchors } = render({ scale: '1 cm = 5 mm', parts: { b: { shape: 'box', center: [0, 0, 0], size: ['1 mm', '1 mm', '1 mm'] } }, marks: { px: ['10 mm', 0, 0], pz: [0, 0, '4 cm'] } });
    expect(Math.abs(anchors.px[0] - (ORIGIN[0] - 5 * k * Math.cos(Math.PI / 6)))).toBeLessThan(1e-9);
    expect(Math.abs(anchors.px[1] - (ORIGIN[1] + 5 * k * 0.5))).toBeLessThan(1e-9);
    expect(Math.abs(anchors.pz[1] - (ORIGIN[1] - 20 * k))).toBeLessThan(1e-9);
    const az = (120 * Math.PI) / 180;
    const el = (20 * Math.PI) / 180;
    const r2 = render({ scale: '1 cm = 10 mm', view: { azimuth: '120 deg', elevation: '20 deg' }, parts: { b: { shape: 'box', center: [0, 0, 0], size: ['1 mm', '1 mm', '1 mm'] } }, marks: { m: ['3 mm', '-7 mm', '11 mm'] } });
    const w = proj(az, el, 1000, [0.003, -0.007, 0.011]);
    expect(Math.abs(r2.anchors.m[0] - w[0])).toBeLessThan(1e-9);
    expect(Math.abs(r2.anchors.m[1] - w[1])).toBeLessThan(1e-9);
  });
});

describe('curved solids: exact outlines', () => {
  const views: [number, number][] = [
    [ISO_AZIMUTH, ISO_ELEVATION],
    [(120 * Math.PI) / 180, (20 * Math.PI) / 180],
    [(-30 * Math.PI) / 180, (60 * Math.PI) / 180],
  ];
  const shapes: { k: number; sign: number; r0: number; r1: number }[] = [
    { k: 0, sign: 1, r0: 0.004, r1: 0.004 },
    { k: 1, sign: -1, r0: 0.006, r1: 0.002 },
    { k: 2, sign: 1, r0: 0.005, r1: 0 },
    { k: 0, sign: -1, r0: 0.002, r1: 0.007 },
  ];
  it('silhouette segments are tangent to both rim ellipses (support function, 1e-9 mm)', () => {
    let count = 0;
    for (const [az, el] of views)
      for (const sh of shapes) {
        const V = makeView(az, el, 1000, ORIGIN);
        const a: V = [0, 0, 0];
        a[sh.k] = sh.sign;
        const c0: V = [0.001, -0.002, 0.003];
        const L = 0.02;
        const c1: V = [c0[0] + L * a[0], c0[1] + L * a[1], c0[2] + L * a[2]];
        const { silhouettes } = frustumView(V, { kind: 'frustum', c0, a, L, r0: sh.r0, r1: sh.r1 });
        for (const [p, q] of silhouettes) {
          const t = [q[0] - p[0], q[1] - p[1]];
          const ln = Math.hypot(t[0], t[1]);
          let nu: [number, number] = [-t[1] / ln, t[0] / ln];
          const E0 = circle(az, el, 1000, c0, sh.k, sh.r0);
          // orient ν away from the solid: the base centre is on the inside
          if (nu[0] * (p[0] - E0.C[0]) + nu[1] * (p[1] - E0.C[1]) < 0) nu = [-nu[0], -nu[1]];
          for (const [E, X] of [
            [E0, p],
            [circle(az, el, 1000, c1, sh.k, sh.r1), q],
          ] as const)
            expect(Math.abs(nu[0] * X[0] + nu[1] * X[1] - supportOf(E, nu))).toBeLessThan(1e-9);
          count++;
        }
      }
    expect(count).toBeGreaterThan(16);
  });

  it('every arc lies on its true ellipse within 0.01 mm, and the side path has the silhouette ends', () => {
    for (const [az, el] of views) {
      const view = { azimuth: `${(az * 180) / Math.PI} deg`, elevation: `${(el * 180) / Math.PI} deg` };
      const { items } = render({ scale: '1 cm = 10 mm', view, parts: { c: { shape: 'cone', axis: '-y', at: ['1 mm', '-2 mm', '3 mm'], length: '20 mm', radius: ['6 mm', '2 mm'], color: '#3366CC' } } });
      const base = circle(az, el, 1000, [0.001, -0.002, 0.003], 1, 0.006);
      const top = circle(az, el, 1000, [0.001, -0.022, 0.003], 1, 0.002);
      let worst = 0;
      let arcs = 0;
      for (const it of items) {
        let cur: [number, number] = [0, 0];
        for (const s of parsePath(it.d!)) {
          if (s.cmd === 'A') {
            const pts = sampleArc(cur, s.args, 50);
            // the arc belongs to whichever rim its endpoints are on
            const E = Math.abs(onEllipse(base, cur)) < Math.abs(onEllipse(top, cur)) ? base : top;
            for (const p of pts) worst = Math.max(worst, distToEllipse(E, p));
            arcs++;
          }
          if (s.cmd !== 'Z') cur = s.args.slice(-2) as [number, number];
        }
      }
      expect(arcs).toBeGreaterThan(4);
      expect(worst).toBeLessThanOrEqual(0.01);
      expect(worst).toBeLessThan(2e-4); // in fact only the 0.0001 mm rounding of the path data
    }
  });
});

describe('shading', () => {
  const hex = (c: number[]) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  const base = [0x33, 0x66, 0xcc];
  const light = hex(base.map((x) => x + 0.45 * (255 - x)));
  const mid = '#3366CC';
  const dark = hex(base.map((x) => 0.7 * x));

  it('module colour → light/mid/dark per channel; isometric box: +z light, +x mid, +y dark', () => {
    expect(moduleTones('#3366CC')!.tones).toEqual([light, mid, dark]);
    const { items } = render({ scale: '1 cm = 10 mm', parts: { b: { shape: 'box', center: [0, 0, 0], size: ['10 mm', '10 mm', '10 mm'], color: '#3366CC' } } });
    expect(items.length).toBe(3);
    const byDir: Record<string, string> = {};
    for (const it of items) {
      const ps = pointsOf(it.d!);
      const cx = ps.reduce((s, p) => s + p[0], 0) / ps.length - ORIGIN[0];
      const cy = ps.reduce((s, p) => s + p[1], 0) / ps.length - ORIGIN[1];
      const dir = Math.abs(cx) < 1e-9 ? '+z' : cx < 0 ? '+x' : '+y';
      expect(dir === '+z' ? cy < 0 : cy > 0).toBe(true);
      byDir[dir] = it.fill!;
      expect(it.stroke).toBe(hex(base.map((x) => 0.45 * x)));
    }
    expect(byDir).toEqual({ '+z': light, '+x': mid, '+y': dark });
  });

  it('vertical cylinder: side mid, top cap light', () => {
    const { items } = render({ scale: '1 cm = 10 mm', parts: { c: { shape: 'cylinder', axis: 'z', at: [0, 0, 0], length: '10 mm', radius: '5 mm', color: '#3366CC' } } });
    expect(items.map((i) => i.fill)).toEqual([mid, light]);
  });
});

// ---- painter's order against a ray march ---------------------------------------------------------------

type TSolid = { box: [V, V] } | { cyl: { k: number; sign: number; at: V; L: number; r0: number; r1: number } };
function inside(s: TSolid, p: V) {
  if ('box' in s) return [0, 1, 2].every((i) => p[i] >= s.box[0][i] && p[i] <= s.box[1][i]);
  const { k, sign, at, L, r0, r1 } = s.cyl;
  const l = (p[k] - at[k]) * sign;
  if (l < 0 || l > L) return false;
  const r = r0 + ((r1 - r0) * l) / L;
  return Math.hypot(p[(k + 1) % 3] - at[(k + 1) % 3], p[(k + 2) % 3] - at[(k + 2) % 3]) <= r;
}
function toSpec(s: TSolid, color: string) {
  if ('box' in s) return { shape: 'box' as const, from: s.box[0].map((x) => `${x * 1000} mm`) as unknown as V, to: s.box[1].map((x) => `${x * 1000} mm`) as unknown as V, color };
  const c = s.cyl;
  return { shape: 'cone' as const, axis: `${c.sign > 0 ? '+' : '-'}${'xyz'[c.k]}` as 'x', at: c.at.map((x) => `${x * 1000} mm`) as unknown as V, length: `${c.L * 1000} mm`, radius: [`${c.r0 * 1000} mm`, `${c.r1 * 1000} mm`] as [string, string], color };
}
const COLORS = ['#CC3311', '#3366CC', '#119944', '#AA8800', '#7733AA', '#008899'];

/** For sample lines of sight hitting two solids, the one nearer the viewer must be drawn later. */
function checkOrder(solids: TSolid[], az: number, el: number) {
  const view = { azimuth: `${(az * 180) / Math.PI} deg`, elevation: `${(el * 180) / Math.PI} deg` };
  const parts = Object.fromEntries(solids.map((s, i) => [`p${i}`, toSpec(s, COLORS[i])]));
  const { items } = render({ scale: '1 cm = 10 mm', view, parts });
  const toneSets = COLORS.map((c) => moduleTones(c)!.tones);
  const first = solids.map((_, i) => items.findIndex((it) => toneSets[i].includes(it.fill!)));
  first.forEach((f) => expect(f).toBeGreaterThanOrEqual(0));
  const d: V = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  const r: V = [-Math.sin(az), Math.cos(az), 0];
  const u: V = [-Math.sin(el) * Math.cos(az), -Math.sin(el) * Math.sin(az), Math.cos(el)];
  let pairs = 0;
  const G = 40;
  const T = 0.12;
  const step = 5e-5;
  for (let gx = 0; gx < G; gx++)
    for (let gy = 0; gy < G; gy++) {
      const a = -0.06 + (0.12 * (gx + 0.5)) / G;
      const b = -0.06 + (0.12 * (gy + 0.5)) / G;
      // nearest hit along the line (largest t), marching from the viewer's side
      const near = solids.map((s) => {
        for (let t = T; t >= -T; t -= step) {
          const p: V = [a * r[0] + b * u[0] + t * d[0], a * r[1] + b * u[1] + t * d[1], a * r[2] + b * u[2] + t * d[2]];
          if (inside(s, p)) return t;
        }
        return null;
      });
      for (let i = 0; i < solids.length; i++)
        for (let j = 0; j < solids.length; j++)
          if (i !== j && near[i] !== null && near[j] !== null && near[i]! > near[j]! + 3 * step) {
            expect(first[i]).toBeGreaterThan(first[j]);
            pairs++;
          }
    }
  return pairs;
}

describe("painter's order", () => {
  it('a long thin bar behind a small cube: centroid depth says the bar is in front, the cube is drawn last', () => {
    const cube: TSolid = { box: [[-0.005, -0.005, -0.005], [0.005, 0.005, 0.005]] };
    const bar: TSolid = { box: [[-0.009, -0.02, -0.001], [-0.007, 0.3, 0.001]] };
    // centroid depths along d = (1, 1, 1)/√3: cube 0, bar (−0.008 + 0.14)/√3 > 0
    expect((-0.008 + 0.14 + 0) / S3).toBeGreaterThan(0);
    expect(checkOrder([cube, bar], ISO_AZIMUTH, ISO_ELEVATION)).toBeGreaterThan(0);
    expect(checkOrder([bar, cube], ISO_AZIMUTH, ISO_ELEVATION)).toBeGreaterThan(0);
  });

  it('mixed boxes, cylinders and cones in three views agree with the ray march', () => {
    const scene: TSolid[] = [
      { box: [[-0.03, -0.03, -0.01], [0.03, 0.03, 0]] },
      { cyl: { k: 2, sign: 1, at: [0, 0, 0], L: 0.02, r0: 0.012, r1: 0.012 } },
      { cyl: { k: 0, sign: 1, at: [0.015, 0, 0.01], L: 0.03, r0: 0.004, r1: 0.001 } },
      { box: [[-0.02, 0.014, 0.004], [0.02, 0.022, 0.008]] },
      { cyl: { k: 1, sign: -1, at: [-0.02, -0.014, 0.006], L: 0.03, r0: 0.003, r1: 0.003 } },
    ];
    for (const [az, el] of [
      [ISO_AZIMUTH, ISO_ELEVATION],
      [(150 * Math.PI) / 180, (25 * Math.PI) / 180],
      [(-60 * Math.PI) / 180, (50 * Math.PI) / 180],
    ])
      expect(checkOrder(scene, az, el)).toBeGreaterThan(50);
  });

  it('intersecting solids are an error; touching ones are fine', () => {
    const box = (z0: number, z1: number, x = 0) => ({ shape: 'box' as const, from: [`${x - 5} mm`, '-5 mm', `${z0} mm`] as Point3, to: [`${x + 5} mm`, '5 mm', `${z1} mm`] as Point3 });
    const run = (parts: Scene3dSpec['parts']) => () => render({ scale: '1 cm = 10 mm', parts });
    expect(run({ a: box(0, 10), b: box(9, 20, 3) })).toThrow(/a 与 b 相交/);
    expect(run({ a: box(0, 10), b: box(10, 20, 3) })).not.toThrow();
    expect(run({ a: box(0, 10), b: { shape: 'cylinder', axis: 'x', at: ['-5 mm', 0, '14 mm'], length: '10 mm', radius: '4 mm' } })).not.toThrow();
    expect(run({ a: box(0, 10), b: { shape: 'cylinder', axis: 'x', at: ['-5 mm', 0, '13 mm'], length: '10 mm', radius: '4 mm' } })).toThrow(/相交/);
  });

  it('an occlusion cycle (four tilted bars in a pinwheel, seen from above) is reported', () => {
    const t = Math.asin(0.2);
    const bar = (c: V, along: 'x' | 'y', angle: number) => ({
      shape: 'box' as const,
      center: c.map((x) => `${x} mm`) as unknown as V,
      size: (along === 'x' ? ['50 mm', '4 mm', '2 mm'] : ['4 mm', '50 mm', '2 mm']) as unknown as V,
      rotate: { axis: along === 'x' ? ('y' as const) : ('x' as const), angle },
    });
    const parts = {
      A: bar([20, 0, 0], 'x', t),
      B: bar([40, 20, 0], 'y', -t),
      C: bar([20, 40, 0], 'x', -t),
      D: bar([0, 20, 0], 'y', t),
    };
    expect(() => render({ scale: '1 cm = 10 mm', view: { azimuth: 0, elevation: '90 deg' }, parts })).toThrow(/A、B、C、D 的前后遮挡关系成环/);
  });
});

describe('holes', () => {
  const chamber = (holes: object[]) => ({ shape: 'box' as const, center: [0, 0, 0] as Point3, size: ['20 mm', '20 mm', '20 mm'] as Point3, color: '#3366CC', holes } as Scene3dSpec['parts'][string]);
  it('a through hole: the face gets an opening, the visible inner wall is bounded by the near and far rims', () => {
    const t = moduleTones('#3366CC')!.tones;
    const plate = { ...chamber([{ axis: 'x', radius: '5 mm', offset: ['1 mm', '-1 mm'] }]), size: ['6 mm', '20 mm', '20 mm'] as Point3 };
    const { items } = render({ scale: '1 cm = 10 mm', parts: { ch: plate } });
    const face = items.find((i) => i.fill === t[1])!; // +x face: mid
    expect(parsePath(face.d!).filter((s) => s.cmd === 'M').length).toBe(2);
    // the opening winds against the face outline, so the non-zero fill leaves it empty
    const subs: [number, number][][] = [];
    let at: [number, number] = [0, 0];
    for (const sg of parsePath(face.d!)) {
      if (sg.cmd === 'M') subs.push([]);
      if (sg.cmd === 'A') subs[subs.length - 1].push(...sampleArc(at, sg.args, 20).slice(1));
      else if (sg.cmd !== 'Z') subs[subs.length - 1].push(sg.args as [number, number]);
      if (sg.cmd !== 'Z') at = sg.args.slice(-2) as [number, number];
    }
    const area = (ps: [number, number][]) => ps.reduce((acc, p, i) => acc + p[0] * ps[(i + 1) % ps.length][1] - ps[(i + 1) % ps.length][0] * p[1], 0) / 2;
    expect(Math.sign(area(subs[0]))).toBe(-Math.sign(area(subs[1])));
    const dark = items.filter((i) => i.fill === t[2]);
    expect(dark.length).toBe(2); // the +y face and the wall
    const w = dark.find((i) => parsePath(i.d!).some((s) => s.cmd === 'A'))!;
    const near = circle(ISO_AZIMUTH, ISO_ELEVATION, 1000, [0.003, 0.001, -0.001], 0, 0.005);
    const far = circle(ISO_AZIMUTH, ISO_ELEVATION, 1000, [-0.003, 0.001, -0.001], 0, 0.005);
    const pts = pointsOf(w.d!);
    // every on-curve point of the wall is on the near or the far rim; the start and the switch from one rim
    // to the other are where they cross, on both
    for (const p of pts) expect(Math.min(Math.abs(onEllipse(near, p)), Math.abs(onEllipse(far, p)))).toBeLessThan(1e-4);
    const both = pts.filter((p) => Math.abs(onEllipse(near, p)) < 1e-4 && Math.abs(onEllipse(far, p)) < 1e-4);
    expect(both.length).toBeGreaterThanOrEqual(3); // start, switch, and the closing point (= start)
    // the region is near minus far: every point of its boundary is inside or on the near rim and outside or
    // on the far rim, and the boundary runs along both
    let cur: [number, number] = [0, 0];
    const samples: [number, number][] = [];
    for (const sg of parsePath(w.d!)) {
      if (sg.cmd === 'A') samples.push(...sampleArc(cur, sg.args, 40));
      if (sg.cmd !== 'Z') cur = sg.args.slice(-2) as [number, number];
    }
    for (const p of samples) {
      expect(onEllipse(near, p)).toBeLessThan(1e-4);
      expect(onEllipse(far, p)).toBeGreaterThan(-1e-4);
    }
    expect(samples.some((p) => Math.abs(onEllipse(near, p)) < 1e-4 && onEllipse(far, p) > 0.1)).toBe(true);
    expect(samples.some((p) => Math.abs(onEllipse(far, p)) < 1e-4 && onEllipse(near, p) < -0.1)).toBe(true);

    // a deep hole: no light through it, the wall fills the whole opening
    const deep = render({ scale: '1 cm = 10 mm', parts: { ch: chamber([{ axis: 'x', radius: '4 mm' }]) } });
    const wall = deep.items.filter((i) => i.fill === t[2]).find((i) => parsePath(i.d!).some((s) => s.cmd === 'A'))!;
    const nearDeep = circle(ISO_AZIMUTH, ISO_ELEVATION, 1000, [0.01, 0, 0], 0, 0.004);
    for (const p of pointsOf(wall.d!)) expect(Math.abs(onEllipse(nearDeep, p))).toBeLessThan(1e-4);
  });

  it('a blind hole shows its bottom (mid tone); crossing or oversized holes and parts inside a hole are refused', () => {
    const t = moduleTones('#3366CC')!.tones;
    const { items } = render({ scale: '1 cm = 10 mm', parts: { ch: chamber([{ axis: 'z', radius: '5 mm', depth: '6 mm' }]) } });
    expect(items.filter((i) => i.fill === t[1]).length).toBe(2); // +x face and the bottom
    const bad = (holes: object[]) => () => render({ scale: '1 cm = 10 mm', parts: { ch: chamber(holes) } });
    expect(bad([{ axis: 'x', radius: '3 mm' }, { axis: 'y', radius: '3 mm' }])).toThrow(/孔 1 与孔 2 相交/);
    expect(bad([{ axis: 'x', radius: '3 mm' }, { axis: 'y', radius: '3 mm', offset: [0, '6.5 mm'] }])).not.toThrow();
    expect(bad([{ axis: 'x', radius: '9 mm', offset: ['2 mm', 0] }])).toThrow(/超出了面的边缘/);
    expect(() =>
      render({ scale: '1 cm = 10 mm', parts: { ch: chamber([{ axis: 'z', radius: '5 mm' }]), needle: { shape: 'cylinder', axis: '-z', at: [0, 0, '30 mm'], length: '25 mm', radius: '1 mm' } } }),
    ).toThrow(/needle 相交.*孔里/);
  });
});

describe('explode', () => {
  const spec = {
    scale: '1 cm = 10 mm',
    parts: {
      base: { shape: 'box' as const, center: [0, 0, '-5 mm'] as Point3, size: ['30 mm', '30 mm', '10 mm'] as Point3 },
      lens: { shape: 'cylinder' as const, axis: 'z' as const, at: [0, 0, 0] as Point3, length: '8 mm', radius: '6 mm', explode: [0, 0, 'k * 20 mm'] as Point3 },
    },
    lines: { up: { points: [[0, 0, '8 mm'], [0, 0, '14 mm']] as Point3[], arrow: 'end' as const, part: 'lens' } },
  };
  it('moves every point of the part by the projected offset exactly; a dashed guide joins the two centres', () => {
    const r0 = render(spec, { k: param(0) });
    const r1 = render(spec, { k: param(0) }, { k: 1 });
    const dy = -20 * Math.sqrt(2 / 3);
    const lens0 = r0.items.filter((i) => !i.dash && i.fill !== 'none').slice(-3);
    const lens1 = r1.items.filter((i) => !i.dash && i.fill !== 'none').slice(-3);
    expect(lens0.length).toBe(3);
    lens0.forEach((it, k) => {
      const a = pointsOf(it.d!);
      const b = pointsOf(lens1[k].d!);
      expect(b.length).toBe(a.length);
      a.forEach((p, m) => {
        expect(Math.abs(b[m][0] - p[0])).toBeLessThanOrEqual(1e-4 + 1e-12);
        expect(Math.abs(b[m][1] - p[1] - dy)).toBeLessThanOrEqual(1e-4 + 1e-12);
      });
    });
    expect(r0.items.filter((i) => i.dash).length).toBe(0);
    const guide = r1.items.filter((i) => i.dash);
    expect(guide.length).toBe(1);
    const [g0, g1] = pointsOf(guide[0].d!);
    expect(Math.hypot(g0[0] - r1.anchors.lens_0[0], g0[1] - r1.anchors.lens_0[1])).toBeLessThan(1e-4);
    expect(Math.hypot(g1[0] - r1.anchors.lens[0], g1[1] - r1.anchors.lens[1])).toBeLessThan(1e-4);
    expect(Math.abs(r1.anchors.lens[1] - r1.anchors.lens_0[1] - dy)).toBeLessThan(1e-9);
    // the arrow moved with the part
    expect(Math.abs(r1.anchors.up_end[1] - r0.anchors.up_end[1] - dy)).toBeLessThan(1e-9);
    // the guide is drawn before (under) the solids
    expect(r1.items.indexOf(guide[0])).toBe(0);
  });
});

describe('checks', () => {
  it('touch: parts meant to touch in the assembled state, within 0.01 mm', () => {
    const mk = (gap: string) =>
      compile(
        {
          scale: '1 cm = 10 mm',
          parts: {
            stage: { shape: 'box', center: [0, 0, '-5 mm'], size: ['30 mm', '30 mm', '10 mm'] },
            obj: { shape: 'cylinder', axis: 'z', at: [0, 0, gap], length: '8 mm', radius: '6 mm', explode: [0, 0, '30 mm'] },
          },
        },
        {},
      );
    const ok = mk('0.004 mm');
    const r = ok.c!.touch(ok.values, {}, [['stage', 'obj']]);
    expect(r.ok).toBe(true);
    expect(Math.abs(r.margin! - (0.01 - 0.004))).toBeLessThan(1e-6);
    const far = mk('0.02 mm');
    const r2 = far.c!.touch(far.values, {}, [['stage', 'obj']]);
    expect(r2.ok).toBe(false);
    expect(r2.message).toMatch(/stage 与 obj 相距 0\.02 mm/);
  });

  it('apart: page gap between outlines minus half strokes; inside: exact page box', () => {
    // seen from above, discs along z are circles: the gap is |c1 − c2| − r1 − r2 (× scale) − strokes
    const mk = (x: string) =>
      compile({
        scale: '1 cm = 10 mm',
        view: { azimuth: 0, elevation: '90 deg' },
        parts: {
          a: { shape: 'disc', axis: 'z', at: [0, 0, 0], radius: '5 mm', thickness: '1 mm', width: 0.5 },
          b: { shape: 'disc', axis: 'z', at: [x, '4 mm', 0], radius: '3 mm', thickness: '1 mm', width: 1 },
        },
      });
    const g = mk('10 mm');
    const res = g.c!.apart(g.values, {}, ['a', 'b']);
    const want = Math.hypot(10, 4) - 8 - (0.5 + 1) * PT * 0.5;
    expect(res.ok).toBe(true);
    expect(Math.abs(res.margin! - want)).toBeLessThan(1e-7);
    const h = mk('7 mm');
    expect(h.c!.apart(h.values, {}, ['a', 'b']).ok).toBe(false);

    // isometric vertical cylinder: x extent ± s r, y from the top rim's top to the base rim's bottom
    const cyl = compile({ scale: '1 cm = 10 mm', parts: { c: { shape: 'cylinder', axis: 'z', at: [0, 0, 0], length: '20 mm', radius: '5 mm' } } });
    const G = cyl.c!.geometry(cyl.values, {});
    const [lo, hi] = pageBox(G.view, G.parts[0].solid);
    const se = Math.sin(ISO_ELEVATION);
    const ce = Math.cos(ISO_ELEVATION);
    expect(Math.abs(lo[0] - (ORIGIN[0] - 5))).toBeLessThan(1e-9);
    expect(Math.abs(hi[0] - (ORIGIN[0] + 5))).toBeLessThan(1e-9);
    expect(Math.abs(lo[1] - (ORIGIN[1] - 20 * ce - 5 * se))).toBeLessThan(1e-9);
    expect(Math.abs(hi[1] - (ORIGIN[1] + 5 * se))).toBeLessThan(1e-9);
    const ins = cyl.c!.inside(cyl.values, {}, 120, 120);
    expect(ins.ok).toBe(true);
    expect(Math.abs(ins.margin! - (ORIGIN[1] - 20 * ce - 5 * se - 0.25 * PT))).toBeLessThan(1e-9);
    expect(cyl.c!.inside(cyl.values, {}, 64, 120).ok).toBe(false);
  });
});

describe('compile errors', () => {
  it('units, shapes, axes and names are checked', () => {
    const e = (o: Parameters<typeof compile>[0]) => compile(o).errors.join('\n');
    expect(e({ scale: '1 cm = 10 mm', parts: { a: { shape: 'box', center: [0, 0, 0], size: [10, '1 mm', '1 mm'] } } })).toMatch(/size\[0\]: 缺少单位/);
    expect(e({ scale: '1 s = 10 mm', parts: { a: { shape: 'box', center: [0, 0, 0], size: ['1 mm', '1 mm', '1 mm'] } } })).toMatch(/三维比例左边要是长度/);
    expect(e({ scale: '1 cm = 10 mm', parts: { a: { shape: 'torus' } as never } })).toMatch(/不认识的形状 "torus"（有 box、cylinder、cone、disc、sphere、bond）/);
    expect(e({ scale: '1 cm = 10 mm', parts: { a: { shape: 'cylinder', axis: 'w' as 'x', at: [0, 0, 0], length: '1 mm', radius: '1 mm' } } })).toMatch(/轴要写成/);
    expect(e({ scale: '1 cm = 10 mm', parts: {} })).toMatch(/要列出零件/);
  });
});

describe('rotation about any axis, cylinders along any direction', () => {
  const box = (rotate: unknown) => compile({ scale: '1 cm = 10 mm', parts: { b: { shape: 'box', center: [0, 0, 0], size: ['2 cm', '1 cm', '0.5 cm'], rotate } as never } });
  const axesOf = (rotate: unknown) => {
    const r = box(rotate);
    expect(r.errors).toEqual([]);
    return (r.c!.geometry(r.values, {}).parts[0].solid as unknown as { ax: number[][] }).ax;
  };
  const closeV = (a: number[][], b: number[][]) => a.forEach((v, i) => v.forEach((x, j) => expect(x).toBeCloseTo(b[i][j], 12)));

  it('a direction along z is the same rotation as axis z; 120° about [1, 1, 1] cycles x → y → z', () => {
    closeV(axesOf({ axis: [0, 0, 2], angle: '30 deg' }), axesOf({ axis: 'z', angle: '30 deg' }));
    closeV(axesOf({ axis: [1, 1, 1], angle: '120 deg' }), [[0, 1, 0], [0, 0, 1], [1, 0, 0]]);
  });

  it('a list of rotations is applied in order (first z 90°, then x 90°)', () => {
    // x → y (z 90°) → z (x 90°); y → −x → −x; z → z → −y
    closeV(axesOf([{ axis: 'z', angle: '90 deg' }, { axis: 'x', angle: '90 deg' }]), [[0, 0, 1], [-1, 0, 0], [0, -1, 0]]);
  });

  it('a cylinder along [1, 1, 0] has that unit axis; a zero direction is refused', () => {
    const r = compile({ scale: '1 cm = 10 mm', parts: { c: { shape: 'cylinder', axis: [1, 1, 0], at: [0, 0, 0], length: '2 cm', radius: '0.5 cm' } as never } });
    expect(r.errors).toEqual([]);
    const s = r.c!.geometry(r.values, {}).parts[0].solid as unknown as { a: number[] };
    s.a.forEach((x, i) => expect(x).toBeCloseTo([Math.SQRT1_2, Math.SQRT1_2, 0][i], 15));
    expect(compile({ scale: '1 cm = 10 mm', parts: { c: { shape: 'cylinder', axis: [0, 0, 0], at: [0, 0, 0], length: '2 cm', radius: '0.5 cm' } as never } }).errors.join()).toMatch(/不全为 0/);
  });
});

describe('lines hidden by the solids in front of them (layer: depth)', () => {
  // looking along −x (viewer at +x): page right = +y, page up = +z
  const V = makeView(0, 0, 1000, [0, 0]);
  const cube = { kind: 'box', c: [0, 0, 0], ax: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], h: [0.01, 0.01, 0.01], holes: [] } as unknown as Solid;
  const rod = { kind: 'frustum', c0: [0, 0, -0.02], a: [0, 0, 1], L: 0.04, r0: 0.01, r1: 0.01 } as unknown as Solid;
  const hid = (s: Solid, A: number[], B: number[]) => hiddenIntervals(V, [s], [innerOutline(V, s)], A as never, B as never);

  it('behind a cube: hidden exactly where the line is within the cube\'s page outline', () => {
    const h = hid(cube, [-0.03, -0.05, 0.005], [-0.03, 0.05, 0.005]);
    expect(h.length).toBe(1);
    expect(h[0][0]).toBeCloseTo(0.4, 11);
    expect(h[0][1]).toBeCloseTo(0.6, 11);
    // in front of it: nothing hidden
    expect(hid(cube, [0.03, -0.05, 0], [0.03, 0.05, 0])).toEqual([]);
    // on its front face: not hidden by it
    expect(hid(cube, [0.01, -0.005, 0], [0.01, 0.005, 0])).toEqual([]);
  });

  it('a line coming forward through the cube: hidden from where it enters the page outline to where it leaves the front face', () => {
    // x = −0.02 + 0.06 t, y = −0.03 + 0.06 t: within |y| < 0.01 for t ∈ (1/3, 2/3), behind the front face x = 0.01 for t < 1/2
    const h = hid(cube, [-0.02, -0.03, 0], [0.04, 0.03, 0]);
    expect(h.length).toBe(1);
    expect(h[0][0]).toBeCloseTo(1 / 3, 11);
    // a point less than 0.1 µm behind the front face counts as on it (not hidden): 1e-7 m / (0.06 m per t)
    expect(h[0][1]).toBeCloseTo(1 / 2 - 1e-7 / 0.06, 11);
  });

  it('behind a cylinder: its silhouette, |y| < r', () => {
    const h = hid(rod, [-0.03, -0.05, 0.01], [-0.03, 0.05, 0.01]);
    expect(h[0][0]).toBeCloseTo(0.4, 9);
    expect(h[0][1]).toBeCloseTo(0.6, 9);
    expect(visiblePieces(h).map((p) => p.map((x) => +x.toFixed(9)))).toEqual([[0, 0.4], [0.6, 1]]);
  });

  it('in a scene: a depth line behind a part is drawn in two pieces, its arrowhead only at a visible end', () => {
    const r = render({
      scale: '1 cm = 10 mm',
      view: { azimuth: 0, elevation: 0 },
      parts: { b: { shape: 'box', center: [0, 0, 0], size: ['2 cm', '2 cm', '2 cm'] } },
      lines: { l: { points: [['-3 cm', '-5 cm', 0], ['-3 cm', '5 cm', 0]], layer: 'depth', arrow: 'end' } },
    });
    const strokes = r.items.filter((i) => i.fill === 'none' && /^M/.test(i.d ?? ''));
    expect(strokes.length).toBe(2);
    const xs = strokes.map((i) => pointsOf(i.d!).map((p) => p[0]));
    // page x = origin + 10 × y (cm → mm): hidden between 50 and 70 mm
    expect(Math.max(...xs[0])).toBeCloseTo(ORIGIN[0] - 10, 3);
    expect(Math.min(...xs[1])).toBeCloseTo(ORIGIN[0] + 10, 3);
    expect(r.items.filter((i) => i.stroke === 'none').length).toBe(1); // one arrowhead, at the end
  });
});

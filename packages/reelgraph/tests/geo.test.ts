/**
 * Maps (diagram/geo.ts, map frames in expr/frame.ts), against independent references:
 * - projections against PROJ 9 through pyproj, and against 40-digit mpmath values where PROJ itself is
 *   less accurate (tests/geo/reference.py → reference.json);
 * - areas of Natural Earth countries drawn in equal-area projections against GeographicLib (pyproj.Geod);
 * - the antimeridian cut, pole closure and clipping on hand-made polygons with known results;
 * - the densified outlines, graticules and geodesics within 0.01 mm of the true curves.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Geodesic } from 'geographiclib-geodesic';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  choroplethLookup,
  cutLine,
  cutRing,
  densifyCurve,
  describeProjection,
  geoShapes,
  graticule,
  loadNaturalEarth,
  makeProjection,
  mapLine,
  mapOutline,
  mapScaleAt,
  meridianArc,
  naturalEarth,
  naturalEarthReady,
  parseNaturalEarthName,
  projectedBounds,
  projectionDef,
  projectionEqualArea,
  readGeoJSON,
  readTopoJSON,
  selectFeatures,
  WGS84,
  type GeoSource,
  type MapPlacement,
  type ProjectionSpec,
} from '../src/core/diagram/geo';
import { FrameError, makeFrame, mapAspect, type Frame, type MapFrameSpec } from '../src/core/expr/frame';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const GEODATA = path.join(HERE, '../src/core/diagram/geodata');

interface Reference {
  proj: string;
  projections: { spec: ProjectionSpec; proj: string; points: [number, number, number, number, number | null, number | null][] }[];
  exact: { spec: ProjectionSpec; lon: number; lat: number; x: number; y: number }[];
  areas: { scale: '110m' | '50m'; name: string; iso_n3: string; ellipsoid: number; sphere: number }[];
  geodesic: { from: [number, number]; to: [number, number]; points: [number, number][] };
}
const ref: Reference = JSON.parse(fs.readFileSync(path.join(HERE, 'geo/reference.json'), 'utf8'));

const D = Math.PI / 180;
type Pt = [number, number];

/** Distance from p to the polyline. */
function distToPolyline(p: Pt, line: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = line[i];
    const [bx, by] = line[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const s = l2 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - ax - s * dx, p[1] - ay - s * dy));
  }
  return best;
}

/** Area filled by rings under the even-odd rule (exact for polygons: L(y) is linear between vertex heights). */
function evenOddArea(rings: Pt[][]): number {
  const edges: [number, number, number, number][] = [];
  const ys = new Set<number>();
  for (const r of rings)
    for (let i = 0; i < r.length; i++) {
      const a = r[i];
      const b = r[(i + 1) % r.length];
      ys.add(a[1]);
      if (a[1] !== b[1]) edges.push(a[1] < b[1] ? [a[0], a[1], b[0], b[1]] : [b[0], b[1], a[0], a[1]]);
    }
  const Y = [...ys].sort((p, q) => p - q);
  edges.sort((p, q) => p[1] - q[1]);
  let next = 0;
  let active: typeof edges = [];
  let area = 0;
  for (let i = 0; i + 1 < Y.length; i++) {
    const y0 = Y[i];
    const y1 = Y[i + 1];
    while (next < edges.length && edges[next][1] <= y0) active.push(edges[next++]);
    active = active.filter((e) => e[3] > y0);
    const ym = (y0 + y1) / 2;
    const xs = active.filter((e) => e[1] <= ym && e[3] >= ym).map((e) => e[0] + ((e[2] - e[0]) * (ym - e[1])) / (e[3] - e[1]));
    xs.sort((p, q) => p - q);
    let L = 0;
    for (let k = 0; k + 1 < xs.length; k += 2) L += xs[k + 1] - xs[k];
    area += L * (y1 - y0);
  }
  return area;
}

const shoelace = (r: Pt[]) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) s += r[i][0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * r[i][1];
  return s / 2;
};

const mapOf = (f: Frame): MapPlacement => f.map!;


describe('projections against PROJ (pyproj) and mpmath', () => {
  it(`forward: |Δ| ≤ 1e-8 m (≤ 5e-16 of the map's extent; Mollweide 1e-7 m) vs PROJ ${ref.proj}; near the poles of Mollweide and Lambert, where PROJ is off (≤ 1e-4 m; at the pole itself its Mollweide gives x = ±113 m for 0), mpmath decides`, () => {
    let worst = 0;
    for (const c of ref.projections) {
      const p = makeProjection(c.spec);
      expect(p.proj).toBe(c.proj);
      for (const [lon, lat, x, y] of c.points) {
        // PROJ's own error, checked against mpmath below instead: its Mollweide iteration (stopped at 1e-7,
        // snapped to the pole after 30 steps) and its polar Lambert (q_p − q subtracts nearly equal numbers)
        const near = Math.abs(lat) >= 89;
        if (near && (c.spec.name === 'mollweide' || c.spec.name === 'laea')) {
          const [X, Y] = p.forward(lon * D, lat * D);
          expect(Math.hypot(X - x, Y - y), `${c.proj} at ${lon}, ${lat}`).toBeLessThanOrEqual(Math.abs(lat) === 90 ? 120 : 1e-4);
          continue;
        }
        const [X, Y] = p.forward(lon * D, lat * D);
        const e = Math.hypot(X - x, Y - y);
        worst = Math.max(worst, e);
        // Mollweide: PROJ stops its Newton iteration once a step is below 1e-7 rad (≈ 1e-14 rad left)
        expect(e, `${c.proj} at ${lon}, ${lat}`).toBeLessThanOrEqual(c.spec.name === 'mollweide' ? 1e-7 : 1e-8);
      }
    }
    expect(worst).toBeGreaterThan(0); // the comparison ran
  });

  it('forward vs 40-digit mpmath where PROJ is off (poles of Mollweide and Lambert), and the meridian arc: |Δ| ≤ 1e-8 m', () => {
    for (const c of ref.exact) {
      const [X, Y] = makeProjection(c.spec).forward(c.lon * D, c.lat * D);
      // 89.999° as a double is 1e-15 rad off: Mollweide's cube-root conditioning makes that 3e-8 m there
      const tol = c.spec.name === 'mollweide' && Math.abs(c.lat) > 89.99 && Math.abs(c.lat) < 90 ? 1e-7 : 1e-8;
      expect(Math.hypot(X - c.x, Y - c.y), `${c.spec.name} at ${c.lon}, ${c.lat}`).toBeLessThanOrEqual(tol);
    }
    expect(meridianArc(Math.PI / 2)).toBeCloseTo(10001965.729312722, 8);
  });

  it('inverse vs PROJ: ≤ 1e-9° (PROJ snaps Albers to the pole within 1e-7 of q; Robinson 2e-5°: two preimages where the table\'s segments overlap at the 5° nodes)', () => {
    for (const c of ref.projections) {
      const p = makeProjection(c.spec);
      for (const [lon, lat, x, y, lo, la] of c.points) {
        if (lo === null || la === null || Math.abs(lat) >= 89) continue;
        const [L, P] = p.inverse(x, y);
        let dl = (L / D - lo) % 360;
        if (dl > 180) dl -= 360;
        if (dl < -180) dl += 360;
        const err = Math.hypot(dl * Math.cos(lat * D), P / D - la);
        const tol = c.spec.name === 'robinson' ? 2e-5 : 1e-9;
        expect(err, `${c.proj} at ${lon}, ${lat}`).toBeLessThanOrEqual(tol);
      }
    }
  });

  it('inverse(forward(p)) = p: ≤ 1e-9° for |lat| ≤ 89 (Robinson: 3e-6°, the jumps of PROJ\'s table at its nodes); forward(inverse(X)) = X to 1e-6 m (1e-5 m within 1° of a pole; Robinson: 2.2 m, the gaps of PROJ\'s table)', () => {
    for (const c of ref.projections) {
      const p = makeProjection(c.spec);
      for (const [lon, lat] of c.points) {
        const [X, Y] = p.forward(lon * D, lat * D);
        const [L, P] = p.inverse(X, Y);
        const [X2, Y2] = p.forward(L, P);
        // on the seam (lon0 ± 180°) a point may come back on the other side
        const dx = Math.abs(lon - c.spec.lon0!) % 360 === 180 ? Math.min(Math.abs(X2 - X), Math.abs(X2 + X)) : Math.abs(X2 - X);
        // Robinson: at its 5° nodes PROJ's table segments (float coefficients) overlap or leave gaps of up to
        // 2.1 m (2e-5°, 1.2e-7 of the map's height); a y in a gap comes back as the node's
        // Mollweide and Lambert within 1° of a pole: the inverse is conditioned by the rounding of the input
        const tolM = c.spec.name === 'robinson' ? 2.2 : Math.abs(lat) >= 89 ? 1e-5 : 1e-6;
        expect(Math.hypot(dx, Y2 - Y), `${c.proj} at ${lon}, ${lat}`).toBeLessThanOrEqual(tolM);
        if (Math.abs(lat) > 89) continue;
        let dl = (L / D - lon) % 360;
        if (dl > 180) dl -= 360;
        if (dl < -180) dl += 360;
        const tol = c.spec.name === 'robinson' ? 3e-6 : 1e-9;
        expect(Math.hypot(dl * Math.cos(lat * D), P / D - lat), `${c.proj} at ${lon}, ${lat}`).toBeLessThanOrEqual(tol);
      }
    }
  });

  it('defaults, checks and descriptions', () => {
    expect(projectionDef({ name: 'albers' }, [-125, -65], [20, 50]).parallels).toEqual([25, 45]); // one sixth in
    expect(projectionDef({ name: 'laea' }, [30, 50], [-10, 10])).toEqual({ name: 'laea', lon0: 40, lat0: 0, parallels: [] });
    expect(() => projectionDef({ name: 'albers', parallels: [-30, 30] })).toThrow(/对称/);
    expect(() => projectionDef({ name: 'robinson', parallels: 10 })).toThrow(/parallels/);
    expect(() => projectionDef({ name: 'mercator' as never })).toThrow(/projection.name/);
    expect(projectionEqualArea({ name: 'albers' })).toBe('ellipsoid');
    expect(projectionEqualArea({ name: 'laea' })).toBe('ellipsoid');
    expect(projectionEqualArea({ name: 'mollweide' })).toBe('sphere');
    expect(projectionEqualArea({ name: 'robinson' })).toBe(false);
    expect(projectionEqualArea({ name: 'equirectangular' })).toBe(false);
    expect(describeProjection(projectionDef({ name: 'albers', lon0: -96, lat0: 23, parallels: [29.5, 45.5] }))).toBe(
      'Albers equal-area conic projection (standard parallels 29.5°N and 45.5°N; central meridian 96°W; WGS84 ellipsoid)',
    );
  });
});

describe('map frames', () => {
  const robin = ref.projections.find((c) => c.proj === '+proj=robin +lon_0=0 +ellps=WGS84')!;
  const at = (c: (typeof ref.projections)[number], lon: number, lat: number) => {
    const p = c.points.find((q) => q[0] === lon && q[1] === lat)!;
    return [p[2], p[3]];
  };

  it('a whole-world Robinson map: aspect, corners and inverse from PROJ values', () => {
    const [xe] = at(robin, 180, 0);
    const [, yn] = at(robin, 0, 90);
    // PROJ's cubic for 85°…90° ends 5e-8 above the value it uses at the pole itself: the top of the map is
    // 0.46 m above the pole's line, within 1.4e-4° of the pole; found by brute force through the forward
    // (checked against PROJ above)
    const p = makeProjection({ name: 'robinson' });
    let ytop = yn;
    for (let i = 0; i < 100000; i++) ytop = Math.max(ytop, p.forward(0, (90 - 1e-3 + (1e-3 * i) / 100000) * D)[1]);
    for (let e = 8; e <= 13; e++) ytop = Math.max(ytop, p.forward(0, (90 - 10 ** -e) * D)[1]); // it rises up to the pole
    expect(ytop - yn).toBeGreaterThan(0.4);
    expect(ytop - yn).toBeLessThan(0.5);
    const spec: MapFrameSpec = { projection: { name: 'robinson' }, lon: [-180, 180], lat: [-90, 90], box: [10, 20, 160] };
    expect(Math.abs(mapAspect(spec) / (xe / ytop) - 1)).toBeLessThanOrEqual(1e-12);
    const f = makeFrame(spec);
    const h = 160 / (xe / ytop);
    expect(f.box!.x1).toBeCloseTo(170, 10);
    expect(f.box!.y1 - f.box!.y0).toBeCloseTo(h, 10);
    const near = (p: Pt, q: Pt) => expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeLessThanOrEqual(1e-9);
    near(f.toPage([-Math.PI, 0]), [10, 20 + h / 2]);
    near(f.toPage([Math.PI, 0]), [170, 20 + h / 2]);
    const k = 160 / (2 * xe);
    near(f.toPage([0, Math.PI / 2]), [90, 20 + (ytop - yn) * k]);
    near(f.toPage([0, -Math.PI / 2]), [90, 20 + h - (ytop - yn) * k]);
    // a point of the fixture: page = left + (X − x0)k, top + (y1 − Y)k
    const [x, y] = at(robin, 60, 52.5);
    near(f.toPage([60 * D, 52.5 * D]), [10 + (x + xe) * k, 20 + (ytop - y) * k]);
    const [L, P] = f.fromPage(f.toPage([60 * D, 52.5 * D]));
    expect(Math.abs(L / D - 60) + Math.abs(P / D - 52.5)).toBeLessThanOrEqual(1e-9);
    expect(f.xRange).toEqual([-Math.PI, Math.PI]);
    expect(() => f.lengthX(1)).toThrow(FrameError);
    expect(() => f.x.factor).toThrow(FrameError);
  });

  it('a box with a height fits the map in, top left (like fit: contain); numbers or angle strings', () => {
    const f = makeFrame({ projection: { name: 'equirectangular' }, lon: ['-180 deg', '180 deg'], lat: [-90, 90], box: [0, 0, 400, 400] });
    // eqc: width 2πa, height 2 M(90°)
    const k = 400 / (2 * Math.PI * WGS84.a);
    expect(f.box).toEqual({ x0: 0, y0: 0, x1: 400, y1: 2 * meridianArc(Math.PI / 2) * k });
    expect(() => makeFrame({ projection: { name: 'equirectangular' }, lon: ['-180', 180], lat: [-90, 90], box: [0, 0, 10] })).toThrow(/角度单位/);
    expect(() => makeFrame({ projection: { name: 'equirectangular' }, lon: [-180, 180], lat: [-90, 90], cell: 'a' })).toThrow(/layout/);
    expect(() => makeFrame({ projection: { name: 'laea', lat0: 0, lon0: 0 }, lon: [-180, 180], lat: [-90, 90], box: [0, 0, 10] })).toThrow(/对跖点/);
    expect(() => makeFrame({ projection: { name: 'robinson', lon0: 0 }, lon: [100, 200], lat: [-90, 90], box: [0, 0, 10] })).toThrow(/180/);
  });

  it('an Albers map of the USA: the box is the bounding box of the projected extent (corners and the middle of the south edge)', () => {
    const c = ref.projections.find((q) => q.proj.startsWith('+proj=aea +lat_1=29.5'))!;
    const p = makeProjection(c.spec);
    // the extent [-135, -57] × [25, 80] (degrees in the fixture grid): candidates for the extremes
    const lon: [number, number] = [-135, -57];
    const lat: [number, number] = [25, 80];
    const b = projectedBounds(p, lon, lat);
    // brute force on the boundary through the same forward (checked against PROJ above), 2e5 points per edge
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    const N = 200000;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      for (const [l, q] of [
        [lon[0] + (lon[1] - lon[0]) * t, lat[0]],
        [lon[0] + (lon[1] - lon[0]) * t, lat[1]],
        [lon[0], lat[0] + (lat[1] - lat[0]) * t],
        [lon[1], lat[0] + (lat[1] - lat[0]) * t],
      ]) {
        const [X, Y] = p.forward(l * D, q * D);
        x0 = Math.min(x0, X);
        x1 = Math.max(x1, X);
        y0 = Math.min(y0, Y);
        y1 = Math.max(y1, Y);
      }
    }
    // the brute force misses an interior extreme by ≤ curvature × (step/2)² ≈ 1e-4 m
    for (const [g, w] of [
      [b.x0, x0],
      [b.x1, x1],
      [b.y0, y0],
      [b.y1, y1],
    ])
      expect(Math.abs(g - w)).toBeLessThanOrEqual(1e-3);
    // the corners are PROJ points: x0 at the south-west corner, y1 at the north-west corner
    expect(b.x0).toBeCloseTo(at(c, -135, 25)[0], 6);
    expect(b.x1).toBeCloseTo(p.forward(-57 * D, 25 * D)[0], 6); // the south-east corner
    expect(b.y0).toBeCloseTo(p.forward(-96 * D, 25 * D)[1], 6); // the bottom of the southern arc, under lon0
  });
});

describe('antimeridian, poles and clipping', () => {
  const lonlatArea = (rs: [number, number][][]) => rs.reduce((s, r) => s + Math.abs(shoelace(r)), 0);

  it('a square across 180° is cut into two pieces, which fit together; centred on 180° it stays whole', () => {
    const sq: [number, number][] = [[170, -10], [-170, -10], [-170, 10], [170, 10]];
    const pieces = cutRing(sq, 0, 'cw');
    expect(pieces.length).toBe(2);
    expect(lonlatArea(pieces)).toBeCloseTo(400, 10);
    const xs = pieces.map((p) => [Math.min(...p.map((q) => q[0])), Math.max(...p.map((q) => q[0]))]).sort((a, b) => a[0] - b[0]);
    expect(xs).toEqual([[-180, -170], [170, 180]]);
    const whole = cutRing(sq, 180, 'cw');
    expect(whole.length).toBe(1);
    expect(lonlatArea(whole)).toBeCloseTo(400, 10);
    // lines: a polyline across the seam is cut at ±180 with the latitude interpolated
    const l = cutLine([[170, 0], [-170, 20]], 0);
    expect(l).toEqual([[[170, 0], [180, 10]], [[-180, 10], [-170, 20]]]);
  });

  it('a ring round the south pole is closed through it (clockwise sources: inside on the right; counter-clockwise: left)', () => {
    const ring: [number, number][] = [];
    for (let lon = -135; lon <= 180; lon += 45) ring.push([lon, -70]); // eastward, once round
    expect(lonlatArea(cutRing(ring, 0, 'cw'))).toBeCloseTo(360 * 20, 9); // south cap
    expect(lonlatArea(cutRing(ring, 0, 'ccw'))).toBeCloseTo(360 * 160, 9); // everything north of −70°
    expect(lonlatArea(cutRing(ring, 0, null))).toBeCloseTo(360 * 20, 9); // nearer pole
    expect(lonlatArea(cutRing(ring, 0, 'cw', true))).toBeCloseTo(360 * 160, 9); // a hole removes the other side
    expect(lonlatArea(cutRing(ring, 30, 'cw'))).toBeCloseTo(360 * 20, 9);
  });

  it('page geometry on a plate carrée world map: the cut square lands at both edges, clipped to the box', () => {
    const f = makeFrame({ projection: { name: 'equirectangular' }, lon: [-180, 180], lat: [-90, 90], box: [0, 0, 360] });
    const m = mapOf(f);
    const k = m.k;
    const src = readGeoJSON({ type: 'Feature', properties: { name: 'sq' }, geometry: { type: 'Polygon', coordinates: [[[170, -10], [-170, -10], [-170, 10], [170, 10], [170, -10]]] } });
    const [s] = geoShapes(src, m);
    expect(s.rings.length).toBe(2);
    const H = f.box!.y1;
    const yTop = H / 2 - meridianArc(10 * D) * k;
    const yBot = H / 2 + meridianArc(10 * D) * k;
    const bb = s.rings.map((r) => [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))]).sort((a, b) => a[0] - b[0]);
    for (const [want, got] of [
      [[0, 10, yTop, yBot], bb[0]],
      [[350, 360, yTop, yBot], bb[1]],
    ])
      want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 9));
    // the outline: the real edges only (no stroke along the seam): one piece at each side
    expect(s.lines.length).toBe(2);
    for (const l of s.lines) expect(l.length).toBe(4);
    expect(s.fillRule).toBe('evenodd');
    expect(s.fill.startsWith('M')).toBe(true);
  });

  it('clip to the box and clip to the extent; holes survive both', () => {
    const f = makeFrame({ projection: { name: 'equirectangular' }, lon: [-20, 20], lat: [-10, 10], box: [0, 0, 40] });
    const m = mapOf(f);
    const src = readGeoJSON({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, -5], [40, -5], [40, 5], [0, 5], [0, -5]], [[2, -1], [4, -1], [4, 1], [2, 1], [2, -1]]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[100, 0], [110, 0], [110, 5], [100, 0]]] } },
      ],
    });
    const shapes = geoShapes(src, m);
    expect(shapes.length).toBe(1); // the second feature is off the map
    const k = m.k;
    const h5 = meridianArc(5 * D) * k;
    const h1 = meridianArc(1 * D) * k;
    const deg = WGS84.a * D * k; // mm per degree of longitude (eqc on the equator)
    // visible: lon 0…20 by lat −5…5, minus the hole 2…4 by −1…1
    expect(evenOddArea(shapes[0].rings)).toBeCloseTo(20 * deg * 2 * h5 - 2 * deg * 2 * h1, 8);
    expect(shapes[0].rings.length).toBe(2);
    const ext = geoShapes(src, m, { clip: 'extent' });
    expect(evenOddArea(ext[0].rings)).toBeCloseTo(20 * deg * 2 * h5 - 2 * deg * 2 * h1, 8);
    // the outline is cut at the box edge: the edge x = 20 (page 40) is not stroked
    for (const l of shapes[0].lines) for (const p of l) expect(p[0]).toBeLessThanOrEqual(40 + 1e-9);
  });

  it('the projection outline of a whole-world Mollweide map is the ellipse of area 4πa²k²', () => {
    const f = makeFrame({ projection: { name: 'mollweide' }, lon: [-180, 180], lat: [-90, 90], box: [0, 0, 200] });
    const m = mapOf(f);
    const o = mapOutline(m, 1e-4);
    const want = 4 * Math.PI * (WGS84.a * m.k) ** 2;
    // a densified ellipse is inside the true one, by ≤ tolerance × perimeter
    const got = Math.abs(shoelace(o.ring));
    expect(got).toBeLessThanOrEqual(want);
    expect(want - got).toBeLessThanOrEqual(1e-4 * 4.85 * 200);
  });
});

describe('densified lines within 0.01 mm', () => {
  it('a parallel and a meridian on Albers, Robinson and Lambert: every point of the true curve within 0.01 mm of the polyline', () => {
    for (const spec of [
      { projection: { name: 'albers' as const }, lon: [-130, -60] as [number, number], lat: [20, 55] as [number, number] },
      { projection: { name: 'robinson' as const }, lon: [-180, 180] as [number, number], lat: [-90, 90] as [number, number] },
      { projection: { name: 'laea' as const }, lon: [-30, 60] as [number, number], lat: [-40, 40] as [number, number] },
    ]) {
      const f = makeFrame({ ...spec, box: [0, 0, 180] });
      const m = mapOf(f);
      // each with a point in the middle (an edge goes the short way round: a whole parallel needs one)
      const mid = (a: [number, number], b: [number, number]): [number, number][] => [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b];
      const lines: [number, number][][] = [mid([spec.lon[0], 40], [spec.lon[1], 40]), mid([spec.lon[0] + 1, spec.lat[0]], [spec.lon[0] + 1, spec.lat[1]])];
      for (const line of lines) {
        const poly = mapLine(m, line);
        expect(poly.length).toBe(1);
        let worst = 0;
        for (let i = 0; i <= 4000; i++) {
          const t = i / 4000;
          const p = f.toPage([(line[0][0] + (line[2][0] - line[0][0]) * t) * D, (line[0][1] + (line[2][1] - line[0][1]) * t) * D]);
          worst = Math.max(worst, distToPolyline(p, poly[0]));
        }
        expect(worst, `${spec.projection.name} ${JSON.stringify(line)}`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it('densifyCurve: within the tolerance of a circle, and breaks where the curve is undefined', () => {
    const r = 50;
    const [piece] = densifyCurve((t) => [r * Math.cos(2 * Math.PI * t), r * Math.sin(2 * Math.PI * t)], 0.01, 4);
    let worst = 0;
    for (let i = 0; i <= 20000; i++) {
      const a = (2 * Math.PI * i) / 20000;
      worst = Math.max(worst, distToPolyline([r * Math.cos(a), r * Math.sin(a)], piece));
    }
    expect(worst).toBeLessThanOrEqual(0.01);
    // sagitta: n ≈ π √(r / (2 tol)) segments are enough; within a factor 2.5 of that
    expect(piece.length).toBeLessThan(2.5 * Math.PI * Math.sqrt(r / 0.02));
    const broken = densifyCurve((t) => (Math.abs(t - 0.5) < 0.1 ? [NaN, NaN] : [t, t * t]), 0.01);
    expect(broken.length).toBe(2);
    expect(broken[0][broken[0].length - 1][0]).toBeCloseTo(0.4, 9);
    expect(broken[1][0][0]).toBeCloseTo(0.6, 9);
  });

  it('a geodesic New York → Tokyo on Robinson: pyproj Geod points within 0.01 mm of the drawn line', () => {
    // centred on 150°W: the route (over Alaska) stays away from the seam at 30°E
    const f = makeFrame({ projection: { name: 'robinson', lon0: -150 }, lon: [-330, 30], lat: [-90, 90], box: [0, 0, 300] });
    const m = mapOf(f);
    const pieces = mapLine(m, [ref.geodesic.from, ref.geodesic.to], 'geodesic');
    expect(pieces.length).toBe(1);
    for (const [lon, lat] of ref.geodesic.points) expect(distToPolyline(f.toPage([lon * D, lat * D]), pieces[0])).toBeLessThanOrEqual(0.01);
    // the true geodesic between the vertices too
    const g = Geodesic.WGS84.InverseLine(ref.geodesic.from[1], ref.geodesic.from[0], ref.geodesic.to[1], ref.geodesic.to[0]);
    let worst = 0;
    for (let i = 0; i <= 3000; i++) {
      const p = g.Position((g.s13 * i) / 3000);
      worst = Math.max(worst, distToPolyline(f.toPage([p.lon2! * D, p.lat2! * D]), pieces[0]));
    }
    expect(worst).toBeLessThanOrEqual(0.01);
    // on a map centred on 0°, New York → Tokyo crosses 180°: two pieces, ending at the two sides of the map
    const f0 = makeFrame({ projection: { name: 'robinson' }, lon: [-180, 180], lat: [-90, 90], box: [0, 0, 300] });
    const tl = mapLine(mapOf(f0), [ref.geodesic.from, ref.geodesic.to], 'geodesic');
    expect(tl.length).toBe(2);
    const ends = [tl[0][tl[0].length - 1], tl[1][0]];
    const xs = ends.map((p) => f0.fromPage(p)[0] / D);
    expect(Math.abs(Math.abs(xs[0]) - 180)).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(xs[1]) - 180)).toBeLessThan(1e-6);
    expect(Math.abs(ends[0][1] - ends[1][1])).toBeLessThan(1e-6); // same latitude at both sides
  });

  it('graticule: meridians and parallels on plate carrée at their exact places', () => {
    const f = makeFrame({ projection: { name: 'equirectangular' }, lon: [-180, 180], lat: [-90, 90], box: [0, 0, 360] });
    const m = mapOf(f);
    const g = graticule(m, { step: 30 });
    expect(g.filter((l) => l.kind === 'meridian').length).toBe(13);
    expect(g.filter((l) => l.kind === 'parallel').map((l) => l.value)).toEqual([-60, -30, 0, 30, 60]);
    const m30 = g.find((l) => l.kind === 'meridian' && l.value === 30)!;
    for (const p of m30.points[0]) expect(p[0]).toBeCloseTo(210, 9);
    const p30 = g.find((l) => l.kind === 'parallel' && l.value === 30)!;
    for (const p of p30.points[0]) expect(p[1]).toBeCloseTo(f.box!.y1 / 2 - meridianArc(30 * D) * m.k, 9);
  });
});

describe('Natural Earth and areas', () => {
  beforeAll(() => Promise.all([loadNaturalEarth('110m'), loadNaturalEarth('50m')]));
  it('the bundled files are world-atlas 2.0.2 byte for byte', () => {
    const sha = (f: string) => crypto.createHash('sha256').update(fs.readFileSync(path.join(GEODATA, f))).digest('hex');
    expect(sha('countries-110m.json')).toBe('2516c915867c7baf18ddec727aec46c315541a07cfb3d79a6559b05d5e94eee8');
    expect(sha('countries-50m.json')).toBe('04342cdc1e3016bcd7db1630de95684d67b79fe3c8c460321e87aef469502394');
  });

  it('loads through the bundler, names its layers, adds ISO codes', async () => {
    expect(parseNaturalEarthName('natural-earth:countries')).toEqual({ layer: 'countries', scale: '110m' });
    expect(parseNaturalEarthName('natural-earth:borders:50m')).toEqual({ layer: 'borders', scale: '50m' });
    expect(parseNaturalEarthName('countries.geojson')).toBeNull();
    await loadNaturalEarth('110m');
    await loadNaturalEarth('50m');
    expect(naturalEarthReady('110m') && naturalEarthReady('50m')).toBe(true);
    const c = naturalEarth('countries');
    expect(c.features.length).toBe(177);
    expect(c.winding).toBe('cw');
    expect(c.credit).toMatch(/Natural Earth/);
    const peru = selectFeatures(c, ['PER'], 'iso_a3').features[0];
    expect(peru.properties).toMatchObject({ name: 'Peru', iso_n3: '604', iso_a2: 'PE', iso_a3: 'PER' });
    expect(naturalEarth('countries', '50m').features.length).toBe(241);
    expect(naturalEarth('coastline').features[0].lines.length).toBeGreaterThan(50);
    expect(naturalEarth('borders').features[0].lines.length).toBeGreaterThan(100);
    expect(naturalEarth('land').features[0].polygons.length).toBeGreaterThan(50);
  });

  it('choropleth lookup: ISO codes without case, names exactly; unmatched, duplicate and missing keys reported', () => {
    const c = naturalEarth('countries');
    const r = choroplethLookup(c, ['PER', 'ken', 'XXX', 'per'], 'iso_a3');
    const iPeru = c.features.findIndex((f) => f.properties.name === 'Peru');
    const iKenya = c.features.findIndex((f) => f.properties.name === 'Kenya');
    expect(r.row[iPeru]).toBe(0);
    expect(r.row[iKenya]).toBe(1);
    expect(r.unmatched).toEqual(['XXX']);
    expect(r.duplicates).toEqual(['per']);
    expect(r.missing.length).toBe(175);
    expect(r.missing).toContain('Kosovo');
    expect(choroplethLookup(c, ['Kosovo'], 'name').row.filter((v) => v === 0).length).toBe(1);
  });

  // pyproj.Geod (GeographicLib) areas of the same rings, densified to 0.001° in lon/lat (its geodesic edges
  // then differ from straight lon/lat edges by < 1e-8 of the area); ours: the area filled on the page
  // divided by k². Our densified edges are within `tol` of the true ones, so the page area is off by at most
  // perimeter × tol: the tolerance is that bound (relative) + 2e-8.
  const pageArea = (src: GeoSource, spec: MapFrameSpec, width = 2000, tol = 1e-5) => {
    const f = makeFrame({ ...spec, box: [0, 0, width] });
    const m = mapOf(f);
    const shapes = geoShapes(src, m, { tolerance: tol });
    expect(shapes.length).toBe(1);
    const a = evenOddArea(shapes[0].rings);
    const perimeter = shapes[0].rings.reduce((s, r) => s + r.reduce((t, p, i) => t + Math.hypot(p[0] - r[(i + 1) % r.length][0], p[1] - r[(i + 1) % r.length][1]), 0), 0);
    return { area: a / (m.k * m.k), bound: (perimeter * tol) / a + 2e-8 };
  };
  const close = (got: { area: number; bound: number }, want: number, what: string) => {
    expect(Math.abs(got.area / want - 1), what).toBeLessThanOrEqual(got.bound);
    expect(got.bound, what).toBeLessThan(1e-6); // and the bound itself is tight
  };

  for (const scale of ['110m', '50m'] as const) {
    it(`Peru and Kenya (${scale}) in Albers, Lambert azimuthal (WGS84) and Mollweide (sphere): areas equal GeographicLib's`, () => {
      const c = naturalEarth('countries', scale);
      for (const [iso, lon, lat] of [
        ['PER', [-82, -68], [-19, 0]],
        ['KEN', [33, 42.5], [-5, 6]],
      ] as const) {
        const want = ref.areas.find((a) => a.scale === scale && a.iso_n3 === (iso === 'PER' ? '604' : '404'))!;
        const src = selectFeatures(c, [iso], 'iso_a3');
        for (const projection of [{ name: 'albers' as const }, { name: 'laea' as const }]) {
          close(pageArea(src, { projection, lon: [...lon], lat: [...lat] }), want.ellipsoid, `${iso} ${projection.name}`);
        }
        // Mollweide keeps areas on the sphere of radius a (PROJ's +ellps=WGS84 for moll)
        close(pageArea(src, { projection: { name: 'mollweide' }, lon: [-180, 180], lat: [-90, 90] }, 50000, 1e-5), want.sphere, `${iso} mollweide`);
      }
    });

    it(`across the antimeridian and round the pole (${scale}): Fiji, Russia, Antarctica areas on a world Mollweide map and a polar Lambert map`, () => {
      const c = naturalEarth('countries', scale);
      for (const [iso, n3] of [
        ['FJI', '242'],
        ['RUS', '643'],
        ['ATA', '010'],
      ] as const) {
        const want = ref.areas.find((a) => a.scale === scale && a.iso_n3 === n3)!;
        const src = selectFeatures(c, [iso], 'iso_a3');
        // the world map, centred on 0° (Fiji and Russia cut at 180°) and on 180° (Antarctica cut elsewhere)
        for (const lon0 of [0, 180]) {
          // drawn large enough that the densification bound stays below 1e-6 (Fiji is small, with a long coast)
          const width = iso === 'FJI' ? 50000 : iso === 'ATA' ? 10000 : 5000;
          close(pageArea(src, { projection: { name: 'mollweide', lon0 }, lon: [lon0 - 180, lon0 + 180], lat: [-90, 90] }, width, 1e-5), want.sphere, `${iso} mollweide lon0 ${lon0}`);
        }
        if (iso === 'ATA') {
          // 50m: an annulus from −89.999° to the coast; the tiny cap left out is 4e4 m², 3e-9 of the area
          close(pageArea(src, { projection: { name: 'laea', lat0: -90, lon0: 0 }, lon: [-180, 180], lat: [-90, -60] }), want.ellipsoid, 'ATA polar laea');
        }
      }
    }, 30000);
  }

  it('silhouettes as in r06: Peru and Kenya each fill a 12 mm box (LAEA on the country), and a world map at 1:110m', () => {
    const c = naturalEarth('countries');
    for (const [iso, lon, lat] of [
      ['PER', [-81.5, -68.5], [-18.5, 0]],
      ['KEN', [33.8, 42], [-4.8, 5.6]],
    ] as const) {
      const src = selectFeatures(c, [iso], 'iso_a3');
      const f = makeFrame({ projection: { name: 'laea' }, lon: [...lon], lat: [...lat], box: [100, 10, 12, 12] });
      const [shape] = geoShapes(src, mapOf(f));
      const xs = shape.rings.flat().map((p) => p[0]);
      const ys = shape.rings.flat().map((p) => p[1]);
      // inside the box, touching it on at least one pair of sides (the extent hugs the country)
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(f.box!.x0 - 1e-9);
      expect(Math.max(...ys)).toBeLessThanOrEqual(f.box!.y1 + 1e-9);
      expect(Math.max(f.box!.x1 - f.box!.x0, f.box!.y1 - f.box!.y0)).toBeCloseTo(12, 9);
      expect(shape.fill).toMatch(/^M[\d.]+ [\d.]+L/);
    }
    const t = performance.now();
    const world = makeFrame({ projection: { name: 'robinson' }, lon: [-180, 180], lat: [-90, 90], box: [0, 0, 180] });
    const shapes = geoShapes(c, mapOf(world));
    expect(shapes.length).toBe(177);
    expect(performance.now() - t).toBeLessThan(3000);
    for (const sh of shapes) for (const p of sh.rings.flat()) expect(p[0] >= -1e-9 && p[0] <= 180 + 1e-9 && p[1] >= -1e-9 && p[1] <= world.box!.y1 + 1e-9).toBe(true);
  });

  it('reads plain GeoJSON and TopoJSON; refuses projected coordinates', () => {
    const fc = { type: 'FeatureCollection', features: [{ type: 'Feature', id: 7, properties: { k: 'a' }, geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]]] } }] };
    const s = readGeoJSON(fc);
    expect(s.features[0]).toMatchObject({ id: '7', properties: { k: 'a' }, lines: [[[0, 0], [1, 1]]] });
    expect(() => readGeoJSON({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [500000, 4500000] } })).not.toThrow();
    expect(() => readGeoJSON({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[500000, 4500000], [500100, 4500000]] } })).toThrow(/纬度/);
    const topo = { type: 'Topology', objects: { a: { type: 'GeometryCollection', geometries: [{ type: 'Polygon', arcs: [[0]], properties: { name: 'x' } }] } }, arcs: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
    const t = readTopoJSON(topo);
    expect(t.features[0].polygons[0][0]).toEqual([[0, 0], [1, 0], [1, 1]]);
    expect(t.winding).toBe('ccw');
  });
});

describe('scale on the map', () => {
  const frameOf = (projection: ProjectionSpec, lon: [number, number], lat: [number, number]) => mapOf(makeFrame({ projection, lon, lat, box: [10, 10, 150] } as MapFrameSpec));

  it('equirectangular on WGS84: k at the equator along the parallel, k a / (N cos φ) elsewhere', () => {
    const m = frameOf({ name: 'equirectangular' }, [-30, 30], [-60, 60]);
    const s0 = mapScaleAt(m, 0, 0);
    expect(s0.east).toBeCloseTo(m.k, 9);
    const phi = 45 * D;
    const e2 = WGS84.f * (2 - WGS84.f);
    const N = WGS84.a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
    expect(mapScaleAt(m, 10, 45).east / (m.k * WGS84.a / (N * Math.cos(phi)))).toBeCloseTo(1, 7);
    expect(s0.angle).toBeCloseTo(0, 9);
  });

  it.each([
    [{ name: 'robinson' } as ProjectionSpec, 20, 37],
    [{ name: 'robinson' } as ProjectionSpec, 20, 35], // a node of its table
    [{ name: 'mollweide' } as ProjectionSpec, -40, 50],
    [{ name: 'albers', parallels: [25, 45] } as ProjectionSpec, -100, 38],
    [{ name: 'laea', lon0: 10, lat0: 52 } as ProjectionSpec, 12, 48],
  ])('%o: agrees with page chords over ±0.05° measured by geographiclib', (spec, lon, lat) => {
    const m = frameOf(spec, [lon - 20, lon + 20], [lat - 15, lat + 15]);
    const s = mapScaleAt(m, lon, lat);
    const page = (lo: number, la: number) => {
      const [X, Y] = m.projection.forward(lo * D, la * D);
      return [m.left + (X - m.bounds.x0) * m.k, m.top + (m.bounds.y1 - Y) * m.k];
    };
    const h = 0.05;
    const [a, b] = [page(lon - h, lat), page(lon + h, lat)];
    const ground = Geodesic.WGS84.Inverse(lat, lon - h, lat, lon + h).s12!;
    // the geodesic is shorter than the parallel's arc by O(h²): within 1e-5 here
    expect(Math.hypot(b[0] - a[0], b[1] - a[1]) / ground / s.east).toBeCloseTo(1, 4);
    const [c, d] = [page(lon, lat - h), page(lon, lat + h)];
    // at a node of Robinson's table the slope of y(φ) has a step (the table's cubics are not C1 there,
    // 4e-4 relative at 35°): the scale is the northern piece's, the chord across the node their mean
    const node = spec.name === 'robinson' && lat % 5 === 0;
    expect(Math.hypot(d[0] - c[0], d[1] - c[1]) / Geodesic.WGS84.Inverse(lat - h, lon, lat + h, lon).s12! / s.north).toBeCloseTo(1, node ? 3 : 6);
    // equal-area on the ellipsoid: east × north × sin(angle between them) is constant
    if (spec.name === 'albers' || spec.name === 'laea') {
      const area = (lo: number, la: number) => {
        const t = mapScaleAt(m, lo, la);
        const [e0, e1, n0, n1] = [page(lo - 1e-4, la), page(lo + 1e-4, la), page(lo, la - 1e-4), page(lo, la + 1e-4)];
        const sin = Math.abs((e1[0] - e0[0]) * (n1[1] - n0[1]) - (e1[1] - e0[1]) * (n1[0] - n0[0])) / (Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) * Math.hypot(n1[0] - n0[0], n1[1] - n0[1]));
        return t.east * t.north * sin;
      };
      expect(area(lon + 7, lat - 9) / area(lon, lat)).toBeCloseTo(1, 6);
    }
  });
});

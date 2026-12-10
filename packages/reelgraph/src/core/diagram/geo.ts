/**
 * Maps: projections, outlines (Natural Earth, the user's GeoJSON/TopoJSON), graticules and the
 * clipping that turns them into page paths of a map frame (`frame.ts`, `makeMapFrame`).
 *
 * Projections follow PROJ's definitions exactly (tests/geo/reference.py compares them with pyproj):
 * - equirectangular  `+proj=eqc  +lat_ts=φts +lat_0 +lon_0 +ellps=WGS84`  WGS84 ellipsoid as PROJ ≥ 9 does it:
 *                    x = λ ν(φts) cos φts, y = meridian arc M(φ) − M(φ0)
 * - robinson         `+proj=robin +lon_0 +ellps=WGS84`             sphere, R = a = 6378137 m (PROJ uses a), PROJ's
 *                    table of cubic segments with its float-rounded coefficients
 * - mollweide        `+proj=moll  +lon_0 +ellps=WGS84`             sphere, R = a (equal-area on that sphere)
 * - albers           `+proj=aea   +lat_1 +lat_2 +lat_0 +lon_0 +ellps=WGS84`  WGS84 ellipsoid, equal-area
 * - laea             `+proj=laea  +lat_0 +lon_0 +ellps=WGS84`      WGS84 ellipsoid, equal-area
 * Angles in degrees at the interface of this file unless a name says otherwise; projected coordinates
 * in metres. Inverses are solved to machine precision (PROJ stops some iterations at 1e-10…1e-7).
 *
 * Geometry convention (RFC 7946): an edge between two positions is a straight line in (longitude,
 * latitude), the shorter way round in longitude (an edge never spans more than 180°). So a polygon edge
 * along a parallel follows the parallel (the 49°N border), and the densifier keeps the drawn edge within
 * CURVE_TOLERANCE (0.01 mm) of that line's image. A ring that goes once round a pole (Antarctica) is
 * closed through that pole; which pole follows the winding of the source's other rings (clockwise
 * exteriors, as in world-atlas/d3, put the inside on the right; counter-clockwise, as RFC 7946 asks, on
 * the left), or the nearer pole if the source has no other ring. Every other ring is a planar ring in
 * (lon, lat): its inside is the bounded region, holes are drawn with the even-odd rule.
 */
import { feature as topoFeature, mesh as topoMesh } from 'topojson-client';
import type { GeometryCollection as TopoCollection, Topology } from 'topojson-specification';
import geographiclib from 'geographiclib-geodesic';
// a CommonJS package: its default export, so it loads the same in Node (the CLI) and the bundler
const { Geodesic } = geographiclib;
import { polyline } from './svgpath';

export class GeoError extends Error {}

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const HALFPI = Math.PI / 2;

/** WGS84 (EPSG:4326 ellipsoid). */
export const WGS84 = { a: 6378137, f: 1 / 298.257223563 };
const ES = WGS84.f * (2 - WGS84.f);
const E = Math.sqrt(ES);
const ONE_ES = 1 - ES;

/** Page tolerance of densified outlines, graticules and lines (mm), as for curves elsewhere. */
export const GEO_TOLERANCE = 0.01;

// ---- projections ---------------------------------------------------------------------------

export type ProjectionName = 'equirectangular' | 'robinson' | 'mollweide' | 'albers' | 'laea';

export interface ProjectionSpec {
  name: ProjectionName;
  /** Central meridian, degrees. Default: the middle of the frame's longitude range (0 without a frame). */
  lon0?: number;
  /** Latitude of origin, degrees (albers, laea: the centre; equirectangular: y = 0). Default: the middle of the latitude range for laea, 0 otherwise. */
  lat0?: number;
  /**
   * Standard parallels, degrees. albers: two (default: one sixth in from each end of the latitude range);
   * equirectangular: one, the parallel of true scale (default 0, plate carrée). Others: none.
   */
  parallels?: number | readonly number[];
}

/** A projection with every parameter filled in (degrees). */
export interface ProjectionDef {
  name: ProjectionName;
  lon0: number;
  lat0: number;
  parallels: number[];
}

export interface Projection {
  def: ProjectionDef;
  /** PROJ string with the same definition. */
  proj: string;
  /** (lon − lon0 wrapped to [−π, π], lat) in radians → metres. NaN where the projection is undefined. */
  forwardRel(lam: number, phi: number): [number, number];
  /** Absolute longitude and latitude, radians → metres. */
  forward(lon: number, lat: number): [number, number];
  /** Metres → [lon, lat] radians; lon = lon0 + a value in [−π, π]. NaN outside the projection. */
  inverse(x: number, y: number): [number, number];
  /** 'ellipsoid': areas on WGS84 are kept; 'sphere': areas on the sphere of radius a; false: not equal-area. */
  equalArea: 'ellipsoid' | 'sphere' | false;
}

/** λ wrapped to [−π, π]; π stays π (the seam's east side), −π stays −π. */
export function wrapLam(l: number): number {
  if (l > Math.PI || l < -Math.PI) l -= 2 * Math.PI * Math.floor((l + Math.PI) / (2 * Math.PI));
  return l;
}

/** PROJ pj_qsfn: q(φ) for the authalic latitude, from sin φ. */
function qsfn(sinphi: number): number {
  const con = E * sinphi;
  return ONE_ES * (sinphi / (1 - con * con) + Math.atanh(con) / E);
}
const QP = qsfn(1);

/** φ with qsfn(sin φ) = q, by Newton's method (Snyder 3-16) to machine precision. */
function invQ(q: number): number {
  if (!Number.isFinite(q)) return NaN;
  if (Math.abs(q) >= QP) return Math.abs(q) - QP > 1e-12 * QP ? NaN : Math.sign(q) * HALFPI;
  let phi = Math.asin(q / 2);
  for (let i = 0; i < 60; i++) {
    const s = Math.sin(phi);
    const c = Math.cos(phi);
    if (c < 1e-15) break;
    const w = 1 - ES * s * s;
    const d = ((w * w) / (2 * c)) * (q / ONE_ES - s / w - Math.atanh(E * s) / E);
    phi += d;
    if (Math.abs(d) < 1e-16) break;
  }
  return phi;
}

/** Gauss–Legendre nodes and weights on [−1, 1] (Newton on the Legendre polynomial), for the meridian arc. */
const GL = (() => {
  const N = 24;
  const x: number[] = [];
  const w: number[] = [];
  for (let i = 1; i <= N; i++) {
    let z = Math.cos((Math.PI * (i - 0.25)) / (N + 0.5));
    let dp = 0;
    for (let it = 0; it < 100; it++) {
      let p0 = 1;
      let p1 = 0;
      for (let j = 1; j <= N; j++) {
        const p2 = p1;
        p1 = p0;
        p0 = ((2 * j - 1) * z * p1 - (j - 1) * p2) / j;
      }
      dp = (N * (z * p0 - p1)) / (z * z - 1);
      const dz = p0 / dp;
      z -= dz;
      if (Math.abs(dz) < 1e-16) break;
    }
    x.push(z);
    w.push(2 / ((1 - z * z) * dp * dp));
  }
  return { x, w };
})();

/**
 * Meridian arc length from the equator to φ on WGS84 (metres): a(1 − e²) ∫ (1 − e² sin² t)^(−3/2) dt,
 * by 24-point Gauss–Legendre on [0, φ] (the integrand is analytic and varies by 1 %: exact to rounding;
 * tests compare it through PROJ's eqc and with mpmath).
 */
export function meridianArc(phi: number): number {
  const h = phi / 2;
  let s = 0;
  for (let i = 0; i < GL.x.length; i++) {
    const sn = Math.sin(h + h * GL.x[i]);
    const d = 1 - ES * sn * sn;
    s += GL.w[i] / (d * Math.sqrt(d));
  }
  return WGS84.a * ONE_ES * h * s;
}

/** φ with meridianArc(φ) = m (Newton). */
function invMeridianArc(m: number): number {
  let phi = m / (WGS84.a * ONE_ES);
  for (let i = 0; i < 50; i++) {
    const sn = Math.sin(phi);
    const d = 1 - ES * sn * sn;
    const step = (meridianArc(phi) - m) / ((WGS84.a * ONE_ES) / (d * Math.sqrt(d)));
    phi -= step;
    if (Math.abs(step) < 1e-16) break;
  }
  return phi;
}

/** u − sin u without cancellation for small u (series below 1). */
function uMinusSin(u: number): number {
  if (u >= 1) return u - Math.sin(u);
  const u2 = u * u;
  let term = (u * u2) / 6;
  let sum = 0;
  for (let k = 1; k < 30 && term !== 0; k++) {
    sum += term;
    term *= -u2 / ((2 * k + 2) * (2 * k + 3));
    if (Math.abs(term) < 1e-18 * Math.abs(sum)) break;
  }
  return sum;
}

/** qp − q(φ) for φ ≥ 0 without cancellation near the pole (Lambert azimuthal, polar aspect). */
function qFromPole(phi: number): number {
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const t = (c * c) / (1 + s); // 1 − sin φ
  // (1 − e²)[1/(1 − e²) − s/(1 − e²s²)] = t(1 + e²s)/(1 − e²s²);  atanh(e) − atanh(es) = atanh(e t/(1 − e²s))
  return (t * (1 + ES * s)) / (1 - ES * s * s) + (ONE_ES * Math.atanh((E * t) / (1 - ES * s))) / E;
}

/** Robinson: PROJ's table (robin.cpp), cubic in the degrees past each 5° node. */
const ROBIN_X: [number, number, number, number][] = [
  [1.0, 2.2199e-17, -7.15515e-5, 3.1103e-6],
  [0.9986, -0.000482243, -2.4897e-5, -1.3309e-6],
  [0.9954, -0.00083103, -4.48605e-5, -9.86701e-7],
  [0.99, -0.00135364, -5.9661e-5, 3.6777e-6],
  [0.9822, -0.00167442, -4.49547e-6, -5.72411e-6],
  [0.973, -0.00214868, -9.03571e-5, 1.8736e-8],
  [0.96, -0.00305085, -9.00761e-5, 1.64917e-6],
  [0.9427, -0.00382792, -6.53386e-5, -2.6154e-6],
  [0.9216, -0.00467746, -0.00010457, 4.81243e-6],
  [0.8962, -0.00536223, -3.23831e-5, -5.43432e-6],
  [0.8679, -0.00609363, -0.000113898, 3.32484e-6],
  [0.835, -0.00698325, -6.40253e-5, 9.34959e-7],
  [0.7986, -0.00755338, -5.00009e-5, 9.35324e-7],
  [0.7597, -0.00798324, -3.5971e-5, -2.27626e-6],
  [0.7186, -0.00851367, -7.01149e-5, -8.6303e-6],
  [0.6732, -0.00986209, -0.000199569, 1.91974e-5],
  [0.6213, -0.010418, 8.83923e-5, 6.24051e-6],
  [0.5722, -0.00906601, 0.000182, 6.24051e-6],
  [0.5322, -0.00677797, 0.000275608, 6.24051e-6],
];
const ROBIN_Y: [number, number, number, number][] = [
  [-5.20417e-18, 0.0124, 1.21431e-18, -8.45284e-11],
  [0.062, 0.0124, -1.26793e-9, 4.22642e-10],
  [0.124, 0.0124, 5.07171e-9, -1.60604e-9],
  [0.186, 0.0123999, -1.90189e-8, 6.00152e-9],
  [0.248, 0.0124002, 7.10039e-8, -2.24e-8],
  [0.31, 0.0123992, -2.64997e-7, 8.35986e-8],
  [0.372, 0.0124029, 9.88983e-7, -3.11994e-7],
  [0.434, 0.0123893, -3.69093e-6, -4.35621e-7],
  [0.4958, 0.0123198, -1.02252e-5, -3.45523e-7],
  [0.5571, 0.0121916, -1.54081e-5, -5.82288e-7],
  [0.6176, 0.0119938, -2.41424e-5, -5.25327e-7],
  [0.6769, 0.011713, -3.20223e-5, -5.16405e-7],
  [0.7346, 0.0113541, -3.97684e-5, -6.09052e-7],
  [0.7903, 0.0109107, -4.89042e-5, -1.04739e-6],
  [0.8435, 0.0103431, -6.4615e-5, -1.40374e-9],
  [0.8936, 0.00969686, -6.4636e-5, -8.547e-6],
  [0.9394, 0.00840947, -0.000192841, -4.2106e-6],
  [0.9761, 0.00616527, -0.000256, -4.2106e-6],
  [1.0, 0.00328947, -0.000319159, -4.2106e-6],
];
// PROJ stores the table as C `float`s (struct COEFS { float c0, c1, c2, c3; }): rounded the same way here,
// so the values agree with PROJ to the last bits (the rounding moves points by up to 3e-8 of the map).
for (const t of [ROBIN_X, ROBIN_Y]) for (const c of t) for (let i = 0; i < 4; i++) c[i] = Math.fround(c[i]);
const ROBIN_FXC = 0.8487;
const ROBIN_FYC = 1.3523;
const ROBIN_C1 = 11.45915590261646417544; // 180 / (5π)
const ROBIN_RC1 = 0.08726646259971647884; // 5° in radians
const ROBIN_NODES = 18;
const cubic = (c: [number, number, number, number], z: number) => c[0] + z * (c[1] + z * (c[2] + z * c[3]));
const dcubic = (c: [number, number, number, number], z: number) => c[1] + z * (2 * c[2] + z * 3 * c[3]);

const asNumbers = (p: number | readonly number[] | undefined): number[] => (p === undefined ? [] : typeof p === 'number' ? [p] : [...p]);

const fmtDeg = (v: number) => String(Number(v.toPrecision(12)));

/**
 * Fills in the defaults of a projection for a frame's extent (degrees) and checks the parameters.
 * Messages in Chinese, like the rest of the diagram compiler.
 */
export function projectionDef(spec: ProjectionSpec, lon?: readonly [number, number], lat?: readonly [number, number]): ProjectionDef {
  const names: ProjectionName[] = ['equirectangular', 'robinson', 'mollweide', 'albers', 'laea'];
  if (!spec || !names.includes(spec.name)) throw new GeoError(`projection.name 应是 ${names.join('、')} 之一`);
  const num = (v: unknown, what: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new GeoError(`projection.${what} 应是度数（数字）`);
    return v;
  };
  const lon0 = spec.lon0 !== undefined ? num(spec.lon0, 'lon0') : lon ? (lon[0] + lon[1]) / 2 : 0;
  const lat0 = spec.lat0 !== undefined ? num(spec.lat0, 'lat0') : spec.name === 'laea' && lat ? (lat[0] + lat[1]) / 2 : 0;
  if (Math.abs(lat0) > 90) throw new GeoError('projection.lat0 要在 −90 到 90 之间');
  let parallels = asNumbers(spec.parallels).map((v, i) => num(v, `parallels[${i}]`));
  if (parallels.some((p) => Math.abs(p) > 90)) throw new GeoError('projection.parallels 要在 −90 到 90 之间');
  switch (spec.name) {
    case 'albers': {
      if (!parallels.length) {
        if (!lat) throw new GeoError('albers 需要 parallels（两条标准纬线）');
        const d = (lat[1] - lat[0]) / 6;
        parallels = [lat[0] + d, lat[1] - d];
      }
      if (parallels.length !== 2) throw new GeoError('albers 的 parallels 写两条标准纬线，例如 [29.5, 45.5]');
      if (Math.abs(parallels[0] + parallels[1]) < 1e-9) throw new GeoError('albers 的两条标准纬线不能关于赤道对称（圆锥退化）');
      if (parallels.some((p) => Math.abs(p) > 90 - 1e-9)) throw new GeoError('albers 的标准纬线不能是极点');
      break;
    }
    case 'equirectangular':
      if (parallels.length > 1) throw new GeoError('equirectangular 只有一条标准纬线（parallels: 纬度）');
      if (!parallels.length) parallels = [0];
      if (Math.abs(parallels[0]) >= 90) throw new GeoError('equirectangular 的标准纬线不能是极点');
      break;
    default:
      if (parallels.length) throw new GeoError(`${spec.name} 没有标准纬线，不要写 parallels`);
  }
  return { name: spec.name, lon0, lat0, parallels };
}

export function makeProjection(input: ProjectionSpec | ProjectionDef): Projection {
  const def = projectionDef(input);
  const a = WGS84.a;
  const lam0 = def.lon0 * D2R;
  const phi0 = def.lat0 * D2R;
  let forwardRel: Projection['forwardRel'];
  let inverseRel: (x: number, y: number) => [number, number];
  let proj: string;
  let equalArea: Projection['equalArea'] = false;
  const tail = `+lon_0=${fmtDeg(def.lon0)} +ellps=WGS84`;
  switch (def.name) {
    case 'equirectangular': {
      // PROJ ≥ 9 on the ellipsoid: x = λ ν(φts) cos φts, y = M(φ) − M(φ0) (meridian arc)
      const pts = def.parallels[0] * D2R;
      const rc = Math.cos(pts) / Math.sqrt(1 - ES * Math.sin(pts) ** 2);
      const m0 = meridianArc(phi0);
      proj = `+proj=eqc +lat_ts=${fmtDeg(def.parallels[0])} +lat_0=${fmtDeg(def.lat0)} ${tail}`;
      forwardRel = (l, p) => (Math.abs(p) > HALFPI + 1e-12 ? [NaN, NaN] : [a * rc * l, meridianArc(p) - m0]);
      inverseRel = (x, y) => [x / (a * rc), invMeridianArc(y + m0)];
      break;
    }
    case 'robinson': {
      proj = `+proj=robin ${tail}`;
      forwardRel = (l, p) => {
        let dphi = Math.abs(p);
        if (Number.isNaN(p) || dphi > HALFPI + 1e-12) return [NaN, NaN];
        let i = Math.round(Math.floor(dphi * ROBIN_C1 + 1e-15));
        if (i >= ROBIN_NODES) i = ROBIN_NODES;
        dphi = R2D * (dphi - ROBIN_RC1 * i);
        const y = cubic(ROBIN_Y[i], dphi) * ROBIN_FYC * a;
        return [cubic(ROBIN_X[i], dphi) * ROBIN_FXC * l * a, p < 0 ? -y : y];
      };
      inverseRel = (x, y) => {
        const lam = x / a / ROBIN_FXC;
        const t = Math.abs(y / a / ROBIN_FYC);
        if (t >= 1) {
          if (t > 1 + 1e-12) return [NaN, NaN];
          return [lam / ROBIN_X[ROBIN_NODES][0], y < 0 ? -HALFPI : HALFPI];
        }
        let i = Math.min(ROBIN_NODES - 1, Math.floor(t * ROBIN_NODES));
        for (;;) {
          if (ROBIN_Y[i][0] > t) i--;
          else if (ROBIN_Y[i + 1][0] <= t) i++;
          else break;
        }
        const T = ROBIN_Y[i];
        let z = (5 * (t - T[0])) / (ROBIN_Y[i + 1][0] - T[0]);
        for (let k = 0; k < 60; k++) {
          const d = (cubic(T, z) - t) / dcubic(T, z);
          z -= d;
          if (Math.abs(d) < 1e-15) break;
        }
        // the table's segments do not quite meet (up to 5e-8 of the height): a y in such a gap has no
        // preimage; take the node, with the segment the forward uses there
        if (z >= 5) {
          i++;
          z = 0;
        } else if (z < 0) z = 0;
        const phi = (5 * i + z) * D2R;
        return [lam / cubic(ROBIN_X[i], z), y < 0 ? -phi : phi];
      };
      break;
    }
    case 'mollweide': {
      proj = `+proj=moll ${tail}`;
      equalArea = 'sphere';
      const cx = (2 * Math.SQRT2) / Math.PI;
      const cy = Math.SQRT2;
      forwardRel = (l, p) => {
        if (Number.isNaN(p) || Math.abs(p) > HALFPI + 1e-12) return [NaN, NaN];
        // 2θ + sin 2θ = π sin φ. With u = π − 2|θ|: u − sin u = π(1 − sin|φ|) = π cos²φ / (1 + sin|φ|), solved
        // for u in [0, π] by safeguarded Newton; u − sin u by its series for small u. Near the poles this keeps
        // full precision (PROJ's iteration, stopped at 1e-7 and snapped to the pole after 30 steps, does not).
        const sp = Math.sin(Math.abs(p));
        const cp = Math.cos(p);
        const r = (Math.PI * cp * cp) / (1 + sp);
        let u: number;
        // within 1e-15 rad of a pole (fl(π/2) is 6e-17 short of it): the pole (cube-root conditioning would turn
        // that input rounding into 3e-4 m)
        if (Math.abs(cp) < 1e-15) u = 0;
        else {
          let lo = 0;
          let hi = Math.PI;
          u = Math.min(Math.PI, Math.cbrt(6 * r));
          for (let i = 0; i < 200; i++) {
            const g = uMinusSin(u) - r;
            if (g > 0) hi = u;
            else lo = u;
            const sh = Math.sin(u / 2);
            const d = 2 * sh * sh;
            let next = d > 0 ? u - g / d : NaN;
            if (!(next > lo && next < hi)) next = (lo + hi) / 2;
            const done = Math.abs(next - u) <= 4e-16 * u || hi - lo <= 4e-16 * hi;
            u = next;
            if (done) break;
          }
        }
        // θ = (π − u)/2 (sign of φ): cos θ = sin(u/2), sin θ = cos(u/2)
        const ct = Math.sin(u / 2);
        const st = Math.cos(u / 2) * (p < 0 ? -1 : 1);
        return [a * cx * l * ct, a * cy * st];
      };
      inverseRel = (x, y) => {
        // sin θ = y/(a√2); with u = π − 2|θ|: sin(u/2) = cos θ from (1 − |s|)(1 + |s|) (exact for a double s),
        // 1 − sin|φ| = (u − sin u)/π: no asin of numbers near 1, so the poles keep their precision
        const s = y / a / cy;
        const as = Math.abs(s);
        if (as > 1 + 1e-12) return [NaN, NaN];
        const h = Math.sqrt(Math.max(0, (1 - as) * (1 + as)));
        const u = 2 * Math.atan2(h, Math.min(1, as));
        const d = uMinusSin(u) / Math.PI;
        const phi = Math.atan2(1 - d, Math.sqrt(Math.max(0, d * (2 - d))));
        return [h > 0 ? x / a / (cx * h) : 0, s < 0 ? -phi : phi];
      };
      break;
    }
    case 'albers': {
      const [p1, p2] = def.parallels.map((v) => v * D2R);
      proj = `+proj=aea +lat_1=${fmtDeg(def.parallels[0])} +lat_2=${fmtDeg(def.parallels[1])} +lat_0=${fmtDeg(def.lat0)} ${tail}`;
      equalArea = 'ellipsoid';
      const msfn = (s: number, c: number) => c / Math.sqrt(1 - ES * s * s);
      const m1 = msfn(Math.sin(p1), Math.cos(p1));
      const q1 = qsfn(Math.sin(p1));
      let n = Math.sin(p1);
      if (Math.abs(p1 - p2) >= 1e-10) {
        const m2 = msfn(Math.sin(p2), Math.cos(p2));
        const q2 = qsfn(Math.sin(p2));
        n = (m1 * m1 - m2 * m2) / (q2 - q1);
      }
      const c = m1 * m1 + n * q1;
      const dd = 1 / n;
      const rho0 = dd * Math.sqrt(c - n * qsfn(Math.sin(phi0)));
      forwardRel = (l, p) => {
        const r = c - n * qsfn(Math.sin(p));
        if (!(r >= 0)) return [NaN, NaN];
        const rho = dd * Math.sqrt(r);
        const th = l * n;
        return [a * rho * Math.sin(th), a * (rho0 - rho * Math.cos(th))];
      };
      inverseRel = (x, y) => {
        let X = x / a;
        let Y = rho0 - y / a;
        let rho = Math.hypot(X, Y);
        if (rho === 0) return [0, n > 0 ? HALFPI : -HALFPI];
        if (n < 0) {
          rho = -rho;
          X = -X;
          Y = -Y;
        }
        const q = (c - (rho * rho) / (dd * dd)) / n;
        return [Math.atan2(X, Y) / n, invQ(q)];
      };
      break;
    }
    case 'laea': {
      proj = `+proj=laea +lat_0=${fmtDeg(def.lat0)} ${tail}`;
      equalArea = 'ellipsoid';
      const t = Math.abs(phi0);
      const mode = Math.abs(t - HALFPI) < 1e-10 ? (phi0 < 0 ? 'S' : 'N') : t < 1e-10 ? 'EQ' : 'OB';
      const rq = Math.sqrt(0.5 * QP);
      let dd = 1;
      let xmf = 1;
      let ymf = 1;
      let sinb1 = 0;
      let cosb1 = 1;
      if (mode === 'EQ') {
        dd = 1 / rq;
        xmf = 1;
        ymf = 0.5 * QP;
      } else if (mode === 'OB') {
        const sinphi = Math.sin(phi0);
        sinb1 = qsfn(sinphi) / QP;
        cosb1 = Math.sqrt(1 - sinb1 * sinb1);
        dd = Math.cos(phi0) / (Math.sqrt(1 - ES * sinphi * sinphi) * rq * cosb1);
        ymf = rq / dd;
        xmf = rq * dd;
      }
      forwardRel = (l, p) => {
        const coslam = Math.cos(l);
        const sinlam = Math.sin(l);
        if (mode === 'N' || mode === 'S') {
          // qp ∓ q(φ), worked out without cancellation near the pole (PROJ subtracts: ~1e-6 m off there)
          const q = mode === 'N' ? (p >= 0 ? qFromPole(p) : QP + qsfn(Math.sin(-p))) : p <= 0 ? qFromPole(-p) : QP + qsfn(Math.sin(p));
          const b = mode === 'N' ? HALFPI + p : p - HALFPI;
          if (Math.abs(b) < 1e-10) return [NaN, NaN];
          const r = Math.sqrt(q);
          return [a * r * sinlam, a * coslam * (mode === 'S' ? r : -r)];
        }
        const q = qsfn(Math.sin(p));
        const sinb = q / QP;
        // cos β = √((qp − |q|)(qp + |q|))/qp, without the cancellation of 1 − sin²β near the poles
        const cosb = Math.sqrt(qFromPole(Math.abs(p)) * (QP + Math.abs(q))) / QP;
        const b0 = mode === 'OB' ? 1 + sinb1 * sinb + cosb1 * cosb * coslam : 1 + cosb * coslam;
        if (Math.abs(b0) < 1e-10) return [NaN, NaN];
        const b = Math.sqrt(2 / b0);
        const y = mode === 'OB' ? ymf * b * (cosb1 * sinb - sinb1 * cosb * coslam) : b * sinb * ymf;
        return [a * xmf * b * cosb * sinlam, a * y];
      };
      inverseRel = (x0, y0) => {
        let x = x0 / a;
        let y = y0 / a;
        let ab: number;
        if (mode === 'N' || mode === 'S') {
          if (mode === 'N') y = -y;
          const q = x * x + y * y;
          if (q === 0) return [0, phi0];
          ab = mode === 'N' ? 1 - q / QP : q / QP - 1;
          if (Math.abs(ab) > 1 + 1e-12) return [NaN, NaN];
          return [Math.atan2(x, y), invQ(Math.max(-1, Math.min(1, ab)) * QP)];
        }
        x /= dd;
        y *= dd;
        const rho = Math.hypot(x, y);
        if (rho < 1e-15) return [0, phi0];
        const arg = (0.5 * rho) / rq;
        if (arg > 1 + 1e-12) return [NaN, NaN];
        const ce = 2 * Math.asin(Math.min(1, arg));
        const cCe = Math.cos(ce);
        const sCe = Math.sin(ce);
        x *= sCe;
        let yy: number;
        if (mode === 'OB') {
          ab = cCe * sinb1 + (y * sCe * cosb1) / rho;
          yy = rho * cosb1 * cCe - y * sinb1 * sCe;
        } else {
          ab = (y * sCe) / rho;
          yy = rho * cCe;
        }
        return [Math.atan2(x, yy), invQ(Math.max(-1, Math.min(1, ab)) * QP)];
      };
      break;
    }
  }
  return {
    def,
    proj: proj!,
    forwardRel: forwardRel!,
    forward: (lon, lat) => forwardRel(wrapLam(lon - lam0), lat),
    inverse: (x, y) => {
      const [l, p] = inverseRel(x, y);
      return [l + lam0, p];
    },
    equalArea,
  };
}

/** Degrees in, metres out: a projection given by its spec (for tests and one-off conversions). */
export function project(spec: ProjectionSpec, lonDeg: number, latDeg: number): [number, number] {
  return makeProjection(spec).forward(lonDeg * D2R, latDeg * D2R);
}

/**
 * Whether a projection keeps areas (for the choropleth check). 'ellipsoid': true areas on WGS84
 * (albers, laea); 'sphere': areas on the sphere of radius a with latitude taken as spherical (mollweide,
 * as PROJ defines it: area ratios between the equator and the poles are off by up to 1.3 % for the
 * ellipsoid); false: not equal-area.
 */
export function projectionEqualArea(spec: ProjectionSpec): 'ellipsoid' | 'sphere' | false {
  return spec.name === 'albers' || spec.name === 'laea' ? 'ellipsoid' : spec.name === 'mollweide' ? 'sphere' : false;
}

const NAMES: Record<ProjectionName, string> = {
  equirectangular: 'Equirectangular projection',
  robinson: 'Robinson projection',
  mollweide: 'Mollweide equal-area projection',
  albers: 'Albers equal-area conic projection',
  laea: 'Lambert azimuthal equal-area projection',
};

/** A latitude or longitude as text: 25°N, 96°W, 0°. */
export function degText(v: number, axis: 'lat' | 'lon'): string {
  const s = String(Number(Math.abs(v).toPrecision(8)));
  if (v === 0 || (axis === 'lon' && Math.abs(v) === 180)) return `${s}°`;
  return `${s}°${axis === 'lat' ? (v > 0 ? 'N' : 'S') : v > 0 ? 'E' : 'W'}`;
}

/** Caption text naming the projection and its parameters (the map check asks for it). */
export function describeProjection(def: ProjectionDef): string {
  const parts: string[] = [];
  if (def.name === 'albers') parts.push(`standard parallels ${degText(def.parallels[0], 'lat')} and ${degText(def.parallels[1], 'lat')}`);
  if (def.name === 'equirectangular' && def.parallels[0] !== 0) parts.push(`standard parallel ${degText(def.parallels[0], 'lat')}`);
  if (def.name === 'laea') parts.push(`centre ${degText(def.lat0, 'lat')}, ${degText(wrapDeg(def.lon0), 'lon')}`);
  else parts.push(`central meridian ${degText(wrapDeg(def.lon0), 'lon')}`);
  parts.push(def.name === 'robinson' || def.name === 'mollweide' ? 'sphere R = 6378137 m' : 'WGS84 ellipsoid');
  return `${NAMES[def.name]} (${parts.join('; ')})`;
}

const wrapDeg = (v: number) => {
  const w = v - 360 * Math.floor((v + 180) / 360);
  return w === -180 && v > 0 ? 180 : w;
};

// ---- the map's placement on the page -------------------------------------------------------

/**
 * What a map frame knows: the projection, the extent (degrees, lon in [w, e] absolute, e − w ≤ 360) and
 * the affine map from projected metres to the page (mm, y down).
 */
export interface MapPlacement {
  projection: Projection;
  lon: [number, number];
  lat: [number, number];
  /** Bounds of the projected extent (metres). */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  /** Page mm per projected metre. */
  k: number;
  /** Page position of the projected point (bounds.x0, bounds.y1): the top left of the map's box. */
  left: number;
  top: number;
}

/** Projected metres → page mm. */
export const placeXY = (m: MapPlacement, X: number, Y: number): [number, number] => [m.left + (X - m.bounds.x0) * m.k, m.top + (m.bounds.y1 - Y) * m.k];

/** (λ' = lon − lon0 in degrees, already in [−180, 180]; lat degrees) → page mm. */
export const pageRel = (m: MapPlacement, lamRel: number, lat: number): [number, number] => {
  const [X, Y] = m.projection.forwardRel(lamRel * D2R, lat * D2R);
  return placeXY(m, X, Y);
};

/** The extent in λ' (degrees relative to lon0). */
export const relExtent = (m: { projection: Projection; lon: [number, number] }): [number, number] => [m.lon[0] - m.projection.def.lon0, m.lon[1] - m.projection.def.lon0];

/**
 * The bounding box (metres) of the projected extent: the extremes of x and y lie on the edges of the
 * lon/lat rectangle (a projection is open inside it), found by dense sampling then golden-section
 * refinement to ~1e-12 of the size.
 */
export function projectedBounds(proj: Projection, lon: readonly [number, number], lat: readonly [number, number]): { x0: number; y0: number; x1: number; y1: number } {
  const [w, e] = [lon[0] - proj.def.lon0, lon[1] - proj.def.lon0];
  const [s, n] = lat;
  const edges: ((t: number) => [number, number])[] = [
    (t) => [w + (e - w) * t, s],
    (t) => [w + (e - w) * t, n],
    (t) => [w, s + (n - s) * t],
    (t) => [e, s + (n - s) * t],
  ];
  const out = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const N = 720;
  for (const edge of edges) {
    const at = (t: number) => {
      const [l, p] = edge(t);
      return proj.forwardRel(l * D2R, p * D2R);
    };
    for (const [c, sign] of [[0, 1], [0, -1], [1, 1], [1, -1]] as const) {
      // extreme of coordinate c (sign −1: minimum) along this edge
      const g = (t: number) => sign * at(t)[c];
      let best = 0;
      let bv = -Infinity;
      const vals: number[] = [];
      for (let i = 0; i <= N; i++) {
        const v = g(i / N);
        vals.push(v);
        if (v > bv) {
          bv = v;
          best = i;
        }
      }
      if (!Number.isFinite(bv)) continue;
      let lo = Math.max(0, best - 1) / N;
      let hi = Math.min(N, best + 1) / N;
      const gr = (Math.sqrt(5) - 1) / 2;
      let x1 = hi - gr * (hi - lo);
      let x2 = lo + gr * (hi - lo);
      let f1 = g(x1);
      let f2 = g(x2);
      for (let i = 0; i < 80 && hi - lo > 1e-15; i++) {
        if (f1 < f2) {
          lo = x1;
          x1 = x2;
          f1 = f2;
          x2 = lo + gr * (hi - lo);
          f2 = g(x2);
        } else {
          hi = x2;
          x2 = x1;
          f2 = f1;
          x1 = hi - gr * (hi - lo);
          f1 = g(x1);
        }
      }
      const v = Math.max(bv, f1, f2, g(0), g(1));
      if (c === 0) {
        if (sign > 0) out.x1 = Math.max(out.x1, v);
        else out.x0 = Math.min(out.x0, -v);
      } else if (sign > 0) out.y1 = Math.max(out.y1, v);
      else out.y0 = Math.min(out.y0, -v);
    }
  }
  if (![out.x0, out.y0, out.x1, out.y1].every(Number.isFinite) || !(out.x1 > out.x0) || !(out.y1 > out.y0)) throw new GeoError('这个经纬度范围在投影里没有有限的范围（例如包含了方位投影中心的对跖点）');
  return out;
}

/** Checks a map extent (degrees) against its projection; returns the filled-in projection. */
export function mapProjection(spec: ProjectionSpec, lon: readonly [number, number], lat: readonly [number, number]): Projection {
  if (!Array.isArray(lon) || lon.length !== 2 || !lon.every((v) => Number.isFinite(v))) throw new GeoError('lon 应写成 [西, 东]（度）');
  if (!Array.isArray(lat) || lat.length !== 2 || !lat.every((v) => Number.isFinite(v))) throw new GeoError('lat 应写成 [南, 北]（度）');
  if (!(lon[1] > lon[0])) throw new GeoError('lon 要从西到东（东边的数大，跨过 180° 时写 [170, 190] 这样）');
  if (lon[1] - lon[0] > 360 + 1e-9) throw new GeoError('lon 的范围不能超过 360°');
  if (!(lat[1] > lat[0]) || lat[0] < -90 || lat[1] > 90) throw new GeoError('lat 要从南到北，在 −90 到 90 之间');
  const proj = makeProjection(projectionDef(spec, lon, lat));
  const [w, e] = relExtent({ projection: proj, lon: [lon[0], lon[1]] });
  if (w < -180 - 1e-9 || e > 180 + 1e-9) throw new GeoError(`lon 范围离中央经线 ${fmtDeg(proj.def.lon0)}° 超过了 180°：中央经线放在范围中间，或不写 lon0`);
  if (proj.def.name === 'laea') {
    // the antipode of the centre is a circle on the page: keep it out of the extent
    const alat = -proj.def.lat0;
    if (alat >= lat[0] && alat <= lat[1] && (w <= -180 + 1e-9 || e >= 180 - 1e-9 || Math.abs(proj.def.lat0) > 90 - 1e-9)) throw new GeoError('laea 的范围不能包含中心的对跖点');
  }
  return proj;
}

// ---- sources: GeoJSON, TopoJSON, Natural Earth --------------------------------------------

export type LonLat = [number, number];

/** A feature reduced to what is drawn: polygons (rings in lon/lat degrees) and lines. */
export interface GeoFeature {
  id?: string;
  properties: Record<string, unknown>;
  /** Each polygon: exterior ring, then holes. Rings without the closing repeat. */
  polygons: LonLat[][][];
  lines: LonLat[][];
}

export interface GeoSource {
  features: GeoFeature[];
  /** Winding of exterior rings in (lon, lat) with y up: 'cw' (d3, world-atlas) or 'ccw' (RFC 7946). */
  winding: 'cw' | 'ccw' | null;
  /** Where it came from (for messages and credits). */
  name: string;
  /** Credit line when the source asks for one. */
  credit?: string;
}

const signedArea = (r: LonLat[]) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [x0, y0] = r[i];
    const [x1, y1] = r[(i + 1) % r.length];
    s += x0 * y1 - x1 * y0;
  }
  return s / 2;
};

/** Net longitude turn of a ring (degrees): 0 for an ordinary ring, ±360 round a pole. */
const lonTurn = (r: LonLat[]) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) s += wrapDelta(r[(i + 1) % r.length][0] - r[i][0]);
  return s;
};

/** A longitude difference taken the short way round, in (−180, 180]. */
function wrapDelta(d: number): number {
  if (d > -180 && d <= 180) return d;
  const r = d - 360 * Math.floor((d + 180) / 360);
  return r === -180 ? 180 : r;
}

function ringOf(raw: unknown, where: string): LonLat[] {
  if (!Array.isArray(raw)) throw new GeoError(`${where} 应是坐标数组`);
  const out: LonLat[] = [];
  for (const [i, p] of raw.entries()) {
    if (!Array.isArray(p) || p.length < 2 || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))
      throw new GeoError(`${where}[${i}] 应是 [经度, 纬度]`);
    if (Math.abs(p[1]) > 90) throw new GeoError(`${where}[${i}]：纬度 ${p[1]} 超出 ±90（坐标应是 [经度, 纬度]，不是投影后的米）`);
    out.push([p[0], p[1]]);
  }
  return out;
}

const openRing = (r: LonLat[]) => (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);

function addGeometry(g: unknown, f: GeoFeature, where: string) {
  if (g === null || g === undefined) return;
  const geom = g as { type?: string; coordinates?: unknown; geometries?: unknown[] };
  const polygon = (rings: unknown, w: string) => {
    if (!Array.isArray(rings)) throw new GeoError(`${w} 应是环的数组`);
    const p = rings.map((r, i) => openRing(ringOf(r, `${w}[${i}]`))).filter((r) => r.length >= 3);
    if (p.length) f.polygons.push(p);
  };
  switch (geom.type) {
    case 'Polygon':
      polygon(geom.coordinates, `${where}.coordinates`);
      break;
    case 'MultiPolygon':
      if (!Array.isArray(geom.coordinates)) throw new GeoError(`${where}.coordinates 应是数组`);
      geom.coordinates.forEach((p, i) => polygon(p, `${where}.coordinates[${i}]`));
      break;
    case 'LineString':
      f.lines.push(ringOf(geom.coordinates, `${where}.coordinates`));
      break;
    case 'MultiLineString':
      if (!Array.isArray(geom.coordinates)) throw new GeoError(`${where}.coordinates 应是数组`);
      geom.coordinates.forEach((l, i) => f.lines.push(ringOf(l, `${where}.coordinates[${i}]`)));
      break;
    case 'GeometryCollection':
      (geom.geometries ?? []).forEach((x, i) => addGeometry(x, f, `${where}.geometries[${i}]`));
      break;
    case 'Point':
    case 'MultiPoint':
      break; // points are drawn with points objects
    default:
      throw new GeoError(`${where}：不认识的几何类型 ${String(geom.type)}`);
  }
}

const detectWinding = (features: GeoFeature[]): 'cw' | 'ccw' | null => {
  let cw = 0;
  let ccw = 0;
  for (const f of features)
    for (const p of f.polygons) {
      const r = p[0];
      if (Math.abs(lonTurn(r)) > 180) continue;
      const a = signedArea(unwrapRing(r));
      if (a < 0) cw += -a;
      else ccw += a;
    }
  return cw === 0 && ccw === 0 ? null : cw >= ccw ? 'cw' : 'ccw';
};

/** Reads GeoJSON (a FeatureCollection, a Feature or a bare geometry), as parsed JSON. */
export function readGeoJSON(json: unknown, name = 'GeoJSON'): GeoSource {
  const j = json as { type?: string; features?: unknown[]; geometry?: unknown; properties?: unknown; id?: unknown };
  if (!j || typeof j !== 'object') throw new GeoError(`${name}：不是 GeoJSON 对象`);
  if (j.type === 'Topology') return readTopoJSON(json, undefined, name);
  const features: GeoFeature[] = [];
  const one = (x: unknown, where: string) => {
    const ft = x as { type?: string; geometry?: unknown; properties?: Record<string, unknown> | null; id?: string | number };
    if (!ft || ft.type !== 'Feature') throw new GeoError(`${where} 应是 Feature`);
    const f: GeoFeature = { properties: { ...(ft.properties ?? {}) }, polygons: [], lines: [] };
    if (ft.id !== undefined) f.id = String(ft.id);
    addGeometry(ft.geometry, f, `${where}.geometry`);
    features.push(f);
  };
  if (j.type === 'FeatureCollection') {
    if (!Array.isArray(j.features)) throw new GeoError(`${name}.features 应是数组`);
    j.features.forEach((x, i) => one(x, `${name}.features[${i}]`));
  } else if (j.type === 'Feature') one(j, name);
  else {
    const f: GeoFeature = { properties: {}, polygons: [], lines: [] };
    addGeometry(j, f, name);
    features.push(f);
  }
  return { features, winding: detectWinding(features), name };
}

/** Reads one object of a TopoJSON topology (default: the first) as features. */
export function readTopoJSON(json: unknown, object?: string, name = 'TopoJSON'): GeoSource {
  const t = json as Topology;
  if (!t || t.type !== 'Topology' || !t.objects) throw new GeoError(`${name}：不是 TopoJSON（type: 'Topology'）`);
  const key = object ?? Object.keys(t.objects)[0];
  const obj = t.objects[key];
  if (!obj) throw new GeoError(`${name} 里没有对象 ${key}（有：${Object.keys(t.objects).join('、')}）`);
  const fc = topoFeature(t, obj) as unknown;
  return { ...readGeoJSON(fc, `${name}.${key}`), name: `${name}.${key}` };
}

/** Lines of a TopoJSON object's arcs: all of them, or those `filter` keeps (TopoJSON mesh). */
export function topoLines(json: unknown, object: string, filter?: (a: unknown, b: unknown) => boolean, name = 'TopoJSON'): GeoSource {
  const t = json as Topology;
  const obj = t?.objects?.[object] as TopoCollection | undefined;
  if (!obj) throw new GeoError(`${name} 里没有对象 ${object}`);
  const m = (filter ? topoMesh(t, obj, filter as never) : topoMesh(t, obj)) as { coordinates: number[][][] };
  const f: GeoFeature = { properties: {}, polygons: [], lines: m.coordinates.map((l, i) => ringOf(l, `${name}.${object}[${i}]`)) };
  return { features: [f], winding: null, name: `${name}.${object}` };
}

// Natural Earth through world-atlas 2.0.2 (Natural Earth 4.1.0, quantized to 1e5 steps: 0.0036° in
// longitude, ≤ 0.0017° in latitude; at the nominal scales that is ≤ 0.004 mm on the page).
export type NaturalEarthScale = '110m' | '50m';
export type NaturalEarthLayer = 'countries' | 'land' | 'coastline' | 'borders';
const NE_CREDIT = 'Made with Natural Earth (public domain), via world-atlas';

const neTopo = new Map<NaturalEarthScale, Topology>();
const neLoading = new Map<NaturalEarthScale, Promise<void>>();
let isoTable: Record<string, [string, string]> | null = null;

/** Loads a Natural Earth scale (once); afterwards naturalEarth() can read it synchronously. */
export function loadNaturalEarth(scale: NaturalEarthScale = '110m'): Promise<void> {
  if (neTopo.has(scale) && isoTable) return Promise.resolve();
  let p = neLoading.get(scale);
  if (!p) {
    p = (async () => {
      // plain JSON imports (no ?raw): the dependency optimiser of a project that installs reelgraph bundles these too
      const [topo, iso] = await Promise.all([
        scale === '50m' ? import('./geodata/countries-50m.json') : import('./geodata/countries-110m.json'),
        import('./geodata/iso3166.json'),
      ]);
      neTopo.set(scale, (topo.default ?? topo) as unknown as Topology);
      isoTable ??= ((iso.default ?? iso) as unknown as { codes: Record<string, [string, string]> }).codes;
    })();
    neLoading.set(scale, p);
  }
  return p;
}

export const naturalEarthReady = (scale: NaturalEarthScale = '110m') => neTopo.has(scale) && !!isoTable;

/** For tests and the server: hands over an already parsed topology (no dynamic import). */
export function setNaturalEarth(scale: NaturalEarthScale, topology: unknown, iso: { codes: Record<string, [string, string]> }) {
  for (const k of [...neCache.keys()]) if (k.endsWith(`:${scale}`)) neCache.delete(k);
  neTopo.set(scale, topology as Topology);
  isoTable = iso.codes;
}

/**
 * 'natural-earth:countries' (or land, coastline, borders), optionally ':50m' (default 110m) → its scale and layer.
 * null when the name is not a Natural Earth source.
 */
export function parseNaturalEarthName(name: string): { layer: NaturalEarthLayer; scale: NaturalEarthScale } | null {
  const m = /^natural-earth:(countries|land|coastline|borders)(?::(110m|50m))?$/.exec(name);
  return m ? { layer: m[1] as NaturalEarthLayer, scale: (m[2] as NaturalEarthScale) ?? '110m' } : null;
}

/**
 * A Natural Earth layer (loadNaturalEarth first). countries: one feature per country with
 * properties name, iso_n3, iso_a3, iso_a2 (ISO 3166-1; Kosovo, N. Cyprus and Somaliland have none in
 * world-atlas); land: one feature; coastline: the outline of land (lines); borders: land borders
 * between countries (lines, each drawn once).
 */
const neCache = new Map<string, GeoSource>();

export function naturalEarth(layer: NaturalEarthLayer, scale: NaturalEarthScale = '110m'): GeoSource {
  const t = neTopo.get(scale);
  if (!t || !isoTable) throw new GeoError(`Natural Earth ${scale} 还没有载入（先 await loadNaturalEarth('${scale}')）`);
  const name = `natural-earth:${layer}:${scale}`;
  // decoded once (the result is shared: do not change it)
  const cached = neCache.get(name);
  if (cached) return cached;
  let src: GeoSource;
  if (layer === 'countries') {
    src = readTopoJSON(t, 'countries', name);
    for (const f of src.features) {
      if (f.id !== undefined) {
        f.properties.iso_n3 = f.id;
        const codes = isoTable[f.id];
        if (codes) {
          f.properties.iso_a2 = codes[0];
          f.properties.iso_a3 = codes[1];
        }
      }
    }
  } else if (layer === 'land') src = readTopoJSON(t, 'land', name);
  else if (layer === 'coastline') src = topoLines(t, 'land', undefined, name);
  else src = topoLines(t, 'countries', (a, b) => a !== b, name);
  const out = { ...src, name, credit: NE_CREDIT };
  neCache.set(name, out);
  return out;
}

// ---- choropleth -----------------------------------------------------------------------------

export type FeatureKey = 'iso_a3' | 'iso_a2' | 'iso_n3' | 'name' | 'id' | { property: string };

const keyOf = (f: GeoFeature, by: FeatureKey): string | undefined => {
  const v = by === 'id' ? f.id : typeof by === 'object' ? f.properties[by.property] : f.properties[by];
  return v === undefined || v === null ? undefined : String(v);
};
const norm = (s: string, by: FeatureKey) => (by === 'name' || typeof by === 'object' ? s.trim() : s.trim().toUpperCase());

/**
 * Matches data keys (one per table row) to features. Returns, per feature, the row index or null;
 * keys that match no feature; keys given twice (the later row is not used); features without data.
 * ISO codes compare without case; names and other properties exactly (after trimming).
 */
export function choroplethLookup(
  source: GeoSource,
  keys: readonly string[],
  by: FeatureKey,
): { row: (number | null)[]; unmatched: string[]; duplicates: string[]; missing: string[] } {
  const index = new Map<string, number>();
  const duplicates: string[] = [];
  keys.forEach((k, i) => {
    const n = norm(String(k), by);
    if (index.has(n)) duplicates.push(String(k));
    else index.set(n, i);
  });
  const used = new Set<number>();
  const missing: string[] = [];
  const row = source.features.map((f) => {
    const k = keyOf(f, by);
    const i = k === undefined ? undefined : index.get(norm(k, by));
    if (i === undefined) {
      missing.push(String(f.properties.name ?? k ?? f.id ?? '?'));
      return null;
    }
    used.add(i);
    return i;
  });
  const unmatched = keys.filter((k, i) => !used.has(i) && index.get(norm(String(k), by)) === i);
  return { row, unmatched, duplicates, missing };
}

/** The features whose key is one of `keys` (e.g. ['PER'] by 'iso_a3'), in the order of `keys`. */
export function selectFeatures(source: GeoSource, keys: readonly string[], by: FeatureKey): GeoSource {
  const out: GeoFeature[] = [];
  for (const k of keys) {
    const f = source.features.filter((x) => {
      const v = keyOf(x, by);
      return v !== undefined && norm(v, by) === norm(k, by);
    });
    if (!f.length) throw new GeoError(`${source.name} 里没有 ${typeof by === 'object' ? by.property : by} = ${k} 的要素`);
    out.push(...f);
  }
  return { ...source, features: out };
}

// ---- cutting at the seam (lon0 ± 180°) ----------------------------------------------------

/** A ring in λ' (degrees relative to lon0), unwrapped: consecutive λ' differ by less than 180°. */
function unwrapRing(r: LonLat[], lon0 = 0): LonLat[] {
  const out: LonLat[] = [];
  let u = wrapDeg(r[0][0] - lon0);
  out.push([u, r[0][1]]);
  for (let i = 1; i < r.length; i++) {
    u += wrapDelta(r[i][0] - r[i - 1][0]);
    out.push([u, r[i][1]]);
  }
  return out;
}

/** Sutherland–Hodgman against one half-plane: coordinate c ≥ v (sign 1) or ≤ v (sign −1). */
function clipHalf(poly: LonLat[], c: 0 | 1, v: number, sign: 1 | -1): LonLat[] {
  const out: LonLat[] = [];
  const inside = (p: LonLat) => sign * (p[c] - v) >= 0;
  const cut = (a: LonLat, b: LonLat): LonLat => {
    const t = (v - a[c]) / (b[c] - a[c]);
    const p: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    p[c] = v;
    return p;
  };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[(i + poly.length - 1) % poly.length];
    const b = poly[i];
    if (inside(b)) {
      if (!inside(a)) out.push(cut(a, b));
      out.push(b);
    } else if (inside(a)) out.push(cut(a, b));
  }
  return out;
}

/** A polygon cut to the rectangle [x0, x1] × [y0, y1]. */
function clipRect(poly: LonLat[], x0: number, x1: number, y0: number, y1: number): LonLat[] {
  let p = poly;
  for (const [c, v, s] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]] as const) {
    if (p.length < 3) return [];
    p = clipHalf(p, c, v, s);
  }
  return p.length >= 3 ? p : [];
}

/** Polylines cut to a rectangle (Liang–Barsky), pieces outside dropped. */
function clipLinesRect(lines: LonLat[][], x0: number, x1: number, y0: number, y1: number): LonLat[][] {
  const out: LonLat[][] = [];
  for (const line of lines) {
    let cur: LonLat[] = [];
    const flush = () => {
      if (cur.length > 1) out.push(cur);
      cur = [];
    };
    for (let i = 0; i + 1 < line.length; i++) {
      const [ax, ay] = line[i];
      const [bx, by] = line[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      let t0 = 0;
      let t1 = 1;
      let ok = true;
      for (const [p, q] of [
        [-dx, ax - x0],
        [dx, x1 - ax],
        [-dy, ay - y0],
        [dy, y1 - ay],
      ]) {
        if (p === 0) {
          if (q < 0) ok = false;
        } else {
          const r = q / p;
          if (p < 0) t0 = Math.max(t0, r);
          else t1 = Math.min(t1, r);
        }
      }
      if (!ok || t0 > t1) {
        flush();
        continue;
      }
      const a: LonLat = t0 === 0 ? [ax, ay] : [ax + t0 * dx, ay + t0 * dy];
      const b: LonLat = t1 === 1 ? [bx, by] : [ax + t1 * dx, ay + t1 * dy];
      const last = cur[cur.length - 1];
      if (!last || last[0] !== a[0] || last[1] !== a[1]) {
        flush();
        cur.push(a);
      }
      cur.push(b);
      if (t1 < 1) flush();
    }
    flush();
  }
  return out;
}

/** The copies of an unwrapped shape in each 360° strip it reaches, shifted into [−180, 180]. */
function strips(umin: number, umax: number): number[] {
  const out: number[] = [];
  for (let m = Math.floor((umin + 180) / 360); m * 360 - 180 < umax; m++) out.push(m);
  return out;
}

/**
 * Cuts one ring of a polygon at the seam λ' = ±180°: closed rings in λ' ∈ [−180, 180] (degrees).
 * A ring that goes round a pole is closed through the pole on its inside (see the file comment); a hole
 * (`hole`) through the pole on the side it removes. (Natural Earth 1:50m Antarctica is such a polygon:
 * an exterior ring at −89.999° and the coast as its hole.)
 */
export function cutRing(ring: LonLat[], lon0: number, winding: 'cw' | 'ccw' | null, hole = false): LonLat[][] {
  if (ring.length < 3) return [];
  const u = unwrapRing(ring, lon0);
  const turn = lonTurn(ring);
  const k = Math.round(turn / 360);
  if (Math.abs(k) > 1) throw new GeoError('有一个环绕地球超过一圈，无法确定它围住的区域');
  let poly = u;
  if (k !== 0) {
    // round a pole: close along the seam through the pole on the inside
    const first: LonLat = [u[0][0] + 360 * k, u[0][1]];
    const eastward = k > 0;
    // the inside of an exterior ring (cw: on the right, so eastward → south); a hole's region is the other
    // side of its ring (both conventions wind holes against exteriors), so that even-odd removes it
    let south: boolean;
    if (winding === 'cw') south = eastward !== hole;
    else if (winding === 'ccw') south = !eastward !== hole;
    else south = u.reduce((s, p) => s + p[1], 0) / u.length < 0;
    const pole = south ? -90 : 90;
    poly = [...u, first, [first[0], pole], [u[0][0], pole]];
  }
  let umin = Infinity;
  let umax = -Infinity;
  for (const p of poly) {
    umin = Math.min(umin, p[0]);
    umax = Math.max(umax, p[0]);
  }
  const out: LonLat[][] = [];
  for (const m of strips(umin, umax)) {
    const c = clipRect(poly, m * 360 - 180, m * 360 + 180, -90, 90);
    if (c.length >= 3) out.push(m ? c.map(([x, y]) => [x - m * 360, y] as LonLat) : c);
  }
  return out;
}

/**
 * Cuts a polyline (or a closed ring, `closed`) at the seam: open pieces in λ' ∈ [−180, 180]. Each edge
 * goes the short way round, so an edge of 180° or more (a whole parallel from −180 to 180) needs
 * points in between.
 */
export function cutLine(line: LonLat[], lon0: number, closed = false): LonLat[][] {
  if (line.length < 2) return [];
  const u = unwrapRing(closed ? [...line, line[0]] : line, lon0);
  let umin = Infinity;
  let umax = -Infinity;
  for (const p of u) {
    umin = Math.min(umin, p[0]);
    umax = Math.max(umax, p[0]);
  }
  const out: LonLat[][] = [];
  for (const m of strips(umin, umax)) {
    for (const piece of clipLinesRect([u], m * 360 - 180, m * 360 + 180, -90, 90)) out.push(m ? piece.map(([x, y]) => [x - m * 360, y] as LonLat) : piece);
  }
  // a closed ring cut at the seam: the piece through its first vertex was split in two; join them
  for (let i = 0; i < out.length; i++)
    for (let j = 0; j < out.length; j++) {
      if (i === j) continue;
      const a = out[i];
      const b = out[j];
      const e = a[a.length - 1];
      if (e[0] === b[0][0] && e[1] === b[0][1]) {
        out[i] = [...a, ...b.slice(1)];
        out.splice(j, 1);
        i = -1;
        break;
      }
    }
  return out;
}

// ---- densify and project -------------------------------------------------------------------

type Pt = [number, number];

function distToChord(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  let s = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  s = Math.max(0, Math.min(1, s));
  return Math.hypot(p[0] - (a[0] + s * dx), p[1] - (a[1] + s * dy));
}

/**
 * Samples t ∈ [0, 1] of a page curve so that the polyline stays within `tol` (mm) of it: segments of
 * at most 1/`initial` of the range, each split while the curve at ¼, ½ or ¾ lies farther than `tol`
 * from the chord. Pieces break where the curve is undefined (non-finite). The first point is included.
 */
export function densifyCurve(f: (t: number) => Pt, tol = GEO_TOLERANCE, initial = 1): Pt[][] {
  const pieces: Pt[][] = [];
  let cur: Pt[] = [];
  const ok = (p: Pt) => Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const emit = (p: Pt) => {
    const l = cur[cur.length - 1];
    if (!l || l[0] !== p[0] || l[1] !== p[1]) cur.push(p);
  };
  const flush = () => {
    if (cur.length > 1) pieces.push(cur);
    cur = [];
  };
  const refine = (t0: number, p0: Pt, t1: number, p1: Pt, depth: number) => {
    const h = t1 - t0;
    const pm = f(t0 + h / 2);
    const q1 = f(t0 + h / 4);
    const q3 = f(t0 + (3 * h) / 4);
    if (!ok(pm) || !ok(q1) || !ok(q3)) {
      if (depth >= 40) {
        flush();
        return;
      }
      if (ok(pm)) {
        refine(t0, p0, t0 + h / 2, pm, depth + 1);
        emit(pm);
        refine(t0 + h / 2, pm, t1, p1, depth + 1);
      } else {
        // undefined in the middle: approach it from both sides
        refineEdge(t0, p0, t0 + h / 2, depth + 1, true);
        flush();
        refineEdge(t0 + h / 2, null, t1, depth + 1, false, p1);
      }
      return;
    }
    if (depth < 40 && (distToChord(pm, p0, p1) > tol || distToChord(q1, p0, p1) > tol || distToChord(q3, p0, p1) > tol)) {
      refine(t0, p0, t0 + h / 2, pm, depth + 1);
      emit(pm);
      refine(t0 + h / 2, pm, t1, p1, depth + 1);
    }
  };
  // a segment with one undefined end: bisect towards the last defined point
  const refineEdge = (t0: number, p0: Pt | null, t1: number, depth: number, leftDefined: boolean, p1?: Pt) => {
    let a = t0;
    let b = t1;
    for (let i = 0; i < 50; i++) {
      const m = (a + b) / 2;
      if (ok(f(m)) === leftDefined) a = m;
      else b = m;
    }
    if (leftDefined) {
      const pe = f(a);
      if (ok(pe) && p0) {
        refine(t0, p0, a, pe, depth);
        emit(pe);
      }
    } else {
      const ps = f(b);
      if (ok(ps) && p1) {
        emit(ps);
        refine(b, ps, t1, p1, depth);
      }
    }
  };
  let prev = f(0);
  if (ok(prev)) emit(prev);
  for (let i = 1; i <= initial; i++) {
    const t0 = (i - 1) / initial;
    const t1 = i / initial;
    const next = f(t1);
    if (ok(prev) && ok(next)) refine(t0, prev, t1, next, 0);
    else if (ok(prev)) {
      refineEdge(t0, prev, t1, 0, true);
      flush();
    } else if (ok(next)) {
      flush();
      refineEdge(t0, null, t1, 0, false, next);
    }
    if (ok(next)) emit(next);
    prev = next;
  }
  flush();
  return pieces;
}

/** Edges of a polyline in (λ', lat) degrees, each a straight line in lon/lat, projected and densified. */
function projectChain(m: MapPlacement, pts: LonLat[], closed: boolean, tol: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [l0, p0] = pts[i];
    const [l1, p1] = pts[(i + 1) % pts.length];
    const span = Math.max(Math.abs(l1 - l0), Math.abs(p1 - p0));
    const pieces = densifyCurve((t) => pageRel(m, l0 + (l1 - l0) * t, p0 + (p1 - p0) * t), tol, Math.max(1, Math.ceil(span / 2)));
    if (!pieces.length) {
      const a = pageRel(m, l0, p0);
      if (Number.isFinite(a[0]) && Number.isFinite(a[1])) {
        // a zero-length edge (a repeated point, as clipping leaves them): nothing to add, the chain goes on
        const l = cur[cur.length - 1];
        if (!l || l[0] !== a[0] || l[1] !== a[1]) cur.push(a);
        continue;
      }
      if (cur.length > 1) out.push(cur);
      cur = [];
      continue;
    }
    pieces.forEach((piece, j) => {
      if (j > 0) {
        if (cur.length > 1) out.push(cur);
        cur = [];
      }
      for (const p of piece) {
        const l = cur[cur.length - 1];
        if (!l || l[0] !== p[0] || l[1] !== p[1]) cur.push(p);
      }
    });
  }
  if (cur.length > 1) out.push(cur);
  return out.map(dropCollinear);
}

/** Leaves out points within 1e-9 mm of the line through their neighbours (straight runs split by the first pass). */
function dropCollinear(pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts;
  const out: Pt[] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) if (distToChord(pts[i], out[out.length - 1], pts[i + 1]) > 1e-9) out.push(pts[i]);
  out.push(pts[pts.length - 1]);
  return out;
}

/** A page polygon cut to a box (Sutherland–Hodgman). */
function clipPageRing(ring: Pt[], b: { x0: number; y0: number; x1: number; y1: number }): Pt[] {
  return clipRect(ring, b.x0, b.x1, b.y0, b.y1);
}

export interface GeoDrawOptions {
  /**
   * 'box' (default): everything inside the frame's box is drawn. 'extent': only what lies in the frame's
   * lon/lat range (cut along its meridians and parallels before projecting).
   */
  clip?: 'box' | 'extent';
  /** Page tolerance, mm (default 0.01). */
  tolerance?: number;
}

/** One feature on the page. */
export interface GeoShape {
  feature: GeoFeature;
  /** Index of the feature in its source. */
  index: number;
  /** Closed rings (page mm) of its area, to be filled with `fillRule`; empty for lines only. */
  rings: Pt[][];
  /** Its boundary and lines as open polylines (page mm): only real edges, not the seam or the clip. */
  lines: Pt[][];
  /** SVG path data of `rings` (closed) and of `lines`. */
  fill: string;
  stroke: string;
  fillRule: 'evenodd';
}

/**
 * A source drawn in a map frame: each feature's area (cut at the seam lon0 ± 180°, closed through a pole
 * where its ring goes round one, densified, projected, cut to the box — so on a whole-globe map it ends
 * at the projection's outline) and its outline. Features with nothing on the page are left out.
 */
export function geoShapes(source: GeoSource, m: MapPlacement, opts: GeoDrawOptions = {}): GeoShape[] {
  const tol = opts.tolerance ?? GEO_TOLERANCE;
  const lon0 = m.projection.def.lon0;
  const [w, e] = relExtent(m);
  const [s, n] = m.lat;
  const box = { x0: m.left, y0: m.top, x1: m.left + (m.bounds.x1 - m.bounds.x0) * m.k, y1: m.top + (m.bounds.y1 - m.bounds.y0) * m.k };
  const extent = opts.clip === 'extent';
  const shapes: GeoShape[] = [];
  source.features.forEach((feature, index) => {
    const rings: Pt[][] = [];
    const lines: Pt[][] = [];
    for (const poly of feature.polygons) {
      for (const [ri, ring] of poly.entries()) {
        for (let piece of cutRing(ring, lon0, source.winding, ri > 0)) {
          if (extent) piece = clipRect(piece, w, e, s, n);
          if (piece.length < 3) continue;
          for (const pr of projectChain(m, piece, true, tol)) {
            const c = clipPageRing(pr, box);
            if (c.length >= 3) rings.push(c);
          }
        }
        let outl = cutLine(ring, lon0, true);
        if (extent) outl = clipLinesRect(outl, w, e, s, n);
        for (const l of outl) lines.push(...clipLinesRect(projectChain(m, l, false, tol), box.x0, box.x1, box.y0, box.y1));
      }
    }
    for (const line of feature.lines) {
      let pieces = cutLine(line, lon0);
      if (extent) pieces = clipLinesRect(pieces, w, e, s, n);
      for (const l of pieces) lines.push(...clipLinesRect(projectChain(m, l, false, tol), box.x0, box.x1, box.y0, box.y1));
    }
    if (!rings.length && !lines.length) return;
    shapes.push({
      feature,
      index,
      rings,
      lines,
      fill: rings.map((r) => polyline(r, true)).join(''),
      stroke: lines.map((l) => polyline(l)).join(''),
      fillRule: 'evenodd',
    });
  });
  return shapes;
}

/**
 * Points (lon, lat degrees) joined on the map: 'lonlat' (default) straight in longitude/latitude (a
 * line along a parallel follows it), the short way round; 'geodesic': the shortest path on WGS84
 * (GeographicLib). Cut at the seam, densified within the tolerance, cut to the box.
 */
export function mapLine(m: MapPlacement, pts: readonly LonLat[], path: 'lonlat' | 'geodesic' = 'lonlat', tolerance = GEO_TOLERANCE): Pt[][] {
  const box = { x0: m.left, y0: m.top, x1: m.left + (m.bounds.x1 - m.bounds.x0) * m.k, y1: m.top + (m.bounds.y1 - m.bounds.y0) * m.k };
  const lon0 = m.projection.def.lon0;
  if (path === 'lonlat') {
    const out: Pt[][] = [];
    for (const l of cutLine([...pts], lon0)) out.push(...clipLinesRect(projectChain(m, l, false, tolerance), box.x0, box.x1, box.y0, box.y1));
    return out;
  }
  const out: Pt[][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [lon1, lat1] = pts[i];
    const [lon2, lat2] = pts[i + 1];
    const line = Geodesic.WGS84.InverseLine(lat1, lon1, lat2, lon2);
    const s13 = line.s13;
    // λ' unrolled along the geodesic (continuous), then cut where it crosses the seam
    const at = (t: number): LonLat => {
      const r = line.Position(s13 * t, Geodesic.LATITUDE | Geodesic.LONGITUDE | Geodesic.LONG_UNROLL);
      return [wrapDeg(lon1 - lon0) + (r.lon2! - lon1), r.lat2!];
    };
    const u0 = at(0)[0];
    const u1 = at(1)[0];
    const cuts: number[] = [0];
    const [ua, ub] = [Math.min(u0, u1), Math.max(u0, u1)];
    for (let mm = Math.floor((ua + 180) / 360); mm * 360 - 180 <= ub; mm++) {
      const c = mm * 360 + 180;
      if (c > ua && c < ub) {
        let a = 0;
        let b = 1;
        const sgn = Math.sign(u1 - u0);
        for (let k = 0; k < 60; k++) {
          const mid = (a + b) / 2;
          if (sgn * (at(mid)[0] - c) < 0) a = mid;
          else b = mid;
        }
        cuts.push((a + b) / 2);
      }
    }
    cuts.push(1);
    cuts.sort((x, y) => x - y);
    for (let j = 0; j + 1 < cuts.length; j++) {
      const ta = cuts[j];
      const tb = cuts[j + 1];
      const mid = at((ta + tb) / 2)[0];
      const shift = 360 * Math.round(mid / 360);
      const pieces = densifyCurve((t) => {
        const [u, p] = at(ta + (tb - ta) * t);
        return pageRel(m, Math.max(-180, Math.min(180, u - shift)), p);
      }, tolerance, Math.max(1, Math.ceil((s13 * (tb - ta)) / 200000)));
      out.push(...clipLinesRect(pieces, box.x0, box.x1, box.y0, box.y1));
    }
  }
  // join pieces that continue each other
  const joined: Pt[][] = [];
  for (const p of out) {
    const last = joined[joined.length - 1];
    const end = last?.[last.length - 1];
    if (end && end[0] === p[0][0] && end[1] === p[0][1]) last.push(...p.slice(1));
    else joined.push(p);
  }
  return joined;
}

/** One line of a graticule. */
export interface GraticuleLine {
  kind: 'meridian' | 'parallel';
  /** Longitude or latitude, degrees. */
  value: number;
  points: Pt[][];
}

/**
 * Meridians and parallels every `step` degrees (or [lon step, lat step]) across the frame's extent,
 * densified within the tolerance and cut to the box. Meridians run between `meridianLat` (default the
 * frame's latitude range).
 */
export function graticule(
  m: MapPlacement,
  opts: { step?: number | readonly [number, number]; meridianLat?: readonly [number, number]; tolerance?: number; cover?: 'extent' | 'box' } = {},
): GraticuleLine[] {
  const step = opts.step ?? 30;
  const [dl, dp] = typeof step === 'number' ? [step, step] : step;
  if (!(dl > 0 && dp > 0)) throw new GeoError('graticule.step 应是正的度数');
  const tol = opts.tolerance ?? GEO_TOLERANCE;
  let [w, e] = m.lon;
  let [s, n] = m.lat;
  if (opts.cover === 'box') {
    // the longitudes and latitudes the whole box shows (a conic map's box holds more than its extent):
    // its edges sampled finely through the inverse, widened by a step so no line stops short of the edge
    const bw = (m.bounds.x1 - m.bounds.x0) * m.k;
    const bh = (m.bounds.y1 - m.bounds.y0) * m.k;
    const R2D = 180 / Math.PI;
    let lo = Infinity, hi = -Infinity, la0 = Infinity, la1 = -Infinity;
    for (let i = 0; i <= 400; i++)
      for (const [px, py] of [[(bw * i) / 400, 0], [(bw * i) / 400, bh], [0, (bh * i) / 400], [bw, (bh * i) / 400]]) {
        const [L, P] = m.projection.inverse(m.bounds.x0 + px / m.k, m.bounds.y1 - py / m.k);
        if (!Number.isFinite(L) || !Number.isFinite(P)) continue;
        // unwrapped about the map's centre, so a box across the antimeridian keeps one range
        const l = m.projection.def.lon0 + wrapDeg(L * R2D - m.projection.def.lon0);
        lo = Math.min(lo, l); hi = Math.max(hi, l); la0 = Math.min(la0, P * R2D); la1 = Math.max(la1, P * R2D);
      }
    if (Number.isFinite(lo)) {
      w = Math.min(w, Math.floor(lo / dl) * dl - dl);
      e = Math.max(e, Math.ceil(hi / dl) * dl + dl);
      if (e - w > 360) [w, e] = [m.projection.def.lon0 - 180, m.projection.def.lon0 + 180];
      s = Math.max(-90, Math.min(s, Math.floor(la0 / dp) * dp - dp));
      n = Math.min(90, Math.max(n, Math.ceil(la1 / dp) * dp + dp));
    }
  }
  const [ms, mn] = opts.meridianLat ?? [s, n];
  const out: GraticuleLine[] = [];
  const box = { x0: m.left, y0: m.top, x1: m.left + (m.bounds.x1 - m.bounds.x0) * m.k, y1: m.top + (m.bounds.y1 - m.bounds.y0) * m.k };
  const lon0 = m.projection.def.lon0;
  const eps = 1e-9;
  for (let k = Math.ceil((w - eps) / dl); k * dl <= e + eps; k++) {
    const v = k * dl;
    const rel = v - lon0;
    const pts: LonLat[] = [[rel, Math.max(ms, s)], [rel, Math.min(mn, n)]];
    out.push({ kind: 'meridian', value: wrapDeg(v), points: clipLinesRect(projectChain(m, pts, false, tol), box.x0, box.x1, box.y0, box.y1) });
  }
  for (let k = Math.ceil((s - eps) / dp); k * dp <= n + eps; k++) {
    const v = k * dp;
    if (Math.abs(v) >= 90) continue; // a pole is a point (or the outline's edge)
    const pts: LonLat[] = [[w - lon0, v], [e - lon0, v]];
    out.push({ kind: 'parallel', value: v, points: clipLinesRect(projectChain(m, pts, false, tol), box.x0, box.x1, box.y0, box.y1) });
  }
  return out.filter((g) => g.points.length);
}

/**
 * The outline of the frame's extent (for the whole globe: the projection's edge, the sphere): its
 * boundary meridians and parallels, densified, as a closed page ring cut to the box, and its path data.
 */
export function mapOutline(m: MapPlacement, tolerance = GEO_TOLERANCE): { ring: Pt[]; d: string } {
  const [w, e] = relExtent(m);
  const [s, n] = m.lat;
  const pieces = projectChain(m, [[w, s], [e, s], [e, n], [w, n]], true, tolerance);
  const ring = pieces.flat();
  const box = { x0: m.left, y0: m.top, x1: m.left + (m.bounds.x1 - m.bounds.x0) * m.k, y1: m.top + (m.bounds.y1 - m.bounds.y0) * m.k };
  const c = clipPageRing(ring, box);
  return { ring: c, d: polyline(c, true) };
}

// ---- scale ------------------------------------------------------------------------------------

/**
 * The map's scale at a point (degrees), page mm per metre on the WGS84 ellipsoid: along the parallel
 * (east) and along the meridian (north), from the projection itself (central differences of 1e-4°), and the
 * parallel's direction on the page (degrees, 0 = to the right, positive turning down).
 */
export function mapScaleAt(m: MapPlacement, lonDeg: number, latDeg: number): { east: number; north: number; angle: number } {
  const D = Math.PI / 180;
  const h = 1e-4;
  const e2 = WGS84.f * (2 - WGS84.f);
  const phi = latDeg * D;
  const w = 1 - e2 * Math.sin(phi) ** 2;
  const N = WGS84.a / Math.sqrt(w); // prime vertical radius
  const M = (WGS84.a * (1 - e2)) / w ** 1.5; // meridian radius
  const at = (lo: number, la: number) => {
    const [X, Y] = m.projection.forward(lo * D, la * D);
    return placeXY(m, X, Y);
  };
  const dist = (p: [number, number], q: [number, number]) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const c = at(lonDeg, latDeg);
  const e0 = at(lonDeg - h, latDeg);
  const e1 = at(lonDeg + h, latDeg);
  const n0 = at(Math.min(lonDeg, 180), Math.max(-90, latDeg - h));
  const n1 = at(lonDeg, Math.min(90, latDeg + h));
  const ground = h * D;
  // one-sided both ways, averaged; where they disagree (a projection built of pieces, as Robinson's table
  // at its 5° nodes, whose pieces meet within 5e-8 of the height) the side towards the north or east
  const pick = (back: number, fwd: number) => (Math.abs(back - fwd) <= 1e-4 * fwd ? (back + fwd) / 2 : fwd);
  return {
    east: pick(dist(e0, c), dist(c, e1)) / (ground * N * Math.cos(phi)),
    north: pick(dist(n0, c), dist(c, n1)) / (ground * M),
    angle: (Math.atan2(e1[1] - e0[1], e1[0] - e0[0]) * 180) / Math.PI,
  };
}

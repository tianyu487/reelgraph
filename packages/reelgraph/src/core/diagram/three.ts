/**
 * 3-D schematic scenes (`scene3d` objects): exploded views of instruments drawn in an orthographic
 * (isometric by default) projection with lengths in units.
 *
 * Frame. World axes x, y, z are right-handed; +z points up the page. `view: 'isometric'` (default) puts +x
 * to the lower left and +y to the lower right, 30° below horizontal, every axis shortened by √(2/3);
 * `view: { azimuth, elevation }` (angles, expressions) looks from the direction
 * (cos el cos az, cos el sin az, sin el) (isometric = az 45°, el atan(1/√2) ≈ 35.264°). `scale` is
 * '1 cm = 10 mm' (a length of the world = a page length), `origin` the page point of the world origin.
 *
 * Parts (one convex solid each, one module colour): `box` (centre + size or two corners, optional rotation
 * about one world axis through its centre, optional cylindrical holes along its local axes: through or
 * blind), `cylinder` and `cone` (frustum with two radii, or a cone to a point) along ±x, ±y, ±z from `at`
 * (the centre of the start face), `disc` (a thin cylinder centred at `at`). Curves are exact SVG elliptical
 * arcs; silhouettes are the analytic common tangents of the rim ellipses (three/solids.ts).
 *
 * Shading: three tones from the module colour (light = c + 0.45 (255 − c), mid = c, dark = 0.7 c per sRGB
 * channel, rounded), chosen per face by its normal (three/solids.ts `toneOf`): in the isometric view +z faces
 * light, +x mid, +y dark. Outlines: 0.45 c unless `stroke` is given.
 *
 * Hidden faces. Back faces are culled inside each solid (a convex solid's front faces never overlap). Between
 * solids: for every pair whose page outlines overlap (convex polygons inside the true outlines, within
 * 1e-4 page units of the curves), the line of sight through the centroid of the overlap is intersected with
 * both solids exactly (slabs and the frustum's quadric); the solid whose interval is nearer the viewer is
 * drawn later. For disjoint convex solids this order is the same along every common line of sight, so the
 * relation is exact; the parts are then sorted topologically (ties in the order written). Guarantees: correct
 * for any set of disjoint convex solids whose occlusion relation has no cycle; a cycle (three or more parts
 * overlapping each other in a ring) is reported, never drawn wrongly. Overlaps smaller than 1e-8 page units²
 * are ignored. Solids that intersect (after each is shrunk by 0.01 mm toward its centre, so parts that only
 * touch are fine) are an error. A box's outline for ordering is its full box: parts may not enter its holes
 * (reported as an intersection), and holes may not cross each other.
 *
 * Explode: each part's `explode` [dx, dy, dz] (expressions, e.g. ['0 mm', '0 mm', 'e * 40 mm']) moves it; a
 * dashed guide line runs from its assembled centre to its exploded centre (behind all solids). Lines and
 * arrows (`lines`) in world coordinates are drawn over the solids (`layer: 'back'`: under them); with `part`
 * they move with that part's explode.
 *
 * Anchors: `origin`, each part (its exploded centre) and `<part>_0` (assembled centre), each mark, and each
 * line's `<line>_start` and `<line>_end`.
 *
 * Checks (for the figure's `checks`): `touch` (parts that should touch in the assembled state are within
 * 0.01 mm of each other in the world), `apart` (exploded parts' outlines, strokes included, do not overlap on
 * the page), `inside` (every part's outline with its stroke lies on the page).
 */
import { parseScale } from '../expr/frame';
import { dimsEqual, type Dims } from '../expr/units';
import type { Item } from './build';
import { n } from './svgpath';
import { add, areaCentroid, clip, gjk, ISO_AZIMUTH, ISO_ELEVATION, len, makeView, mul, project, sub, unproject, type V2, type V3, type View } from './three/math';
import { hiddenIntervals, visiblePieces } from './three/occlude';
import { centre, drawSolid, holeVolume, innerOutline, pageSupport, radius, rayInterval, shrunkSupport, support, translate, type BoxSolid, type FrustumSolid, type HoleGeom, type Solid, type SphereSolid } from './three/solids';

export type Expr = number | string;
/** A world point or vector: three lengths, e.g. ['10 mm', 0, '-2 cm']. */
export type Point3 = readonly [Expr, Expr, Expr];
/** A world axis direction. 'x' is '+x'. */
export type Axis3 = 'x' | 'y' | 'z' | '+x' | '+y' | '+z' | '-x' | '-y' | '-z';
/** Any direction: [x, y, z] (plain numbers; only the direction counts). */
export type Dir3 = readonly [number, number, number];

export interface HoleSpec {
  /** The box's local axis the hole runs along. */
  axis: 'x' | 'y' | 'z';
  radius: Expr;
  /** Offset of the hole's axis from the box centre along the other two local axes, in x, y, z order. Default centred. */
  offset?: readonly [Expr, Expr];
  /** Blind hole: its depth from the face it opens on (`from`). Without it the hole goes through. */
  depth?: Expr;
  /** The face a blind hole opens on: '+' (default) or '-' end of the axis. */
  from?: '+' | '-';
}

interface PartBase {
  /** The module colour (#rrggbb, #rgb or a palette name). Default '#A8B8C8'. */
  color?: string;
  /** Explicit [light, mid, dark] tones instead of those made from `color`. */
  tones?: readonly [string, string, string];
  /** Outline colour (default: 0.45 × the module colour) and width in pt (default: the scene's). */
  stroke?: string;
  width?: number;
  /** Offset from the assembled position (lengths; expressions of parameters animate the explosion). */
  explode?: Point3;
  /** Dashed guide from the assembled to the exploded centre. Default true (drawn when the offset is not zero). */
  guide?: boolean;
}

export type PartSpec = PartBase &
  (
    | {
        shape: 'box';
        /** Centre and full size … */
        center?: Point3;
        size?: Point3;
        /** … or two opposite corners (before rotation). */
        from?: Point3;
        to?: Point3;
        /**
         * Rotation through the centre (right-hand rule) about a world axis or any direction [x, y, z] (numbers);
         * a list is applied in order (the first rotation first).
         */
        rotate?: Rotate3d | readonly Rotate3d[];
        holes?: HoleSpec[];
      }
    | { shape: 'cylinder'; axis: Axis3 | Dir3; /** Centre of the start face. */ at: Point3; length: Expr; radius: Expr }
    | {
        shape: 'cone';
        axis: Axis3 | Dir3;
        /** Centre of the start face. */
        at: Point3;
        length: Expr;
        /** [start radius, end radius] (a frustum), or one radius: a cone narrowing to a point at the end. */
        radius: Expr | readonly [Expr, Expr];
      }
    | { shape: 'disc'; axis: Axis3 | Dir3; /** Centre of the disc. */ at: Point3; radius: Expr; thickness: Expr }
    /** A ball (an atom, a bead): centre and radius. */
    | { shape: 'sphere'; at: Point3; radius: Expr }
    /**
     * A bond: a rod of `radius` between two spheres (part names), from surface to surface. Neither sphere may have
     * an `explode` offset (the rod would be left behind).
     */
    | { shape: 'bond'; from: string; to: string; radius: Expr }
  );

/** A rotation: about 'x', 'y', 'z' or a direction [x, y, z] (plain numbers, any length but zero). */
export interface Rotate3d {
  axis: 'x' | 'y' | 'z' | readonly [number, number, number];
  angle: Expr;
}

export interface Line3dSpec {
  points: readonly Point3[];
  arrow?: 'none' | 'start' | 'end' | 'both';
  /** Moves with this part's explode offset. */
  part?: string;
  /**
   * 'front' (default): over the solids; 'back': under them; 'depth': hidden where a solid is in front of it
   * (three/occlude.ts: exact for convex solids, a box's holes count as solid).
   */
  layer?: 'front' | 'back' | 'depth';
  stroke?: string;
  /** pt */
  width?: number;
  dash?: boolean | string;
}

/** The view: isometric, or azimuth/elevation (angles, e.g. '30 deg'). */
export type View3dSpec = 'isometric' | { azimuth: Expr; elevation: Expr };

/** The fields of a `scene3d` object (the lead adds `| (Base & Scene3dSpec)` to DiagramObject). */
export interface Scene3dSpec {
  type: 'scene3d';
  /** The page point of the world origin (a point of the object's 2-D frame, or an anchor). */
  origin: unknown;
  /** '1 cm = 10 mm': a world length = a page length. */
  scale: string;
  view?: View3dSpec;
  parts: Record<string, PartSpec>;
  lines?: Record<string, Line3dSpec>;
  /** Named world points, given as anchors. */
  marks?: Record<string, Point3>;
  /** Guide lines of exploded parts (default true). */
  guides?: boolean;
}

type Values = Record<string, number>;
type Anchors = Record<string, [number, number]>;
type Num = (v: Values) => number;

export interface Scene3dOut {
  item(i: Omit<Item, 'id'>): void;
  anchor(name: string, p: [number, number]): void;
  extend(points: (readonly [number, number])[], pad?: number): void;
}

export interface Scene3dContext {
  id: string;
  path: string;
  o: Scene3dSpec;
  /** build.ts's scalar(): a compiled expression of these dimensions (SI), or null after reporting. */
  scalar(path: string, e: Expr | undefined, dims: Dims, fallback?: number): Num | null;
  /** The page point of `origin` (build.ts's point() in the object's frame); null if it did not compile. */
  origin: ((v: Values, a: Anchors) => [number, number]) | null;
  err(path: string, message: string): void;
  /** Palette names to CSS colours (build.ts's colour()). */
  colour(c: string | undefined): string | undefined;
  /** strokeStyle(o): `width` (page units) is the default line width, `stroke` the default line colour. */
  st: Partial<Item>;
}

export interface Check3dResult {
  ok: boolean;
  message: string;
  margin?: number;
}

export interface PartGeometry {
  name: string;
  /** In world metres, exploded and assembled. */
  solid: Solid;
  assembled: Solid;
  offset: V3;
  tones: [string, string, string];
  stroke: string;
  /** Outline width, page units. */
  width: number;
  guide: boolean;
}

export interface Geometry {
  view: View;
  parts: PartGeometry[];
}

export interface CompiledScene3d {
  parts: string[];
  /** The world geometry at these values (`assembled`: every explode offset zero). Throws on invalid values. */
  geometry(v: Values, a: Anchors, assembled?: boolean): Geometry;
  draw(v: Values, a: Anchors, out: Scene3dOut): void;
  /** Pairs that must touch in the assembled state: distance ≤ `tolerance` m (default 1e-5 m = 0.01 mm). */
  touch(v: Values, a: Anchors, pairs: readonly (readonly [string, string])[], tolerance?: number): Check3dResult;
  /** The listed parts (default all) do not overlap on the page, strokes included. margin: the smallest gap. */
  apart(v: Values, a: Anchors, parts?: readonly string[]): Check3dResult;
  /** The listed parts (default all) lie on the page [0, width] × [0, height] with their strokes. */
  inside(v: Values, a: Anchors, width: number, height: number, parts?: readonly string[]): Check3dResult;
}

const LENGTH: Dims = [1, 0, 0, 0, 0, 0, 0];
const NONE: Dims = [0, 0, 0, 0, 0, 0, 0];
const PT = 25.4 / 72;
/** World tolerance, m: parts closer than this touch; solids may overlap by less than this. */
export const TOUCH_TOLERANCE = 1e-5;
const NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;

// ---- colours ------------------------------------------------------------------------------------------

function rgb(c: string): [number, number, number] | null {
  let m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number];
  m = /^#([0-9a-f]{3})$/i.exec(c);
  if (m) return [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as [number, number, number];
  return null;
}
const hex = (c: number[]) => `#${c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
/** [light, mid, dark] and the outline colour of a module colour (sRGB channels). */
export function moduleTones(c: string): { tones: [string, string, string]; stroke: string } | null {
  const v = rgb(c);
  if (!v) return null;
  return { tones: [hex(v.map((x) => x + 0.45 * (255 - x))), hex(v), hex(v.map((x) => 0.7 * x))], stroke: hex(v.map((x) => 0.45 * x)) };
}

// ---- compile ------------------------------------------------------------------------------------------

const AXES: Record<string, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** Rotation by t about a unit direction k (Rodrigues): p cos t + (k × p) sin t + k (k·p)(1 − cos t). */
function rotationAbout(k: V3, t: number): (p: V3) => V3 {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return (p) => {
    const kp = k[0] * p[0] + k[1] * p[1] + k[2] * p[2];
    const x: V3 = [k[1] * p[2] - k[2] * p[1], k[2] * p[0] - k[0] * p[2], k[0] * p[1] - k[1] * p[0]];
    return [p[0] * c + x[0] * s + k[0] * kp * (1 - c), p[1] * c + x[1] * s + k[1] * kp * (1 - c), p[2] * c + x[2] * s + k[2] * kp * (1 - c)];
  };
}

function rotation(axis: 'x' | 'y' | 'z', t: number): (p: V3) => V3 {
  const c = Math.cos(t);
  const s = Math.sin(t);
  if (axis === 'x') return (p) => [p[0], c * p[1] - s * p[2], s * p[1] + c * p[2]];
  if (axis === 'y') return (p) => [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]];
  return (p) => [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
}

export function compileScene3d(ctx: Scene3dContext): CompiledScene3d | null {
  const { path, o, err } = ctx;
  let ok = true;
  const fail = (p: string, m: string) => {
    err(p, m);
    ok = false;
  };
  const length = (p: string, e: Expr | undefined, fallback?: number): Num | null => {
    const s = ctx.scalar(p, e, LENGTH, fallback);
    if (!s) ok = false;
    return s;
  };
  const point3 = (p: string, e: Point3 | undefined): ((v: Values) => V3) | null => {
    if (!Array.isArray(e) || e.length !== 3) {
      fail(p, '三维点要写成 [x, y, z]（长度，例如 [\'10 mm\', 0, \'2 cm\']）');
      return null;
    }
    const c = e.map((x, i) => length(`${p}[${i}]`, x));
    if (c.some((x) => !x)) return null;
    return (v) => [c[0]!(v), c[1]!(v), c[2]!(v)];
  };
  const axisOf = (p: string, a: Axis3 | Dir3 | undefined): V3 | null => {
    if (Array.isArray(a)) {
      const v = a as unknown as number[];
      if (v.length !== 3 || !v.every((x) => typeof x === 'number' && Number.isFinite(x)) || !(Math.hypot(v[0], v[1], v[2]) > 0)) {
        fail(p, '方向写成三个数 [x, y, z]（不全为 0），或 \'x\'、\'-y\'、\'+z\' 之一');
        return null;
      }
      return mul(v as unknown as V3, 1 / Math.hypot(v[0], v[1], v[2]));
    }
    const m = /^([+-]?)([xyz])$/.exec(String(a ?? ''));
    if (!m) {
      fail(p, "轴要写成 'x'、'-y'、'+z' 之一");
      return null;
    }
    return mul(AXES[m[2]], m[1] === '-' ? -1 : 1);
  };

  // scale and view
  let factor = 0;
  try {
    const sc = parseScale(o.scale);
    if (!dimsEqual(sc.dims, LENGTH)) fail(`${path}.scale`, `三维比例左边要是长度，例如 '1 cm = 10 mm'`);
    factor = sc.factor;
  } catch (e) {
    fail(`${path}.scale`, e instanceof Error ? e.message : String(e));
  }
  if (!ctx.origin) ok = false;
  let az: Num | null = () => ISO_AZIMUTH;
  let el: Num | null = () => ISO_ELEVATION;
  if (o.view !== undefined && o.view !== 'isometric') {
    if (typeof o.view !== 'object' || o.view === null) fail(`${path}.view`, "view 写成 'isometric' 或 { azimuth: '30 deg', elevation: '20 deg' }");
    else {
      az = ctx.scalar(`${path}.view.azimuth`, o.view.azimuth, NONE);
      el = ctx.scalar(`${path}.view.elevation`, o.view.elevation, NONE);
      if (!az || !el) ok = false;
    }
  }

  // parts
  interface CompiledPart {
    name: string;
    solid: (v: Values) => Solid;
    explode: ((v: Values) => V3) | null;
    tones: [string, string, string];
    stroke: string;
    width: number;
    guide: boolean;
  }
  const parts: CompiledPart[] = [];
  if (!o.parts || typeof o.parts !== 'object' || !Object.keys(o.parts).length) fail(`${path}.parts`, '要列出零件（parts: { 名字: { shape: \'box\', … } }）');
  for (const [name, P] of Object.entries(o.parts ?? {})) {
    const pp = `${path}.parts.${name}`;
    if (!NAME.test(name) || /_0$/.test(name)) {
      fail(pp, '零件名要是标识符（字母、数字、下划线，不以 _0 结尾）');
      continue;
    }
    const base = ctx.colour(P.color) ?? '#A8B8C8';
    const made = moduleTones(base);
    let tones: [string, string, string] = made?.tones ?? ['#000000', '#000000', '#000000'];
    if (!made && !P.tones) fail(`${pp}.color`, `颜色 ${P.color} 要写成 #rrggbb、#rgb 或调色板名`);
    if (P.tones) {
      if (!Array.isArray(P.tones) || P.tones.length !== 3) fail(`${pp}.tones`, 'tones 写成 [亮, 中, 暗] 三个颜色');
      else tones = P.tones.map((t) => ctx.colour(t) ?? t) as [string, string, string];
    }
    const stroke = ctx.colour(P.stroke) ?? made?.stroke ?? '#000000';
    const width = P.width !== undefined ? P.width * PT : (ctx.st.width ?? 0.5 * PT);
    const explode = P.explode === undefined ? null : point3(`${pp}.explode`, P.explode);
    const positive = (p: string, x: number) => {
      if (!(x > 0) || !Number.isFinite(x)) throw new Error(`${p}：要是正的长度，现在是 ${x} m`);
      return x;
    };
    let solid: ((v: Values) => Solid) | null = null;
    switch (P.shape) {
      case 'box': {
        let cs: ((v: Values) => [V3, V3]) | null = null;
        if (P.from !== undefined || P.to !== undefined) {
          if (P.center !== undefined || P.size !== undefined) fail(pp, '长方体写 center + size 或 from + to，不要都写');
          const f = point3(`${pp}.from`, P.from);
          const t = point3(`${pp}.to`, P.to);
          if (f && t)
            cs = (v) => {
              const a = f(v);
              const b = t(v);
              return [mul(add(a, b), 0.5), [0, 1, 2].map((i) => Math.abs(b[i] - a[i])) as unknown as V3];
            };
        } else {
          const c = point3(`${pp}.center`, P.center);
          const s = point3(`${pp}.size`, P.size);
          if (c && s) cs = (v) => [c(v), s(v)];
        }
        let rot: ((v: Values) => (p: V3) => V3) | null = () => (p) => p;
        if (P.rotate !== undefined) {
          const list = (Array.isArray(P.rotate) ? P.rotate : [P.rotate]) as Rotate3d[];
          if (!list.length) fail(`${pp}.rotate`, 'rotate 写 { axis, angle } 或它们的列表');
          const steps = list.map((r, k) => {
            const rp = Array.isArray(P.rotate) ? `${pp}.rotate[${k}]` : `${pp}.rotate`;
            const ax = r?.axis;
            let dir: V3 | null = null;
            if (ax === 'x' || ax === 'y' || ax === 'z') dir = AXES[ax];
            else if (Array.isArray(ax)) dir = axisOf(`${rp}.axis`, ax as Dir3);
            else fail(`${rp}.axis`, "旋转轴写 'x'、'y'、'z'，或方向 [x, y, z]");
            const ang = ctx.scalar(`${rp}.angle`, r?.angle, NONE);
            if (!ang) ok = false;
            return dir && ang ? { dir, ang } : null;
          });
          rot = steps.every(Boolean)
            ? (v) => {
                const fs = steps.map((q) => (q!.dir === AXES.x ? rotation('x', q!.ang(v)) : q!.dir === AXES.y ? rotation('y', q!.ang(v)) : q!.dir === AXES.z ? rotation('z', q!.ang(v)) : rotationAbout(q!.dir, q!.ang(v))));
                return (p) => fs.reduce((x, f) => f(x), p);
              }
            : null;
        }
        const holes = (P.holes ?? []).map((h, k) => {
          const hp = `${pp}.holes[${k}]`;
          const ai = ['x', 'y', 'z'].indexOf(h?.axis as string);
          if (ai < 0) fail(`${hp}.axis`, "孔的方向写 'x'、'y' 或 'z'（长方体自己的轴）");
          const r = length(`${hp}.radius`, h?.radius);
          const off = h?.offset === undefined ? null : Array.isArray(h.offset) && h.offset.length === 2 ? h.offset.map((x, i) => length(`${hp}.offset[${i}]`, x)) : (fail(`${hp}.offset`, 'offset 写成另两个轴上的 [偏移, 偏移]'), null);
          const depth = h?.depth === undefined ? null : length(`${hp}.depth`, h.depth);
          if (h?.from !== undefined && h.from !== '+' && h.from !== '-') fail(`${hp}.from`, "from 写 '+' 或 '-'");
          if (h?.from !== undefined && h.depth === undefined) fail(`${hp}.from`, 'from 只用于盲孔（写了 depth 的孔）');
          return { ai, r, off, depth, side: (h?.from === '-' ? -1 : 1) as 1 | -1, hp };
        });
        if (cs && rot)
          solid = (v) => {
            const [c, size] = cs!(v);
            const R = rot!(v);
            const h = size.map((x, i) => positive(`${pp}.size[${i}]`, x) / 2) as unknown as [number, number, number];
            const ax = [R([1, 0, 0]), R([0, 1, 0]), R([0, 0, 1])] as const;
            const hs: HoleGeom[] = holes.map((q) => {
              const r = positive(`${q.hp}.radius`, q.r!(v));
              const others = [0, 1, 2].filter((i) => i !== q.ai);
              const offs = q.off ? q.off.map((f) => f!(v)) : [0, 0];
              others.forEach((j, m) => {
                if (Math.abs(offs[m]) + r >= h[j]) throw new Error(`${q.hp}：孔（半径 ${n(r * 1000)} mm）超出了面的边缘，或碰到了边`);
              });
              const offset = add(mul(ax[others[0]], offs[0]), mul(ax[others[1]], offs[1]));
              let depth = 2 * h[q.ai];
              if (q.depth) {
                depth = q.depth(v);
                if (!(depth > 0 && depth < 2 * h[q.ai])) throw new Error(`${q.hp}.depth：盲孔深度要在 0 到长方体厚度之间，现在是 ${n(depth * 1000)} mm`);
              }
              return { axis: q.ai as 0 | 1 | 2, off: offset, r, side: q.depth ? q.side : 0, depth };
            });
            const s: BoxSolid = { kind: 'box', c, ax, h, holes: hs };
            for (let i = 0; i < hs.length; i++)
              for (let j = i + 1; j < hs.length; j++)
                if (gjk(shrunkSupport(holeVolume(s, hs[i]), TOUCH_TOLERANCE), shrunkSupport(holeVolume(s, hs[j]), TOUCH_TOLERANCE), 1e-12).distance === 0)
                  throw new Error(`${pp}.holes：孔 ${i + 1} 与孔 ${j + 1} 相交；目前只支持互不相交的孔（可改成盲孔或错开位置）`);
            return s;
          };
        break;
      }
      case 'cylinder':
      case 'cone':
      case 'disc': {
        const a = axisOf(`${pp}.axis`, P.axis);
        const at = point3(`${pp}.at`, P.at);
        let L: Num | null;
        let r0: Num | null;
        let r1: Num | null;
        if (P.shape === 'disc') {
          L = length(`${pp}.thickness`, P.thickness);
          r0 = r1 = length(`${pp}.radius`, P.radius);
        } else if (P.shape === 'cylinder') {
          L = length(`${pp}.length`, P.length);
          r0 = r1 = length(`${pp}.radius`, P.radius);
        } else {
          L = length(`${pp}.length`, P.length);
          if (Array.isArray(P.radius)) {
            if (P.radius.length !== 2) fail(`${pp}.radius`, '圆台的半径写成 [起端, 末端]');
            r0 = length(`${pp}.radius[0]`, P.radius[0]);
            r1 = length(`${pp}.radius[1]`, P.radius[1]);
          } else {
            r0 = length(`${pp}.radius`, P.radius as Expr);
            r1 = () => 0;
          }
        }
        const disc = P.shape === 'disc';
        if (a && at && L && r0 && r1)
          solid = (v) => {
            const l = positive(`${pp}.${disc ? 'thickness' : 'length'}`, L!(v));
            const ra = r0!(v);
            const rb = r1!(v);
            if (!(ra >= 0 && rb >= 0) || !(ra > 0 || rb > 0)) throw new Error(`${pp}.radius：半径不能为负，且至少一端大于 0`);
            const p = at(v);
            const s: FrustumSolid = { kind: 'frustum', c0: disc ? add(p, mul(a, -l / 2)) : p, a, L: l, r0: ra, r1: rb };
            return s;
          };
        break;
      }
      case 'sphere': {
        const at = point3(`${pp}.at`, P.at);
        const r = length(`${pp}.radius`, P.radius);
        if (at && r) solid = (v) => ({ kind: 'sphere', c: at(v), r: positive(`${pp}.radius`, r(v)) });
        break;
      }
      case 'bond': {
        // a cylinder whose end caps touch the two spheres at the points nearest each other: a cap at distance r from
        // the sphere's centre lies outside the ball (its points are at least r away), so the solids touch, not cross
        const ends = [P.from, P.to].map((e, k) => {
          const sp = o.parts?.[e as string];
          if (typeof e !== 'string' || !sp || sp.shape !== 'sphere') {
            fail(`${pp}.${k ? 'to' : 'from'}`, `键要连两个球（shape: 'sphere' 的零件），${JSON.stringify(e)} 不是`);
            return null;
          }
          if (sp.explode !== undefined) fail(`${pp}.${k ? 'to' : 'from'}`, `球 ${e} 有 explode，键不会跟着移动：键两端的球都不能写 explode`);
          return e;
        });
        if (P.explode !== undefined) fail(`${pp}.explode`, '键不能单独 explode');
        const r = length(`${pp}.radius`, P.radius);
        if (ends[0] && ends[1] && r)
          solid = (v) => {
            const [A, B] = ends.map((e) => parts.find((q) => q.name === e)!.solid(v) as SphereSolid);
            const rr = positive(`${pp}.radius`, r(v));
            const D = len(sub(B.c, A.c));
            const L = D - A.r - B.r;
            if (!(L > 0)) throw new Error(`${pp}：两个球相接或重叠（球心相距 ${n(D * 1000)} mm，半径和 ${n((A.r + B.r) * 1000)} mm），放不下键`);
            if (!(rr < Math.min(A.r, B.r))) throw new Error(`${pp}.radius：键要比两端的球细`);
            const a = mul(sub(B.c, A.c), 1 / D);
            const s: FrustumSolid = { kind: 'frustum', c0: add(A.c, mul(a, A.r)), a, L, r0: rr, r1: rr };
            return s;
          };
        break;
      }
      default:
        fail(`${pp}.shape`, `不认识的形状 ${JSON.stringify((P as { shape?: unknown })?.shape)}（有 box、cylinder、cone、disc、sphere、bond）`);
    }
    if (solid) parts.push({ name, solid, explode, tones, stroke, width, guide: P.guide !== false && o.guides !== false });
    else ok = false;
  }
  const names = new Set(parts.map((p) => p.name));

  // lines and marks
  const lineStroke = ctx.st.stroke ?? '#000000';
  const lineWidth = ctx.st.width ?? 0.5 * PT;
  const lines = Object.entries(o.lines ?? {}).map(([name, L]) => {
    const lp = `${path}.lines.${name}`;
    if (!NAME.test(name)) fail(lp, '线的名字要是标识符');
    if (!Array.isArray(L?.points) || L.points.length < 2) fail(`${lp}.points`, '线至少要两个三维点');
    const pts = (L?.points ?? []).map((q, i) => point3(`${lp}.points[${i}]`, q));
    if (L?.part !== undefined && !(L.part in (o.parts ?? {}))) fail(`${lp}.part`, `没有零件 ${L.part}`);
    if (L?.arrow !== undefined && !['none', 'start', 'end', 'both'].includes(L.arrow)) fail(`${lp}.arrow`, "arrow 写 'none'、'start'、'end' 或 'both'");
    if (L?.layer !== undefined && L.layer !== 'front' && L.layer !== 'back' && L.layer !== 'depth') fail(`${lp}.layer`, "layer 写 'front'（压在立体上）、'back'（在立体下）或 'depth'（被前面的立体挡住）");
    const width = L?.width !== undefined ? L.width * PT : lineWidth;
    const dash = L?.dash === true ? `${n(4 * PT)} ${n(2.5 * PT)}` : typeof L?.dash === 'string' ? L.dash : undefined;
    return { name, pts, part: L?.part, arrow: L?.arrow ?? 'none', back: L?.layer === 'back', depth: L?.layer === 'depth', stroke: ctx.colour(L?.stroke) ?? lineStroke, width, dash };
  });
  const marks = Object.entries(o.marks ?? {}).map(([name, q]) => {
    if (!NAME.test(name)) fail(`${path}.marks.${name}`, '点的名字要是标识符');
    return { name, p: point3(`${path}.marks.${name}`, q) };
  });
  const anchorNames = [...parts.flatMap((p) => [p.name, `${p.name}_0`]), ...marks.map((m) => m.name), ...lines.flatMap((l) => [`${l.name}_start`, `${l.name}_end`]), 'origin'];
  const dup = anchorNames.find((x, i) => anchorNames.indexOf(x) !== i);
  if (dup) fail(path, `锚点名 ${dup} 重复（零件、点、线的名字不能相同）`);
  if (!ok) return null;

  // ---- evaluation -------------------------------------------------------------------------------------
  const viewOf = (v: Values, a: Anchors): View => {
    const e = el!(v);
    if (!(Math.abs(e) <= Math.PI / 2 + 1e-12)) throw new Error(`${path}.view.elevation：仰角要在 −90° 到 90° 之间`);
    return makeView(az!(v), e, factor, ctx.origin!(v, a));
  };
  const geometry = (v: Values, a: Anchors, assembled = false): Geometry => ({
    view: viewOf(v, a),
    parts: parts.map((p) => {
      const s = p.solid(v);
      const off: V3 = p.explode && !assembled ? p.explode(v) : [0, 0, 0];
      return { name: p.name, solid: translate(s, off), assembled: s, offset: off, tones: p.tones, stroke: p.stroke, width: p.width, guide: p.guide };
    }),
  });

  const draw = (v: Values, a: Anchors, out: Scene3dOut) => {
    const G = geometry(v, a);
    const V = G.view;
    const solids = G.parts.map((p) => p.solid);
    const hit = intersecting(solids);
    if (hit) {
      const [i, j] = hit;
      const holed = [i, j].some((k) => solids[k].kind === 'box' && (solids[k] as BoxSolid).holes.length);
      throw new Error(`${path}：${G.parts[i].name} 与 ${G.parts[j].name} 相交（立体不能互相穿插，相距不到 0.01 mm 只算贴合）${holed ? '；零件伸进孔里目前不支持' : ''}`);
    }
    const ord = paintOrder(V, solids);
    if ('cycle' in ord) throw new Error(`${path}：${ord.cycle.map((k) => G.parts[k].name).join('、')} 的前后遮挡关系成环，无法按先后顺序正确画出；请换个视角或把零件拆小`);
    if ('intersect' in ord) throw new Error(`${path}：${G.parts[ord.intersect[0]].name} 与 ${G.parts[ord.intersect[1]].name} 相交`);
    const P = (p: V3) => project(V, p);
    const lineOf = (l: (typeof lines)[number]): [number, number][] => {
      const off = l.part ? (G.parts.find((q) => q.name === l.part)?.offset ?? [0, 0, 0]) : [0, 0, 0];
      return l.pts.map((f) => P(add(f!(v), off as V3)));
    };
    const drawLine = (l: (typeof lines)[number], pts: [number, number][]) => {
      const st = { stroke: l.stroke, width: l.width, dash: l.dash };
      let ps = pts.slice();
      const head = (tip: [number, number], from: [number, number]) => {
        const L = Math.max(1.6, 6 * l.width);
        const dx = tip[0] - from[0];
        const dy = tip[1] - from[1];
        const dd = Math.hypot(dx, dy);
        if (!(dd > 1e-9)) throw new Error(`${path}.lines.${l.name}：箭头所在的线段正对着视线，在页面上长度为零`);
        const ux = dx / dd;
        const uy = dy / dd;
        const half = L * 0.32;
        const b: [number, number] = [tip[0] - ux * L, tip[1] - uy * L];
        const tri: [number, number][] = [tip, [b[0] - uy * half, b[1] + ux * half], [b[0] + uy * half, b[1] - ux * half]];
        out.item({ d: `M${tri.map((q) => `${n(q[0])} ${n(q[1])}`).join('L')}Z`, fill: l.stroke, stroke: 'none' });
        out.extend(tri);
        return b;
      };
      if (l.arrow === 'end' || l.arrow === 'both') ps[ps.length - 1] = head(pts[pts.length - 1], pts[pts.length - 2]);
      if (l.arrow === 'start' || l.arrow === 'both') ps[0] = head(pts[0], pts[1]);
      out.item({ ...st, d: `M${ps.map((q) => `${n(q[0])} ${n(q[1])}`).join('L')}`, fill: 'none' });
      out.extend(pts, l.width / 2);
    };
    // guides, lines under the solids
    for (const p of G.parts) {
      if (!p.guide || len(p.offset) <= 1e-12) continue;
      const a0 = P(centre(p.assembled));
      const a1 = P(centre(p.solid));
      out.item({ d: `M${n(a0[0])} ${n(a0[1])}L${n(a1[0])} ${n(a1[1])}`, fill: 'none', stroke: '#767676', width: lineWidth * 0.7, dash: `${n(2 * PT)} ${n(1.5 * PT)}` });
      out.extend([a0, a1], lineWidth * 0.35);
    }
    const linePts = lines.map(lineOf);
    lines.forEach((l, i) => l.back && drawLine(l, linePts[i]));
    // lines among the solids: the parts no solid hides, each segment on its own (three/occlude.ts)
    const outlines = solids.map((s) => innerOutline(V, s));
    const worldOf = (l: (typeof lines)[number]): V3[] => {
      const off = l.part ? (G.parts.find((q) => q.name === l.part)?.offset ?? [0, 0, 0]) : [0, 0, 0];
      return l.pts.map((f) => add(f!(v), off as V3));
    };
    const drawDepth = (l: (typeof lines)[number], pts: [number, number][]) => {
      const W = worldOf(l);
      const runs: [number, number][][] = [];
      let cur: [number, number][] = [];
      let startHidden = false;
      let endHidden = false;
      for (let i = 0; i + 1 < W.length; i++) {
        const hid = hiddenIntervals(V, solids, outlines, W[i], W[i + 1]);
        const vis = visiblePieces(hid);
        if (i === 0) startHidden = !(vis.length && vis[0][0] === 0);
        if (i === W.length - 2) endHidden = !(vis.length && vis[vis.length - 1][1] === 1);
        const at = (t: number): [number, number] => P(add(W[i], mul(sub(W[i + 1], W[i]), t)));
        if (!vis.length || vis[0][0] > 0) {
          if (cur.length > 1) runs.push(cur);
          cur = [];
        }
        vis.forEach(([a, b], k) => {
          if (k > 0) {
            if (cur.length > 1) runs.push(cur);
            cur = [];
          }
          if (!cur.length) cur.push(at(a));
          cur.push(at(b));
          if (b < 1) {
            runs.push(cur);
            cur = [];
          }
        });
      }
      if (cur.length > 1) runs.push(cur);
      // arrowheads only at visible ends
      const arrow = l.arrow;
      const wantEnd = (arrow === 'end' || arrow === 'both') && !endHidden;
      const wantStart = (arrow === 'start' || arrow === 'both') && !startHidden;
      for (const r of runs) {
        const isFirst = r === runs[0] && wantStart && near(r[0], pts[0]);
        const isLast = r === runs[runs.length - 1] && wantEnd && near(r[r.length - 1], pts[pts.length - 1]);
        drawLine({ ...l, arrow: isFirst && isLast ? 'both' : isFirst ? 'start' : isLast ? 'end' : 'none' }, r);
      }
    };
    const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
    for (const k of ord.order) {
      const p = G.parts[k];
      for (const f of drawSolid(V, p.solid)) out.item({ d: f.d, fill: p.tones[f.tone], stroke: f.bare ? 'none' : p.stroke, width: p.width });
      out.extend(pageBox(V, p.solid), p.width / 2);
    }
    lines.forEach((l, i) => (l.depth ? drawDepth(l, linePts[i]) : !l.back && drawLine(l, linePts[i])));
    // anchors
    out.anchor('origin', P([0, 0, 0]));
    for (const p of G.parts) {
      out.anchor(p.name, P(centre(p.solid)));
      out.anchor(`${p.name}_0`, P(centre(p.assembled)));
    }
    for (const m of marks) out.anchor(m.name, P(m.p!(v)));
    lines.forEach((l, i) => {
      out.anchor(`${l.name}_start`, linePts[i][0]);
      out.anchor(`${l.name}_end`, linePts[i][linePts[i].length - 1]);
    });
  };

  const pick = (G: Geometry, list: readonly string[] | undefined, what: string) => {
    const want = list ?? G.parts.map((p) => p.name);
    const missing = want.filter((x) => !names.has(x));
    if (missing.length) throw new Error(`${path}：${what}里没有零件 ${missing.join('、')}`);
    return want.map((x) => G.parts.find((p) => p.name === x)!);
  };

  return {
    parts: parts.map((p) => p.name),
    geometry,
    draw,
    touch(v, a, pairs, tolerance = TOUCH_TOLERANCE) {
      const G = geometry(v, a, true);
      let margin = Infinity;
      const far: string[] = [];
      for (const [x, y] of pairs) {
        const [A, B] = pick(G, [x, y], '贴合检查');
        const d = gjk((w) => support(A.solid, w), (w) => support(B.solid, w), 1e-12).distance;
        margin = Math.min(margin, (tolerance - d) * 1000);
        if (d > tolerance) far.push(`${x} 与 ${y} 相距 ${n(d * 1000)} mm`);
      }
      return {
        ok: !far.length,
        message: far.length ? `装配状态下应贴合：${far.join('；')}` : `装配状态下 ${pairs.map(([x, y]) => `${x}–${y}`).join('、')} 贴合（误差 ≤ ${n(tolerance * 1000)} mm）`,
        ...(Number.isFinite(margin) ? { margin } : {}),
      };
    },
    apart(v, a, list) {
      const G = geometry(v, a);
      const ps = pick(G, list, '不重叠检查');
      const hits: string[] = [];
      let margin = Infinity;
      for (let i = 0; i < ps.length; i++)
        for (let j = i + 1; j < ps.length; j++) {
          const gap = pageGap(G.view, ps[i].solid, ps[j].solid) - (ps[i].width + ps[j].width) / 2;
          margin = Math.min(margin, gap);
          if (!(gap > 0)) hits.push(`${ps[i].name} 与 ${ps[j].name}`);
        }
      return { ok: !hits.length, message: hits.length ? `页面上重叠：${hits.join('、')}` : '零件在页面上互不重叠', ...(Number.isFinite(margin) ? { margin } : {}) };
    },
    inside(v, a, width, height, list) {
      const G = geometry(v, a);
      const ps = pick(G, list, '画幅检查');
      const out: string[] = [];
      let margin = Infinity;
      for (const p of ps) {
        const [lo, hi] = pageBox(G.view, p.solid);
        const h = p.width / 2;
        const m = Math.min(lo[0] - h, lo[1] - h, width - hi[0] - h, height - hi[1] - h);
        margin = Math.min(margin, m);
        if (m < -1e-9) out.push(p.name);
      }
      return { ok: !out.length, message: out.length ? `${out.join('、')} 超出画幅` : '零件都在画幅内', ...(Number.isFinite(margin) ? { margin } : {}) };
    },
  };
}

// ---- scene algorithms (exported for tests) ------------------------------------------------------------

/** Exact page bounding box of a solid's outline: [[xmin, ymin], [xmax, ymax]]. */
export function pageBox(V: View, s: Solid): [[number, number], [number, number]] {
  return [
    [pageSupport(V, s, [-1, 0])[0], pageSupport(V, s, [0, -1])[1]],
    [pageSupport(V, s, [1, 0])[0], pageSupport(V, s, [0, 1])[1]],
  ];
}

/** The distance between two outlines on the page (0 when they overlap). */
export function pageGap(V: View, a: Solid, b: Solid): number {
  const sa = (w: V3): V3 => [...pageSupport(V, a, [w[0], w[1]]), 0];
  const sb = (w: V3): V3 => [...pageSupport(V, b, [w[0], w[1]]), 0];
  return gjk(sa, sb, 1e-10).distance;
}

/** The first pair of solids that intersect (each shrunk by 0.01 mm toward its centre), or null. */
export function intersecting(solids: Solid[]): [number, number] | null {
  for (let i = 0; i < solids.length; i++)
    for (let j = i + 1; j < solids.length; j++) {
      // a cheap bound first: each solid lies within `radius` of its centre
      if (len(sub(centre(solids[i]), centre(solids[j]))) > radius(solids[i]) + radius(solids[j])) continue;
      if (gjk(shrunkSupport(solids[i], TOUCH_TOLERANCE), shrunkSupport(solids[j], TOUCH_TOLERANCE), 1e-12).distance === 0) return [i, j];
    }
  return null;
}

/**
 * Painter's order (indices, back to front) and the relations found ([behind, front] pairs), or the parts of
 * an occlusion cycle, or a pair found intersecting along a line of sight.
 */
export function paintOrder(V: View, solids: Solid[]): { order: number[]; relations: [number, number][] } | { cycle: number[] } | { intersect: [number, number] } {
  const outlines = solids.map((s) => innerOutline(V, s));
  const relations: [number, number][] = [];
  for (let i = 0; i < solids.length; i++)
    for (let j = i + 1; j < solids.length; j++) {
      const ov = clip(outlines[i], outlines[j]);
      if (ov.length < 3) continue;
      const { area, c } = areaCentroid(ov);
      if (!(area > 1e-8)) continue;
      const p0 = unproject(V, c as V2);
      const Ii = rayInterval(solids[i], p0, V.d);
      const Ij = rayInterval(solids[j], p0, V.d);
      if (!Ii || !Ij) continue;
      const overlap = Math.min(Ii[1], Ij[1]) - Math.max(Ii[0], Ij[0]);
      if (overlap > 2 * TOUCH_TOLERANCE) return { intersect: [i, j] };
      if (Ii[0] + Ii[1] > Ij[0] + Ij[1]) relations.push([j, i]);
      else relations.push([i, j]);
    }
  const indeg = solids.map(() => 0);
  for (const [, f] of relations) indeg[f]++;
  const done = solids.map(() => false);
  const order: number[] = [];
  for (let step = 0; step < solids.length; step++) {
    const k = indeg.findIndex((d, i) => d === 0 && !done[i]);
    if (k < 0) {
      const left = solids.map((_, i) => i).filter((i) => !done[i]);
      // the parts on a cycle: those still blocked after removing parts with nothing left in front of them
      let rest = new Set(left);
      for (let changed = true; changed; ) {
        changed = false;
        for (const i of rest)
          if (!relations.some(([b, f]) => b === i && rest.has(f)) || !relations.some(([b, f]) => f === i && rest.has(b))) {
            rest.delete(i);
            changed = true;
          }
      }
      return { cycle: [...rest].sort((a, b) => a - b) };
    }
    done[k] = true;
    order.push(k);
    for (const [b, f] of relations) if (b === k) indeg[f]--;
  }
  return { order, relations };
}

export { makeView, project, ISO_AZIMUTH, ISO_ELEVATION } from './three/math';
export { frustumView, circleEllipse, toneOf, drawSolid, type Solid, type Ellipse } from './three/solids';

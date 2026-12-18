/**
 * Coordinate frames: from physical coordinates (SI) to the page.
 *
 * The page is SVG: x to the right, y DOWN, rotation clockwise. Physics and maths
 * use y up and counter-clockwise angles. A frame with `yUp: true` takes the
 * physical convention: y up, angles counter-clockwise positive. Everything
 * before the renderer (expressions, object properties, dragging) uses the
 * frame's convention; this file is the one place that converts.
 */
import { analyze, compile } from './compile';
import { ExprError, parseExpr } from './parse';
import { describeDims, dimsEqual, isDimensionless, LEVEL_DIMS, unitKind, type Dims } from './units';
import { GeoError, mapProjection, placeXY, projectedBounds, type MapPlacement, type ProjectionSpec } from '../diagram/geo';

export type PageUnit = 'mm' | 'px';

/** Page lengths that can be written on the right of a scale. In mm, or px. */
const PAGE_UNITS: Record<string, { unit: PageUnit; factor: number }> = {
  mm: { unit: 'mm', factor: 1 },
  cm: { unit: 'mm', factor: 10 },
  in: { unit: 'mm', factor: 25.4 },
  pt: { unit: 'mm', factor: 25.4 / 72 },
  px: { unit: 'px', factor: 1 },
};

export interface Scale {
  /** The physical dimension of this axis (length for a lab frame, time for a time axis…). */
  dims: Dims;
  /** Page units per SI unit of `dims`. */
  factor: number;
  page: PageUnit;
}

export class FrameError extends Error {}

/**
 * Parses '1 cm = 7 mm' (1 cm of physics is 7 mm on the page), '1 s = 20 mm',
 * '1 m = 100 px'. The left side has a unit; the right side is a page length.
 */
export function parseScale(text: string): Scale {
  const m = /^(.*)=(.*)$/.exec(text);
  if (!m) throw new FrameError(`比例 "${text}" 应写成 "1 cm = 7 mm" 的形式`);
  let left;
  try {
    left = parseExpr(m[1].trim());
  } catch (err) {
    throw new FrameError(`比例 "${text}" 左边：${err instanceof ExprError ? err.message : err}`);
  }
  if (left.k !== 'num' || !(left.value > 0)) throw new FrameError(`比例 "${text}" 左边应是一个带单位的正数，例如 1 cm`);
  // a scale is a length per difference: 1 °C would be read as 274.15 K
  if (left.affine) throw new FrameError(`比例 "${text}" 左边是温差，请用 K 写，例如 1 K = 5 mm（温差 1 °C = 1 K）`);
  const right = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*([a-z]+)\s*$/.exec(m[2]);
  const page = right && PAGE_UNITS[right[2]];
  if (!right || !page || !(Number(right[1]) > 0)) {
    throw new FrameError(`比例 "${text}" 右边应是页面上的长度：mm、cm、in、pt 或 px`);
  }
  return { dims: left.dims, factor: (Number(right[1]) * page.factor) / left.value, page: page.unit };
}

/** A frame for drawings: an origin on the page and a scale. */
export interface ScaleFrameSpec {
  /** Where the physical origin is, in page units. */
  origin: [number, number];
  /** One scale for both axes, or one per axis. */
  scale: string | { x: string; y: string };
  /** y up and counter-clockwise angles (the physical convention). Default false (page convention). */
  yUp?: boolean;
}

/** One axis of a plot frame: the data range across the box, linear or logarithmic. */
export interface AxisRange {
  /** [low, high] with units, e.g. ['1 Hz', '1 MHz']. Constants: no parameters. */
  range: readonly [string | number, string | number];
  /** Logarithmic (base 10). The range must then be positive. */
  log?: boolean;
  /**
   * Broken axis (linear only): data intervals left out, e.g. [['10 s', '90 s']]. Each takes `gap` mm on
   * the page; the rest of the box is shared by the remaining intervals at one common scale.
   */
  breaks?: readonly (readonly [string | number, string | number])[];
  /** Page width of each break, mm. Default 2.5. */
  gap?: number;
  /**
   * The range runs the other way: y downwards (`range[0]` at the top: image rows, depth, pressure), x
   * leftwards (`range[0]` at the right: redshift, wavenumber, time before present). With `log` too; not with `breaks`.
   */
  reverse?: boolean;
}

/** A part of a broken plot frame: one data interval on each axis, linear, with its own rectangle. */
export interface FramePiece {
  box: { x0: number; y0: number; x1: number; y1: number };
  xRange: [number, number];
  yRange: [number, number];
  /** The frame's mapping on this piece, continued linearly beyond it (for clipping to `box`). */
  toPage(p: readonly [number, number]): [number, number];
}

/**
 * A frame for data plots: a rectangle on the page (mm: left, top, width, height)
 * and the data range of each axis across it. y points up.
 */
export interface BoxFrameSpec {
  box: [number, number, number, number];
  x: AxisRange | SameAxis;
  y: AxisRange | SameAxis;
}

/** The same axis as another plot frame (range, log and breaks), for panels that share an axis. */
export interface SameAxis {
  same: string;
}

/**
 * A plot frame placed by the figure's `layout`: `cell` names a grid cell, and the box is worked out so
 * that data areas line up (see diagram/layout.ts). `fit: 'contain'` keeps the proportions of the ranges
 * (images: one unit is as long across as down).
 */
export interface CellFrameSpec {
  cell: string;
  fit?: 'contain';
  x: AxisRange | SameAxis;
  y: AxisRange | SameAxis;
}

/**
 * A plot frame inside another one (an inset): `box` is [left, top, width, height] as fractions of the
 * parent's box, from its top-left corner (0.6, 0.05, 0.35, 0.4: the upper-right corner). With
 * `fit: 'contain'` (images) the height may be left out: it follows the proportions of the ranges.
 * Not a grid cell: it moves with its parent.
 */
export interface InsetFrameSpec {
  inset: { in: string; box: readonly [number, number, number] | readonly [number, number, number, number] };
  fit?: 'contain';
  x: AxisRange | SameAxis;
  y: AxisRange | SameAxis;
}

export type FrameSpec = ScaleFrameSpec | BoxFrameSpec | CellFrameSpec | InsetFrameSpec;

/** A longitude or latitude in a map frame's spec: a number of degrees, or a constant angle such as '30 deg'. */
export type MapAngle = number | string;

/**
 * A map: longitude and latitude (data coordinates in angle units, e.g. columns in 'deg') through a
 * projection (diagram/geo.ts), scaled into the box with one scale for x and y. Placed like a plot frame:
 * `box` [left, top, width, height?] (mm; the map is fitted in, top left; without the height it follows
 * the map's proportions), or `cell` / `inset` (the layout turns those into a box, using mapAspect).
 */
export interface MapFrameSpec {
  projection: ProjectionSpec;
  /** [west, east] (east > west; [170, 190] crosses the antimeridian). */
  lon: readonly [MapAngle, MapAngle];
  /** [south, north]. */
  lat: readonly [MapAngle, MapAngle];
  box?: readonly [number, number, number] | readonly [number, number, number, number];
  cell?: string;
  inset?: InsetFrameSpec['inset'];
}

export interface Frame {
  x: Scale;
  y: Scale;
  yUp: boolean;
  /** Plot frames only: the rectangle (page mm), the ranges (SI) and which axes are logarithmic. */
  box?: { x0: number; y0: number; x1: number; y1: number };
  xRange?: [number, number];
  yRange?: [number, number];
  xLog?: boolean;
  yLog?: boolean;
  /** The y range runs downwards (`reverse`). */
  yReverse?: boolean;
  /** The x range runs leftwards (`reverse`). */
  xReverse?: boolean;
  /**
   * Map frames: the projection and its placement (diagram/geo.ts). `xRange`/`yRange` are then the
   * longitude and latitude range (SI: radians), not linear axes; x and y have no fixed length scale.
   */
  map?: MapPlacement;
  /** Broken axes: the data intervals left out (SI), and the frame's pieces (every pair of kept intervals). */
  xBreaks?: [number, number][];
  yBreaks?: [number, number][];
  pieces?: FramePiece[];
  /** Physical point (SI) → page point. NaN for a value inside a break. */
  toPage(p: readonly [number, number]): [number, number];
  /** Page point → physical point (SI). For dragging. */
  fromPage(p: readonly [number, number]): [number, number];
  /** Physical length along x (SI) → page length. */
  lengthX(v: number): number;
  lengthY(v: number): number;
  /**
   * Direction angle in the frame's convention (radians; counter-clockwise when yUp)
   * → SVG rotation in degrees (clockwise). Correct for unequal x and y scales too.
   */
  angleToPage(theta: number): number;
}

/** A constant with its unit, e.g. '1 MHz' → { value: 1e6, dims: frequency }. */
export function constantQuantity(text: string | number): { value: number; dims: Dims } {
  const src = typeof text === 'number' ? String(text) : text;
  let node;
  try {
    node = parseExpr(src);
  } catch (err) {
    throw new FrameError(`"${src}"：${err instanceof ExprError ? err.message : err}`);
  }
  const { type, errors, types } = analyze(node, (name) => {
    throw new FrameError(`"${src}" 只能是带单位的常数，不能用 ${name}`);
  });
  if (errors.length) throw new FrameError(`"${src}"：${errors[0].message}`);
  if (!type || type.kind !== 'num') throw new FrameError(`"${src}" 应是一个数`);
  const value = compile(node, (sub) => (types.get(sub) as { dims?: Dims } | undefined)?.dims)(() => NaN) as number;
  if (!Number.isFinite(value)) throw new FrameError(`"${src}" 算不出有限的值`);
  return { value, dims: type.dims };
}

const noLength = (axis: string): Scale['factor'] => {
  throw new FrameError(`${axis} 是对数轴，没有固定的长度比例：在这里只能画点和曲线`);
};

function makeBoxFrame(spec: BoxFrameSpec): Frame {
  const [bx, by, bw, bh] = spec.box;
  if (![bx, by, bw, bh].every(Number.isFinite) || !(bw > 0) || !(bh > 0)) throw new FrameError('box 应是 [左, 上, 宽, 高]（mm），宽和高为正数');
  const axis = (name: 'x' | 'y', a: AxisRange | undefined, len: number) => {
    if (!a || !Array.isArray(a.range) || a.range.length !== 2) throw new FrameError(`${name}.range 应写成 [下限, 上限]，例如 ['0 s', '2 s']`);
    let lo = constantQuantity(a.range[0]);
    let hi = constantQuantity(a.range[1]);
    // a bare 0 takes the other end's unit: range: [0, '5 V']
    if (a.range[0] === 0) lo = { ...lo, dims: hi.dims };
    else if (a.range[1] === 0) hi = { ...hi, dims: lo.dims };
    if (!dimsEqual(lo.dims, hi.dims)) throw new FrameError(`${name}.range 两端的单位不一致：${describeDims(lo.dims)} 和 ${describeDims(hi.dims)}`);
    // a level in dB at one end and a ratio (%, counts…) at the other are both dimensionless, but not the same scale
    const kinds = [unitKind(a.range[0]), unitKind(a.range[1])];
    if (kinds.includes('level') && kinds.includes('other')) throw new FrameError(`${name}.range 一端是 dB（对数电平），另一端不是：两端要用同一种单位`);
    const level = kinds.includes('level');
    if (!(hi.value > lo.value)) throw new FrameError(`${name}.range 要从小到大`);
    if (a.log && !(lo.value > 0)) throw new FrameError(`${name} 是对数轴，range 必须是正数（这里下限是 ${lo.value}）`);
    // kept intervals [lo, hi] (SI) and the breaks between them
    const breaks: [number, number][] = [];
    if (a.breaks !== undefined) {
      if (a.log) throw new FrameError(`${name} 是对数轴，不能断轴`);
      if (!Array.isArray(a.breaks)) throw new FrameError(`${name}.breaks 应写成 [[从, 到], …]`);
      for (const [i, b] of a.breaks.entries()) {
        if (!Array.isArray(b) || b.length !== 2) throw new FrameError(`${name}.breaks[${i}] 应写成 [从, 到]`);
        const p = constantQuantity(b[0]);
        const q = constantQuantity(b[1]);
        if (!dimsEqual(p.dims, lo.dims) || !dimsEqual(q.dims, lo.dims)) throw new FrameError(`${name}.breaks[${i}] 的单位应和 range 一样是 ${describeDims(lo.dims)}`);
        if (!(q.value > p.value)) throw new FrameError(`${name}.breaks[${i}] 要从小到大`);
        if (!(p.value > lo.value && q.value < hi.value)) throw new FrameError(`${name}.breaks[${i}] 要在 range 之内，两边都留下一段`);
        if (breaks.length && !(p.value > breaks[breaks.length - 1][1])) throw new FrameError(`${name}.breaks 要按从小到大排列，互不重叠`);
        breaks.push([p.value, q.value]);
      }
    }
    const gap = a.gap ?? 2.5;
    if (breaks.length && !(Number.isFinite(gap) && gap > 0)) throw new FrameError(`${name}.gap 应是正数（mm）`);
    const kept: [number, number][] = [];
    let from = lo.value;
    for (const [p, q] of breaks) {
      kept.push([from, p]);
      from = q;
    }
    kept.push([from, hi.value]);
    const usable = len - breaks.length * gap;
    if (!(usable > 0)) throw new FrameError(`${name}.breaks：断口一共 ${breaks.length * gap} mm，比坐标框还宽`);
    const dataLen = kept.reduce((s, [p, q]) => s + (q - p), 0);
    // page offset (mm from the low end) where each kept interval starts
    const starts: number[] = [];
    let acc = 0;
    for (const [p, q] of kept) {
      starts.push(acc);
      acc += ((q - p) / dataLen) * usable + gap;
    }
    // an axis in dB: its own dims array, known by LEVEL_DIMS (columns in %, rad… are refused on it, and dB columns elsewhere)
    const dims = level ? ([...lo.dims] as Dims) : lo.dims;
    if (level) LEVEL_DIMS.add(dims);
    return { lo: lo.value, hi: hi.value, dims, log: !!a.log, len, breaks, kept, starts, k: usable / dataLen };
  };
  for (const k of ['x', 'y'] as const)
    if (!spec[k] || typeof spec[k] !== 'object')
      throw new FrameError(`数据坐标系（有 box 或 cell）要写 ${k} 的范围，例如 ${k}: { range: [0, '10 s'] }；只画示意图、不需要坐标轴时用 frame({ box, x: { range: [0, 1] }, y: { range: [0, 1] } })`);
  if ('same' in spec.x || 'same' in spec.y) throw new FrameError('same 要先换成那个坐标系的轴（在图示里由 diagram 解析）');
  const ax = axis('x', spec.x as AxisRange, bw);
  const ay = axis('y', spec.y as AxisRange, bh);
  const down = !!(spec.y as AxisRange).reverse;
  const left = !!(spec.x as AxisRange).reverse;
  if (down && ay.breaks.length) throw new FrameError('y.reverse 不能和断轴一起用');
  if (left && ax.breaks.length) throw new FrameError('x.reverse 不能和断轴一起用');
  // page y (x) of an offset from the low end of the y (x) range
  const pageY = (t: number) => (down ? by + t : by + bh - t);
  const pageX = (t: number) => (left ? bx + bw - t : bx + t);
  type Ax = typeof ax;
  // offset in mm from the low end of the box; NaN outside a log axis's domain or inside a break.
  // Outside the range it continues the first or last interval linearly.
  const offset = (a: Ax, v: number) => {
    if (a.log) return v > 0 ? (Math.log(v / a.lo) / Math.log(a.hi / a.lo)) * a.len : NaN;
    if (!a.breaks.length) return ((v - a.lo) / (a.hi - a.lo)) * a.len;
    for (let i = 0; i < a.kept.length; i++) {
      const [p, q] = a.kept[i];
      if (v <= q || i === a.kept.length - 1) {
        if (v < p && i > 0) return NaN; // inside the break before this interval
        return a.starts[i] + (v - p) * a.k;
      }
    }
    return NaN;
  };
  const unoffset = (a: Ax, t: number) => {
    if (a.log) return a.lo * Math.pow(a.hi / a.lo, t / a.len);
    if (!a.breaks.length) return a.lo + (t / a.len) * (a.hi - a.lo);
    for (let i = 0; i < a.kept.length; i++) {
      const [p, q] = a.kept[i];
      const end = a.starts[i] + (q - p) * a.k;
      if (t <= end || i === a.kept.length - 1) {
        if (t < a.starts[i] && i > 0) return NaN; // in the gap
        return p + (t - a.starts[i]) / a.k;
      }
    }
    return NaN;
  };
  const scale = (a: Ax, name: string): Scale => {
    const s = { dims: a.dims, page: 'mm' as PageUnit } as Scale;
    if (a.log) Object.defineProperty(s, 'factor', { get: () => noLength(name), enumerable: true });
    else s.factor = a.k; // one scale for all kept intervals of a broken axis too
    return s;
  };
  const x = scale(ax, 'x');
  const y = scale(ay, 'y');
  const toPage = ([px, py]: readonly [number, number]): [number, number] => [pageX(offset(ax, px)), pageY(offset(ay, py))];
  let pieces: FramePiece[] | undefined;
  if (ax.breaks.length || ay.breaks.length) {
    pieces = [];
    ax.kept.forEach(([xp, xq], i) =>
      ay.kept.forEach(([yp, yq], j) => {
        const x0 = bx + ax.starts[i];
        const yb = by + bh - ay.starts[j];
        // a broken axis: this piece's own linear scale (also beyond its ends, so a segment crossing the gap
        // can be cut at the edge); the other axis, if unbroken, as the frame maps it (it may be logarithmic)
        const xBroken = ax.breaks.length > 0;
        const yBroken = ay.breaks.length > 0;
        pieces!.push({
          box: {
            x0: xBroken ? x0 : bx,
            y0: yBroken ? yb - (yq - yp) * ay.k : by,
            x1: xBroken ? x0 + (xq - xp) * ax.k : bx + bw,
            y1: yBroken ? yb : by + bh,
          },
          xRange: [xp, xq],
          yRange: [yp, yq],
          toPage: ([px, py]) => [xBroken ? x0 + (px - xp) * ax.k : pageX(offset(ax, px)), yBroken ? yb - (py - yp) * ay.k : pageY(offset(ay, py))],
        });
      }),
    );
  }
  return {
    x,
    y,
    yUp: !down,
    ...(down ? { yReverse: true } : {}),
    ...(left ? { xReverse: true } : {}),
    box: { x0: bx, y0: by, x1: bx + bw, y1: by + bh },
    xRange: [ax.lo, ax.hi],
    yRange: [ay.lo, ay.hi],
    xLog: ax.log,
    yLog: ay.log,
    ...(ax.breaks.length ? { xBreaks: ax.breaks } : {}),
    ...(ay.breaks.length ? { yBreaks: ay.breaks } : {}),
    ...(pieces ? { pieces } : {}),
    toPage,
    fromPage: ([qx, qy]) => [unoffset(ax, left ? bx + bw - qx : qx - bx), unoffset(ay, down ? qy - by : by + bh - qy)],
    lengthX: (v) => v * x.factor,
    lengthY: (v) => v * y.factor,
    angleToPage: (theta) => {
      if (ax.log || ay.log) throw new FrameError('对数坐标里方向没有固定的角度');
      if (!isDimensionless(x.dims) && !dimsEqual(x.dims, y.dims)) {
        throw new FrameError(`x 轴（${describeDims(x.dims)}）和 y 轴（${describeDims(y.dims)}）量纲不同，不能用角度表示方向`);
      }
      return (Math.atan2((down ? 1 : -1) * Math.sin(theta) * y.factor, Math.cos(theta) * x.factor) * 180) / Math.PI;
    },
  };
}

const RAD2DEG = 180 / Math.PI;

/** A map angle in degrees: numbers are degrees; strings are constants with an angle unit ('30 deg', '0.5 rad'). */
export function mapDegrees(v: MapAngle, what: string): number {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new FrameError(`${what} 应是有限的度数`);
    return v;
  }
  if (typeof v !== 'string' || !/(deg|°|rad)/.test(v)) throw new FrameError(`${what} 写度数（数字），或带角度单位的常数，例如 '30 deg'`);
  const q = constantQuantity(v);
  if (!isDimensionless(q.dims)) throw new FrameError(`${what} 应是角度，这里是 ${describeDims(q.dims)}`);
  return q.value * RAD2DEG;
}

const mapRange = (r: unknown, what: string): [number, number] => {
  if (!Array.isArray(r) || r.length !== 2) throw new FrameError(`${what} 应写成 [下限, 上限]（度）`);
  return [mapDegrees(r[0], `${what}[0]`), mapDegrees(r[1], `${what}[1]`)];
};

const geo = <T>(f: () => T): T => {
  try {
    return f();
  } catch (e) {
    if (e instanceof GeoError) throw new FrameError(e.message);
    throw e;
  }
};

/**
 * Width / height of a map frame's projected extent: the proportions its box must have (the layout
 * uses it as the aspect of a `fit: 'contain'` cell).
 */
export function mapAspect(spec: Pick<MapFrameSpec, 'projection' | 'lon' | 'lat'>): number {
  const lon = mapRange(spec.lon, 'lon');
  const lat = mapRange(spec.lat, 'lat');
  return geo(() => {
    const b = projectedBounds(mapProjection(spec.projection, lon, lat), lon, lat);
    return (b.x1 - b.x0) / (b.y1 - b.y0);
  });
}

const noMapLength = (): number => {
  throw new FrameError('地图上没有固定的长度比例（随位置变化）：在这里只能画点（points）、线和区域；要画一个圆点，用 points 或把圆画在页面上（不写 frame，center 用对象的锚点）');
};

/** A map frame placed in `box` (see MapFrameSpec). */
export function makeMapFrame(spec: MapFrameSpec): Frame {
  if (spec.cell !== undefined) throw new FrameError(`cell: '${spec.cell}' 要在图示里写 layout（网格），才能算出这个地图的位置`);
  if (spec.inset !== undefined) throw new FrameError('inset 的位置要在图示里由它所在的坐标系算出');
  const b = spec.box;
  if (!Array.isArray(b) || (b.length !== 3 && b.length !== 4) || !b.every(Number.isFinite) || !(b[2] > 0) || (b.length === 4 && !(b[3] > 0)))
    throw new FrameError('地图的 box 应是 [左, 上, 宽, 高]（mm），或不写高 [左, 上, 宽]（高按地图比例）');
  const lon = mapRange(spec.lon, 'lon');
  const lat = mapRange(spec.lat, 'lat');
  const projection = geo(() => mapProjection(spec.projection, lon, lat));
  const bounds = geo(() => projectedBounds(projection, lon, lat));
  const W = bounds.x1 - bounds.x0;
  const H = bounds.y1 - bounds.y0;
  const k = b.length === 4 ? Math.min(b[2] / W, b[3] / H) : b[2] / W;
  const placement: MapPlacement = { projection, lon, lat, bounds, k, left: b[0], top: b[1] };
  const scale = (): Scale => {
    const sc = { dims: [0, 0, 0, 0, 0, 0, 0] as Dims, page: 'mm' as PageUnit } as Scale;
    Object.defineProperty(sc, 'factor', { get: noMapLength, enumerable: true });
    return sc;
  };
  const D2R = Math.PI / 180;
  return {
    x: scale(),
    y: scale(),
    yUp: true,
    box: { x0: b[0], y0: b[1], x1: b[0] + W * k, y1: b[1] + H * k },
    xRange: [lon[0] * D2R, lon[1] * D2R],
    yRange: [lat[0] * D2R, lat[1] * D2R],
    map: placement,
    toPage: ([lam, phi]) => {
      const [X, Y] = projection.forward(lam, phi);
      return placeXY(placement, X, Y);
    },
    fromPage: ([px, py]) => projection.inverse(bounds.x0 + (px - b[0]) / k, bounds.y1 - (py - b[1]) / k),
    lengthX: noMapLength,
    lengthY: noMapLength,
    angleToPage: () => {
      throw new FrameError('地图上的方向没有固定的角度（随位置变化）');
    },
  };
}

export function makeFrame(spec: FrameSpec | MapFrameSpec): Frame {
  if ('projection' in spec) return makeMapFrame(spec);
  if ('cell' in spec) throw new FrameError(`cell: '${spec.cell}' 要在图示里写 layout（网格），才能算出这个坐标系的位置`);
  if ('inset' in spec) throw new FrameError('inset 的位置要在图示里由它所在的坐标系算出');
  if ('box' in spec) return makeBoxFrame(spec);
  const xs = typeof spec.scale === 'string' ? spec.scale : spec.scale.x;
  const ys = typeof spec.scale === 'string' ? spec.scale : spec.scale.y;
  const x = parseScale(xs);
  const y = parseScale(ys);
  if (x.page !== y.page) throw new FrameError('x 轴和 y 轴的比例必须用同一种页面单位（都用 mm 或都用 px）');
  const yUp = spec.yUp ?? false;
  const sy = yUp ? -1 : 1;
  const [ox, oy] = spec.origin;
  if (![ox, oy].every(Number.isFinite)) throw new FrameError('原点必须是两个数字');
  return {
    x,
    y,
    yUp,
    toPage: ([px, py]) => [ox + px * x.factor, oy + sy * py * y.factor],
    fromPage: ([qx, qy]) => [(qx - ox) / x.factor, (sy * (qy - oy)) / y.factor],
    lengthX: (v) => v * x.factor,
    lengthY: (v) => v * y.factor,
    angleToPage: (theta) => {
      if (!isDimensionless(x.dims) && !dimsEqual(x.dims, y.dims)) {
        // axes of different kinds (time × length): a direction has no single angle
        throw new FrameError(`x 轴（${describeDims(x.dims)}）和 y 轴（${describeDims(y.dims)}）量纲不同，不能用角度表示方向`);
      }
      const dx = Math.cos(theta) * x.factor;
      const dy = sy * Math.sin(theta) * y.factor;
      return (Math.atan2(dy, dx) * 180) / Math.PI;
    },
  };
}

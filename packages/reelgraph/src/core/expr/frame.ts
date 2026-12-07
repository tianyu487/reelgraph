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
import { describeDims, dimsEqual, isDimensionless, type Dims } from './units';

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
}

/**
 * A frame for data plots: a rectangle on the page (mm: left, top, width, height)
 * and the data range of each axis across it. y points up.
 */
export interface BoxFrameSpec {
  box: [number, number, number, number];
  x: AxisRange;
  y: AxisRange;
}

export type FrameSpec = ScaleFrameSpec | BoxFrameSpec;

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
  /** Physical point (SI) → page point. */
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
  const axis = (name: 'x' | 'y', a: AxisRange | undefined) => {
    if (!a || !Array.isArray(a.range) || a.range.length !== 2) throw new FrameError(`${name}.range 应写成 [下限, 上限]，例如 ['0 s', '2 s']`);
    const lo = constantQuantity(a.range[0]);
    const hi = constantQuantity(a.range[1]);
    if (!dimsEqual(lo.dims, hi.dims)) throw new FrameError(`${name}.range 两端的单位不一致：${describeDims(lo.dims)} 和 ${describeDims(hi.dims)}`);
    if (!(hi.value > lo.value)) throw new FrameError(`${name}.range 要从小到大`);
    if (a.log && !(lo.value > 0)) throw new FrameError(`${name} 是对数轴，range 必须是正数（这里下限是 ${lo.value}）`);
    return { lo: lo.value, hi: hi.value, dims: lo.dims, log: !!a.log };
  };
  const ax = axis('x', spec.x);
  const ay = axis('y', spec.y);
  // fraction of the way across the box (0 at the low end); NaN outside a log axis's domain
  const frac = (a: typeof ax, v: number) => (a.log ? (v > 0 ? Math.log(v / a.lo) / Math.log(a.hi / a.lo) : NaN) : (v - a.lo) / (a.hi - a.lo));
  const unfrac = (a: typeof ax, t: number) => (a.log ? a.lo * Math.pow(a.hi / a.lo, t) : a.lo + t * (a.hi - a.lo));
  const scale = (a: typeof ax, len: number, name: string): Scale => {
    const s = { dims: a.dims, page: 'mm' as PageUnit } as Scale;
    if (a.log) Object.defineProperty(s, 'factor', { get: () => noLength(name), enumerable: true });
    else s.factor = len / (a.hi - a.lo);
    return s;
  };
  const x = scale(ax, bw, 'x');
  const y = scale(ay, bh, 'y');
  return {
    x,
    y,
    yUp: true,
    box: { x0: bx, y0: by, x1: bx + bw, y1: by + bh },
    xRange: [ax.lo, ax.hi],
    yRange: [ay.lo, ay.hi],
    xLog: ax.log,
    yLog: ay.log,
    toPage: ([px, py]) => [bx + bw * frac(ax, px), by + bh * (1 - frac(ay, py))],
    fromPage: ([qx, qy]) => [unfrac(ax, (qx - bx) / bw), unfrac(ay, 1 - (qy - by) / bh)],
    lengthX: (v) => v * x.factor,
    lengthY: (v) => v * y.factor,
    angleToPage: (theta) => {
      if (ax.log || ay.log) throw new FrameError('对数坐标里方向没有固定的角度');
      if (!isDimensionless(x.dims) && !dimsEqual(x.dims, y.dims)) {
        throw new FrameError(`x 轴（${describeDims(x.dims)}）和 y 轴（${describeDims(y.dims)}）量纲不同，不能用角度表示方向`);
      }
      return (Math.atan2(-Math.sin(theta) * y.factor, Math.cos(theta) * x.factor) * 180) / Math.PI;
    },
  };
}

export function makeFrame(spec: FrameSpec): Frame {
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

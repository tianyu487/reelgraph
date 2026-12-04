/**
 * Coordinate frames: from physical coordinates (SI) to the page.
 *
 * The page is SVG: x to the right, y DOWN, rotation clockwise. Physics and maths
 * use y up and counter-clockwise angles. A frame with `yUp: true` takes the
 * physical convention: y up, angles counter-clockwise positive. Everything
 * before the renderer (expressions, object properties, dragging) uses the
 * frame's convention; this file is the one place that converts.
 */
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

export interface FrameSpec {
  /** Where the physical origin is, in page units. */
  origin: [number, number];
  /** One scale for both axes, or one per axis. */
  scale: string | { x: string; y: string };
  /** y up and counter-clockwise angles (the physical convention). Default false (page convention). */
  yUp?: boolean;
}

export interface Frame {
  x: Scale;
  y: Scale;
  yUp: boolean;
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

export function makeFrame(spec: FrameSpec): Frame {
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

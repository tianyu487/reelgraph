/**
 * Linear gradient paint for schematic objects (G41): a fill or stroke that changes colour along a line,
 * e.g. an SSP1-2.6 → SSP5-8.5 arrow from blue to red. Data never goes through a gradient: values in
 * colour go through a colour map and a colour bar (colormaps.ts), so objects that encode data refuse it.
 *
 * Spec (in `fill`, or `stroke` for line-like objects):
 *   { gradient: ['#c1', '#c2', …] | [{ at: 0..1, color }, …], from?, to?, space?: 'frame' | 'object' | 'page' }
 * - Colours: #rrggbb, #rgb or a palette name; opaque only (transparency is the object's `opacity`).
 *   A plain list spreads the stops evenly (k / (n − 1)); `at` must be non-decreasing (equal: a hard edge).
 *   Before the first and after the last stop the end colours continue (SVG spreadMethod pad).
 * - space 'frame' (default): `from`/`to` are points exactly like the object's own points (its frame,
 *   its units, anchors such as 'arrow.start'), so an arrow's gradient can reuse the arrow's ends.
 * - space 'object': `from`/`to` are fractions [u, v] of the object's own box (see ObjectBox): u along its
 *   width, v along its height, both 0..1; for a line or arrow u runs from its start to its end and v across
 *   it. Default from [0, 0.5] to [1, 0.5]: from the left (start) to the right (end), turning with the object.
 * - space 'page': page mm from the top-left of the page.
 * Colours are interpolated in sRGB, as SVG does by default; the output says so (color-interpolation="sRGB").
 *
 * In the scene an item carries `gradient` (SceneGradient: page-mm end points, stops, and the inverse of the
 * item's transform at the time it was made) and `fill` and/or `stroke` = `url(#<id>)`. The SVG has one
 * <linearGradient gradientUnits="userSpaceOnUse"> per id in <defs>, with the page coordinates written as they
 * are and `gradientTransform` undoing the item's own transform, so the gradient lies exactly where the page
 * coordinates say, and a transform added later (a `repeat` copy's shift) moves it with the copy.
 */
import type { Point } from './types';

export type Pt = readonly [number, number];
export type GradientSpace = 'frame' | 'object' | 'page';
export interface GradientStop {
  /** Position along from → to, 0..1. */
  at: number;
  color: string;
}
export interface GradientFill<P = Point> {
  gradient: readonly string[] | readonly GradientStop[];
  from?: P;
  to?: P;
  space?: GradientSpace;
  /** 'radial': circles about `from`, the last stop at the distance to `to` (in 'object' space by default from the centre to the right edge). */
  shape?: 'linear' | 'radial';
}

/** A stop after validation: offset 0..1, colour as lower-case #rrggbb. */
export interface ResolvedStop {
  offset: number;
  color: string;
}

/** What an item carries in the scene. */
export interface SceneGradient {
  /** Deterministic, content-addressed id: the same id always means the same definition. */
  id: string;
  /** From and to, page mm. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stops: ResolvedStop[];
  /** The inverse of the item's `transform` when the paint was made (SVG gradientTransform). */
  transform?: string;
  /** Circles about (x1, y1) out to (x2, y2) instead of lines across from → to. */
  radial?: boolean;
}

/** A gradient (not a plain colour string) in `fill` or `stroke`. */
export const isGradientFill = (f: unknown): f is GradientFill<unknown> => typeof f === 'object' && f !== null && !Array.isArray(f) && 'gradient' in (f as object);

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const KEYS = ['gradient', 'from', 'to', 'space', 'shape'];
const SPACES: GradientSpace[] = ['frame', 'object', 'page'];

/** A stop colour as lower-case #rrggbb, or null when it is not an opaque hex colour or palette name. */
export function stopColour(c: unknown, palette: Record<string, string> = {}): string | null {
  if (typeof c !== 'string') return null;
  const s = Object.prototype.hasOwnProperty.call(palette, c) ? palette[c] : c.trim();
  const m = HEX.exec(s);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return '#' + (h.length === 3 ? [...h].map((x) => x + x).join('') : h);
}

export interface GradientCheck {
  /** [path, message] pairs (Chinese), for build.ts's err(path, message). Empty when the spec is good. */
  errors: [string, string][];
  /** The stops, when they are valid. */
  stops?: ResolvedStop[];
  space: GradientSpace;
  /** For 'object' and 'page': the end points as numbers (fractions or page mm). For 'frame': left to point(). */
  from?: Pt;
  to?: Pt;
  radial?: boolean;
}

const pair = (p: unknown): p is readonly [number, number] => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === 'number' && Number.isFinite(x));

/**
 * Checks a gradient spec at `path` (e.g. 'objects.ssp.fill'). `palette` resolves names (build.ts's PALETTE).
 * In space 'frame' the caller resolves `from`/`to` with its own point(); this only checks they are given.
 */
export function checkGradientFill(spec: unknown, path: string, palette: Record<string, string> = {}): GradientCheck {
  const errors: [string, string][] = [];
  const out: GradientCheck = { errors, space: 'frame' };
  if (!isGradientFill(spec)) {
    errors.push([path, '渐变写成 { gradient: [颜色1, 颜色2, …], from, to }']);
    return out;
  }
  for (const k of Object.keys(spec)) if (!KEYS.includes(k)) errors.push([`${path}.${k}`, `渐变里没有 ${k}（可写 ${KEYS.join('、')}）`]);
  const space = spec.space ?? 'frame';
  if (!SPACES.includes(space as GradientSpace)) errors.push([`${path}.space`, `space 写 'frame'（对象所在坐标系，默认）、'object'（对象自身方框的比例 0–1）或 'page'（页面 mm）之一，现在是 ${JSON.stringify(space)}`]);
  else out.space = space as GradientSpace;
  if (spec.shape !== undefined && spec.shape !== 'linear' && spec.shape !== 'radial') errors.push([`${path}.shape`, `shape 写 'linear'（沿 from → to，默认）或 'radial'（以 from 为圆心、到 to 的距离为半径的同心圆），现在是 ${JSON.stringify(spec.shape)}`]);
  out.radial = spec.shape === 'radial';

  // stops
  const g = spec.gradient as unknown;
  if (!Array.isArray(g)) errors.push([`${path}.gradient`, 'gradient 是颜色列表：[颜色1, 颜色2, …] 或 [{ at: 0, color }, { at: 1, color }]']);
  else if (g.length < 2) errors.push([`${path}.gradient`, `渐变至少要两个颜色，现在 ${g.length} 个`]);
  else {
    const plain = g.every((x) => typeof x === 'string');
    const placed = g.every((x) => typeof x === 'object' && x !== null && !Array.isArray(x));
    if (!plain && !placed) errors.push([`${path}.gradient`, 'gradient 要么全写颜色（等距），要么全写 { at, color }，不能混用']);
    else {
      const stops: ResolvedStop[] = [];
      let ok = true;
      g.forEach((x, k) => {
        const p = `${path}.gradient[${k}]`;
        const raw = plain ? x : (x as { color?: unknown }).color;
        if (placed) for (const key of Object.keys(x as object)) if (key !== 'at' && key !== 'color') {
          errors.push([`${p}.${key}`, `渐变的颜色点只有 at 和 color，没有 ${key}`]);
          ok = false;
        }
        const c = stopColour(raw, palette);
        if (!c) {
          errors.push([plain ? p : `${p}.color`, `颜色 ${JSON.stringify(raw)} 不认识：写 #rrggbb、#rgb 或调色板名（${Object.keys(palette).join('、') || '无'}）；渐变只用不透明的颜色，透明度写对象的 opacity`]);
          ok = false;
        }
        let at = k / (g.length - 1);
        if (placed) {
          const a = (x as { at?: unknown }).at;
          if (typeof a !== 'number' || !Number.isFinite(a) || a < 0 || a > 1) {
            errors.push([`${p}.at`, `at 是颜色在 from → to 上的位置，要在 0 到 1 之间，现在是 ${JSON.stringify(a)}`]);
            ok = false;
          } else {
            at = a;
            const prev = stops[k - 1];
            if (prev && at < prev.offset) {
              errors.push([`${p}.at`, `at 要从小到大排列：${at} 小于前一个的 ${prev.offset}`]);
              ok = false;
            }
          }
        }
        stops.push({ offset: at, color: c ?? '' });
      });
      if (ok) out.stops = stops;
    }
  }

  // ends
  if (out.space === 'object') {
    // radial: from the box's centre out to the middle of its right edge
    const ends: [string, unknown, Pt][] = [['from', spec.from, out.radial ? [0.5, 0.5] : [0, 0.5]], ['to', spec.to, [1, 0.5]]];
    for (const [k, v, dflt] of ends) {
      if (v === undefined) out[k as 'from' | 'to'] = dflt;
      else if (!pair(v) || v.some((x) => x < 0 || x > 1)) errors.push([`${path}.${k}`, `space 为 'object' 时 ${k} 是对象方框内的比例 [u, v]，两个 0 到 1 之间的数（u 从左到右/从起点到终点，v 从上到下），现在是 ${JSON.stringify(v)}`]);
      else out[k as 'from' | 'to'] = v;
    }
  } else if (SPACES.includes(space as GradientSpace)) {
    for (const k of ['from', 'to'] as const) {
      const v = spec[k];
      if (v === undefined) errors.push([`${path}.${k}`, `space 为 '${space}' 时要写 ${k}（渐变从哪里到哪里）${space === 'frame' ? '：和对象自身的点写法一样' : ''}`]);
      else if (space === 'page') {
        if (!pair(v)) errors.push([`${path}.${k}`, `space 为 'page' 时 ${k} 是页面坐标 [x, y]（mm，从左上角起，y 向下），两个数，现在是 ${JSON.stringify(v)}`]);
        else out[k] = v;
      }
    }
  }
  if (out.from && out.to && same(out.from, out.to)) errors.push([`${path}.to`, 'from 和 to 是同一点，渐变没有方向']);
  return out;
}

const same = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;

/**
 * An object's own box, page mm: `start` is the middle of its left edge (a line's start), `end` the middle of
 * its right edge (a line's end), `v` its height as a vector from top to bottom. The point at fractions
 * [u, v] is (1 − u)·start + u·end + (v − ½)·v, so [0, ½] and [1, ½] are start and end exactly.
 */
export interface ObjectBox {
  start: Pt;
  end: Pt;
  v: Pt;
}

export const objectPoint = (b: ObjectBox, [s, t]: Pt): [number, number] => {
  const k = t - 0.5;
  return [(1 - s) * b.start[0] + s * b.end[0] + k * b.v[0], (1 - s) * b.start[1] + s * b.end[1] + k * b.v[1]];
};

/** A rectangle centred at (cx, cy), W × H mm, turned by `deg` (page degrees, clockwise as SVG rotate). */
export function boxOfRect(cx: number, cy: number, W: number, H: number, deg = 0): ObjectBox {
  if (!deg) return { start: [cx - W / 2, cy], end: [cx + W / 2, cy], v: [0, H] };
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { start: [cx - (W / 2) * c, cy - (W / 2) * s], end: [cx + (W / 2) * c, cy + (W / 2) * s], v: [-H * s, H * c] };
}

/** A line or arrow from p to q, `width` mm across (its widest part: the arrow head): u along it, v across. */
export function boxOfLine(p: Pt, q: Pt, width: number): ObjectBox {
  const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (!(L > 0)) throw new Error('线的起点和终点是同一点，无法确定渐变方向');
  // v points to the right of the direction of travel on the page (y down): the direction turned by +90°
  return { start: [p[0], p[1]], end: [q[0], q[1]], v: [(-(q[1] - p[1]) / L) * width, ((q[0] - p[0]) / L) * width] };
}

/** The axis-aligned box around points (polygons, circles: pass the box corners). */
export function boxOfPoints(ps: readonly Pt[]): ObjectBox {
  const xs = ps.map((p) => p[0]);
  const ys = ps.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const ym = (y0 + y1) / 2;
  return { start: [x0, ym], end: [x1, ym], v: [0, y1 - y0] };
}

/**
 * The inverse of an SVG transform list, written exactly (no matrix arithmetic): the operations reversed and
 * each one inverted with the very numbers of the original (translate(a b) → translate(-a -b), rotate(d [cx cy])
 * → rotate(-d [cx cy])). scale is inverted as 1/s written in full precision. Anything else is refused.
 */
export function inverseTransform(t: string): string {
  const ops = [...t.matchAll(/\s*([a-zA-Z]+)\s*\(([^)]*)\)\s*/g)];
  if (ops.map((m) => m[0]).join('') !== t) throw new Error(`无法读出变换 ${t}`);
  const neg = (x: string) => (x.startsWith('-') ? x.slice(1) : x === '0' ? '0' : '-' + x);
  return ops
    .reverse()
    .map((m) => {
      const args = m[2].trim().split(/[\s,]+/).filter(Boolean);
      if (args.some((a) => !Number.isFinite(Number(a)))) throw new Error(`无法读出变换 ${t}`);
      switch (m[1]) {
        case 'translate':
          return `translate(${neg(args[0])} ${neg(args[1] ?? '0')})`;
        case 'rotate':
          return `rotate(${[neg(args[0]), ...args.slice(1)].join(' ')})`;
        case 'scale': {
          const sx = Number(args[0]);
          const sy = args[1] === undefined ? sx : Number(args[1]);
          if (sx === 0 || sy === 0) throw new Error(`变换 ${t} 不可逆`);
          return `scale(${1 / sx} ${1 / sy})`;
        }
        default:
          throw new Error(`渐变不支持变换 ${m[1]}（${t}）`);
      }
    })
    .join(' ');
}

/** cyrb53: a 53-bit string hash (deterministic, no crypto needed). */
function hash53(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The definition's content, as written into the SVG (the id is a hash of it and of the object id). */
const defKey = (g: Omit<SceneGradient, 'id'>) => JSON.stringify([g.x1, g.y1, g.x2, g.y2, g.stops.map((s) => [s.offset, s.color]), g.transform ?? '']);

/**
 * The paint of one item of object `objectId`: from and to in page mm, `transform` the item's own transform.
 * Returns the `gradient` to put on the item and the `url(#id)` to use as its fill and/or stroke. The id is
 * content-addressed (object id + definition), so it is stable between builds, unique per distinct gradient,
 * and two diagrams on one HTML page (a video with two layers) can never point at each other's definition
 * with a different content. Throws (Chinese) when from and to coincide.
 */
export function gradientPaint(objectId: string, stops: readonly ResolvedStop[], from: Pt, to: Pt, transform?: string, radial = false): { gradient: SceneGradient; url: string } {
  if (same(from, to)) throw new Error(`${objectId}：渐变的 from 和 to 是同一点（${from[0]}, ${from[1]} mm），渐变没有方向`);
  if (stops.length < 2) throw new Error(`${objectId}：渐变至少要两个颜色`);
  const body: Omit<SceneGradient, 'id'> = {
    x1: from[0],
    y1: from[1],
    x2: to[0],
    y2: to[1],
    stops: stops.map((s) => ({ offset: s.offset, color: s.color })),
    ...(transform ? { transform: inverseTransform(transform) } : {}),
    ...(radial ? { radial: true } : {}),
  };
  const safe = objectId.replace(/[^A-Za-z0-9_-]/g, '_');
  const id = `rg-grad-${safe}-${hash53(objectId + '\u0000' + defKey(body))}`;
  return { gradient: { id, ...body }, url: `url(#${id})` };
}

/** Full precision number for coordinates (the page coordinates are written as they are, not rounded). */
const num = (x: number) => (Object.is(x, -0) ? '0' : String(x));

/** One <linearGradient> element. */
export function gradientSvg(g: SceneGradient): string {
  const stops = g.stops.map((s) => `<stop offset="${num(s.offset)}" stop-color="${s.color}"/>`).join('');
  if (g.radial)
    return (
      `<radialGradient id="${g.id}" gradientUnits="userSpaceOnUse" cx="${num(g.x1)}" cy="${num(g.y1)}" r="${num(Math.hypot(g.x2 - g.x1, g.y2 - g.y1))}"` +
      `${g.transform ? ` gradientTransform="${g.transform}"` : ''} spreadMethod="pad" color-interpolation="sRGB">${stops}</radialGradient>`
    );
  return (
    `<linearGradient id="${g.id}" gradientUnits="userSpaceOnUse" x1="${num(g.x1)}" y1="${num(g.y1)}" x2="${num(g.x2)}" y2="${num(g.y2)}"` +
    `${g.transform ? ` gradientTransform="${g.transform}"` : ''} spreadMethod="pad" color-interpolation="sRGB">${stops}</linearGradient>`
  );
}

/**
 * The <defs> for every gradient used by `items` (each id once), or '' when there is none. Two items with the
 * same id must carry the same definition (they do when made by gradientPaint); otherwise this throws.
 */
export function gradientDefs(items: readonly { gradient?: SceneGradient }[]): string {
  const seen = new Map<string, string>();
  for (const i of items) {
    if (!i.gradient) continue;
    const svg = gradientSvg(i.gradient);
    const had = seen.get(i.gradient.id);
    if (had !== undefined && had !== svg) throw new Error(`渐变 ${i.gradient.id} 有两个不同的定义`);
    seen.set(i.gradient.id, svg);
  }
  return seen.size ? `<defs>${[...seen.values()].join('')}</defs>` : '';
}

/** The stop colours (for audits: text over a gradient must be read against every one of them). */
export const gradientColours = (g: SceneGradient) => [...new Set(g.stops.map((s) => s.color))];

/**
 * Which object types may take a gradient. Schematic shapes: their `fill`. Line-like ones: their `stroke`
 * (the shaft) and, with it, the fill of their arrow heads. Everything that encodes data refuses it.
 */
export const GRADIENT_FILL = ['rect', 'circle', 'ellipse', 'polyline', 'node'] as const;
export const GRADIENT_STROKE = ['line', 'polyline', 'vector', 'connector', 'arc'] as const;
/** The error for an object type that may not take one (`where`: 'fill' or 'stroke'). */
export function gradientRefused(type: string, where: 'fill' | 'stroke' = 'fill'): string | null {
  const ok = (where === 'fill' ? GRADIENT_FILL : GRADIENT_STROKE) as readonly string[];
  if (ok.includes(type)) return null;
  const data = ['points', 'dataLine', 'bars', 'histogram', 'band', 'heatmap', 'boxplot', 'summary', 'contour', 'colorbar', 'significance', 'span', 'legend'];
  if (data.includes(type))
    return `${type} 表示数据，不能用渐变${where === 'fill' ? '填充' : '描边'}：颜色表示数值要用色表（colormap / colorBy）并配色条，分组用不同的颜色`;
  return `${type} 不能用渐变${where === 'fill' ? '填充' : '描边'}（可以${where === 'fill' ? '填充' : '描边'}的：${ok.join('、')}）`;
}

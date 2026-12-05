/**
 * From a diagram description to SVG paths.
 *
 * `compileDiagram` checks everything once: the parameter model, every property
 * of every object (with the dimension it must have), anchors, data. Problems
 * are collected with their place, e.g. `objects.block.center[0]：需要 长度`.
 *
 * `buildScene` then draws the diagram at a time t: plain path data in page mm,
 * the anchors of every object, bounding boxes, and the result of every check.
 * Text and formulas are glyph outlines too, so the result needs no fonts.
 */
import {
  compileModel,
  describeDims,
  dimsEqual,
  formatTemplate,
  formatValue,
  makeFrame,
  parseScale,
  parseUnit,
  toSI,
  type CompiledModel,
  type Dims,
  type Frame,
  type ModelExpression,
  type FitInfo,
} from '../expr';
import { typeset } from './math';
import { sampleCurve } from './sample';
import { n, polyline } from './svgpath';
import { familyName, shapeText } from './text';
import type { Check, DataTable, DiagramAsset, DiagramObject, Expr, Point, Shape, Style, TextStyle } from './types';

export const PT = 25.4 / 72;
const LENGTH: Dims = [1, 0, 0, 0, 0, 0, 0];
const NONE: Dims = [0, 0, 0, 0, 0, 0, 0];
const TIME: Dims = [0, 0, 1, 0, 0, 0, 0];
/** Curves are drawn within this distance of the true curve, in page mm. */
export const CURVE_TOLERANCE = 0.01;
/** Largest difference on the page (mm) between drawings from an ODE solution and one at a tenth of its tolerance. */
export const ODE_PAGE_TOLERANCE = 0.01;

/** How a check is named in messages: checks[2], or the automatic accuracy check. */
export const checkName = (index: number) => (index < 0 ? '自动的微分方程精度自检' : `checks[${index}]`);

/** Largest distance from a point of polyline a to polyline b (one direction of the Hausdorff distance). */
function polylineDistance(a: [number, number][], b: [number, number][]): number {
  if (!a.length || !b.length) return a.length || b.length ? Infinity : 0;
  // long polylines: every segment of b against a subsample of a (smooth at this scale)
  const step = Math.max(1, Math.floor(a.length / 400));
  const idx: number[] = [];
  for (let i = 0; i < a.length; i += step) idx.push(i);
  if (idx[idx.length - 1] !== a.length - 1) idx.push(a.length - 1);
  let worst = 0;
  for (const i of idx) {
    const [px, py] = a[i];
    let best = b.length === 1 ? Math.hypot(px - b[0][0], py - b[0][1]) : Infinity;
    for (let j = 0; j + 1 < b.length && best > 0; j++) {
      const [x0, y0] = b[j];
      const dx = b[j + 1][0] - x0, dy = b[j + 1][1] - y0;
      const L = dx * dx + dy * dy;
      const u = L > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
      best = Math.min(best, Math.hypot(px - x0 - u * dx, py - y0 - u * dy));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

/** Okabe–Ito colours, distinguishable with colour vision deficiency. */
export const PALETTE: Record<string, string> = {
  black: '#000000',
  orange: '#E69F00',
  sky: '#56B4E9',
  green: '#009E73',
  yellow: '#F0E442',
  blue: '#0072B2',
  red: '#D55E00',
  purple: '#CC79A7',
  gray: '#999999',
};
const colour = (c: string | undefined) => (c ? (PALETTE[c] ?? c) : undefined);

export interface Item {
  /** The object it belongs to. */
  id: string;
  aux?: boolean;
  /** Path data in page mm (before `transform`). */
  d?: string;
  /** Raw SVG content (a typeset formula). */
  body?: string;
  transform?: string;
  stroke?: string;
  fill?: string;
  /** Text colour for formula bodies (they use currentColor). */
  color?: string;
  /** The text an outline was made from, placed character by character (exports that keep text as text). */
  text?: { content: string; xs: number[]; family: string; weight: number; size: number };
  /** Line width in mm. */
  width?: number;
  dash?: string;
  opacity?: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface CheckResult {
  /** Index in the diagram's `checks`; negative for checks added automatically (see `odeAccuracy`). */
  index: number;
  kind: Check['kind'] | 'odeAccuracy';
  /** Objects the result is about, when the check does not name them itself. */
  objects?: string[];
  ok: boolean;
  message: string;
  /**
   * How far from failing, page mm (negative: failing by that much). Geometric checks
   * only; scans use it to find the worst moment between samples.
   */
  margin?: number;
}

export interface Scene {
  width: number;
  height: number;
  items: Item[];
  anchors: Record<string, [number, number]>;
  boxes: Record<string, Box>;
  checks: CheckResult[];
  /** Problems found while drawing at this time (a value out of its domain…). */
  errors: string[];
  /** Outlines of objects as polylines (page mm), for pointOn. */
  paths: Record<string, [number, number][][]>;
  /** Every text size used, in pt (formulas included). For journal presets. */
  textSizes: number[];
}

type Values = Record<string, number>;
type Anchors = Record<string, [number, number]>;
type Num = (v: Values) => number;
type Pt = (v: Values, a: Anchors) => [number, number];

interface Out {
  item(i: Omit<Item, 'id'>): void;
  /** The object's outline as a polyline, for points placed on it (pointOn). */
  path(points: (readonly [number, number])[]): void;
  textSize(pt: number): void;
  anchor(name: string, p: [number, number]): void;
  extend(points: (readonly [number, number])[], pad?: number): void;
  box(b: Box): void;
}

interface CompiledObject {
  id: string;
  /** Objects whose anchors or outline it uses. */
  deps: string[];
  aux: boolean;
  draw: (v: Values, a: Anchors, out: Out) => void;
  /** Model names its own properties read (not through other objects). */
  reads: string[];
}

/** What an object depends on, through its own expressions and the objects it is attached to. */
export interface ObjectInfo {
  /** Parameters (direct or through derived quantities and other objects). */
  params: string[];
  /** Model names its own properties read directly. */
  reads: string[];
  /** Objects it uses, directly or indirectly. */
  uses: string[];
  usesTime: boolean;
  /** Parameter named by the object's drag hint. */
  drag?: string;
}

/** What a check depends on. */
export interface CheckInfo {
  index: number;
  /** Objects it looks at (with what they are attached to). */
  objects: string[];
  params: string[];
  usesTime: boolean;
}

export interface CompiledDiagram {
  asset: DiagramAsset;
  errors: string[];
  model: CompiledModel;
  objects: CompiledObject[];
  checks: ((v: Values, scene: Scene) => CheckResult)[];
  /** Every text template, so their characters can be loaded before drawing. */
  texts: string[];
  /** Has formulas: the formula engine must be loaded. */
  hasMath: boolean;
  /** Dependencies of every object that compiled. */
  info: Record<string, ObjectInfo>;
  /** Dependencies of every compiled check, in the order of `checks`. */
  checkInfo: CheckInfo[];
  /** Internal: where pointOn reads outlines while a scene is built. */
  bindPaths(paths: Record<string, [number, number][][]>): void;
  /** Internal: objects the checks look at (filled on first use). */
  checkObjects?: Set<string>;
  /** Internal: the last drawing of each object that does not change with time, with the parameter values it was drawn for. */
  drawCache?: Map<string, { key: number[]; items: Item[]; textSizes: number[]; anchors: [string, [number, number]][]; paths?: [number, number][][]; box: Box | null }>;
  /** Times of a strobe figure (seconds), from the values at the static time. */
  snapshotTimes?: (v: Values) => number[];
}

const ANCHOR = /^([\p{L}_][\p{L}\p{N}_]*)\.([\p{L}_][\p{L}\p{N}_]*)$/u;

function intersects(a: Box, b: Box) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

export function compileDiagram(asset: DiagramAsset): CompiledDiagram {
  const errors: string[] = [];
  const err = (path: string, message: string) => errors.push(`${path}：${message}`);
  const texts: string[] = [];
  let hasMath = false;

  if (asset.schema !== 1) err('schema', `不认识的格式版本 ${JSON.stringify(asset.schema)}，当前版本是 1`);
  const size = asset.size ?? { width: 0, height: 0, unit: 'mm' };
  if (!(size.width > 0 && size.height > 0)) err('size', '画幅的宽和高必须是正数');
  if (size.unit !== 'mm') err('size.unit', '画幅单位目前只支持 mm');

  const model = compileModel({ params: asset.params, derived: asset.derived, odes: asset.odes, fits: asset.fits, data: asset.data });
  model.errors.forEach((e) => errors.push(e.message));
  /** Whether a quantity comes from a differential equation (directly or through others). */
  const memo = new Map<string, boolean>();
  const fromOde = (name: string): boolean => {
    if (memo.has(name)) return memo.get(name)!;
    memo.set(name, false);
    const q = model.quantities.get(name);
    const r = !!q && (q.kind === 'state' || q.kind === 'event' || q.reads.some(fromOde));
    memo.set(name, r);
    return r;
  };
  /** Objects drawn from an ODE solution without reading it at the current time (curves over t). */
  const odeDrawn = new Set<string>();

  const frames = new Map<string, Frame>();
  frames.set('page', makeFrame({ origin: [0, 0], scale: '1 mm = 1 mm' }));
  for (const [name, spec] of Object.entries(asset.frames ?? {})) {
    try {
      frames.set(name, makeFrame(spec));
    } catch (e) {
      err(`frames.${name}`, e instanceof Error ? e.message : String(e));
    }
  }

  const style = asset.style ?? {};
  const textSize = (style.textSize ?? 9) * PT;

  // ---- property compilers ---------------------------------------------------
  const expressions: ModelExpression[] = [];
  /** While an object compiles: the model names its properties read. */
  let collect: Set<string> | null = null;
  /** Outlines of the scene being built, for pointOn. */
  let livePaths: Record<string, [number, number][][]> = {};
  const scalar = (path: string, e: Expr | undefined, dims: Dims, fallback?: number, unitHint = 'cm'): Num | null => {
    if (e === undefined) {
      if (fallback !== undefined) return () => fallback;
      err(path, `缺少这一项（需要 ${describeDims(dims)}）`);
      return null;
    }
    if (typeof e === 'number') {
      if (!Number.isFinite(e)) {
        err(path, '不是有限的数');
        return null;
      }
      if (e !== 0 && !dimsEqual(dims, NONE)) {
        err(path, `${e} 缺少单位：这里需要 ${describeDims(dims)}，例如 '${e} ${dimsEqual(dims, LENGTH) ? unitHint : '…'}'`);
        return null;
      }
      return () => e;
    }
    if (typeof e !== 'string') {
      err(path, '应是数字或表达式字符串');
      return null;
    }
    const x = model.expression(path, e);
    expressions.push(x);
    x.reads.forEach((r) => collect?.add(r));
    x.errors.forEach((m) => errors.push(m.message));
    if (x.errors.length || !x.type) return null;
    if (x.type.kind !== 'num' || !dimsEqual(x.type.dims, dims)) {
      err(path, `需要 ${describeDims(dims)}，这里是 ${x.type.kind === 'num' ? describeDims(x.type.dims) : '真假判断'}`);
      return null;
    }
    return (v) => x.run(v) as number;
  };

  const frameOf = (path: string, name: string | undefined): Frame | null => {
    const f = frames.get(name ?? 'page');
    if (!f) err(`${path}.frame`, `没有名为 ${name} 的坐标系`);
    return f ?? null;
  };

  const isotropic = (path: string, f: Frame, what: string) => {
    if (!dimsEqual(f.x.dims, f.y.dims) || Math.abs(f.x.factor - f.y.factor) > 1e-12 * f.x.factor) {
      err(path, `${what}需要 x、y 两个方向比例相同的坐标系`);
      return false;
    }
    return true;
  };

  /** A length in a frame (uses the x scale; checked isotropic where it matters). */
  const pageLength = (path: string, e: Expr | undefined, f: Frame, fallbackMm?: number): Num | null => {
    const s = scalar(path, e, f.x.dims, fallbackMm === undefined ? undefined : fallbackMm / f.x.factor);
    return s && ((v) => s(v) * f.x.factor);
  };

  const point = (path: string, p: Point | undefined, f: Frame, deps: string[]): Pt | null => {
    if (p === undefined) {
      err(path, '缺少这个点');
      return null;
    }
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      const on = (p as { on?: unknown }).on;
      if (typeof on !== 'string' || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(on)) {
        err(`${path}.on`, "要写出点所在的对象，例如 pointOn('track', 's')");
        return null;
      }
      const s = scalar(`${path}.s`, (p as { s?: Expr }).s, NONE);
      if (!s) return null;
      deps.push(on);
      return (v) => {
        const u = s(v);
        if (!(u >= -1e-12 && u <= 1 + 1e-12)) throw new Error(`${path}.s：位置参数要在 0 到 1 之间，现在是 ${u}`);
        const pieces = livePaths[on];
        if (!pieces?.length) throw new Error(`${path}：${on} 没有可以放点的轮廓（直线、折线、矩形、圆、圆弧、地面、曲线才有）`);
        return pointAlong(pieces, Math.min(1, Math.max(0, u)));
      };
    }
    if (typeof p === 'string') {
      const m = ANCHOR.exec(p);
      if (!m) {
        err(path, `"${p}" 不是锚点（写成 对象.锚点，例如 block.left），点也可以写成 [x, y]`);
        return null;
      }
      deps.push(m[1]);
      return (_v, a) => {
        const q = a[p];
        if (!q) throw new Error(`${path}：${m[1]} 没有锚点 ${m[2]}`);
        return q;
      };
    }
    if (!Array.isArray(p) || p.length !== 2) {
      err(path, '点要写成 [x, y] 或 对象.锚点');
      return null;
    }
    const hint = f === frames.get('page') ? 'mm' : 'cm';
    const x = scalar(`${path}[0]`, p[0], f.x.dims, undefined, hint);
    const y = scalar(`${path}[1]`, p[1], f.y.dims, undefined, hint);
    return x && y ? (v) => f.toPage([x(v), y(v)]) : null;
  };

  const angle = (path: string, e: Expr | undefined, fallback?: number) => scalar(path, e, NONE, fallback);

  const strokeStyle = (o: Style, defaults: Partial<Item> = {}): Partial<Item> => ({
    stroke: colour(o.stroke ?? style.stroke) ?? '#000000',
    width: (o.width ?? style.width ?? 0.5) * PT,
    dash: o.dash === true ? `${n(4 * PT)} ${n(2.5 * PT)}` : typeof o.dash === 'string' ? o.dash : undefined,
    opacity: o.opacity ?? style.opacity,
    fill: colour(o.fill) ?? 'none',
    ...defaults,
  });

  // ---- text ---------------------------------------------------------------------
  const textOf = (path: string, template: string | undefined) => {
    if (template === undefined) return null;
    if (typeof template !== 'string') {
      err(path, '文字应是字符串');
      return null;
    }
    texts.push(template);
    const parts = splitMath(template);
    if (parts.length > 1) hasMath = true;
    if (parts.length % 2 === 0) err(path, '$ 没有成对出现（文字里的 $ 请写成 \\$）');
    // placeholders (outside formulas) are checked against the model now, filled in when drawing
    for (const m of parts.filter((_, i) => i % 2 === 0).join(' ').matchAll(/\{([^{}]*)\}/g)) {
      const name = /^\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(m[1])?.[1];
      if (name && !model.quantities.has(name) && !model.fits.has(name)) err(path, `占位符 {${m[1]}} 里的 ${name} 不存在`);
      else if (name) collect?.add(name);
    }
    return template;
  };

  /** Lays out one line: plain text in the bundled font, $…$ as formulas. */
  const drawText = (
    template: string,
    v: Values,
    at: [number, number],
    ts: TextStyle,
    out: Out,
    defaults: { anchor?: TextStyle['anchor']; baseline?: TextStyle['baseline'] } = {},
  ): Box => {
    const size = ts.size !== undefined ? ts.size * PT : textSize;
    const weight = ts.weight ?? 400;
    const color = colour(ts.color) ?? colour(style.stroke) ?? '#000000';
    // placeholders are filled in plain text only: inside $…$ braces belong to TeX
    const segments = splitMath(template).map((seg, i) => (i % 2 === 0 ? formatTemplate(seg, model, v) : seg));
    const pieces: { kind: 'text' | 'math'; width: number; ascent: number; descent: number; d?: string; body?: string; scale?: number; content?: string; xs?: number[] }[] = [];
    out.textSize(size / PT);
    segments.forEach((seg, i) => {
      if (!seg) return;
      if (i % 2 === 1) {
        const box = typeset(seg);
        const s = size / 1000;
        pieces.push({ kind: 'math', width: box.width * s, ascent: box.ascent * s, descent: box.descent * s, body: box.body, scale: s });
      } else {
        const shaped = shapeText(seg, { family: ts.family ?? 'sans', weight, size });
        pieces.push({ kind: 'text', width: shaped.width, ascent: shaped.ascent * 0.8, descent: shaped.descent * 0.7, d: shaped.d, content: seg, xs: shaped.xs });
      }
    });
    const width = pieces.reduce((s, p) => s + p.width, 0);
    const ascent = Math.max(0, ...pieces.map((p) => p.ascent));
    const descent = Math.max(0, ...pieces.map((p) => p.descent));
    const anchor = ts.anchor ?? defaults.anchor ?? 'start';
    const baseline = ts.baseline ?? defaults.baseline ?? 'middle';
    const x0 = at[0] - (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0);
    const by =
      baseline === 'baseline' ? at[1] : baseline === 'top' ? at[1] + ascent : baseline === 'bottom' ? at[1] - descent : at[1] + (ascent - descent) / 2;
    let x = x0;
    for (const p of pieces) {
      if (p.kind === 'text') {
        if (p.d) {
          out.item({
            d: p.d,
            transform: `translate(${n(x)} ${n(by)})`,
            fill: color,
            text: { content: p.content!, xs: p.xs!, family: familyName(ts.family ?? 'sans'), weight, size },
          });
        }
      } else {
        out.item({ body: p.body, transform: `translate(${n(x)} ${n(by)}) scale(${n(p.scale!)})`, color, fill: color });
      }
      x += p.width;
    }
    const box = { x0, y0: by - ascent, x1: x0 + width, y1: by + descent };
    out.box(box);
    return box;
  };

  // ---- geometry helpers -----------------------------------------------------------
  const arrowHead = (tip: [number, number], from: [number, number], w: number, out: Out, colourOf: string) => {
    const len = Math.max(1.6, 6 * w);
    const dx = tip[0] - from[0];
    const dy = tip[1] - from[1];
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;
    const half = len * 0.32;
    const base: [number, number] = [tip[0] - ux * len, tip[1] - uy * len];
    const pts: [number, number][] = [tip, [base[0] - uy * half, base[1] + ux * half], [base[0] + uy * half, base[1] - ux * half]];
    out.item({ d: polyline(pts, true), fill: colourOf, stroke: 'none' });
    out.extend(pts);
    return base; // where the shaft should end
  };

  const drawLine = (a: [number, number], b: [number, number], arrow: string | undefined, st: Partial<Item>, out: Out) => {
    let s = a;
    let e = b;
    if (arrow === 'end' || arrow === 'both') e = arrowHead(b, a, st.width!, out, st.stroke!);
    if (arrow === 'start' || arrow === 'both') s = arrowHead(a, b, st.width!, out, st.stroke!);
    out.item({ ...st, d: polyline([s, e]), fill: 'none' });
    out.extend([a, b], st.width! / 2);
  };

  // ---- objects -------------------------------------------------------------------------
  const objects: CompiledObject[] = [];
  const tables = asset.data ?? {};
  for (const [name, table] of Object.entries(tables)) {
    if (table?.type !== 'table' || typeof table.columns !== 'object') err(`data.${name}`, '数据要用 csv(...) 生成');
  }

  const column = (path: string, table: DataTable | undefined, col: string, dims: Dims): number[] | null => {
    if (!table) return null;
    const c = table.columns[col];
    if (!c) {
      err(path, `数据里没有 "${col}" 列（有：${Object.keys(table.columns).join('、')}）`);
      return null;
    }
    let u;
    try {
      u = parseUnit(c.unit);
    } catch (e) {
      err(path, e instanceof Error ? e.message : String(e));
      return null;
    }
    if (!dimsEqual(u.dims, dims)) {
      err(path, `"${col}" 列是 ${describeDims(u.dims)}，坐标轴需要 ${describeDims(dims)}`);
      return null;
    }
    return c.values.map((x) => toSI(x, u));
  };

  type Draw = CompiledObject['draw'];
  // (the switch keeps the indentation it had inside the object loop)
  const compileShape = (path: string, o: Shape, f: Frame, deps: string[], st: Partial<Item>): Draw | null => {
    let draw: Draw | null = null;
    switch (o.type) {
      case 'line': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        if (a && b)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q = b(v, an);
            drawLine(p, q, o.arrow, st, out);
            out.path([p, q]);
            out.anchor('start', p);
            out.anchor('end', q);
            out.anchor('mid', [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          };
        break;
      }
      case 'polyline': {
        const pts = (o.points ?? []).map((p, i) => point(`${path}.points[${i}]`, p, f, deps));
        if (pts.length < 2) err(`${path}.points`, '至少要两个点');
        if (pts.every(Boolean))
          draw = (v, an, out) => {
            const ps = pts.map((p) => p!(v, an));
            out.item({ ...st, d: polyline(ps, o.closed) });
            out.path(o.closed ? [...ps, ps[0]] : ps);
            out.extend(ps, st.width! / 2);
            ps.forEach((p, i) => out.anchor(`p${i}`, p));
            out.anchor('start', ps[0]);
            out.anchor('end', ps[ps.length - 1]);
          };
        break;
      }
      case 'rect': {
        const c = point(`${path}.center`, o.center, f, deps);
        const w = scalar(`${path}.size[0]`, o.size?.[0], f.x.dims);
        const h = scalar(`${path}.size[1]`, o.size?.[1], f.y.dims);
        const rot = angle(`${path}.rotate`, o.rotate, 0);
        const rad = o.radius === undefined ? () => 0 : pageLength(`${path}.radius`, o.radius, f);
        if (o.rotate !== undefined) isotropic(`${path}.rotate`, f, '旋转');
        if (c && w && h && rot && rad)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const W = w(v) * f.x.factor;
            const H = h(v) * f.y.factor;
            const deg = o.rotate === undefined ? 0 : f.angleToPage(rot(v));
            const r = Math.min(rad(v), W / 2, H / 2);
            const d =
              r > 0
                ? `M${n(-W / 2 + r)} ${n(-H / 2)}H${n(W / 2 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(W / 2)} ${n(-H / 2 + r)}V${n(H / 2 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(W / 2 - r)} ${n(H / 2)}H${n(-W / 2 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(-W / 2)} ${n(H / 2 - r)}V${n(-H / 2 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(-W / 2 + r)} ${n(-H / 2)}Z`
                : `M${n(-W / 2)} ${n(-H / 2)}H${n(W / 2)}V${n(H / 2)}H${n(-W / 2)}Z`;
            out.item({ ...st, d, transform: `translate(${n(cx)} ${n(cy)})${deg ? ` rotate(${n(deg)})` : ''}` });
            const t = (deg * Math.PI) / 180;
            const at = (dx: number, dy: number): [number, number] => [cx + dx * Math.cos(t) - dy * Math.sin(t), cy + dx * Math.sin(t) + dy * Math.cos(t)];
            const corners = [at(-W / 2, -H / 2), at(W / 2, -H / 2), at(W / 2, H / 2), at(-W / 2, H / 2)];
            out.extend(corners, st.width! / 2);
            out.path([...corners, corners[0]]);
            out.anchor('center', [cx, cy]);
            out.anchor('left', at(-W / 2, 0));
            out.anchor('right', at(W / 2, 0));
            out.anchor('top', at(0, -H / 2));
            out.anchor('bottom', at(0, H / 2));
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'circle': {
        const c = point(`${path}.center`, o.center, f, deps);
        const r = pageLength(`${path}.r`, o.r, f);
        isotropic(path, f, '圆');
        if (c && r)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const R = r(v);
            out.item({ ...st, d: `M${n(cx - R)} ${n(cy)}A${n(R)} ${n(R)} 0 1 0 ${n(cx + R)} ${n(cy)}A${n(R)} ${n(R)} 0 1 0 ${n(cx - R)} ${n(cy)}Z` });
            out.extend([[cx - R, cy - R], [cx + R, cy + R]], st.width! / 2);
            out.path(arcPoints(cx, cy, R, 0, 2 * Math.PI, 1));
            out.anchor('center', [cx, cy]);
            out.anchor('left', [cx - R, cy]);
            out.anchor('right', [cx + R, cy]);
            out.anchor('top', [cx, cy - R]);
            out.anchor('bottom', [cx, cy + R]);
          };
        break;
      }
      case 'arc':
      case 'angle': {
        const c = point(`${path}.${o.type === 'arc' ? 'center' : 'at'}`, o.type === 'arc' ? o.center : o.at, f, deps);
        const r = pageLength(`${path}.r`, o.r, f);
        const a0 = angle(`${path}.from`, o.from);
        const a1 = angle(`${path}.to`, o.to);
        const text = o.type === 'angle' ? textOf(`${path}.text`, o.text) : null;
        isotropic(path, f, '圆弧');
        if (c && r && a0 && a1)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const R = r(v);
            const t0 = a0(v);
            const t1 = a1(v);
            const sy = f.yUp ? -1 : 1;
            const at = (t: number, rr = R): [number, number] => [cx + rr * Math.cos(t), cy + sy * rr * Math.sin(t)];
            const p0 = at(t0);
            const p1 = at(t1);
            const large = Math.abs(t1 - t0) > Math.PI ? 1 : 0;
            // increasing angle is counter-clockwise on screen when y is up (SVG sweep 0)
            const sweep = (t1 > t0) === !f.yUp ? 1 : 0;
            const pts: [number, number][] = [p0, p1, [cx, cy]];
            for (let k = Math.ceil(Math.min(t0, t1) / (Math.PI / 2)); k * (Math.PI / 2) <= Math.max(t0, t1); k++) pts.push(at(k * (Math.PI / 2)));
            if (o.type === 'arc') {
              out.item({ ...st, d: `M${n(p0[0])} ${n(p0[1])}A${n(R)} ${n(R)} 0 ${large} ${sweep} ${n(p1[0])} ${n(p1[1])}`, fill: 'none' });
              out.extend(pts.slice(0, 2).concat(pts.slice(3)), st.width! / 2);
              out.path(arcPoints(cx, cy, R, t0, t1, sy));
              out.anchor('center', [cx, cy]);
              out.anchor('start', p0);
              out.anchor('end', p1);
            } else {
              out.item({ ...st, d: `M${n(p0[0])} ${n(p0[1])}A${n(R)} ${n(R)} 0 ${large} ${sweep} ${n(p1[0])} ${n(p1[1])}`, fill: 'none' });
              out.extend(pts, 0);
              out.anchor('at', [cx, cy]);
              if (text) drawText(text, v, at((t0 + t1) / 2, R + 2.2), o, out, { anchor: 'middle' });
            }
          };
        break;
      }
      case 'spring': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const w = pageLength(`${path}.diameter`, o.diameter, f);
        const lead = o.lead === undefined ? null : pageLength(`${path}.lead`, o.lead, f);
        const coils = o.coils ?? 8;
        if (!Number.isInteger(coils) || coils < 1) err(`${path}.coils`, '圈数必须是正整数');
        if (a && b && w)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q = b(v, an);
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            const ux = (q[0] - p[0]) / L;
            const uy = (q[1] - p[1]) / L;
            const ld = lead ? lead(v) : 0.1 * L;
            if (!(L > 2 * ld)) throw new Error(`${path}：弹簧两端距离（${n(L)} mm）不够画出两端的直段`);
            const W = w(v) / 2;
            const pts: [number, number][] = [p, [p[0] + ux * ld, p[1] + uy * ld]];
            const zl = L - 2 * ld;
            for (let k = 0; k < 2 * coils; k++) {
              const s = ld + (zl * (k + 0.5)) / (2 * coils);
              const side = k % 2 === 0 ? 1 : -1;
              pts.push([p[0] + ux * s - uy * W * side, p[1] + uy * s + ux * W * side]);
            }
            pts.push([q[0] - ux * ld, q[1] - uy * ld], q);
            out.item({ ...st, d: polyline(pts), fill: 'none' });
            out.extend(pts, st.width! / 2);
            out.anchor('start', p);
            out.anchor('end', q);
          };
        break;
      }
      case 'ground': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const spacing = pageLength(`${path}.spacing`, o.spacing, f, 1.5);
        const depth = pageLength(`${path}.depth`, o.depth, f, 1.5);
        if (a && b && spacing && depth)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q = b(v, an);
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            const ux = (q[0] - p[0]) / L;
            const uy = (q[1] - p[1]) / L;
            // right of the direction from → to, as seen on the page (y down)
            const side = o.side === 'left' ? -1 : 1;
            const nx = -uy * side;
            const ny = ux * side;
            const gap = spacing(v);
            const dep = depth(v);
            const strokes: string[] = [polyline([p, q])];
            const pts: [number, number][] = [p, q];
            for (let s = gap / 2; s <= L + 1e-9; s += gap) {
              const s0: [number, number] = [p[0] + ux * s, p[1] + uy * s];
              const s1: [number, number] = [s0[0] + (nx - ux) * dep * Math.SQRT1_2, s0[1] + (ny - uy) * dep * Math.SQRT1_2];
              strokes.push(polyline([s0, s1]));
              pts.push(s1);
            }
            out.item({ ...st, d: strokes.join(''), fill: 'none' });
            out.path([p, q]);
            out.extend(pts, st.width! / 2);
            out.anchor('start', p);
            out.anchor('end', q);
            out.anchor('mid', [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          };
        break;
      }
      case 'guide': {
        if ((o.x === undefined) === (o.y === undefined)) {
          err(path, '参考线要写 x（竖线）或 y（横线）之一');
          break;
        }
        const vertical = o.x !== undefined;
        const pos = vertical ? scalar(`${path}.x`, o.x, f.x.dims) : scalar(`${path}.y`, o.y, f.y.dims);
        const along = vertical ? f.y.dims : f.x.dims;
        const ext = o.extent ? [scalar(`${path}.extent[0]`, o.extent[0], along), scalar(`${path}.extent[1]`, o.extent[1], along)] : null;
        const text = textOf(`${path}.text`, o.text);
        const gst = { ...st, dash: o.dash === false ? undefined : (st.dash ?? `${n(3 * PT)} ${n(2 * PT)}`) };
        if (pos && (!ext || (ext[0] && ext[1])))
          draw = (v, an, out) => {
            let p: [number, number];
            let q: [number, number];
            if (vertical) {
              const x = f.toPage([pos(v), 0])[0];
              p = ext ? [x, f.toPage([0, ext[0]!(v)])[1]] : [x, 0];
              q = ext ? [x, f.toPage([0, ext[1]!(v)])[1]] : [x, size.height];
            } else {
              const y = f.toPage([0, pos(v)])[1];
              p = ext ? [f.toPage([ext[0]!(v), 0])[0], y] : [0, y];
              q = ext ? [f.toPage([ext[1]!(v), 0])[0], y] : [size.width, y];
            }
            out.item({ ...gst, d: polyline([p, q]), fill: 'none' });
            out.extend([p, q], gst.width! / 2);
            out.anchor('start', p);
            out.anchor('end', q);
            if (text) {
              const top = vertical ? (p[1] < q[1] ? p : q) : p[0] > q[0] ? p : q;
              drawText(text, v, vertical ? [top[0], top[1] - 1.2] : [top[0] + 1.2, top[1]], o, out, vertical ? { anchor: 'middle', baseline: 'bottom' } : { anchor: 'start' });
            }
          };
        break;
      }
      case 'dimension': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const off = o.offset === undefined ? () => 0 : pageLength(`${path}.offset`, o.offset, f);
        const text = textOf(`${path}.text`, o.text);
        if (a && b && off)
          draw = (v, an, out) => {
            const p0 = a(v, an);
            const q0 = b(v, an);
            const L = Math.hypot(q0[0] - p0[0], q0[1] - p0[1]) || 1;
            const nx = (q0[1] - p0[1]) / L;
            const ny = -(q0[0] - p0[0]) / L; // left of from → to on the page: "above" for a left-to-right dimension
            const k = off(v);
            const p: [number, number] = [p0[0] + nx * k, p0[1] + ny * k];
            const q: [number, number] = [q0[0] + nx * k, q0[1] + ny * k];
            const dst = { ...st, width: st.width! * 0.8 };
            drawLine(p, q, 'both', dst, out);
            if (k) {
              out.item({ ...dst, d: polyline([p0, p]) + polyline([q0, q]), fill: 'none', dash: undefined });
              out.extend([p0, q0]);
            }
            out.anchor('start', p);
            out.anchor('end', q);
            const mid: [number, number] = [(p[0] + q[0]) / 2 + nx * 1.2, (p[1] + q[1]) / 2 + ny * 1.2];
            out.anchor('mid', mid);
            if (text) drawText(text, v, mid, o, out, { anchor: 'middle', baseline: Math.abs(nx) > Math.abs(ny) ? 'middle' : 'bottom' });
          };
        break;
      }
      case 'vector': {
        const a = point(`${path}.from`, o.from, f, deps);
        let scale: ReturnType<typeof parseScale> | null = null;
        try {
          scale = parseScale(o.scale);
          if (scale.page !== 'mm') throw new Error('比例右边要用页面长度（mm、cm、pt）');
        } catch (e) {
          err(`${path}.scale`, e instanceof Error ? e.message : String(e));
        }
        const fx = scale && scalar(`${path}.value[0]`, o.value?.[0], scale.dims);
        const fy = scale && scalar(`${path}.value[1]`, o.value?.[1], scale.dims);
        const text = textOf(`${path}.text`, o.text);
        if (a && fx && fy && scale)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q: [number, number] = [p[0] + fx(v) * scale!.factor, p[1] + (f.yUp ? -1 : 1) * fy(v) * scale!.factor];
            drawLine(p, q, 'end', st, out);
            out.anchor('start', p);
            out.anchor('end', q);
            if (text) {
              const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
              drawText(text, v, [q[0] + ((q[0] - p[0]) / L) * 2, q[1] + ((q[1] - p[1]) / L) * 2], o, out, { anchor: 'middle' });
            }
          };
        break;
      }
      case 'label': {
        const a = point(`${path}.at`, o.at, f, deps);
        const text = textOf(`${path}.text`, o.text);
        if (text === null) err(`${path}.text`, '缺少文字');
        if (a && text !== null)
          draw = (v, an, out) => {
            const box = drawText(text, v, a(v, an), o, out);
            out.anchor('center', [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]);
            out.anchor('left', [box.x0, (box.y0 + box.y1) / 2]);
            out.anchor('right', [box.x1, (box.y0 + box.y1) / 2]);
          };
        break;
      }
      case 'axes': {
        const ax = o.x;
        const ay = o.y;
        const xr = ax && [scalar(`${path}.x.range[0]`, ax.range?.[0], f.x.dims), scalar(`${path}.x.range[1]`, ax.range?.[1], f.x.dims)];
        const yr = ay && [scalar(`${path}.y.range[0]`, ay.range?.[0], f.y.dims), scalar(`${path}.y.range[1]`, ay.range?.[1], f.y.dims)];
        const xt = ax?.ticks === undefined ? null : scalar(`${path}.x.ticks`, ax.ticks, f.x.dims);
        const yt = ay?.ticks === undefined ? null : scalar(`${path}.y.ticks`, ay.ticks, f.y.dims);
        const unitOk = (p: string, unit: string | undefined, dims: Dims) => {
          if (unit === undefined) return;
          try {
            if (!dimsEqual(parseUnit(unit).dims, dims)) err(p, `${unit} 和这根轴的 ${describeDims(dims)} 不一致`);
          } catch (e) {
            err(p, e instanceof Error ? e.message : String(e));
          }
        };
        unitOk(`${path}.x.unit`, ax?.unit, f.x.dims);
        unitOk(`${path}.y.unit`, ay?.unit, f.y.dims);
        const xTitle = textOf(`${path}.x.title`, ax?.title);
        const yTitle = textOf(`${path}.y.title`, ay?.title);
        if (!ax && !ay) err(path, '坐标轴至少要有 x 或 y');
        const tickSize = o.size ?? (style.textSize ?? 9) - 1;
        if ((!xr || (xr[0] && xr[1])) && (!yr || (yr[0] && yr[1])))
          draw = (v, an, out) => {
            const [x0, x1] = xr ? [xr[0]!(v), xr[1]!(v)] : [0, 0];
            const [y0, y1] = yr ? [yr[0]!(v), yr[1]!(v)] : [0, 0];
            const cx = Math.min(Math.max(0, Math.min(x0, x1)), Math.max(x0, x1)); // where the y axis stands
            const cy = Math.min(Math.max(0, Math.min(y0, y1)), Math.max(y0, y1));
            const tickStyle = { ...st, dash: undefined };
            const ticks = (a: number, b: number, step: number) => {
              const out: number[] = [];
              const k0 = Math.ceil(Math.min(a, b) / step - 1e-9);
              const k1 = Math.floor(Math.max(a, b) / step + 1e-9);
              if (k1 - k0 > 200) throw new Error(`${path}：刻度太密（超过 200 个）`);
              for (let k = k0; k <= k1; k++) out.push(k * step);
              return out;
            };
            const lbl: TextStyle = { size: tickSize, color: o.color };
            if (ax) {
              const p = f.toPage([x0, cy]);
              const q = f.toPage([x1, cy]);
              drawLine(p, [q[0] + 2, q[1]], 'end', tickStyle, out);
              if (xt) {
                for (const x of ticks(x0, x1, xt(v))) {
                  const t = f.toPage([x, cy]);
                  if (o.grid && yr) out.item({ ...tickStyle, d: polyline([f.toPage([x, y0]), f.toPage([x, y1])]), stroke: '#BBBBBB', width: 0.25 * PT });
                  out.item({ ...tickStyle, d: polyline([t, [t[0], t[1] + 1]]) });
                  if (Math.abs(x) < 1e-12 * Math.abs(xt(v)) && ay) continue; // 0 is written once, at the y axis
                  drawText(formatTick(x, ax.unit, ax.format), v, [t[0], t[1] + 1.6], lbl, out, { anchor: 'middle', baseline: 'top' });
                }
              }
              // above the end of the axis, clear of the last tick number below it
              if (xTitle) drawText(xTitle, v, [q[0] + 2, q[1] - 1.6], { ...o, size: tickSize }, out, { anchor: 'end', baseline: 'bottom' });
              out.anchor('xEnd', q);
            }
            if (ay) {
              const p = f.toPage([cx, y0]);
              const q = f.toPage([cx, y1]);
              const dir = q[1] < p[1] ? -1 : 1;
              drawLine(p, [q[0], q[1] + 2 * dir], 'end', tickStyle, out);
              if (yt) {
                for (const y of ticks(y0, y1, yt(v))) {
                  const t = f.toPage([cx, y]);
                  if (o.grid && xr) out.item({ ...tickStyle, d: polyline([f.toPage([x0, y]), f.toPage([x1, y])]), stroke: '#BBBBBB', width: 0.25 * PT });
                  out.item({ ...tickStyle, d: polyline([t, [t[0] - 1, t[1]]]) });
                  const zero = Math.abs(y) < 1e-12 * Math.abs(yt(v));
                  if (zero && ax && Math.abs(cx - x0) > 1e-15) continue;
                  drawText(formatTick(y, ay.unit, ay.format), v, [t[0] - 1.6, t[1]], lbl, out, { anchor: 'end', baseline: 'middle' });
                }
              }
              if (yTitle) drawText(yTitle, v, [q[0] + 1.8, q[1] + 2 * dir], { ...o, size: tickSize }, out, { anchor: 'start', baseline: 'top' });
              out.anchor('yEnd', q);
            }
            out.anchor('origin', f.toPage([cx, cy]));
          };
        break;
      }
      case 'plot': {
        if (o.fit !== undefined) {
          const fit = model.fits.get(o.fit);
          if (!fit) {
            err(`${path}.fit`, asset.fits?.[o.fit] ? `拟合 ${o.fit} 有错误，见上` : `没有名为 ${o.fit} 的拟合`);
            break;
          }
          if (o.fn !== undefined) err(path, 'fn 和 fit 只能写一个');
          if (!dimsEqual(fit.xDims, f.x.dims) || !dimsEqual(fit.yDims, f.y.dims)) {
            err(`${path}.fit`, `拟合 ${o.fit} 是 ${describeDims(fit.yDims)} 对 ${describeDims(fit.xDims)}，和坐标系的 ${describeDims(f.y.dims)} 对 ${describeDims(f.x.dims)} 不一致`);
            break;
          }
          fit.params.forEach((q) => collect?.add(q));
          const lo = Math.min(...fit.x);
          const hi = Math.max(...fit.x);
          const r0 = o.range ? scalar(`${path}.range[0]`, o.range[0], f.x.dims) : () => lo;
          const r1 = o.range ? scalar(`${path}.range[1]`, o.range[1], f.x.dims) : () => hi;
          if (r0 && r1)
            draw = (v, _an, out) => {
              const pieces = sampleCurve((u: number) => f.toPage([u, fit.curve(v, u)]), r0(v), r1(v), CURVE_TOLERANCE);
              out.item({ ...st, d: pieces.map((p) => polyline(p)).join(''), fill: 'none' });
              pieces.forEach((p) => out.extend(p, st.width! / 2));
              pieces.forEach((p) => out.path(p));
              if (pieces.length) {
                out.anchor('start', pieces[0][0]);
                const last = pieces[pieces.length - 1];
                out.anchor('end', last[last.length - 1]);
              }
            };
          break;
        }
        if (o.range === undefined) {
          err(`${path}.range`, "要写自变量的范围，例如 range: ['0 s', '2 s']");
          break;
        }
        const varName = o.var ?? 'x';
        // var 't': a curve over time, e.g. the solution of a differential equation, θ(t)
        const overTime = varName === 't';
        if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(varName) || (model.quantities.has(varName) && !overTime)) {
          err(`${path}.var`, `自变量名 "${varName}" 不能用（已被占用或不合法）`);
          break;
        }
        if (overTime && !dimsEqual(f.x.dims, TIME)) {
          err(`${path}.var`, `以时间 t 为自变量时，坐标系的 x 轴要是时间，这里是 ${describeDims(f.x.dims)}`);
          break;
        }
        const r0 = scalar(`${path}.range[0]`, o.range?.[0], f.x.dims);
        const r1 = scalar(`${path}.range[1]`, o.range?.[1], f.x.dims);
        const fn = typeof o.fn === 'string' ? model.expression(`${path}.fn`, o.fn, overTime ? {} : { [varName]: f.x.dims }) : null;
        if (!fn) err(`${path}.fn`, '函数要写成表达式字符串，例如 \'A * sin(omega * x)\'');
        else if (overTime) {
          // the whole curve is drawn at every moment: it depends on what the time-dependent values depend on, not on t
          expressions.push(fn);
          for (const r of fn.reads) {
            if (r === 't') continue;
            if (model.quantities.get(r)?.usesTime) model.upstreamParams(r).forEach((p) => collect?.add(p));
            else collect?.add(r);
          }
          if (fn.reads.some(fromOde)) odeDrawn.add(path.split('.')[1]);
          fn.errors.forEach((m) => errors.push(m.message));
          if (!fn.errors.length && fn.type && (fn.type.kind !== 'num' || !dimsEqual(fn.type.dims, f.y.dims))) {
            err(`${path}.fn`, `函数值需要 ${describeDims(f.y.dims)}（y 轴），这里是 ${fn.type.kind === 'num' ? describeDims(fn.type.dims) : '真假判断'}`);
          }
        } else {
          expressions.push(fn);
          fn.reads.filter((r) => r !== varName).forEach((r) => collect?.add(r));
          fn.errors.forEach((m) => errors.push(m.message));
          if (!fn.errors.length && fn.type && (fn.type.kind !== 'num' || !dimsEqual(fn.type.dims, f.y.dims))) {
            err(`${path}.fn`, `函数值需要 ${describeDims(f.y.dims)}（y 轴），这里是 ${fn.type.kind === 'num' ? describeDims(fn.type.dims) : '真假判断'}`);
          }
        }
        if (r0 && r1 && fn && !fn.errors.length)
          draw = (v, _an, out) => {
            const a = r0(v);
            const b = r1(v);
            const local = { ...v };
            const curve = overTime
              ? (u: number) => f.toPage([u, fn.run(model.atTime(v, u)) as number])
              : (u: number) => {
                  local[varName] = u;
                  const y = fn.run(local) as number;
                  return f.toPage([u, y]);
                };
            const pieces = sampleCurve(curve, a, b, CURVE_TOLERANCE);
            out.item({ ...st, d: pieces.map((p) => polyline(p)).join(''), fill: 'none' });
            pieces.forEach((p) => out.extend(p, st.width! / 2));
            pieces.forEach((p) => out.path(p));
            if (pieces.length) {
              out.anchor('start', pieces[0][0]);
              const last = pieces[pieces.length - 1];
              out.anchor('end', last[last.length - 1]);
            }
          };
        break;
      }
      case 'points':
      case 'dataLine': {
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const xs = column(`${path}.x`, table, o.x, f.x.dims);
        const ys = column(`${path}.y`, table, o.y, f.y.dims);
        if (xs && ys && xs.length !== ys.length) err(path, 'x 列和 y 列的行数不同');
        const markerSize = o.type === 'points' ? (o.size ?? 3.4) * PT : 0;
        if (o.type === 'points' && !(markerSize > 0)) err(`${path}.size`, '标记大小（pt）必须是正数');
        const yerr = o.type === 'points' && o.yerr !== undefined ? column(`${path}.yerr`, table, o.yerr, f.y.dims) : null;
        if (yerr?.some((e) => !(e >= 0))) err(`${path}.yerr`, '误差棒的长度（标准差）不能是负数');
        let residual: FitInfo | undefined;
        if (o.type === 'points' && o.residual !== undefined) {
          residual = model.fits.get(o.residual);
          if (!residual) err(`${path}.residual`, asset.fits?.[o.residual] ? `拟合 ${o.residual} 有错误，见上` : `没有名为 ${o.residual} 的拟合`);
          else {
            residual.params.forEach((q) => collect?.add(q));
            if (!dimsEqual(residual.xDims, f.x.dims)) err(`${path}.residual`, `拟合 ${o.residual} 的自变量是 ${describeDims(residual.xDims)}，坐标系 x 轴是 ${describeDims(f.x.dims)}`);
          }
        }
        if (xs && ys)
          draw = (v, _an, out) => {
            const yv = residual ? ys.map((y, i) => y - residual!.curve(v, xs[i])) : ys;
            const pts = xs.map((x, i) => f.toPage([x, yv[i]]));
            if (yerr) {
              // error bars: ±1σ, with caps as wide as the marker
              const cap = markerSize / 2;
              const bars = xs.map((x, i) => [f.toPage([x, yv[i] - yerr[i]]), f.toPage([x, yv[i] + yerr[i]])] as const);
              const d = bars
                .map(([a, b]) => `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}M${n(a[0] - cap)} ${n(a[1])}H${n(a[0] + cap)}M${n(b[0] - cap)} ${n(b[1])}H${n(b[0] + cap)}`)
                .join('');
              out.item({ ...st, d, fill: 'none' });
              bars.forEach(([a, b]) => out.extend([a, b], cap));
            }
            if (o.type === 'dataLine') {
              out.item({ ...st, d: polyline(pts), fill: 'none' });
              out.extend(pts, st.width! / 2);
              out.path(pts);
              return;
            }
            const R = markerSize / 2;
            const marker = o.marker ?? 'circle';
            const fill = colour(o.fill) ?? st.stroke;
            const d = pts
              .map(([x, y]) =>
                marker === 'square'
                  ? `M${n(x - R)} ${n(y - R)}H${n(x + R)}V${n(y + R)}H${n(x - R)}Z`
                  : marker === 'cross'
                    ? `M${n(x - R)} ${n(y - R)}L${n(x + R)} ${n(y + R)}M${n(x - R)} ${n(y + R)}L${n(x + R)} ${n(y - R)}`
                    : `M${n(x - R)} ${n(y)}A${n(R)} ${n(R)} 0 1 0 ${n(x + R)} ${n(y)}A${n(R)} ${n(R)} 0 1 0 ${n(x - R)} ${n(y)}Z`,
              )
              .join('');
            out.item(marker === 'cross' ? { ...st, d, fill: 'none' } : { ...st, d, fill, stroke: 'none' });
            out.extend(
              pts.flatMap(([x, y]) => [[x - R, y - R], [x + R, y + R]] as [number, number][]),
              0,
            );
          };
        break;
      }
      default:
        err(path, `不认识的对象类型 ${JSON.stringify((o as { type?: string }).type)}`);
    }
    return draw;
  };

  /** n copies of a shape, each moved by k × step (in the frame's units). */
  const compileRepeat = (path: string, o: Extract<DiagramObject, { type: 'repeat' }>, f: Frame, deps: string[]): Draw | null => {
    if (!o.of || typeof o.of !== 'object' || (o.of as { type?: string }).type === 'repeat') {
      err(`${path}.of`, '要写出被重复的对象（不能再是 repeat）');
      return null;
    }
    const inner = o.of;
    const fi = inner.frame === undefined ? f : frameOf(`${path}.of`, inner.frame);
    const count = scalar(`${path}.count`, o.count, NONE);
    const hint = f === frames.get('page') ? 'mm' : 'cm';
    const sx = scalar(`${path}.step[0]`, o.step?.[0], f.x.dims, undefined, hint);
    const sy = scalar(`${path}.step[1]`, o.step?.[1], f.y.dims, undefined, hint);
    const shape = fi && compileShape(`${path}.of`, inner, fi, deps, strokeStyle(inner));
    if (!shape || !count || !sx || !sy) return null;
    return (v, an, out) => {
      const nRaw = count(v);
      const k = Math.round(nRaw);
      if (!(Math.abs(nRaw - k) < 1e-9) || k < 0 || k > 1000) throw new Error(`${path}.count：个数必须是 0 到 1000 的整数，现在是 ${nRaw}`);
      for (let i = 0; i < k; i++) {
        const dx = sx(v) * i * f.x.factor;
        const dy = (f.yUp ? -1 : 1) * sy(v) * i * f.y.factor;
        const move = (p: readonly [number, number]): [number, number] => [p[0] + dx, p[1] + dy];
        const shift = `translate(${n(dx)} ${n(dy)})`;
        shape(v, an, {
          item: (it) => out.item(i === 0 ? it : { ...it, transform: it.transform ? `${shift} ${it.transform}` : shift }),
          textSize: (pt) => out.textSize(pt),
          anchor: (name, p) => {
            const q = move(p);
            if (i === 0) out.anchor(name, q);
            out.anchor(`${name}_${i}`, q);
          },
          extend: (pts, pad) => out.extend(pts.map(move), pad),
          box: (b) => out.box({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }),
          path: (pts) => out.path(pts.map(move)),
        });
      }
    };
  };

  for (const [id, obj] of Object.entries(asset.objects ?? {})) {
    const path = `objects.${id}`;
    if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(id)) {
      err(path, `对象名 "${id}" 只能用字母、数字和下划线`);
      continue;
    }
    if (id === 'page') {
      err(path, '"page" 是保留名（代表整个画幅）');
      continue;
    }
    const o = obj as DiagramObject;
    const f = frameOf(path, o.frame);
    if (!f) continue;
    const deps: string[] = [];
    const before = errors.length;
    const reads = new Set<string>();
    collect = reads;
    let draw: Draw | null = null;
    if (o.type === 'repeat') draw = compileRepeat(path, o, f, deps);
    else draw = compileShape(path, o, f, deps, strokeStyle(o));
    collect = null;
    if (o.drag !== undefined) {
      const q = model.quantities.get(o.drag);
      if (!q || q.kind !== 'param') err(`${path}.drag`, `拖动提示 ${JSON.stringify(o.drag)} 不是参数`);
      else if (q.fixed) err(`${path}.drag`, `${o.drag} 是固定参数，不能拖动`);
    }
    if (draw && errors.length === before) objects.push({ id, deps, aux: !!o.aux, draw, reads: [...reads] });
  }

  // anchor references: only to objects that exist, drawn before; no cycles
  const ids = new Set(Object.keys(asset.objects ?? {}));
  for (const o of objects) for (const d of o.deps) if (!ids.has(d)) err(`objects.${o.id}`, `引用了不存在的对象 ${d}`);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const ordered: CompiledObject[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (o: CompiledObject, stack: string[]) => {
    if (state.get(o.id) === 2) return;
    if (state.get(o.id) === 1) {
      err(`objects.${o.id}`, `锚点循环引用：${[...stack.slice(stack.indexOf(o.id)), o.id].join(' → ')}`);
      return;
    }
    state.set(o.id, 1);
    for (const d of o.deps) {
      const dep = byId.get(d);
      if (dep) visit(dep, [...stack, o.id]);
    }
    state.set(o.id, 2);
    ordered.push(o);
  };
  objects.forEach((o) => visit(o, []));

  const info: Record<string, ObjectInfo> = {};
  const paramsOf = (names: Iterable<string>) => {
    const out = new Set<string>();
    for (const r of names) for (const p of model.upstreamParams(r)) out.add(p);
    return out;
  };
  const timeIn = (names: string[]) => names.some((r) => r === 't' || !!model.quantities.get(r)?.usesTime);
  for (const o of ordered) {
    const params = paramsOf(o.reads);
    const uses = new Set<string>();
    let usesTime = timeIn(o.reads);
    for (const d of o.deps) {
      const di = info[d];
      if (!di) continue;
      uses.add(d);
      di.uses.forEach((u) => uses.add(u));
      di.params.forEach((p) => params.add(p));
      usesTime ||= di.usesTime;
    }
    const drag = (asset.objects[o.id] as { drag?: string }).drag;
    info[o.id] = { params: [...params], reads: o.reads, uses: [...uses], usesTime, ...(drag ? { drag } : {}) };
  }

  // ---- strobe figure ----------------------------------------------------------------------------
  let snapshotTimes: CompiledDiagram['snapshotTimes'];
  if (asset.snapshots !== undefined) {
    const sn = asset.snapshots;
    const list = Array.isArray(sn?.at) ? sn.at : [];
    if (list.length < 2 || list.length > 12) err('snapshots.at', '频闪图要写 2 到 12 个时刻');
    if (sn?.fade !== undefined && !(sn.fade > 0 && sn.fade <= 1)) err('snapshots.fade', '淡显程度要在 0 到 1 之间');
    const fs = list.map((e, i) => scalar(`snapshots.at[${i}]`, e, TIME));
    if (fs.every(Boolean) && list.length >= 2) snapshotTimes = (v) => fs.map((f) => f!(v));
  }

  // ---- checks -------------------------------------------------------------------------------
  const checks: CompiledDiagram['checks'] = [];
  const checkInfo: CheckInfo[] = [];
  const lookAt = (index: number, ids: string[], names: string[] = []) => {
    const objs = new Set<string>();
    for (const id of ids) {
      if (!info[id]) continue;
      objs.add(id);
      info[id].uses.forEach((u) => objs.add(u));
    }
    const params = paramsOf(names);
    let usesTime = timeIn(names);
    for (const id of objs) {
      info[id]?.params.forEach((p) => params.add(p));
      usesTime ||= !!info[id]?.usesTime;
    }
    checkInfo.push({ index, objects: [...objs], params: [...params], usesTime });
  };
  (asset.checks ?? []).forEach((c, index) => {
    const path = `checks[${index}]`;
    const result = (ok: boolean, message: string, margin?: number): CheckResult => ({ index, kind: c.kind, ok, message, ...(margin !== undefined ? { margin } : {}) });
    switch (c?.kind) {
      case 'holds': {
        const x = model.expression(path, c.expr);
        x.errors.forEach((m) => errors.push(m.message));
        if (!x.errors.length && x.type?.kind !== 'bool') err(path, 'holds 需要一个判断，例如 L0 - A > 1 cm');
        if (!x.errors.length && x.type?.kind === 'bool') {
          checks.push((v) => result(x.run(v) === true, c.message ?? c.expr));
          lookAt(index, [], x.reads);
        }
        break;
      }
      case 'attached': {
        const tol = c.tolerance === undefined ? () => 1e-3 : scalar(`${path}.tolerance`, c.tolerance, LENGTH);
        for (const ref of [c.a, c.b]) {
          const m = ANCHOR.exec(ref ?? '');
          if (!m) err(path, `"${ref}" 不是锚点`);
          else if (!ids.has(m[1])) err(path, `没有对象 ${m[1]}`);
        }
        if (tol) lookAt(index, [c.a, c.b].map((r) => ANCHOR.exec(r ?? '')?.[1] ?? ''));
        if (tol)
          checks.push((v, scene) => {
            const a = scene.anchors[c.a];
            const b = scene.anchors[c.b];
            if (!a || !b) return result(false, `${!a ? c.a : c.b} 不存在`);
            const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
            const limit = c.tolerance === undefined ? 1e-3 : tol(v) * 1000;
            return result(d <= limit, `${c.a} 与 ${c.b} 相连（相距 ${n(d)} mm）`, limit - d);
          });
        break;
      }
      case 'inside':
      case 'noOverlap': {
        if (!Array.isArray(c.objects) || !c.objects.length) err(path, '要列出对象');
        for (const id of c.objects ?? []) if (!ids.has(id)) err(path, `没有对象 ${id}`);
        lookAt(index, Array.isArray(c.objects) ? c.objects : []);
        checks.push((_v, scene) => {
          if (c.kind === 'inside') {
            let margin = Infinity;
            const outside = c.objects.filter((id) => {
              const b = scene.boxes[id];
              if (!b) return false;
              margin = Math.min(margin, b.x0, b.y0, scene.width - b.x1, scene.height - b.y1);
              return b.x0 < -1e-9 || b.y0 < -1e-9 || b.x1 > scene.width + 1e-9 || b.y1 > scene.height + 1e-9;
            });
            return result(!outside.length, c.message ?? (outside.length ? `${outside.join('、')} 超出画幅` : '都在画幅内'), Number.isFinite(margin) ? margin : undefined);
          }
          const hits: string[] = [];
          let margin = Infinity;
          for (let i = 0; i < c.objects.length; i++)
            for (let j = i + 1; j < c.objects.length; j++) {
              const a = scene.boxes[c.objects[i]];
              const b = scene.boxes[c.objects[j]];
              if (!a || !b) continue;
              // gap between the boxes along the axis where they are apart; negative when they overlap
              margin = Math.min(margin, Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1));
              if (intersects(a, b)) hits.push(`${c.objects[i]} 与 ${c.objects[j]}`);
            }
          return result(!hits.length, c.message ?? (hits.length ? `${hits.join('、')} 重叠` : '互不重叠'), Number.isFinite(margin) ? margin : undefined);
        });
        break;
      }
      default:
        err(path, `不认识的检查 ${JSON.stringify((c as { kind?: string })?.kind)}`);
    }
  });

  // ---- automatic: accuracy of differential equations on the page ---------------------------
  // Every object drawn from an ODE solution is drawn again from a solution at a tenth of the
  // tolerance; the two must agree within ODE_PAGE_TOLERANCE on the page.
  const odeObjects = ordered
    .filter((o) => !o.aux && [o.id, ...(info[o.id]?.uses ?? [])].some((id) => odeDrawn.has(id) || ordered.find((x) => x.id === id)?.reads.some(fromOde)))
    .map((o) => o.id);
  if (odeObjects.length && !errors.length) {
    const index = -1;
    const fineCache = new Map<string, { key: number[]; anchors: [string, [number, number]][]; paths?: [number, number][][] }>();
    lookAt(index, odeObjects);
    checkInfo[checkInfo.length - 1].usesTime = true;
    const params = [...model.quantities.values()].filter((q) => q.kind === 'param').map((q) => q.name);
    checks.push((v, scene) => {
      const result = (ok: boolean, message: string, margin?: number): CheckResult => ({ index, kind: 'odeAccuracy', ok, message, objects: odeObjects, ...(margin !== undefined ? { margin } : {}) });
      let fineValues: Values;
      try {
        fineValues = model.evaluate(v.t, Object.fromEntries(params.map((p) => [p, v[p]])), { fine: true });
      } catch (e) {
        return result(false, `微分方程精度自检：容差减为十分之一后无法求解（${e instanceof Error ? e.message : e}）`);
      }
      // redraw everything (attachments may pass through) with the finer solution
      const finePaths: Record<string, [number, number][][]> = {};
      const anchors: Anchors = {};
      livePaths = finePaths;
      try {
        for (const o of ordered) {
          const inf = info[o.id];
          const key = inf && !inf.usesTime ? inf.params.map((p) => fineValues[p]) : null;
          const hit = key && fineCache.get(o.id);
          if (key && hit && hit.key.length === key.length && hit.key.every((x, i) => Object.is(x, key[i]))) {
            for (const [k, pt] of hit.anchors) anchors[k] = pt;
            if (hit.paths) finePaths[o.id] = hit.paths;
            continue;
          }
          const anchorsSet: [string, [number, number]][] = [];
          const out: Out = {
            item: () => {},
            textSize: () => {},
            anchor: (name, pt) => {
              anchors[`${o.id}.${name}`] = pt;
              anchorsSet.push([`${o.id}.${name}`, pt]);
            },
            extend: () => {},
            box: () => {},
            path: (pts) => {
              if (pts.length > 1) (finePaths[o.id] ??= []).push(pts.map((pt) => [pt[0], pt[1]] as [number, number]));
            },
          };
          try {
            o.draw(fineValues, anchors, out);
            if (key) fineCache.set(o.id, { key, anchors: anchorsSet, paths: finePaths[o.id] });
          } catch {
            // reported by the normal drawing
          }
        }
      } finally {
        livePaths = scene.paths;
      }
      let worst = 0;
      let where = '';
      for (const id of odeObjects) {
        const a = scene.paths[id] ?? [];
        const b = finePaths[id] ?? [];
        if (a.length !== b.length) return result(false, `微分方程精度自检：容差减为十分之一后 ${id} 的形状不同（${a.length} 段对 ${b.length} 段）`, -1);
        for (let k = 0; k < a.length; k++) {
          const d = Math.max(polylineDistance(a[k], b[k]), polylineDistance(b[k], a[k]));
          if (d > worst) {
            worst = d;
            where = id;
          }
        }
        // anchors (e.g. the bob of a pendulum) as well as outlines
        for (const key of Object.keys(scene.anchors)) {
          if (!key.startsWith(`${id}.`) || !anchors[key]) continue;
          const d = Math.hypot(scene.anchors[key][0] - anchors[key][0], scene.anchors[key][1] - anchors[key][1]);
          if (d > worst) {
            worst = d;
            where = id;
          }
        }
      }
      const ok = worst <= ODE_PAGE_TOLERANCE;
      return result(
        ok,
        `微分方程精度自检：容差减为十分之一后，图上最大相差 ${worst < 1e-4 ? worst.toExponential(1) : n(worst)} mm${where && !ok ? `（${where}）` : ''}，${ok ? '不超过' : '超过'} ${ODE_PAGE_TOLERANCE} mm`,
        ODE_PAGE_TOLERANCE - worst,
      );
    });
  }

  return {
    asset,
    errors,
    model,
    objects: ordered,
    checks,
    texts,
    hasMath,
    info,
    checkInfo,
    snapshotTimes,
    bindPaths: (p) => {
      livePaths = p;
    },
  };
}

/** Text and formulas, alternating: "a $x$ b" → ["a ", "x", " b"]. A literal dollar is written \$. */
function splitMath(text: string): string[] {
  return text.split(/(?<!\\)\$/).map((s) => s.replace(/\\\$/g, '$'));
}

function formatTick(si: number, unit: string | undefined, format: string | undefined): string {
  // escape braces so the label is not read as a placeholder
  return formatTickRaw(si, unit, format).replace(/[{}]/g, (c) => c + c);
}

function formatTickRaw(si: number, unit: string | undefined, format: string | undefined) {
  // tick numbers carry no unit: the axis title names it
  const u = unit ? parseUnit(unit) : { mul: 1, div: 1 };
  return formatValue((si * u.div) / u.mul, '', format ?? '.3g');
}

export interface BuildOptions {
  /** Draw only these objects (the caller includes what they are attached to). Checks are then skipped. */
  only?: ReadonlySet<string>;
  /** Draw only what the checks look at, then run the checks. For scans and drag limits. */
  forChecks?: boolean;
}

/** Draws the diagram at time t (seconds), with parameter values overridden (in their own units). */
export function buildScene(c: CompiledDiagram, t = c.asset.at ?? 0, overrides: Record<string, number> = {}, options: BuildOptions = {}): Scene {
  const scene: Scene = {
    paths: {},
    width: c.asset.size?.width ?? 0,
    height: c.asset.size?.height ?? 0,
    items: [],
    anchors: {},
    boxes: {},
    checks: [],
    errors: [],
    textSizes: [],
  };
  if (c.errors.length) return scene;
  let values: Values;
  try {
    const si: Record<string, number> = {};
    for (const [k, v] of Object.entries(overrides)) {
      const q = c.model.quantities.get(k);
      if (q?.kind === 'param') si[k] = toSI(v, q.unit);
    }
    values = c.model.evaluate(t, si);
  } catch (e) {
    scene.errors.push(e instanceof Error ? e.message : String(e));
    return scene;
  }
  c.bindPaths(scene.paths);
  const only = options.forChecks ? (c.checkObjects ??= new Set(c.checkInfo.flatMap((i) => i.objects))) : options.only;
  const cache = (c.drawCache ??= new Map() as NonNullable<CompiledDiagram['drawCache']>);
  for (const o of c.objects) {
    if (only && !only.has(o.id)) continue;
    // an object that does not change with time is drawn once per set of parameter values
    // (scans draw the same still curve hundreds of times otherwise)
    const inf = c.info[o.id];
    const key = inf && !inf.usesTime ? inf.params.map((p) => values[p]) : null;
    const hit = key && cache.get(o.id);
    if (key && hit && hit.key.length === key.length && hit.key.every((x, i) => Object.is(x, key[i]))) {
      scene.items.push(...hit.items);
      scene.textSizes.push(...hit.textSizes);
      for (const [k, pt] of hit.anchors) scene.anchors[k] = pt;
      if (hit.paths) scene.paths[o.id] = hit.paths;
      if (hit.box) scene.boxes[o.id] = hit.box;
      continue;
    }
    const firstItem = scene.items.length;
    const firstSize = scene.textSizes.length;
    const anchorsSet: [string, [number, number]][] = [];
    const boxPts: [number, number][] = [];
    let box: Box | null = null;
    const out: Out = {
      item: (i) => scene.items.push({ ...i, id: o.id, ...(o.aux ? { aux: true } : {}) }),
      textSize: (pt) => {
        if (!o.aux) scene.textSizes.push(Math.round(pt * 1000) / 1000);
      },
      anchor: (name, p) => {
        scene.anchors[`${o.id}.${name}`] = p;
        anchorsSet.push([`${o.id}.${name}`, p]);
      },
      extend: (pts, pad = 0) => {
        for (const [x, y] of pts) boxPts.push([x - pad, y - pad], [x + pad, y + pad]);
      },
      box: (b) => {
        boxPts.push([b.x0, b.y0], [b.x1, b.y1]);
      },
      path: (pts) => {
        if (pts.length > 1) (scene.paths[o.id] ??= []).push(pts.map((p) => [p[0], p[1]] as [number, number]));
      },
    };
    try {
      o.draw(values, scene.anchors, out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      scene.errors.push(msg.startsWith('objects.') ? msg : `objects.${o.id}：${msg}`);
      continue;
    }
    if (boxPts.length) {
      box = {
        x0: Math.min(...boxPts.map((p) => p[0])),
        y0: Math.min(...boxPts.map((p) => p[1])),
        x1: Math.max(...boxPts.map((p) => p[0])),
        y1: Math.max(...boxPts.map((p) => p[1])),
      };
      scene.boxes[o.id] = box;
    }
    if (key)
      cache.set(o.id, {
        key,
        items: scene.items.slice(firstItem),
        textSizes: scene.textSizes.slice(firstSize),
        anchors: anchorsSet,
        paths: scene.paths[o.id],
        box,
      });
  }
  if (options.only && !options.forChecks) return scene;
  for (const check of c.checks) {
    try {
      scene.checks.push(check(values, scene));
    } catch (e) {
      scene.errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return scene;
}

/** Points on an arc from angle a to b (radians, frame convention), at most 2° apart. */
function arcPoints(cx: number, cy: number, r: number, a: number, b: number, sy: number): [number, number][] {
  const k = Math.max(2, Math.ceil(Math.abs(b - a) / (Math.PI / 90)));
  return Array.from({ length: k + 1 }, (_, i) => {
    const t = a + ((b - a) * i) / k;
    return [cx + r * Math.cos(t), cy + sy * r * Math.sin(t)] as [number, number];
  });
}

/** The point at fraction u (0–1) of the total length of a set of polylines. */
export function pointAlong(pieces: [number, number][][], u: number): [number, number] {
  const segs: [readonly [number, number], readonly [number, number], number][] = [];
  let total = 0;
  for (const p of pieces)
    for (let i = 1; i < p.length; i++) {
      const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      segs.push([p[i - 1], p[i], L]);
      total += L;
    }
  if (!segs.length) return pieces[0]?.[0] ?? [0, 0];
  let left = u * total;
  for (const [a, b, L] of segs) {
    if (left <= L) {
      const f = L > 0 ? left / L : 0;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    left -= L;
  }
  const last = segs[segs.length - 1][1];
  return [last[0], last[1]];
}

/**
 * The figure as exported: the scene at the static time, or, for a strobe figure,
 * the moments overlaid. Moving objects appear once per moment (earlier ones
 * fainter, ids marked id@k); still ones once. Checks hold for every moment:
 * a check is reported failing if it fails at any of them.
 */
export function buildFigure(c: CompiledDiagram, overrides: Record<string, number> = {}): Scene {
  const at = c.asset.at ?? 0;
  if (!c.snapshotTimes || c.errors.length) return buildScene(c, at, overrides);
  let times: number[];
  try {
    const si: Record<string, number> = {};
    for (const [k, v] of Object.entries(overrides)) {
      const q = c.model.quantities.get(k);
      if (q?.kind === 'param') si[k] = toSI(v, q.unit);
    }
    times = c.snapshotTimes(c.model.evaluate(at, si));
  } catch (e) {
    const scene = buildScene(c, at, overrides);
    scene.errors.push(e instanceof Error ? e.message : String(e));
    return scene;
  }
  const scenes = times.map((t) => buildScene(c, t, overrides));
  const last = scenes[scenes.length - 1];
  const fade = c.asset.snapshots?.fade ?? 0.3;
  const out: Scene = { ...last, items: [], errors: [...new Set(scenes.flatMap((s) => s.errors))], textSizes: [...new Set(scenes.flatMap((s) => s.textSizes))] };
  const moving = (id: string) => !!c.info[id]?.usesTime;
  scenes.forEach((s, k) => {
    const opacity = scenes.length === 1 ? 1 : fade + ((1 - fade) * k) / (scenes.length - 1);
    for (const item of s.items) {
      if (!moving(item.id)) {
        if (k === scenes.length - 1) out.items.push(item);
        continue;
      }
      out.items.push(k === scenes.length - 1 ? item : { ...item, id: `${item.id}@${k}`, opacity: (item.opacity ?? 1) * opacity });
    }
  });
  // still objects first (in drawing order), then the moments from earliest to latest
  out.items.sort((a, b) => Number(a.id.includes('@') || moving(a.id)) - Number(b.id.includes('@') || moving(b.id)));
  out.checks = last.checks.map((r) => scenes.map((s) => s.checks.find((x) => x.index === r.index)!).find((x) => x && !x.ok) ?? r);
  return out;
}

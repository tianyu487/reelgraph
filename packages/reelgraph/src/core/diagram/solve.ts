/**
 * Dragging in the editor: the mouse says where a point of an object should be,
 * and we solve for the one parameter that puts it there. What gets written is
 * the parameter, never a coordinate: `L0 + x + 1 cm` stays an expression.
 *
 * - Linear in the parameter (most cases): two evaluations give slope and
 *   intercept, the value follows exactly.
 * - Otherwise: the range is scanned and every local minimum of the distance is
 *   refined; of the best ones, the one nearest the previous value is taken, so a
 *   drag never jumps to another branch.
 * - The value snaps to the parameter's step (or a fine default) and stays in
 *   min–max.
 * - A check that held when the drag started and would fail stops the drag at
 *   the last value where it still holds (bisection to the step), unless the
 *   caller says to go through.
 *
 * Objects that depend on no parameter at all are moved by rewriting their
 * literal coordinates instead (`literalMove`).
 */
import { formatValue, fromSI, fromSIDelta, parseUnit, toSI, toSIDelta, type Quantity } from '../expr';
import { buildScene, type CheckResult, type CompiledDiagram } from './build';
import type { DiagramObject, Expr } from './types';

export interface ParamView {
  name: string;
  label?: string;
  /** The unit values are written in (as in the code). */
  unit: string;
  /** The unit values are shown in. */
  show: string;
  /** Current value, in `unit`. */
  value: number;
  /** Value in the code, in `unit`. */
  code: number;
  min?: number;
  max?: number;
  step?: number;
  fixed: boolean;
  source?: string;
}

const inUnit = (q: Quantity, si: number | undefined) => (si === undefined ? undefined : fromSI(si, q.unit));

/** A parameter as the editor shows it; `overrides` are the current values (param units). */
export function paramView(c: CompiledDiagram, name: string, overrides: Record<string, number> = {}): ParamView {
  const q = c.model.quantities.get(name);
  if (!q || q.kind !== 'param') throw new Error(`没有参数 ${name}`);
  const code = c.asset.params?.[name]?.value ?? inUnit(q, q.value)!;
  return {
    name,
    label: q.label,
    unit: q.unit.text,
    show: q.show.text,
    value: overrides[name] ?? code,
    code,
    min: inUnit(q, q.min),
    max: inUnit(q, q.max),
    step: c.asset.params?.[name]?.step,
    fixed: !!q.fixed,
    source: q.source,
  };
}

/** The resolution a dragged value is rounded to, in the parameter's unit. */
export function precisionOf(p: ParamView): number {
  if (p.step && p.step > 0) return p.step;
  if (p.min !== undefined && p.max !== undefined && p.max > p.min) return 10 ** (Math.floor(Math.log10(p.max - p.min)) - 3);
  return 10 ** (Math.floor(Math.log10(Math.abs(p.value) || 1)) - 4);
}

/** Rounds to a multiple of q without binary noise (0.30000000000000004 → 0.3). */
export function roundTo(v: number, q: number, mode: 'round' | 'floor' | 'ceil' = 'round'): number {
  const k = Math[mode](v / q + (mode === 'round' ? 0 : mode === 'floor' ? 1e-9 : -1e-9));
  const decimals = Math.max(0, Math.min(15, -Math.floor(Math.log10(q)) + 2));
  const r = Number((k * q).toFixed(decimals));
  return Object.is(r, -0) ? 0 : r;
}

/** "振幅 A = 3.1 cm": the value in its display unit, as many decimals as the step needs. */
export function describeValue(p: ParamView, value: number = p.value): string {
  const show = parseUnit(p.show, { affine: true });
  const unit = parseUnit(p.unit, { affine: true });
  // the precision is a step (a difference): no °C offset
  const q = fromSIDelta(toSIDelta(precisionOf(p), unit), show);
  const decimals = Math.max(0, Math.min(10, Math.ceil(-Math.log10(q) - 1e-9)));
  return formatValue(toSI(value, unit), p.show, `.${decimals}f`).replace(/ /g, ' ');
}

const title = (p: ParamView) => (p.label ? `${p.label} ${p.name}` : p.name);

/**
 * Parameters that dragging this object can change: not fixed, not time. The
 * object's drag hint comes first, then parameters its own expressions read,
 * then those it gets through what it is attached to.
 */
export function dragCandidates(c: CompiledDiagram, object: string): string[] {
  const info = c.info[object];
  if (!info) return [];
  const free = info.params.filter((p) => !c.model.quantities.get(p)?.fixed);
  const direct = new Set(info.reads.flatMap((r) => c.model.upstreamParams(r)));
  const rank = (p: string) => (p === info.drag ? 0 : direct.has(p) ? 1 : 2);
  return free.sort((a, b) => rank(a) - rank(b) || free.indexOf(a) - free.indexOf(b));
}

/** The objects that must be drawn to know where `object` is. */
function closure(c: CompiledDiagram, object: string): Set<string> {
  return new Set([object, ...(c.info[object]?.uses ?? [])]);
}

export type DragStatus = 'ok' | 'min' | 'max' | 'blocked' | 'independent' | 'invalid';

export interface DragResult {
  param: string;
  /** The value to write, in the parameter's unit (the start value when nothing can change). */
  value: number;
  status: DragStatus;
  /** The check that stopped the drag. */
  blockedBy?: CheckResult;
  /** Checks that fail at `value` but held when the drag started (only when going through). */
  failing: CheckResult[];
  /** Distance between the dragged point and the mouse after solving, page mm. */
  residual: number;
  message: string;
}

export interface DragSession {
  c: CompiledDiagram;
  object: string;
  anchor: string;
  param: ParamView;
  t: number;
  /** Values of all manual overrides when the drag started (param units). */
  base: Record<string, number>;
  /** Checks when the drag started. */
  startChecks: CheckResult[];
  /** Last value returned, for continuity. */
  last: number;
}

export function startDrag(
  c: CompiledDiagram,
  options: { object: string; anchor: string; param: string; t: number; overrides?: Record<string, number> },
): DragSession {
  const base = { ...(options.overrides ?? {}) };
  const param = paramView(c, options.param, base);
  const startChecks = buildScene(c, options.t, base, { forChecks: true }).checks;
  return { c, object: options.object, anchor: options.anchor, param, t: options.t, base, startChecks, last: param.value };
}

/** Where the dragged point is when the parameter has value p, or null where the diagram cannot be drawn. */
function pointAt(s: DragSession, p: number): [number, number] | null {
  const scene = buildScene(s.c, s.t, { ...s.base, [s.param.name]: p }, { only: closure(s.c, s.object) });
  if (scene.errors.length) return null;
  return scene.anchors[`${s.object}.${s.anchor}`] ?? null;
}

function checksAt(s: DragSession, p: number): CheckResult[] {
  return buildScene(s.c, s.t, { ...s.base, [s.param.name]: p }, { forChecks: true }).checks;
}

/** Checks that held at the start and fail at value p. */
function newlyFailing(s: DragSession, p: number): CheckResult[] {
  const held = new Set(s.startChecks.filter((r) => r.ok).map((r) => r.index));
  return checksAt(s, p).filter((r) => !r.ok && held.has(r.index));
}

const dist2 = (a: readonly [number, number], b: readonly [number, number]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** Golden-section search for a minimum of g on [a, b]. */
function minimize(g: (x: number) => number, a: number, b: number, tol: number): number {
  const r = (Math.sqrt(5) - 1) / 2;
  let c = b - r * (b - a);
  let d = a + r * (b - a);
  let gc = g(c);
  let gd = g(d);
  for (let i = 0; i < 200 && Math.abs(b - a) > tol; i++) {
    if (gc < gd) {
      b = d;
      d = c;
      gd = gc;
      c = b - r * (b - a);
      gc = g(c);
    } else {
      a = c;
      c = d;
      gc = gd;
      d = a + r * (b - a);
      gd = g(d);
    }
  }
  return (a + b) / 2;
}

/** The search interval: min–max, or a window around the current value when unbounded. */
function domain(p: ParamView, around: number): [number, number] {
  const span = Math.max(Math.abs(around), precisionOf(p) * 1000);
  return [p.min ?? around - span, p.max ?? around + span];
}

/** Solves for the value that puts the dragged point at `target` (page mm). */
export function dragTo(s: DragSession, target: readonly [number, number], options: { ignoreChecks?: boolean } = {}): DragResult {
  const p = s.param;
  const q = precisionOf(p);
  const v0 = p.value;
  const here = pointAt(s, s.last) ?? pointAt(s, v0);
  const done = (value: number, status: DragStatus, extra: Partial<DragResult> = {}): DragResult => {
    const at = pointAt(s, value);
    const residual = at ? Math.sqrt(dist2(at, target)) : Infinity;
    const shown = describeValue(p, value);
    const message =
      status === 'min'
        ? `已到下限 ${shown}`
        : status === 'max'
          ? `已到上限 ${shown}`
          : status === 'blocked'
            ? `${title(p)} = ${shown}：被检查拦住——${extra.blockedBy?.message}（按住 Alt 可越过）`
            : status === 'independent'
              ? `这一时刻 ${s.object} 的位置与 ${title(p)} 无关，请换一个时刻，或拖动其他参数`
              : status === 'invalid'
                ? `${title(p)} 在这里画不出图`
                : `${title(p)} = ${shown}`;
    if (status !== 'independent' && status !== 'invalid') s.last = value;
    return { param: p.name, value, status, failing: [], residual, message, ...extra };
  };
  if (!here) return done(v0, 'invalid');

  const [lo, hi] = domain(p, s.last);
  // linear? f(x) = a + b x, checked at spread points
  const xs = [lo, hi, lo + (hi - lo) * 0.25, lo + (hi - lo) * 0.5, lo + (hi - lo) * 0.75, s.last];
  const fs = xs.map((x) => pointAt(s, x));
  let solution: number | null = null;
  let independent = false;
  if (fs.every(Boolean)) {
    const [fa, fb] = [fs[0]!, fs[1]!];
    const b: [number, number] = [(fb[0] - fa[0]) / (hi - lo), (fb[1] - fa[1]) / (hi - lo)];
    const scale = 1 + Math.max(...fs.map((f) => Math.hypot(f![0], f![1])));
    const linear = xs.every((x, i) => Math.sqrt(dist2(fs[i]!, [fa[0] + b[0] * (x - lo), fa[1] + b[1] * (x - lo)])) <= 1e-9 * scale);
    if (linear) {
      const bb = b[0] * b[0] + b[1] * b[1];
      if (Math.sqrt(bb) * (hi - lo) < 1e-6) independent = true;
      else solution = s.last + (b[0] * (target[0] - here[0]) + b[1] * (target[1] - here[1])) / bb;
    }
  }
  if (solution === null && !independent) {
    // non-linear: every local minimum of the distance, refined; nearest good one to the last value
    const N = 400;
    const grid = Array.from({ length: N + 1 }, (_, i) => lo + ((hi - lo) * i) / N);
    const g = (x: number) => {
      const f = pointAt(s, x);
      return f ? dist2(f, target) : Infinity;
    };
    const gs = grid.map(g);
    const valid = grid.map((_, i) => Number.isFinite(gs[i]));
    const spread = Math.max(
      0,
      ...grid.map((x, i) => (valid[i] ? Math.sqrt(dist2(pointAt(s, x)!, here)) : 0)).filter((d) => Number.isFinite(d)),
    );
    if (spread < 1e-6) independent = true;
    else {
      const minima: { x: number; d: number }[] = [];
      for (let i = 0; i <= N; i++) {
        if (!valid[i]) continue;
        const left = i === 0 || !valid[i - 1] || gs[i - 1] >= gs[i];
        const right = i === N || !valid[i + 1] || gs[i + 1] >= gs[i];
        if (!left || !right) continue;
        const a = grid[Math.max(0, i - 1)];
        const b = grid[Math.min(N, i + 1)];
        const x = minimize(g, a, b, Math.max(1e-12 * Math.max(Math.abs(a), Math.abs(b)), 1e-15));
        minima.push({ x, d: Math.sqrt(g(x)) });
      }
      if (minima.length) {
        const best = Math.min(...minima.map((m) => m.d));
        const good = minima.filter((m) => m.d <= best + 0.01);
        good.sort((a, b) => Math.abs(a.x - s.last) - Math.abs(b.x - s.last));
        solution = good[0].x;
      }
    }
  }
  if (independent) return done(v0, 'independent');
  if (solution === null) return done(s.last, 'invalid');

  // snap, then keep inside min–max
  let status: DragStatus = 'ok';
  let value = roundTo(solution, q);
  if (p.min !== undefined && value < p.min) {
    value = p.step ? roundTo(p.min, q, 'ceil') : p.min;
    if (solution < p.min - q / 2) status = 'min';
  }
  if (p.max !== undefined && value > p.max) {
    value = p.step ? roundTo(p.max, q, 'floor') : p.max;
    if (solution > p.max + q / 2) status = 'max';
  }

  // checks that held at the start may not be broken by dragging (unless told to go through)
  const broken = newlyFailing(s, value);
  if (broken.length && options.ignoreChecks) return done(value, status, { failing: broken });
  if (broken.length) {
    let good = v0;
    let bad = value;
    if (newlyFailing(s, good).length) return done(v0, 'blocked', { blockedBy: broken[0] });
    while (Math.abs(bad - good) > q) {
      const mid = (good + bad) / 2;
      if (newlyFailing(s, mid).length) bad = mid;
      else good = mid;
    }
    // the last value on the grid that still holds, on the side of the start value
    let stop = roundTo(good, q, bad > good ? 'floor' : 'ceil');
    if (newlyFailing(s, stop).length) stop = roundTo(stop + (bad > good ? -q : q), q);
    if (newlyFailing(s, stop).length) stop = v0;
    return done(stop, 'blocked', { blockedBy: newlyFailing(s, bad)[0] ?? broken[0] });
  }
  return done(value, status);
}

// ---- objects that depend on no parameter: move their literal coordinates ----------

const LITERAL = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*([A-Za-zµ°]+)?\s*$/;

/** The unit of the left side of a frame scale: '1 cm = 7 mm' → 'cm'. */
function scaleUnit(c: CompiledDiagram, frame: string | undefined): string {
  if (!frame) return 'mm';
  const f = c.asset.frames?.[frame];
  const spec = f && 'scale' in f ? f.scale : undefined;
  const text = typeof spec === 'string' ? spec : spec?.x;
  return /^\s*[-+\d.eE]*\s*([^=]*?)\s*=/.exec(text ?? '')?.[1] || 'mm';
}

/** Moves a literal coordinate by `d` SI units; null when it is not a literal. */
function shift(e: Expr | undefined, d: number, fallbackUnit: string, pageMmPerSI: number): Expr | null {
  let value: number;
  let unit: string;
  if (typeof e === 'number') {
    if (e !== 0) return null;
    value = 0;
    unit = fallbackUnit;
  } else if (typeof e === 'string') {
    const m = LITERAL.exec(e);
    if (!m) return null;
    value = Number(m[1]);
    unit = m[2] ?? fallbackUnit;
    if (!m[2] && value !== 0) return null;
  } else return null;
  let u;
  try {
    u = parseUnit(unit, { affine: true });
  } catch {
    return null;
  }
  // a drag moves by a difference: no °C offset
  const next = value + fromSIDelta(d, u);
  // enough decimals for 0.01 mm on the page
  const unitMm = toSIDelta(1, u) * pageMmPerSI;
  const decimals = Math.max(0, Math.min(6, Math.ceil(Math.log10(unitMm / 0.01))));
  const r = Number(next.toFixed(decimals));
  return `${Object.is(r, -0) ? 0 : r} ${unit}`;
}

/**
 * New property values that move an object without parameters by `delta` (page mm),
 * or why it cannot be moved that way.
 */
export function literalMove(
  c: CompiledDiagram,
  object: string,
  delta: readonly [number, number],
): { changes: Partial<Record<string, unknown>> } | { error: string } {
  const o = c.asset.objects[object] as DiagramObject | undefined;
  if (!o) return { error: `没有对象 ${object}` };
  const fname = o.frame;
  const spec = fname ? c.asset.frames?.[fname] : undefined;
  if (fname && !spec) return { error: `没有坐标系 ${fname}` };
  if (spec && ('box' in spec || 'cell' in spec || 'inset' in spec || 'projection' in spec)) return { error: '数据坐标系里不依赖参数的对象，请在代码里改它的坐标' };
  const scale = (axis: 'x' | 'y') => {
    // page mm per SI unit along an axis of the object's frame
    if (!spec) return 1000;
    const text = typeof spec.scale === 'string' ? spec.scale : spec.scale[axis];
    const m = /^\s*([-+\d.eE]+)?\s*([^=]*?)\s*=\s*([-+\d.eE]+)\s*(\w+)\s*$/.exec(text);
    if (!m) return NaN;
    const left = toSI(Number(m[1] ?? 1), parseUnit(m[2]));
    const right = toSI(Number(m[3]), parseUnit(m[4])) * 1000;
    return right / left;
  };
  const kx = scale('x');
  const ky = scale('y');
  if (!(kx > 0 && ky > 0)) return { error: '读不出坐标系的比例' };
  const dx = delta[0] / kx;
  const dy = ((spec?.yUp ? -1 : 1) * delta[1]) / ky;
  const unit = scaleUnit(c, fname);
  const move = (p: unknown): unknown | null => {
    if (!Array.isArray(p) || p.length !== 2) return null;
    const x = shift(p[0], dx, unit, kx);
    const y = shift(p[1], dy, unit, ky);
    return x !== null && y !== null ? [x, y] : null;
  };
  const props: Record<string, string[]> = {
    line: ['from', 'to'],
    spring: ['from', 'to'],
    ground: ['from', 'to'],
    dimension: ['from', 'to'],
    rect: ['center'],
    circle: ['center'],
    arc: ['center'],
    angle: ['at'],
    label: ['at'],
    legend: ['at'],
    vector: ['from'],
  };
  const changes: Record<string, unknown> = {};
  const record = o as unknown as Record<string, unknown>;
  if (o.type === 'polyline') {
    const moved = (o.points ?? []).map(move);
    if (moved.some((m) => m === null)) return { error: '有的点由锚点或表达式决定，不能直接移动' };
    changes.points = moved;
  } else if (o.type === 'guide') {
    if (o.x !== undefined) {
      const x = shift(o.x, dx, unit, kx);
      if (x === null) return { error: '位置由表达式决定，不能直接移动' };
      changes.x = x;
    } else {
      const y = shift(o.y, dy, unit, ky);
      if (y === null) return { error: '位置由表达式决定，不能直接移动' };
      changes.y = y;
    }
  } else if (props[o.type]) {
    for (const key of props[o.type]) {
      const moved = move(record[key]);
      if (moved === null) return { error: `${key} 由锚点或表达式决定，不能直接移动` };
      changes[key] = moved;
    }
  } else {
    return { error: '坐标轴、曲线和数据跟着坐标系走：改坐标系的原点来移动它们' };
  }
  return { changes };
}

/** The anchor of an object nearest to a page point. */
export function nearestAnchor(anchors: Record<string, [number, number]>, object: string, at: readonly [number, number]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const [key, p] of Object.entries(anchors)) {
    const dot = key.indexOf('.');
    if (key.slice(0, dot) !== object) continue;
    const d = dist2(p, at);
    if (d < bestD) {
      bestD = d;
      best = key.slice(dot + 1);
    }
  }
  return best;
}

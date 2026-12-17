/**
 * Checks beyond the current picture.
 *
 * - Over time: checks that depend on t are evaluated at evenly spaced times
 *   over the span the diagram is shown, and the first failing time is refined
 *   by bisection.
 * - Over the parameter ranges ("drag test"): a figure that looks right with the
 *   current values may still be wrong for others. Every parameter a check
 *   depends on is varied over its min–max: the current values, the corners of
 *   the range box (or each parameter alone at its ends when there are many),
 *   and 64 random points from a fixed seed, so every run gives the same result.
 *
 * Both are generators that yield their progress (0–1), so the editor can run
 * them in small slices without blocking; `run()` drives one to the end.
 */
import { buildScene, type CheckResult, type CompiledDiagram } from './build';
import { describeValue, paramView } from './solve';

export interface TimeFailure {
  check: CheckResult;
  /** First time it fails, seconds. */
  t: number;
}

export interface TimeScan {
  failures: TimeFailure[];
  /** Times evaluated. */
  samples: number;
}

/** Checks whose result can change with time: they read t, or a parameter that keyframes animate. */
function timedChecks(c: CompiledDiagram, animated: string[] = []): Set<number> {
  const moving = new Set(animated);
  return new Set(c.checkInfo.filter((i) => i.usesTime || i.params.some((p) => moving.has(p))).map((i) => i.index));
}

/** Golden-section search for the time where `f` is smallest on [a, b]. */
function lowest(f: (t: number) => number, a: number, b: number, tol: number): number {
  const r = (Math.sqrt(5) - 1) / 2;
  let c = b - r * (b - a);
  let d = a + r * (b - a);
  let fc = f(c);
  let fd = f(d);
  while (b - a > tol) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - r * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + r * (b - a);
      fd = f(d);
    }
  }
  return (a + b) / 2;
}

/**
 * Checks that depend on t, over [from, to]. Sampled evenly (default 120 times);
 * for geometric checks, every local minimum of the margin between samples is
 * refined too, so a failure narrower than the sample spacing is still found.
 * The first failing time is located to 1 ms.
 */
export function* scanTime(
  c: CompiledDiagram,
  options: {
    from: number;
    to: number;
    overrides?: Record<string, number>;
    /** Values that change with time (a layer's keyframed parameters), on top of `overrides`. */
    overridesAt?: (t: number) => Record<string, number>;
    /** Parameters those values animate: checks depending on them change with time too. */
    animated?: string[];
    samples?: number;
  },
): Generator<number, TimeScan> {
  const timed = timedChecks(c, options.animated);
  if (!timed.size || !(options.to > options.from)) return { failures: [], samples: 0 };
  const N = Math.max(2, options.samples ?? 120);
  const overrides = options.overrides ?? {};
  const at = (t: number) =>
    buildScene(c, t, { ...overrides, ...options.overridesAt?.(t) }, { forChecks: true }).checks.filter((r) => timed.has(r.index));
  const times = Array.from({ length: N + 1 }, (_, i) => options.from + ((options.to - options.from) * i) / N);
  const results: CheckResult[][] = [];
  for (let i = 0; i <= N; i++) {
    results.push(at(times[i]));
    if (i % 10 === 0) yield (i / N) * 0.8;
  }
  const one = (t: number, index: number) => at(t).find((r) => r.index === index)!;
  /** First failing time in (good, bad], to 1 ms. */
  const crossing = (index: number, good: number, bad: number) => {
    let check = one(bad, index);
    while (bad - good > 1e-3) {
      const mid = (good + bad) / 2;
      const m = one(mid, index);
      if (m.ok) good = mid;
      else {
        bad = mid;
        check = m;
      }
    }
    return { check, t: bad };
  };
  const failures: TimeFailure[] = [];
  for (const index of timed) {
    const col = results.map((rs) => rs.find((r) => r.index === index));
    if (!col[0]) continue;
    let found: TimeFailure | null = col[0].ok ? null : { check: col[0], t: times[0] };
    const firstBad = col.findIndex((r) => r && !r.ok);
    // between samples: dips of the margin that the samples did not catch. Not for the ODE
    // self-check: its margin is the solver's rounding-level noise, a dip at every sample
    const end = firstBad === -1 ? N : firstBad;
    if (col[0].kind === 'odeAccuracy') {
      if (!found && firstBad > 0) found = crossing(index, times[firstBad - 1], times[firstBad]);
      if (found) failures.push(found);
      continue;
    }
    for (let i = 1; !found && i < end; i++) {
      const m = col[i]?.margin;
      const l = col[i - 1]?.margin;
      const r = col[i + 1]?.margin;
      // (a flat stretch, e.g. a margin set by something that does not move, is no dip)
      if (m === undefined || l === undefined || r === undefined || m > l || m > r || (m === l && m === r)) continue;
      const margin = (t: number) => one(t, index).margin ?? Infinity;
      const tMin = lowest(margin, times[i - 1], times[i + 1], 1e-5);
      if (one(tMin, index).ok) continue;
      found = crossing(index, times[i - 1], tMin);
    }
    if (!found && firstBad > 0) found = crossing(index, times[firstBad - 1], times[firstBad]);
    if (found) failures.push(found);
  }
  yield 1;
  return { failures: failures.sort((a, b) => a.check.index - b.check.index), samples: N + 1 };
}

export interface RangeFailure {
  check: CheckResult;
  /** The parameter values (their own units) where it fails: only the ones the check depends on. */
  values: Record<string, number>;
  /** "振幅 A = 5 cm、弹簧原长 L0 = 4 cm" */
  where: string;
  /** Time it failed at, when the check depends on time. */
  t?: number;
  /** In how many of the sampled points it failed. */
  count: number;
}

export interface RangeScan {
  failures: RangeFailure[];
  /** Parameters that checks depend on but that have no min–max: they cannot be scanned. */
  unbounded: string[];
  /** Parameter combinations evaluated. */
  samples: number;
}

/** A small deterministic random generator (mulberry32). */
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Checks over the parameter ranges, at the given times (time-dependent checks) or at times[0]. */
export function* scanRange(
  c: CompiledDiagram,
  options: {
    overrides?: Record<string, number>;
    times: number[];
    random?: number;
    seed?: number;
    /** Values that change with time (a layer's keyframed parameters): not varied, taken from here. */
    overridesAt?: (t: number) => Record<string, number>;
    animated?: string[];
  },
): Generator<number, RangeScan> {
  const overrides = options.overrides ?? {};
  const animated = new Set(options.animated ?? []);
  const involved = [...new Set(c.checkInfo.flatMap((i) => i.params))].filter((p) => !c.model.quantities.get(p)?.fixed && !animated.has(p));
  const views = Object.fromEntries(involved.map((p) => [p, paramView(c, p, overrides)]));
  const unbounded = involved.filter((p) => views[p].min === undefined || views[p].max === undefined);
  const free = involved.filter((p) => !unbounded.includes(p));
  const current = Object.fromEntries(free.map((p) => [p, views[p].value]));

  const points: Record<string, number>[] = [current];
  if (free.length <= 4) {
    for (let mask = 0; mask < 1 << free.length; mask++) {
      points.push(Object.fromEntries(free.map((p, i) => [p, mask & (1 << i) ? views[p].max! : views[p].min!])));
    }
  } else {
    for (const p of free) {
      points.push({ ...current, [p]: views[p].min! }, { ...current, [p]: views[p].max! });
    }
  }
  const rnd = random(options.seed ?? 0x5eed);
  for (let k = 0; k < (options.random ?? 64); k++) {
    points.push(Object.fromEntries(free.map((p) => [p, views[p].min! + (views[p].max! - views[p].min!) * rnd()])));
  }

  const timed = timedChecks(c, options.animated);
  const times = options.times.length ? options.times : [c.asset.at ?? 0];
  const paramsOf = new Map(c.checkInfo.map((i) => [i.index, i.params]));
  const found = new Map<number, RangeFailure>();
  if (!free.length) return { failures: [], unbounded, samples: 0 };
  for (let k = 0; k < points.length; k++) {
    const values = { ...overrides, ...points[k] };
    const failedHere = new Set<number>();
    for (let ti = 0; ti < times.length; ti++) {
      const t = times[ti];
      for (const r of buildScene(c, t, { ...values, ...options.overridesAt?.(t) }, { forChecks: true }).checks) {
        // checks that do not depend on time are evaluated once per point
        if ((ti > 0 && !timed.has(r.index)) || r.ok || failedHere.has(r.index)) continue;
        failedHere.add(r.index);
        const prev = found.get(r.index);
        if (prev) {
          prev.count++;
          continue;
        }
        const relevant = (paramsOf.get(r.index) ?? []).filter((p) => p in points[k]);
        found.set(r.index, {
          check: r,
          values: Object.fromEntries(relevant.map((p) => [p, points[k][p]])),
          where: relevant.map((p) => `${views[p].label ? `${views[p].label} ` : ''}${p} = ${describeValue(views[p], points[k][p])}`).join('、'),
          ...(timed.has(r.index) ? { t } : {}),
          count: 1,
        });
      }
    }
    yield (k + 1) / points.length;
  }
  return { failures: [...found.values()].sort((a, b) => a.check.index - b.check.index), unbounded, samples: points.length };
}

/** Runs a scan to the end. */
export function run<T>(gen: Generator<number, T>): T {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

export interface TextScanFailure {
  message: string;
  /** Where it was found, in words (parameter values), empty at the current values. */
  where: string;
  t: number;
  /** Which whole-picture check: -2 text collisions, -3 insets over data. */
  index: number;
}

/**
 * The text collision and inset checks (which needs the whole picture, so the other scans leave it out) over
 * time and over the parameter ranges: every parameter that can change (not fixed, with min–max, not
 * keyframed) at its current value and alone at each end of its range, at each of `times`.
 * Returns the first collision found, or null.
 */
export function* scanText(
  c: CompiledDiagram,
  options: {
    times: number[];
    overrides?: Record<string, number>;
    overridesAt?: (t: number) => Record<string, number>;
    animated?: string[];
    ranges?: boolean;
    /** Checks already reported as failing (not looked for again). */
    skip?: number[];
  },
): Generator<number, TextScanFailure | null> {
  const overrides = options.overrides ?? {};
  const animated = new Set(options.animated ?? []);
  const points: { values: Record<string, number>; where: string }[] = [{ values: {}, where: '' }];
  if (options.ranges !== false) {
    for (const q of c.model.quantities.values()) {
      if (q.kind !== 'param' || q.fixed || animated.has(q.name)) continue;
      const view = paramView(c, q.name, overrides);
      if (view.min === undefined || view.max === undefined) continue;
      for (const v of [view.min, view.max]) {
        if (v === view.value) continue;
        points.push({ values: { [q.name]: v }, where: `${view.label ? `${view.label} ` : ''}${q.name} = ${describeValue(view, v)}` });
      }
    }
  }
  const times = options.times.length ? options.times : [c.asset.at ?? 0];
  for (let k = 0; k < points.length; k++) {
    for (const t of times) {
      const scene = buildScene(c, t, { ...overrides, ...points[k].values, ...options.overridesAt?.(t) });
      if (scene.errors.length) continue; // reported by the other checks
      // the checks that need the whole picture: text collisions (-2), insets covering data (-3), lines along outlines (-4)
      const r = scene.checks.find((x) => (x.index === -2 || x.index === -3 || x.index === -4) && !x.ok && !(options.skip ?? []).includes(x.index));
      if (r) return { message: r.message, where: points[k].where, t, index: r.index };
    }
    yield (k + 1) / points.length;
  }
  return null;
}

/**
 * The first of `times` at which the figure cannot be drawn (an ODE asked beyond its interval, a value that
 * leaves an axis, …): what a video frame would show as an error message. Null when every moment draws.
 */
export function firstDrawError(c: CompiledDiagram, options: { times: number[]; overridesAt?: (t: number) => Record<string, number> }): { t: number; message: string } | null {
  for (const t of options.times) {
    const scene = buildScene(c, t, options.overridesAt?.(t) ?? {});
    if (scene.errors.length) return { t, message: scene.errors[0] };
  }
  return null;
}

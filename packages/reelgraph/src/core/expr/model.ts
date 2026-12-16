/**
 * The parameter model of a diagram: parameters with units and ranges, derived
 * quantities written as expressions, and the built-in time `t`.
 *
 * `compileModel` checks everything up front and collects every problem, each
 * with where it is (`derived.x 第 1 行第 9 列`). Then values are computed in
 * dependency order, in SI units, deterministically. An `Evaluator` keeps the
 * values and recomputes only what a change affects.
 */
import { analyze, compile, type Compiled, type Type } from './compile';
import { CONSTANTS, ExprError, FUNCTIONS, locate, namesIn, parseExpr, type Node } from './parse';
import { DIMENSIONLESS, UnitError, describeDims, dimsEqual, mulDims, parseUnit, toSI, toSIDelta, type Dims, type UnitDef } from './units';
import { OdeError, solveOde, type OdeSolution } from '../numeric/ode';
import { FitError, levmar, type FitResult } from '../numeric/fit';
import { QuadError, integrateTabulated, integrateTabulatedProduct } from '../numeric/quad';

export interface ParamSpec {
  /** In `unit`. A literal number, so the editor can write a changed value back into the code. */
  value: number;
  /** As written, e.g. 'm', 'N/m', 'rad'. Omitted = dimensionless. */
  unit?: string;
  /** In `unit`, or a constant expression such as '-pi'. */
  min?: number | string;
  max?: number | string;
  /** Dragging snaps to multiples of this, in `unit`. */
  step?: number;
  label?: string;
  /** Unit for showing the value, e.g. 'cm' for a length stored in m. */
  show?: string;
  /** Never changed by dragging. */
  fixed?: boolean;
  /** Where the number comes from, e.g. 'CODATA 2022'. */
  source?: string;
}

export type DerivedSpec = string | { expr: string; unit?: string; label?: string };

/**
 * An initial value problem. The states become quantities that depend on t
 * (from the solver's continuous output); each event becomes a time quantity.
 * Solved with Dormand–Prince 5(4), rtol 1e-10 by default (src/core/numeric/ode.ts).
 */
export interface OdeSpec {
  /** Initial value of every state, with its unit: { theta: 'theta0', omega: '0 rad/s' }. */
  init: Record<string, string | number>;
  /** Rate of change of every state: { theta: 'omega', omega: '-g/L * sin(theta)' }. Units are checked. */
  rates: Record<string, string>;
  /** Start time (default 0 s). */
  from?: string | number;
  /** End time, e.g. '10 s' or '3*T0'. */
  to: string | number;
  /**
   * Times where an expression crosses zero, each a quantity: { T: { when: 'omega', direction: 'down' } }.
   * `occurrence` picks the n-th crossing (default 1); `stop` ends the solution there (the states then keep their final values).
   */
  events?: Record<string, { when: string; direction?: 'up' | 'down' | 'both'; occurrence?: number; stop?: boolean }>;
  /** Relative tolerance (default 1e-10). Every solution is checked against one at rtol/10. */
  rtol?: number;
}

/**
 * Least-squares fit of a model to a data table (Levenberg–Marquardt, src/core/numeric/fit.ts).
 * The fitted parameters become quantities, with standard uncertainties; so do
 * `<fit>_chi2`, `<fit>_dof` and `<fit>_redchi2`.
 */
export interface FitSpec {
  data: string;
  /** Column of the independent variable; its name is the variable in `model`. */
  x: string;
  y: string;
  /** Column of measurement standard deviations. Without it the uncertainties are scaled by the reduced χ². */
  sigma?: string;
  model: string;
  /** Starting values with units: { A: '2 cm', gamma: '0.5 1/s' }. */
  params: Record<string, string | number>;
  /** More starting points; the converged fit with the smallest χ² wins. */
  starts?: Record<string, string | number>[];
  /** Fit only the rows matching (see `where` on objects); resolved before the model is compiled. */
  where?: Record<string, unknown>;
}

/**
 * ∫ y dx of tabulated data (e.g. ΔEQE(λ) × photon flux(λ) over λ): the quantity `name` of
 * `integrals: { name: spec }`. The curve is the straight-line curve through the rows, and the
 * integral of it is exact (trapezoid rule; src/core/numeric/quad.ts); with `times`, the product
 * of two such curves on their own grids is integrated exactly too (a quadratic between merged knots).
 * The result's dimension is dims(y)·dims(x) (·dims(times.y)).
 */
export interface IntegralSpec {
  /** The table. */
  data: string;
  /** Column of the variable of integration: strictly increasing or strictly decreasing (then read backwards). */
  x: string;
  /**
   * The integrand: a column, or an expression of the table's columns and of model quantities,
   * e.g. 'eqe3 - eqe1'. It is computed at every row, and those values are joined by straight
   * lines (for a linear expression, such as a difference of columns, that is the same curve as the
   * difference of the columns' lines). For a product of two curves use `times`.
   */
  y: string;
  /** A second curve multiplying the first, on its own grid: { data, x, y } (data and x default to the first's). */
  times?: { data?: string; x?: string; y: string; where?: Record<string, unknown> };
  /** Limits, with units (e.g. '700 nm'); default: the whole table (with `times`: where both tables overlap). No extrapolation. */
  from?: string | number;
  to?: string | number;
  /** Declared unit: checked against the result, and used to show it. */
  unit?: string;
  label?: string;
  /** Rows of `data` to use (see `where` on objects); resolved before the model is compiled. */
  where?: Record<string, unknown>;
}

/** A fit as the diagram sees it: its data and its curve. */
export interface FitInfo {
  name: string;
  params: string[];
  xVar: string;
  xDims: Dims;
  yDims: Dims;
  /** SI. */
  x: number[];
  y: number[];
  absoluteSigma: boolean;
  result(values: Record<string, number>): FitResult;
  /** The fitted model at x (SI). */
  curve(values: Record<string, number>, x: number): number;
  /** The model at x with the fit parameters set to `p` (SI, in the order of `params`). */
  curveWith(values: Record<string, number>, x: number, p: ArrayLike<number>): number;
}

interface SimSolution {
  sol: OdeSolution;
  /** Ended early at a stopping event. */
  stopped: boolean;
  t1: number;
}

const fmtSI = (x: number) => String(Number(x.toPrecision(6)));
/** Key in a values object marking an evaluation at a tenth of the ODE tolerance (`evaluate(…, { fine: true })`). */
export const FINE = '$fine';

export interface ModelInput {
  params?: Record<string, ParamSpec>;
  derived?: Record<string, DerivedSpec>;
  odes?: Record<string, OdeSpec>;
  fits?: Record<string, FitSpec>;
  /** Integrals of tabulated data; each becomes a quantity. */
  integrals?: Record<string, IntegralSpec>;
  /** Statistics of data columns (max, min, mean…); each becomes a quantity. */
  stats?: Record<string, StatSpec>;
  /**
   * Data tables fits and integrals read: values as written, with each column's unit.
   * `rows`: for a selection of another table's rows, their 1-based numbers there (for messages).
   */
  data?: Record<string, { columns: Record<string, { unit: string; values: number[] }>; rows?: number[] }>;
}

/**
 * A statistic of one data column, as a quantity: `max`, `min`, `mean`, `median` (numpy's default, the mean of
 * the two middle values), `sd` (n − 1), `n` (rows), `sum`; or `argmax` / `argmin`: the value of column `at` on
 * the row where `column` is largest / smallest (the first such row). Rows can be chosen with `where`
 * (resolved by the diagram before the model). In the column's unit (`unit` to show another).
 */
export interface StatSpec {
  data: string;
  column: string;
  stat: 'max' | 'min' | 'mean' | 'median' | 'sd' | 'n' | 'sum' | 'argmax' | 'argmin';
  at?: string;
  unit?: string;
  label?: string;
  where?: Record<string, unknown>;
}

/** A problem in the model, with where it is. */
export class ModelError extends Error {
  constructor(
    /** e.g. 'derived.x', 'params.A.min' */
    public path: string,
    public detail: string,
    /** The expression text, when the problem is inside one. */
    public expr?: string,
    public line?: number,
    public col?: number,
  ) {
    super(`${path}${line ? ` 第 ${line} 行第 ${col} 列` : ''}：${detail}`);
  }
}

export interface Quantity {
  name: string;
  /** state: of an ODE (depends on t); event: a time an ODE found; fit: a fitted parameter or statistic; integral: of tabulated data. */
  kind: 'param' | 'derived' | 'time' | 'state' | 'event' | 'fit' | 'integral' | 'stat';
  dims: Dims;
  /** The unit it was written in (params) or declared with (derived); SI otherwise. */
  unit: UnitDef & { text: string };
  /** Unit used to show it. */
  show: UnitDef & { text: string };
  label?: string;
  /** Names read directly. */
  reads: string[];
  /** Depends on `t`, directly or through others. */
  usesTime: boolean;
  /** SI. Params only. */
  value?: number;
  min?: number;
  max?: number;
  step?: number;
  fixed?: boolean;
  source?: string;
  expr?: string;
}

const RESERVED = new Set(['t', 'and', 'or', 'not', ...Object.keys(CONSTANTS), ...FUNCTIONS]);
const NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const TIME_DIMS: Dims = [0, 0, 1, 0, 0, 0, 0];
const SI_UNIT = (dims: Dims) => ({ mul: 1, div: 1, dims, text: '' });

/** A known name close enough to be a typo of `name`, if any. Short names only match by case. */
function suggest(name: string, known: string[]): string | undefined {
  if (name.length <= 2) return known.find((k) => k.toLowerCase() === name.toLowerCase());
  return known.find((k) => k.length > 1 && editDistance(k, name) <= Math.max(1, Math.floor(name.length / 3)));
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

export interface CompiledModel {
  /** Every problem found. Empty means the model can be evaluated. */
  errors: ModelError[];
  quantities: ReadonlyMap<string, Quantity>;
  /** Derived quantities in an order where each comes after what it reads. */
  order: string[];
  /**
   * All values in SI at time t. Throws ModelError if a value cannot be computed.
   * `fine`: solve differential equations at a tenth of their tolerance (the accuracy self-check).
   */
  evaluate(t: number, overrides?: Record<string, number>, options?: { fine?: boolean }): Record<string, number>;
  /** The values at another time: what depends on t is recomputed (with the same accuracy as `values`). */
  atTime(values: Record<string, number>, t: number): Record<string, number>;
  fits: ReadonlyMap<string, FitInfo>;
  /** Standard uncertainty (SI) of a fitted parameter, at these values. */
  uncertainty(name: string, values: Record<string, number>): number | undefined;
  /** Names whose value changes when `name` changes (not including it), in evaluation order. */
  downstream(name: string): string[];
  /** Parameters `name` depends on, directly or indirectly. */
  upstreamParams(name: string): string[];
  /** A fresh incremental evaluator. */
  evaluator(): Evaluator;
  /**
   * Compiles an extra expression against this model (assertions, object properties, labels).
   * `locals` adds names only this expression can read, e.g. the variable of a plotted function.
   */
  expression(path: string, src: string, locals?: Record<string, Dims>): ModelExpression;
}

export interface ModelExpression {
  errors: ModelError[];
  type: Type | null;
  reads: string[];
  usesTime: boolean;
  /** Evaluates with the given values (SI). */
  run(values: Record<string, number>): number | boolean;
}

export function compileModel(input: ModelInput): CompiledModel {
  const errors: ModelError[] = [];
  const quantities = new Map<string, Quantity>();
  const params = input.params ?? {};
  const derived = input.derived ?? {};
  const fits = new Map<string, FitInfo>();

  const unitOf = (path: string, text: string | undefined): (UnitDef & { text: string }) | null => {
    try {
      // °C allowed: values in it are absolute temperatures (toSI adds 273.15); steps use toSIDelta
      return { ...parseUnit(text ?? '', { affine: true }), text: text ?? '' };
    } catch (err) {
      errors.push(new ModelError(path, err instanceof UnitError ? err.message : String(err)));
      return null;
    }
  };

  const checkName = (path: string, name: string): boolean => {
    if (!NAME.test(name)) {
      errors.push(new ModelError(path, `"${name}" 不能作为名字：只能用字母、数字和下划线，并以字母开头`));
      return false;
    }
    if (RESERVED.has(name)) {
      errors.push(new ModelError(path, `"${name}" 是保留的名字（时间 t、常数、函数名或 and/or/not），请换一个`));
      return false;
    }
    return true;
  };

  quantities.set('t', {
    name: 't',
    kind: 'time',
    dims: TIME_DIMS,
    unit: { ...SI_UNIT(TIME_DIMS), text: 's' },
    show: { ...SI_UNIT(TIME_DIMS), text: 's' },
    label: '时间',
    reads: [],
    usesTime: true,
  });

  // parameters
  for (const [name, spec] of Object.entries(params)) {
    const path = `params.${name}`;
    if (!checkName(path, name)) continue;
    if (typeof spec?.value !== 'number' || !Number.isFinite(spec.value)) {
      errors.push(new ModelError(`${path}.value`, '参数的值必须是一个写出来的数字（换算靠 unit），算出来的量请写进 derived'));
      continue;
    }
    const unit = unitOf(`${path}.unit`, spec.unit);
    if (!unit) continue;
    const show = spec.show === undefined ? unit : unitOf(`${path}.show`, spec.show);
    if (show && !dimsEqual(show.dims, unit.dims)) {
      errors.push(new ModelError(`${path}.show`, `显示单位 ${spec.show} 是 ${describeDims(show.dims)}，和参数的 ${describeDims(unit.dims)} 不一致`));
    }
    const bound = (key: 'min' | 'max'): number | undefined => {
      const b = spec[key];
      if (b === undefined) return undefined;
      if (typeof b === 'number') return toSI(b, unit);
      try {
        const node = parseExpr(b);
        const { type, errors: problems, types } = analyze(node, () => undefined);
        if (namesIn(node).some((r) => !(r.name in CONSTANTS)) || problems.length || !type || type.kind !== 'num') {
          errors.push(new ModelError(`${path}.${key}`, problems[0]?.message ?? `只能是数字或常数表达式（如 '-pi'、'5 cm'），不能引用其他量：${b}`));
          return undefined;
        }
        const v = compile(node, (sub) => (types.get(sub) as { dims?: Dims } | undefined)?.dims)(() => NaN) as number;
        // a bare number ('-pi') is in the parameter's unit; one written with a unit ('-90 deg', '50 %') is already SI
        if (!hasUnit(node)) {
          if (!isDimless(type.dims)) return undefined; // unreachable: no unit means dimensionless
          return toSI(v, unit);
        }
        if (!dimsEqual(type.dims, unit.dims)) {
          errors.push(new ModelError(`${path}.${key}`, `${b} 是 ${describeDims(type.dims)}，和参数的 ${describeDims(unit.dims)} 不一致`));
          return undefined;
        }
        return v;
      } catch (err) {
        if (err instanceof ExprError) errors.push(withPlace(`${path}.${key}`, b, err));
        return undefined;
      }
    };
    const value = toSI(spec.value, unit);
    const min = bound('min');
    const max = bound('max');
    if (min !== undefined && max !== undefined && min > max) {
      errors.push(new ModelError(path, `下限 ${spec.min} 大于上限 ${spec.max}`));
    } else if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
      errors.push(new ModelError(`${path}.value`, `值 ${spec.value} ${spec.unit ?? ''} 超出范围 [${spec.min ?? '−∞'}, ${spec.max ?? '+∞'}]`.replace(' ]', ']')));
    }
    if (spec.step !== undefined && !(spec.step > 0)) errors.push(new ModelError(`${path}.step`, 'step 必须大于 0'));
    quantities.set(name, {
      name,
      kind: 'param',
      dims: unit.dims,
      unit,
      show: show ?? unit,
      label: spec.label,
      reads: [],
      usesTime: false,
      value,
      min,
      max,
      step: spec.step === undefined ? undefined : toSIDelta(spec.step, unit), // a difference: no °C offset
      fixed: spec.fixed,
      source: spec.source,
    });
  }

  // derived: parse first, so names can refer to each other in any order
  const parsed = new Map<string, { node: Node; src: string; declared: (UnitDef & { text: string }) | null; label?: string }>();
  for (const [name, spec] of Object.entries(derived)) {
    const path = `derived.${name}`;
    if (!checkName(path, name)) continue;
    if (name in params) {
      errors.push(new ModelError(path, `${name} 已经是参数，派生量不能同名`));
      continue;
    }
    const src = typeof spec === 'string' ? spec : spec?.expr;
    if (typeof src !== 'string') {
      errors.push(new ModelError(path, '派生量要写成表达式字符串，或 { expr, unit }'));
      continue;
    }
    const declared = typeof spec === 'object' && spec.unit !== undefined ? unitOf(`${path}.unit`, spec.unit) : null;
    try {
      parsed.set(name, { node: parseExpr(src), src, declared, label: typeof spec === 'object' ? spec.label : undefined });
    } catch (err) {
      if (err instanceof ExprError) errors.push(withPlace(path, src, err));
      else throw err;
    }
  }

  // ---- simulations: ODE systems and fits ---------------------------------------------
  // Each provides quantities (states and event times; fitted parameters and statistics)
  // through one node of the dependency graph: 'ode:name' or 'fit:name'.
  const provider = new Map<string, string>();
  const claim = (path: string, name: string, node: string): boolean => {
    if (!checkName(path, name)) return false;
    if (name in params || parsed.has(name) || provider.has(name)) {
      errors.push(new ModelError(path, `已经有叫 ${name} 的量（参数、派生量或其他仿真的结果），请换一个名字`));
      return false;
    }
    provider.set(name, node);
    return true;
  };
  type Src = { node: Node; src: string; path: string };
  const parseAt = (path: string, src: unknown): Src | null => {
    const text = typeof src === 'number' ? String(src) : src;
    if (typeof text !== 'string') {
      errors.push(new ModelError(path, '要写成表达式字符串，例如 \'0 rad/s\''));
      return null;
    }
    try {
      return { node: parseExpr(text), src: text, path };
    } catch (err) {
      if (err instanceof ExprError) errors.push(withPlace(path, text, err));
      else throw err;
      return null;
    }
  };
  const namesOf = (s: Src | null) => (s ? [...new Set(namesIn(s.node).map((r) => r.name))].filter((n) => !(n in CONSTANTS)) : []);

  interface OdeParsed {
    name: string;
    states: string[];
    init: (Src | null)[];
    rates: (Src | null)[];
    from: Src | null;
    to: Src | null;
    events: { name: string; when: Src | null; direction: 'up' | 'down' | 'both'; occurrence: number; stop: boolean }[];
    rtol: number;
  }
  const odeParsed = new Map<string, OdeParsed>();
  for (const [name, spec] of Object.entries(input.odes ?? {})) {
    const path = `odes.${name}`;
    if (!checkName(path, name)) continue;
    if (!spec || typeof spec !== 'object' || typeof spec.init !== 'object' || typeof spec.rates !== 'object') {
      errors.push(new ModelError(path, '微分方程要写 init（各状态量的初值）和 rates（各状态量的变化率）'));
      continue;
    }
    const node = `ode:${name}`;
    const states = Object.keys(spec.init);
    if (!states.length) errors.push(new ModelError(`${path}.init`, '至少要有一个状态量'));
    for (const s of states) claim(`${path}.init.${s}`, s, node);
    for (const r of Object.keys(spec.rates)) {
      if (!states.includes(r)) errors.push(new ModelError(`${path}.rates.${r}`, `${r} 不是状态量：rates 的每一项都要在 init 里有初值`));
    }
    for (const s of states) if (!(s in spec.rates)) errors.push(new ModelError(`${path}.rates`, `缺少 ${s} 的变化率`));
    const rtol = spec.rtol ?? 1e-10;
    if (!(rtol >= 1e-14 && rtol <= 1e-6)) errors.push(new ModelError(`${path}.rtol`, `rtol 要在 1e-14 到 1e-6 之间（默认 1e-10），这里是 ${spec.rtol}`));
    if (spec.to === undefined) errors.push(new ModelError(`${path}.to`, '要写求解到什么时候，例如 to: \'10 s\''));
    const events: OdeParsed['events'] = [];
    for (const [ev, e] of Object.entries(spec.events ?? {})) {
      const epath = `${path}.events.${ev}`;
      if (!claim(epath, ev, node)) continue;
      const direction = e?.direction ?? 'both';
      if (!['up', 'down', 'both'].includes(direction)) errors.push(new ModelError(`${epath}.direction`, "direction 只能是 'up'（由负变正）、'down'（由正变负）或 'both'"));
      const occurrence = e?.occurrence ?? 1;
      if (!(Number.isInteger(occurrence) && occurrence >= 1)) errors.push(new ModelError(`${epath}.occurrence`, 'occurrence 是第几次发生，从 1 开始的整数'));
      events.push({ name: ev, when: parseAt(`${epath}.when`, e?.when), direction, occurrence, stop: !!e?.stop });
    }
    odeParsed.set(name, {
      name,
      states,
      init: states.map((s) => parseAt(`${path}.init.${s}`, spec.init[s])),
      rates: states.map((s) => (s in spec.rates ? parseAt(`${path}.rates.${s}`, spec.rates[s]) : null)),
      from: spec.from === undefined ? null : parseAt(`${path}.from`, spec.from),
      to: spec.to === undefined ? null : parseAt(`${path}.to`, spec.to),
      events,
      rtol,
    });
  }

  interface FitParsed {
    name: string;
    params: string[];
    guess: (Src | null)[];
    starts: (Src | null)[][];
    model: Src | null;
    xVar: string;
    x?: { dims: Dims; values: number[] };
    y?: { dims: Dims; values: number[] };
    sigma?: { dims: Dims; values: number[] };
    stats: string[];
  }
  const fitParsed = new Map<string, FitParsed>();
  const columnOf = (path: string, table: string, col: string | undefined): { dims: Dims; values: number[] } | undefined => {
    if (col === undefined) return undefined;
    const t = input.data?.[table];
    if (!t) return undefined;
    const c = t.columns?.[col];
    if (!c) {
      errors.push(new ModelError(path, `数据 ${table} 里没有 "${col}" 列（有：${Object.keys(t.columns ?? {}).join('、')}）`));
      return undefined;
    }
    if (c.unit === 'text') {
      errors.push(new ModelError(path, `"${col}" 是文字列（unit 'text'），不能拿来拟合`));
      return undefined;
    }
    const u = unitOf(path, c.unit);
    if (!u) return undefined;
    return { dims: u.dims, values: c.values.map((v) => toSI(v, u)) };
  };
  for (const [name, spec] of Object.entries(input.fits ?? {})) {
    const path = `fits.${name}`;
    if (!checkName(path, name)) continue;
    if (!spec || typeof spec !== 'object' || typeof spec.params !== 'object') {
      errors.push(new ModelError(path, '拟合要写 data、x、y、model 和 params（参数的初值）'));
      continue;
    }
    const node = `fit:${name}`;
    const ps = Object.keys(spec.params);
    if (!ps.length) errors.push(new ModelError(`${path}.params`, '至少要拟合一个参数'));
    for (const p of ps) claim(`${path}.params.${p}`, p, node);
    const stats = ['chi2', 'dof', 'redchi2'].map((s) => `${name}_${s}`);
    stats.forEach((s) => claim(path, s, node));
    if (!input.data?.[spec.data]) errors.push(new ModelError(`${path}.data`, `没有名为 ${spec.data} 的数据`));
    const starts = (spec.starts ?? []).map((st, k) =>
      ps.map((p) => (st && p in st ? parseAt(`${path}.starts[${k}].${p}`, st[p]) : (errors.push(new ModelError(`${path}.starts[${k}]`, `缺少 ${p} 的初值`)), null))),
    );
    fitParsed.set(name, {
      name,
      params: ps,
      guess: ps.map((p) => parseAt(`${path}.params.${p}`, spec.params[p])),
      starts,
      model: parseAt(`${path}.model`, spec.model),
      xVar: spec.x,
      x: columnOf(`${path}.x`, spec.data, spec.x),
      y: columnOf(`${path}.y`, spec.data, spec.y),
      sigma: columnOf(`${path}.sigma`, spec.data, spec.sigma),
      stats,
    });
  }

  // ---- integrals of tabulated data -----------------------------------------------------
  interface CurveParsed {
    path: string;
    table: string;
    /** Column names of the table (names in y that are columns are read from the row). */
    columns: Set<string>;
    xName: string;
    x?: { dims: Dims; values: number[] };
    y: Src | null;
    rows: number[];
  }
  interface IntegralParsed {
    name: string;
    curves: CurveParsed[];
    from: Src | null;
    to: Src | null;
    declared: (UnitDef & { text: string }) | null;
    label?: string;
  }
  const integralParsed = new Map<string, IntegralParsed>();
  const curveOf = (path: string, table: unknown, x: unknown, y: unknown, where: unknown): CurveParsed | null => {
    if (where !== undefined) {
      errors.push(new ModelError(`${path}.where`, 'where 要在编译模型之前由图示选出行（where.ts），这里没有被处理，不能忽略它而对全部行积分'));
      return null;
    }
    if (typeof table !== 'string' || typeof x !== 'string' || typeof y !== 'string') {
      errors.push(new ModelError(path, "要写 data（数据名）、x（积分变量的列）和 y（被积的列或列的表达式），例如 { data: 'eqe', x: 'lambda', y: 'dEQE' }"));
      return null;
    }
    const t = input.data?.[table];
    if (!t) {
      errors.push(new ModelError(`${path}.data`, `没有名为 ${table} 的数据`));
      return null;
    }
    const xc = columnOf(`${path}.x`, table, x);
    const n = t.columns[x]?.values.length ?? 0;
    return { path, table, columns: new Set(Object.keys(t.columns ?? {})), xName: x, x: xc, y: parseAt(`${path}.y`, y), rows: t.rows ?? [...Array(n).keys()].map((i) => i + 1) };
  };
  for (const [name, spec] of Object.entries(input.integrals ?? {})) {
    const path = `integrals.${name}`;
    if (!claim(path, name, `int:${name}`)) continue;
    if (!spec || typeof spec !== 'object') {
      errors.push(new ModelError(path, "积分要写成 { data, x, y }，可加 times、from、to、unit"));
      continue;
    }
    const first = curveOf(path, spec.data, spec.x, spec.y, spec.where);
    const curves = [first];
    if (spec.times !== undefined) {
      const tm = spec.times;
      if (!tm || typeof tm !== 'object') {
        errors.push(new ModelError(`${path}.times`, "times 写成 { y }，或 { data, x, y }（另一张表）"));
        curves.push(null);
      } else curves.push(curveOf(`${path}.times`, tm.data ?? spec.data, tm.x ?? spec.x, tm.y, tm.where));
    }
    if (curves.some((c) => !c)) continue;
    integralParsed.set(name, {
      name,
      curves: curves as CurveParsed[],
      from: spec.from === undefined ? null : parseAt(`${path}.from`, spec.from),
      to: spec.to === undefined ? null : parseAt(`${path}.to`, spec.to),
      declared: spec.unit === undefined ? null : unitOf(`${path}.unit`, spec.unit),
      label: spec.label,
    });
  }

  // ---- statistics of data columns: names claimed here, values computed before the other nodes
  const statParsed: [string, StatSpec][] = [];
  for (const [name, spec] of Object.entries(input.stats ?? {})) if (claim(`stats.${name}`, name, `stat:${name}`)) statParsed.push([name, spec]);

  const known = () => [...quantities.keys(), ...parsed.keys(), ...provider.keys()];
  const unknownName = (path: string, src: string, name: string, span: { start: number; end: number }) => {
    const near = suggest(name, known());
    const dotted = name.includes('.') ? '（对象锚点在图示里才能使用）' : '';
    // declared but not computed (its own error is reported at its definition)
    if (near === name) return void errors.push(withPlace(path, src, new ExprError(`${name} 没有算出来（它自己的错误见前面）`, span)));
    errors.push(withPlace(path, src, new ExprError(`没有 ${name} 这个量${dotted}${near ? `，是不是 ${near}？` : ''}`, span)));
  };

  // ---- dependency order and cycles ---------------------------------------------------
  // graph nodes: derived names, 'ode:x', 'fit:x'; an edge for every name read
  const nodeOf = (name: string) => (parsed.has(name) ? name : provider.get(name));
  const nodeReads = new Map<string, string[]>();
  for (const [name, { node }] of parsed) nodeReads.set(name, [...new Set(namesIn(node).map((r) => r.name))].filter((n) => !(n in CONSTANTS)));
  for (const o of odeParsed.values()) {
    const own = new Set([...o.states, ...o.events.map((e) => e.name), 't']);
    const all = [...o.init, ...o.rates, o.from, o.to, ...o.events.map((e) => e.when)].flatMap(namesOf);
    nodeReads.set(`ode:${o.name}`, [...new Set(all)].filter((n) => !own.has(n)));
  }
  for (const f of fitParsed.values()) {
    const own = new Set([...f.params, f.xVar]);
    const all = [f.model, ...f.guess, ...f.starts.flat()].flatMap(namesOf);
    nodeReads.set(`fit:${f.name}`, [...new Set(all)].filter((n) => !own.has(n)));
  }
  for (const I of integralParsed.values()) {
    const all = [...I.curves.flatMap((c) => namesOf(c.y).filter((n) => !c.columns.has(n))), ...namesOf(I.from), ...namesOf(I.to)];
    nodeReads.set(`int:${I.name}`, [...new Set(all)]);
  }
  const nodeOrder: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const broken = new Set<string>();
  const nodeLabel = (n: string) =>
    n.startsWith('ode:') ? `odes.${n.slice(4)}` : n.startsWith('fit:') ? `fits.${n.slice(4)}` : n.startsWith('int:') ? `integrals.${n.slice(4)}` : n.startsWith('stat:') ? `stats.${n.slice(5)}` : `derived.${n}`;
  const visit = (node: string, stack: string[]) => {
    if (state.get(node) === 'done') return;
    if (state.get(node) === 'visiting') {
      const cycle = [...stack.slice(stack.indexOf(node)), node];
      errors.push(new ModelError(nodeLabel(node), `循环依赖：${cycle.map((c) => c.replace(/^(ode|fit|int):/, '')).join(' → ')}`));
      cycle.forEach((c) => broken.add(c));
      return;
    }
    state.set(node, 'visiting');
    for (const r of nodeReads.get(node) ?? []) {
      const dep = nodeOf(r);
      if (dep && dep !== node) visit(dep, [...stack, node]);
    }
    state.set(node, 'done');
    nodeOrder.push(node);
  };
  for (const node of nodeReads.keys()) visit(node, []);

  // ---- types, in order ---------------------------------------------------------------
  /** quantity name → how to compute it from the values computed before it */
  const compiled = new Map<string, (values: Record<string, number>) => number>();
  const order: string[] = [];
  const reads = new Map<string, string[]>();
  for (const [name, r] of nodeReads) if (parsed.has(name)) reads.set(name, r);

  /** Type-checks an expression against the quantities known so far plus `locals`. */
  const typeOf = (s: Src | null, locals: Record<string, Dims> = {}): { type: Type; fn: Compiled } | null => {
    if (!s) return null;
    let missing = false;
    const result = analyze(s.node, (n, span) => {
      if (n in locals) return { kind: 'num', dims: locals[n] };
      const q = quantities.get(n);
      if (q) return { kind: 'num', dims: q.dims };
      if (!nodeOf(n)) unknownName(s.path, s.src, n, span);
      missing = true; // unknown, or provided by something that failed: reported where it is
      return undefined;
    }, { isName: (n) => n in locals || quantities.has(n) || !!nodeOf(n) });
    result.errors.forEach((e) => errors.push(withPlace(s.path, s.src, e)));
    if (!result.type || missing) return null;
    const types = result.types;
    return { type: result.type, fn: compile(s.node, (sub) => (types.get(sub) as { dims?: Dims } | undefined)?.dims) };
  };
  const numOf = (s: Src | null, locals?: Record<string, Dims>, role = '这里') => {
    const r = typeOf(s, locals);
    if (r && r.type.kind !== 'num') {
      errors.push(new ModelError(s!.path, `${role}必须是一个数，这里是真假判断`, s!.src));
      return null;
    }
    return r as { type: { kind: 'num'; dims: Dims }; fn: Compiled } | null;
  };
  const runAt = (path: string, src: string, fn: Compiled, values: Record<string, number>): number => {
    try {
      return fn((n) => values[n]) as number;
    } catch (err) {
      if (err instanceof ExprError) throw withPlace(path, src, err);
      throw err;
    }
  };
  const timeDependent = (names: string[]) => names.filter((n) => n !== 't' && quantities.get(n)?.usesTime);

  // ---- statistics of data columns: constants, computed here ------------------------------
  for (const [name, spec] of statParsed) {
    const path = `stats.${name}`;
    const STATS = ['max', 'min', 'mean', 'median', 'sd', 'n', 'sum', 'argmax', 'argmin'];
    if (!spec || typeof spec !== 'object' || !STATS.includes(spec.stat)) {
      errors.push(new ModelError(`${path}.stat`, `stat 写 ${STATS.join('、')} 之一`));
      continue;
    }
    if (spec.where !== undefined) {
      errors.push(new ModelError(`${path}.where`, 'where 要在编译模型之前由图示选出行（where.ts），这里没有被处理'));
      continue;
    }
    if (!input.data?.[spec.data]) {
      errors.push(new ModelError(`${path}.data`, `没有名为 ${spec.data} 的数据`));
      continue;
    }
    const col = columnOf(`${path}.column`, spec.data, spec.column);
    if (!col) continue;
    const arg = spec.stat === 'argmax' || spec.stat === 'argmin';
    if (arg !== (spec.at !== undefined)) {
      errors.push(new ModelError(`${path}.at`, arg ? 'argmax / argmin 要写 at：取最大（最小）值那一行的哪一列' : 'at 只用于 argmax / argmin'));
      continue;
    }
    const atCol = arg ? columnOf(`${path}.at`, spec.data, spec.at!) : null;
    if (arg && !atCol) continue;
    const xs = col.values;
    const rows = input.data[spec.data].rows ?? xs.map((_, i) => i + 1);
    if (!xs.length) {
      errors.push(new ModelError(path, `数据 ${spec.data} 没有行`));
      continue;
    }
    if (spec.stat === 'sd' && xs.length < 2) {
      errors.push(new ModelError(path, '标准差至少要两行'));
      continue;
    }
    const bad = xs.findIndex((x) => !Number.isFinite(x));
    if (bad >= 0) {
      errors.push(new ModelError(path, `第 ${rows[bad]} 行不是有限数`));
      continue;
    }
    const sorted = [...xs].sort((a, b) => a - b);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
    let value: number;
    let dims = col.dims;
    switch (spec.stat) {
      case 'max': value = sorted[sorted.length - 1]; break;
      case 'min': value = sorted[0]; break;
      case 'mean': value = mean; break;
      case 'median': {
        const m = sorted.length;
        value = m % 2 ? sorted[(m - 1) / 2] : (sorted[m / 2 - 1] + sorted[m / 2]) / 2;
        break;
      }
      case 'sd': value = Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (xs.length - 1)); break;
      case 'n': value = xs.length; dims = [0, 0, 0, 0, 0, 0, 0]; break;
      case 'sum': value = xs.reduce((a, b) => a + b, 0); break;
      default: {
        const target = spec.stat === 'argmax' ? sorted[sorted.length - 1] : sorted[0];
        const i = xs.indexOf(target);
        value = atCol!.values[i];
        dims = atCol!.dims;
      }
    }
    const declared = spec.unit === undefined ? null : unitOf(`${path}.unit`, spec.unit);
    if (declared && !dimsEqual(declared.dims, dims)) {
      errors.push(new ModelError(`${path}.unit`, `声明的单位 ${declared.text} 是 ${describeDims(declared.dims)}，但这个统计量是 ${describeDims(dims)}`));
      continue;
    }
    // shown in the column's own unit unless told otherwise
    const ownUnit = spec.stat === 'n' ? null : unitOf(`${path}.column`, input.data[spec.data].columns[arg ? spec.at! : spec.column].unit);
    const unit = declared ?? (ownUnit && dimsEqual(ownUnit.dims, dims) ? ownUnit : SI_UNIT(dims));
    const v = value;
    compiled.set(name, () => v);
    quantities.set(name, { name, kind: 'stat', dims, unit, show: unit, label: spec.label, reads: [], usesTime: false, expr: `${spec.stat}(${spec.data}.${spec.column}${arg ? ` → ${spec.at}` : ''})` });
    order.push(name);
  }

  for (const node of nodeOrder) {
    if (broken.has(node)) continue;
    if (node.startsWith('ode:')) {
      compileOde(odeParsed.get(node.slice(4))!);
      continue;
    }
    if (node.startsWith('fit:')) {
      compileFit(fitParsed.get(node.slice(4))!);
      continue;
    }
    if (node.startsWith('int:')) {
      compileIntegral(integralParsed.get(node.slice(4))!);
      continue;
    }
    // statistics are constants, compiled above
    if (node.startsWith('stat:')) continue;
    const name = node;
    const { node: tree, src, declared, label } = parsed.get(name)!;
    const path = `derived.${name}`;
    const r = typeOf({ node: tree, src, path });
    if (!r) continue;
    if (r.type.kind !== 'num') {
      errors.push(new ModelError(path, '派生量必须是一个数，这里是真假判断', src));
      continue;
    }
    if (declared && !dimsEqual(declared.dims, r.type.dims)) {
      errors.push(new ModelError(path, `声明的单位 ${declared.text} 是 ${describeDims(declared.dims)}，但表达式算出来是 ${describeDims(r.type.dims)}`, src));
      continue;
    }
    const rd = reads.get(name)!;
    // An angle made from angles by sums and scaling (theta / 2) is shown in their unit, as theta itself is;
    // anything else (sin(theta), a ratio of two angles, angles in different units) stays a plain number.
    const ANGLE = new Set(['deg', '°', 'rad', 'mrad']);
    const angleOf = (n: Node): (UnitDef & { text: string }) | null => {
      if (n.k === 'name') {
        const q = quantities.get(n.name);
        return q && dimsEqual(q.dims, DIMENSIONLESS) && ANGLE.has(q.show.text) ? q.show : null;
      }
      if (n.k === 'num') {
        if (!n.unit || !ANGLE.has(n.unit)) return null;
        try {
          return unitOf(path, n.unit);
        } catch {
          return null;
        }
      }
      if (n.k === 'unary') return n.op === 'not' ? null : angleOf(n.arg);
      if (n.k === 'call') {
        if (!['abs', 'min', 'max'].includes(n.fn)) return null;
        const us = n.args.map(angleOf);
        return us[0] && us.every((u) => u?.text === us[0]!.text) ? us[0] : null;
      }
      const a = angleOf(n.left);
      const b = angleOf(n.right);
      if (n.op === '+' || n.op === '-') return a && b ? (a.text === b.text ? a : null) : null;
      if (n.op === '*') return a && b ? null : (a ?? b);
      if (n.op === '/') return b ? null : a;
      return null;
    };
    // theta * 180 / pi is a conversion written by hand: its number is already in degrees
    const byHand = rd.includes('pi') || namesIn(tree).some((x) => x.name === 'pi') || /\b(180|360|57\.29)/.test(src);
    const asAngle = !declared && !byHand && dimsEqual(r.type.dims, DIMENSIONLESS) ? angleOf(tree) : null;
    quantities.set(name, {
      name,
      kind: 'derived',
      dims: r.type.dims,
      unit: declared ?? SI_UNIT(r.type.dims),
      show: declared ?? asAngle ?? SI_UNIT(r.type.dims),
      label,
      reads: rd,
      usesTime: rd.some((x) => quantities.get(x)?.usesTime),
      expr: src,
    });
    const fn = r.fn;
    compiled.set(name, (values) => runAt(path, src, fn, values) as number);
    order.push(name);
  }

  function compileOde(o: OdeParsed): void {
    const path = `odes.${o.name}`;
    const before = errors.length;
    const inits = o.init.map((s) => numOf(s, {}, '初值'));
    if (inits.some((x) => !x)) return;
    const dims: Record<string, Dims> = {};
    o.states.forEach((s, i) => (dims[s] = inits[i]!.type.dims));
    const locals = { ...dims, t: TIME_DIMS };
    const rates = o.rates.map((s) => numOf(s, locals, '变化率'));
    o.rates.forEach((s, i) => {
      const r = rates[i];
      if (!s || !r) return;
      const want = mulDims(dims[o.states[i]], [0, 0, -1, 0, 0, 0, 0]);
      if (!dimsEqual(r.type.dims, want)) {
        errors.push(new ModelError(s.path, `${o.states[i]} 的变化率应当是 ${describeDims(want)}（状态量除以时间），这里是 ${describeDims(r.type.dims)}`, s.src));
      }
    });
    const span = [o.from, o.to].map((s) => numOf(s, {}, '时间'));
    [o.from, o.to].forEach((s, i) => {
      if (s && span[i] && !dimsEqual(span[i]!.type.dims, TIME_DIMS)) {
        errors.push(new ModelError(s.path, `要是时间，这里是 ${describeDims(span[i]!.type.dims)}`, s.src));
      }
    });
    const whens = o.events.map((e) => numOf(e.when, locals, '事件条件'));
    if (errors.length > before || rates.some((r) => !r) || !span[1] || whens.some((w) => !w)) return;
    // inputs: what the system reads besides its own states and t
    const inputs = nodeReads.get(`ode:${o.name}`)!;
    const moving = timeDependent(inputs);
    if (moving.length) {
      errors.push(
        new ModelError(path, `微分方程不能读随时间变化的量 ${moving.join('、')}（它们在求解器的中间时刻没有值）；把含 t 的式子直接写进 rates，或把它也作为状态量`),
      );
      return;
    }
    for (const s of [...o.init, o.from, o.to]) {
      if (s && namesOf(s).some((n) => n === 't' || o.states.includes(n))) {
        errors.push(new ModelError(s.path, '初值和求解区间不能读时间 t 或状态量', s.src));
        return;
      }
    }
    const n = o.states.length;
    // one solution per input values and accuracy, kept until the inputs change
    const cache: Record<'normal' | 'fine', { key: number[]; sol: SimSolution } | null> = { normal: null, fine: null };
    const solve = (values: Record<string, number>): SimSolution => {
      const fine = values[FINE] === 1;
      const which = fine ? 'fine' : 'normal';
      const key = inputs.map((x) => values[x]);
      const hit = cache[which];
      if (hit && hit.key.length === key.length && hit.key.every((v, i) => Object.is(v, key[i]))) return hit.sol;
      const vals: Record<string, number> = { ...values };
      delete vals[FINE];
      const t0 = span[0] ? runAt(o.from!.path, o.from!.src, span[0].fn, vals) : 0;
      const t1 = runAt(o.to!.path, o.to!.src, span[1]!.fn, vals);
      if (!(t1 > t0)) throw new ModelError(`${path}.to`, `求解的终点（${fmtSI(t1)} s）必须晚于起点（${fmtSI(t0)} s）`);
      const y0 = inits.map((x, i) => runAt(o.init[i]!.path, o.init[i]!.src, x!.fn, vals));
      const load = (t: number, y: ArrayLike<number>) => {
        vals.t = t;
        for (let i = 0; i < n; i++) vals[o.states[i]] = y[i];
      };
      const f = (t: number, y: Float64Array, dy: Float64Array) => {
        load(t, y);
        for (let i = 0; i < n; i++) dy[i] = runAt(o.rates[i]!.path, o.rates[i]!.src, rates[i]!.fn, vals);
      };
      // absolute tolerance from each state's scale: its initial size, or how much its
      // rate would change it over the span; checked against the solution afterwards
      const rtol = fine ? o.rtol / 10 : o.rtol;
      const dy0 = new Float64Array(n);
      f(t0, Float64Array.from(y0), dy0);
      let scale = y0.map((v, i) => Math.max(Math.abs(v), Math.abs(dy0[i]) * (t1 - t0)) || 1);
      const events = o.events.map((e, k) => ({
        g: (t: number, y: Float64Array) => {
          load(t, y);
          return runAt(e.when!.path, e.when!.src, whens[k]!.fn, vals);
        },
        direction: e.direction,
        terminal: e.stop,
      }));
      let sol: OdeSolution | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          sol = solveOde(f, t0, t1, y0, { rtol, atol: scale.map((s) => rtol * s), events });
        } catch (err) {
          if (err instanceof OdeError) throw new ModelError(path, `求解失败：${err.message}`);
          throw err;
        }
        // the scale was far too large for a state that stayed small: tighten and redo
        const peak = new Array(n).fill(0);
        const probe = new Float64Array(n);
        for (let k = 0; k <= 200; k++) {
          const yk = sol.at(sol.t0 + ((sol.tEnd - sol.t0) * k) / 200, probe);
          for (let i = 0; i < n; i++) peak[i] = Math.max(peak[i], Math.abs(yk[i]));
        }
        const smaller = scale.map((s, i) => (peak[i] > 0 && peak[i] < 1e-3 * s ? peak[i] : s));
        if (smaller.every((s, i) => s === scale[i])) break;
        scale = smaller;
      }
      const result: SimSolution = { sol: sol!, stopped: o.events.some((e) => e.stop) && sol!.tEnd < t1, t1 };
      cache[which] = { key, sol: result };
      return result;
    };
    const buf = new Float64Array(n);
    o.states.forEach((s, i) => {
      quantities.set(s, {
        name: s,
        kind: 'state',
        dims: dims[s],
        unit: SI_UNIT(dims[s]),
        show: SI_UNIT(dims[s]),
        reads: [...inputs, 't'],
        usesTime: true,
        expr: o.rates[i]!.src,
      });
      compiled.set(s, (values) => {
        const { sol, stopped } = solve(values);
        const t = values.t;
        // after a stopping event the states keep their final values
        if (stopped && t > sol.tEnd) return sol.at(sol.tEnd, buf)[i];
        if (!(t >= sol.t0 && t <= sol.tEnd)) {
          throw new ModelError(path, `t = ${fmtSI(t)} s 不在求解区间 [${fmtSI(sol.t0)}, ${fmtSI(sol.tEnd)}] s 内，${s} 没有值；把 to 设得更晚`);
        }
        return sol.at(t, buf)[i];
      });
      order.push(s);
    });
    o.events.forEach((e, k) => {
      quantities.set(e.name, {
        name: e.name,
        kind: 'event',
        dims: TIME_DIMS,
        unit: { ...SI_UNIT(TIME_DIMS), text: 's' },
        show: { ...SI_UNIT(TIME_DIMS), text: 's' },
        label: `${o.name} 的事件`,
        reads: inputs,
        usesTime: false,
        expr: e.when!.src,
      });
      compiled.set(e.name, (values) => {
        const { sol } = solve(values);
        const times = sol.events[k];
        if (times.length < e.occurrence) {
          const happened = times.length ? `只发生了 ${times.length} 次` : '没有发生';
          throw new ModelError(`${path}.events.${e.name}`, `在 [${fmtSI(sol.t0)}, ${fmtSI(sol.tEnd)}] s 内 ${e.when!.src} 过零${e.occurrence > 1 ? `第 ${e.occurrence} 次` : ''}${happened}`);
        }
        return times[e.occurrence - 1];
      });
      order.push(e.name);
    });
  }

  function compileFit(f: FitParsed): void {
    const path = `fits.${f.name}`;
    const before = errors.length;
    const guesses = f.guess.map((s) => numOf(s, {}, '初值'));
    if (guesses.some((g) => !g)) return;
    const pdims: Record<string, Dims> = {};
    f.params.forEach((p, i) => (pdims[p] = guesses[i]!.type.dims));
    const starts = f.starts.map((st) => st.map((s) => numOf(s, {}, '初值')));
    starts.forEach((st) =>
      st.forEach((g, i) => {
        if (g && !dimsEqual(g.type.dims, pdims[f.params[i]])) {
          errors.push(new ModelError(f.starts[0][i]!.path, `${f.params[i]} 的初值应当是 ${describeDims(pdims[f.params[i]])}`));
        }
      }),
    );
    if (!f.x || !f.y) return;
    const model = numOf(f.model, { ...pdims, [f.xVar]: f.x.dims }, '拟合模型');
    if (!model) return;
    if (!dimsEqual(model.type.dims, f.y.dims)) {
      errors.push(new ModelError(`${path}.model`, `模型算出来是 ${describeDims(model.type.dims)}，但 y 列是 ${describeDims(f.y.dims)}`, f.model!.src));
    }
    if (f.sigma && !dimsEqual(f.sigma.dims, f.y.dims)) {
      errors.push(new ModelError(`${path}.sigma`, `σ 列是 ${describeDims(f.sigma.dims)}，要和 y 列一样是 ${describeDims(f.y.dims)}`));
    }
    if (errors.length > before) return;
    const inputs = nodeReads.get(`fit:${f.name}`)!;
    const moving = timeDependent(inputs);
    if (moving.length) {
      errors.push(new ModelError(path, `拟合模型不能读随时间变化的量 ${moving.join('、')}`));
      return;
    }
    const x = f.x.values;
    const y = f.y.values;
    const sigma = f.sigma?.values;
    let cache: { key: number[]; result: FitResult } | null = null;
    const solve = (values: Record<string, number>): FitResult => {
      const key = inputs.map((n) => values[n]);
      if (cache && cache.key.every((v, i) => Object.is(v, key[i]))) return cache.result;
      const vals: Record<string, number> = { ...values };
      const evalStarts = [guesses, ...starts].map((st, k) =>
        st.map((g, i) => {
          const s = k === 0 ? f.guess[i]! : f.starts[k - 1][i]!;
          return runAt(s.path, s.src, g!.fn, vals);
        }),
      );
      const m = model.fn;
      const xs = f.xVar;
      const ps = f.params;
      let result: FitResult;
      try {
        result = levmar(
          {
            model: (xi, p) => {
              vals[xs] = xi;
              for (let j = 0; j < ps.length; j++) vals[ps[j]] = p[j];
              return m((n) => vals[n]) as number;
            },
            x,
            y,
            sigma,
            names: ps,
          },
          { starts: evalStarts },
        );
      } catch (err) {
        if (err instanceof FitError || err instanceof ExprError) throw new ModelError(path, err.message);
        throw err;
      }
      cache = { key, result };
      return result;
    };
    fits.set(f.name, {
      name: f.name,
      params: f.params,
      xVar: f.xVar,
      xDims: f.x.dims,
      yDims: f.y.dims,
      x,
      y,
      absoluteSigma: !!sigma,
      result: solve,
      curve(values, xi) {
        const r = solve(values);
        const vals: Record<string, number> = { ...values, [f.xVar]: xi };
        f.params.forEach((p, j) => (vals[p] = r.p[j]));
        return runAt(`${path}.model`, f.model!.src, model.fn, vals);
      },
      curveWith(values, xi, p) {
        const vals: Record<string, number> = { ...values, [f.xVar]: xi };
        f.params.forEach((q, j) => (vals[q] = p[j]));
        return runAt(`${path}.model`, f.model!.src, model.fn, vals);
      },
    });
    f.params.forEach((p, j) => {
      quantities.set(p, {
        name: p,
        kind: 'fit',
        dims: pdims[p],
        unit: SI_UNIT(pdims[p]),
        show: SI_UNIT(pdims[p]),
        label: `${f.name} 的拟合参数`,
        reads: inputs,
        usesTime: false,
        expr: f.model!.src,
      });
      compiled.set(p, (values) => solve(values).p[j]);
      order.push(p);
    });
    const statOf: Record<string, (r: FitResult) => number> = { chi2: (r) => r.chi2, dof: (r) => r.dof, redchi2: (r) => r.redchi2 };
    // without σ, "χ²" is the residual sum of squares, in the unit of y squared
    const chiDims = sigma ? DIMENSIONLESS : mulDims(f.y.dims, f.y.dims);
    f.stats.forEach((s) => {
      const which = s.slice(f.name.length + 1);
      const d = which === 'dof' ? DIMENSIONLESS : chiDims;
      quantities.set(s, {
        name: s,
        kind: 'fit',
        dims: d,
        unit: SI_UNIT(d),
        show: SI_UNIT(d),
        label: { chi2: sigma ? 'χ²' : '残差平方和', dof: '自由度', redchi2: sigma ? '约化 χ²' : '残差平方和 / 自由度' }[which],
        reads: inputs,
        usesTime: false,
      });
      compiled.set(s, (values) => statOf[which](solve(values)));
      order.push(s);
    });
  }

  function compileIntegral(I: IntegralParsed): void {
    const path = `integrals.${I.name}`;
    const before = errors.length;
    const raw = (c: CurveParsed, col: string) => input.data![c.table].columns[col];
    const ys = I.curves.map((c) => {
      if (!c.y || !c.x) return null;
      // names in y that are columns are read from the row; one that is also a quantity is ambiguous
      const used = namesOf(c.y).filter((n) => c.columns.has(n));
      const locals: Record<string, Dims> = {};
      const cols: { name: string; values: number[] }[] = [];
      for (const n of used) {
        if (quantities.has(n) || nodeOf(n)) {
          errors.push(new ModelError(`${c.path}.y`, `"${n}" 既是数据 ${c.table} 的列，又是模型里的量，含义不明确：请给其中一个改名`, c.y.src));
          continue;
        }
        const col = columnOf(`${c.path}.y`, c.table, n);
        if (!col) continue;
        locals[n] = col.dims;
        cols.push({ name: n, values: col.values });
      }
      if (errors.length > before) return null;
      const y = numOf(c.y, locals, '被积的 y');
      return y ? { y, cols } : null;
    });
    if (ys.some((y) => !y) || errors.length > before) return;
    const [A, B] = I.curves;
    const xDims = A.x!.dims;
    if (B && !dimsEqual(B.x!.dims, xDims)) {
      errors.push(new ModelError(`${B.path}.x`, `两条曲线的 x 量纲不同：${describeDims(xDims)} 和 ${describeDims(B.x!.dims)}`));
      return;
    }
    let dims = mulDims(ys[0]!.y.type.dims, xDims);
    if (ys[1]) dims = mulDims(dims, ys[1].y.type.dims);
    const lims = [I.from, I.to].map((s) => numOf(s, {}, '积分限'));
    [I.from, I.to].forEach((s, k) => {
      const l = lims[k];
      if (s && l && !dimsEqual(l.type.dims, xDims)) {
        errors.push(new ModelError(s.path, `积分限要和 x 列（${A.xName}）一样是 ${describeDims(xDims)}，这里是 ${describeDims(l.type.dims)}`, s.src));
      }
    });
    if (I.declared && !dimsEqual(I.declared.dims, dims)) {
      errors.push(new ModelError(`${path}.unit`, `声明的单位 ${I.declared.text} 是 ${describeDims(I.declared.dims)}，但积分是 ${describeDims(dims)}（y 乘以 x${B ? '，再乘以 times 的 y' : ''}）`));
    }
    // x: finite and strictly monotonic (a decreasing column is read backwards), checked once
    const direction = I.curves.map((c) => {
      const xs = c.x!.values;
      const col = raw(c, c.xName);
      const at = (i: number) => `第 ${c.rows[i]} 行（${c.xName} = ${col.values[i]} ${col.unit}）`;
      if (xs.length < 2) {
        errors.push(new ModelError(`${c.path}.x`, `数据 ${c.table} 至少要两行才能积分`));
        return 1;
      }
      for (let i = 0; i < xs.length; i++) {
        if (!Number.isFinite(xs[i])) {
          errors.push(new ModelError(`${c.path}.x`, `${at(i)} 不是有限数`));
          return 1;
        }
      }
      const dir = Math.sign(xs[1] - xs[0]);
      for (let i = 1; i < xs.length; i++) {
        if (!(Math.sign(xs[i] - xs[i - 1]) === dir && dir !== 0)) {
          errors.push(new ModelError(`${c.path}.x`, `${c.xName} 列要严格单调（递增或递减，没有重复），${at(i - 1)} 和${at(i)}不是（请先排序并合并重复的 x）`));
          return 1;
        }
      }
      return dir;
    });
    if (errors.length > before) return;
    const inputs = nodeReads.get(`int:${I.name}`)!;
    const moving = timeDependent(inputs);
    if (moving.length || inputs.includes('t')) {
      errors.push(new ModelError(path, `数据的积分不能读随时间变化的量 ${[...moving, ...(inputs.includes('t') ? ['t'] : [])].join('、')}`));
      return;
    }
    let cache: { key: number[]; value: number } | null = null;
    const curveAt = (k: number, values: Record<string, number>): { x: number[]; y: number[] } => {
      const c = I.curves[k];
      const { y, cols } = ys[k]!;
      const vals: Record<string, number> = { ...values };
      const n = c.x!.values.length;
      const out: number[] = new Array(n);
      for (let i = 0; i < n; i++) {
        for (const col of cols) vals[col.name] = col.values[i];
        const v = runAt(`${c.path}.y`, c.y!.src, y.fn, vals);
        if (!Number.isFinite(v)) throw new ModelError(`${c.path}.y`, `数据 ${c.table} 第 ${c.rows[i]} 行的被积值是 ${v}，不是有限数`);
        out[i] = v;
      }
      const x = c.x!.values.slice();
      if (direction[k] < 0) {
        x.reverse();
        out.reverse();
      }
      return { x, y: out };
    };
    compiled.set(I.name, (values) => {
      const key = inputs.map((n) => values[n]);
      if (cache && cache.key.every((v, i) => Object.is(v, key[i]))) return cache.value;
      const lim = [I.from, I.to].map((s, k) => (s ? runAt(s.path, s.src, lims[k]!.fn, values) : undefined));
      let value: number;
      try {
        const a = curveAt(0, values);
        if (I.curves.length === 1) value = integrateTabulated(a.x, a.y, lim[0], lim[1]);
        else {
          const b = curveAt(1, values);
          value = integrateTabulatedProduct(a.x, a.y, b.x, b.y, lim[0], lim[1]).value;
        }
      } catch (err) {
        if (err instanceof QuadError) throw new ModelError(path, `积分无法计算（x 用 SI 单位）：${err.message}`);
        throw err;
      }
      cache = { key, value };
      return value;
    });
    const unit = I.declared && dimsEqual(I.declared.dims, dims) ? I.declared : SI_UNIT(dims);
    const desc = (c: CurveParsed) => `${c.table}: ${c.y!.src}`;
    quantities.set(I.name, {
      name: I.name,
      kind: 'integral',
      dims,
      unit,
      show: unit,
      label: I.label,
      reads: inputs,
      usesTime: false,
      expr: `∫ ${I.curves.map(desc).join(' × ')} d${A.xName}`,
    });
    order.push(I.name);
  }

  const ok = errors.length === 0;
  const derivedOrder = order;
  const timeOrder = order.filter((n) => quantities.get(n)?.usesTime);

  const runDerived = (name: string, values: Record<string, number>) => {
    values[name] = compiled.get(name)!(values);
  };

  const baseValues = (t: number, overrides: Record<string, number> = {}): Record<string, number> => {
    if (!ok) throw new ModelError('model', `模型有 ${errors.length} 个错误，不能求值：${errors[0].message}`);
    const values: Record<string, number> = { t };
    for (const [name, q] of quantities) if (q.kind === 'param') values[name] = name in overrides ? overrides[name] : q.value!;
    return values;
  };

  const downstream = (name: string): string[] => {
    const hit = new Set([name]);
    for (const d of derivedOrder) if (quantities.get(d)!.reads.some((r) => hit.has(r))) hit.add(d);
    hit.delete(name);
    return derivedOrder.filter((d) => hit.has(d));
  };

  const upstreamParams = (name: string): string[] => {
    const out = new Set<string>();
    const walk = (n: string) => {
      const q = quantities.get(n);
      if (!q) return;
      if (q.kind === 'param') out.add(n);
      q.reads.forEach(walk);
    };
    walk(name);
    return [...out];
  };

  const model: CompiledModel = {
    errors,
    quantities,
    order: derivedOrder,
    evaluate(t, overrides, options) {
      const values = baseValues(t, overrides);
      if (options?.fine) values[FINE] = 1;
      for (const name of derivedOrder) runDerived(name, values);
      return values;
    },
    atTime(values, t) {
      const out = { ...values, t };
      for (const name of timeOrder) runDerived(name, out);
      return out;
    },
    fits,
    uncertainty(name, values) {
      const q = quantities.get(name);
      if (q?.kind !== 'fit') return undefined;
      for (const f of fits.values()) {
        const j = f.params.indexOf(name);
        if (j >= 0) return f.result(values).stderr[j];
      }
      return undefined;
    },
    downstream,
    upstreamParams,
    evaluator: () => new Evaluator(model, baseValues, runDerived),
    expression(path, src, locals = {}) {
      const errs: ModelError[] = [];
      let node: Node;
      try {
        node = parseExpr(src);
      } catch (err) {
        if (!(err instanceof ExprError)) throw err;
        return { errors: [withPlace(path, src, err)], type: null, reads: [], usesTime: false, run: () => NaN };
      }
      const result = analyze(node, (n, span) => {
        if (n in locals) return { kind: 'num', dims: locals[n] };
        const q = quantities.get(n);
        if (q) return { kind: 'num', dims: q.dims };
        const near = suggest(n, [...Object.keys(locals), ...known()]);
        errs.push(withPlace(path, src, new ExprError(near === n ? `${n} 没有算出来（它自己的错误见前面）` : `没有 ${n} 这个量${near ? `，是不是 ${near}？` : ''}`, span)));
        return undefined;
      }, { isName: (n) => n in locals || quantities.has(n) });
      result.errors.forEach((e) => errs.push(withPlace(path, src, e)));
      const r = [...new Set(namesIn(node).map((x) => x.name))].filter((n) => !(n in CONSTANTS));
      const fn = errs.length ? null : compile(node, (sub) => (result.types.get(sub) as { dims?: Dims } | undefined)?.dims);
      return {
        errors: errs,
        type: errs.length ? null : result.type,
        reads: r,
        usesTime: r.some((x) => !(x in locals) && quantities.get(x)?.usesTime),
        run(values) {
          if (!fn) throw errs[0];
          try {
            return fn((n) => values[n]);
          } catch (err) {
            if (err instanceof ExprError) throw withPlace(path, src, err);
            throw err;
          }
        },
      };
    },
  };
  return model;
}

const isDimless = (d: Dims) => dimsEqual(d, DIMENSIONLESS);

/** Whether a unit is written anywhere in the expression ('5 cm', '-90 deg', '50 %'). */
function hasUnit(n: Node): boolean {
  switch (n.k) {
    case 'num':
      return !!n.unit;
    case 'name':
      return false;
    case 'unary':
      return hasUnit(n.arg);
    case 'bin':
      return hasUnit(n.left) || hasUnit(n.right);
    case 'call':
      return n.args.some(hasUnit);
  }
}

function withPlace(path: string, src: string, err: ExprError): ModelError {
  const { line, col } = locate(src, err.span.start);
  return new ModelError(path, err.message, src, line, col);
}

/**
 * Keeps the values of a model and recomputes only what changes:
 * `set` recomputes what depends on that parameter, `at` only what depends on time.
 */
export class Evaluator {
  private values: Record<string, number>;
  private timeDependent: string[];

  constructor(
    private model: CompiledModel,
    base: (t: number) => Record<string, number>,
    private run: (name: string, values: Record<string, number>) => void,
  ) {
    this.values = base(0);
    for (const name of model.order) run(name, this.values);
    this.timeDependent = model.order.filter((n) => model.quantities.get(n)!.usesTime);
  }

  /** Changes a parameter; `value` is in the parameter's own unit (as stored in the code and canvas). */
  set(name: string, value: number): void {
    const q = this.model.quantities.get(name);
    if (!q || q.kind !== 'param') throw new ModelError(`params.${name}`, `没有 ${name} 这个参数`);
    const si = toSI(value, q.unit);
    if ((q.min !== undefined && si < q.min) || (q.max !== undefined && si > q.max)) {
      throw new ModelError(`params.${name}`, `值 ${value} ${q.unit.text} 超出范围`);
    }
    this.values[name] = si;
    for (const d of this.model.downstream(name)) {
      if (!this.model.quantities.get(d)!.usesTime) this.run(d, this.values);
    }
  }

  /** All values (SI) at time t. The returned object is a copy. */
  at(t: number): Record<string, number> {
    this.values.t = t;
    for (const name of this.timeDependent) this.run(name, this.values);
    return { ...this.values };
  }
}

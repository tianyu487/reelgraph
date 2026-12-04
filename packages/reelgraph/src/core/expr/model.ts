/**
 * The parameter model of a diagram: parameters with units and ranges, derived
 * quantities written as expressions, and the built-in time `t`.
 *
 * `compileModel` checks everything up front and collects every problem, each
 * with where it is (`derived.x 第 1 行第 9 列`). Then values are computed in
 * dependency order, in SI units, deterministically. An `Evaluator` keeps the
 * values and recomputes only what a change affects.
 */
import { analyze, compile, constValue, type Compiled, type Type } from './compile';
import { CONSTANTS, ExprError, FUNCTIONS, locate, namesIn, parseExpr, type Node } from './parse';
import { DIMENSIONLESS, UnitError, describeDims, dimsEqual, parseUnit, toSI, type Dims, type UnitDef } from './units';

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

export interface ModelInput {
  params?: Record<string, ParamSpec>;
  derived?: Record<string, DerivedSpec>;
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
  kind: 'param' | 'derived' | 'time';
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
  /** All values in SI at time t. Throws ModelError if a value cannot be computed. */
  evaluate(t: number, overrides?: Record<string, number>): Record<string, number>;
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

  const unitOf = (path: string, text: string | undefined): (UnitDef & { text: string }) | null => {
    try {
      return { ...parseUnit(text ?? ''), text: text ?? '' };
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
        const v = node.k === 'num' ? node.value : constValue(node);
        const { type } = analyze(node, () => undefined);
        if (v === undefined || !type || type.kind !== 'num') {
          errors.push(new ModelError(`${path}.${key}`, `只能是数字或常数表达式（如 '-pi'、'5 cm'），不能引用其他量：${b}`));
          return undefined;
        }
        // a bare number is in the parameter's unit; one with a unit is already converted
        if (isDimless(type.dims)) return toSI(v, unit);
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
      step: spec.step === undefined ? undefined : toSI(spec.step, unit),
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

  const known = () => [...quantities.keys(), ...parsed.keys()];
  const unknownName = (path: string, src: string, name: string, span: { start: number; end: number }) => {
    const near = suggest(name, known());
    const dotted = name.includes('.') ? '（对象锚点在图示里才能使用）' : '';
    errors.push(withPlace(path, src, new ExprError(`没有 ${name} 这个量${dotted}${near ? `，是不是 ${near}？` : ''}`, span)));
  };

  // dependency order and cycles
  const reads = new Map<string, string[]>();
  for (const [name, { node }] of parsed) reads.set(name, [...new Set(namesIn(node).map((r) => r.name))].filter((n) => !(n in CONSTANTS)));
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const broken = new Set<string>();
  const visit = (name: string, stack: string[]) => {
    if (state.get(name) === 'done') return;
    if (state.get(name) === 'visiting') {
      const cycle = [...stack.slice(stack.indexOf(name)), name];
      errors.push(new ModelError(`derived.${name}`, `循环依赖：${cycle.join(' → ')}`));
      cycle.forEach((c) => broken.add(c));
      return;
    }
    state.set(name, 'visiting');
    for (const r of reads.get(name) ?? []) if (parsed.has(r)) visit(r, [...stack, name]);
    state.set(name, 'done');
    order.push(name);
  };
  for (const name of parsed.keys()) visit(name, []);

  // types, in order
  const compiled = new Map<string, Compiled>();
  for (const name of order) {
    if (broken.has(name)) continue;
    const { node, src, declared, label } = parsed.get(name)!;
    const path = `derived.${name}`;
    let missing = false;
    const result = analyze(node, (n, span) => {
      const q = quantities.get(n);
      if (q) return { kind: 'num', dims: q.dims };
      if (!parsed.has(n)) unknownName(path, src, n, span);
      missing = true; // unknown, or a derived quantity that failed: reported where it is
      return undefined;
    });
    result.errors.forEach((e) => errors.push(withPlace(path, src, e)));
    if (!result.type || missing) continue;
    if (result.type.kind !== 'num') {
      errors.push(new ModelError(path, '派生量必须是一个数，这里是真假判断', src));
      continue;
    }
    if (declared && !dimsEqual(declared.dims, result.type.dims)) {
      errors.push(
        new ModelError(path, `声明的单位 ${declared.text} 是 ${describeDims(declared.dims)}，但表达式算出来是 ${describeDims(result.type.dims)}`, src),
      );
      continue;
    }
    const r = reads.get(name)!;
    quantities.set(name, {
      name,
      kind: 'derived',
      dims: result.type.dims,
      unit: declared ?? SI_UNIT(result.type.dims),
      show: declared ?? SI_UNIT(result.type.dims),
      label,
      reads: r,
      usesTime: r.some((x) => quantities.get(x)?.usesTime),
      expr: src,
    });
    const types = result.types;
    compiled.set(name, compile(node, (sub) => (types.get(sub) as { dims?: Dims } | undefined)?.dims));
  }

  const ok = errors.length === 0;
  const derivedOrder = order.filter((n) => compiled.has(n));

  const runDerived = (name: string, values: Record<string, number>) => {
    try {
      values[name] = compiled.get(name)!((n) => values[n]) as number;
    } catch (err) {
      if (err instanceof ExprError) throw withPlace(`derived.${name}`, parsed.get(name)!.src, err);
      throw err;
    }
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
    evaluate(t, overrides) {
      const values = baseValues(t, overrides);
      for (const name of derivedOrder) runDerived(name, values);
      return values;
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
        errs.push(withPlace(path, src, new ExprError(`没有 ${n} 这个量${near ? `，是不是 ${near}？` : ''}`, span)));
        return undefined;
      });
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

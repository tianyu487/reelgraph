/**
 * Dimension checking and compilation of a parsed expression.
 *
 * `analyze` works out the dimension of every node before anything is evaluated,
 * so "length + time" is reported with its place even if that branch would never
 * run. `compile` turns a checked tree into a plain function over SI numbers;
 * it evaluates in a fixed order with IEEE doubles and nothing else, and stops
 * with a located error instead of producing NaN or Infinity.
 */
import { CONSTANTS, ExprError, type Node, type Span } from './parse';
import { besselj0, besselj1, ellipe, ellipk, fresnelc, fresnels } from '../numeric/special';
import { QuadError, integrate } from '../numeric/quad';
import {
  DIMENSIONLESS,
  describeDims,
  dimsEqual,
  dimsSymbol,
  divDims,
  isDimensionless,
  mulDims,
  powDims,
  type Dims,
} from './units';

export type Type = { kind: 'num'; dims: Dims } | { kind: 'bool' };

const num = (dims: Dims): Type => ({ kind: 'num', dims });
const NUM1 = num(DIMENSIONLESS);
const BOOL: Type = { kind: 'bool' };

/** Marks a subtree that already produced an error, so one mistake gives one message. */
const POISON = Symbol('poison');
type Result = Type | typeof POISON;

const describe = (t: Type) => (t.kind === 'bool' ? '真假判断' : describeDims(t.dims));

/** The value of a constant dimensionless subtree (for exponents), or undefined. */
export function constValue(node: Node): number | undefined {
  switch (node.k) {
    case 'num':
      return isDimensionless(node.dims) ? node.value : undefined;
    case 'name':
      return CONSTANTS[node.name];
    case 'unary': {
      const v = constValue(node.arg);
      return v === undefined || node.op === 'not' ? undefined : node.op === '-' ? -v : v;
    }
    case 'bin': {
      const a = constValue(node.left);
      const b = constValue(node.right);
      if (a === undefined || b === undefined) return undefined;
      if (node.op === '+') return a + b;
      if (node.op === '-') return a - b;
      if (node.op === '*') return a * b;
      if (node.op === '/') return a / b;
      if (node.op === '^') return a ** b;
      return undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Relative tolerance of `integral(f, u, a, b)`: adaptive Gauss–Kronrod 7–15 (numeric/quad.ts)
 * stops when its error estimate is ≤ max(1e-12·|I|, 100·ε·∫|f|) (the second term is the
 * rounding limit of an integral that cancels to about zero).
 */
export const INTEGRAL_EPSREL = 1e-12;

const INTEGRAL_USAGE = 'integral(被积式, 积分变量, 下限, 上限)，例如 integral(x^2, x, 0 m, L)';

/**
 * Infers the type of an expression.
 * @param typeOf  the type of a name, or undefined when it does not exist (reported by the caller via onUnknown)
 * @param options.isName  whether a name already means something (a quantity or a local): an integration
 *                        variable must be a new name, so `integral(f, x, …)` is refused when x exists
 */
export function analyze(
  node: Node,
  typeOf: (name: string, span: Span) => Type | undefined,
  options: { isName?: (name: string) => boolean } = {},
): { type: Type | null; errors: ExprError[]; types: WeakMap<Node, Type> } {
  const errors: ExprError[] = [];
  const types = new WeakMap<Node, Type>();
  /** Integration variables in scope (inside the integrand of an enclosing integral), with their dimension. */
  const bound = new Map<string, Dims>();
  const fail = (message: string, span: Span): Result => {
    errors.push(new ExprError(message, span));
    return POISON;
  };
  const needNum = (t: Result, span: Span, what: string): t is { kind: 'num'; dims: Dims } => {
    if (t === POISON) return false;
    if (t.kind !== 'num') {
      fail(`${what}需要一个数，这里是真假判断`, span);
      return false;
    }
    return true;
  };

  const visit = (n: Node): Result => {
    const t = visitNode(n);
    if (t !== POISON) types.set(n, t);
    return t;
  };

  const visitNode = (n: Node): Result => {
    switch (n.k) {
      case 'num':
        return num(n.dims);
      case 'name': {
        const b = bound.get(n.name);
        if (b) return num(b);
        if (n.name in CONSTANTS) return NUM1;
        const t = typeOf(n.name, n.span);
        return t ?? POISON; // the caller reported it
      }
      case 'unary': {
        const a = visit(n.arg);
        if (a === POISON) return POISON;
        if (n.op === 'not') return a.kind === 'bool' ? BOOL : fail('not 后面需要一个真假判断', n.arg.span);
        return needNum(a, n.arg.span, `${n.op} 号后面`) ? a : POISON;
      }
      case 'bin': {
        const l = visit(n.left);
        const r = visit(n.right);
        if (l === POISON || r === POISON) return POISON;
        const op = n.op;
        if (op === 'and' || op === 'or') {
          if (l.kind !== 'bool' || r.kind !== 'bool') return fail(`${op} 两边都必须是真假判断`, n.span);
          return BOOL;
        }
        if (!needNum(l, n.left.span, `${op} 左边`) || !needNum(r, n.right.span, `${op} 右边`)) return POISON;
        switch (op) {
          case '+':
          case '-':
            if (!dimsEqual(l.dims, r.dims)) {
              return fail(`不能把 ${describe(l)} 和 ${describe(r)} ${op === '+' ? '相加' : '相减'}`, n.opSpan);
            }
            return l;
          case '*':
            return num(mulDims(l.dims, r.dims));
          case '/':
            return num(divDims(l.dims, r.dims));
          case '^': {
            if (!isDimensionless(r.dims)) return fail(`指数必须是无量纲的数，这里是 ${describe(r)}`, n.right.span);
            if (isDimensionless(l.dims)) return NUM1;
            const k = constValue(n.right);
            if (k === undefined) return fail(`有量纲的量（${describe(l)}）只能取常数次方，例如 x^2、x^(1/2)`, n.right.span);
            return num(powDims(l.dims, k));
          }
          default:
            if (!dimsEqual(l.dims, r.dims)) return fail(`比较的两边量纲不同：${describe(l)} 和 ${describe(r)}`, n.opSpan);
            return BOOL;
        }
      }
      case 'call': {
        if (n.fn === 'integral') return visitIntegral(n);
        const args = n.args.map(visit);
        if (args.some((a) => a === POISON)) return POISON;
        const ts = args as Type[];
        if (n.fn === 'if' || n.fn === 'piecewise') {
          // if(c, a, b) = piecewise(c, a, b): conditions are true/false, values all of one type
          const usage = n.fn === 'if' ? 'if(条件, 条件成立时的值, 否则的值)' : 'piecewise(条件1, 值1, 条件2, 值2, …, 其余情况的值)';
          if (n.fn === 'if' ? ts.length !== 3 : ts.length < 3 || ts.length % 2 === 0) {
            return fail(`${n.fn} 要写成 ${usage}，这里有 ${ts.length} 个参数${n.fn === 'piecewise' && ts.length % 2 === 0 ? '（最后要有一个“其余情况”的值）' : ''}`, n.span);
          }
          const conds = ts.map((_, i) => i).filter((i) => i % 2 === 0 && i < ts.length - 1);
          const values = ts.map((_, i) => i).filter((i) => !conds.includes(i));
          for (const i of conds) {
            if (ts[i].kind !== 'bool') return fail(`${n.fn} 的第 ${i + 1} 个参数应是条件（如 x < 0），这里是 ${describe(ts[i])}`, n.args[i].span);
          }
          const first = ts[values[0]];
          for (const i of values.slice(1)) {
            const ti = ts[i];
            const same = first.kind === 'bool' ? ti.kind === 'bool' : ti.kind === 'num' && dimsEqual(first.dims, ti.dims);
            if (!same) return fail(`${n.fn} 的各个值量纲必须相同：${describe(first)} 和 ${describe(ti)}`, n.args[i].span);
          }
          return first;
        }
        const arity = (min: number, max = min): boolean => {
          if (ts.length < min || ts.length > max) {
            fail(`${n.fn} 需要 ${min === max ? min : `${min} 到 ${max === Infinity ? '任意多' : max}`} 个参数，这里有 ${ts.length} 个`, n.span);
            return false;
          }
          return ts.every((t, i) => needNum(t, n.args[i].span, `${n.fn} 的参数`));
        };
        const dimsOf = (i: number) => (ts[i] as { kind: 'num'; dims: Dims }).dims;
        const sameDims = (): Result => {
          for (let i = 1; i < ts.length; i++) {
            if (!dimsEqual(dimsOf(0), dimsOf(i))) {
              return fail(`${n.fn} 的参数量纲必须相同：${describe(ts[0])} 和 ${describe(ts[i])}`, n.args[i].span);
            }
          }
          return num(dimsOf(0));
        };
        const dimensionless = (role: string): Result => {
          for (let i = 0; i < ts.length; i++) {
            if (!isDimensionless(dimsOf(i))) return fail(`${n.fn} 的参数必须${role}，这里是 ${describe(ts[i])}`, n.args[i].span);
          }
          return NUM1;
        };
        switch (n.fn) {
          case 'sin':
          case 'cos':
          case 'tan':
            return arity(1) ? dimensionless('是角度（rad、deg）或无量纲的数') : POISON;
          case 'asin':
          case 'acos':
          case 'atan':
          case 'exp':
          case 'ln':
          case 'log10':
          case 'floor':
          case 'round':
          case 'ellipk':
          case 'ellipe':
          case 'besselj0':
          case 'besselj1':
          case 'fresnelc':
          case 'fresnels':
          case 'sinh':
          case 'cosh':
          case 'tanh':
          case 'asinh':
          case 'acosh':
          case 'atanh':
            return arity(1) ? dimensionless('是无量纲的数') : POISON;
          case 'step': {
            // the sign of x does not depend on its unit, so x may have any dimension (t - t0)
            if (!arity(1, 2)) return POISON;
            if (ts.length === 2 && !isDimensionless(dimsOf(1))) {
              return fail(`step(x, h0) 的 h0（x = 0 处的值）必须是无量纲的数，这里是 ${describe(ts[1])}`, n.args[1].span);
            }
            return NUM1;
          }
          case 'sqrt':
            return arity(1) ? num(powDims(dimsOf(0), 0.5)) : POISON;
          case 'abs':
            return arity(1) ? num(dimsOf(0)) : POISON;
          case 'atan2': {
            if (!arity(2)) return POISON;
            const r = sameDims();
            return r === POISON ? r : NUM1;
          }
          case 'hypot':
          case 'min':
          case 'max':
            return arity(2, Infinity) ? sameDims() : POISON;
          case 'clamp':
            return arity(3) ? sameDims() : POISON;
        }
        return fail(`没有 ${n.fn} 这个函数`, n.nameSpan);
      }
    }
  };

  /** integral(f, u, a, b): u has the dimension of a and b and is bound inside f only; result dims(f)·dims(u). */
  function visitIntegral(n: Extract<Node, { k: 'call' }>): Result {
    if (n.args.length !== 4) return fail(`integral 要写成 ${INTEGRAL_USAGE}，这里有 ${n.args.length} 个参数`, n.span);
    const [body, v, lo, hi] = n.args;
    if (v.k !== 'name') return fail(`integral 的第 2 个参数是积分变量，要写一个新名字：${INTEGRAL_USAGE}`, v.span);
    const name = v.name;
    if (name.includes('.')) return fail(`积分变量 ${name} 不能带点，请用一个简单的名字`, v.span);
    if (name in CONSTANTS) return fail(`${name} 是常数，不能作积分变量`, v.span);
    if (bound.has(name)) return fail(`外层的积分已经用 ${name} 作积分变量，内层请换一个名字`, v.span);
    if (options.isName?.(name)) return fail(`已经有叫 ${name} 的量，积分变量要用一个新名字（它只在被积式里有意义）`, v.span);
    const a = visit(lo);
    const b = visit(hi);
    if (a === POISON || b === POISON) return POISON;
    if (!needNum(a, lo.span, 'integral 的下限') || !needNum(b, hi.span, 'integral 的上限')) return POISON;
    if (!dimsEqual(a.dims, b.dims)) {
      return fail(`integral 的上下限量纲不同：下限是 ${describe(a)}，上限是 ${describe(b)}（0 也要写单位，如 0 m）`, n.span);
    }
    bound.set(name, a.dims);
    types.set(v, num(a.dims));
    const f = visit(body);
    bound.delete(name);
    if (f === POISON || !needNum(f, body.span, '被积式')) return POISON;
    return num(mulDims(f.dims, a.dims));
  }

  const t = visit(node);
  checkAffine(node, true, errors);
  return { type: t === POISON ? null : t, errors, types };
}

/** Functions whose values are values of the result (not inputs to arithmetic): a °C temperature may be one. */
const PASS_THROUGH = new Set(['min', 'max', 'clamp']);

/**
 * A °C literal is an absolute temperature (20 °C = 293.15 K). It is exact where it is
 * used as a value: alone, compared, or as a value of min/max/clamp/if/piecewise.
 * In arithmetic it would be mistaken for a difference (T + 5 °C ≠ T + 5 K), so it is refused there.
 */
function checkAffine(n: Node, allowed: boolean, errors: ExprError[]): void {
  switch (n.k) {
    case 'num':
      if (n.affine && !allowed) {
        const k = Number((n.value).toPrecision(12));
        errors.push(
          new ExprError(
            `${n.text} 是摄氏温度（绝对温度 ${k} K），只能单独写、用于比较，或作 min/max/clamp/if/piecewise 的值；在运算里请用 K：温差 1 °C = 1 K（如 T + 5 K），绝对温度写成 ${k} K`,
            n.span,
          ),
        );
      }
      return;
    case 'name':
      return;
    case 'unary':
      checkAffine(n.arg, false, errors);
      return;
    case 'bin': {
      const compare = ['<', '>', '<=', '>=', '==', '!='].includes(n.op);
      checkAffine(n.left, compare, errors);
      checkAffine(n.right, compare, errors);
      return;
    }
    case 'call':
      if (n.fn === 'integral' && n.args.length === 4) {
        // the limits are values: a °C limit is an absolute temperature, and so is the variable
        // between them (in K, like every temperature in the model), so the integral is exact;
        // in the integrand a °C literal is arithmetic as anywhere else
        checkAffine(n.args[0], false, errors);
        checkAffine(n.args[2], true, errors);
        checkAffine(n.args[3], true, errors);
        return;
      }
      n.args.forEach((a, i) => {
        const value =
          PASS_THROUGH.has(n.fn) ||
          (n.fn === 'if' && i > 0) ||
          (n.fn === 'piecewise' && (i % 2 === 1 || i === n.args.length - 1));
        checkAffine(a, value && allowed, errors);
      });
      return;
  }
}

/** Reads the current value of a name. */
export type Lookup = (name: string) => number;

export type Compiled = (get: Lookup) => number | boolean;

const show = (x: number, dims: Dims = DIMENSIONLESS) => {
  const v = Number(x.toPrecision(6));
  const unit = dimsSymbol(dims);
  return unit === '1' ? String(v) : `${v} ${unit}`;
};

/**
 * A function computing the expression. Run `analyze` first: compile assumes the
 * tree is dimensionally sound. `dimsOf` gives the dimension of each sub-tree for
 * error messages (the analysis result), and may return undefined.
 */
export function compile(node: Node, dimsOf: (n: Node) => Dims | undefined = () => undefined): Compiled {
  const finite = (x: number, n: Node, what: string): number => {
    if (Number.isFinite(x)) return x;
    throw new ExprError(`${what}的结果是 ${Number.isNaN(x) ? 'NaN' : x > 0 ? '+∞' : '−∞'}`, n.span);
  };
  const build = (n: Node): Compiled => {
    switch (n.k) {
      case 'num': {
        const v = n.value;
        return () => v;
      }
      case 'name': {
        const c = CONSTANTS[n.name];
        if (c !== undefined) return () => c;
        const name = n.name;
        return (get) => get(name);
      }
      case 'unary': {
        const a = build(n.arg);
        if (n.op === 'not') return (get) => !a(get);
        if (n.op === '-') return (get) => -(a(get) as number);
        return a;
      }
      case 'bin': {
        const l = build(n.left);
        const r = build(n.right);
        switch (n.op) {
          case 'and':
            return (get) => (l(get) as boolean) && (r(get) as boolean);
          case 'or':
            return (get) => (l(get) as boolean) || (r(get) as boolean);
          case '+':
            return (get) => finite((l(get) as number) + (r(get) as number), n, '加法');
          case '-':
            return (get) => finite((l(get) as number) - (r(get) as number), n, '减法');
          case '*':
            return (get) => finite((l(get) as number) * (r(get) as number), n, '乘法');
          case '/':
            return (get) => {
              const b = r(get) as number;
              if (b === 0) throw new ExprError('除以零', n.right.span);
              return finite((l(get) as number) / b, n, '除法');
            };
          case '^':
            return (get) => {
              const a = l(get) as number;
              const b = r(get) as number;
              if (a < 0 && !Number.isInteger(b)) throw new ExprError(`负数（${show(a)}）不能取非整数次方（${show(b)}）`, n.span);
              if (a === 0 && b < 0) throw new ExprError('0 不能取负数次方', n.span);
              return finite(a ** b, n, '乘方');
            };
          case '<':
            return (get) => (l(get) as number) < (r(get) as number);
          case '>':
            return (get) => (l(get) as number) > (r(get) as number);
          case '<=':
            return (get) => (l(get) as number) <= (r(get) as number);
          case '>=':
            return (get) => (l(get) as number) >= (r(get) as number);
          case '==':
            return (get) => l(get) === r(get);
          case '!=':
            return (get) => l(get) !== r(get);
        }
        throw new Error('unknown operator');
      }
      case 'call': {
        if (n.fn === 'integral') return buildIntegral(n);
        const args = n.args.map(build);
        const a0 = args[0];
        const arg = (i: number) => n.args[i];
        const one = (f: (x: number) => number, guard?: (x: number) => string | null): Compiled =>
          (get) => {
            const x = a0(get) as number;
            const problem = guard?.(x);
            if (problem) throw new ExprError(problem, arg(0).span);
            return finite(f(x), n, `${n.fn}()`);
          };
        const dims0 = () => dimsOf(arg(0));
        switch (n.fn) {
          case 'sin':
            return one(Math.sin);
          case 'cos':
            return one(Math.cos);
          case 'tan':
            return one(Math.tan);
          case 'asin':
            return one(Math.asin, (x) => (x < -1 || x > 1 ? `asin 的参数必须在 −1 到 1 之间，这里是 ${show(x)}` : null));
          case 'acos':
            return one(Math.acos, (x) => (x < -1 || x > 1 ? `acos 的参数必须在 −1 到 1 之间，这里是 ${show(x)}` : null));
          case 'atan':
            return one(Math.atan);
          case 'exp':
            return one(Math.exp);
          case 'ln':
            return one(Math.log, (x) => (x <= 0 ? `ln 的参数必须大于 0，这里是 ${show(x)}` : null));
          case 'log10':
            return one(Math.log10, (x) => (x <= 0 ? `log10 的参数必须大于 0，这里是 ${show(x)}` : null));
          case 'floor':
            return one(Math.floor);
          case 'round':
            // half away from zero, the rule taught in school and used for display
            return one((x) => Math.sign(x) * Math.round(Math.abs(x)));
          case 'sqrt':
            return one(Math.sqrt, (x) => (x < 0 ? `sqrt 的参数不能是负数，这里是 ${show(x, dims0())}` : null));
          case 'abs':
            return one(Math.abs);
          case 'ellipk':
            return one(ellipk, (m) => (m < 1 ? null : `ellipk(m) 只对 m < 1 有定义（m = k²，k 是模数），这里 m = ${show(m)}`));
          case 'ellipe':
            return one(ellipe, (m) => (m <= 1 ? null : `ellipe(m) 只对 m ≤ 1 有定义（m = k²，k 是模数），这里 m = ${show(m)}`));
          case 'besselj0':
            return one(besselj0);
          case 'besselj1':
            return one(besselj1);
          case 'fresnelc':
            return one(fresnelc);
          case 'fresnels':
            return one(fresnels);
          case 'sinh':
            return one(Math.sinh);
          case 'cosh':
            return one(Math.cosh);
          case 'tanh':
            return one(Math.tanh);
          case 'asinh':
            return one(Math.asinh);
          case 'acosh':
            return one(Math.acosh, (x) => (x >= 1 ? null : `acosh 的参数必须 ≥ 1，这里是 ${show(x)}`));
          case 'atanh':
            return one(Math.atanh, (x) => (x > -1 && x < 1 ? null : `atanh 的参数必须在 −1 到 1 之间（不含两端），这里是 ${show(x)}`));
          case 'step': {
            // Heaviside: 0 below zero, 1 above, and at exactly 0 the mean of the two (1/2) unless h0 is given
            const h0 = args[1];
            return (get) => {
              const x = a0(get) as number;
              if (Number.isNaN(x)) throw new ExprError('step 的参数是 NaN', arg(0).span);
              return x > 0 ? 1 : x < 0 ? 0 : h0 ? (h0(get) as number) : 0.5;
            };
          }
          case 'if':
          case 'piecewise':
            // only the chosen value is computed: if(x != 0, 1/x, 0) never divides by zero
            return (get) => {
              let i = 0;
              for (; i + 1 < args.length; i += 2) if (args[i](get) as boolean) return args[i + 1](get);
              return args[args.length - 1](get);
            };
          case 'atan2':
            return (get) => {
              const y = args[0](get) as number;
              const x = args[1](get) as number;
              if (x === 0 && y === 0) throw new ExprError('atan2(0, 0) 没有定义', n.span);
              return Math.atan2(y, x);
            };
          case 'hypot':
            return (get) => finite(Math.hypot(...args.map((f) => f(get) as number)), n, 'hypot()');
          case 'min':
            return (get) => Math.min(...args.map((f) => f(get) as number));
          case 'max':
            return (get) => Math.max(...args.map((f) => f(get) as number));
          case 'clamp':
            return (get) => {
              const x = args[0](get) as number;
              const lo = args[1](get) as number;
              const hi = args[2](get) as number;
              if (lo > hi) throw new ExprError(`clamp 的下限（${show(lo, dims0())}）大于上限（${show(hi, dims0())}）`, n.span);
              return Math.min(hi, Math.max(lo, x));
            };
        }
        throw new Error(`unknown function ${n.fn}`);
      }
    }
  };
  function buildIntegral(n: Extract<Node, { k: 'call' }>): Compiled {
    const v = (n.args[1] as { name: string }).name;
    const vd = dimsOf(n.args[2]) ?? DIMENSIONLESS;
    const body = build(n.args[0]);
    const lo = build(n.args[2]);
    const hi = build(n.args[3]);
    return (get) => {
      const a = lo(get) as number;
      const b = hi(get) as number;
      let at = NaN;
      const inner: Lookup = (name) => (name === v ? at : get(name));
      let r;
      try {
        r = integrate(
          (x) => {
            at = x;
            return body(inner) as number;
          },
          a,
          b,
          { epsrel: INTEGRAL_EPSREL },
        );
      } catch (err) {
        if (err instanceof QuadError) throw new ExprError(`对 ${v} 从 ${show(a, vd)} 到 ${show(b, vd)} 积分：${err.message}`, n.span);
        if (err instanceof ExprError) throw new ExprError(`${err.message}（积分变量 ${v} = ${show(at, vd)} 处）`, err.span);
        throw err;
      }
      return finite(r.value, n, 'integral()');
    };
  }
  return build(node);
}

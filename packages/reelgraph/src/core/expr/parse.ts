/**
 * Expression parser. Turns `A * cos(omega * t + phi)` into a tree whose
 * every node knows where it came from, so errors can point at the place.
 *
 * Grammar (loosest first):
 *   or → and → not → comparison → + - → * / → unary - → ^ → primary
 *   primary = number [unit] | name | name.part.part | function(args) | (expr)
 *
 * Rules that keep expressions unambiguous:
 * - Multiplication is written out: `A * cos(x)`. `A cos(x)` and `2pi` are errors.
 * - A unit follows a number: `3 cm`, `20 N/m`, `9.81 m/s^2`, `30°`, `50 %`,
 *   `0 1/week`. After `*` or `/` written without spaces it continues only with
 *   another unit, so `2 s*k` is 2 s times k, and `3 cm / m` divides by the name m.
 *   A space continues the unit only before a unit with an exponent, as journals
 *   write: `5 mA cm^-2`, `2 W m^-2 K^-1`, `1 mAh g⁻¹` (`2 m g` stays an error:
 *   g could be a name). Not after a `/`.
 * - `20 degC` (°C, ℃) is an absolute temperature, 293.15 K. It may stand alone,
 *   be compared, or be a value of min/max/clamp/if/piecewise; anywhere else
 *   (`T + 5 degC`) it is refused by `analyze`, because a temperature difference
 *   is written in K. `-10 degC` is −10 °C = 263.15 K.
 * - Comparisons do not chain: `a < b < c` is an error.
 */
import { AFFINE_COMPOUND, unitOf, isAffine, mulDims, powDims, readExponent, toSI, unitNameAt, type Dims } from './units';

export interface Span {
  start: number;
  end: number;
}

export type Node =
  | {
      k: 'num';
      value: number;
      dims: Dims;
      text: string;
      span: Span;
      /** The unit as written after the number, if any ('cm', 'mA cm^-2', '%'). */
      unit?: string;
      /** An absolute temperature in °C: the number as written and the offset that was added (see analyze). */
      affine?: { written: number; offset: number };
    }
  | { k: 'name'; name: string; span: Span }
  | { k: 'call'; fn: string; args: Node[]; span: Span; nameSpan: Span }
  | { k: 'unary'; op: '-' | '+' | 'not'; arg: Node; span: Span }
  | { k: 'bin'; op: BinOp; left: Node; right: Node; span: Span; opSpan: Span };

export type BinOp = '+' | '-' | '*' | '/' | '^' | '<' | '>' | '<=' | '>=' | '==' | '!=' | 'and' | 'or';

/** A problem at a place in an expression. Turned into "第 1 行第 9 列" by `locate`. */
export class ExprError extends Error {
  constructor(
    message: string,
    public span: Span,
  ) {
    super(message);
  }
}

/** 1-based line and column of an offset. */
export function locate(src: string, offset: number): { line: number; col: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < offset && i < src.length; i++) {
    if (src[i] === '\n') {
      line++;
      col = 1;
    } else col++;
  }
  return { line, col };
}

export const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2', 'sqrt', 'exp', 'ln', 'log10',
  'abs', 'min', 'max', 'clamp', 'floor', 'round', 'hypot',
  // special functions (src/core/numeric/special.ts): elliptic integrals with parameter m = k²,
  // Bessel J0 and J1, Fresnel integrals C and S
  'ellipk', 'ellipe', 'besselj0', 'besselj1', 'fresnelc', 'fresnels',
  // hyperbolic functions and their inverses (dimensionless arguments)
  'sinh', 'cosh', 'tanh', 'asinh', 'acosh', 'atanh',
  // step(x): Heaviside, 0 for x < 0, 1 for x > 0, 1/2 at x = 0 (or step(x, h0): h0 at 0);
  // if(condition, a, b) and piecewise(c1, v1, c2, v2, …, otherwise): only the chosen value is computed
  'step', 'if', 'piecewise',
  // integral(f, u, a, b) = ∫ₐᵇ f du: u is a new name bound inside f only (compile.ts)
  'integral',
]);

export const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

const KEYWORDS = new Set(['and', 'or', 'not']);

type Tok =
  | { t: 'num'; text: string; start: number; end: number }
  | { t: 'id'; text: string; start: number; end: number }
  | { t: 'op'; text: string; start: number; end: number }
  | { t: 'eof'; text: ''; start: number; end: number };

const ID_START = /[\p{L}_]/u;
const ID_PART = /[\p{L}\p{N}_]/u;
const UNIT_CHAR = /[\p{L}Ω°]/u;

class Parser {
  i = 0;
  private tok: Tok;

  constructor(readonly src: string) {
    this.tok = this.lex();
  }

  private skipSpace() {
    while (this.i < this.src.length && /\s/.test(this.src[this.i])) this.i++;
  }

  private lex(): Tok {
    this.skipSpace();
    const { src } = this;
    const start = this.i;
    if (start >= src.length) return { t: 'eof', text: '', start, end: start };
    const rest = src.slice(start);
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest);
    if (num) {
      this.i += num[0].length;
      return { t: 'num', text: num[0], start, end: this.i };
    }
    if (ID_START.test(src[start])) {
      let j = start + 1;
      while (j < src.length && (ID_PART.test(src[j]) || (src[j] === '.' && ID_START.test(src[j + 1] ?? '')))) j++;
      this.i = j;
      const text = src.slice(start, j);
      return KEYWORDS.has(text) ? { t: 'op', text, start, end: j } : { t: 'id', text, start, end: j };
    }
    const two = rest.slice(0, 2);
    if (['<=', '>=', '==', '!=', '**'].includes(two)) {
      this.i += 2;
      if (two === '**') throw new ExprError('乘方请写 ^，例如 x^2', { start, end: this.i });
      return { t: 'op', text: two, start, end: this.i };
    }
    const one = src[start];
    if (one === '°' || one === '%' || one === '‰' || one === '℃') {
      // read by parseNumber straight from the source; on its own it is an error there
      this.i++;
      return { t: 'op', text: one, start, end: this.i };
    }
    if ('+-*/^()<>,=·×'.includes(one)) {
      this.i++;
      if (one === '=') throw new ExprError('比较是否相等请写 ==', { start, end: this.i });
      return { t: 'op', text: one === '·' || one === '×' ? '*' : one, start, end: this.i };
    }
    if (one === '−') {
      this.i++;
      return { t: 'op', text: '-', start, end: this.i };
    }
    throw new ExprError(`无法识别的字符 "${one}"`, { start, end: start + 1 });
  }

  private peek() {
    return this.tok;
  }

  private next(): Tok {
    const t = this.tok;
    this.tok = this.lex();
    return t;
  }

  private isOp(text: string) {
    return this.tok.t === 'op' && this.tok.text === text;
  }

  private expect(text: string, what: string): Tok {
    if (!this.isOp(text)) {
      const t = this.tok;
      throw new ExprError(t.t === 'eof' ? `表达式在这里结束了，缺少 ${what}` : `这里应是 ${what}`, { start: t.start, end: Math.max(t.end, t.start + 1) });
    }
    return this.next();
  }

  parse(): Node {
    if (this.tok.t === 'eof') throw new ExprError('表达式是空的', { start: 0, end: 0 });
    const node = this.parseOr();
    this.checkJuxtaposition();
    if (this.peek().t !== 'eof') {
      const t = this.peek();
      if (t.text === ')') throw new ExprError('多了一个右括号', { start: t.start, end: t.end });
      throw new ExprError(`无法理解 "${t.text}"`, { start: t.start, end: t.end });
    }
    return node;
  }

  /** Two operands side by side with nothing between them. */
  private checkJuxtaposition() {
    const t = this.tok;
    if (t.t === 'num' || t.t === 'id' || (t.t === 'op' && t.text === '(')) {
      throw new ExprError('这里缺少运算符：两个量相乘要写 *，例如 A * cos(x)、2 * pi', { start: t.start, end: t.end });
    }
  }

  private binary(left: Node, opTok: Tok, right: Node): Node {
    return {
      k: 'bin',
      op: opTok.text as BinOp,
      left,
      right,
      span: { start: left.span.start, end: right.span.end },
      opSpan: { start: opTok.start, end: opTok.end },
    };
  }

  private parseOr(): Node {
    let left = this.parseAnd();
    while (this.isOp('or')) left = this.binary(left, this.next(), this.parseAnd());
    return left;
  }

  private parseAnd(): Node {
    let left = this.parseNot();
    while (this.isOp('and')) left = this.binary(left, this.next(), this.parseNot());
    return left;
  }

  private parseNot(): Node {
    if (this.isOp('not')) {
      const t = this.next();
      const arg = this.parseNot();
      return { k: 'unary', op: 'not', arg, span: { start: t.start, end: arg.span.end } };
    }
    return this.parseComparison();
  }

  private parseComparison(): Node {
    const left = this.parseAdditive();
    const t = this.peek();
    if (t.t === 'op' && ['<', '>', '<=', '>=', '==', '!='].includes(t.text)) {
      const node = this.binary(left, this.next(), this.parseAdditive());
      const again = this.peek();
      if (again.t === 'op' && ['<', '>', '<=', '>=', '==', '!='].includes(again.text)) {
        throw new ExprError('比较不能连写，请拆成 a < b and b < c', { start: again.start, end: again.end });
      }
      return node;
    }
    return left;
  }

  private parseAdditive(): Node {
    let left = this.parseMultiplicative();
    while (this.isOp('+') || this.isOp('-')) left = this.binary(left, this.next(), this.parseMultiplicative());
    return left;
  }

  private parseMultiplicative(): Node {
    let left = this.parseUnary();
    for (;;) {
      this.checkJuxtaposition();
      if (!(this.isOp('*') || this.isOp('/'))) return left;
      left = this.binary(left, this.next(), this.parseUnary());
    }
  }

  private parseUnary(): Node {
    if (this.isOp('-') || this.isOp('+')) {
      const t = this.next();
      const arg = this.parseUnary();
      const span = { start: t.start, end: arg.span.end };
      if (arg.k === 'num' && arg.affine) {
        // -10 degC is the temperature −10 °C (263.15 K), not −(283.15 K)
        const written = t.text === '-' ? -arg.affine.written : arg.affine.written;
        const value = toSI(written, { mul: 1, div: 1, offset: arg.affine.offset });
        return { ...arg, value, affine: { written, offset: arg.affine.offset }, text: this.src.slice(span.start, span.end), span };
      }
      return { k: 'unary', op: t.text as '-' | '+', arg, span };
    }
    return this.parsePower();
  }

  private parsePower(): Node {
    const base = this.parsePrimary();
    if (this.isOp('^')) {
      const t = this.next();
      return this.binary(base, t, this.parseUnary()); // right-associative; 2^-1 works
    }
    return base;
  }

  private parsePrimary(): Node {
    const t = this.peek();
    if (t.t === 'num') {
      this.next();
      return this.parseNumber(t);
    }
    if (t.t === 'id') {
      this.next();
      if (this.isOp('(')) {
        if (!FUNCTIONS.has(t.text)) {
          throw new ExprError(`没有 ${t.text} 这个函数。可用的函数：${[...FUNCTIONS].join(' ')}`, { start: t.start, end: t.end });
        }
        this.next();
        const args: Node[] = [];
        if (!this.isOp(')')) {
          args.push(this.parseOr());
          while (this.isOp(',')) {
            this.next();
            args.push(this.parseOr());
          }
        }
        const close = this.expect(')', '右括号 )');
        return { k: 'call', fn: t.text, args, span: { start: t.start, end: close.end }, nameSpan: { start: t.start, end: t.end } };
      }
      if (FUNCTIONS.has(t.text)) throw new ExprError(`${t.text} 是函数，要写成 ${t.text}(…)`, { start: t.start, end: t.end });
      return { k: 'name', name: t.text, span: { start: t.start, end: t.end } };
    }
    if (this.isOp('(')) {
      const open = this.next();
      const inner = this.parseOr();
      this.checkJuxtaposition();
      const close = this.expect(')', '右括号 )');
      return { ...inner, span: { start: open.start, end: close.end } };
    }
    if (t.t === 'eof') throw new ExprError('表达式在这里结束了，后面缺少一个量', { start: t.start, end: t.start });
    if (t.text === '%' || t.text === '‰' || t.text === '℃') throw new ExprError(`"${t.text}" 是单位，要跟在数后面，例如 50 ${t.text}`, { start: t.start, end: t.end });
    throw new ExprError(`这里应是一个数、名字或括号，而不是 "${t.text}"`, { start: t.start, end: t.end });
  }

  /** A number, and the unit right after it if there is one. Scans the source directly. */
  private parseNumber(t: Tok): Node {
    const { src } = this;
    const written = Number(t.text);
    const plain = (): Node => ({ k: 'num', value: written, dims: [0, 0, 0, 0, 0, 0, 0], text: t.text, span: { start: t.start, end: t.end } });
    const spaces = (at: number) => {
      while (at < src.length && (src[at] === ' ' || src[at] === '\t')) at++;
      return at;
    };
    const unitStart = spaces(t.end);
    let k = unitStart;
    // the degree sign is glued: "30°" (but "20 °C" may have a space)
    if (src[k] === '°' && k > t.end && unitNameAt(src, k) === '°') return plain();
    let sign = 1;
    // "0 1/week": a unit written as 1/…; a number cannot otherwise follow a number
    const inverse = /^1[ \t]*\/[ \t]*/.exec(src.slice(k));
    if (inverse) {
      const after = k + inverse[0].length;
      const name = unitNameAt(src, after);
      if (!unitOf(name)) {
        const w = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(src.slice(after))?.[0] ?? (name || src[after] || '');
        throw new ExprError(`"${w}" 不是认识的单位（倒数单位写成 ${t.text} 1/s 或 ${t.text} s^-1）`, { start: after, end: after + Math.max(w.length, 1) });
      }
      sign = -1;
      k = after;
    } else {
      // superscript exponents are not part of the word: "cm²", "cm⁻²"
      const word = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(src.slice(k))?.[0]?.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+$/u, '');
      if (word && KEYWORDS.has(word)) return plain();
      if (word && !unitOf(word)) {
        // a name after a number: either an unknown unit or a missing *
        throw new ExprError(`"${word}" 不是认识的单位；如果是要相乘，请写成 ${t.text} * ${word}`, { start: k, end: k + word.length });
      }
      if (!word && !unitOf(unitNameAt(src, k))) return plain();
    }
    // a unit, possibly compound: N/m, m/s^2, kg*m/s^2, mA cm^-2
    let value = written;
    let dims: Dims = [0, 0, 0, 0, 0, 0, 0];
    let p = k;
    let factors = 0;
    let affine: { offset: number } | null = null;
    let slash = sign < 0;
    for (;;) {
      let q = p;
      let s = sign;
      if (factors > 0) {
        const op = src[q];
        if (op === '/' || op === '*' || op === '·') {
          s = op === '/' ? -1 : sign;
          q++;
        } else {
          // a space continues the unit only before a unit with an exponent: "5 mA cm^-2"
          const r0 = spaces(q);
          if (r0 === q) break;
          const next = unitNameAt(src, r0);
          if (!unitOf(next) || !readExponent(src, r0 + next.length)) break;
          if (slash) {
            throw new ExprError(`单位在 / 后面又用空格相乘，含义不明确：请写成 ${src.slice(k, p)}/${next} 或全部用负指数（如 J kg^-1 K^-1）`, { start: r0, end: r0 + next.length });
          }
          q = r0;
        }
      }
      const name = unitNameAt(src, q);
      let r = q + name.length;
      const pow = readExponent(src, r);
      // the unit must end here: "2 s*k1" stops before k1 when k1 is not a unit
      if (!unitOf(name) || (!pow && ID_PART.test(src[r] ?? ''))) {
        if (factors === 0) throw new ExprError(`"${name || src[q]}" 不是认识的单位`, { start: q, end: q + Math.max(name.length, 1) });
        break;
      }
      let exp = 1;
      if (pow) {
        if (!Number.isFinite(pow.exp)) throw new ExprError('单位的 ^ 后面应是整数', { start: r, end: r + 1 });
        exp = pow.exp;
        r += pow.length;
      }
      const u = unitOf(name)!;
      if (isAffine(u)) {
        if (factors > 0 || exp * s !== 1) throw new ExprError(AFFINE_COMPOUND, { start: q, end: r });
        affine = { offset: u.offset! };
      } else if (affine) {
        throw new ExprError(AFFINE_COMPOUND, { start: k, end: r });
      } else {
        value = toSI(value, u, exp * s);
      }
      dims = mulDims(dims, powDims(u.dims, exp * s));
      if (s < 0) slash = true;
      sign = s;
      p = r;
      factors++;
    }
    this.i = p;
    this.tok = this.lex();
    const span = { start: t.start, end: p };
    const text = src.slice(t.start, p);
    const unit = src.slice(unitStart, p);
    if (affine) {
      return { k: 'num', value: toSI(written, { mul: 1, div: 1, offset: affine.offset }), dims, text, span, unit, affine: { written, offset: affine.offset } };
    }
    return { k: 'num', value, dims, text, span, unit };
  }
}

/** Parses one expression. Throws ExprError with the place of the problem. */
export function parseExpr(src: string): Node {
  // the micro sign (µ, what keyboards type) is the Greek mu of the unit table; same length, same columns
  return new Parser(src.replace(/\u00b5/g, '\u03bc')).parse();
}

/** Every name the expression reads, in order, with where it appears. */
export function namesIn(node: Node, out: { name: string; span: Span }[] = []): { name: string; span: Span }[] {
  switch (node.k) {
    case 'name':
      out.push({ name: node.name, span: node.span });
      break;
    case 'call': {
      // integral(f, u, a, b): u is bound inside f, so neither it nor its uses in f are names read
      const bound = node.fn === 'integral' && node.args.length === 4 && node.args[1].k === 'name' ? node.args[1].name : null;
      node.args.forEach((a, i) => {
        if (bound === null) namesIn(a, out);
        else if (i === 0) out.push(...namesIn(a).filter((r) => r.name !== bound));
        else if (i > 1) namesIn(a, out);
      });
      break;
    }
    case 'unary':
      namesIn(node.arg, out);
      break;
    case 'bin':
      namesIn(node.left, out);
      namesIn(node.right, out);
      break;
  }
  return out;
}

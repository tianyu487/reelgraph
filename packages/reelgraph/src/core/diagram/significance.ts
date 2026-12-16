/**
 * Significance brackets (`significance` objects): tests run on the data (src/core/numeric/tests.ts),
 * P values adjusted for multiple comparisons, and brackets between group positions placed above
 * whatever is drawn for the groups they span.
 *
 * Placement (page mm): for each bracket, the highest point drawn in its window (from half a group slot
 * left of its left group to half a slot right of its right group) by the objects it is measured against
 * (by default every data object listed before it in the same frame) and by the tested values themselves;
 * the line goes GAP above that, with TICK-long ticks down at both group centres and the text TEXT_GAP
 * above the line. Brackets are placed shortest span first; one whose footprint (line and text) overlaps
 * horizontally with one placed before it also goes GAP above that one's text. Everything stays INSET
 * inside the plot box; otherwise the error says which upper y limit would make room.
 */
import { parseUnit, toSI, type Frame } from '../expr';
import { adjustP, runTest, TestError, type Adjust, type Alternative, type TestName, type TestResult } from '../numeric/tests';
import type { Box, Item } from './build';
import type { TextRecord } from './audit';
import { polyline } from './svgpath';
import type { DataTable, DiagramAsset, DiagramObject, Expr, TextStyle } from './types';

export type SignificanceObject = Extract<DiagramObject, { type: 'significance' }>;
type Values = Record<string, number>;

/** Distances, mm. */
export const SIG_GAP = 1.6;
export const SIG_TICK = 1.0;
export const SIG_TEXT_GAP = 0.5;
export const SIG_INSET = 0.5;
/** Footprints closer than this (mm) count as overlapping. */
const SIG_PAD = 0.4;

/** What a significance object reads from the scene being drawn (and writes to it). */
export interface SigOut {
  item(i: Omit<Item, 'id'>): void;
  anchor(name: string, p: [number, number]): void;
  extend(points: (readonly [number, number])[], pad?: number): void;
}

export interface SigContext {
  id: string;
  path: string;
  o: SignificanceObject;
  f: Frame;
  deps: string[];
  st: Partial<Item>;
  asset: DiagramAsset;
  tables: Record<string, DataTable>;
  err(path: string, message: string): void;
  /** A numeric column in SI, checked to have the y axis' dimension. */
  column(path: string, table: DataTable | undefined, col: string): number[] | null;
  /** A position on x (the frame's x dimension). */
  xValue(path: string, e: Expr): ((v: Values) => number) | null;
  /** Draws one line of text; returns its box. */
  drawText(text: string, v: Values, at: [number, number], ts: TextStyle, out: SigOut, defaults: { anchor?: TextStyle['anchor']; baseline?: TextStyle['baseline']; rotate?: number }): Box;
  /** The box of a line of text drawn at [0, 0], centred, baseline 'bottom' (nothing drawn). */
  measureText(text: string, v: Values, ts: TextStyle): Box;
  /** Everything drawn so far in the scene being built (null outside a scene). */
  drawn(): { items: readonly Item[]; texts: readonly TextRecord[] } | null;
  /** Texts whose characters must be loaded. */
  texts: string[];
  /** Placeholder values per significance object: {sig:method}, {sig:p1}, … */
  registry: Map<string, Record<string, string>>;
}

// ---- text --------------------------------------------------------------------------------

/** 'P = 0.0034' (two significant digits), 'P < 0.001' below 0.001. */
export function formatP(p: number): string {
  if (!(p >= 0 && p <= 1)) throw new TestError(`P 值 ${p} 不在 0 到 1 之间`);
  if (p < 0.001) return 'P < 0.001';
  return `P = ${String(Number(p.toPrecision(2)))}`;
}

/** *, **, *** below 0.05, 0.01, 0.001; 'n.s.' otherwise. */
export function stars(p: number): string {
  return p < 0.001 ? '***' : p < 0.01 ? '**' : p < 0.05 ? '*' : 'n.s.';
}

const TEST_TEXT: Record<TestName, [string, string]> = {
  welch: ['Welch t 检验', "Welch's t-test"],
  student: ['Student t 检验（等方差）', "Student's t-test (equal variances)"],
  paired: ['配对 t 检验', 'paired t-test'],
  mannwhitney: ['Mann–Whitney U 检验', 'Mann–Whitney U test'],
  wilcoxon: ['Wilcoxon 符号秩检验', 'Wilcoxon signed-rank test'],
};
const ADJUST_TEXT: Record<Adjust, [string, string]> = {
  none: ['未做多重比较校正', 'no adjustment for multiple comparisons'],
  bonferroni: ['Bonferroni 校正', 'Bonferroni correction'],
  holm: ['Holm 校正', 'Holm correction'],
  bh: ['Benjamini–Hochberg 校正', 'Benjamini–Hochberg correction'],
};

/** The method, for a caption: '双侧 Welch t 检验，Holm 校正' and its English form. */
export function methodText(test: TestName, alternative: Alternative, adjust: Adjust, pairs: number, results: TestResult[]): { zh: string; en: string } {
  let [zh, en] = TEST_TEXT[test];
  if (test === 'mannwhitney' || test === 'wilcoxon') {
    const kinds = [...new Set(results.map((r) => r.method))];
    const words: Record<string, [string, string]> = {
      exact: ['精确分布', 'exact'],
      permutation: ['对全部符号组合精确计数', 'exact over all sign patterns'],
      asymptotic: test === 'mannwhitney' ? ['正态近似，含并列与连续性校正', 'normal approximation with tie and continuity corrections'] : ['正态近似，含并列校正', 'normal approximation with tie correction'],
    };
    const parts = kinds.map((k) => words[k!]);
    zh += `（${parts.map((x) => x[0]).join('或')}）`;
    en += ` (${parts.map((x) => x[1]).join(' or ')})`;
  }
  const side = alternative === 'two-sided' ? ['双侧', 'two-sided'] : [`单侧（${alternative === 'less' ? '小于' : '大于'}）`, `one-sided (${alternative})`];
  zh = `${side[0]} ${zh}`;
  en = `${side[1]} ${en}`;
  if (pairs > 1 || adjust !== 'none') {
    zh += `，${ADJUST_TEXT[adjust][0]}`;
    en += `, ${ADJUST_TEXT[adjust][1]}`;
  }
  return { zh, en };
}

/** Fills {sig:method} (English), {sig:method_zh}, {sig:p1}… of significance objects; other placeholders are left. */
export function fillSignificance(template: string, registry: ReadonlyMap<string, Record<string, string>>): string {
  if (!registry.size || !template.includes('{')) return template;
  return template.replace(/\{\{|\}\}|\{([^{}]*)\}/g, (whole, inner: string | undefined) => {
    if (inner === undefined) return whole;
    const m = /^\s*([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(\S+?)\s*$/u.exec(inner);
    if (!m || !registry.has(m[1])) return whole;
    const values = registry.get(m[1])!;
    const value = values[m[2]];
    if (value === undefined) throw new Error(`占位符 {${inner}}：显著性标记 ${m[1]} 可以写 ${Object.keys(values).map((k) => `{${m[1]}:${k}}`).join('、')}`);
    return value.replace(/[{}]/g, (c) => c + c);
  });
}

// ---- measuring what is drawn ---------------------------------------------------------------

type Seg = [number, number, number, number, number]; // x0 y0 x1 y1 pad
interface Ink {
  segs: Seg[];
  boxes: Box[];
}

/** Segments (and, for arcs and curves, conservative boxes) of path data, shifted by (tx, ty). */
export function inkOf(d: string, tx: number, ty: number, pad: number, ink: Ink) {
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const seg = (x1: number, y1: number) => {
    ink.segs.push([x + tx, y + ty, x1 + tx, y1 + ty, pad]);
    x = x1;
    y = y1;
  };
  for (const m of d.matchAll(/([MLHVZACQST])([^A-Za-z]*)/gi)) {
    const a = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    switch (m[1]) {
      case 'M':
        x = sx = a[0];
        y = sy = a[1];
        ink.segs.push([x + tx, y + ty, x + tx, y + ty, pad]);
        for (let i = 2; i + 1 < a.length; i += 2) seg(a[i], a[i + 1]);
        break;
      case 'L':
        for (let i = 0; i + 1 < a.length; i += 2) seg(a[i], a[i + 1]);
        break;
      case 'H':
        for (const v of a) seg(v, y);
        break;
      case 'V':
        for (const v of a) seg(x, v);
        break;
      case 'Z':
      case 'z':
        seg(sx, sy);
        break;
      case 'A':
        for (let i = 0; i + 6 < a.length; i += 7) {
          // an arc stays within its radius of both end points' box
          const r = Math.max(Math.abs(a[i]), Math.abs(a[i + 1]));
          const ex = a[i + 5];
          const ey = a[i + 6];
          ink.boxes.push({ x0: Math.min(x, ex) - r + tx - pad, x1: Math.max(x, ex) + r + tx + pad, y0: Math.min(y, ey) - r + ty - pad, y1: Math.max(y, ey) + r + ty + pad });
          x = ex;
          y = ey;
        }
        break;
      default: {
        // Bézier curves lie in the hull of their control points
        const xs = [x, ...a.filter((_, i) => i % 2 === 0)];
        const ys = [y, ...a.filter((_, i) => i % 2 === 1)];
        ink.boxes.push({ x0: Math.min(...xs) + tx - pad, x1: Math.max(...xs) + tx + pad, y0: Math.min(...ys) + ty - pad, y1: Math.max(...ys) + ty + pad });
        x = a[a.length - 2];
        y = a[a.length - 1];
      }
    }
  }
}

/** The highest point (smallest page y) of the ink between page x0 and x1, or +∞. */
export function topIn(ink: Ink, x0: number, x1: number): number {
  let top = Infinity;
  for (const [ax, ay, bx, by, pad] of ink.segs) {
    const lo = x0 - pad;
    const hi = x1 + pad;
    if (Math.max(ax, bx) < lo || Math.min(ax, bx) > hi) continue;
    if (ax === bx) {
      top = Math.min(top, ay - pad, by - pad);
      continue;
    }
    const at = (x: number) => ay + ((by - ay) * (x - ax)) / (bx - ax);
    const ca = Math.min(Math.max(ax, lo), hi);
    const cb = Math.min(Math.max(bx, lo), hi);
    top = Math.min(top, at(ca) - pad, at(cb) - pad);
  }
  for (const b of ink.boxes) if (b.x1 >= x0 && b.x0 <= x1) top = Math.min(top, b.y0);
  return top;
}

// ---- placement ------------------------------------------------------------------------------

export interface Placed {
  /** Index of the pair (order given). */
  k: number;
  xa: number;
  xb: number;
  line: number;
  /** Baseline position of the text ('bottom'), its box top. */
  textAt: number;
  textTop: number;
  left: number;
  right: number;
}

/**
 * Places brackets: `base[k]` is the highest thing under pair k (page y), `width`/`height` its text
 * size (height above the 'bottom' baseline, `below` the ink under it). Shortest spans first.
 */
export function placeBrackets(
  spans: { k: number; xa: number; xb: number; span: number; width: number; height: number; below: number }[],
  base: number[],
): Placed[] {
  const order = [...spans].sort((p, q) => p.span - q.span || Math.min(p.xa, p.xb) - Math.min(q.xa, q.xb));
  const placed: Placed[] = [];
  for (const s of order) {
    const l0 = Math.min(s.xa, s.xb);
    const r0 = Math.max(s.xa, s.xb);
    const mid = (s.xa + s.xb) / 2;
    const left = Math.min(l0, mid - s.width / 2);
    const right = Math.max(r0, mid + s.width / 2);
    let under = base[s.k];
    for (const p of placed) if (left < p.right + SIG_PAD && p.left < right + SIG_PAD) under = Math.min(under, p.textTop);
    const line = under - SIG_GAP;
    const textAt = line - SIG_TEXT_GAP - Math.max(0, s.below);
    placed.push({ k: s.k, xa: s.xa, xb: s.xb, line, textAt, textTop: textAt - s.height, left, right });
  }
  return placed;
}

// ---- compiling ------------------------------------------------------------------------------

const TESTS: TestName[] = ['welch', 'student', 'paired', 'mannwhitney', 'wilcoxon'];
const ADJUSTS: Adjust[] = ['none', 'bonferroni', 'holm', 'bh'];
const ALTS: Alternative[] = ['two-sided', 'less', 'greater'];
/** Object types that are not data and are not measured (frame furniture). */
const NOT_MEASURED = new Set(['axes', 'legend', 'panelLabels', 'colorbar']);

export function compileSignificance(c: SigContext): ((v: Values, a: Record<string, [number, number]>, out: SigOut) => void) | null {
  const { o, f, path, err } = c;
  let bad = false;
  const fail = (p: string, m: string) => {
    bad = true;
    err(p, m);
  };
  if (!f.box || !f.xRange || !f.yRange) {
    fail(`${path}.frame`, '显著性标记要画在数据坐标系（frame({ box, x, y })）里，组在 x = 1, 2, … 处');
    return null;
  }
  if (f.xLog || f.xBreaks?.length) fail(`${path}.frame`, '显著性标记的 x 轴要是线性、不断开的（各组在 1, 2, … 处）');
  if (f.yBreaks?.length || f.pieces) fail(`${path}.frame`, '显著性标记不能画在断开的 y 轴上：括号的高度跨过断口就看不出来了');
  if (f.yReverse) fail(`${path}.frame`, '显著性标记的 y 轴要向上（不能 reverse）');
  const test = o.test ?? 'welch';
  if (!TESTS.includes(test)) fail(`${path}.test`, `test 写 ${TESTS.map((t) => `'${t}'`).join('、')}（这里是 ${JSON.stringify(test)}）`);
  const alternative = o.alternative ?? 'two-sided';
  if (!ALTS.includes(alternative)) fail(`${path}.alternative`, "alternative 写 'two-sided'（默认）、'less' 或 'greater'");
  const show = o.show ?? 'p';
  if (o.rotate !== undefined && o.rotate !== 90) fail(`${path}.rotate`, 'rotate 只能写 90（文字竖排，从下往上读）');
  const rotated = o.rotate === 90;
  if (show !== 'p' && show !== 'stars') fail(`${path}.show`, "show 写 'p'（默认，写出 P 值）或 'stars'（*、**、***、n.s.）");
  const table = c.tables[o.data];
  if (!table) fail(`${path}.data`, `没有名为 ${o.data} 的数据`);
  const vals = c.column(`${path}.column`, table, o.column);
  if (!vals) bad = true;

  // groups: as boxplot (every group of `by` listed, in order)
  let groups: { name: string; rows: number[] }[] = [];
  const byCol = o.by !== undefined ? table?.columns[o.by] : undefined;
  if (o.by === undefined) fail(`${path}.by`, '要写分组的文字列 by（和箱线图一样）');
  else if (table && !byCol) fail(`${path}.by`, `数据里没有 "${o.by}" 列`);
  else if (byCol && byCol.unit !== 'text') fail(`${path}.by`, `"${o.by}" 不是文字列：在 csv 的 columns 里把它写成 '${o.by}': 'text'`);
  else if (byCol) {
    const names = byCol.text!;
    const present = [...new Set(names)];
    const order = o.groups ?? [];
    if (!Array.isArray(o.groups) || !order.length) fail(`${path}.groups`, `要按顺序列出各组的名称（数据里有：${present.join('、')}）`);
    else {
      const missing = present.filter((g) => !order.includes(g));
      const absent = order.filter((g) => !present.includes(g));
      if (missing.length) fail(`${path}.groups`, `数据里还有组 ${missing.join('、')}，没有列在 groups 里：要和箱线图的 groups 一样列出每一组`);
      if (absent.length) fail(`${path}.groups`, `数据里没有组 ${absent.join('、')}`);
      if (new Set(order).size !== order.length) fail(`${path}.groups`, 'groups 里有重复的组名');
      groups = order.map((g) => ({ name: g, rows: names.flatMap((x, i) => (x === g ? [i] : [])) }));
    }
  }
  const atList = o.at === undefined ? groups.map((_, i) => () => i + 1) : (Array.isArray(o.at) ? o.at : []).map((e, i) => c.xValue(`${path}.at[${i}]`, e));
  if (o.at !== undefined && atList.length !== groups.length) fail(`${path}.at`, `有 ${groups.length} 组，at 要写 ${groups.length} 个位置`);
  if (atList.some((g) => !g)) bad = true;

  // pairs
  const pairs: [number, number][] = [];
  if (!Array.isArray(o.pairs) || !o.pairs.length) fail(`${path}.pairs`, "要写比较哪几对组，例如 pairs: [['ctrl', 'low'], ['ctrl', 'high']]");
  else
    o.pairs.forEach((pr, i) => {
      const p = `${path}.pairs[${i}]`;
      if (!Array.isArray(pr) || pr.length !== 2 || typeof pr[0] !== 'string' || typeof pr[1] !== 'string') return fail(p, "每一对写成两个组名，例如 ['ctrl', 'low']");
      const ia = groups.findIndex((g) => g.name === pr[0]);
      const ib = groups.findIndex((g) => g.name === pr[1]);
      if (groups.length && (ia < 0 || ib < 0)) return fail(p, `没有组 ${[pr[0], pr[1]].filter((g) => !groups.some((x) => x.name === g)).join('、')}（groups 里有：${groups.map((g) => g.name).join('、')}）`);
      if (ia === ib && ia >= 0) return fail(p, `${pr[0]} 和自己比较没有意义`);
      if (pairs.some(([a, b]) => (a === ia && b === ib) || (a === ib && b === ia))) return fail(p, `${pr[0]}–${pr[1]} 比较了两次`);
      pairs.push([ia, ib]);
    });
  const adjust = o.adjust ?? (pairs.length > 1 ? undefined : 'none');
  if (adjust === undefined) fail(`${path}.adjust`, `有 ${pairs.length} 对比较，要写多重比较校正：adjust: 'holm'（推荐）、'bonferroni'、'bh'（Benjamini–Hochberg，控制错误发现率）或 'none'（不校正，图注里要说明）`);
  else if (!ADJUSTS.includes(adjust)) fail(`${path}.adjust`, `adjust 写 ${ADJUSTS.map((t) => `'${t}'`).join('、')}（这里是 ${JSON.stringify(adjust)}）`);

  // P values computed elsewhere (a mixed model in R, a post-hoc test…): read from a table, with the method stated
  const given = o.p !== undefined;
  let givenP: number[] | null = null;
  if (given) {
    for (const k of ['test', 'paired', 'alternative'] as const)
      if (o[k] !== undefined) fail(`${path}.${k}`, `P 值从表里读（p），${k} 不适用：检验是在别处做的，在 method 里写明`);
    if (typeof o.method !== 'string' || !o.method.trim()) fail(`${path}.method`, "P 值是在别处算的，要写 method：用的检验和软件，例如 method: '线性混合模型（R lme4），Tukey 多重比较'（{sig:method} 会写出它）");
    const spec = o.p;
    const pt = spec && typeof spec === 'object' ? c.tables[spec.data] : undefined;
    if (!spec || typeof spec !== 'object' || !spec.data || !spec.a || !spec.b || !spec.p) fail(`${path}.p`, "p 写 { data: 'pv', a: 'group1', b: 'group2', p: 'p' }：P 值表、两列组名、一列 P 值");
    else if (!pt) fail(`${path}.p.data`, `没有名为 ${spec.data} 的数据`);
    else {
      const ca = pt.columns[spec.a];
      const cb = pt.columns[spec.b];
      const cp = pt.columns[spec.p];
      for (const [k, col] of [['a', ca], ['b', cb]] as const) {
        if (!col) fail(`${path}.p.${k}`, `P 值表里没有 "${spec[k]}" 列`);
        else if (col.unit !== 'text') fail(`${path}.p.${k}`, `"${spec[k]}" 要是文字列（组名）：在 csv 的 columns 里写成 '${spec[k]}': 'text'`);
      }
      if (!cp) fail(`${path}.p.p`, `P 值表里没有 "${spec.p}" 列`);
      else if (cp.unit === 'text') fail(`${path}.p.p`, `"${spec.p}" 要是数值列（不带单位，写成 '${spec.p}': ''）`);
      else if (cp.unit.trim() !== '' && cp.unit.trim() !== '1') fail(`${path}.p.p`, `P 值没有单位（"${spec.p}" 写成了 ${cp.unit}）`);
      if (ca?.text && cb?.text && cp && cp.unit !== 'text' && pairs.length) {
        const rows = ca.text.length;
        const used = new Set<number>();
        givenP = pairs.map(([ia, ib], i) => {
          const A = groups[ia]?.name;
          const B = groups[ib]?.name;
          const hit = [...Array(rows).keys()].filter((r) => (ca.text![r] === A && cb.text![r] === B) || (ca.text![r] === B && cb.text![r] === A));
          if (hit.length !== 1) {
            fail(`${path}.pairs[${i}]`, hit.length ? `P 值表里 ${A}–${B} 有 ${hit.length} 行（第 ${hit.map((r) => r + 1).join('、')} 行）` : `P 值表里没有 ${A}–${B} 这一对`);
            return NaN;
          }
          used.add(hit[0]);
          const pv = cp.values[hit[0]];
          if (!(pv >= 0 && pv <= 1)) fail(`${path}.p`, `P 值表第 ${hit[0] + 1} 行的 P 值 ${pv} 不在 0 到 1 之间`);
          return pv;
        });
        const extra = [...Array(rows).keys()].filter((r) => !used.has(r));
        if (extra.length)
          fail(`${path}.pairs`, `P 值表里还有 ${extra.slice(0, 4).map((r) => `${ca.text![r]}–${cb.text![r]}（第 ${r + 1} 行）`).join('、')}${extra.length > 4 ? ` 等 ${extra.length} 行` : ''} 没有列在 pairs 里：要画哪几对就列哪几对，不画的从表里拿掉并在图注说明`);
      }
    }
  } else if (o.method !== undefined) fail(`${path}.method`, 'method 只在 P 值从表里读（p）时写；检验在这里做时方法由它自己写出');

  // pairing of rows for paired tests
  let keyOf: ((row: number) => string) | null = null;
  if (o.paired !== undefined) {
    if (test !== 'paired' && test !== 'wilcoxon') fail(`${path}.paired`, "paired（配对的列）只用于 test: 'paired' 或 'wilcoxon'");
    const pc = table?.columns[o.paired];
    if (table && !pc) fail(`${path}.paired`, `数据里没有 "${o.paired}" 列`);
    else if (pc) keyOf = pc.unit === 'text' ? (r) => pc.text![r] : (r) => String(pc.values[r]);
  } else if ((test === 'paired' || test === 'wilcoxon') && !given) fail(`${path}.paired`, `${test === 'paired' ? '配对 t 检验' : 'Wilcoxon 符号秩检验'}要写 paired：把两组的行配成对的列（例如 paired: 'subject'），每个值在每组里恰好出现一次`);
  if (bad || !vals || adjust === undefined) return null;

  // ---- the tests (the data are constant: computed once, here) ----
  const results: TestResult[] = [];
  for (const [i, [ia, ib]] of pairs.entries()) {
    if (givenP) {
      results.push({ statistic: NaN, p: givenP[i] });
      continue;
    }
    const A = groups[ia];
    const B = groups[ib];
    let a = A.rows.map((r) => vals[r]);
    let b = B.rows.map((r) => vals[r]);
    const p = `${path}.pairs[${i}]`;
    if (keyOf) {
      const index = (g: typeof A) => {
        const m = new Map<string, number>();
        for (const r of g.rows) {
          const k = keyOf!(r);
          if (m.has(k)) throw new TestError(`组 ${g.name} 里 ${o.paired} = ${k} 出现了不止一次`);
          m.set(k, r);
        }
        return m;
      };
      try {
        const ma = index(A);
        const mb = index(B);
        const onlyA = [...ma.keys()].filter((k) => !mb.has(k));
        const onlyB = [...mb.keys()].filter((k) => !ma.has(k));
        if (onlyA.length || onlyB.length)
          throw new TestError(`${o.paired} 配不上对：${[...onlyA.map((k) => `${k} 只在 ${A.name}`), ...onlyB.map((k) => `${k} 只在 ${B.name}`)].slice(0, 5).join('、')}`);
        const keys = [...ma.keys()];
        a = keys.map((k) => vals[ma.get(k)!]);
        b = keys.map((k) => vals[mb.get(k)!]);
      } catch (e) {
        fail(p, e instanceof Error ? e.message : String(e));
        continue;
      }
    }
    try {
      results.push(runTest(test, a, b, alternative));
    } catch (e) {
      fail(p, `${A.name}–${B.name}：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (bad) return null;
  const adjusted = adjustP(results.map((r) => r.p), adjust);
  const labels = adjusted.map((p) => (show === 'stars' ? stars(p) : formatP(p)));
  const method = givenP
    ? (() => {
        const adj = pairs.length > 1 || adjust !== 'none' ? [`，${ADJUST_TEXT[adjust][0]}`, `, ${ADJUST_TEXT[adjust][1]}`] : ['', ''];
        // P values from elsewhere: the method as written; an adjustment made here is said after it
        return adjust === 'none' ? { zh: o.method!.trim(), en: o.method!.trim() } : { zh: o.method!.trim() + adj[0], en: o.method!.trim() + adj[1] };
      })()
    : methodText(test, alternative, adjust, pairs.length, results);
  // English by default, as figures are; method_zh for a figure in Chinese
  const placeholders: Record<string, string> = { method: method.en, method_en: method.en, method_zh: method.zh };
  adjusted.forEach((p, i) => {
    placeholders[`p${i + 1}`] = formatP(p);
    placeholders[`stars${i + 1}`] = stars(p);
  });
  c.registry.set(c.id, placeholders);
  c.texts.push(...Object.values(placeholders), ...labels, 'P=<0.123456789n.s.*');

  // ---- measured objects: data objects of this frame listed before this one ----
  const ids = Object.keys(c.asset.objects ?? {});
  const mine = ids.indexOf(c.id);
  let measured: string[];
  if (o.above !== undefined) {
    measured = [];
    if (!Array.isArray(o.above)) fail(`${path}.above`, "above 写要放在其上方的对象名，例如 above: ['box', 'dots']");
    else
      for (const m of o.above) {
        const obj = c.asset.objects?.[m];
        if (!obj) fail(`${path}.above`, `没有对象 ${m}`);
        else if (m === c.id) fail(`${path}.above`, '不能写自己');
        else measured.push(m);
      }
  } else {
    measured = ids.slice(0, Math.max(0, mine)).filter((k) => {
      const obj = c.asset.objects[k] as DiagramObject;
      return obj && (obj.frame ?? 'page') === (o.frame ?? 'page') && !obj.aux && !NOT_MEASURED.has(obj.type);
    });
  }
  if (bad) return null;
  c.deps.push(...measured);
  const measuredSet = new Set(measured);
  const ts: TextStyle = { size: o.size, weight: o.weight, family: o.family, color: o.color };
  const B = f.box;
  const [ylo, yhi] = f.yRange;
  const H = B.y1 - B.y0;
  const yLog = !!f.yLog;
  const toFrac = (v: number, lo: number, hi: number) => (yLog ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo));
  const fromFrac = (t: number, lo: number, hi: number) => (yLog ? lo * Math.pow(hi / lo, t) : lo + t * (hi - lo));
  const tableUnit = table!.columns[o.column].unit;

  return (v, _a, out) => {
    const pos = atList.map((g) => g!(v));
    const pageX = pos.map((x) => f.toPage([x, ylo])[0]);
    for (const [i, x] of pos.entries()) {
      if (!(x >= f.xRange![0] && x <= f.xRange![1])) throw new Error(`${path}：组 ${groups[i].name} 的位置 x = ${x} 在坐标范围外`);
    }
    // half a group slot: half the smallest distance between group positions (page mm)
    const sortedX = [...pageX].sort((p, q) => p - q);
    let slot = Infinity;
    for (let i = 1; i < sortedX.length; i++) slot = Math.min(slot, sortedX[i] - sortedX[i - 1]);
    const half = Number.isFinite(slot) ? slot / 2 : (B.x1 - B.x0) / 2;

    // what is drawn: measured objects' paths (plus half their line width) and texts, and the tested values
    const ink: Ink = { segs: [], boxes: [] };
    const drawn = c.drawn();
    if (drawn) {
      for (const it of drawn.items) {
        if (!measuredSet.has(it.id) || it.aux || !it.d || it.text || it.body || it.image) continue;
        const m = it.transform ? /^translate\((-?[\d.e+-]+) (-?[\d.e+-]+)\)$/.exec(it.transform) : null;
        if (it.transform && !m) continue; // glyphs: measured from their text boxes below
        const pad = it.stroke && it.stroke !== 'none' ? (it.width ?? 0) / 2 : 0;
        inkOf(it.d, m ? Number(m[1]) : 0, m ? Number(m[2]) : 0, pad, ink);
      }
      for (const t of drawn.texts) if (measuredSet.has(t.id)) ink.boxes.push(t.box);
    }
    groups.forEach((g, gi) => {
      for (const r of g.rows) {
        const y = f.toPage([pos[gi], vals[r]])[1];
        ink.segs.push([pageX[gi], y, pageX[gi], y, 0]);
      }
    });

    const spans = pairs.map(([ia, ib], k) => {
      const box = c.measureText(labels[k], v, ts);
      // turned to read upwards: as wide as a line is tall, as tall as the text is long
      return rotated
        ? { k, xa: pageX[ia], xb: pageX[ib], span: Math.abs(pageX[ib] - pageX[ia]), width: box.y1 - box.y0, height: box.x1 - box.x0, below: 0 }
        : { k, xa: pageX[ia], xb: pageX[ib], span: Math.abs(pageX[ib] - pageX[ia]), width: box.x1 - box.x0, height: -box.y0, below: box.y1 };
    });
    const base = spans.map((s) => topIn(ink, Math.min(s.xa, s.xb) - half, Math.max(s.xa, s.xb) + half));
    // nothing under a bracket (no data there): it rests on the bottom of the box
    const bases = base.map((b) => (Number.isFinite(b) ? b : B.y1));
    const placed = placeBrackets(spans, bases);
    for (const p of placed) {
      const s = spans.find((x) => x.k === p.k)!;
      const mid = (p.xa + p.xb) / 2;
      if (mid - s.width / 2 < B.x0 + SIG_INSET || mid + s.width / 2 > B.x1 - SIG_INSET) {
        throw new Error(`${path}：${groups[pairs[p.k][0]].name}–${groups[pairs[p.k][1]].name} 的文字“${labels[p.k]}”比坐标框还宽，超出了左右边框；请减小字号或加宽坐标框`);
      }
    }
    const top = Math.min(...placed.map((p) => p.textTop));
    if (top < B.y0 + SIG_INSET) {
      // what upper y limit would make room: the same placement with the range changed. Under each bracket
      // the highest tested value moves with the scale; what is drawn above it (marker radius, caps, text)
      // keeps its size in mm (exact for markers; on the safe side for things placed in data units)
      const dataTop = spans.map((s) => {
        const [i0, i1] = [Math.min(s.xa, s.xb) - half, Math.max(s.xa, s.xb) + half];
        let m = -Infinity;
        groups.forEach((g, gi) => {
          if (pageX[gi] >= i0 && pageX[gi] <= i1) for (const r of g.rows) m = Math.max(m, vals[r]);
        });
        return m;
      });
      const extra = bases.map((b, k) => Math.max(0, B.y1 - toFrac(dataTop[k], ylo, yhi) * H - b));
      const fits = (hi: number, slack: number) => {
        const nb = dataTop.map((d, k) => B.y1 - toFrac(d, ylo, hi) * H - extra[k]);
        const pl = placeBrackets(spans, nb);
        return Math.min(...pl.map((p) => p.textTop)) >= B.y0 + SIG_INSET + slack;
      };
      let lo = yhi;
      let hi = yLog ? yhi * 2 : yhi + (yhi - ylo);
      let k = 0;
      while (!fits(hi, 0) && k++ < 40) hi = yLog ? hi * hi / ylo : hi + 2 * (hi - ylo);
      const need = Math.ceil(((-top + B.y0 + SIG_INSET) * 100)) / 100;
      if (!fits(hi, 0)) throw new Error(`${path}：括号和文字共高出坐标框 ${need} mm，坐标框太矮，提高 y 的上限也放不下：请加高坐标框或减少比较的对数`);
      for (let i = 0; i < 60; i++) {
        const mid = yLog ? Math.sqrt(lo * hi) : (lo + hi) / 2;
        if (fits(mid, 0)) hi = mid;
        else lo = mid;
      }
      // in the column's unit, rounded up to two significant digits
      const mul = toSI(1, parseUnit(tableUnit)); // SI per shown unit
      const shown = hi / mul;
      const step = Math.pow(10, Math.floor(Math.log10(Math.abs(shown))) - 1);
      if (!(step > 0)) throw new Error(`${path}：显著性括号放不下，请提高 y 的上限`);
      let nice = Math.ceil(shown / step - 1e-9) * step;
      while (!fits(nice * mul, 1e-6)) nice += step;
      const text = String(Number(nice.toPrecision(12)));
      const frameName = o.frame ?? 'page';
      throw new Error(`${path}：显著性括号放不下（最高处超出坐标框 ${need} mm），需要把 y 的上限提高到 ${text}${tableUnit ? ` ${tableUnit}` : ''}（frames.${frameName}.y.range）`);
    }

    const lines: string[] = [];
    for (const p of placed) {
      const tick = p.line + SIG_TICK;
      const pts: [number, number][] = [[p.xa, tick], [p.xa, p.line], [p.xb, p.line], [p.xb, tick]];
      lines.push(polyline(pts));
      out.extend(pts, (c.st.width ?? 0) / 2);
      const mid = (p.xa + p.xb) / 2;
      if (rotated) c.drawText(labels[p.k], v, [mid, p.textAt], ts, out, { anchor: 'start', baseline: 'middle', rotate: -90 });
      else c.drawText(labels[p.k], v, [mid, p.textAt], ts, out, { anchor: 'middle', baseline: 'bottom' });
      out.anchor(`p${p.k + 1}`, [mid, p.line]);
    }
    out.item({ ...c.st, d: lines.join(''), fill: 'none' });
    out.anchor('top', [(B.x0 + B.x1) / 2, top]);
  };
}

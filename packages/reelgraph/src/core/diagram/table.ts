/**
 * Tables (`table` objects): a small table of text templates set inside a figure (J–V parameters, fit
 * parameters, summary statistics), in the journal style: no vertical lines, horizontal rules above the
 * table, below the header and below the last row.
 *
 * Every cell is a text template ({Jsc in mA/cm^2:.2f}, {k:ci}, {sig:p1}): values come from the model. In a
 * column aligned on the decimal point (a numeric column) the digits must come from placeholders; a digit
 * typed outside braces is an error.
 *
 * Layout (page mm, y down). All sizes are measured from the text as drawn (the same shaping as drawText):
 * - a cell's width w is its advance width; its ink reaches `up` above and `down` below its baseline
 *   (drawText's box at baseline 0, which covers the line metrics and the glyph outlines);
 * - every row (header included) has the same height H = padY + UP + DOWN + padY, UP and DOWN the largest
 *   `up` and `down` of all cells; row i (0 = header when there is one) spans [top + i H, top + (i + 1) H]
 *   and its baseline is at top + i H + padY + UP;
 * - column j has a content width W_j and spans W_j + 2 padX; columns follow each other with no gap (the
 *   padding is the gap), the swatch column (if any) first;
 * - alignment inside the content width: left at its left edge, right at its right edge, center centred.
 *   decimal: each numeric cell is split at its decimal point (the first '.' followed by a digit; a whole
 *   number at the end of its first run of digits); L = largest width before the split, R = largest width
 *   after it, N = L + R; the block of numbers is centred in W_j (W_j = max(N, widest other cell)) and every
 *   point sits at the same x: left + (W_j − N) / 2 + L. A cell with no digit at all is centred;
 * - header cells: the column's alignment, decimal columns centred (`headerAlign` changes it);
 * - rules: centred on the row edges (top edge, header/body edge, bottom edge), across the whole width; the
 *   vertical padding must exceed half the rule width so no rule touches text;
 * - column groups (`groups`): a row above the header, each group's text centred over the columns it spans,
 *   with a rule under it (booktabs' \cmidrule) from its first column's content to its last's (the padding
 *   left out at both ends, so two adjacent groups' rules do not join). A group wider than its columns widens
 *   them, the extra shared equally. The top rule goes above the group row, the header rule under the header;
 * - the box (all rows, all columns) is placed with `anchor` (start | middle | end: left, centre, right)
 *   and `baseline` (top | middle | bottom) at `at`.
 */
import type { Box, Item } from './build';
import type { Point } from './types';

type Values = Record<string, number>;

export type TableAlign = 'left' | 'center' | 'right' | 'decimal';
const ALIGNS: TableAlign[] = ['left', 'center', 'right', 'decimal'];

/** The fields of a `table` object (the lead adds `| (Base & TableSpec)` to DiagramObject). */
export interface TableSpec {
  type: 'table';
  /** Where the table's box goes (with `anchor` and `baseline`): [x, y] in the frame, or an anchor. */
  at: Point;
  /** Which point of the box sits at `at`: 'start' (left edge, default), 'middle', 'end' (right edge). */
  anchor?: 'start' | 'middle' | 'end';
  /** 'top' (top edge, default), 'middle', 'bottom' (bottom edge). */
  baseline?: 'top' | 'middle' | 'bottom';
  /** The header row: one template per column (may be empty strings, e.g. above the row names). */
  header?: string[];
  /**
   * Column groups above the header: a heading spanning columns `columns` [first, last] (1-based, inclusive),
   * with a short rule under it, e.g. { text: 'Device A', columns: [2, 3] }. Needs `header`.
   */
  groups?: { text: string; columns: [number, number] }[];
  /** Body rows: each one template per column. */
  rows: string[][];
  /** Per column (or one for all). Default: the first column 'left', the others 'decimal'. */
  align?: TableAlign | TableAlign[];
  /** Header alignment per column (or one for all). Default: the column's, 'center' for decimal columns. */
  headerAlign?: Exclude<TableAlign, 'decimal'> | Exclude<TableAlign, 'decimal'>[];
  /** Cell padding in mm: one number (both) or [horizontal, vertical]. Default [1, 0.4]. */
  padding?: number | readonly [number, number];
  /** Horizontal rules (no vertical lines): true (default: top, below the header if any, bottom), false, or each. */
  rules?: boolean | { top?: boolean; header?: boolean; bottom?: boolean };
  /** Empty body cells: 'error' (default: write '—' or 'n/a' for a missing value) or 'blank' (left empty). */
  empty?: 'error' | 'blank';
  /** A sample (line, marker, filled box) of another object at the start of each body row, as legends draw them; null for none. */
  swatches?: (string | null)[];
  /** Width of the swatch samples, mm (default 6, as legends). */
  swatchWidth?: number;
  /** Text: size in pt (default: the figure's text size), weight, family, colour. */
  size?: number;
  weight?: number;
  headerWeight?: number;
  family?: 'sans' | 'mono' | 'serif' | 'carlito' | 'sourcesans';
  color?: string;
}

/** Default padding, mm: [horizontal, vertical]. */
export const TABLE_PAD: readonly [number, number] = [1, 0.4];
/** Default swatch width, mm (legends use 6 mm). */
export const TABLE_SWATCH = 6;

/** What a table writes to the scene. */
export interface TableOut {
  item(i: Omit<Item, 'id'>): void;
  anchor(name: string, p: [number, number]): void;
  extend(points: (readonly [number, number])[], pad?: number): void;
  box(b: Box): void;
}

/** Text style passed to drawText (never anchor/baseline: the table places every cell itself). */
export interface TableTextStyle {
  size?: number;
  weight?: number;
  family?: 'sans' | 'mono' | 'serif' | 'carlito' | 'sourcesans';
  color?: string;
}

export interface TableContext {
  id: string;
  path: string;
  o: TableSpec;
  /** The point `at` on the page (from build.ts's point()); null if it did not compile (error already reported). */
  at: ((v: Values, a: Record<string, [number, number]>) => [number, number]) | null;
  /** Style of the rules (strokeStyle(o)): stroke, width (mm), dash, opacity. */
  st: Partial<Item>;
  err(path: string, message: string): void;
  /** Checks a template (placeholders exist, $ and <i> paired) and notes its characters for loading; null if not a string. */
  textOf(path: string, template: string | undefined): string | null;
  /** The plain text a template (without $…$) reads as with these values. */
  fill(template: string, v: Values): string;
  /** Draws one line of a template with drawText; returns its box. */
  drawText(template: string, v: Values, at: [number, number], ts: TableTextStyle, out: TableOut, defaults: { anchor: 'start'; baseline: 'baseline' }): Box;
  /** drawText's box of a template at [0, 0], anchor 'start', baseline 'baseline' (nothing drawn). */
  measureText(template: string, v: Values, ts: TableTextStyle): Box;
  /** The object a swatch names: undefined if there is none. */
  target(name: string): { aux?: boolean } | undefined;
  /** Draws an object's legend sample inside `box` (page mm), centred vertically on it. Absent: swatches are refused. */
  sample?(of: string, box: Box, out: TableOut): void;
}

/** Placeholders and literal braces removed, and italic tags: what a template writes itself. */
const literalPart = (t: string) => t.replace(/\{\{|\}\}|\{[^{}]*\}/g, '').replace(/<\/?[ibu]>|<color [^<>]+>|<\/color>|<mark [^<>]+>|<\/mark>/g, '');
/** A filled text as a template that draws exactly it. */
const escape = (s: string) => s.replace(/[{}]/g, (c) => c + c);

/**
 * Where a numeric cell splits (index into the filled text, tags included): its first '.' followed by a
 * digit, else the end of its first run of digits; null without a digit.
 */
export function decimalSplit(s: string): number | null {
  const point = /\.(?=\d)/.exec(s);
  if (point) return point.index;
  const run = /\d+/.exec(s);
  return run ? run.index + run[0].length : null;
}

/**
 * The advance width of s before index k, measured on the text as shaped: width(prefix + next character)
 * − width(next character), so a kerning pair between the last character before k and the next one counts,
 * as it does in the whole line. Italic tags are kept balanced.
 */
export function widthBefore(s: string, k: number, width: (t: string) => number): number {
  if (k >= s.length) return width(s);
  const prefix = s.slice(0, k);
  // tags between k and the next character drawn
  let j = k;
  let between = '';
  for (;;) {
    const m = /^(<\/?[ibu]>|<color [^<>]+>|<\/color>|<mark [^<>]+>|<\/mark>)/.exec(s.slice(j));
    if (!m) break;
    between += m[0];
    j += m[0].length;
  }
  if (j >= s.length) return width(s);
  const next = String.fromCodePoint(s.codePointAt(j)!);
  const tags = (prefix + between).match(/<\/?i>/g) ?? [];
  const italic = tags.length > 0 && tags[tags.length - 1] === '<i>';
  const both = width(prefix + between + next + (italic ? '</i>' : ''));
  const alone = width(italic ? `<i>${next}</i>` : next);
  return both - alone;
}

export function compileTable(c: TableContext): ((v: Values, a: Record<string, [number, number]>, out: TableOut) => void) | null {
  const { o, path } = c;
  let bad = false;
  const fail = (p: string, m: string) => {
    bad = true;
    c.err(p, m);
  };

  // ---- shape of the table ----
  const header = o.header;
  if (header !== undefined && (!Array.isArray(header) || !header.length)) fail(`${path}.header`, "header 写成每列一个标题的数组，例如 header: ['', 'Jsc (mA cm⁻²)', 'FF (%)']");
  if (!Array.isArray(o.rows) || !o.rows.length) {
    fail(`${path}.rows`, "rows 至少要有一行，每行每列一个文字模板，例如 rows: [['One step', '{JscOne:.2f}']]");
    return null;
  }
  const ncols = Array.isArray(header) && header.length ? header.length : Array.isArray(o.rows[0]) ? o.rows[0].length : 0;
  if (!ncols) {
    fail(`${path}.rows[0]`, '每一行要写成数组，至少一列');
    return null;
  }
  o.rows.forEach((r, i) => {
    if (!Array.isArray(r)) fail(`${path}.rows[${i}]`, '每一行要写成数组（每列一个文字模板）');
    else if (r.length !== ncols)
      fail(`${path}.rows[${i}]`, `第 ${i + 1} 行有 ${r.length} 列，${Array.isArray(header) ? '表头' : '第 1 行'}有 ${ncols} 列：每一行的列数要相同（缺的值写 '—' 或 'n/a'，不要省略）`);
  });
  if (bad) return null;

  // ---- options ----
  const empty = o.empty ?? 'error';
  if (empty !== 'error' && empty !== 'blank') fail(`${path}.empty`, `empty 写 'error'（默认：空格子报错）或 'blank'（允许留空）（这里是 ${JSON.stringify(empty)}）`);
  const alignList = (key: 'align' | 'headerAlign', spec: unknown, allowed: readonly string[], fallback: (j: number) => TableAlign): TableAlign[] => {
    if (spec === undefined) return [...Array(ncols).keys()].map(fallback);
    const list = Array.isArray(spec) ? spec : Array(ncols).fill(spec);
    if (Array.isArray(spec) && spec.length !== ncols) fail(`${path}.${key}`, `表有 ${ncols} 列，${key} 要写 ${ncols} 个（或只写一个，用于所有列）`);
    list.forEach((a, j) => {
      if (!allowed.includes(a as string))
        fail(`${path}.${key}${Array.isArray(spec) ? `[${j}]` : ''}`, `对齐方式写 ${allowed.map((x) => `'${x}'`).join('、')}（这里是 ${JSON.stringify(a)}）${key === 'headerAlign' && a === 'decimal' ? '：表头没有小数点，小数点对齐只用于数值列' : ''}`);
    });
    return list as TableAlign[];
  };
  const align = alignList('align', o.align, ALIGNS, (j) => (j === 0 ? 'left' : 'decimal'));
  const headerAlign = alignList('headerAlign', o.headerAlign, ['left', 'center', 'right'], (j) => (align[j] === 'decimal' ? 'center' : align[j] ?? 'left'));

  // ---- column groups ----
  const groups: { text: string; from: number; to: number }[] = [];
  if (o.groups !== undefined) {
    if (!Array.isArray(o.groups) || !o.groups.length) fail(`${path}.groups`, "groups 写成数组，例如 groups: [{ text: 'Device A', columns: [2, 3] }]");
    else if (header === undefined) fail(`${path}.groups`, '列分组写在表头（header）上方：先写 header');
    else
      o.groups.forEach((g, k) => {
        const p = `${path}.groups[${k}]`;
        const cols = (g as { columns?: unknown })?.columns;
        if (typeof g !== 'object' || g === null || typeof g.text !== 'string' || !g.text.trim()) return fail(p, "每一组写 { text: '组名', columns: [第一列, 最后一列] }");
        if (!Array.isArray(cols) || cols.length !== 2 || !cols.every((x) => Number.isInteger(x)) || cols[0] < 1 || cols[1] < cols[0] || cols[1] > ncols)
          return fail(`${p}.columns`, `columns 写 [第一列, 最后一列]（从 1 数，含两端，1 到 ${ncols}）（这里是 ${JSON.stringify(cols)}）`);
        const clash = groups.find((h) => !(cols[1] - 1 < h.from || cols[0] - 1 > h.to));
        if (clash) return fail(`${p}.columns`, `和“${clash.text}”（第 ${clash.from + 1}–${clash.to + 1} 列）重叠：一列只能属于一个组`);
        const t = c.textOf(`${p}.text`, g.text);
        if (t === null) bad = true;
        groups.push({ text: g.text, from: cols[0] - 1, to: cols[1] - 1 });
      });
  }

  let padX = TABLE_PAD[0];
  let padY = TABLE_PAD[1];
  if (o.padding !== undefined) {
    const p = o.padding;
    const pair = typeof p === 'number' ? [p, p] : Array.isArray(p) && p.length === 2 ? p : null;
    if (!pair || !pair.every((x) => typeof x === 'number' && Number.isFinite(x))) fail(`${path}.padding`, 'padding 写一个数或 [左右, 上下]，单位 mm，例如 padding: [1, 0.4]');
    else [padX, padY] = pair as [number, number];
  }
  if (!(padX > 0)) fail(`${path}.padding`, `左右留白要大于 0 mm（这里是 ${padX}）：否则相邻两列的文字会挨在一起`);
  if (!(padY >= 0)) fail(`${path}.padding`, `上下留白不能为负（这里是 ${padY}）`);

  let rules = { top: true, header: header !== undefined, bottom: true };
  if (o.rules === false) rules = { top: false, header: false, bottom: false };
  else if (o.rules !== undefined && o.rules !== true) {
    if (typeof o.rules !== 'object' || o.rules === null || Object.keys(o.rules).some((k) => !['top', 'header', 'bottom'].includes(k)) || Object.values(o.rules).some((x) => typeof x !== 'boolean'))
      fail(`${path}.rules`, 'rules 写 true（默认：顶线、表头下的线、底线）、false（不画）或 { top, header, bottom }（各写 true/false）；表格不画竖线');
    else rules = { top: o.rules.top ?? true, header: o.rules.header ?? header !== undefined, bottom: o.rules.bottom ?? true };
    if (rules.header && header === undefined) fail(`${path}.rules.header`, '没有表头（header），不能画表头下的线');
  }
  const ruleW = c.st.width ?? 0;
  if ((rules.top || rules.header || rules.bottom) && !(padY > ruleW / 2))
    fail(`${path}.padding`, `上下留白 ${padY} mm 要大于横线宽度的一半（${Number((ruleW / 2).toPrecision(4))} mm），否则横线会压到文字`);

  if (o.anchor !== undefined && !['start', 'middle', 'end'].includes(o.anchor)) fail(`${path}.anchor`, `anchor 写 'start'（表格左边，默认）、'middle' 或 'end'（右边）（这里是 ${JSON.stringify(o.anchor)}）`);
  if (o.baseline !== undefined && !['top', 'middle', 'bottom'].includes(o.baseline)) fail(`${path}.baseline`, `baseline 写 'top'（表格上边，默认）、'middle' 或 'bottom'（下边）（这里是 ${JSON.stringify(o.baseline)}）`);

  // ---- swatches ----
  const swatches = o.swatches;
  let swW = 0;
  if (swatches !== undefined) {
    if (!Array.isArray(swatches) || swatches.length !== o.rows.length) fail(`${path}.swatches`, `swatches 要和 rows 一样有 ${o.rows.length} 项（对象名，或 null 表示这一行不画）`);
    else {
      if (!c.sample) fail(`${path}.swatches`, '这里画不了色块（swatches）');
      swatches.forEach((s, i) => {
        if (s === null) return;
        const p = `${path}.swatches[${i}]`;
        if (typeof s !== 'string') return fail(p, '写对象名或 null');
        if (s === c.id) return fail(p, '不能写表格自己');
        const t = c.target(s);
        if (!t) fail(p, `没有对象 ${s}，色块要对应一个画出来的对象`);
        else if (t.aux) fail(p, `${s} 是辅助对象，导出时不画，不能做色块`);
      });
    }
    swW = o.swatchWidth ?? TABLE_SWATCH;
    if (!(typeof swW === 'number' && swW > 0 && Number.isFinite(swW))) fail(`${path}.swatchWidth`, `swatchWidth 是色块的宽度（mm），要大于 0（这里是 ${JSON.stringify(o.swatchWidth)}）`);
  } else if (o.swatchWidth !== undefined) fail(`${path}.swatchWidth`, 'swatchWidth 只和 swatches 一起写');

  // ---- cells ----
  const head: string[] | null = Array.isArray(header)
    ? header.map((t, j) => {
        const p = `${path}.header[${j}]`;
        if (typeof t !== 'string') {
          fail(p, '表头的每一格写成文字（可以是空字符串）');
          return '';
        }
        if (t.includes('\n')) {
          fail(p, '表格的一格只能写一行（\\n 不能换行）：要两行就拆成两行 rows，或缩短文字；多行说明放到表格外的 label');
          return '';
        }
        return t === '' ? '' : (c.textOf(p, t) ?? '');
      })
    : null;
  const body: string[][] = o.rows.map((r, i) =>
    r.map((t, j) => {
      const p = `${path}.rows[${i}][${j}]`;
      if (typeof t !== 'string') {
        fail(p, `每一格写成文字模板（数值写成占位符，例如 '{x:.2f}'）（这里是 ${JSON.stringify(t)}）`);
        return '';
      }
      if (t.includes('\n')) {
        fail(p, '表格的一格只能写一行（\\n 不能换行）：要两行就拆成两行 rows，或缩短文字；多行说明放到表格外的 label');
        bad = true;
        return '';
      }
      if (t.trim() === '') {
        if (empty === 'error') fail(p, `第 ${i + 1} 行第 ${j + 1} 列是空的：缺的值写 '—' 或 'n/a'；确实要留空就写 empty: 'blank'`);
        return '';
      }
      if (align[j] === 'decimal') {
        if (t.includes('$')) fail(p, '小数点对齐的列里不能写公式 $…$（小数点要在正文里才能对齐）：公式放在表头或别的列，或这一列改用 align: \'center\'');
        else if (/[0-9]/.test(literalPart(t)))
          fail(p, `“${t}”里直接写了数字：小数点对齐的是数值列，数值要用占位符从模型里取（例如 {Jsc in mA/cm^2:.2f}），不要手写`);
      }
      const ok = c.textOf(p, t);
      if (ok === null) bad = true;
      return t;
    }),
  );
  if (bad || !c.at) return null;
  const at = c.at;

  const ts: TableTextStyle = { size: o.size, weight: o.weight, family: o.family, color: o.color };
  const hs: TableTextStyle = { ...ts, weight: o.headerWeight ?? o.weight };
  const hasSw = swatches !== undefined;
  const lead = hasSw ? 1 : 0; // index of the first text column among all columns

  return (v, a, out) => {
    const L = layoutTable(c, v, a, { at, head, body, align, headerAlign, padX, padY, swW, hasSw, rules, ts, hs, groups });
    const { x0, y0, width, height } = L.box;
    // text
    const rowsAll: { cells: string[]; style: TableTextStyle; header: boolean }[] = [
      ...(head ? [{ cells: head, style: hs, header: true }] : []),
      ...body.map((cells) => ({ cells, style: ts, header: false })),
    ];
    // the group row (row 0 when there is one): texts and their rules
    const g0 = groups.length ? 1 : 0;
    groups.forEach((g, k) => {
      c.drawText(g.text, v, [L.groupX[k], L.baselines[0]], hs, out, { anchor: 'start', baseline: 'baseline' });
      const ya = y0 + L.rowHeight;
      const xa = L.colX[g.from + lead] + padX;
      const xb = L.colX[g.to + lead] + padX + L.colW[g.to + lead];
      out.item({ ...c.st, d: `M${num(xa)} ${num(ya)}H${num(xb)}`, fill: 'none' });
      out.extend([[xa, ya], [xb, ya]], ruleW / 2);
      out.anchor(`g${k + 1}`, [(xa + xb) / 2, y0 + L.rowHeight / 2]);
    });
    rowsAll.forEach((row, ri0) => {
      const ri = ri0 + g0;
      const base = L.baselines[ri];
      row.cells.forEach((t, j) => {
        if (t === '') return;
        c.drawText(t, v, [L.cellX[ri0][j], base], row.style, out, { anchor: 'start', baseline: 'baseline' });
      });
    });
    // swatches: the column's content area of the row, inside the vertical padding
    if (hasSw)
      swatches!.forEach((s, i) => {
        if (s === null) return;
        const ri = i + (head ? 1 : 0) + g0;
        const top = y0 + ri * L.rowHeight;
        c.sample!(s, { x0: L.colX[0] + padX, x1: L.colX[0] + padX + swW, y0: top + padY, y1: top + L.rowHeight - padY }, out);
      });
    // rules
    if (L.rules.length) {
      const d = L.rules.map((y) => `M${num(x0)} ${num(y)}H${num(x0 + width)}`).join('');
      out.item({ ...c.st, d, fill: 'none' });
      for (const y of L.rules) out.extend([[x0, y], [x0 + width, y]], ruleW / 2);
    }
    const box = { x0, y0, x1: x0 + width, y1: y0 + height };
    out.box(box);
    const xm = x0 + width / 2;
    const ym = y0 + height / 2;
    out.anchor('topLeft', [x0, y0]);
    out.anchor('top', [xm, y0]);
    out.anchor('topRight', [box.x1, y0]);
    out.anchor('left', [x0, ym]);
    out.anchor('center', [xm, ym]);
    out.anchor('right', [box.x1, ym]);
    out.anchor('bottomLeft', [x0, box.y1]);
    out.anchor('bottom', [xm, box.y1]);
    out.anchor('bottomRight', [box.x1, box.y1]);
    // cells: centre of each (header h1, h2, …; body r1c1, r1c2, …; text columns only)
    rowsAll.forEach((row, ri) => {
      const cy = y0 + (ri + g0 + 0.5) * L.rowHeight;
      row.cells.forEach((_, j) => {
        const cx = L.colX[j + lead] + padX + L.colW[j + lead] / 2;
        out.anchor(row.header ? `h${j + 1}` : `r${ri + 1 - (head ? 1 : 0)}c${j + 1}`, [cx, cy]);
      });
    });
  };
}

/** SVG number: 4 decimals (0.1 µm), as svgpath.n. */
function num(x: number): string {
  const r = Math.round(x * 1e4) / 1e4;
  return Object.is(r, -0) || r === 0 ? '0' : String(r);
}

interface LayoutInput {
  at: (v: Values, a: Record<string, [number, number]>) => [number, number];
  head: string[] | null;
  body: string[][];
  align: TableAlign[];
  headerAlign: TableAlign[];
  padX: number;
  padY: number;
  swW: number;
  hasSw: boolean;
  rules: { top: boolean; header: boolean; bottom: boolean };
  ts: TableTextStyle;
  hs: TableTextStyle;
  groups: { text: string; from: number; to: number }[];
}

/** Positions of everything (see the file comment). */
function layoutTable(c: TableContext, v: Values, a: Record<string, [number, number]>, I: LayoutInput) {
  const { head, body, align, headerAlign, padX, padY } = I;
  const ncols = align.length;
  const measure = (t: string, style: TableTextStyle) => c.measureText(t, v, style);
  let up = 0;
  let down = 0;
  const note = (b: Box) => {
    up = Math.max(up, -b.y0);
    down = Math.max(down, b.y1);
  };
  // widths of every cell; decimal cells: width before the split
  const headW = head?.map((t) => {
    if (t === '') return 0;
    const b = measure(t, I.hs);
    note(b);
    return b.x1 - b.x0;
  });
  const cells = body.map((row) =>
    row.map((t, j) => {
      if (t === '') return { w: 0, before: null as number | null };
      const b = measure(t, I.ts);
      note(b);
      const w = b.x1 - b.x0;
      if (align[j] !== 'decimal') return { w, before: null };
      const s = c.fill(t, v);
      const k = decimalSplit(s);
      if (k === null) return { w, before: null };
      const before = widthBefore(s, k, (x) => {
        const m = measure(escape(x), I.ts);
        return m.x1 - m.x0;
      });
      return { w, before };
    }),
  );
  // content width of each text column, and for decimal columns L, R
  const colW: number[] = [];
  const dec: { L: number; R: number }[] = [];
  for (let j = 0; j < ncols; j++) {
    let wMax = head ? headW![j] : 0;
    let L = 0;
    let R = 0;
    let numeric = false;
    for (const row of cells) {
      const cell = row[j];
      if (cell.before !== null) {
        numeric = true;
        L = Math.max(L, cell.before);
        R = Math.max(R, cell.w - cell.before);
      } else wMax = Math.max(wMax, cell.w);
    }
    dec.push({ L, R });
    colW.push(numeric ? Math.max(L + R, wMax) : wMax);
  }
  // groups wider than their columns (padding between them included) widen them, equally
  const groupW = I.groups.map((g) => {
    const b = measure(g.text, I.hs);
    note(b);
    const w = b.x1 - b.x0;
    const span = colW.slice(g.from, g.to + 1).reduce((s, x) => s + x, 0) + 2 * padX * (g.to - g.from);
    if (w > span) for (let j = g.from; j <= g.to; j++) colW[j] += (w - span) / (g.to - g.from + 1);
    return w;
  });
  const allW = I.hasSw ? [I.swW, ...colW] : colW;
  const width = allW.reduce((s, w) => s + w + 2 * padX, 0);
  const rowHeight = padY + up + down + padY;
  const nrows = body.length + (head ? 1 : 0) + (I.groups.length ? 1 : 0);
  const height = nrows * rowHeight;
  const [ax, ay] = I.at(v, a);
  const anchor = c.o.anchor ?? 'start';
  const baseline = c.o.baseline ?? 'top';
  const x0 = ax - (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0);
  const y0 = ay - (baseline === 'middle' ? height / 2 : baseline === 'bottom' ? height : 0);
  const colX: number[] = [];
  let x = x0;
  for (const w of allW) {
    colX.push(x);
    x += w + 2 * padX;
  }
  const lead = I.hasSw ? 1 : 0;
  const baselines = [...Array(nrows).keys()].map((i) => y0 + i * rowHeight + padY + up);
  const place = (j: number, w: number, al: TableAlign) => {
    const left = colX[j + lead] + padX;
    const W = colW[j];
    return al === 'left' ? left : al === 'right' ? left + W - w : left + (W - w) / 2;
  };
  const groupX = I.groups.map((g, k) => {
    const xa = colX[g.from + lead] + padX;
    const xb = colX[g.to + lead] + padX + colW[g.to];
    return (xa + xb) / 2 - groupW[k] / 2;
  });
  const cellX: number[][] = [];
  if (head) cellX.push(head.map((_, j) => place(j, headW![j], headerAlign[j])));
  for (const row of cells)
    cellX.push(
      row.map((cell, j) => {
        if (align[j] !== 'decimal' || cell.before === null) return place(j, cell.w, align[j] === 'decimal' ? 'center' : align[j]);
        const { L, R } = dec[j];
        // the decimal point of every numeric cell of the column at the same x
        const point = colX[j + lead] + padX + (colW[j] - (L + R)) / 2 + L;
        return point - cell.before;
      }),
    );
  const rules: number[] = [];
  if (I.rules.top) rules.push(y0);
  if (I.rules.header && head) rules.push(y0 + rowHeight * (I.groups.length ? 2 : 1));
  if (I.rules.bottom) rules.push(y0 + height);
  return { box: { x0, y0, width, height }, rowHeight, up, down, colX, colW: allW, baselines, cellX, groupX, rules, dec };
}

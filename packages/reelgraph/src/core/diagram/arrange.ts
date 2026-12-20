/**
 * `arrange`: boxes and icons in a row or a column, evenly apart. Written out before compiling as what it
 * stands for: the first item at `at` (or where it is itself placed), each next one `after` (a row) or `below`
 * (a column) the one before, `gap` mm between their boxes or `step` mm between their centres, lined up by
 * `align`; the arrangement itself becomes an invisible group around them (its anchors: left, right, top, …).
 *
 * Labels, matrices, token rows and sparklines may be arranged too (a formula with a matrix in it: label, matrix,
 * label): each is then placed by `at` at the side of the one before plus `gap`, centred on the row (column).
 * `place: 'all'` puts the arrangement's own `origin` point at `at` (the whole row centred there, say): its first
 * item is written as an invisible point at `at` plus a shift (`$shift`, page mm) that prepareDiagram measures.
 */
import type { DiagramAsset, DiagramObject, Point } from './types';

export interface ArrangeSpec {
  type: 'arrange';
  items: string[];
  dir?: 'row' | 'column';
  at?: Point;
  /** Which point of the first item goes to `at` (as a node's or icon's `origin`). */
  origin?: string;
  /** mm between boxes; a grid takes [between columns, between rows]. */
  gap?: number | [number, number];
  step?: number;
  align?: 'center' | 'top' | 'bottom' | 'left' | 'right';
  /** 'all': `origin` is a point of the whole arrangement, not of its first item. */
  place?: 'first' | 'all';
  /** Set by prepareDiagram for place 'all': how far the first item is moved, page mm. */
  $shift?: [number, number];
  /** A grid of this many columns (items row by row): columns as wide as their widest item, rows as tall as their tallest. */
  cols?: number;
  /** Set by prepareDiagram for a grid: each item's centre from `at`, page mm. */
  $cells?: [number, number][];
  aux?: boolean;
}

/** Objects placed by their side when arranged (no `after`): which `origin` writes "this side at that point". */
const SIDED = new Set(['label', 'matrix', 'tokens', 'sparkline']);
const ARRANGED = new Set(['node', 'icon', ...SIDED]);

const PLACED = ['at', 'after', 'before', 'below', 'above'] as const;

export function expandArrangements(asset: DiagramAsset, err: (path: string, msg: string) => void): DiagramAsset {
  const objects = asset.objects ?? {};
  if (!Object.values(objects).some((o) => o && (o as { type?: string }).type === 'arrange')) return asset;
  const out: Record<string, DiagramObject> = { ...objects };
  for (const [id, raw] of Object.entries(objects)) {
    const a = raw as unknown as ArrangeSpec;
    if (!a || a.type !== 'arrange') continue;
    const path = `objects.${id}`;
    const items = Array.isArray(a.items) ? a.items : [];
    if (a.cols !== undefined) {
      if (!expandGrid(id, a, items, objects, out, err)) delete out[id];
      continue;
    }
    const dir = a.dir ?? 'row';
    if (dir !== 'row' && dir !== 'column') err(`${path}.dir`, "dir 写 'row'（一行）或 'column'（一列）");
    if (items.length < 2 || !items.every((x) => typeof x === 'string')) {
      err(`${path}.items`, '写至少两个要排列的对象名（node、icon、label、matrix、tokens 或 sparkline）');
      delete out[id];
      continue;
    }
    if (a.gap !== undefined && a.step !== undefined) err(path, 'gap（框之间的空隙）和 step（中心之间的距离）只写一个');
    for (const k of ['gap', 'step'] as const) if (a[k] !== undefined && !(typeof a[k] === 'number' && (a[k] as number) >= 0)) err(`${path}.${k}`, `${k} 写不小于 0 的数（mm）`);
    const align = a.align ?? 'center';
    const okAlign = dir === 'row' ? ['center', 'top', 'bottom'] : ['center', 'left', 'right'];
    if (!okAlign.includes(align)) err(`${path}.align`, `${dir === 'row' ? '一行' : '一列'}的 align 写 ${okAlign.map((x) => `'${x}'`).join('、')} 之一`);
    let bad = false;
    items.forEach((name, k) => {
      const o = objects[name] as (DiagramObject & Record<string, unknown>) | undefined;
      if (!o || !ARRANGED.has(o.type)) {
        err(`${path}.items`, `${name} 不能排列（node、icon、label、matrix、tokens、sparkline 可以）`);
        bad = true;
        return;
      }
      if (o.type === 'tokens' && (o.dir ?? 'row') !== dir) {
        err(`${path}.items`, `token 行 ${name} 的 dir 要和排列一致（'${dir}'）`);
        bad = true;
      }
      const own = PLACED.filter((p) => o[p] !== undefined);
      if (k > 0 && own.length) {
        err(`objects.${name}.${own[0]}`, `${name} 由 ${id} 排列，不要再写 ${own[0]}`);
        bad = true;
      }
      if (k === 0 && a.at !== undefined && own.length) {
        err(`objects.${name}.${own[0]}`, `${id} 写了 at，第一个对象 ${name} 就不要再写 ${own[0]}`);
        bad = true;
      }
      if (k === 0 && a.at === undefined && !own.length) {
        err(`${path}.at`, `写 at（第一个对象 ${name} 的位置），或给 ${name} 自己写位置`);
        bad = true;
      }
      if (items.indexOf(name) !== k) {
        err(`${path}.items`, `${name} 写了两次`);
        bad = true;
      }
    });
    const place = a.place ?? 'first';
    if (place !== 'first' && place !== 'all') err(`${path}.place`, "place 写 'first'（origin 是第一个对象的点，默认）或 'all'（origin 是整个排列的点）");
    if (place === 'all' && a.at === undefined) err(`${path}.at`, "place: 'all' 要写 at（整个排列的 origin 点放在这里）");
    // on the page (no frame) a point is written in mm: say so here, not at the item it would be copied to
    if (Array.isArray(a.at) && (a as { frame?: string }).frame === undefined)
      (a.at as unknown[]).forEach((v, k) => {
        if (typeof v === 'number' && v !== 0) err(`${path}.at[${k}]`, `${v} 缺少单位：页面上的点写 '${v} mm'（或给 arrange 写 frame，用那个坐标系的数）`);
      });
    // any label, matrix, … in it: every next item placed by its side (centred), not by after/below
    const sided = items.some((x) => SIDED.has((objects[x] as { type?: string })?.type ?? ''));
    if (sided && a.step !== undefined) err(`${path}.step`, '排列里有 label、matrix、tokens 或 sparkline 时用 gap（框之间的空隙），不用 step');
    if (sided && align !== 'center') err(`${path}.align`, '排列里有 label、matrix、tokens 或 sparkline 时只能居中对齐');
    if (bad) {
      delete out[id];
      continue;
    }
    const side = dir === 'row' ? 'left' : 'top';
    /** Placed with this point at `at`: the side facing the one before, centred across. */
    const bySide = (o: Record<string, unknown>) => {
      if (o.type === 'label') {
        o.anchor = dir === 'row' ? 'start' : 'middle';
        o.baseline = dir === 'row' ? 'middle' : 'top';
      } else o.origin = side;
    };
    if (place === 'all') {
      const [dx, dy] = a.$shift ?? [0, 0];
      // the point the whole arrangement is placed by: an invisible mark at `at`
      out[`${id}·at`] = { type: 'rect', ...((a as { frame?: string }).frame !== undefined ? { frame: (a as { frame?: string }).frame } : {}), center: a.at, size: [0, 0], stroke: 'none', fill: 'none', aux: true } as unknown as DiagramObject;
      const first = { ...(out[items[0]] as unknown as Record<string, unknown>) };
      first.at = `${id}·at.center + (${dx} mm, ${dy} mm)`;
      bySide(first);
      if (first.type === 'node' || first.type === 'icon') first.origin = side;
      out[items[0]] = first as unknown as DiagramObject;
    }
    items.forEach((name, k) => {
      const o = { ...(out[name] as unknown as Record<string, unknown>) };
      if (k === 0) {
        if (place === 'first' && a.at !== undefined) {
          o.at = a.at;
          if (a.origin !== undefined) o.origin = a.origin;
        }
      } else if (sided) {
        o.at = `${items[k - 1]}.${dir === 'row' ? 'right' : 'bottom'} + ${a.gap ?? 6} mm`;
        bySide(o);
      } else {
        o[dir === 'row' ? 'after' : 'below'] = items[k - 1];
        if (a.step !== undefined) o.step = a.step;
        else o.gap = a.gap ?? 6;
        if (align !== 'center') o.align = align;
      }
      out[name] = o as unknown as DiagramObject;
    });
    // the arrangement: an invisible group around its items (anchors for connectors and placement)
    out[id] = { type: 'group', members: items, padding: 0, stroke: 'none', fill: 'none', dash: false, radius: 0, ...(a.aux ? { aux: true } : {}) } as unknown as DiagramObject;
  }
  return { ...asset, objects: out };
}

/**
 * A grid: `cols` columns, the items row by row. Every column is as wide as its widest item and every row as tall as
 * its tallest, `gap` ([between columns, between rows], mm) apart; each item is centred in its cell (or put to the
 * cell's left with `align: 'left'`). The whole grid's `origin` point (default its centre) goes to `at`. The items
 * hang from an invisible point at `at` by their cell's offset (`$cells`), which prepareDiagram measures: a first
 * guess, then the sizes drawn (they do not depend on where things are, so one round settles it).
 */
function expandGrid(id: string, a: ArrangeSpec, items: string[], objects: Record<string, DiagramObject>, out: Record<string, DiagramObject>, err: (path: string, msg: string) => void): boolean {
  const path = `objects.${id}`;
  let ok = true;
  const fail = (p: string, m: string) => {
    err(p, m);
    ok = false;
  };
  const cols = a.cols!;
  if (!(Number.isInteger(cols) && cols >= 1)) fail(`${path}.cols`, 'cols 写正整数（每行几个）');
  if (items.length < 2 || !items.every((x) => typeof x === 'string')) fail(`${path}.items`, '写至少两个要排成网格的对象名，按行依次写');
  if (a.at === undefined) fail(`${path}.at`, '网格要写 at（整个网格的 origin 点放在这里）');
  if (a.dir !== undefined || a.step !== undefined || a.place !== undefined) fail(path, '网格（cols）不用 dir、step、place：按行依次写 items，gap 写 [列间距, 行间距]');
  const gap = a.gap ?? 4;
  const [gx, gy] = Array.isArray(gap) ? gap : [gap, gap];
  if (![gx, gy].every((x) => typeof x === 'number' && x >= 0)) fail(`${path}.gap`, 'gap 写一个数或 [列间距, 行间距]（mm，不小于 0）');
  const align = a.align ?? 'center';
  if (align !== 'center' && align !== 'left') fail(`${path}.align`, "网格的 align 写 'center'（格子里居中，默认）或 'left'（靠格子左边）");
  const origin = a.origin ?? 'center';
  const ORIGINS = ['center', 'left', 'right', 'top', 'bottom', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
  if (!ORIGINS.includes(origin)) fail(`${path}.origin`, `origin 写 ${ORIGINS.join('、')} 之一（整个网格的哪个点放在 at）`);
  items.forEach((name, k) => {
    const o = objects[name] as (DiagramObject & Record<string, unknown>) | undefined;
    if (!o || !ARRANGED.has(o.type)) return fail(`${path}.items`, `${name} 不能排成网格（node、icon、label、matrix、tokens、sparkline 可以）`);
    const own = PLACED.filter((p) => o[p] !== undefined);
    if (own.length) fail(`objects.${name}.${own[0]}`, `${name} 由网格 ${id} 摆放，不要再写 ${own[0]}`);
    if (items.indexOf(name) !== k) fail(`${path}.items`, `${name} 写了两次`);
  });
  if (!ok) return false;
  const frame = (a as { frame?: string }).frame;
  out[`${id}·at`] = { type: 'rect', ...(frame !== undefined ? { frame } : {}), center: a.at, size: [0, 0], stroke: 'none', fill: 'none', aux: true } as unknown as DiagramObject;
  const rows = Math.ceil(items.length / cols);
  items.forEach((name, k) => {
    // a first guess (20 × 10 mm cells) until the sizes are measured
    const [dx, dy] = a.$cells?.[k] ?? [((k % cols) - (cols - 1) / 2) * 20, (Math.floor(k / cols) - (rows - 1) / 2) * 10];
    const o = { ...(objects[name] as unknown as Record<string, unknown>) };
    o.at = `${id}·at.center + (${dx} mm, ${dy} mm)`;
    if (o.type === 'label') {
      o.anchor = align === 'left' ? 'start' : 'middle';
      o.baseline = 'middle';
    } else o.origin = align === 'left' ? 'left' : 'center';
    out[name] = o as unknown as DiagramObject;
  });
  out[id] = { type: 'group', members: items, padding: 0, stroke: 'none', fill: 'none', dash: false, radius: 0, ...(a.aux ? { aux: true } : {}) } as unknown as DiagramObject;
  return true;
}

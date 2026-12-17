/**
 * `arrange`: boxes and icons in a row or a column, evenly apart. Written out before compiling as what it
 * stands for: the first item at `at` (or where it is itself placed), each next one `after` (a row) or `below`
 * (a column) the one before, `gap` mm between their boxes or `step` mm between their centres, lined up by
 * `align`; the arrangement itself becomes an invisible group around them (its anchors: left, right, top, …).
 */
import type { DiagramAsset, DiagramObject, Point } from './types';

export interface ArrangeSpec {
  type: 'arrange';
  items: string[];
  dir?: 'row' | 'column';
  at?: Point;
  /** Which point of the first item goes to `at` (as a node's or icon's `origin`). */
  origin?: string;
  gap?: number;
  step?: number;
  align?: 'center' | 'top' | 'bottom' | 'left' | 'right';
  aux?: boolean;
}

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
    const dir = a.dir ?? 'row';
    if (dir !== 'row' && dir !== 'column') err(`${path}.dir`, "dir 写 'row'（一行）或 'column'（一列）");
    if (items.length < 2 || !items.every((x) => typeof x === 'string')) {
      err(`${path}.items`, '写至少两个要排列的对象名（node 或 icon）');
      delete out[id];
      continue;
    }
    if (a.gap !== undefined && a.step !== undefined) err(path, 'gap（框之间的空隙）和 step（中心之间的距离）只写一个');
    for (const k of ['gap', 'step'] as const) if (a[k] !== undefined && !(typeof a[k] === 'number' && a[k]! >= 0)) err(`${path}.${k}`, `${k} 写不小于 0 的数（mm）`);
    const align = a.align ?? 'center';
    const okAlign = dir === 'row' ? ['center', 'top', 'bottom'] : ['center', 'left', 'right'];
    if (!okAlign.includes(align)) err(`${path}.align`, `${dir === 'row' ? '一行' : '一列'}的 align 写 ${okAlign.map((x) => `'${x}'`).join('、')} 之一`);
    let bad = false;
    items.forEach((name, k) => {
      const o = objects[name] as (DiagramObject & Record<string, unknown>) | undefined;
      if (!o || (o.type !== 'node' && o.type !== 'icon')) {
        err(`${path}.items`, `${name} 不是框（node）或图标（icon）`);
        bad = true;
        return;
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
    if (bad) {
      delete out[id];
      continue;
    }
    items.forEach((name, k) => {
      const o = { ...(out[name] as unknown as Record<string, unknown>) };
      if (k === 0) {
        if (a.at !== undefined) {
          o.at = a.at;
          if (a.origin !== undefined) o.origin = a.origin;
        }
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

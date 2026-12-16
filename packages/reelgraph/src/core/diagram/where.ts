/**
 * Selecting rows and splitting by group, done before anything is compiled.
 *
 * `where` on an object (or a fit) keeps the rows that match: a text column equal to a name (or one of
 * several), a numeric column within [lo, hi] (inclusive, with units; null for an open end). The object
 * then reads a view of its table holding those rows only, which remembers the rows' numbers in the file,
 * so every message still names the right line.
 *
 * `by` on points, dataLine, band and bars draws one series per group (one colour each, a line per group)
 * by expanding the object into one per group, each with its rows selected. A legend entry naming the
 * object stands for all its groups.
 */
import { dimsEqual, parseUnit, toSI, type Dims } from '../expr/units';

const NONE: Dims = [0, 0, 0, 0, 0, 0, 0];
import type { DataTable, DiagramAsset } from './types';

export type WhereSpec = Record<string, string | readonly string[] | readonly [number | string | null, number | string | null]>;

/** A table view: the selected rows, and their 1-based numbers in the original file. */
export type TableView = DataTable;

/** The row number to name in a message: its line in the original table. */
export const rowNumber = (table: { rows?: number[] } | undefined, i: number) => (table?.rows ? table.rows[i] : i + 1);

const QUANTITY = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(.*?)\s*$/;

/** Which rows of `table` satisfy `where`; problems are reported with `path`. */
export function selectRows(table: DataTable, where: unknown, path: string, err: (path: string, msg: string) => void): number[] | null {
  if (!where || typeof where !== 'object' || Array.isArray(where)) {
    err(path, "where 写成 { 列: 值 }：文字列写名字或名字列表（{ group: 'ctrl' }），数值列写 [下限, 上限]（{ week: ['-104 week', '0 week'] }，null 表示不限）");
    return null;
  }
  // the row count: text columns keep their cells in `text` (their `values` are empty)
  const first = Object.values(table.columns)[0];
  const n = first ? (first.text ? first.text.length : first.values.length) : 0;
  let keep = [...Array(n).keys()];
  for (const [col, cond] of Object.entries(where as Record<string, unknown>)) {
    const c = table.columns[col];
    const p = `${path}.${col}`;
    if (!c) {
      err(p, `数据里没有 "${col}" 列（有：${Object.keys(table.columns).join('、')}）`);
      return null;
    }
    if (c.unit === 'text') {
      const names = typeof cond === 'string' ? [cond] : Array.isArray(cond) && cond.every((x) => typeof x === 'string') ? (cond as string[]) : null;
      if (!names || !names.length) {
        err(p, `"${col}" 是文字列：写一个名字或名字列表`);
        return null;
      }
      const present = new Set(c.text ?? []);
      const missing = names.filter((x) => !present.has(x));
      if (missing.length) {
        err(p, `"${col}" 列里没有 ${missing.map((x) => `"${x}"`).join('、')}（有：${[...present].slice(0, 12).join('、')}）`);
        return null;
      }
      keep = keep.filter((i) => names.includes(c.text![i]));
      continue;
    }
    if (!Array.isArray(cond) || cond.length !== 2) {
      err(p, `"${col}" 是数值列：写 [下限, 上限]（含两端，带单位；null 表示不限）`);
      return null;
    }
    let unit;
    try {
      unit = parseUnit(c.unit, { affine: true });
    } catch (e) {
      err(p, e instanceof Error ? e.message : String(e));
      return null;
    }
    const bound = (b: unknown, which: string): number | null | undefined => {
      if (b === null) return null;
      if (typeof b === 'number') {
        if (!dimsEqual(unit.dims, NONE)) {
          err(p, `${which} ${b} 没有单位，"${col}" 列的单位是 ${c.unit}`);
          return undefined;
        }
        return b;
      }
      const m = typeof b === 'string' ? QUANTITY.exec(b) : null;
      if (!m) {
        err(p, `${which} 写成带单位的数（例如 '0 ${c.unit}'）`);
        return undefined;
      }
      try {
        const u = parseUnit(m[2] || '1', { affine: true });
        if (!dimsEqual(u.dims, unit.dims)) {
          err(p, `${which} ${b} 的单位和 "${col}" 列（${c.unit}）不一致`);
          return undefined;
        }
        return toSI(Number(m[1]), u);
      } catch (e) {
        err(p, e instanceof Error ? e.message : String(e));
        return undefined;
      }
    };
    const lo = bound(cond[0], '下限');
    const hi = bound(cond[1], '上限');
    if (lo === undefined || hi === undefined) return null;
    if (lo !== null && hi !== null && lo > hi) {
      err(p, '下限大于上限');
      return null;
    }
    // compared in SI, exactly: a row on a bound is kept
    keep = keep.filter((i) => {
      const v = toSI(c.values[i], unit);
      return (lo === null || v >= lo) && (hi === null || v <= hi);
    });
  }
  if (!keep.length) {
    err(path, '没有一行满足 where 的条件');
    return null;
  }
  return keep;
}

/** The table holding `rows` of `table` (row numbers kept for messages). */
export function viewOf(table: TableView, rows: number[]): TableView {
  const columns: DataTable['columns'] = {};
  for (const [k, c] of Object.entries(table.columns))
    columns[k] = { unit: c.unit, values: rows.map((i) => c.values[i]), ...(c.text ? { text: rows.map((i) => c.text![i]) } : {}) };
  return { type: 'table', columns, source: table.source, rows: rows.map((i) => rowNumber(table, i)) };
}

/** Objects that take `by`, and the property their per-group colour goes to. */
const GROUPABLE: Record<string, 'fill' | 'stroke'> = { points: 'fill', dataLine: 'stroke', band: 'fill', bars: 'fill' };

/** Default colours of groups, in order (Okabe–Ito, as the named colours). */
const GROUP_COLOURS = ['blue', 'orange', 'green', 'red', 'purple', 'sky', 'yellow', 'gray'];

/**
 * Expand `by` into one object per group and give every object with `where` (and every fit) a view of
 * its table. Returns the asset to compile; errors are reported with their paths.
 */
export function selectAndGroup(asset: DiagramAsset, err: (path: string, msg: string) => void): DiagramAsset {
  // `by` is ours on points, lines, bands and bars; box plots and significance group rows themselves
  const hasWhere = (o: unknown) => !!o && typeof o === 'object' && ('where' in o || ('by' in o && (o as { type?: string }).type! in GROUPABLE));
  const anyObj = Object.values(asset.objects ?? {}).some(hasWhere);
  const anyFit = Object.values(asset.fits ?? {}).some((f) => !!f && typeof f === 'object' && 'where' in f);
  const anyIntegral = Object.values(asset.integrals ?? {}).some((f) => !!f && typeof f === 'object' && ('where' in f || (!!f.times && typeof f.times === 'object' && 'where' in f.times)));
  const anyStat = Object.values(asset.stats ?? {}).some((f) => !!f && typeof f === 'object' && 'where' in f);
  if (!anyObj && !anyFit && !anyIntegral && !anyStat) return asset;
  const data: Record<string, TableView> = { ...(asset.data ?? {}) };
  const view = (path: string, name: unknown, where: unknown, id: string): string | null => {
    const table = typeof name === 'string' ? data[name] : undefined;
    if (!table) return null; // reported where the object reads it
    const rows = selectRows(table, where, `${path}.where`, err);
    if (!rows) return null;
    const key = `${name}⟨${id}⟩`;
    data[key] = viewOf(table, rows);
    return key;
  };

  const fits = { ...(asset.fits ?? {}) };
  for (const [k, f] of Object.entries(fits)) {
    if (!f || typeof f !== 'object' || !('where' in f)) continue;
    const { where, ...rest } = f as typeof f & { where: unknown };
    const key = view(`fits.${k}`, rest.data, where, `fit ${k}`);
    fits[k] = key ? { ...rest, data: key } : rest;
  }

  // statistics of a column: over the rows chosen
  const stats = asset.stats ? { ...asset.stats } : undefined;
  for (const [k, f] of Object.entries(stats ?? {})) {
    if (!f || typeof f !== 'object' || !('where' in f)) continue;
    const { where, ...rest } = f;
    const key = view(`stats.${k}`, rest.data, where, `stat ${k}`);
    stats![k] = key ? { ...rest, data: key } : rest;
  }

  // integrals of tabulated data: the curve's rows (and the second curve's, `times.where`) as views
  const integrals = asset.integrals ? { ...asset.integrals } : undefined;
  for (const [k, f] of Object.entries(integrals ?? {})) {
    if (!f || typeof f !== 'object') continue;
    let spec = f as typeof f & { where?: unknown };
    const original = spec.data;
    if ('where' in spec) {
      const { where, ...rest } = spec;
      const key = view(`integrals.${k}`, rest.data, where, `integral ${k}`);
      spec = key ? { ...rest, data: key } : rest;
    }
    if (spec.times && typeof spec.times === 'object' && 'where' in spec.times) {
      const { where, ...trest } = spec.times as typeof spec.times & { where?: unknown };
      // the second curve reads its own table (or the first curve's original, never the first one's view)
      const from = trest.data ?? original;
      const key = view(`integrals.${k}.times`, from, where, `integral ${k} times`);
      spec = { ...spec, times: key ? { ...trest, data: key } : { ...trest, data: from } };
    } else if (spec.times && typeof spec.times === 'object' && spec.times.data === undefined && spec.data !== original) spec = { ...spec, times: { ...spec.times, data: original } };
    integrals![k] = spec;
  }

  const objects: DiagramAsset['objects'] = {};
  const groupsOf: Record<string, { id: string; group: string }[]> = {};
  for (const [id, o] of Object.entries(asset.objects ?? {})) {
    if (!hasWhere(o)) {
      objects[id] = o;
      continue;
    }
    const path = `objects.${id}`;
    const own = (o as { type: string }).type in GROUPABLE;
    const { where, ...afterWhere } = o as unknown as Record<string, unknown> & { type: string; data?: string };
    const { by, groups, colors, markers, ...rest } = own ? afterWhere : { ...afterWhere, by: undefined, groups: undefined, colors: undefined, markers: undefined };
    if (!own) Object.assign(rest, { by: afterWhere.by, groups: afterWhere.groups, colors: afterWhere.colors, markers: afterWhere.markers });
    for (const k of ['by', 'groups', 'colors', 'markers'] as const) if (rest[k] === undefined) delete rest[k];
    if (markers !== undefined && (by === undefined || rest.type !== 'points')) {
      err(`${path}.markers`, 'markers 用于按 by 分组的散点（points）：每组一种标记');
      continue;
    }
    let base = rest as typeof rest;
    if (where !== undefined) {
      const key = view(path, rest.data, where, id);
      base = key ? { ...rest, data: key } : rest;
    }
    if (by === undefined) {
      objects[id] = base as DiagramAsset['objects'][string];
      continue;
    }
    const prop = GROUPABLE[rest.type];
    const table = typeof base.data === 'string' ? data[base.data] : undefined;
    const col = typeof by === 'string' && table ? table.columns[by] : undefined;
    if (!table) {
      objects[id] = base as DiagramAsset['objects'][string];
      continue;
    }
    if (!col || col.unit !== 'text') {
      err(`${path}.by`, col ? `"${by}" 要是文字列（组名）` : `数据里没有 "${String(by)}" 列`);
      continue;
    }
    const present = [...new Set(col.text ?? [])];
    let order = present;
    if (groups !== undefined) {
      if (!Array.isArray(groups) || !groups.every((g) => typeof g === 'string')) {
        err(`${path}.groups`, '写组名的列表（决定顺序和颜色顺序）');
        continue;
      }
      const missing = present.filter((g) => !groups.includes(g));
      const extra = (groups as string[]).filter((g) => !present.includes(g));
      if (missing.length || extra.length) {
        err(`${path}.groups`, `${missing.length ? `数据里还有组 ${missing.join('、')} 没列出（每个组都要画，或先用 where 选掉）` : ''}${missing.length && extra.length ? '；' : ''}${extra.length ? `数据里没有组 ${extra.join('、')}` : ''}`);
        continue;
      }
      order = groups as string[];
    }
    const palette = colors as Record<string, string> | undefined;
    if (palette !== undefined && (typeof palette !== 'object' || Array.isArray(palette))) {
      err(`${path}.colors`, '写成 { 组名: 颜色 }');
      continue;
    }
    if (palette) {
      const unknown = Object.keys(palette).filter((g) => !order.includes(g));
      const missing = order.filter((g) => !(g in palette));
      if (unknown.length || missing.length) {
        err(`${path}.colors`, `${missing.length ? `没有给组 ${missing.join('、')} 颜色` : ''}${missing.length && unknown.length ? '；' : ''}${unknown.length ? `没有组 ${unknown.join('、')}` : ''}`);
        continue;
      }
    } else if (order.length > GROUP_COLOURS.length) {
      err(`${path}.colors`, `有 ${order.length} 个组，默认颜色只有 ${GROUP_COLOURS.length} 种：写 colors`);
      continue;
    }
    const shapes = markers as Record<string, string> | undefined;
    if (shapes !== undefined) {
      if (typeof shapes !== 'object' || Array.isArray(shapes)) {
        err(`${path}.markers`, "写成 { 组名: 标记 }，例如 { ctrl: 'circle', drug: 'triangle' }");
        continue;
      }
      const unknown = Object.keys(shapes).filter((g) => !order.includes(g));
      const missing = order.filter((g) => !(g in shapes));
      if (unknown.length || missing.length) {
        err(`${path}.markers`, `${missing.length ? `没有给组 ${missing.join('、')} 标记` : ''}${missing.length && unknown.length ? '；' : ''}${unknown.length ? `没有组 ${unknown.join('、')}` : ''}`);
        continue;
      }
    }
    groupsOf[id] = [];
    const rowsAll = [...Array(col.text!.length).keys()];
    order.forEach((g, k) => {
      const child = `${id}·${g}`;
      const key = `${base.data}⟨${child}⟩`;
      data[key] = viewOf(table, rowsAll.filter((i) => col.text![i] === g));
      const colour = palette ? palette[g] : GROUP_COLOURS[k];
      // bars with `dodge`: the groups side by side, each `width` wide, centred on the common x
      const dodge = base.type === 'bars' && (base as { dodge?: unknown }).dodge === true;
      const shift = dodge
        ? (() => {
            const w = (base as { width?: unknown }).width;
            const o0 = (base as { offset?: unknown }).offset;
            const f = k - (order.length - 1) / 2;
            const own = `(${f}) * (${typeof w === 'number' ? w : String(w)})`;
            return { offset: o0 === undefined ? own : `(${typeof o0 === 'number' ? o0 : String(o0)}) + ${own}` };
          })()
        : {};
      objects[child] = { ...base, data: key, [prop]: colour, ...shift, ...(shapes ? { marker: shapes[g] } : {}) } as DiagramAsset['objects'][string];
      groupsOf[id].push({ id: child, group: g });
    });
  }
  // legends: an entry naming a grouped object stands for its groups (text: the group name, unless given per group)
  for (const [id, o] of Object.entries(objects)) {
    const lg = o as { type: string; entries?: { of: string; text?: string; group?: string; with?: string }[] };
    if (lg.type !== 'legend' || !Array.isArray(lg.entries)) continue;
    // `with` naming a grouped object: its part of the same group
    const withOf = (w: string | undefined, group: string) => {
      if (w === undefined || !groupsOf[w]) return w;
      const hit = groupsOf[w].find((x) => x.group === group);
      if (!hit) err(`objects.${id}.entries`, `${w} 没有组 ${group}`);
      return hit?.id ?? w;
    };
    const entries = lg.entries.flatMap((e) => {
      const gs = groupsOf[e.of];
      // `of` not split but `with` is (a summary's bars with one group's line): pick the partner by `group`
      if (!gs) return [e.group !== undefined ? { ...e, with: withOf(e.with, e.group) } : e];
      if (e.group !== undefined) {
        const hit = gs.find((x) => x.group === e.group);
        if (!hit) err(`objects.${id}.entries`, `${e.of} 没有组 ${e.group}`);
        return hit ? [{ ...e, of: hit.id, text: e.text ?? e.group, with: withOf(e.with, e.group) }] : [];
      }
      return gs.map((x) => ({ ...e, of: x.id, text: x.group, with: withOf(e.with, x.group) }));
    });
    objects[id] = { ...lg, entries } as DiagramAsset['objects'][string];
  }
  // direct labels: an entry naming a grouped line names each group's line, with the group's name
  for (const [id, o] of Object.entries(objects)) {
    const dl = o as { type: string; entries?: { of: string; text?: string; group?: string }[] };
    if (dl.type !== 'directLabels' || !Array.isArray(dl.entries)) continue;
    const entries = dl.entries.flatMap((e) => {
      const gs = groupsOf[e.of];
      if (!gs) return [e];
      if (e.group !== undefined) {
        const hit = gs.find((x) => x.group === e.group);
        if (!hit) err(`objects.${id}.entries`, `${e.of} 没有组 ${e.group}`);
        return hit ? [{ of: hit.id, text: e.text ?? e.group }] : [];
      }
      return gs.map((x) => ({ of: x.id, text: x.group }));
    });
    objects[id] = { ...dl, entries } as DiagramAsset['objects'][string];
  }
  return { ...asset, data, fits, objects, ...(integrals ? { integrals } : {}), ...(stats ? { stats } : {}) };
}

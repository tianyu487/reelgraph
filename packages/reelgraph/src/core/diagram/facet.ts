/**
 * Facets: the same panel drawn once per group, written once (G6).
 *
 *   facets: {
 *     waves: {
 *       data: 't', by: 'wave', groups: ['T1', 'T2', 'T3'], cells: ['b1', 'b2', 'b3'],
 *       frame: { x: { range: [0, 10] }, y: { range: [0, 5] } },
 *       share: { y: true },
 *       vars: { title: { T1: 'Wave 1', T2: 'Wave 2', T3: 'Wave 3' } },
 *       fits: { line: fit({ data: 't', x: 'x', y: 'y', model: 'a_[[group]] + b_[[group]] * x', params: { 'a_[[group]]': 0, 'b_[[group]]': 1 } }) },
 *       objects: { pts: points({ data: 't', x: 'x', y: 'y' }), fitted: plot({ fit: 'line' }), ax: axes({ x: { title: '[[title]]' } }) },
 *       over: { objects: { ax: { T1: { y: { title: 'y' } } } }, frame: { T3: { y: { range: [0, 8] } } } },
 *     },
 *   }
 *
 * expands, before the layout and the compiler see the figure, into ordinary frames, objects and fits:
 *
 * - one frame per group, `${facet}·${group}`, placed in that group's cell (`cells[k]`);
 * - every object `${key}·${group}` (the name·group of `by` in where.ts), in that frame unless it names
 *   one (`frame: 'page'` for page coordinates);
 * - every fit `${key}_${group}` (fit names are names in the model: letters, digits and _ only);
 * - with `by`: every object and fit reading the facet's table (`data`) gets `where: { [by]: group }`
 *   added to its own `where` (rows selected exactly as where.ts selects them).
 *
 * Ids depend only on the facet's name, the object's key and the group's name, never on positions, so
 * a manual edit of `ax·T2` keeps naming the same object when groups are added, removed or reordered;
 * `facetOrigins` maps every generated id back to (facet, group, key) for the editor to write the edit
 * into `over`.
 *
 * Templates: `[[name]]` in any string (and in keys, e.g. the fit's parameter names) is replaced, per
 * group, by `group`, `index` (1, 2, … in the order of `groups`), `cell`, `frame` (this group's frame
 * id), a `vars` entry, or `@key` (the id this group gives the facet's object or fit `key`). Double square
 * brackets do not clash with the model's `{name}` placeholders, so `{J_[[group]]:civ}` becomes
 * `{J_T1:civ}`. A string that is just one template of a numeric var becomes that number. An unknown
 * name is an error, never left in the text.
 *
 * Per-group changes: `over.objects[key][group]`, `over.fits[key][group]` and `over.frame[group]` are JSON
 * merge patches (RFC 7396, as the editor's canvas layer: objects merged key by key, null deletes,
 * anything else replaces) applied to that group's copy before the templates are filled.
 *
 * `share: { x: true }`: the frames after the first take the first group's x axis (`{ same: … }`).
 *
 * Outside the facet, a `panelLabels` whose `of` names a facet object key (and no object of that id
 * exists) gets that object of every group, in the order of `groups`; a `legend` entry naming one becomes
 * one entry per group (its text the group's name, or the entry's text with `[[group]]` filled in).
 *
 * Editing: `facetEditPath` says where a manual change of a generated object goes (that group's `over`
 * patch), so the editor's fields and drags work on facet panels as on any object.
 *
 * Order: the facets' frames, objects and fits come before the figure's own (facet by facet, group by
 * group, keys in the order written), so the figure's own objects are drawn over the panels.
 */
import type { AxisRange, FitSpec, SameAxis } from '../expr';
import { isObj, mergePatch } from '../patch';
import type { DiagramAsset, DiagramObject } from './types';

/** A JSON merge patch on one group's copy (null deletes a key). */
export type FacetPatch = Record<string, unknown>;

export interface FacetSpec {
  /** Group names, in order: one panel each (also the order of panel letters naming a facet object). */
  groups: string[];
  /** The layout cell of each group's panel, in the order of `groups`. */
  cells: string[];
  /** The table the panels split (with `by`). */
  data?: string;
  /** Text column of `data`: each panel's objects and fits reading `data` keep the rows of their group. */
  by?: string;
  /** Each group's frame (it is placed in the group's cell): axes ranges, `fit: 'contain'`. */
  frame: { x: AxisRange | SameAxis; y: AxisRange | SameAxis; fit?: 'contain' } | { projection: unknown; lon: readonly [unknown, unknown]; lat: readonly [unknown, unknown] };
  /** Panels after the first share the first panel's axis. */
  share?: { x?: boolean; y?: boolean };
  /** Values per group for `[[name]]`: { title: { T1: 'Wave 1', … } }. Every group needs a value. */
  vars?: Record<string, Record<string, string | number>>;
  /** Fits per group: `${key}_${group}`. */
  fits?: Record<string, FitSpec>;
  /** Objects per group: `${key}·${group}`. */
  objects: Record<string, DiagramObject>;
  /** Per-group changes (merge patches), applied before templates are filled. */
  over?: {
    frame?: Record<string, FacetPatch>;
    /** null: this group's panel leaves the object out. */
    objects?: Record<string, Record<string, FacetPatch | null>>;
    fits?: Record<string, Record<string, FacetPatch>>;
  };
}

/** Where a generated id comes from. */
export interface FacetOrigin {
  facet: string;
  group: string;
  kind: 'frame' | 'object' | 'fit';
  /** The key in the facet's `objects` / `fits` (for a frame: the facet's name). */
  key: string;
}

/** The ids a group gives. */
export const facetFrameId = (facet: string, group: string) => `${facet}·${group}`;
export const facetObjectId = (key: string, group: string) => `${key}·${group}`;
export const facetFitId = (key: string, group: string) => `${key}_${group}`;

const FIT_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const VAR_NAME = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const TOKEN = /\[\[([^[\]]*)\]\]/g;
const BUILTIN = new Set(['group', 'index', 'cell', 'frame']);

type Err = (path: string, msg: string) => void;

const list = (xs: string[]) => xs.join('、');

/** Every generated id of the asset's facets, and where it comes from (for routing manual edits). */
export function facetOrigins(asset: DiagramAsset): Record<string, FacetOrigin> {
  const out: Record<string, FacetOrigin> = {};
  const facets = (asset as DiagramAsset & { facets?: Record<string, FacetSpec> }).facets;
  if (!isObj(facets)) return out;
  for (const [name, f] of Object.entries(facets)) {
    if (!isObj(f) || !Array.isArray(f.groups)) continue;
    for (const g of f.groups) {
      if (typeof g !== 'string') continue;
      out[facetFrameId(name, g)] = { facet: name, group: g, kind: 'frame', key: name };
      for (const k of Object.keys(isObj(f.objects) ? f.objects : {}))
        if ((f.over?.objects as Record<string, Record<string, unknown>> | undefined)?.[k]?.[g] !== null) out[facetObjectId(k, g)] = { facet: name, group: g, kind: 'object', key: k };
      for (const k of Object.keys(isObj(f.fits) ? f.fits : {})) out[facetFitId(k, g)] = { facet: name, group: g, kind: 'fit', key: k };
    }
  }
  return out;
}

/**
 * The asset with every facet expanded into frames, objects and fits, and `facets` removed. Pure: the
 * input is not changed. Problems are reported with their paths (`facets.waves.cells`, …); a facet with
 * a problem adds nothing.
 */
export function expandFacets(asset: DiagramAsset, err: Err): DiagramAsset {
  const facets = (asset as DiagramAsset & { facets?: unknown }).facets;
  if (facets === undefined) return asset;
  const { facets: _drop, ...rest } = asset as DiagramAsset & { facets?: unknown };
  void _drop;
  if (!isObj(facets)) {
    err('facets', '写成 { 名字: { groups, cells, frame, objects, … } }');
    return rest as DiagramAsset;
  }
  const frames: NonNullable<DiagramAsset['frames']> = {};
  const objects: DiagramAsset['objects'] = {};
  const fits: NonNullable<DiagramAsset['fits']> = {};
  /** facet object key → generated ids, in group order (for panelLabels outside) */
  const localIds = new Map<string, { facet: string; ids: string[] }[]>();
  // ids already taken: the figure's own, then each facet's as it is added
  const taken = {
    frame: new Map<string, string>(Object.keys(asset.frames ?? {}).map((k) => [k, `frames.${k}`])),
    object: new Map<string, string>(Object.keys(asset.objects ?? {}).map((k) => [k, `objects.${k}`])),
    fit: new Map<string, string>(Object.keys(asset.fits ?? {}).map((k) => [k, `fits.${k}`])),
  };

  for (const [name, spec] of Object.entries(facets)) {
    const out = expandOne(asset, name, spec, `facets.${name}`, err);
    if (!out) continue;
    // collisions with the figure's own ids or another facet's: an error, never a silent overwrite
    let clash = false;
    for (const kind of ['frame', 'object', 'fit'] as const) {
      const made = kind === 'frame' ? out.frames : kind === 'object' ? out.objects : out.fits;
      for (const id of Object.keys(made)) {
        const was = taken[kind].get(id);
        if (was) {
          err(`facets.${name}`, `生成的${kind === 'frame' ? '坐标系' : kind === 'object' ? '对象' : '拟合'} ${id} 和 ${was} 重名：给其中一个换名字`);
          clash = true;
        }
      }
    }
    if (clash) continue;
    for (const id of Object.keys(out.frames)) taken.frame.set(id, `facets.${name}`);
    for (const id of Object.keys(out.objects)) taken.object.set(id, `facets.${name}`);
    for (const id of Object.keys(out.fits)) taken.fit.set(id, `facets.${name}`);
    Object.assign(frames, out.frames);
    Object.assign(objects, out.objects);
    Object.assign(fits, out.fits);
    for (const [k, ids] of Object.entries(out.local)) (localIds.get(k) ?? localIds.set(k, []).get(k)!).push({ facet: name, ids });
  }

  // the figure's own objects; panel letters may name a facet object key: every group's, in order
  for (const [id, o] of Object.entries(asset.objects ?? {})) {
    if (o && o.type === 'panelLabels' && Array.isArray(o.of)) {
      let changed = false;
      const of = o.of.flatMap((ref) => {
        if (typeof ref !== 'string' || ref in (asset.objects ?? {}) || !localIds.has(ref)) return [ref];
        const hits = localIds.get(ref)!;
        if (hits.length > 1) {
          err(`objects.${id}.of`, `${ref} 在几个分面里都有（${list(hits.map((h) => h.facet))}）：写出具体的对象，如 ${hits[0].ids[0]}`);
          return [ref];
        }
        changed = true;
        return hits[0].ids;
      });
      objects[id] = changed ? ({ ...o, of } as DiagramObject) : o;
      continue;
    }
    // a legend entry naming a facet object key: one entry per group, in order (text: the group's name,
    // or the entry's text with [[group]] filled in; `with` a facet key too: that group's object)
    if (o && o.type === 'legend' && Array.isArray(o.entries)) {
      let changed = false;
      const entries = o.entries.flatMap((e, k) => {
        if (!isObj(e) || typeof e.of !== 'string' || e.of in (asset.objects ?? {}) || !localIds.has(e.of)) return [e];
        const hits = localIds.get(e.of)!;
        if (hits.length > 1) {
          err(`objects.${id}.entries[${k}]`, `${e.of} 在几个分面里都有（${list(hits.map((h) => h.facet))}）：写出具体的对象，如 ${hits[0].ids[0]}`);
          return [e];
        }
        const spec = facets[hits[0].facet];
        const withHits = typeof e.with === 'string' && !(e.with in (asset.objects ?? {})) ? localIds.get(e.with)?.find((h) => h.facet === hits[0].facet) : undefined;
        changed = true;
        return spec.groups.map((g, i) => ({
          ...e,
          of: hits[0].ids[i],
          text: typeof e.text === 'string' ? e.text.replace(/\[\[group\]\]/g, g) : g,
          ...(withHits ? { with: withHits.ids[i] } : {}),
        }));
      });
      objects[id] = changed ? ({ ...o, entries } as DiagramObject) : o;
      continue;
    }
    objects[id] = o;
  }
  const result: DiagramAsset = { ...(rest as DiagramAsset), objects };
  if (Object.keys(frames).length || asset.frames) result.frames = { ...frames, ...(asset.frames ?? {}) };
  if (Object.keys(fits).length || asset.fits) result.fits = { ...fits, ...(asset.fits ?? {}) };
  return result;
}

function expandOne(
  asset: DiagramAsset,
  name: string,
  spec: unknown,
  path: string,
  err: Err,
): { frames: Record<string, unknown>; objects: Record<string, DiagramObject>; fits: Record<string, FitSpec>; local: Record<string, string[]> } | null {
  let ok = true;
  // a template problem shows in every group's copy: report it once
  const said = new Set<string>();
  const fail = (p: string, m: string) => {
    ok = false;
    if (said.has(`${p}\u0000${m}`)) return;
    said.add(`${p}\u0000${m}`);
    err(p, m);
  };
  if (!isObj(spec)) {
    err(path, '分面写成 { groups, cells, frame, objects, … }');
    return null;
  }
  const f = spec as unknown as FacetSpec;
  const known = new Set(['groups', 'cells', 'data', 'by', 'frame', 'share', 'vars', 'fits', 'objects', 'over']);
  const extra = Object.keys(f).filter((k) => !known.has(k));
  if (extra.length) fail(path, `不认识 ${list(extra)}（可以写：${list([...known])}）`);

  // ---- groups and cells ------------------------------------------------------------
  if (!Array.isArray(f.groups) || !f.groups.length || !f.groups.every((g) => typeof g === 'string' && g.length > 0)) {
    err(`${path}.groups`, "写组名的列表（每组一个面板），例如 ['T1', 'T2', 'T3']");
    return null;
  }
  const groups = f.groups;
  const dup = groups.filter((g, i) => groups.indexOf(g) !== i);
  if (dup.length) fail(`${path}.groups`, `组 ${list([...new Set(dup)])} 写了不止一次`);
  const notName = groups.filter((g) => !/^[\p{L}\p{N}_]+$/u.test(g));
  if (notName.length && isObj(f.fits) && Object.keys(f.fits).length)
    fail(`${path}.groups`, `组名 ${list(notName.map((g) => `"${g}"`))} 不能放进拟合的名字（${facetFitId(Object.keys(f.fits)[0], notName[0])}）：拟合名只能用字母、数字和下划线`);
  if (!Array.isArray(f.cells) || !f.cells.every((c) => typeof c === 'string')) {
    err(`${path}.cells`, `写每组所在的格子（layout.cells 里的名字），顺序同 groups：${groups.length} 个`);
    return null;
  }
  if (f.cells.length !== groups.length) fail(`${path}.cells`, `有 ${groups.length} 个组（${list(groups)}），格子却有 ${f.cells.length} 个：每组一个格子`);
  const dupCell = f.cells.filter((c, i) => f.cells.indexOf(c) !== i);
  if (dupCell.length) fail(`${path}.cells`, `格子 ${list([...new Set(dupCell)])} 用了不止一次：每组一个格子`);
  if (!asset.layout) fail(`${path}.cells`, '分面的面板放在网格的格子里：图示里要有 layout');
  else {
    const cells = Object.keys(asset.layout.cells ?? {});
    const missing = f.cells.filter((c) => !cells.includes(c));
    if (missing.length) fail(`${path}.cells`, `layout 里没有格子 ${list(missing)}（有：${list(cells)}）`);
  }

  // ---- the table and its groups ------------------------------------------------------
  if (f.by !== undefined) {
    if (typeof f.by !== 'string') fail(`${path}.by`, '写数据里文字列的名字（组名所在的列）');
    else if (typeof f.data !== 'string') fail(`${path}.data`, '写了 by，要写按组拆分的数据表的名字');
    else {
      const table = asset.data?.[f.data];
      const col = table?.columns[f.by];
      if (!table) fail(`${path}.data`, `没有名为 ${f.data} 的数据（有：${list(Object.keys(asset.data ?? {}))}）`);
      else if (!col) fail(`${path}.by`, `数据 ${f.data} 里没有 "${f.by}" 列（有：${list(Object.keys(table.columns))}）`);
      else if (col.unit !== 'text') fail(`${path}.by`, `"${f.by}" 要是文字列（组名）`);
      else {
        const present = new Set(col.text ?? []);
        const unknown = groups.filter((g) => !present.has(g));
        if (unknown.length) fail(`${path}.groups`, `数据 ${f.data} 的 "${f.by}" 列里没有组 ${list(unknown)}（有：${list([...present].slice(0, 12))}）`);
      }
    }
  } else if (f.data !== undefined && typeof f.data !== 'string') fail(`${path}.data`, '写数据表的名字');

  // ---- frame, share, objects, fits -----------------------------------------------------
  const mapFacet = isObj(f.frame) && 'projection' in f.frame;
  if (mapFacet) {
    // a map per panel: the same projection and extent in every cell (a group may change them through over.frame)
    const bad = Object.keys(f.frame).filter((k) => !['projection', 'lon', 'lat'].includes(k));
    if (bad.length) fail(`${path}.frame`, `地图分面的坐标系只写 projection、lon、lat（格子由 cells 给，不写 ${list(bad)}）`);
    if (f.share !== undefined) fail(`${path}.share`, '地图分面没有可共享的轴：每个面板的经纬范围都写在 frame 里');
  } else if (!isObj(f.frame) || !isObj((f.frame as { x?: unknown }).x) || !isObj((f.frame as { y?: unknown }).y))
    fail(`${path}.frame`, "写每个面板的坐标系：{ x: { range: [下限, 上限] }, y: { range: […] } }，或地图 { projection, lon, lat }（格子由 cells 给，不写 cell）");
  else {
    const bad = Object.keys(f.frame).filter((k) => !['x', 'y', 'fit'].includes(k));
    if (bad.length) fail(`${path}.frame`, `面板坐标系只写 x、y、fit（格子由 cells 给，不写 ${list(bad)}）`);
  }
  if (f.share !== undefined && (!isObj(f.share) || Object.keys(f.share).some((k) => k !== 'x' && k !== 'y')))
    fail(`${path}.share`, '写成 { x: true } 或 { y: true }：第一个以后的面板用第一个面板的轴');
  if (!isObj(f.objects)) {
    fail(`${path}.objects`, '写每个面板要画的对象：{ 名字: 对象 }');
    return null;
  }
  const objKeys = Object.keys(f.objects);
  const fitKeys = Object.keys(isObj(f.fits) ? f.fits : {});
  if (f.fits !== undefined && !isObj(f.fits)) fail(`${path}.fits`, '写成 { 名字: fit({ … }) }');
  for (const k of objKeys) if (k.includes('·')) fail(`${path}.objects.${k}`, '名字里不要用 ·（生成的名字是 名字·组名）');
  for (const k of fitKeys) if (!FIT_NAME.test(k)) fail(`${path}.fits.${k}`, `"${k}" 不能作为拟合名：只能用字母、数字和下划线，并以字母开头`);
  const both = objKeys.filter((k) => fitKeys.includes(k));
  if (both.length) fail(path, `${list(both)} 既是对象又是拟合：[[@${both[0]}]] 不知道指哪个，换个名字`);

  // ---- vars ---------------------------------------------------------------------------
  const vars = f.vars ?? {};
  if (!isObj(vars)) fail(`${path}.vars`, '写成 { 名字: { 组名: 值 } }');
  else
    for (const [v, m] of Object.entries(vars)) {
      const p = `${path}.vars.${v}`;
      if (!VAR_NAME.test(v) || BUILTIN.has(v) || v === 'first') {
        fail(p, BUILTIN.has(v) || v === 'first' ? `"${v}" 是分面自带的名字（group、index、cell、frame），换一个` : `"${v}" 不能作为名字：只能用字母、数字和下划线，并以字母开头`);
        continue;
      }
      if (!isObj(m)) {
        fail(p, '写成 { 组名: 值 }，每组一个');
        continue;
      }
      const unknown = Object.keys(m).filter((g) => !groups.includes(g));
      const missing = groups.filter((g) => !(g in m));
      if (unknown.length) fail(p, `没有组 ${list(unknown)}（组：${list(groups)}）`);
      if (missing.length) fail(p, `没有给组 ${list(missing)} 值`);
      for (const [g, val] of Object.entries(m)) if (typeof val !== 'string' && !(typeof val === 'number' && Number.isFinite(val))) fail(`${p}.${g}`, '值写数或文字');
    }

  // ---- over ---------------------------------------------------------------------------
  const over = f.over ?? {};
  if (!isObj(over)) fail(`${path}.over`, '写成 { frame: { 组名: 改动 }, objects: { 名字: { 组名: 改动 } }, fits: { … } }');
  else {
    const bad = Object.keys(over).filter((k) => !['frame', 'objects', 'fits'].includes(k));
    if (bad.length) fail(`${path}.over`, `不认识 ${list(bad)}（可以写 frame、objects、fits）`);
    const checkGroups = (p: string, m: unknown, whole = false) => {
      if (!isObj(m)) return fail(p, '写成 { 组名: 改动 }');
      const unknown = Object.keys(m).filter((g) => !groups.includes(g));
      if (unknown.length) fail(p, `没有组 ${list(unknown)}（组：${list(groups)}）`);
      // an object of the facet may be left out of one group's panel: { 组名: null }
      for (const [g, patch] of Object.entries(m)) if (!isObj(patch) && !(whole && patch === null)) fail(`${p}.${g}`, whole ? '改动写成 { 属性: 新值 }（属性写 null 删掉这个属性；整个写 null 表示这一组不画这个对象）' : '改动写成 { 属性: 新值 }（null 表示删掉）');
    };
    if (over.frame !== undefined) {
      checkGroups(`${path}.over.frame`, over.frame);
      // a shared axis comes from the first panel: changing it on another panel would be silently lost
      if (isObj(over.frame))
        for (const [g, patch] of Object.entries(over.frame))
          for (const ax of ['x', 'y'] as const)
            if (g !== groups[0] && isObj(patch) && ax in patch && f.share?.[ax])
              fail(`${path}.over.frame.${g}.${ax}`, `share.${ax} 让组 ${g} 用第一个面板（${groups[0]}）的 ${ax} 轴：改第一个面板的，或不要共享`);
    }
    for (const [part, keys] of [['objects', objKeys], ['fits', fitKeys]] as const) {
      const m = over[part];
      if (m === undefined) continue;
      if (!isObj(m)) {
        fail(`${path}.over.${part}`, '写成 { 名字: { 组名: 改动 } }');
        continue;
      }
      for (const [k, per] of Object.entries(m)) {
        if (!keys.includes(k)) fail(`${path}.over.${part}.${k}`, `分面的 ${part} 里没有 ${k}（有：${list(keys)}）`);
        else checkGroups(`${path}.over.${part}.${k}`, per, part === 'objects');
      }
    }
  }
  if (!ok) return null;

  // ---- expand -------------------------------------------------------------------------
  const first = facetFrameId(name, groups[0]);
  const frames: Record<string, unknown> = {};
  const objects: Record<string, DiagramObject> = {};
  const fits: Record<string, FitSpec> = {};
  const local: Record<string, string[]> = Object.fromEntries(objKeys.map((k) => [k, [] as string[]]));

  groups.forEach((g, k) => {
    const frameId = facetFrameId(name, g);
    const subst = (v: string, p: string): string | number => {
      const value = (t: string): string | number | undefined => {
        if (t === 'group') return g;
        if (t === 'index') return k + 1;
        if (t === 'cell') return f.cells[k];
        if (t === 'frame') return frameId;
        if (t.startsWith('@')) {
          const key = t.slice(1);
          if (objKeys.includes(key)) return facetObjectId(key, g);
          if (fitKeys.includes(key)) return facetFitId(key, g);
          return undefined;
        }
        return isObj(vars) && Object.hasOwn(vars, t) ? (vars as Record<string, Record<string, string | number>>)[t][g] : undefined;
      };
      const whole = /^\[\[([^[\]]*)\]\]$/.exec(v);
      if (whole) {
        const x = value(whole[1]);
        if (x === undefined) return unknownToken(whole[1], p), v;
        return x;
      }
      return v.replace(TOKEN, (m, t: string) => {
        const x = value(t);
        if (x === undefined) {
          unknownToken(t, p);
          return m;
        }
        return String(x);
      });
    };
    const unknownToken = (t: string, p: string) => {
      const names = ['group', 'index', 'cell', 'frame', ...Object.keys(isObj(vars) ? vars : {}), ...[...objKeys, ...fitKeys].map((x) => `@${x}`)];
      fail(p, `不认识 [[${t}]]（可以用：${list(names)}）`);
    };
    /** Fills the templates of a value (strings and keys, recursively). */
    const fill = (v: unknown, p: string): unknown => {
      if (typeof v === 'string') return subst(v, p);
      if (Array.isArray(v)) return v.map((x, i) => fill(x, `${p}[${i}]`));
      if (isObj(v)) {
        const o: Record<string, unknown> = {};
        for (const [key, x] of Object.entries(v)) {
          const nk = key.includes('[[') ? String(subst(key, `${p}.${key}`)) : key;
          if (Object.hasOwn(o, nk)) fail(`${p}.${key}`, `组 ${g} 里 ${nk} 出现了两次`);
          o[nk] = fill(x, `${p}.${nk}`);
        }
        return o;
      }
      return v;
    };
    /** `where` of the group added to anything reading the facet's table. */
    const restrict = (o: Record<string, unknown>, p: string) => {
      if (f.by === undefined || o.data !== f.data) return o;
      const where = o.where;
      if (where !== undefined && !isObj(where)) return o; // reported by where.ts with the object's path
      if (isObj(where) && f.by in where) {
        fail(`${p}.where.${f.by}`, `分面已经按 "${f.by}" 分组（每个面板只读自己组的行），这里不要再写 ${f.by}`);
        return o;
      }
      return { ...o, where: { ...(where ?? {}), [f.by]: g } };
    };

    // the frame
    let fr: Record<string, unknown> = mergePatch({ ...f.frame } as Record<string, unknown>, over.frame?.[g] ?? {});
    fr = fill(fr, `${path}.frame`) as Record<string, unknown>;
    if (k > 0 && f.share?.x) fr.x = { same: first };
    if (k > 0 && f.share?.y) fr.y = { same: first };
    frames[frameId] = { cell: f.cells[k], ...fr };

    for (const key of fitKeys) {
      const p = `${path}.fits.${key}`;
      const base = (f.fits as Record<string, FitSpec>)[key];
      if (!isObj(base)) {
        fail(p, '写成 fit({ data, x, y, model, params })');
        continue;
      }
      let o = mergePatch(base as unknown as Record<string, unknown>, over.fits?.[key]?.[g] ?? {});
      o = restrict(fill(o, p) as Record<string, unknown>, p);
      fits[facetFitId(key, g)] = o as unknown as FitSpec;
    }
    for (const key of objKeys) {
      const p = `${path}.objects.${key}`;
      const base = f.objects[key];
      if (!isObj(base) || typeof (base as { type?: unknown }).type !== 'string') {
        fail(p, '写一个对象，例如 points({ … })');
        continue;
      }
      // left out of this group's panel
      if (over.objects?.[key]?.[g] === null) continue;
      let o = mergePatch(base as unknown as Record<string, unknown>, over.objects?.[key]?.[g] ?? {});
      o = fill(o, p) as Record<string, unknown>;
      // in this group's frame unless it names one
      if (o.frame === undefined) o = { frame: frameId, ...o };
      // a fit of this facet: this group's
      if (typeof o.fit === 'string' && fitKeys.includes(o.fit)) o = { ...o, fit: facetFitId(o.fit, g) };
      o = restrict(o, p);
      const id = facetObjectId(key, g);
      objects[id] = o as unknown as DiagramObject;
      local[key].push(id);
    }
  });
  return ok ? { frames, objects, fits, local } : null;
}

/**
 * Where manual changes of an object's top-level fields are written in the asset: its own entry
 * (['objects', id]), or for an object a facet generated, that group's patch
 * (['facets', facet, 'over', 'objects', key, group]); null if the id is neither.
 */
export function facetEditPath(asset: DiagramAsset, id: string): string[] | null {
  if (asset.objects && id in asset.objects) return ['objects', id];
  const o = facetOrigins(asset)[id];
  return o && o.kind === 'object' ? ['facets', o.facet, 'over', 'objects', o.key, o.group] : null;
}

/** The object as the figure draws it: its own entry, or the facet's copy for its group (templates filled). */
export function effectiveObject(asset: DiagramAsset | undefined, id: string): DiagramObject | undefined {
  if (!asset) return undefined;
  if (asset.objects && id in asset.objects) return asset.objects[id];
  if (!facetOrigins(asset)[id]) return undefined;
  return expandFacets(asset, () => {}).objects[id];
}

/** Writes top-level fields of an object (the asset is changed in place, as the editor's drafts are). */
export function writeObjectFields(asset: DiagramAsset, id: string, changes: Record<string, unknown>): boolean {
  const path = facetEditPath(asset, id);
  if (!path) return false;
  let cur = asset as unknown as Record<string, unknown>;
  for (const k of path) {
    if (!isObj(cur[k])) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  Object.assign(cur, structuredClone(changes));
  return true;
}

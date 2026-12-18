/**
 * Figure layout: a grid of cells, and frames placed in them by `cell` instead of `box`.
 *
 * What lines up is the data area (the axes box, the image), not the outer edge of a panel: tick labels,
 * axis titles, colour bars and panel letters are measured after the fonts are loaded, and every column
 * gets the largest left and right margin of its cells, every row the largest top and bottom margin.
 * The remaining width and height are shared out by the `cols` and `rows` weights, so panels with the
 * same weight get data areas of exactly the same size, and shared edges fall on the same line.
 */
import { mapAspect, type BoxFrameSpec, type CellFrameSpec, type FrameSpec, type MapFrameSpec } from '../expr';

type AnyFrame = FrameSpec | MapFrameSpec;
const isMap = (f: AnyFrame): f is MapFrameSpec => 'projection' in f;
import type { DiagramAsset, LayoutSpec } from './types';

export interface Margins {
  l: number;
  t: number;
  r: number;
  b: number;
}
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export class LayoutError extends Error {}

type CellPos = { r0: number; c0: number; r1: number; c1: number };

export function cellsOf(spec: LayoutSpec): Record<string, CellPos> {
  const rows = spec.rows?.length ?? 1;
  const cols = spec.cols?.length ?? 1;
  const out: Record<string, CellPos> = {};
  for (const [name, at] of Object.entries(spec.cells ?? {})) {
    if (!Array.isArray(at) || (at.length !== 2 && at.length !== 4) || !at.every((v) => Number.isInteger(v))) {
      throw new LayoutError(`layout.cells.${name} 应写成 [行, 列] 或 [行, 列, 跨几行, 跨几列]（从 0 数起的整数）`);
    }
    const [r, c, rs = 1, cs = 1] = at;
    if (r < 0 || c < 0 || rs < 1 || cs < 1 || r + rs > rows || c + cs > cols) {
      throw new LayoutError(`layout.cells.${name}：[${at.join(', ')}] 超出了 ${rows} 行 × ${cols} 列的网格`);
    }
    out[name] = { r0: r, c0: c, r1: r + rs - 1, c1: c + cs - 1 };
  }
  // cells must not overlap
  const names = Object.keys(out);
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      const a = out[names[i]];
      const b = out[names[j]];
      if (a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1) throw new LayoutError(`layout.cells：${names[i]} 和 ${names[j]} 占了同一个格子`);
    }
  return out;
}

const weights = (w: readonly number[] | undefined, what: string) => {
  const list = w ?? [1];
  if (!list.length || !list.every((v) => Number.isFinite(v) && v > 0)) throw new LayoutError(`layout.${what} 应是一组正数（各${what === 'cols' ? '列宽' : '行高'}的比例）`);
  return list;
};

/**
 * Along one direction: where each track's data area starts and ends, given the margins of its cells.
 * Tracks with a `size` (image columns) take exactly that; the others share the rest by weight.
 */
function tracks(total: number, lead: number, trail: number, gap: number, w: readonly number[], before: number[], after: number[], what: string, size: (number | undefined)[] = []) {
  const fixed = lead + trail + gap * (w.length - 1) + before.reduce((s, v) => s + v, 0) + after.reduce((s, v) => s + v, 0);
  if (!(total - fixed > 0)) throw new LayoutError(`${what === 'cols' ? '宽度' : '高度'}不够：刻度、标题、面板字母和间距一共要 ${fixed.toFixed(1)} mm，画幅只有 ${total} mm`);
  let sized = size.reduce<number>((s, v) => s + (v ?? 0), 0);
  const flexible = w.some((_, k) => size[k] === undefined);
  // image columns wider than the page allows (at their rows' full height): they all narrow by the same factor,
  // and their images fit the width instead, with room left above and below (applyLayout says which height fills
  // them); the other columns keep a share by weight, as if the images were flexible too
  if (sized > 0 && total - fixed - sized <= (flexible ? 1e-9 : -1e-9)) {
    const sum = w.reduce((s, v) => s + v, 0);
    const room = flexible ? ((total - fixed) * w.reduce((s, v, k) => s + (size[k] === undefined ? 0 : v), 0)) / sum : total - fixed;
    const k = Math.min(1, room / sized);
    size = size.map((v) => (v === undefined ? v : v * k));
    sized = room;
  }
  const avail = total - fixed - sized;
  const sum = w.reduce((s, v, k) => s + (size[k] === undefined ? v : 0), 0);
  const start: number[] = [];
  const end: number[] = [];
  let x = lead;
  w.forEach((wi, k) => {
    x += before[k];
    start.push(x);
    x += size[k] ?? (avail * wi) / sum;
    end.push(x);
    x += after[k] + gap;
  });
  return { start, end, spare: flexible ? 0 : avail };
}

/**
 * The data area of every cell (page mm), given each cell's margins (what it draws outside its data area).
 * `aspect` (width / height) marks image cells: a column holding only images (each in that one column)
 * is as wide as its images need at their rows' height, so they fill their cells; the other columns share
 * what is left by their `cols` weights.
 */
export function layoutBoxes(
  size: { width: number; height: number },
  spec: LayoutSpec,
  margins: Record<string, Margins>,
  aspect: Record<string, number> = {},
): Record<string, Box> & { [SPARE]?: number } {
  const cells = cellsOf(spec);
  const cw = weights(spec.cols, 'cols');
  const rh = weights(spec.rows, 'rows');
  const [gx, gy] = spec.gap ?? [4, 4];
  const [pl, pt, pr, pb] = spec.margin ?? [1, 1, 1, 1];
  const left = cw.map(() => 0);
  const right = cw.map(() => 0);
  const top = rh.map(() => 0);
  const bottom = rh.map(() => 0);
  for (const [name, p] of Object.entries(cells)) {
    const m = margins[name] ?? { l: 0, t: 0, r: 0, b: 0 };
    left[p.c0] = Math.max(left[p.c0], m.l);
    right[p.c1] = Math.max(right[p.c1], m.r);
    top[p.r0] = Math.max(top[p.r0], m.t);
    bottom[p.r1] = Math.max(bottom[p.r1], m.b);
  }
  const Y = tracks(size.height, pt, pb, gy, rh, top, bottom, 'rows');
  // image-only columns: their width from the images' proportions at their cells' heights
  const colSize: (number | undefined)[] = cw.map((_, c) => {
    const here = Object.entries(cells).filter(([, p]) => p.c0 <= c && c <= p.c1);
    if (!here.length || !here.every(([n, p]) => aspect[n] > 0 && p.c0 === c && p.c1 === c)) return undefined;
    return Math.max(...here.map(([n, p]) => aspect[n] * (Y.end[p.r1] - Y.start[p.r0])));
  });
  const X = tracks(size.width, pl, pr, gx, cw, left, right, 'cols', colSize);
  const out: Record<string, Box> & { [SPARE]?: number } = {};
  for (const [name, p] of Object.entries(cells)) out[name] = { x0: X.start[p.c0], x1: X.end[p.c1], y0: Y.start[p.r0], y1: Y.end[p.r1] };
  if (X.spare > 0) out[SPARE] = X.spare;
  return out;
}

/** Width left over when every column holds images (they are sized by the height). */
export const SPARE = Symbol('spare');

/** Plot frames: room for tick labels and titles before anything is measured. Pictures: none. */
const GUESS_PLOT: Margins = { l: 10, t: 1, r: 1, b: 8 };
const GUESS_IMAGE: Margins = { l: 0, t: 0, r: 0, b: 0 };

export function guessMargins(asset: DiagramAsset): Record<string, Margins> {
  const out: Record<string, Margins> = {};
  for (const spec of Object.values(asset.frames ?? {})) {
    if (!spec || !('cell' in spec) || !spec.cell) continue;
    // maps draw nothing outside their box until they get a graticule's labels: as images
    const g = isMap(spec) || spec.fit === 'contain' ? GUESS_IMAGE : GUESS_PLOT;
    const m = out[spec.cell] ?? { ...GUESS_IMAGE };
    out[spec.cell] = { l: Math.max(m.l, g.l), t: Math.max(m.t, g.t), r: Math.max(m.r, g.r), b: Math.max(m.b, g.b) };
  }
  return out;
}

/** Numeric value of a range end for the aspect ratio of `fit: 'contain'` frames (same units on both axes). */
function rangeLength(r: readonly [string | number, string | number], parse: (v: string | number) => number) {
  return Math.abs(parse(r[1]) - parse(r[0]));
}

/**
 * The asset with every `cell` frame turned into a `box` frame. `fit: 'contain'` frames (images) keep the
 * proportions of their ranges and sit in the top left of their cell's data area.
 */
export function applyLayout(
  asset: DiagramAsset,
  margins: Record<string, Margins>,
  parse: (v: string | number) => number,
): { asset: DiagramAsset; boxes: Record<string, Box>; notes: string[] } {
  const spec = asset.layout!;
  const aspect: Record<string, number> = {};
  for (const f of Object.values(asset.frames ?? {})) {
    if (f && isMap(f) && f.cell) {
      const a = mapAspect(f);
      if (a > 0 && Number.isFinite(a)) aspect[f.cell] = Math.max(aspect[f.cell] ?? 0, a);
      continue;
    }
    if (!f || !('cell' in f) || isMap(f) || f.fit !== 'contain' || !('range' in f.x) || !('range' in f.y)) continue;
    const a = rangeLength(f.x.range, parse) / rangeLength(f.y.range, parse);
    if (a > 0 && Number.isFinite(a)) aspect[f.cell] = Math.max(aspect[f.cell] ?? 0, a);
  }
  const boxes = layoutBoxes(asset.size, spec, margins, aspect);
  const cells = cellsOf(spec);
  const frames: Record<string, AnyFrame> = {};
  const notes: string[] = [];
  // the data-area heights of all rows, for the height that would make an image fill its cell
  const rh = spec.rows ?? [1];
  const all = rh.reduce((a, v) => a + v, 0);
  for (const [name, f] of Object.entries(asset.frames ?? {})) {
    if (!f || !('cell' in f) || !f.cell) {
      frames[name] = f;
      continue;
    }
    if (isMap(f)) {
      // a map: as large as the cell allows in its own proportions, top left
      const { cell, ...mrest } = f;
      const bm = boxes[cell!];
      if (!bm) throw new LayoutError(`frames.${name}：layout 里没有名为 ${cell} 的格子（有：${Object.keys(boxes).join('、')}）`);
      const a = mapAspect(f);
      const k = Math.min(bm.x1 - bm.x0, (bm.y1 - bm.y0) * a);
      frames[name] = { ...mrest, box: [bm.x0, bm.y0, k, k / a] } as MapFrameSpec;
      // a map that does not fill its cell: the height that would (as for images; rows scale together)
      const spareH = bm.y1 - bm.y0 - k / a;
      const spareW = bm.x1 - bm.x0 - k;
      const pm = cells[cell!];
      const shareM = rh.slice(pm.r0, pm.r1 + 1).reduce((s0, v) => s0 + v, 0) / all;
      const Hm = asset.size.height;
      const fm = (v: number) => Number(v.toFixed(1)).toString();
      if (spareH > 0.3) notes.push(`地图坐标系 ${name} 在格子 ${cell} 里上下空出 ${fm(spareH)} mm：画幅高度改为 ${fm(Hm - spareH / shareM)} mm 正好填满`);
      else if (spareW > 0.3) notes.push(`地图坐标系 ${name} 在格子 ${cell} 里左右空出 ${fm(spareW)} mm：画幅高度改为 ${fm(Hm + ((bm.x1 - bm.x0) / a - (bm.y1 - bm.y0)) / shareM)} mm 正好填满，或调小这一列的 cols 比例`);
      continue;
    }
    const { cell, fit, ...rest } = f as CellFrameSpec;
    const b = boxes[cell];
    if (!b) throw new LayoutError(`frames.${name}：layout 里没有名为 ${cell} 的格子（有：${Object.keys(boxes).join('、')}）`);
    let w = b.x1 - b.x0;
    let h = b.y1 - b.y0;
    if (fit === 'contain') {
      const xs = 'range' in rest.x ? rangeLength(rest.x.range, parse) : NaN;
      const ys = 'range' in rest.y ? rangeLength(rest.y.range, parse) : NaN;
      if (!(xs > 0 && ys > 0)) throw new LayoutError(`frames.${name}：fit: 'contain' 需要 x、y 都写 range`);
      const k = Math.min(w / xs, h / ys);
      const spare = { w: w - xs * k, h: h - ys * k };
      w = xs * k;
      h = ys * k;
      // the image does not fill its cell: say which figure height makes it fit exactly (rows scale together)
      const p = cells[cell];
      const share = rh.slice(p.r0, p.r1 + 1).reduce((a, v) => a + v, 0) / all;
      const H = asset.size.height;
      const fmt = (v: number) => Number(v.toFixed(1)).toString();
      if (spare.h > 0.3) notes.push(`图像坐标系 ${name} 在格子 ${cell} 里上下空出 ${fmt(spare.h)} mm：画幅高度改为 ${fmt(H - spare.h / share)} mm 正好填满`);
      else if (spare.w > 0.3) {
        const grow = ((ys * (b.x1 - b.x0)) / xs - (b.y1 - b.y0)) / share;
        notes.push(`图像坐标系 ${name} 在格子 ${cell} 里左右空出 ${fmt(spare.w)} mm：画幅高度改为 ${fmt(H + grow)} mm 正好填满，或调小这一列的 cols 比例`);
      }
    }
    frames[name] = { ...rest, box: [b.x0, b.y0, w, h] } as BoxFrameSpec;
  }
  const spare = boxes[SPARE];
  if (spare && spare > 0.3) {
    const fmt = (v: number) => Number(v.toFixed(1)).toString();
    notes.push(`所有列都是图像，右边空出 ${fmt(spare)} mm：把画幅高度调大一些，图像会按比例变宽`);
  }
  return { asset: { ...asset, frames: frames as DiagramAsset['frames'] }, boxes, notes };
}

/** How far each cell's drawing reaches outside its data area. */
export function measureMargins(
  asset: DiagramAsset,
  cellBoxes: Record<string, Box>,
  scene: { boxes: Record<string, Box>; texts?: { id: string; box: Box }[] },
  placed: DiagramAsset['frames'] = {},
): Record<string, Margins> {
  // a cell holding only `fit: 'contain'` images: what is drawn around them is measured from the images'
  // own boxes (they sit top left and may not fill the cell), so labels under an image that does not reach
  // the cell's bottom still count, and the height the layout suggests leaves room for them
  const boxes: Record<string, Box> = { ...cellBoxes };
  const fitted: Record<string, Box | null> = {};
  for (const [name, f] of Object.entries(asset.frames ?? {})) {
    if (!f || !('cell' in f) || !f.cell || !boxes[f.cell]) continue;
    const p = placed?.[name] as { box?: readonly number[] } | undefined;
    if (isMap(f) || f.fit !== 'contain' || !p?.box) {
      fitted[f.cell] = null;
      continue;
    }
    if (fitted[f.cell] === null) continue;
    const [x, y, w, h] = p.box;
    const r = fitted[f.cell];
    fitted[f.cell] = r ? { x0: Math.min(r.x0, x), y0: Math.min(r.y0, y), x1: Math.max(r.x1, x + w), y1: Math.max(r.y1, y + h) } : { x0: x, y0: y, x1: x + w, y1: y + h };
  }
  for (const [cell, b] of Object.entries(fitted)) if (b) boxes[cell] = b;
  const cellOfFrame: Record<string, string> = {};
  for (const [name, f] of Object.entries(asset.frames ?? {})) if (f && 'cell' in f && f.cell) cellOfFrame[name] = f.cell;
  // an inset belongs to the cell of the frame it is in (what it draws past that cell's box counts there)
  for (let round = 0; round < 8; round++)
    for (const [name, f] of Object.entries(asset.frames ?? {})) if (f && 'inset' in f && f.inset && cellOfFrame[f.inset.in]) cellOfFrame[name] = cellOfFrame[f.inset.in];
  const reach: Record<string, Box> = {};
  const add = (cell: string | undefined, b: Box | undefined) => {
    if (!cell || !b || !boxes[cell]) return;
    const r = reach[cell];
    reach[cell] = r ? { x0: Math.min(r.x0, b.x0), y0: Math.min(r.y0, b.y0), x1: Math.max(r.x1, b.x1), y1: Math.max(r.y1, b.y1) } : { ...b };
  };
  for (const [id, o] of Object.entries(asset.objects ?? {})) {
    if (!o) continue;
    // a zoom's lines run to another cell: they are not part of either
    if (o.type === 'zoom') continue;
    if (o.type === 'panelLabels') {
      // each letter belongs to the cell of the panel it names
      // the texts in drawing order: each panel's letter, then its title when it has one
      const texts = (scene.texts ?? []).filter((t) => t.id === id);
      const titles = (o as { titles?: (string | null)[] }).titles;
      let at = 0;
      o.of.forEach((target, k) => {
        const t = asset.objects[target] as { frame?: string } | undefined;
        // a letter naming a frame directly belongs to that frame's cell (and so does its title)
        const cell = t?.frame ? cellOfFrame[t.frame] : !t ? cellOfFrame[target] : undefined;
        add(cell, texts[at++]?.box);
        if (titles?.[k]) add(cell, texts[at++]?.box);
      });
      continue;
    }
    const frame = (o as { frame?: string }).frame;
    if (frame) add(cellOfFrame[frame], scene.boxes[id]);
  }
  const out: Record<string, Margins> = {};
  for (const [cell, b] of Object.entries(boxes)) {
    const r = reach[cell];
    out[cell] = r ? { l: Math.max(0, b.x0 - r.x0), t: Math.max(0, b.y0 - r.y0), r: Math.max(0, r.x1 - b.x1), b: Math.max(0, r.y1 - b.y1) } : { l: 0, t: 0, r: 0, b: 0 };
  }
  return out;
}

/** Distances (mm) from each axes object's box edge to its titles, by side. */
export type TitleOffsets = Record<string, Partial<Record<'left' | 'right' | 'top' | 'bottom', number>>>;

/**
 * Axis titles that should line up: for each column, the left (right) titles of the axes whose cells start
 * (end) there get the largest distance any of them needs; for each row, the bottom (top) titles likewise.
 * Only where at least two titles share the line.
 */
export function measureTitles(asset: DiagramAsset, compiled: DiagramAsset, anchors: Record<string, [number, number]>): TitleOffsets {
  const cells = cellsOf(asset.layout!);
  const groups = new Map<string, { id: string; side: 'left' | 'right' | 'top' | 'bottom'; d: number }[]>();
  for (const [id, o] of Object.entries(asset.objects ?? {})) {
    if (!o || o.type !== 'axes' || !o.frame) continue;
    const spec = asset.frames?.[o.frame];
    const placed = compiled.frames?.[o.frame];
    if (!spec || !('cell' in spec) || !spec.cell || isMap(spec) || !placed || !('box' in placed) || !placed.box) continue;
    const p = cells[spec.cell];
    if (!p) continue;
    const [bx, by, bw, bh] = placed.box as readonly number[];
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const a = anchors[`${id}.${side}Title`];
      if (!a) continue;
      const d = side === 'left' ? bx - a[0] : side === 'right' ? a[0] - (bx + bw) : side === 'top' ? by - a[1] : a[1] - (by + bh);
      const key = side === 'left' ? `c${p.c0}L` : side === 'right' ? `c${p.c1}R` : side === 'top' ? `r${p.r0}T` : `r${p.r1}B`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push({ id, side, d });
    }
  }
  const out: TitleOffsets = {};
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const d = Math.max(...list.map((t) => t.d));
    for (const t of list) (out[t.id] ??= {})[t.side] = d;
  }
  return out;
}

export function sameTitles(a: TitleOffsets, b: TitleOffsets, tol = 1e-6) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys)
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const p = a[k]?.[side];
      const q = b[k]?.[side];
      if ((p === undefined) !== (q === undefined) || (p !== undefined && Math.abs(p - q!) > tol)) return false;
    }
  return true;
}

/** The objects with the title distances written into their axes. */
export function withTitles(asset: DiagramAsset, titles: TitleOffsets): DiagramAsset {
  if (!Object.keys(titles).length) return asset;
  const objects = { ...asset.objects };
  for (const [id, sides] of Object.entries(titles)) {
    const o = objects[id];
    if (!o || o.type !== 'axes') continue;
    const x = o.x && (sides.bottom ?? sides.top) !== undefined ? { ...o.x, titleOffset: sides.bottom ?? sides.top } : o.x;
    const y = o.y && (sides.left ?? sides.right) !== undefined ? { ...o.y, titleOffset: sides.left ?? sides.right } : o.y;
    objects[id] = { ...o, x, y };
  }
  return { ...asset, objects };
}

export function sameMargins(a: Record<string, Margins>, b: Record<string, Margins>, tol = 1e-6) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    const p = a[k] ?? { l: 0, t: 0, r: 0, b: 0 };
    const q = b[k] ?? { l: 0, t: 0, r: 0, b: 0 };
    if (Math.abs(p.l - q.l) > tol || Math.abs(p.t - q.t) > tol || Math.abs(p.r - q.r) > tol || Math.abs(p.b - q.b) > tol) return false;
  }
  return true;
}

/**
 * The asset with every `inset` frame turned into a `box` frame inside its parent's box (which must be a
 * placed plot frame: a `box`, a laid-out `cell`, or another inset).
 */
export function resolveInsets(asset: DiagramAsset, err: (path: string, message: string) => void, parse: (v: string | number) => number): DiagramAsset {
  const given = asset.frames ?? {};
  if (!Object.values(given).some((f) => f && 'inset' in f)) return asset;
  const frames: Record<string, AnyFrame> = { ...given };
  const busy = new Set<string>();
  const resolve = (name: string): { box: readonly number[] } | null => {
    const f = frames[name];
    if (!f) return null;
    if ('box' in f && f.box) return f as { box: readonly number[] };
    if (!('inset' in f)) return null;
    const p = `frames.${name}.inset`;
    if (busy.has(name)) {
      err(`${p}.in`, 'inset 绕成了一个圈');
      return null;
    }
    busy.add(name);
    const spec = f.inset;
    const parent = spec && typeof spec.in === 'string' ? resolve(spec.in) : null;
    if (!parent || !spec) {
      err(`${p}.in`, `${JSON.stringify(spec?.in)} 不是已放好的数据坐标系（frame({ box }) 或 layout 的 cell）`);
      return null;
    }
    const b = spec.box;
    if (!Array.isArray(b) || (b.length !== 3 && b.length !== 4) || !b.every((v) => typeof v === 'number' && v >= 0 && v <= 1)) {
      err(`${p}.box`, 'box 是父坐标系框内的 [左, 上, 宽, 高]，都是 0–1 的比例（从左上角量起），例如 [0.6, 0.05, 0.35, 0.4]');
      return null;
    }
    const [l, t, w, h] = b as number[];
    if (l + w > 1 + 1e-9 || (h !== undefined && t + h > 1 + 1e-9)) err(`${p}.box`, '插图超出了父坐标系的框');
    const [L, T, W, H] = parent.box;
    let wmm = w * W;
    let hmm: number;
    if (isMap(f)) {
      // a map: its own proportions, within w × h when the height is given
      const a = mapAspect(f);
      hmm = wmm / a;
      if (h !== undefined && hmm > h * H) {
        hmm = h * H;
        wmm = hmm * a;
      }
      if (t * H + hmm > H + 1e-9) err(`${p}.box`, `地图插图高 ${hmm.toFixed(1)} mm，超出了父坐标系的框`);
      const { inset: _drop, ...mrest } = f;
      const mapPlaced = { ...mrest, box: [L + l * W, T + t * H, wmm, hmm] } as MapFrameSpec & { box: readonly number[] };
      frames[name] = mapPlaced;
      return mapPlaced;
    }
    const g = f as Extract<AnyFrame, { inset: unknown; x: unknown }>;
    if (g.fit === 'contain') {
      const xs = 'range' in g.x ? rangeLength(g.x.range, parse) : NaN;
      const ys = 'range' in g.y ? rangeLength(g.y.range, parse) : NaN;
      if (!(xs > 0 && ys > 0)) {
        err(p, "fit: 'contain' 需要 x、y 都写 range");
        return null;
      }
      hmm = (wmm * ys) / xs;
      // a height given too: as large as fits in w × h
      if (h !== undefined && hmm > h * H) {
        hmm = h * H;
        wmm = (hmm * xs) / ys;
      }
      if (t * H + hmm > H + 1e-9) err(`${p}.box`, `插图按图像比例高 ${hmm.toFixed(1)} mm，超出了父坐标系的框`);
    } else if (h === undefined) {
      err(`${p}.box`, '要写四个数 [左, 上, 宽, 高]（只有图像 fit: contain 可以不写高）');
      return null;
    } else hmm = h * H;
    const placed: BoxFrameSpec = { box: [L + l * W, T + t * H, wmm, hmm], x: g.x, y: g.y };
    frames[name] = placed;
    return placed;
  };
  for (const [name, f] of Object.entries(given)) if (f && 'inset' in f) resolve(name);
  // insets that could not be placed are left out (their error is reported)
  for (const [name, f] of Object.entries(frames)) if (f && 'inset' in f) delete frames[name];
  return { ...asset, frames };
}

/**
 * `stages`: tinted bands behind a figure, one per stage of a pipeline (columns, or rows), each named in bold at its
 * foot (or head) — the way many method figures group their parts instead of dashed frames. Written out before
 * compiling as rectangles drawn beneath everything (first in the drawing order, `backdrop`) and their names as labels.
 * Lines and text may cross a band; connectors routed with 'auto' go across them, not around.
 */
import type { DiagramAsset, DiagramObject } from './types';

export interface StagesSpec {
  type: 'stages';
  /** Bands side by side ('columns', default) or one above the other ('rows'). */
  dir?: 'columns' | 'rows';
  /** The bands' boundaries along the page, mm (n + 1 numbers, increasing, for n bands). */
  edges: number[];
  /** How far the bands reach across, mm (default: the whole page). */
  extent?: [number, number];
  /** One colour per band. */
  fills: string[];
  /** One name per band ('' for none). */
  texts?: string[];
  /** Where the names go: 'bottom' (default) or 'top' (columns); 'left' (default) or 'right' (rows). */
  textAt?: 'bottom' | 'top' | 'left' | 'right';
  size?: number;
  weight?: number;
  color?: string;
  /** mm between bands (default 0: bands touch). */
  gap?: number;
  radius?: number;
  opacity?: number;
  aux?: boolean;
}

const num = (x: unknown) => typeof x === 'number' && Number.isFinite(x);

/** The objects with each `stages` written out as rectangles and labels, the rectangles first (drawn beneath). */
export function expandStages(asset: DiagramAsset, err: (path: string, msg: string) => void): DiagramAsset {
  const objects = (asset.objects ?? {}) as Record<string, DiagramObject>;
  if (!Object.values(objects).some((o) => (o as { type?: string }).type === 'stages')) return asset;
  const under: Record<string, DiagramObject> = {};
  const rest: Record<string, DiagramObject> = {};
  const W = asset.size.width;
  const H = asset.size.height;
  for (const [id, o] of Object.entries(objects)) {
    if ((o as { type?: string }).type !== 'stages') {
      rest[id] = o;
      continue;
    }
    const s = o as unknown as StagesSpec;
    const path = `objects.${id}`;
    if (asset.size.unit !== 'mm') {
      err(path, 'stages 只用于以 mm 为单位的图');
      continue;
    }
    const cols = (s.dir ?? 'columns') === 'columns';
    const e = s.edges;
    if (!Array.isArray(e) || e.length < 2 || !e.every(num) || e.some((x, k) => k > 0 && x <= e[k - 1])) {
      err(`${path}.edges`, 'edges 写 n + 1 个递增的数（mm），给 n 段的边界');
      continue;
    }
    const n = e.length - 1;
    if (!Array.isArray(s.fills) || s.fills.length !== n) {
      err(`${path}.fills`, `fills 要给每一段一个颜色（${n} 个）`);
      continue;
    }
    if (s.texts !== undefined && (!Array.isArray(s.texts) || s.texts.length !== n)) {
      err(`${path}.texts`, `texts 要给每一段一个名字（${n} 个，不要名字的写 ''）`);
      continue;
    }
    const across = s.extent ?? [0, cols ? H : W];
    if (!Array.isArray(across) || across.length !== 2 || !across.every(num) || across[1] <= across[0]) {
      err(`${path}.extent`, 'extent 写 [起, 止]（mm），止大于起');
      continue;
    }
    const textAt = s.textAt ?? (cols ? 'bottom' : 'left');
    if (cols ? !['bottom', 'top'].includes(textAt) : !['left', 'right'].includes(textAt)) {
      err(`${path}.textAt`, cols ? "竖排的段，名字写在 'bottom' 或 'top'" : "横排的段，名字写在 'left' 或 'right'");
      continue;
    }
    const gap = s.gap ?? 0;
    const pad = 1.5;
    for (let k = 0; k < n; k++) {
      const a = e[k] + (k > 0 ? gap / 2 : 0);
      const b = e[k + 1] - (k < n - 1 ? gap / 2 : 0);
      const [c0, c1] = across;
      const box = cols ? [a, c0, b, c1] : [c0, a, c1, b];
      const mm = (v: number) => `${Number(v.toFixed(4))} mm`;
      under[`${id}·${k}`] = {
        type: 'rect',
        center: [mm((box[0] + box[2]) / 2), mm((box[1] + box[3]) / 2)],
        size: [mm(box[2] - box[0]), mm(box[3] - box[1])],
        fill: s.fills[k],
        stroke: 'none',
        width: 0,
        ...(s.radius !== undefined ? { radius: mm(s.radius) } : {}),
        ...(s.opacity !== undefined ? { opacity: s.opacity } : {}),
        ...(s.aux ? { aux: true } : {}),
        overlap: true,
        backdrop: true,
      } as unknown as DiagramObject;
      const t = s.texts?.[k];
      if (t) {
        const at =
          textAt === 'bottom' ? [box[0] + pad, box[3] - pad] : textAt === 'top' ? [box[0] + pad, box[1] + pad] : textAt === 'left' ? [box[0] + pad, box[1] + pad] : [box[2] - pad, box[1] + pad];
        rest[`${id}·t${k}`] = {
          type: 'label',
          at: [mm(at[0]), mm(at[1])],
          text: t,
          anchor: textAt === 'right' ? 'end' : 'start',
          baseline: textAt === 'bottom' ? 'bottom' : 'top',
          weight: s.weight ?? 700,
          ...(s.size !== undefined ? { size: s.size } : {}),
          ...(s.color !== undefined ? { color: s.color } : {}),
          ...(s.aux ? { aux: true } : {}),
        } as unknown as DiagramObject;
      }
    }
  }
  return { ...asset, objects: { ...under, ...rest } };
}

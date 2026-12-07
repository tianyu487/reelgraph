/**
 * Audits of a finished figure, adapted from two open skills for publication figures:
 *
 * - text collisions (nature-figure's audit_figure_collisions.py, Yuan1z0825/nature-skills,
 *   Apache-2.0): text crossed by another object's line, text over another object's text, text cut
 *   off at the page edge. These are mistakes; the figure reports them as a failed check.
 * - colour (scientific-visualization's palette_audit.py, K-Dense-AI/scientific-agent-skills, MIT):
 *   WCAG contrast of text against the white page (4.5:1 for normal text), and pairs of data colours
 *   that are hard to tell apart in grayscale (CIE L* closer than 10) or for deuteranopes (simulated
 *   after Machado, Oliveira & Fernandes 2009, severity 1; CIE76 ΔE below 10). These are screens,
 *   not standards: they are reported as suggestions.
 *
 * Both work on the scene ReelGraph drew, so they see exactly what is exported.
 */
import type { Box, Item, Scene } from './build';

/** A piece of text as drawn: its object, its box on the page (mm) and its words. */
export interface TextRecord {
  id: string;
  box: Box;
  content: string;
}

type Seg = [number, number, number, number];

/** Straight segments of path data (M, L, H, V, Z; arcs and curves are left out). */
export function segmentsOf(d: string): Seg[] {
  const out: Seg[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  for (const m of d.matchAll(/([MLHVZACQS])([^MLHVZACQS]*)/gi)) {
    const a = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    switch (m[1]) {
      case 'M':
        x = sx = a[0];
        y = sy = a[1];
        // a moveto with more pairs continues as lineto
        for (let i = 2; i + 1 < a.length; i += 2) {
          out.push([x, y, a[i], a[i + 1]]);
          x = a[i];
          y = a[i + 1];
        }
        break;
      case 'L':
        for (let i = 0; i + 1 < a.length; i += 2) {
          out.push([x, y, a[i], a[i + 1]]);
          x = a[i];
          y = a[i + 1];
        }
        break;
      case 'H':
        out.push([x, y, a[0], y]);
        x = a[0];
        break;
      case 'V':
        out.push([x, y, x, a[0]]);
        y = a[0];
        break;
      case 'Z':
      case 'z':
        out.push([x, y, sx, sy]);
        x = sx;
        y = sy;
        break;
      case 'A':
        x = a[5];
        y = a[6];
        break;
      default:
        // curves: only the end point is followed
        x = a[a.length - 2];
        y = a[a.length - 1];
    }
  }
  return out;
}

/** Whether a segment passes through the inside of a rectangle (Liang–Barsky). */
function segmentHitsBox([x0, y0, x1, y1]: Seg, b: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const clip = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, x0 - b.x0) && clip(dx, b.x1 - x0) && clip(-dy, y0 - b.y0) && clip(dy, b.y1 - y0) && t0 < t1;
}

/** A fill that hides what is under it: a colour without transparency. */
const isOpaque = (fill: string | undefined) =>
  !!fill && fill !== 'none' && fill !== 'transparent' && !/^#[0-9a-f]{4}$|^#[0-9a-f]{8}$|^rgba|^hsla/i.test(fill.trim());
const shrink = (b: Box, by: number): Box => ({ x0: b.x0 + by, y0: b.y0 + by, x1: b.x1 - by, y1: b.y1 - by });
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Text collisions on the page. `exempt`: objects allowed to overlap (their text and their lines).
 * Text boxes are shrunk by 0.1 mm before testing, so text that only touches a line does not count.
 * A line drawn under an opaque filled shape (a block over a dashed guide) does not cross text lying
 * wholly inside that shape: on the page it is hidden there.
 */
export function textCollisions(scene: Scene, exempt: Set<string> = new Set()): string[] {
  const texts = (scene.texts ?? []).filter((t) => !exempt.has(t.id) && t.content.trim());
  const found: string[] = [];
  const name = (t: TextRecord) => `"${t.content.length > 16 ? `${t.content.slice(0, 16)}…` : t.content}"（${t.id}）`;
  // lines of other objects
  // (copies made by repeat carry a plain translate; text glyphs and formulas carry other transforms)
  const shiftOf = (t: string | undefined): [number, number] | null => {
    if (!t) return [0, 0];
    const m = /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(t);
    return m ? [Number(m[1]), Number(m[2])] : null;
  };
  const segsOf = (i: Item) => {
    const [tx, ty] = shiftOf(i.transform)!;
    return segmentsOf(i.d!).map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg);
  };
  const strokes = scene.items
    .map((i: Item, order) => ({ i, order }))
    .filter(({ i }) => !i.aux && i.d && !i.text && shiftOf(i.transform) && i.stroke && i.stroke !== 'none' && (i.width ?? 0) > 0 && !exempt.has(i.id))
    .map(({ i, order }) => {
      const segs = segsOf(i);
      const xs = segs.flatMap((s) => [s[0], s[2]]);
      const ys = segs.flatMap((s) => [s[1], s[3]]);
      return { id: i.id, order, segs, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
    })
    .filter((s) => s.segs.length);
  // Opaque filled shapes made of straight edges (rects, polygons): a line drawn before one of them is
  // hidden where the shape covers it, so text lying wholly inside the shape is not crossed by it.
  const covers = scene.items
    .map((i: Item, order) => ({ i, order }))
    .filter(({ i }) => i.d && !i.text && !i.aux && shiftOf(i.transform) && isOpaque(i.fill) && (i.opacity ?? 1) >= 1 && !/[ACQS]/i.test(i.d))
    .map(({ i, order }) => ({ order, segs: segsOf(i) }))
    .filter((c) => c.segs.length >= 3);
  const inside = (x: number, y: number, segs: Seg[]) => {
    let odd = false;
    for (const [x0, y0, x1, y1] of segs) if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
    return odd;
  };
  const hiddenUnder = (order: number, b: Box) =>
    covers.some(
      (c) =>
        c.order > order &&
        [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].every(([x, y]) => inside(x, y, c.segs)) &&
        !c.segs.some((g) => segmentHitsBox(g, b)),
    );
  for (const t of texts) {
    const b = shrink(t.box, 0.1);
    if (!(b.x1 > b.x0 && b.y1 > b.y0)) continue;
    if (t.box.x0 < -0.05 || t.box.y0 < -0.05 || t.box.x1 > scene.width + 0.05 || t.box.y1 > scene.height + 0.05) {
      found.push(`${name(t)} 超出画幅`);
      continue;
    }
    const crossing = new Set<string>();
    for (const s of strokes) {
      if (s.id === t.id || crossing.has(s.id) || !overlaps(s.box, b)) continue;
      if (s.segs.some((g) => segmentHitsBox(g, b)) && !hiddenUnder(s.order, b)) crossing.add(s.id);
    }
    if (crossing.size) found.push(`${name(t)} 被 ${[...crossing].join('、')} 的线条穿过`);
  }
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i];
      const c = texts[j];
      if (a.id === c.id) continue;
      if (overlaps(shrink(a.box, 0.1), shrink(c.box, 0.1))) found.push(`${name(a)} 与 ${name(c)} 重叠`);
    }
  return found;
}

// ---- colour -------------------------------------------------------------------------------
const hex = (c: string): [number, number, number] | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  return m ? [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)) as [number, number, number] : null;
};
const lin = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
/** WCAG relative luminance. */
export function luminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast ratio of two opaque colours. */
export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}
/** CIE L*a*b* (D65) of an sRGB colour given as linear channels. */
function labOfLinear([r, g, b]: number[]): [number, number, number] {
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
export const lab = (rgb: [number, number, number]) => labOfLinear(rgb.map(lin));
/** Deuteranopia, severity 1 (Machado et al. 2009), applied to linear RGB. */
const DEUTAN = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
export function deutanLab(rgb: [number, number, number]): [number, number, number] {
  const l = rgb.map(lin);
  const m = DEUTAN.map((row) => Math.min(1, Math.max(0, row[0] * l[0] + row[1] * l[1] + row[2] * l[2])));
  return labOfLinear(m);
}
const dE = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Kinds of objects whose colour tells data apart. */
const DATA = new Set(['plot', 'points', 'dataLine', 'band', 'bars', 'histogram', 'boxplot']);

/**
 * Colour suggestions: text that is too light on the white page, and data colours that are hard to
 * tell apart in grayscale or with red–green colour blindness. `kinds` maps object id → type.
 */
export function colourAudit(scene: Scene, kinds: Record<string, string>): string[] {
  const notes: string[] = [];
  const textColours = new Map<string, Set<string>>();
  for (const i of scene.items) {
    if (i.aux || !(i.text || i.body)) continue;
    const c = (i.color ?? i.fill ?? '').toLowerCase();
    if (hex(c)) (textColours.get(c) ?? textColours.set(c, new Set()).get(c)!).add(i.id);
  }
  for (const [c, ids] of textColours) {
    const r = contrast(hex(c)!, [255, 255, 255]);
    if (r < 4.5) notes.push(`文字颜色 ${c}（${[...ids].join('、')}）与白底的对比度是 ${r.toFixed(2)}:1，低于 WCAG AA 对正文的 4.5:1，印刷后可能看不清`);
  }
  // one colour per data object (its stroke, else its fill), and how else it is told apart: the kind
  // of mark (line, marker, area, bar) and the dash. Two objects that differ there need no colour.
  const series = new Map<string, { colour: string; look: string }>();
  const markOf = (k: string) => (k === 'plot' || k === 'dataLine' ? 'line' : k === 'points' ? 'marker' : k === 'band' ? 'area' : 'bar');
  for (const i of scene.items) {
    if (i.aux || !DATA.has(kinds[i.id] ?? '') || series.has(i.id)) continue;
    const c = [i.stroke, i.fill].find((x) => x && hex(x));
    if (c) series.set(i.id, { colour: c.toLowerCase(), look: `${markOf(kinds[i.id])}|${i.dash ? 'dashed' : 'solid'}` });
  }
  const groups = new Map<string, { colour: string; look: string; ids: string[] }>();
  for (const [id, s] of series) {
    const key = `${s.colour}|${s.look}`;
    (groups.get(key) ?? groups.set(key, { ...s, ids: [] }).get(key)!).ids.push(id);
  }
  const list = [...groups.values()];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      if (list[i].look !== list[j].look || list[i].colour === list[j].colour) continue;
      const a = hex(list[i].colour)!;
      const b = hex(list[j].colour)!;
      const who = `${list[i].ids.join('、')}（${list[i].colour}）与 ${list[j].ids.join('、')}（${list[j].colour}）`;
      const dL = Math.abs(lab(a)[0] - lab(b)[0]);
      if (dL < 10) notes.push(`${who} 在灰度下亮度只差 ${dL.toFixed(1)}（L*），黑白打印时难以区分；可加不同的标记、线型或直接标注`);
      const dd = dE(deutanLab(a), deutanLab(b));
      if (dd < 10) notes.push(`${who} 对红绿色盲读者几乎是同一种颜色（模拟后 ΔE = ${dd.toFixed(1)}）；可换色或加不同的标记、线型`);
    }
  return notes;
}

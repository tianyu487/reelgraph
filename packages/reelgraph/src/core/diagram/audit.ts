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
import { creditLine, LICENCES } from './icons';
import { decode as decodePng } from 'fast-png';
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
/** Whether two segments cross (touching ends do not count). */
export function segmentsCross([a, b, c, d]: Seg, [e, f, g, h]: Seg): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = o(e, f, g, h, a, b);
  const d2 = o(e, f, g, h, c, d);
  const d3 = o(a, b, c, d, e, f);
  const d4 = o(a, b, c, d, g, h);
  return ((d1 > 1e-12 && d2 < -1e-12) || (d1 < -1e-12 && d2 > 1e-12)) && ((d3 > 1e-12 && d4 < -1e-12) || (d3 < -1e-12 && d4 > 1e-12));
}

export function segmentHitsBox([x0, y0, x1, y1]: Seg, b: Box): boolean {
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
  const pictures = scene.items
    .filter((i) => (i.image || i.icon) && !i.aux && !exempt.has(i.id))
    .map((i) => {
      const [x, y, w, h] = (i.image ?? i.icon)!.box;
      return { id: i.id, box: { x0: x, y0: y, x1: x + w, y1: y + h }, kind: i.icon ? '图标' : '图像' };
    });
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
    // text written on a picture (or icon) lies wholly inside it; text sticking over its edge is half on it
    for (const p of pictures) {
      if (p.id === t.id || !overlaps(p.box, b)) continue;
      const inside = b.x0 >= p.box.x0 && b.x1 <= p.box.x1 && b.y0 >= p.box.y0 && b.y1 <= p.box.y1;
      if (!inside) found.push(`${name(t)} 压在${p.kind} ${p.id} 的边上`);
    }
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
/**
 * Raster images printed below 300 pixels per inch (what Nature, Science and Cell ask for), and text
 * written on an image measured against the pixels under it (WCAG contrast with their mean colour).
 */
export function imageAudit(scene: Scene): string[] {
  const notes: string[] = [];
  const colourOf = new Map<string, string>();
  for (const i of scene.items) if ((i.text || (i.body && !i.icon)) && !colourOf.has(i.id)) colourOf.set(i.id, (i.color ?? i.fill ?? '').toLowerCase());
  const decoded = new Map<string, ReturnType<typeof decodePng>>();
  for (const t of scene.texts ?? []) {
    const c = hex(colourOf.get(t.id) ?? '');
    if (!c) continue;
    for (const i of scene.items) {
      const im = i.image;
      if (!im || i.aux || i.id === t.id) continue;
      const [bx, by, bw, bh] = im.box;
      if (!(t.box.x0 >= bx && t.box.x1 <= bx + bw && t.box.y0 >= by && t.box.y1 <= by + bh)) continue;
      // the image pixels under the text box (page mm → view pixels → the stored window)
      const png = decoded.get(im.href) ?? decoded.set(im.href, decodePng(Uint8Array.from(atob(im.href.split(',')[1]), (ch) => ch.charCodeAt(0)))).get(im.href)!;
      const [vx, vy, vw, vh] = im.view;
      const [ax, ay] = im.at;
      const px = (x: number) => Math.floor(vx + ((x - bx) / bw) * vw) - ax;
      const py = (y: number) => Math.floor(vy + ((y - by) / bh) * vh) - ay;
      let sum = 0;
      let count = 0;
      for (let y = Math.max(0, py(t.box.y0)); y <= Math.min(png.height - 1, py(t.box.y1)); y++)
        for (let x = Math.max(0, px(t.box.x0)); x <= Math.min(png.width - 1, px(t.box.x1)); x++) {
          const k = (y * png.width + x) * png.channels;
          sum += luminance([png.data[k], png.data[k + 1], png.data[k + 2]]);
          count++;
        }
      if (!count) continue;
      const bg = sum / count;
      const L = luminance(c);
      const r = (Math.max(L, bg) + 0.05) / (Math.min(L, bg) + 0.05);
      if (r < 3) notes.push(`文字 "${t.content}"（${t.id}）写在图像 ${i.id} 上，与下面像素的对比度只有 ${r.toFixed(2)}:1${r < 1.5 ? '，几乎看不见' : ''}：换颜色或移到图像外`);
      break;
    }
  }
  for (const i of scene.items) {
    if (!i.image || i.aux) continue;
    if (i.image.ppi < 300 - 1e-9)
      notes.push(`图像 ${i.id} 印出来每英寸只有 ${Math.round(i.image.ppi)} 个像素，期刊要求至少 300：用更高分辨率的原图，或把它放小（现在 ${n2(i.image.box[2])} mm 宽，300 ppi 时最宽 ${n2((i.image.view[2] / 300) * 25.4)} mm）`);
  }
  return notes;
}
const n2 = (v: number) => Number(v.toFixed(1)).toString();

export function colourAudit(scene: Scene, kinds: Record<string, string>): string[] {
  const notes: string[] = [];
  const textColours = new Map<string, Set<string>>();
  // text on a picture or an icon is read against it, not the white page: left to the eye
  const pictures = scene.items.filter((i) => i.image || i.icon).map((i) => (i.image ?? i.icon)!.box);
  const onPicture = new Set(
    (scene.texts ?? [])
      .filter((t) => pictures.some(([x, y, w, h]) => t.box.x0 >= x && t.box.x1 <= x + w && t.box.y0 >= y && t.box.y1 <= y + h))
      .map((t) => t.id),
  );
  // opaque axis-aligned rectangles (bars, timeline periods, rect nodes) in drawing order: text lying wholly
  // inside the last one drawn before it is read against its fill, not the page
  const rects: { k: number; fill: string; x0: number; y0: number; x1: number; y1: number }[] = [];
  scene.items.forEach((i, k) => {
    if (i.text || i.body || i.image || i.transform || !i.d || !i.fill || !hex(i.fill) || (i.opacity ?? 1) < 1) return;
    if (!/^[MLZ\d\s.,-]+$/i.test(i.d)) return;
    const nums = (i.d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
    if (nums.length < 8 || nums.length > 10) return;
    const xs = nums.filter((_, j) => j % 2 === 0).slice(0, 4);
    const ys = nums.filter((_, j) => j % 2 === 1).slice(0, 4);
    const ux = [...new Set(xs)];
    const uy = [...new Set(ys)];
    if (ux.length !== 2 || uy.length !== 2) return;
    rects.push({ k, fill: i.fill.toLowerCase(), x0: Math.min(...ux), x1: Math.max(...ux), y0: Math.min(...uy), y1: Math.max(...uy) });
  });
  const records = scene.texts ?? [];
  const pairs = new Map<string, [number, number, number]>();
  scene.items.forEach((i, k) => {
    if (i.aux || i.icon || !(i.text || i.body) || onPicture.has(i.id)) return;
    const c = (i.color ?? i.fill ?? '').toLowerCase();
    const rgb = hex(c);
    if (!rgb) return;
    const content = i.text?.content;
    // the record this run belongs to: same object and text, and the run's origin inside its box
    const at = /translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)/.exec(i.transform ?? '');
    const cands = records.filter((t) => t.id === i.id && (content === undefined || t.content.includes(content)));
    const box = (at ? cands.find((t) => +at[1] >= t.box.x0 - 0.5 && +at[1] <= t.box.x1 + 0.5 && +at[2] >= t.box.y0 - 2 && +at[2] <= t.box.y1 + 2) : undefined)?.box ?? (cands.length === 1 ? cands[0].box : undefined);
    const under = box ? [...rects].reverse().find((r) => r.k < k && box.x0 >= r.x0 && box.x1 <= r.x1 && box.y0 >= r.y0 && box.y1 <= r.y1) : undefined;
    const bg = under ? under.fill : '#ffffff';
    const key = `${c}|${bg}`;
    (textColours.get(key) ?? textColours.set(key, new Set()).get(key)!).add(i.id);
    pairs.set(key, rgb);
  });
  for (const [key, ids] of textColours) {
    const [c, bg] = key.split('|');
    const r = contrast(pairs.get(key)!, hex(bg)!);
    const on = bg === '#ffffff' ? '白底' : `底色 ${bg}`;
    if (r < 4.5) notes.push(`文字颜色 ${c}（${[...ids].join('、')}）与${on}的对比度是 ${r.toFixed(2)}:1，低于 WCAG AA 对正文的 4.5:1，印刷后可能看不清`);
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

/**
 * Icons that need a credit (CC BY, MIT, BSD), and share-alike icons whose licence passes on to the figure:
 * suggestions for the export. `figureText` is all text the figure shows (a credit there counts as given).
 */
export function iconAudit(icons: { name: string; title: string; license: string; author?: string; authorUrl?: string }[], figureText: string): string[] {
  const notes: string[] = [];
  const needs = icons.filter((i) => LICENCES[i.license]?.credit);
  if (needs.length) {
    const line = creditLine(needs);
    if (!figureText.includes(line)) notes.push(`图标需要署名：在图注（或图里用 {icons:credit}）写上 “${line}”`);
  }
  const sa = icons.filter((i) => LICENCES[i.license]?.shareAlike);
  if (sa.length) notes.push(`图标 ${sa.map((i) => i.name).join('、')} 是 ${[...new Set(sa.map((i) => i.license))].join('、')}（相同方式共享）：用了它的图也要以同样的许可发布，多数期刊的 CC BY 图做不到；换一个 CC0 或 CC BY 的图标`);
  return notes;
}

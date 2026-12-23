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
import type { DiagramAsset } from './types';

/** A piece of text as drawn: its object, its box on the page (mm) and its words. */
export interface TextRecord {
  id: string;
  box: Box;
  content: string;
  /** How many items were drawn before this text (its place in the drawing order). */
  order?: number;
  /** The colour the text is written on, when the drawing code knows it (a heat-map cell, a pie slice). */
  on?: string;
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
 * A line drawn under an opaque filled shape (a block over a dashed guide, a round node over a wire) does
 * not cross text lying wholly inside that shape: on the page it is hidden there. Text with an opaque shape
 * drawn after it over all or part of it is reported (an arrow head into a title, a box over a label).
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
  // lines as drawn: arcs walked (a circle's or ellipse's outline, not its chords), a subpath closed only by Z
  const segsOf = (i: Item) => {
    const [tx, ty] = shiftOf(i.transform)!;
    return outlineOf(i.d!, true, true)
      .flat()
      .map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg);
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
  const inside = (x: number, y: number, segs: Seg[]) => {
    let odd = false;
    for (const [x0, y0, x1, y1] of segs) if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
    return odd;
  };
  // Every opaque filled shape, straight or curved (arcs walked, curves as chords: a polygon inside the
  // shape's real outline, so a corner it misses is never reported as covered), each closed subpath apart.
  // A line drawn before one of them is hidden where it covers it (text lying wholly inside the shape is not
  // crossed by it: a rounded box or an ellipse over a line), and text drawn before one is hidden by it.
  const layers = scene.items
    .map((i: Item, order) => ({ i, order }))
    .filter(({ i }) => i.d && !i.text && !i.aux && shiftOf(i.transform) && isOpaque(i.fill) && (i.opacity ?? 1) >= 1)
    .flatMap(({ i, order }) => {
      const [tx, ty] = shiftOf(i.transform)!;
      return outlineOf(i.d!, true)
        .filter((sp) => sp.length >= 3)
        .map((sp) => {
          const segs = sp.map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg);
          const xs = segs.flatMap((g) => [g[0], g[2]]);
          const ys = segs.flatMap((g) => [g[1], g[3]]);
          // its bounding box: most shapes are nowhere near a given text, and this rules them out at once
          return { id: i.id, order, segs, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
        });
    });
  /** A filled outline and the text box share some area: a corner of the box is inside, or an edge crosses it. */
  const meets = (segs: Seg[], b: Box) => [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].some(([x, y]) => inside(x, y, segs)) || segs.some((g) => segmentHitsBox(g, b));
  const hiddenUnder = (order: number, b: Box) =>
    layers.some(
      (c) =>
        c.order > order &&
        overlaps(c.box, b) &&
        [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].every(([x, y]) => inside(x, y, c.segs)) &&
        !c.segs.some((g) => segmentHitsBox(g, b)),
    );
  // Opaque filled rectangles (bars, boxes, cells) drawn under the text, each closed subpath on its own:
  // text half on one and half off it sits across its edge, on two backgrounds (a fill-only bar has no
  // outline for the line test to catch).
  const blocks = scene.items
    .map((i: Item, order) => ({ i, order }))
    .filter(({ i }) => i.d && !i.text && !i.aux && !exempt.has(i.id) && shiftOf(i.transform) && isOpaque(i.fill) && (i.opacity ?? 1) >= 1 && !/[ACQS]/i.test(i.d))
    .flatMap(({ i, order }) => {
      const [tx, ty] = shiftOf(i.transform)!;
      return i
        .d!.split(/(?=M)/i)
        .map((sub) => segmentsOf(sub))
        .filter((g) => g.length >= 3 && g.length <= 5 && g.every(([a, b, c, d]) => Math.abs(a - c) < 1e-9 || Math.abs(b - d) < 1e-9))
        .map((g) => {
          const xs = g.flatMap((q) => [q[0], q[2]]);
          const ys = g.flatMap((q) => [q[1], q[3]]);
          return { id: i.id, order, box: { x0: Math.min(...xs) + tx, y0: Math.min(...ys) + ty, x1: Math.max(...xs) + tx, y1: Math.max(...ys) + ty } };
        })
        .filter((r) => r.box.x1 - r.box.x0 > 1e-6 && r.box.y1 - r.box.y0 > 1e-6);
    });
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
    // an opaque shape drawn after the text, over all of it: the text is not seen at all
    if (t.order !== undefined) {
      const over = layers.find(
        (c) => c.id !== t.id && c.order >= t.order! && overlaps(c.box, b) && !exempt.has(c.id) && [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].every(([x, y]) => inside(x, y, c.segs)) && !c.segs.some((g) => segmentHitsBox(g, b)),
      );
      if (over) {
        found.push(`${name(t)} 被后画的 ${over.id} 盖住，看不见（把文字写在它后面，或给它写透明的 fill）`);
        continue;
      }
      // … or over part of it: some of the letters are hidden
      const part = layers.find((c) => c.id !== t.id && c.order >= t.order! && overlaps(c.box, b) && !exempt.has(c.id) && meets(c.segs, b));
      if (part) {
        found.push(`${name(t)} 有一部分被后画的 ${part.id} 盖住（把文字写在它后面、移开，或给它写透明的 fill）`);
        continue;
      }
    }
    const crossing = new Set<string>();
    for (const s of strokes) {
      if (s.id === t.id || crossing.has(s.id) || !overlaps(s.box, b)) continue;
      if (s.segs.some((g) => segmentHitsBox(g, b)) && !hiddenUnder(s.order, b)) crossing.add(s.id);
    }
    if (crossing.size) found.push(`${name(t)} 被 ${[...crossing].join('、')} 的线条穿过`);
    // filled rectangles under this text; it is across an edge when part of it lies on them and part on
    // none of them (sampled on a 9 × 5 grid of the text box): from one heat-map cell into the next is not
    const under = blocks.filter((r) => r.id !== t.id && !crossing.has(r.id) && (t.order === undefined || r.order < t.order) && overlaps(r.box, b));
    const across = new Set<string>();
    if (under.length) {
      let on = false;
      let off = false;
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 4; j++) {
          const x = b.x0 + ((b.x1 - b.x0) * i) / 8;
          const y = b.y0 + ((b.y1 - b.y0) * j) / 4;
          const hit = under.filter((r) => x >= r.box.x0 && x <= r.box.x1 && y >= r.box.y0 && y <= r.box.y1);
          if (hit.length) on = true;
          else off = true;
        }
      if (on && off) for (const r of under) across.add(r.id);
    }
    if (across.size) found.push(`${name(t)} 压在 ${[...across].join('、')} 的填充边缘上（一半在色块上、一半在外面）`);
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

// ---- insets over data ----------------------------------------------------------------------

/**
 * Subpaths of path data as straight segments, for telling whether a mark reaches into a rectangle:
 * arcs and curves are replaced by their chords (a circle marker's two half arcs become its diameter,
 * through its centre), and every subpath is closed (a fill closes it).
 */
/** outlineOf's results by path: the scans draw the same shapes again and again (cleared when it grows large). */
const outlineCache = new Map<string, Seg[][]>();
function outlineOf(d: string, arcs = false, open = false): Seg[][] {
  const key = (arcs ? 'a' : 'l') + (open ? 'o' : '') + d;
  const hit = outlineCache.get(key);
  if (hit) return hit;
  if (outlineCache.size > 50_000) outlineCache.clear();
  const out = parseOutline(d, arcs, open);
  outlineCache.set(key, out);
  return out;
}
function parseOutline(d: string, arcs: boolean, open: boolean): Seg[][] {
  const out: Seg[][] = [];
  let cur: Seg[] = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const to = (nx: number, ny: number) => {
    cur.push([x, y, nx, ny]);
    x = nx;
    y = ny;
  };
  // a subpath ended by Z is closed; one ended otherwise too, unless `open` (the line of a connection)
  const close = (z = false) => {
    if (cur.length && (z || !open) && (x !== sx || y !== sy)) cur.push([x, y, sx, sy]);
    if (cur.length) out.push(cur);
    cur = [];
    x = sx;
    y = sy;
  };
  for (const m of d.matchAll(/([MLHVZACQST])([^MLHVZACQST]*)/gi)) {
    const a = m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number);
    switch (m[1]) {
      case 'M':
        close();
        x = sx = a[0];
        y = sy = a[1];
        for (let i = 2; i + 1 < a.length; i += 2) to(a[i], a[i + 1]);
        break;
      case 'L':
        for (let i = 0; i + 1 < a.length; i += 2) to(a[i], a[i + 1]);
        break;
      case 'H':
        to(a[0], y);
        break;
      case 'V':
        to(x, a[0]);
        break;
      case 'Z':
      case 'z':
        close(true);
        break;
      case 'A':
        for (let i = 0; i + 6 < a.length; i += 7) {
          const [rx, ry, rot, large, sweep, ex, ey] = a.slice(i, i + 7);
          // an unrotated elliptical arc is a circular one with y scaled by rx/ry
          const q = rx / ry;
          const dist = Math.hypot(ex - x, (ey - y) * q);
          if (arcs && rx > 0 && ry > 0 && !rot && dist > 0) {
            // walked in 15° steps (endpoint form to centre form, as SVG defines it)
            const [y0, y1] = [y * q, ey * q];
            const r = Math.max(rx, dist / 2);
            const h = Math.sqrt(Math.max(0, r * r - (dist / 2) ** 2)) * (large !== sweep ? 1 : -1);
            const cx = (x + ex) / 2 + (h * (y0 - y1)) / dist;
            const cy = (y0 + y1) / 2 + (h * (ex - x)) / dist;
            const a0 = Math.atan2(y0 - cy, x - cx);
            let da = Math.atan2(y1 - cy, ex - cx) - a0;
            if (sweep && da < 0) da += 2 * Math.PI;
            if (!sweep && da > 0) da -= 2 * Math.PI;
            const n = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 12)));
            for (let k = 1; k < n; k++) to(cx + r * Math.cos(a0 + (da * k) / n), (cy + r * Math.sin(a0 + (da * k) / n)) / q);
          }
          to(ex, ey);
        }
        break;
      default:
        if (a.length >= 2) to(a[a.length - 2], a[a.length - 1]);
    }
  }
  close();
  return out;
}

/** Kinds of objects that show data, which an inset must not cover (pictures excluded: a magnified inset may sit on one). */
const COVERABLE = new Set(['plot', 'points', 'pies', 'survival', 'dataLine', 'band', 'bars', 'histogram', 'boxplot', 'summary', 'heatmap', 'contour']);

/**
 * Insets drawn over the data of the plot area they sit in. An inset has no background, so its axes,
 * labels and marks mix with whatever lies under them. The area an inset takes is the rectangle around its
 * frame box and everything its objects draw: their `scene.boxes`, their text (tick labels, titles) and the
 * extent of their paths.
 * A data mark of the parent's plot area (the parent frame and frames sharing its box) is covered when
 * one of its straight pieces passes through the inside of that rectangle (arcs and curves taken as their
 * chords, so a circle marker counts when its horizontal diameter does), or, for a filled shape, when the
 * rectangle's centre lies inside it. Touching the edge does not count.
 *
 * `written`: the asset with its `inset` frames (before resolveInsets); `placed`: the same with frames
 * placed (each inset a `box`); `exempt`: objects with `overlap: true` (on either side).
 * Returns one finding per inset, naming the objects covered.
 */
export function insetCovers(scene: Scene, written: DiagramAsset, placed: DiagramAsset, exempt: Set<string> = new Set()): string[] {
  const frames = (written.frames ?? {}) as FrameMap;
  const insets = Object.entries(frames).filter(([, f]) => f && 'inset' in f);
  if (!insets.length) return [];
  const objects = (written.objects ?? {}) as Record<string, { type?: string; frame?: string; aux?: boolean; overlap?: boolean }>;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  const skip = (id: string) => exempt.has(id) || exempt.has(baseOf(id)) || objectOf(id)?.overlap === true || objectOf(id)?.aux === true;
  const found: string[] = [];
  for (const [name, f] of insets) {
    const parent = (f as { inset: { in: string } }).inset.in;
    const mine = (id: string) => objectOf(id)?.frame === name && !skip(id);
    // what the inset's objects draw: their boxes, their text, their paths (lines and fills)
    const boxes: Box[] = [];
    const own = new Set<string>();
    for (const [id, b] of Object.entries(scene.boxes)) if (mine(id)) (own.add(id), boxes.push(b));
    for (const t of scene.texts ?? []) if (mine(t.id) && t.content.trim()) (own.add(t.id), boxes.push(t.box));
    for (const i of scene.items) {
      if (i.aux || !mine(i.id)) continue;
      const m = i.transform ? /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(i.transform) : null;
      if (i.text || i.body || !i.d || (i.transform && !m)) continue;
      const [tx, ty] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
      const segs = outlineOf(i.d).flat();
      if (!segs.length) continue;
      const xs = segs.flatMap((g) => [g[0], g[2]]);
      const ys = segs.flatMap((g) => [g[1], g[3]]);
      own.add(i.id);
      boxes.push({ x0: Math.min(...xs) + tx, y0: Math.min(...ys) + ty, x1: Math.max(...xs) + tx, y1: Math.max(...ys) + ty });
    }
    if (!own.size) continue;
    const pf = placed.frames?.[name] as { box?: [number, number, number, number] } | undefined;
    if (pf?.box) boxes.push({ x0: pf.box[0], y0: pf.box[1], x1: pf.box[0] + pf.box[2], y1: pf.box[1] + pf.box[3] });
    const r: Box = { x0: Math.min(...boxes.map((b) => b.x0)), y0: Math.min(...boxes.map((b) => b.y0)), x1: Math.max(...boxes.map((b) => b.x1)), y1: Math.max(...boxes.map((b) => b.y1)) };
    const area = areaOf(frames, parent);
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    const covered = new Set<string>();
    for (const i of scene.items) {
      if (covered.has(i.id) || i.aux || !i.d || i.text || i.body || skip(i.id)) continue;
      const o = objectOf(i.id);
      if (!o || !COVERABLE.has(o.type ?? '') || o.frame === undefined || o.frame === name || areaOf(frames, o.frame) !== area) continue;
      const m = i.transform ? /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(i.transform) : null;
      if (i.transform && !m) continue;
      const [tx, ty] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
      const subpaths = outlineOf(i.d).map((sp) => sp.map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg));
      const stroked = !!i.stroke && i.stroke !== 'none' && (i.width ?? 0) > 0;
      const filled = !!i.fill && i.fill !== 'none' && i.fill !== 'transparent';
      if (!stroked && !filled) continue;
      // edges (and lines) reaching into the rectangle
      let hit = subpaths.some((sp) => sp.some((g) => segmentHitsBox(g, r)));
      // a filled shape the whole rectangle lies in (a wide band, a tall bar)
      if (!hit && filled) {
        let odd = false;
        for (const sp of subpaths) for (const [x0, y0, x1, y1] of sp) if (y0 > cy !== y1 > cy && cx < x0 + ((cy - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
        hit = odd;
      }
      if (hit) covered.add(i.id);
    }
    if (covered.size) found.push(`插图 ${name}（${[...own].join('、')}）盖住了 ${parent} 中 ${[...covered].join('、')} 的数据`);
  }
  return found;
}

const COVERING = new Set(['rect', 'polyline', 'node', 'span', 'circle', 'ellipse', 'tokens', 'matrix', 'label']);

/** Objects whose drawn lines carry meaning as connections. */
const LINKS = new Set(['connector', 'line', 'polyline']);
/** Objects whose outlines a connection must not run along. */
const OUTLINED = new Set(['node', 'rect', 'polyline', 'circle', 'ellipse', 'icon', 'group', 'tokens']);
/** mm: closer than this to an outline, a line runs along it (half a line width or so). */
const ALONG_GAP = 0.15;
/** mm: shorter stretches along an outline are ends meeting it, not lines hidden on it. */
const ALONG_MIN = 0.5;
/** CIELAB chroma below which a colour is a grey (black and white included). */
const ALONG_NEUTRAL = 20;
/** CIELAB ΔE (1976) from which a line and an outline read as different colours. */
const ALONG_APART = 40;

/**
 * Connections (connectors, arrows, open polylines) that run along the outline of a box, shape or icon: on the
 * page the line merges with the edge and cannot be seen (a back edge from 'c.right' to 'd.right' drawn
 * straight down both right edges). One finding per connection, with the longest such stretch.
 */
export function linesAlongOutlines(scene: Scene, written: DiagramAsset, exempt: Set<string> = new Set()): string[] {
  const objects = (written.objects ?? {}) as Record<string, { type?: string; aux?: boolean; overlap?: boolean; arrow?: string; closed?: boolean }>;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  const skip = (id: string) => exempt.has(id) || exempt.has(baseOf(id)) || objectOf(id)?.overlap === true || objectOf(id)?.aux === true;
  const placed = (i: Item, open = false): Seg[] => {
    const m = i.transform ? /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(i.transform) : null;
    if (!i.d || i.text || i.aux || (i.transform && !m)) return [];
    const [tx, ty] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
    return outlineOf(i.d, true, open)
      .flat()
      .map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg);
  };
  const isLink = (id: string) => {
    const o = objectOf(id);
    if (!o || !LINKS.has(o.type ?? '')) return false;
    // a line or polyline is a connection when it has an arrow; a closed polyline is a shape
    return o.type === 'connector' || (o.type === 'line' && !!o.arrow) || (o.type === 'polyline' && !o.closed);
  };
  const isOutlined = (id: string) => {
    const o = objectOf(id);
    return !!o && OUTLINED.has(o.type ?? '') && !(o.type === 'polyline' && !o.closed);
  };
  /**
   * A line stays visible on an outline of a clearly different colour (a red arrow on a grey dashed edge); on one
   * of its own colour, or where both are greys and black, it merges with the edge. Colours that are not
   * #rrggbb count as alike.
   */
  const apart = (a: string, b: string) => {
    const ca = hex(a);
    const cb = hex(b);
    if (!ca || !cb) return false;
    const la = lab(ca);
    const lb = lab(cb);
    const chroma = (c: number[]) => Math.hypot(c[1], c[2]);
    if (chroma(la) < ALONG_NEUTRAL && chroma(lb) < ALONG_NEUTRAL) return false;
    return dE(la, lb) >= ALONG_APART;
  };
  // the line of a connection: its stroked, unfilled items (arrow heads are filled)
  const links = scene.items.filter((i) => isLink(i.id) && !skip(i.id) && i.stroke && i.stroke !== 'none' && !isOpaque(i.fill));
  // only drawn outlines: the edge of a fill without one is where two colours meet, and a line on it shows
  const outlines = scene.items.filter((i) => isOutlined(i.id) && !skip(i.id) && i.stroke && i.stroke !== 'none' && (i.width ?? 1) > 0 && !i.text);
  if (!links.length || !outlines.length) return [];
  const edges = outlines.map((i) => ({ id: i.id, segs: placed(i), stroke: i.stroke! }));
  const found = new Map<string, { other: string; length: number }>();
  for (const l of links)
    for (const [x0, y0, x1, y1] of placed(l, true)) {
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len < ALONG_MIN) continue;
      const ux = (x1 - x0) / len;
      const uy = (y1 - y0) / len;
      for (const e of edges) {
        if (e.id === l.id || apart(l.stroke!, e.stroke)) continue;
        for (const [a, b, c, d] of e.segs) {
          // both ends of the edge within ALONG_GAP of the line's own line, then the length both cover
          const off = (px: number, py: number) => Math.abs((px - x0) * uy - (py - y0) * ux);
          if (off(a, b) > ALONG_GAP || off(c, d) > ALONG_GAP) continue;
          const t0 = (a - x0) * ux + (b - y0) * uy;
          const t1 = (c - x0) * ux + (d - y0) * uy;
          const shared = Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
          if (shared >= ALONG_MIN && shared > (found.get(l.id)?.length ?? 0)) { found.set(l.id, { other: e.id, length: shared }); }
        }
      }
    }
  return [...found].map(([id, f]) => `${id} 有 ${f.length.toFixed(1)} mm 贴着 ${f.other} 的边线走，看不出来（改 route、换锚点，或让线离开轮廓）`);
}

/** Visible gap (mm, between the arrow tip and the stroke's edge) from which an arrow looks short of its target. */
const DANGLE_MIN = 0.3;
/** Beyond this gap an arrow points into open space on purpose (an output, a direction): not reported. */
const DANGLE_MAX = 3;
/** What an arrow is not drawn to: frames, guides, keys and scales (everything else drawn is a target). */
const NOT_TARGETS = new Set(['axes', 'guide', 'graticule', 'legend', 'colorbar', 'scaleBar', 'mapScale', 'dimension', 'zoom', 'ground', 'panelLabels', 'label']);

/**
 * Arrows of `line` objects and open polylines fixed to something at one end whose tip stops just short of a shape, icon or line
 * (DANGLE_MIN to DANGLE_MAX mm from the nearest one, nothing touched): drawn by hand to a box and left
 * hanging. An arrow ending at text (a label it points to), further from everything, or floating between two
 * objects is not reported; connectors are attached by construction. `exempt`, `overlap: true` and `aux` objects are skipped.
 */
export function danglingArrows(scene: Scene, written: DiagramAsset, exempt: Set<string> = new Set()): string[] {
  const objects = (written.objects ?? {}) as Record<string, { type?: string; aux?: boolean; overlap?: boolean; arrow?: string }>;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  const skip = (id: string) => exempt.has(id) || exempt.has(baseOf(id)) || objectOf(id)?.overlap === true || objectOf(id)?.aux === true;
  const anchors = (scene as unknown as { anchors?: Record<string, [number, number]> }).anchors ?? {};
  const placed = (i: Item): Seg[][] => {
    const m = i.transform ? /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(i.transform) : null;
    if (!i.d || i.text || i.aux || (i.transform && !m)) return [];
    const [tx, ty] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
    // an unfilled path (a line, an open polyline) has no closing edge
    return outlineOf(i.d, true, !i.fill || i.fill === 'none').map((sp) => sp.map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg));
  };
  const toSeg = (x: number, y: number, [a, b, c, d]: Seg) => {
    const dx = c - a;
    const dy = d - b;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / l2)) : 0;
    return Math.hypot(x - a - t * dx, y - b - t * dy);
  };
  const within = (x: number, y: number, sp: Seg[]) => {
    let odd = false;
    for (const [x0, y0, x1, y1] of sp) if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
    return odd;
  };
  const targets = scene.items
    .filter((i) => !i.text && !i.aux && !!objectOf(i.id) && !NOT_TARGETS.has(objectOf(i.id)?.type ?? ''))
    .map((i) => ({ id: i.id, base: baseOf(i.id), half: i.stroke && i.stroke !== 'none' ? (i.width ?? 0) / 2 : 0, filled: isOpaque(i.fill) || (!!i.fill && i.fill !== 'none'), sps: placed(i) }));
  const texts = (scene.texts ?? []) as { id: string; box: Box }[];
  /** How far a point is from the nearest target (0 inside a filled one), and which; NaN next to text. */
  const gap = (id: string, [x, y]: [number, number], not = ''): [number, string] => {
    // at text: a label a little off the end is the usual way to name what the arrow shows
    if (texts.some((t) => t.id !== id && x > t.box.x0 - DANGLE_MAX && x < t.box.x1 + DANGLE_MAX && y > t.box.y0 - DANGLE_MAX && y < t.box.y1 + DANGLE_MAX)) return [NaN, ''];
    let best = Infinity;
    let near = '';
    for (const t of targets) {
      if (t.base === id || t.id === id || t.base === not) continue;
      for (const sp of t.sps) {
        const closed = sp.length >= 3 && Math.hypot(sp[0][0] - sp[sp.length - 1][2], sp[0][1] - sp[sp.length - 1][3]) < 1e-6;
        if (closed && t.filled && within(x, y, sp)) return [0, t.base];
        for (const g of sp) {
          const d = toSeg(x, y, g) - t.half;
          if (d < best) [best, near] = [d, t.base];
        }
      }
    }
    return [best, near];
  };
  const out: string[] = [];
  for (const [id, o] of Object.entries(objects)) {
    if (!o || !(o.type === 'line' || (o.type === 'polyline' && !(o as { closed?: boolean }).closed)) || !o.arrow || o.arrow === 'none' || skip(id)) continue;
    const start = anchors[`${id}.start`];
    const end = anchors[`${id}.end`];
    if (!start || !end) continue;
    const g = { start: gap(id, start), end: gap(id, end) };
    // only a line fixed to something at its other end: one floating between two objects (a step from one
    // picture to the next) keeps its gaps on purpose
    for (const [e, other] of [['end', 'start'], ['start', 'end']] as const) {
      if (o.arrow !== 'both' && o.arrow !== e) continue;
      // the tip measured from everything but what the other end is fixed to (a line continuing a polyline)
      const [d, near] = g[other][0] <= DANGLE_MIN ? gap(id, e === 'end' ? end : start, g[other][1]) : g[e];
      if (d > DANGLE_MIN && d < DANGLE_MAX && g[other][0] <= DANGLE_MIN)
        out.push(`${id} 的箭头（${e === 'end' ? '终点' : '起点'}）离 ${near} 还差 ${d.toFixed(1)} mm，没有接上（用 connector 连到它，或把端点移到它的边上）`);
    }
  }
  return out;
}

/**
 * Data marks hidden by an opaque shape drawn after them (a white rectangle over some points). A mark is
 * hidden when a point of its outline lies more than 0.05 mm inside the shape, or, for a filled mark, when
 * the shape's centre lies inside the mark. Outlines are sampled every 0.25 mm; arcs are taken as chords.
 * `exempt` and `overlap: true` (on either side) allow it. Returns one finding per covering object.
 */
export function shapeCovers(scene: Scene, written: DiagramAsset, exempt: Set<string> = new Set()): string[] {
  const objects = (written.objects ?? {}) as Record<string, { type?: string; aux?: boolean; overlap?: boolean }>;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  const skip = (id: string) => exempt.has(id) || exempt.has(baseOf(id)) || objectOf(id)?.overlap === true || objectOf(id)?.aux === true;
  const placed = (i: Item): Seg[][] | null => {
    if (!i.d || i.text || i.aux) return null;
    const m = i.transform ? /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(i.transform) : null;
    if (i.transform && !m) return null;
    const [tx, ty] = m ? [Number(m[1]), Number(m[2])] : [0, 0];
    return outlineOf(i.d, true).map((sp) => sp.map(([a, b, c, d]) => [a + tx, b + ty, c + tx, d + ty] as Seg));
  };
  const inside = (x: number, y: number, sps: Seg[][]) => {
    let odd = false;
    for (const sp of sps) for (const [x0, y0, x1, y1] of sp) if (y0 > y !== y1 > y && x < x0 + ((y - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
    return odd;
  };
  const deep = (x: number, y: number, sps: Seg[][]) =>
    [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]].every(([dx, dy]) => inside(x + dx, y + dy, sps));
  const covers = scene.items
    .map((i: Item, order) => ({ i, order }))
    .filter(({ i }) => COVERING.has(objectOf(i.id)?.type ?? '') && !skip(i.id) && isOpaque(i.fill) && (i.opacity ?? 1) >= 0.8)
    .map(({ i, order }) => {
      const sps = placed(i) ?? [];
      const pts = sps.flat().flatMap((g) => [[g[0], g[1]], [g[2], g[3]]]);
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      return { id: i.id, order, sps, box: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
    })
    .filter((c) => c.sps.flat().length >= 3);
  if (!covers.length) return [];
  const hidden = new Map<string, Set<string>>();
  scene.items.forEach((i: Item, order) => {
    if (!COVERABLE.has(objectOf(i.id)?.type ?? '') || skip(i.id)) return;
    const stroked = !!i.stroke && i.stroke !== 'none' && (i.width ?? 0) > 0;
    const filled = !!i.fill && i.fill !== 'none' && i.fill !== 'transparent';
    if (!stroked && !filled) return;
    const sps = placed(i);
    if (!sps) return;
    for (const c of covers) {
      if (c.order <= order || baseOf(c.id) === baseOf(i.id) || hidden.get(c.id)?.has(baseOf(i.id))) continue;
      let hit = false;
      for (const sp of sps) {
        for (const [x0, y0, x1, y1] of sp) {
          if (Math.max(x0, x1) < c.box.x0 || Math.min(x0, x1) > c.box.x1 || Math.max(y0, y1) < c.box.y0 || Math.min(y0, y1) > c.box.y1) continue;
          const n = Math.min(400, Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.25)));
          for (let k = 0; k <= n && !hit; k++) hit = deep(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, c.sps);
          if (hit) break;
        }
        if (hit) break;
      }
      if (!hit && filled) hit = inside((c.box.x0 + c.box.x1) / 2, (c.box.y0 + c.box.y1) / 2, sps);
      if (hit) hidden.set(c.id, (hidden.get(c.id) ?? new Set()).add(baseOf(i.id)));
    }
  });
  return [...hidden].map(([c, ids]) => `后画的 ${c} 是不透明的，盖住了 ${[...ids].join('、')} 的数据（把它写在数据前面、给它透明的 fill，或移开）`);
}

/** The check result for `insetCovers`, worded like the text-collision check. */
export function insetCoverMessage(found: string[]): { ok: boolean; message: string } {
  return {
    ok: !found.length,
    message: found.length
      ? `数据被遮挡：${found.slice(0, 4).join('；')}${found.length > 4 ? `；另有 ${found.length - 4} 处` : ''}。把插图（inset 的 box）或图形移到没有数据的地方，或扩大坐标系的范围腾出空白；有意重叠的对象写 overlap: true`
      : '插图和不透明图形没有盖住数据',
  };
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

/** The object an id belongs to: objects split by `by` are drawn as `name·group` (see where.ts). */
const baseOf = (id: string) => id.split('·')[0];

type FrameMap = NonNullable<DiagramAsset['frames']>;

/**
 * Which plot area a frame draws in: frames sharing a box (twin axes: two frames in one `cell`, or the
 * same `box`) are one area; an inset is an area of its own inside its parent's; frames without a box
 * (scale frames) are each their own. Objects without a frame are on the page.
 */
function areaOf(frames: FrameMap, name: string | undefined, seen: Set<string> = new Set()): string {
  if (name === undefined) return 'page';
  const f = frames[name] as unknown as Record<string, unknown> | undefined;
  if (!f || seen.has(name)) return `frame:${name}`;
  seen.add(name);
  if (typeof f.cell === 'string') return `cell:${f.cell}`;
  if (Array.isArray(f.box)) return `box:${(f.box as number[]).map((v) => Number(Number(v).toFixed(6))).join(',')}`;
  const inset = f.inset as { in?: unknown; box?: unknown } | undefined;
  if (inset && typeof inset.in === 'string') return `inset:${areaOf(frames, inset.in, seen)}:${JSON.stringify(inset.box)}`;
  return `frame:${name}`;
}

/**
 * Which data series a reader must tell apart, for the colour screen: series in the same plot area
 * (see `areaOf`) and series listed in the same legend. Built from the asset (as written or as compiled;
 * ids `name·group` of objects split by `by` are found through `name`).
 */
export interface SeriesRelations {
  /** Plot area of an object id. */
  area(id: string): string;
  /** Whether a legend lists both series. */
  sameLegend(a: string, b: string): boolean;
}

export function seriesRelations(asset: DiagramAsset): SeriesRelations {
  const objects = (asset.objects ?? {}) as Record<string, { type?: string; frame?: string; entries?: { of: string; group?: string }[] }>;
  const frames = (asset.frames ?? {}) as FrameMap;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  const legends = Object.values(objects)
    .filter((o) => o?.type === 'legend' && Array.isArray(o.entries))
    .map((o) => o.entries!);
  const listed = (entries: { of: string; group?: string }[], id: string) =>
    entries.some((e) => e.of === id || (e.of === baseOf(id) && id !== e.of && (e.group === undefined || `${e.of}·${e.group}` === id)));
  return {
    area: (id) => areaOf(frames, objectOf(id)?.frame),
    sameLegend: (a, b) => legends.some((l) => listed(l, a) && listed(l, b)),
  };
}

/**
 * The marker of each points object for the colour audit: its shape, and 'open' when it is not filled (an
 * outlined marker reads differently from a filled one of the same colour).
 */
export const markersOf = (asset: DiagramAsset): Record<string, string> =>
  Object.fromEntries(
    Object.entries(asset.objects ?? {}).flatMap(([id, o]) => {
      const p = o as { type?: string; marker?: string; fill?: string; edge?: string };
      if (p.type !== 'points') return [];
      const white = p.fill === 'white' || p.fill?.toLowerCase() === '#ffffff';
      const open = p.fill === 'none' || (white && p.edge !== undefined);
      return [[id, `${p.marker ?? 'circle'}${open ? '-open' : ''}`]];
    }),
  );

/**
 * `kinds` maps object id → type (ids `name·group` are found through `name`). With `relations`, only
 * series a reader must tell apart are compared (same plot area or same legend); without, all of them.
 */
export function colourAudit(scene: Scene, kinds: Record<string, string>, relations?: SeriesRelations, markers: Record<string, string> = {}): string[] {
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
  const rects: { k: number; fill: string; x0: number; y0: number; x1: number; y1: number; poly?: [number, number][] }[] = [];
  scene.items.forEach((i, k) => {
    if (i.text || i.body || i.image || i.transform || !i.d || !i.fill || !hex(i.fill) || (i.opacity ?? 1) < 1) return;
    // one rectangle per subpath (heat-map cells of one colour share a path): M x y L… or M x yHxVyHxZ
    for (const sub of i.d.split(/(?=M)/i)) {
      const pts = segmentsOf(sub).flatMap(([a, b, c, d]) => [[a, b], [c, d]]);
      if (pts.length < 6 || pts.length > 10) continue;
      const ux = [...new Set(pts.map((p) => p[0]))];
      const uy = [...new Set(pts.map((p) => p[1]))];
      // a rectangle, or one with rounded corners (its straight sides span the whole box)
      if (ux.length < 2 || uy.length < 2 || ux.length > 4 || uy.length > 4 || (ux.length + uy.length > 4 && !/[CQA]/i.test(sub))) {
        // any other closed straight-sided shape (a trapezoid, an arrow block): text inside the polygon itself
        if (!/[CQA]/i.test(sub) && /Z/i.test(sub)) {
          const poly = segmentsOf(sub).map(([a, b]) => [a, b] as [number, number]);
          rects.push({ k, fill: i.fill.toLowerCase(), x0: Math.min(...ux), x1: Math.max(...ux), y0: Math.min(...uy), y1: Math.max(...uy), poly });
        }
        continue;
      }
      rects.push({ k, fill: i.fill.toLowerCase(), x0: Math.min(...ux), x1: Math.max(...ux), y0: Math.min(...uy), y1: Math.max(...uy) });
    }
  });
  // shapes filled with a gradient: text inside one is read against every colour of it (the worst one counts)
  const grads: { k: number; colours: string[]; x0: number; y0: number; x1: number; y1: number }[] = [];
  scene.items.forEach((i, k) => {
    const g = (i as { gradient?: { stops: { color: string }[] } }).gradient;
    if (!g || !i.d || i.text || !i.fill?.startsWith('url(')) return;
    // absolute M/L/H/V/Z paths, moved by a translate at most (rects are drawn about their centre)
    const tr = i.transform ? /^translate\(([-\d.e]+)[ ,]+([-\d.e]+)\)$/.exec(i.transform.trim()) : null;
    if ((i.transform && !tr) || /[a-z]/.test(i.d.replace(/e-?\d/gi, '')) || /[AQCS]/.test(i.d)) return;
    const [dx, dy] = tr ? [+tr[1], +tr[2]] : [0, 0];
    const xs: number[] = [];
    const ys: number[] = [];
    let x = 0;
    let y = 0;
    for (const m of i.d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
      const v = (m[2].match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
      if (m[1] === 'H') v.forEach((h) => ((x = h), xs.push(x + dx), ys.push(y + dy)));
      else if (m[1] === 'V') v.forEach((w) => ((y = w), xs.push(x + dx), ys.push(y + dy)));
      else if (m[1] !== 'Z') for (let j = 0; j + 1 < v.length; j += 2) ((x = v[j]), (y = v[j + 1]), xs.push(x + dx), ys.push(y + dy));
    }
    if (xs.length < 3) return;
    grads.push({ k, colours: [...new Set(g.stops.map((st) => st.color.toLowerCase()))], x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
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
    const mine = records.filter((t) => t.id === i.id);
    // a formula's pieces (an accent) are not in the record's text as written ($\hat y$): any record of the object
    const named = mine.filter((t) => content === undefined || t.content.includes(content));
    const cands = named.length ? named : mine;
    const rec = (at ? cands.find((t) => +at[1] >= t.box.x0 - 0.5 && +at[1] <= t.box.x1 + 0.5 && +at[2] >= t.box.y0 - 2 && +at[2] <= t.box.y1 + 2) : undefined) ?? (cands.length === 1 ? cands[0] : undefined) ?? ((i.body || !named.length) && cands.length ? cands[0] : undefined);
    const box = rec?.box;
    const inPoly = (poly: [number, number][], [x, y]: [number, number]) => {
      let c = false;
      for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
        const [xa, ya] = poly[a];
        const [xb, yb] = poly[b];
        if (ya > y !== yb > y && x < ((xb - xa) * (y - ya)) / (yb - ya) + xa) c = !c;
      }
      return c;
    };
    const inside = (r: { k: number; x0: number; y0: number; x1: number; y1: number; poly?: [number, number][] }) =>
      !!box && r.k < k && box.x0 >= r.x0 && box.x1 <= r.x1 && box.y0 >= r.y0 && box.y1 <= r.y1 &&
      (!r.poly || ([[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]] as [number, number][]).every((q) => inPoly(r.poly!, q)));
    const under = box ? [...rects].reverse().find(inside) : undefined;
    const overGrad = box ? [...grads].reverse().find(inside) : undefined;
    // a gradient drawn after the plain rectangle is what lies under the text: its worst colour
    const bg = rec?.on
      ? rec.on.toLowerCase()
      : overGrad && (!under || overGrad.k > under.k)
        ? overGrad.colours.reduce((worst, col) => (contrast(rgb, hex(col)!) < contrast(rgb, hex(worst)!) ? col : worst), overGrad.colours[0])
        : under
          ? under.fill
          : '#ffffff';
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
  const kindOf = (id: string) => kinds[id] ?? kinds[baseOf(id)] ?? '';
  for (const i of scene.items) {
    if (i.aux || !DATA.has(kindOf(i.id)) || series.has(i.id)) continue;
    const c = [i.stroke, i.fill].find((x) => x && hex(x));
    // markers of different shapes (circle vs square, open vs filled) are told apart without colour
    const shape = kindOf(i.id) === 'points' ? `:${markers[i.id] ?? markers[baseOf(i.id)] ?? 'circle'}` : '';
    if (c) series.set(i.id, { colour: c.toLowerCase(), look: `${markOf(kindOf(i.id))}${shape}|${i.dash ? 'dashed' : 'solid'}` });
  }
  const related = (a: string, b: string) => !relations || relations.area(a) === relations.area(b) || relations.sameLegend(a, b);
  const groups = new Map<string, { colour: string; look: string; ids: string[] }>();
  for (const [id, s] of series) {
    const key = `${s.colour}|${s.look}`;
    (groups.get(key) ?? groups.set(key, { ...s, ids: [] }).get(key)!).ids.push(id);
  }
  const list = [...groups.values()];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      if (list[i].look !== list[j].look || list[i].colour === list[j].colour) continue;
      // only the series of each colour that a reader must tell from one of the other colour
      const ia = list[i].ids.filter((x) => list[j].ids.some((y) => related(x, y)));
      if (!ia.length) continue;
      const jb = list[j].ids.filter((y) => ia.some((x) => related(x, y)));
      const a = hex(list[i].colour)!;
      const b = hex(list[j].colour)!;
      const who = `${ia.join('、')}（${list[i].colour}）与 ${jb.join('、')}（${list[j].colour}）`;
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
    if (!figureText.includes(line)) notes.push(`图标需要署名：在图注里写上 “${line}”（写在论文图注，不写进图里：图里的署名一眼就让人看出是工具生成的）`);
  }
  const sa = icons.filter((i) => LICENCES[i.license]?.shareAlike);
  if (sa.length) notes.push(`图标 ${sa.map((i) => i.name).join('、')} 是 ${[...new Set(sa.map((i) => i.license))].join('、')}（相同方式共享）：用了它的图也要以同样的许可发布，多数期刊的 CC BY 图做不到；换一个 CC0 或 CC BY 的图标`);
  return notes;
}

/** Objects drawn partly outside the page (they are cut off there): ids with how far they reach, mm. */
export function offPage(scene: Scene): string[] {
  const out: string[] = [];
  for (const [id, b] of Object.entries(scene.boxes ?? {})) {
    if (!b || ![b.x0, b.y0, b.x1, b.y1].every(Number.isFinite)) continue;
    const over = Math.max(-b.x0, -b.y0, b.x1 - scene.width, b.y1 - scene.height);
    if (over > 0.05) out.push(`${id} 有 ${Number(over.toFixed(1))} mm 画在画幅外面，导出时会被裁掉：移进来，或加大 size`);
  }
  return out;
}

/** Whether segment [x0, y0, x1, y1] passes through box b (Liang–Barsky). */
function segmentInBox([x0, y0, x1, y1]: readonly number[], b: Box): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = x1 - x0;
  const dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - b.x0], [dx, b.x1 - x0], [-dy, y0 - b.y0], [dy, b.y1 - y0]] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) t0 = Math.max(t0, r);
      else t1 = Math.min(t1, r);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/** Objects whose box a line should not cross unless it ends there. */
const SOLID_BOXES = new Set(['node', 'icon', 'tokens', 'matrix', 'sparkline', 'neurons', 'table']);
/** Ellipses and circles: a group's frame cutting into one is checked against the curve, not its bounding box. */
const ROUND_SHAPES = new Set(['ellipse', 'circle']);
/** 1 pt in mm. */
const PT_MM = 25.4 / 72;

/**
 * Suggestions about the layout of a schematic: objects whose text is all under 5 pt (hard to read printed),
 * and connections that run through the middle of a box they neither start nor end at.
 */
export function layoutNotes(scene: Scene, written: DiagramAsset): string[] {
  const out: string[] = [];
  const objects = (written.objects ?? {}) as Record<string, Record<string, unknown> & { type?: string }>;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  // text: the largest size of each object's text (scripts are smaller on purpose)
  const largest = new Map<string, number>();
  for (const i of scene.items) {
    if (!i.text || i.aux) continue;
    const id = baseOf(i.id);
    largest.set(id, Math.max(largest.get(id) ?? 0, i.text.size));
  }
  for (const [id, size] of largest) {
    const pt = size / PT_MM;
    if (pt < 5 - 1e-6) out.push(`${id} 的文字只有 ${pt.toFixed(1)} pt：印刷后小于 5 pt 很难读，加大字号或给它更多地方`);
  }
  // lines through boxes
  const boxes = Object.entries(scene.boxes ?? {}).filter(([id]) => SOLID_BOXES.has(objectOf(id)?.type ?? '') && !objectOf(id)?.aux);
  const ends = (o: Record<string, unknown>) =>
    (['from', 'to', 'points'] as const)
      .flatMap((k) => (Array.isArray(o[k]) ? (o[k] as unknown[]) : [o[k]]))
      .flatMap((e) => (Array.isArray(e) ? e : [e]))
      .filter((e): e is string => typeof e === 'string')
      .map((e) => e.split('.')[0].trim());
  // a box drawn after a line with an opaque fill hides it there: the line goes behind (a time axis under its stages)
  const filledAt = new Map<string, number>();
  scene.items.forEach((i, order) => {
    const id = baseOf(i.id);
    if (!i.text && isOpaque(i.fill) && (i.opacity ?? 1) >= 0.8 && !filledAt.has(id)) filledAt.set(id, order);
  });
  const seen = new Set<string>();
  for (const [order, i] of scene.items.entries()) {
    const o = objectOf(i.id);
    if (!o || !['connector', 'line', 'polyline'].includes(o.type ?? '') || o.overlap === true || i.aux || i.text || !i.d) continue;
    if (!i.stroke || i.stroke === 'none') continue;
    const own = new Set(ends(o));
    const segs = outlineOf(i.d, true, true).flat();
    if (!segs.length) continue;
    const tips = [segs[0].slice(0, 2), segs[segs.length - 1].slice(2, 4)] as [number, number][];
    for (const [bid, b] of boxes) {
      if (own.has(baseOf(bid)) || baseOf(bid) === baseOf(i.id)) continue;
      if ((filledAt.get(baseOf(bid)) ?? -1) > order) continue;
      const inner = { x0: b.x0 + 0.6, y0: b.y0 + 0.6, x1: b.x1 - 0.6, y1: b.y1 - 0.6 };
      if (!(inner.x1 > inner.x0 && inner.y1 > inner.y0)) continue;
      // an end inside the box: the line is attached there
      if (tips.some(([x, y]) => x >= b.x0 - 0.3 && x <= b.x1 + 0.3 && y >= b.y0 - 0.3 && y <= b.y1 + 0.3)) continue;
      if (segs.some((sg) => segmentInBox(sg, inner))) {
        const key = `${baseOf(i.id)}|${baseOf(bid)}`;
        if (!seen.has(key)) out.push(`${baseOf(i.id)} 从 ${baseOf(bid)} 的框中间穿过：绕开它（route: 'over'、via、折线），或确实要经过时写 overlap: true`);
        seen.add(key);
      }
    }
  }
  // arrow tips inside a box (the line runs on into the shape instead of stopping at its edge)
  const tipSeen = new Set<string>();
  for (const [id, o] of Object.entries(objects)) {
    if (!['connector', 'line', 'polyline', 'arrow', 'arc'].includes(o.type ?? '') || o.overlap === true) continue;
    const arrow = (o.arrow as string | undefined) ?? (o.type === 'connector' || o.type === 'arrow' ? 'end' : undefined);
    if (!arrow || arrow === 'none') continue;
    const startAt = scene.anchors[`${id}.start`];
    const endAt = scene.anchors[`${id}.end`];
    const tips: [[number, number] | undefined, [number, number] | undefined][] = [
      [arrow === 'end' || arrow === 'both' ? endAt : undefined, startAt],
      [arrow === 'start' || arrow === 'both' ? startAt : undefined, endAt],
    ];
    for (const [tip, other] of tips) {
      if (!tip) continue;
      for (const [bid, b] of boxes) {
        // icons have ink of any shape: an arrow may point into their box
        if (baseOf(bid) === id || objectOf(bid)?.type === 'icon') continue;
        // a line wholly inside a box (a panel drawn as a node behind its contents) is on it, not into it
        if (other && other[0] > b.x0 && other[0] < b.x1 && other[1] > b.y0 && other[1] < b.y1) continue;
        if (Math.min(tip[0] - b.x0, b.x1 - tip[0], tip[1] - b.y0, b.y1 - tip[1]) <= 0.5) continue;
        // inside the shape as drawn (a circle node's outline, not its box), more than 0.5 mm from its edge
        const outline = scene.items
          .filter((i) => baseOf(i.id) === baseOf(bid) && i.d && !i.text && !i.aux && (isOpaque(i.fill) || (i.stroke && i.stroke !== 'none')))
          .flatMap((i) => outlineOf(i.d!, true));
        const inShape = outline.some((sub) => {
          let odd = false;
          for (const [x0, y0, x1, y1] of sub) if (y0 > tip[1] !== y1 > tip[1] && tip[0] < x0 + ((tip[1] - y0) * (x1 - x0)) / (y1 - y0)) odd = !odd;
          return odd;
        });
        if (!inShape) continue;
        const depth = Math.min(
          ...outline.flat().map(([x0, y0, x1, y1]) => {
            const dx = x1 - x0;
            const dy = y1 - y0;
            const L = dx * dx + dy * dy;
            const t = L ? Math.max(0, Math.min(1, ((tip[0] - x0) * dx + (tip[1] - y0) * dy) / L)) : 0;
            return Math.hypot(tip[0] - x0 - t * dx, tip[1] - y0 - t * dy);
          }),
        );
        if (depth > 0.5 && !tipSeen.has(`${id}|${bid}`)) {
          tipSeen.add(`${id}|${bid}`);
          out.push(`${id} 的箭头尖落在 ${baseOf(bid)} 的框里面 ${depth.toFixed(1)} mm：让它停在框的边上（connector 连到对象本身，或用 'x.left' 这样的锚点）`);
        }
      }
    }
  }
  // solid boxes drawn over each other in part (a token row pressed into a node), neither holding the other
  const solid = boxes.filter(([id]) => !['table', 'neurons'].includes(objectOf(id)?.type ?? ''));
  const contains = (a: Box, b: Box) => a.x0 <= b.x0 + 0.05 && a.y0 <= b.y0 + 0.05 && a.x1 >= b.x1 - 0.05 && a.y1 >= b.y1 - 0.05;
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const [an, a] = solid[i];
      const [bn, b] = solid[j];
      if (baseOf(an) === baseOf(bn) || objectOf(an)?.overlap === true || objectOf(bn)?.overlap === true) continue;
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (w > 0.3 && h > 0.3 && !contains(a, b) && !contains(b, a)) out.push(`${baseOf(an)} 和 ${baseOf(bn)} 的框互相压住（重叠 ${w.toFixed(1)} × ${h.toFixed(1)} mm）`);
    }
  return out;
}

/** Groups whose boxes overlap without one holding the other (two stages drawn over each other). */
export function groupOverlaps(scene: Scene, written: DiagramAsset, frameBoxes: Record<string, Box> = {}): string[] {
  const objects = (written.objects ?? {}) as Record<string, { type?: string; overlap?: boolean; members?: string[] }>;
  const groups = Object.entries(scene.boxes ?? {}).filter(([id]) => objects[id]?.type === 'group' && objects[id]?.overlap !== true);
  const out: string[] = [];
  const holds = (a: Box, b: Box) => a.x0 <= b.x0 + 0.05 && a.y0 <= b.y0 + 0.05 && a.x1 >= b.x1 - 0.05 && a.y1 >= b.y1 - 0.05;
  // a group's box over part of a box (or a plot frame) that is not in it: the stage cuts through something else
  const members = (g: string, seen = new Set<string>()): Set<string> => {
    for (const m of objects[g]?.members ?? []) if (!seen.has(m)) {
      seen.add(m);
      if (objects[m]?.type === 'group') members(m, seen);
    }
    return seen;
  };
  const others: [string, Box][] = [
    ...Object.entries(scene.boxes ?? {}).filter(([id]) => (SOLID_BOXES.has(objects[baseOf(id)]?.type ?? '') || ROUND_SHAPES.has(objects[id]?.type ?? '')) && objects[baseOf(id)]?.overlap !== true),
    ...Object.entries(frameBoxes),
  ];
  // a group's rectangle reaching into an ellipse or circle by more than 0.2 mm (not merely its bounding box's corner)
  const intoRound = (g: Box, b: Box) => {
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
    const rx = (b.x1 - b.x0) / 2 - 0.2, ry = (b.y1 - b.y0) / 2 - 0.2;
    if (rx <= 0 || ry <= 0) return false;
    const px = Math.min(Math.max(cx, g.x0), g.x1), py = Math.min(Math.max(cy, g.y0), g.y1);
    return ((px - cx) / rx) ** 2 + ((py - cy) / ry) ** 2 < 1;
  };
  for (const [gn, g] of groups) {
    const mine = members(gn);
    for (const [on, b] of others) {
      if (mine.has(baseOf(on))) continue;
      const w = Math.min(g.x1, b.x1) - Math.max(g.x0, b.x0);
      const h = Math.min(g.y1, b.y1) - Math.max(g.y0, b.y0);
      if (ROUND_SHAPES.has(objects[on]?.type ?? '') && !intoRound(g, b)) continue;
      if (w > 0.2 && h > 0.2 && !holds(g, b) && !holds(b, g)) out.push(`组 ${gn} 的框压在 ${baseOf(on)} 上（重叠 ${w.toFixed(1)} × ${h.toFixed(1)} mm，它不是组员）`);
    }
  }
  for (let i = 0; i < groups.length; i++)
    for (let j = i + 1; j < groups.length; j++) {
      const [an, a] = groups[i];
      const [bn, b] = groups[j];
      const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (w > 0.2 && h > 0.2 && !holds(a, b) && !holds(b, a)) out.push(`组 ${an} 和 ${bn} 的框互相压住（重叠 ${w.toFixed(1)} × ${h.toFixed(1)} mm）`);
    }
  return out;
}

/** Object types whose text is data furniture (ticks, legends, tables), left out of the schematic-text screens. */
const DATA_TYPES = new Set(['axes', 'plot', 'points', 'dataLine', 'bars', 'histogram', 'heatmap', 'pie', 'pies', 'boxplot', 'summary', 'significance', 'legend', 'colorbar', 'contour', 'survival', 'letters', 'groupText', 'directLabels', 'geo', 'graticule', 'mapScale', 'scaleBar', 'sparkline', 'table', 'band', 'span', 'events', 'intervals', 'panelLabels', 'scatter', 'guide', 'dimension']);
const CREDIT = /(licen[cs]ed under|creativecommons|\bCC[- ]?BY\b|\bCC0\b|\bicons? by\b|©|\bcopyright\b|https?:\/\/|www\.)/i;
const DASHED_FRAMES = new Set(['group', 'panel', 'rect', 'hull']);
/** Free text and text on lines: where explanatory phrases go (node and box names are not counted). */
const NOTE_TYPES = new Set(['label', 'connector', 'callout', 'brace', 'line', 'polyline', 'arc', 'expand']);

/**
 * Habits that make a schematic read as machine-made next to figures people draw (blind tests of
 * rebuilt main figures): credits and links inside the figure, many small explanatory phrases, many
 * dashed group frames, and text all of one small size. Suggestions only.
 */
export function styleNotes(scene: Scene, written: DiagramAsset): string[] {
  const out: string[] = [];
  const objects = (written.objects ?? {}) as Record<string, Record<string, unknown> & { type?: string }>;
  const objectOf = (id: string) => objects[id] ?? objects[baseOf(id)];
  const texts = new Map<string, { id: string; content: string; size: number; weight: number }>();
  for (const i of scene.items) {
    if (!i.text || i.aux) continue;
    const o = objectOf(i.id);
    if (o?.aux) continue;
    const key = `${i.id}\u0000${i.text.content}`;
    if (!texts.has(key)) texts.set(key, { id: baseOf(i.id), content: i.text.content, size: i.text.size / PT_MM, weight: i.text.weight });
    if (o && DATA_TYPES.has(o.type ?? '')) texts.get(key)!.id = '';
  }
  const all = [...texts.values()];
  const credits = [...new Set(all.filter((t) => CREDIT.test(t.content)).map((t) => t.id || '(数据图)'))];
  if (credits.length) out.push(`${credits.join('、')} 在图里写了署名、许可或网址：论文图几乎从不这样做，一眼就像工具生成的；署名放到图注里`);
  const schem = all.filter((t) => t.id);
  // the size screens are for method schematics (boxes joined by connectors), not physics or data drawings
  const method = Object.values(objects).filter((o) => o.type === 'node').length >= 3 && Object.values(objects).some((o) => o.type === 'connector');
  if (method && schem.length >= 8) {
    const sizes = schem.map((t) => t.size).sort((a, b) => a - b);
    const median = sizes[Math.floor(sizes.length / 2)];
    const max = sizes[sizes.length - 1];
    const words = (c: string) => (c.match(/[A-Za-z0-9]+/g) ?? []).length + (c.match(/[\u4e00-\u9fff]/g) ?? []).length / 2;
    const phrases = [...new Set(schem.filter((t) => NOTE_TYPES.has(objectOf(t.id)?.type ?? '') && t.weight < 600 && words(t.content) >= 4).map((t) => t.id))];
    if (phrases.length > 4)
      out.push(`说明性的短句有 ${phrases.length} 处（${phrases.slice(0, 6).join('、')}${phrases.length > 6 ? ' 等' : ''}）：人画的论文图很少一步步解释，这是生成图最明显的特征之一；brief 没要求的说明删掉，留给正文或图注`);
    if (max / median < 1.3) out.push(`示意图的文字几乎一样大（最大 ${max.toFixed(1)} pt，中位 ${median.toFixed(1)} pt）：缺少层次，像自动排版；把阶段名、模块名加大加粗（中位的 1.4 倍以上）`);
    if (median < 6 - 1e-6) out.push(`示意图多数文字只有 ${median.toFixed(1)} pt：内容塞得太多；删掉次要的字，让主要标签至少 7 pt`);
  }
  const stand = Object.entries(objects).filter(([, o]) => o.type === 'node' && o.placeholder !== undefined).map(([id]) => id);
  if (stand.length) out.push(`${stand.join('、')} 还是占位图：换成真实图片（images 里加上，节点写 image: '名字'），占位图会让人一眼看出图没画完`);
  const dashed = Object.entries(objects).filter(([, o]) => DASHED_FRAMES.has(o.type ?? '') && o.dash && !o.aux).map(([id]) => id);
  if (dashed.length > 2) out.push(`虚线分组框有 ${dashed.length} 个（${dashed.slice(0, 6).join('、')}${dashed.length > 6 ? ' 等' : ''}）：处处用虚线圆角框分组是生成图的常见样子；只留最需要的一两个，其余改用底色块、实线或留白分组`);
  return out;
}

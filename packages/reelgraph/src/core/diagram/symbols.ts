/**
 * Symbols the bundled fonts lack that method figures use (✗ ✔ ❄ 🔥 ⋮ ⚙ 🔒 …), drawn as outlines of our own
 * in the text: each sits on the baseline and advances like a character, coloured as the text, sized by
 * the font size. Outlines are in em (x right, y up from the baseline), filled nonzero: solid parts run
 * counter-clockwise, holes clockwise.
 */

type Pt = [number, number];
type Poly = Pt[];

export interface SymbolGlyph {
  /** Advance, em. */
  advance: number;
  polys: Poly[];
}

/** Signed area (positive: counter-clockwise with y up). */
const area = (p: Poly) => p.reduce((s, [x0, y0], k) => s + x0 * p[(k + 1) % p.length][1] - p[(k + 1) % p.length][0] * y0, 0) / 2;
const solid = (p: Poly): Poly => (area(p) < 0 ? [...p].reverse() : p);
const hole = (p: Poly): Poly => (area(p) > 0 ? [...p].reverse() : p);

/** A stroke from a to b, `w` wide, with square ends reaching w/2 past each end when `cap`. */
function bar(a: Pt, b: Pt, w: number, cap = false): Poly {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy);
  const ux = dx / l;
  const uy = dy / l;
  const e = cap ? w / 2 : 0;
  const [ax, ay] = [a[0] - ux * e, a[1] - uy * e];
  const [bx, by] = [b[0] + ux * e, b[1] + uy * e];
  const nx = (-uy * w) / 2;
  const ny = (ux * w) / 2;
  return solid([
    [ax + nx, ay + ny],
    [ax - nx, ay - ny],
    [bx - nx, by - ny],
    [bx + nx, by + ny],
  ]);
}

/** A polyline stroked `w` wide (each segment a bar, round joints from discs). */
function stroke(points: Pt[], w: number): Poly[] {
  const out: Poly[] = [];
  for (let k = 0; k + 1 < points.length; k++) out.push(bar(points[k], points[k + 1], w));
  for (const p of points) out.push(disc(p, w / 2, 16));
  return out;
}

function disc([cx, cy]: Pt, r: number, n = 32): Poly {
  return solid(Array.from({ length: n }, (_, k) => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + r * Math.sin((2 * Math.PI * k) / n)] as Pt));
}

function rect(x0: number, y0: number, x1: number, y1: number): Poly {
  return solid([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);
}

/** A rectangle outline `w` thick (outer solid, inner hole). */
function frame(x0: number, y0: number, x1: number, y1: number, w: number): Poly[] {
  return [rect(x0, y0, x1, y1), hole(rect(x0 + w, y0 + w, x1 - w, y1 - w))];
}

/** Points along a cubic Bézier (excluding its start). */
function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 12): Pt[] {
  return Array.from({ length: n }, (_, k) => {
    const t = (k + 1) / n;
    const u = 1 - t;
    return [
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ] as Pt;
  });
}

const CROSS = (w: number): SymbolGlyph => ({ advance: 0.78, polys: [bar([0.14, 0.06], [0.64, 0.66], w, true), bar([0.14, 0.66], [0.64, 0.06], w, true)] });
const CHECK = (w: number): SymbolGlyph => ({ advance: 0.8, polys: stroke([[0.1, 0.36], [0.3, 0.1], [0.7, 0.7]], w) });

function snowflake(): SymbolGlyph {
  const c: Pt = [0.42, 0.36];
  const R = 0.36;
  const polys: Poly[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k + Math.PI / 2;
    const tip: Pt = [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)];
    polys.push(bar(c, tip, 0.06, false));
    // a V of two small branches two thirds of the way out
    const m: Pt = [c[0] + 0.62 * R * Math.cos(a), c[1] + 0.62 * R * Math.sin(a)];
    for (const s of [-1, 1]) {
      const b = a + (s * Math.PI) / 4;
      polys.push(bar(m, [m[0] + 0.14 * Math.cos(b), m[1] + 0.14 * Math.sin(b)], 0.05, false));
    }
  }
  polys.push(disc(c, 0.06, 16));
  return { advance: 0.84, polys };
}

function flame(): SymbolGlyph {
  // an outer tongue of flame with an inner one cut out
  const outer: Pt[] = [[0.4, -0.02]];
  outer.push(...cubic([0.4, -0.02], [0.17, -0.02], [0.06, 0.16], [0.1, 0.34]));
  outer.push(...cubic([0.1, 0.34], [0.14, 0.52], [0.3, 0.58], [0.34, 0.8]));
  outer.push(...cubic([0.34, 0.8], [0.46, 0.68], [0.48, 0.56], [0.46, 0.46]));
  outer.push(...cubic([0.46, 0.46], [0.54, 0.52], [0.58, 0.6], [0.58, 0.66]));
  outer.push(...cubic([0.58, 0.66], [0.72, 0.5], [0.76, 0.3], [0.7, 0.16]));
  outer.push(...cubic([0.7, 0.16], [0.64, 0.04], [0.54, -0.02], [0.4, -0.02]).slice(0, -1));
  const inner: Pt[] = [[0.41, 0.06]];
  inner.push(...cubic([0.41, 0.06], [0.3, 0.06], [0.24, 0.14], [0.27, 0.24]));
  inner.push(...cubic([0.27, 0.24], [0.3, 0.33], [0.38, 0.36], [0.4, 0.46]));
  inner.push(...cubic([0.4, 0.46], [0.47, 0.38], [0.52, 0.32], [0.54, 0.26]));
  inner.push(...cubic([0.54, 0.26], [0.58, 0.14], [0.52, 0.06], [0.41, 0.06]).slice(0, -1));
  return { advance: 0.82, polys: [solid(outer), hole(inner)] };
}

function gear(): SymbolGlyph {
  const c: Pt = [0.42, 0.36];
  const teeth = 8;
  const pts: Pt[] = [];
  for (let k = 0; k < teeth * 4; k++) {
    const a = (2 * Math.PI * k) / (teeth * 4);
    const r = k % 4 === 1 || k % 4 === 2 ? 0.36 : 0.28;
    pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
  }
  return { advance: 0.84, polys: [solid(pts), hole(disc(c, 0.11, 24))] };
}

function lock(open: boolean): SymbolGlyph {
  const polys: Poly[] = [rect(0.12, -0.02, 0.68, 0.4)];
  // the shackle: a U of two bars and a half ring
  const r = 0.17;
  const w = 0.07;
  const cx = 0.4;
  const top = 0.56;
  const arc: Pt[] = [];
  for (let k = 0; k <= 16; k++) {
    const a = (Math.PI * k) / 16;
    arc.push([cx + r * Math.cos(a), top + r * Math.sin(a)]);
  }
  polys.push(...stroke(arc, w));
  polys.push(bar([cx + r, top], [cx + r, open ? 0.5 : 0.38], w));
  polys.push(bar([cx - r, top], [cx - r, 0.38], w));
  polys.push(hole(disc([0.4, 0.2], 0.06, 16)));
  return { advance: 0.8, polys };
}

function bolt(): SymbolGlyph {
  return {
    advance: 0.62,
    polys: [
      solid([
        [0.36, 0.8],
        [0.08, 0.32],
        [0.29, 0.32],
        [0.2, -0.06],
        [0.54, 0.44],
        [0.33, 0.44],
      ]),
    ],
  };
}

/** A ring (an ellipse's outline, `w` thick) round [cx, cy] with radii rx, ry. */
function ring([cx, cy]: Pt, rx: number, ry: number, w: number, n = 40): Poly[] {
  const at = (r: number, q: number, k: number): Pt => [cx + r * Math.cos((2 * Math.PI * k) / n), cy + q * Math.sin((2 * Math.PI * k) / n)];
  const outer = Array.from({ length: n }, (_, k) => at(rx + w / 2, ry + w / 2, k));
  const inner = Array.from({ length: n }, (_, k) => at(rx - w / 2, ry - w / 2, k));
  return [solid(outer), hole(inner)];
}

/** ☺ ☹: a face as tall as a capital, smiling or frowning. */
function face(smile: boolean): SymbolGlyph {
  const c: Pt = [0.42, 0.33];
  const mouth = Array.from({ length: 13 }, (_, k): Pt => {
    const t = Math.PI * (1.2 + (0.6 * k) / 12);
    return smile ? [c[0] + 0.19 * Math.cos(t), c[1] + 0.02 + 0.19 * Math.sin(t)] : [c[0] + 0.19 * Math.cos(t), c[1] - 0.27 - 0.19 * Math.sin(t)];
  });
  return { advance: 0.84, polys: [...ring(c, 0.33, 0.33, 0.06), disc([c[0] - 0.11, c[1] + 0.09], 0.045, 16), disc([c[0] + 0.11, c[1] + 0.09], 0.045, 16), ...stroke(mouth, 0.055)] };
}

const box = (inner: Poly[] = []): SymbolGlyph => ({ advance: 0.84, polys: [...frame(0.1, -0.02, 0.74, 0.62, 0.06), ...inner] });

export const SYMBOLS: Record<string, SymbolGlyph> = {
  '✗': CROSS(0.1),
  '✘': CROSS(0.13),
  '✕': CROSS(0.08),
  '❌': CROSS(0.14),
  '✔': CHECK(0.13),
  '✅': CHECK(0.14),
  '❄': snowflake(),
  '🔥': flame(),
  '⚙': gear(),
  '🔒': lock(false),
  '🔓': lock(true),
  '⚡': bolt(),
  '⋮': { advance: 0.4, polys: [disc([0.2, 0.06], 0.055, 16), disc([0.2, 0.3], 0.055, 16), disc([0.2, 0.54], 0.055, 16)] },
  '►': { advance: 0.8, polys: [solid([[0.1, 0.02], [0.7, 0.32], [0.1, 0.62]])] },
  '⏵': { advance: 0.8, polys: [solid([[0.16, 0.04], [0.66, 0.32], [0.16, 0.6]])] },
  '⏸': { advance: 0.7, polys: [rect(0.14, 0.04, 0.29, 0.6), rect(0.41, 0.04, 0.56, 0.6)] },
  '☐': box(),
  '☑': box(stroke([[0.22, 0.32], [0.38, 0.14], [0.64, 0.5]], 0.08)),
  '☒': box([bar([0.24, 0.12], [0.6, 0.48], 0.07, false), bar([0.24, 0.48], [0.6, 0.12], 0.07, false)]),
  '☺': face(true),
  '☹': face(false),
  // ⓪ (the fonts have ① to ⑳ but not the zero)
  '⓪': { advance: 0.84, polys: [...ring([0.42, 0.33], 0.33, 0.33, 0.05), ...ring([0.42, 0.33], 0.115, 0.19, 0.055)] },
  '⟶': { advance: 1.4, polys: [rect(0.08, 0.29, 1.18, 0.35), solid([[1.08, 0.16], [1.32, 0.32], [1.08, 0.48]])] },
};

/** Splits text around the characters drawn from SYMBOLS (kept, as the odd parts). */
export const SYMBOL_SPLIT = new RegExp(`(${Object.keys(SYMBOLS).join('|')})`, 'u');

/** Whether a character is drawn from SYMBOLS rather than a font. */
export const isSymbol = (ch: string) => ch in SYMBOLS;

/**
 * A symbol's outline as SVG path data at `size` mm per em: origin at the start of the baseline, y down.
 * Returns its advance (mm) and how far the ink reaches above (negative) and below the baseline.
 */
export function symbolPath(ch: string, size: number): { d: string; width: number; inkTop: number; inkBottom: number } {
  const g = SYMBOLS[ch];
  const f = (v: number) => Number(v.toFixed(4));
  let inkTop = 0;
  let inkBottom = 0;
  const d = g.polys
    .map((p) => {
      for (const [, y] of p) {
        inkTop = Math.min(inkTop, -y * size);
        inkBottom = Math.max(inkBottom, -y * size);
      }
      return `M${p.map(([x, y]) => `${f(x * size)} ${f(-y * size)}`).join('L')}Z`;
    })
    .join('');
  return { d, width: g.advance * size, inkTop, inkBottom };
}

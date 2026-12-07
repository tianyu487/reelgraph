/**
 * Text → glyph outlines, with the fonts ReelGraph ships (fontkit reads the woff2
 * files directly, including the variable weight axis).
 *
 * The bundled fonts are split into unicode-range subsets (Noto Sans SC has 101
 * files); a face list says which file holds which characters. Where the list
 * comes from depends on the environment: on the server the fontsource package
 * on disk, in the browser the @font-face rules the page already loaded (so the
 * single-file demo, whose fonts are inlined, works too). See ./fonts-*.ts.
 *
 * Loading is async; shaping is synchronous once the characters are loaded.
 */
import { FIGURE_LATIN_FAMILY, MONO_FAMILY, SANS_FAMILY } from '../fonts';
import { pathData } from './svgpath';

export interface FaceSource {
  /** CSS family name, e.g. "Noto Sans SC Variable". */
  family: string;
  /** Inclusive code point ranges this file covers. */
  ranges: [number, number][];
  /** The font file. */
  load(): Promise<ArrayBuffer | Uint8Array>;
}

/** fontkit's surface that we use. */
interface FkPath {
  commands: { command: string; args: number[] }[];
}
interface FkGlyph {
  id: number;
  path: FkPath;
  advanceWidth: number;
}
interface FkFont {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  variationAxes: Record<string, unknown>;
  getVariation(v: Record<string, number>): FkFont;
  layout(text: string, features?: Record<string, boolean>): { glyphs: FkGlyph[]; positions: { xAdvance: number; xOffset: number; yOffset: number }[] };
}

export class FontError extends Error {}

let sources: FaceSource[] = [];
const loaded = new Map<FaceSource, FkFont>();
const pending = new Map<FaceSource, Promise<void>>();
const instances = new Map<string, FkFont>();
let fontkitModule: { create(data: Uint8Array): unknown } | null = null;

/** Where font files come from. Set once per environment. */
export function setFaceSources(list: FaceSource[]) {
  sources = list;
  loaded.clear();
  pending.clear();
  instances.clear();
}

/**
 * The files a figure family draws from, in order: a character comes from the first that has it.
 * sans: Latin, Greek and Cyrillic in Arimo (Arial's widths), the rest (Chinese) in Noto Sans SC;
 * mono: JetBrains Mono, then the same as sans.
 */
const FACE_ORDER: Record<'sans' | 'mono', string[]> = {
  sans: [FIGURE_LATIN_FAMILY, SANS_FAMILY],
  mono: [MONO_FAMILY, FIGURE_LATIN_FAMILY, SANS_FAMILY],
};

/** The name a family's text is recorded under (exports name their embedded fonts after it). */
export const familyName = (family: 'sans' | 'mono') => (family === 'mono' ? MONO_FAMILY : SANS_FAMILY);
/** The family a recorded name stands for. */
export const familyOf = (name: string): 'sans' | 'mono' => (name === MONO_FAMILY ? 'mono' : 'sans');

const WHITESPACE: Record<string, number> = { ' ': 1, ' ': 1, ' ': 0.6, ' ': 0.6 };

function inFamily(family: string, cp: number): FaceSource | undefined {
  return sources.find((s) => s.family === family && s.ranges.some(([a, b]) => cp >= a && cp <= b));
}

/** The file a character of a figure family is drawn from (the export embeds exactly that one). */
export function faceOf(family: 'sans' | 'mono', cp: number): FaceSource | undefined {
  for (const name of FACE_ORDER[family]) {
    const face = inFamily(name, cp);
    if (face) return face;
  }
  return undefined;
}

/** Whether everything needed to shape these characters is already loaded (no waiting). */
export function textReady(family: 'sans' | 'mono', text: string): boolean {
  for (const ch of text) {
    if (ch in WHITESPACE) continue;
    const face = faceOf(family, ch.codePointAt(0)!);
    if (face && !loaded.has(face)) return false;
  }
  return true;
}

/** Loads whatever is needed to shape these characters. */
export async function loadText(family: 'sans' | 'mono', text: string): Promise<void> {
  const need = new Set<FaceSource>();
  for (const ch of text) {
    if (ch in WHITESPACE) continue;
    const face = faceOf(family, ch.codePointAt(0)!);
    if (face && !loaded.has(face)) need.add(face);
  }
  if (!need.size) return;
  if (!fontkitModule) fontkitModule = (await import('fontkit')) as unknown as { create(data: Uint8Array): unknown };
  await Promise.all(
    [...need].map((face) => {
      let p = pending.get(face);
      if (!p) {
        p = face.load().then((data) => {
          const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
          loaded.set(face, fontkitModule!.create(bytes) as FkFont);
        });
        pending.set(face, p);
      }
      return p;
    }),
  );
}

function instance(face: FaceSource, weight: number): FkFont {
  const key = `${face.family}|${face.ranges[0]?.[0]}|${weight}`;
  let font = instances.get(key);
  if (!font) {
    const base = loaded.get(face)!;
    // within the file's own weight axis (Arimo has 400–700, Noto Sans SC 100–900)
    const axis = (base.variationAxes ?? {}).wght as { min: number; max: number } | undefined;
    font = axis ? base.getVariation({ wght: Math.min(axis.max, Math.max(axis.min, weight)) }) : base;
    instances.set(key, font);
  }
  return font;
}

export interface ShapedText {
  /** Path data, already placed: origin at the start of the baseline, y down, in mm. */
  d: string;
  /** Where each character starts, from the start of the baseline (mm). For text kept as text. */
  xs: number[];
  width: number;
  /** How far the ink actually reaches above (negative) and below the baseline, mm (glyph outlines). */
  inkTop: number;
  inkBottom: number;
  ascent: number;
  descent: number;
}

/**
 * Glyph outlines of a single line of text.
 * @param size font size in mm
 */
/** Shaped lines by text and style: the same label is drawn many times while scanning and dragging. */
const shaped = new Map<string, ShapedText>();

export function shapeText(text: string, opts: { family: 'sans' | 'mono'; weight: number; size: number }): ShapedText {
  const key = `${opts.family}|${opts.weight}|${opts.size}|${text}`;
  const hit = shaped.get(key);
  if (hit) return hit;
  const result = shapeUncached(text, opts);
  if (shaped.size > 5000) shaped.clear();
  shaped.set(key, result);
  return result;
}

function shapeUncached(text: string, opts: { family: 'sans' | 'mono'; weight: number; size: number }): ShapedText {
  const parts: string[] = [];
  let x = 0;
  let ascent = 0;
  let descent = 0;
  let inkTop = 0;
  let inkBottom = 0;
  const xs: number[] = [];
  // runs of characters that live in the same file
  let i = 0;
  const chars = [...text];
  while (i < chars.length) {
    const ch = chars[i];
    if (ch in WHITESPACE) {
      xs.push(x);
      x += WHITESPACE[ch] * 0.26 * opts.size; // a space is about 0.26 em in these fonts
      i++;
      continue;
    }
    const cp = ch.codePointAt(0)!;
    const face = faceOf(opts.family, cp);
    if (!face) throw new FontError(`内置字体里没有字符 "${ch}"（U+${cp.toString(16).toUpperCase().padStart(4, '0')}）`);
    if (!loaded.has(face)) throw new FontError(`字符 "${ch}" 所在的字体文件还没有加载`);
    let j = i + 1;
    while (j < chars.length && !(chars[j] in WHITESPACE) && (faceOf(opts.family, chars[j].codePointAt(0)!) ?? face) === face) j++;
    const font = instance(face, opts.weight);
    const scale = opts.size / font.unitsPerEm;
    ascent = Math.max(ascent, font.ascent * scale);
    descent = Math.max(descent, -font.descent * scale);
    // no ligatures: one glyph per character, so text kept as text can be placed character by character
    const run = font.layout(chars.slice(i, j).join(''), { liga: false, clig: false, dlig: false });
    if (run.glyphs.length !== j - i) throw new FontError(`"${chars.slice(i, j).join('')}" 无法逐字排版`);
    run.glyphs.forEach((g, k) => {
      xs.push(x);
      if (g.id === 0) throw new FontError(`内置字体里没有字符 "${chars[i + k] ?? '?'}"`);
      const pos = run.positions[k];
      const ox = x + pos.xOffset * scale;
      const oy = -pos.yOffset * scale;
      parts.push(
        pathData(g.path.commands, (px, py) => {
          const yy = oy - py * scale;
          if (yy < inkTop) inkTop = yy;
          if (yy > inkBottom) inkBottom = yy;
          return [ox + px * scale, yy];
        }),
      );
      x += pos.xAdvance * scale;
    });
    i = j;
  }
  return { d: parts.filter(Boolean).join(''), xs, width: x, ascent, descent, inkTop, inkBottom };
}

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
import { CARLITO_FAMILY, FIGURE_LATIN_FAMILY, MONO_FAMILY, SANS_FAMILY, SERIF_FAMILY, SOURCE_SANS_FAMILY } from '../fonts';

/** The text families of figures. */
export type TextFamily = 'sans' | 'mono' | 'serif' | 'carlito' | 'sourcesans';
import { pathData } from './svgpath';

export interface FaceSource {
  /** CSS family name, e.g. "Noto Sans SC Variable". */
  family: string;
  /** Inclusive code point ranges this file covers. */
  ranges: [number, number][];
  /** An italic face (Arimo has them; Chinese and mono text stay upright). */
  italic?: boolean;
  /** A static file's weight (Carlito 400, 700); variable files have none and take any weight on their axis. */
  weight?: number;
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
  hasGlyphForCodePoint(cp: number): boolean;
}

export class FontError extends Error {}

let sources: FaceSource[] = [];
const loaded = new Map<FaceSource, FkFont>();
/**
 * Characters a file's unicode-range claims but its outlines lack (a subset's range is coarser than its
 * glyphs: Arimo's latin file lists U+2000-206F without ‰). Found once the file is loaded; such a character
 * then comes from the next file that has it.
 */
const lacks = new Map<FaceSource, Set<number>>();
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
 * mono: JetBrains Mono, then the same as sans; serif: Source Serif 4, then the same as sans; carlito: Carlito
 * (Calibri's widths, static 400 and 700 files: the nearest weight is used), then the same as sans; sourcesans:
 * Source Sans 3 (Myriad's sibling, Illustrator's default), then the same as sans.
 */
const FACE_ORDER: Record<TextFamily, string[]> = {
  sans: [FIGURE_LATIN_FAMILY, SANS_FAMILY],
  mono: [MONO_FAMILY, FIGURE_LATIN_FAMILY, SANS_FAMILY],
  serif: [SERIF_FAMILY, FIGURE_LATIN_FAMILY, SANS_FAMILY],
  carlito: [CARLITO_FAMILY, FIGURE_LATIN_FAMILY, SANS_FAMILY],
  sourcesans: [SOURCE_SANS_FAMILY, FIGURE_LATIN_FAMILY, SANS_FAMILY],
};

/** The name a family's text is recorded under (exports name their embedded fonts after it). */
export const familyName = (family: TextFamily) => (family === 'mono' ? MONO_FAMILY : family === 'serif' ? SERIF_FAMILY : family === 'carlito' ? CARLITO_FAMILY : family === 'sourcesans' ? SOURCE_SANS_FAMILY : SANS_FAMILY);
/** The family a recorded name stands for. */
export const familyOf = (name: string): TextFamily => (name === MONO_FAMILY ? 'mono' : name === SERIF_FAMILY ? 'serif' : name === CARLITO_FAMILY ? 'carlito' : name === SOURCE_SANS_FAMILY ? 'sourcesans' : 'sans');

/** The weights loaded for each character: static files come in 400 and 700. */
const STATIC_WEIGHTS = [400, 700];

const WHITESPACE: Record<string, number> = { ' ': 1, ' ': 1, ' ': 0.6, ' ': 0.6 };

function inFamily(family: string, cp: number, italic: boolean, weight: number): FaceSource | undefined {
  const all = sources.filter((s) => s.family === family && !!s.italic === italic && !lacks.get(s)?.has(cp) && s.ranges.some(([a, b]) => cp >= a && cp <= b));
  // static files: the nearest weight, the heavier of two as near (600 → 700)
  if (all.length > 1 && all.some((s) => s.weight !== undefined))
    return all.reduce((best, s) => {
      const d = Math.abs((s.weight ?? 400) - weight) - Math.abs((best.weight ?? 400) - weight);
      return d < 0 || (d === 0 && (s.weight ?? 400) > (best.weight ?? 400)) ? s : best;
    });
  return all[0];
}

/**
 * The file a character of a figure family is drawn from (the export embeds exactly that one). Italic text
 * takes a family's italic file where it has one, else its upright one (Chinese has no italic).
 */
export function faceOf(family: TextFamily, cp: number, italic = false, weight = 400): FaceSource | undefined {
  for (const name of FACE_ORDER[family]) {
    const face = (italic && inFamily(name, cp, true, weight)) || inFamily(name, cp, false, weight);
    if (face) return face;
  }
  return undefined;
}

/**
 * Roman numerals (Ⅱ, ⅳ): no bundled font has the number forms, and they are drawn exactly as the capital (small)
 * letters, so they are set as those letters.
 */
const ROMAN: Record<string, string> = { 'Ⅰ': 'I', 'Ⅱ': 'II', 'Ⅲ': 'III', 'Ⅳ': 'IV', 'Ⅴ': 'V', 'Ⅵ': 'VI', 'Ⅶ': 'VII', 'Ⅷ': 'VIII', 'Ⅸ': 'IX', 'Ⅹ': 'X', 'Ⅺ': 'XI', 'Ⅻ': 'XII', 'ⅰ': 'i', 'ⅱ': 'ii', 'ⅲ': 'iii', 'ⅳ': 'iv', 'ⅴ': 'v', 'ⅵ': 'vi', 'ⅶ': 'vii', 'ⅷ': 'viii', 'ⅸ': 'ix', 'ⅹ': 'x', 'ⅺ': 'xi', 'ⅻ': 'xii', 'Ⅼ': 'L', 'Ⅽ': 'C', 'Ⅾ': 'D', 'Ⅿ': 'M', 'ⅼ': 'l', 'ⅽ': 'c', 'ⅾ': 'd', 'ⅿ': 'm' };
export const fontText = (text: string) => (/[\u2160-\u217F]/u.test(text) ? text.replace(/[\u2160-\u217F]/gu, (c) => ROMAN[c] ?? c) : text);

/** Whether everything needed to shape these characters is already loaded (no waiting). */
export function textReady(family: TextFamily, text0: string, italic = false): boolean {
  const text = fontText(text0);
  for (const ch of text) {
    if (ch in WHITESPACE) continue;
    const cp = ch.codePointAt(0)!;
    // both weights of static files (the text's weight is not known here)
    for (const w of STATIC_WEIGHTS) {
      const face = faceOf(family, cp, italic, w);
      // not loaded, or loaded and found to lack it (loadText then moves on to the next file)
      if (face && (!loaded.has(face) || !loaded.get(face)!.hasGlyphForCodePoint(cp))) return false;
    }
  }
  return true;
}

/** Loads whatever is needed to shape these characters. */
export async function loadText(family: TextFamily, text0: string, italic = false): Promise<void> {
  const text = fontText(text0);
  // load, note what the loaded files lack, and load again for those characters until nothing is missing
  for (let round = 0; round < 16; round++) if (!(await loadRound(family, text, italic))) return;
}

/** One round of loadText: whether a loaded file turned out to lack a character it was chosen for. */
async function loadRound(family: TextFamily, text: string, italic: boolean): Promise<boolean> {
  const need = new Set<FaceSource>();
  for (const ch of text) {
    if (ch in WHITESPACE) continue;
    for (const w of STATIC_WEIGHTS) {
      const face = faceOf(family, ch.codePointAt(0)!, italic, w);
      if (face && !loaded.has(face)) need.add(face);
    }
  }
  if (need.size && !fontkitModule) fontkitModule = (await import('fontkit')) as unknown as { create(data: Uint8Array): unknown };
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
  let missing = false;
  for (const ch of new Set(text)) {
    if (ch in WHITESPACE) continue;
    const cp = ch.codePointAt(0)!;
    for (const w of STATIC_WEIGHTS) {
      const face = faceOf(family, cp, italic, w);
      const font = face && loaded.get(face);
      if (face && font && !font.hasGlyphForCodePoint(cp)) {
        lacks.set(face, (lacks.get(face) ?? new Set()).add(cp));
        missing = true;
      }
    }
  }
  return missing;
}

/**
 * The advance of a space character, em, from the file that draws it (Arimo's U+0020 is 569/2048 = 0.2778 em,
 * JetBrains Mono's 0.6 em), so text kept as text and text drawn as outlines space the same. A space the file
 * lacks is a fraction of its word space (WHITESPACE).
 */
const spaces = new Map<string, number>();
function spaceEm(ch: string, family: TextFamily, italic: boolean, weight: number): number {
  const key = `${ch}|${family}|${italic ? 'i' : ''}|${weight}`;
  const hit = spaces.get(key);
  if (hit !== undefined) return hit;
  const face = faceOf(family, 0x20, italic, weight);
  if (!face || !loaded.has(face)) return WHITESPACE[ch] * (family === 'mono' ? 0.6 : family === 'serif' ? 0.23 : family === 'carlito' ? 0.226 : family === 'sourcesans' ? 0.2 : 569 / 2048);
  const font = instance(face, weight);
  const own = font.layout(ch);
  const word = font.layout(' ').positions[0].xAdvance / font.unitsPerEm;
  const em = own.glyphs.length === 1 && own.glyphs[0].id !== 0 ? own.positions[0].xAdvance / font.unitsPerEm : WHITESPACE[ch] * word;
  spaces.set(key, em);
  return em;
}

function instance(face: FaceSource, weight: number): FkFont {
  const key = `${face.family}|${face.italic ? 'i' : ''}|${face.weight ?? ''}|${face.ranges[0]?.[0]}|${weight}`;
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

export function shapeText(text: string, opts: { family: TextFamily; weight: number; size: number; italic?: boolean }): ShapedText {
  const key = `${opts.family}|${opts.weight}|${opts.italic ? 'i' : ''}|${opts.size}|${text}`;
  const hit = shaped.get(key);
  if (hit) return hit;
  const result = shapeUncached(fontText(text), opts);
  if (shaped.size > 5000) shaped.clear();
  shaped.set(key, result);
  return result;
}

function shapeUncached(text: string, opts: { family: TextFamily; weight: number; size: number; italic?: boolean }): ShapedText {
  const it = !!opts.italic;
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
      x += spaceEm(ch, opts.family, it, opts.weight) * opts.size;
      i++;
      continue;
    }
    const cp = ch.codePointAt(0)!;
    const face = faceOf(opts.family, cp, it, opts.weight);
    if (!face) throw new FontError(`内置字体里没有字符 "${ch}"（U+${cp.toString(16).toUpperCase().padStart(4, '0')}）`);
    if (!loaded.has(face)) throw new FontError(`字符 "${ch}" 所在的字体文件还没有加载`);
    let j = i + 1;
    while (j < chars.length && !(chars[j] in WHITESPACE) && (faceOf(opts.family, chars[j].codePointAt(0)!, it, opts.weight) ?? face) === face) j++;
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

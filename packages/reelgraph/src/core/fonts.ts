/**
 * Fonts that ship with ReelGraph, so a video looks the same on every machine
 * that exports it. Text uses them unless a style names another font; a font
 * installed only on your computer may look different, or be missing, elsewhere.
 *
 * - sans: Noto Sans SC (思源黑体), Chinese and Latin, weights 100 to 900
 * - mono: JetBrains Mono, for numbers and code; Chinese falls back to Noto Sans SC
 *
 * - figures (reelgraph/diagram): Latin, Greek and Cyrillic in Arimo, metrically compatible with
 *   Arial (journals such as Nature, Science and Cell ask for Arial or Helvetica); Chinese in Noto Sans SC;
 *   serif figures in Source Serif 4
 *
 * All are under the SIL Open Font License.
 */
export const SANS_FAMILY = 'Noto Sans SC Variable';
export const MONO_FAMILY = 'JetBrains Mono Variable';
/** Latin text in figures: same widths as Arial, so a figure measures as it would set in Arial. */
export const FIGURE_LATIN_FAMILY = 'Arimo Variable';
/** Serif text in figures (`style.family: 'serif'`): Source Serif 4, for figures set like a LaTeX or Word manuscript. */
export const SERIF_FAMILY = 'Source Serif 4 Variable';
/** Office-style sans text (`style.family: 'carlito'`): Carlito, with Calibri's widths (Office's default font since 2007). Static 400 and 700 files. */
export const CARLITO_FAMILY = 'Carlito';
/** Adobe-style sans text (`style.family: 'sourcesans'`): Source Sans 3, a sibling of Myriad, Illustrator's default font. */
export const SOURCE_SANS_FAMILY = 'Source Sans 3 Variable';

export const fonts = {
  sans: `"${SANS_FAMILY}", sans-serif`,
  mono: `"${MONO_FAMILY}", "${SANS_FAMILY}", monospace`,
} as const;

/** Resolves once every bundled-font file needed for `text` has loaded. */
export function loadFontsFor(text: string): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts || !text.trim()) return Promise.resolve();
  return Promise.all(
    [SANS_FAMILY, MONO_FAMILY].map((family) => document.fonts.load(`16px "${family}"`, text).catch(() => undefined)),
  );
}

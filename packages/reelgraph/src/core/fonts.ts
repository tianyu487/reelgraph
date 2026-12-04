/**
 * Fonts that ship with ReelGraph, so a video looks the same on every machine
 * that exports it. Text uses them unless a style names another font; a font
 * installed only on your computer may look different, or be missing, elsewhere.
 *
 * - sans: Noto Sans SC (思源黑体), Chinese and Latin, weights 100 to 900
 * - mono: JetBrains Mono, for numbers and code; Chinese falls back to Noto Sans SC
 *
 * Both are under the SIL Open Font License.
 */
export const SANS_FAMILY = 'Noto Sans SC Variable';
export const MONO_FAMILY = 'JetBrains Mono Variable';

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

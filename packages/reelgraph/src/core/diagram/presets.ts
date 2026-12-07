/**
 * Journal page presets, checked when a figure is exported.
 *
 * Every number comes from the journal's own author guidelines, linked below and
 * checked on the date given. Journals change these; a preset that no longer
 * matches its source is a bug to report. Where a guideline gives no number
 * (Science's minimum text size, for instance) the preset checks nothing for it.
 */
import { PT, type Scene } from './build';

export interface Source {
  title: string;
  url: string;
  checked: string;
}

export interface Preset {
  name: string;
  /** Exact width in mm, or [min, max] when the journal gives a range. */
  width: number | [number, number];
  maxHeight?: number;
  /** Text size in pt at final size. */
  text?: { min?: number; max?: number };
  /** Line width in pt at final size. */
  line?: { min?: number; max?: number };
  /** The journal asks for text that stays text (not outlines) in final artwork. */
  textStaysText?: boolean;
  /**
   * The journal's rule for panel letters, when it has one: size (pt), bold, lowercase upright single
   * letters. Without a rule, panel letters are checked as text.
   */
  panelLabels?: { size: number; bold: boolean; lowercase: boolean };
  sources: Source[];
}

const CHECKED = '2026-12-04';
const NATURE: Source[] = [
  { title: 'Nature: Final submission', url: 'https://www.nature.com/nature/for-authors/final-submission', checked: CHECKED },
  {
    title: 'Nature Research figure guide: building and exporting figure panels',
    url: 'https://research-figure-guide.nature.com/figures/building-and-exporting-figure-panels/',
    checked: CHECKED,
  },
];
const SCIENCE: Source[] = [
  { title: 'Science: Instructions for preparing an initial manuscript', url: 'https://www.science.org/content/page/instructions-preparing-initial-manuscript', checked: CHECKED },
];
const ELSEVIER: Source[] = [
  { title: 'Elsevier: Artwork sizing', url: 'https://www.elsevier.com/authors/policies-and-guidelines/artwork-and-media-instructions/artwork-sizing', checked: CHECKED },
  {
    title: 'Elsevier: Artwork — frequently asked questions',
    url: 'https://www.elsevier.com/authors/policies-and-guidelines/artwork-and-media-instructions/artwork-frequently-asked-questions',
    checked: CHECKED,
  },
];
const IEEE: Source[] = [
  { title: 'Proceedings of the IEEE: Guidelines for figures and tables', url: 'https://proceedingsoftheieee.ieee.org/resources/guidelines-for-figures-and-tables/', checked: CHECKED },
  {
    title: 'IEEE Author Center: File formatting',
    url: 'https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/create-graphics-for-your-article/file-formatting/',
    checked: CHECKED,
  },
];

// Nature: panel letters 8 pt bold, upright, lowercase a, b, c; all other text 5–7 pt
const nature = {
  maxHeight: 247,
  text: { min: 5, max: 7 },
  line: { min: 0.25, max: 1 },
  textStaysText: true,
  panelLabels: { size: 8, bold: true, lowercase: true },
  sources: NATURE,
};
// Elsevier: 7 pt for normal text, no smaller than 6 pt for sub- and superscripts; lines at least 0.1 pt (0.25 pt recommended)
const elsevier = { text: { min: 6 }, line: { min: 0.1 }, sources: ELSEVIER };
// IEEE: type about 9–10 pt; graphics no larger than 182 × 220 mm
const ieee = { maxHeight: 220, text: { min: 9, max: 10 }, sources: IEEE };

export const PRESETS: Record<string, Preset> = {
  'nature-single': { name: 'Nature 单栏', width: 89, ...nature },
  'nature-1.5': { name: 'Nature 一栏半', width: [120, 136], ...nature },
  'nature-double': { name: 'Nature 双栏', width: 183, ...nature },
  'science-1': { name: 'Science 1 栏', width: 57, sources: SCIENCE },
  'science-2': { name: 'Science 2 栏', width: 121, sources: SCIENCE },
  'science-3': { name: 'Science 3 栏', width: 184, sources: SCIENCE },
  'elsevier-single': { name: 'Elsevier 单栏', width: 90, ...elsevier },
  'elsevier-1.5': { name: 'Elsevier 一栏半', width: 140, ...elsevier },
  'elsevier-double': { name: 'Elsevier 双栏', width: 190, ...elsevier },
  'ieee-single': { name: 'IEEE 单栏', width: 88.9, ...ieee },
  'ieee-double': { name: 'IEEE 双栏', width: 182, ...ieee },
};

/** What does not meet the preset, in words. Empty when everything fits. */
export function checkPreset(key: string, scene: Scene, textMode: 'outline' | 'font'): string[] {
  const p = PRESETS[key];
  if (!p) return [`没有名为 ${key} 的期刊预设。可用：${Object.keys(PRESETS).join('、')}`];
  const out: string[] = [];
  const [lo, hi] = typeof p.width === 'number' ? [p.width, p.width] : p.width;
  if (scene.width < lo - 0.01 || scene.width > hi + 0.01) {
    out.push(`${p.name}：宽度应为 ${lo === hi ? `${lo}` : `${lo}–${hi}`} mm，现在是 ${scene.width} mm`);
  }
  if (p.maxHeight && scene.height > p.maxHeight + 0.01) out.push(`${p.name}：高度不超过 ${p.maxHeight} mm，现在是 ${scene.height} mm`);
  const letters = scene.panelLabels ?? [];
  const sizes = p.panelLabels ? scene.textSizes : [...scene.textSizes, ...letters.map((l) => l.size)];
  if (p.panelLabels) {
    const r = p.panelLabels;
    const off = letters.filter((l) => Math.abs(l.size - r.size) > 1e-6 || (r.bold && l.weight < 700) || (r.lowercase && !/^[a-z]$/.test(l.text)));
    if (off.length) {
      out.push(
        `${p.name}：面板字母应是 ${r.size} pt${r.bold ? '粗体' : ''}${r.lowercase ? '、小写、不加括号（a、b、c）' : ''}，现在是 ${off
          .map((l) => `${l.text}（${l.size} pt${l.weight >= 700 ? '，粗体' : ''}）`)
          .join('、')}`,
      );
    }
  }
  if (p.text && sizes.length) {
    const small = Math.min(...sizes);
    const big = Math.max(...sizes);
    if (p.text.min !== undefined && small < p.text.min - 1e-6) out.push(`${p.name}：文字不小于 ${p.text.min} pt，最小的是 ${small} pt`);
    if (p.text.max !== undefined && big > p.text.max + 1e-6) out.push(`${p.name}：文字不大于 ${p.text.max} pt，最大的是 ${big} pt`);
  }
  const widths = scene.items.filter((i) => !i.aux && i.stroke && i.stroke !== 'none' && i.width).map((i) => i.width! / PT);
  if (p.line && widths.length) {
    const thin = Math.min(...widths);
    const thick = Math.max(...widths);
    if (p.line.min !== undefined && thin < p.line.min - 1e-6) out.push(`${p.name}：线宽不小于 ${p.line.min} pt，最细的是 ${Math.round(thin * 100) / 100} pt`);
    if (p.line.max !== undefined && thick > p.line.max + 1e-6) out.push(`${p.name}：线宽不大于 ${p.line.max} pt，最粗的是 ${Math.round(thick * 100) / 100} pt`);
  }
  if (p.textStaysText && textMode === 'outline') out.push(`${p.name}：最终稿要求文字保留为文字，不能转成轮廓；请提交导出的 PDF（SVG 和 PNG 中的文字是轮廓）`);
  return out;
}

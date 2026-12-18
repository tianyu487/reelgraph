/**
 * Journal and conference page presets, checked when a figure is exported.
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
  /** At most this many different text sizes in one figure (panel letters apart). */
  maxTextSizes?: number;
  /**
   * The journal's rule for panel letters, when it has one: size (pt; absent when the journal names
   * none), bold, and single letters in lower or upper case without brackets. Panel letters are
   * checked by this rule, not as text, only when it gives a size; otherwise they count as text too.
   */
  panelLabels?: { size?: number; bold: boolean; letterCase: 'lower' | 'upper' };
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
const CHECKED_2 = '2026-12-07';
// Science's figure guide (version 3.0, 2025) sets figures in 2 columns: 1 column = 21p3 picas
// (9 cm), 2 columns = 43p4 picas (18.3 cm); labels 6–9 pt, at most 3 sizes; part labels 10 pt bold
// capitals; sans serif, preferably Arial or Helvetica; text not outlined. The initial-manuscript
// page still gives the older 3-column widths (5.7, 12.1, 18.4 cm), lettering about 7 pt and not
// below 5 pt, lines at least 0.5 pt: kept as science-legacy-*.
const SCIENCE_GUIDE: Source[] = [
  { title: 'Science: Guide to preparing figures (author_prep_guide 3.0, 2025)', url: 'https://www.science.org/cms/asset/62583409-a188-466e-8cc0-6fb5f083bbff/author_prep_guide_2025.pdf', checked: CHECKED_2 },
  { title: 'Science: Instructions for preparing an initial manuscript', url: 'https://www.science.org/content/page/instructions-preparing-initial-manuscript', checked: CHECKED_2 },
];
const SCIENCE: Source[] = [
  { title: 'Science: Instructions for preparing an initial manuscript', url: 'https://www.science.org/content/page/instructions-preparing-initial-manuscript', checked: CHECKED_2 },
];
const CELL: Source[] = [{ title: 'Cell Press: Figure guidelines', url: 'https://www.cell.com/figureguidelines', checked: CHECKED_2 }];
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
  panelLabels: { size: 8, bold: true, letterCase: 'lower' as const },
  sources: NATURE,
};
const science = {
  text: { min: 6, max: 9 },
  maxTextSizes: 3,
  line: { min: 0.5 },
  textStaysText: true,
  panelLabels: { size: 10, bold: true, letterCase: 'upper' as const },
  sources: SCIENCE_GUIDE,
};
const scienceLegacy = { text: { min: 5 }, line: { min: 0.5 }, panelLabels: { size: 10, bold: true, letterCase: 'upper' as const }, sources: SCIENCE };
// Cell Press (2-column journals: Cell, Neuron, Molecular Cell, …): Arial, about 6–8 pt, lines 0.5–1.5 pt, capital panel letters
const cell = {
  text: { min: 6, max: 8 },
  line: { min: 0.5, max: 1.5 },
  panelLabels: { bold: true, letterCase: 'upper' as const },
  sources: CELL,
};
// Elsevier: 7 pt for normal text, no smaller than 6 pt for sub- and superscripts; lines at least 0.1 pt (0.25 pt recommended)
const elsevier = { text: { min: 6 }, line: { min: 0.1 }, sources: ELSEVIER };
// IEEE: type about 9–10 pt; graphics no larger than 182 × 220 mm
const ieee = { maxHeight: 220, text: { min: 9, max: 10 }, sources: IEEE };

// AI conferences: the page layout of each one's author kit (text width, column width, text height). None of
// them gives a minimum text size or line width for figures, so only the size is checked.
const CHECKED_3 = '2026-12-17';
const CHECKED_4 = '2026-12-19';
const IN = 25.4;
const NEURIPS: Source[] = [
  { title: 'NeurIPS 2026: Formatting Instructions for NeurIPS 2026 (§2: text 5.5 in (33 picas) wide, 9 in (54 picas) long)', url: 'https://www.overleaf.com/latex/templates/formatting-instructions-for-neurips-2026/bjdwqfdkyftc', checked: CHECKED_3 },
  { title: 'NeurIPS style files (neurips_2026.sty), distributed at neurips.cc', url: 'https://neurips.cc', checked: CHECKED_3 },
];
const ICML: Source[] = [
  { title: 'ICML 2026 style file icml2026.sty (version of 2025-10-29): \\textwidth 6.75 in (its own check: 487.8225 pt), \\columnsep 0.25 in, \\textheight 9.0 in (650.43 pt)', url: 'https://icml.cc/Conferences/2026/AuthorInstructions', checked: CHECKED_4 },
  { title: 'ICML 2025: Submission and Formatting Instructions (example_paper.pdf, §2.1)', url: 'https://media.icml.cc/Conferences/ICML2025/Styles/example_paper.pdf', checked: CHECKED_3 },
];
const CVPR: Source[] = [{ title: 'CVPR/ICCV/3DV official LaTeX template, sec/2_formatting.tex (text area 6 7/8 × 8 7/8 in, columns 3 1/4 in, 5/16 in apart)', url: 'https://github.com/cvpr-org/author-kit/blob/main/sec/2_formatting.tex', checked: CHECKED_3 }];
const ACL: Source[] = [{ title: 'ACL Publication Chairs: paper formatting guidelines (A4; column width 7.7 cm, height 24.7 cm, gap 0.6 cm)', url: 'https://acl-org.github.io/ACLPUB/formatting.html', checked: CHECKED_3 }];
const AAAI: Source[] = [
  { title: 'AAAI-27 Author Kit, aaai2027.sty: \\textwidth 7.0 in, \\columnsep 0.375 in, \\textheight 9.0 in (so \\columnwidth (7.0 − 0.375)/2 = 3.3125 in)', url: 'https://aaai.org/conference/aaai/aaai-27/submission-instructions/', checked: CHECKED_4 },
  { title: 'AAAI-26 Submission Instructions (AAAI two-column style, US Letter, see the author kit)', url: 'https://aaai.org/conference/aaai/aaai-26/submission-instructions/', checked: CHECKED_3 },
  { title: 'AAAI 2026 Press Formatting Instructions for Authors Using LaTeX (columns 3.3 in with a 0.375 in gutter; margins 0.75 in, bottom 1.25 in)', url: 'https://www.overleaf.com/latex/templates/aaai-2026-press-formatting-instructions-for-authors-using-latex/qnpmwrzmddjj', checked: CHECKED_3 },
];
const ACM: Source[] = [
  { title: 'acmart document class v2.22 (2026/11/24), acmart.dtx: sigconf geometry (paper 8.5 × 11 in, top 57 pt, bottom 73 pt, inner and outer 54 pt, columnsep 2pc); \\textwidth 506.295 pt, \\columnwidth 241.147 pt, \\textheight 626 pt as compiled with pdfTeX', url: 'https://github.com/borisveytsman/acmart/blob/master/acmart.dtx', checked: CHECKED_3 },
];

export const PRESETS: Record<string, Preset> = {
  // NeurIPS: one column, the text in a rectangle 5.5 in (33 picas) wide and 9 in (54 picas) long
  'neurips': { name: 'NeurIPS 通栏', width: 5.5 * IN, maxHeight: 9 * IN, sources: NEURIPS },
  // ICML 2026 (icml2026.sty, 2025-10-29, unchanged from 2025): two columns, 6.75 in overall, 0.25 in between them
  // (each 3.25 in), 9.0 in high
  'icml-single': { name: 'ICML 单栏', width: 3.25 * IN, maxHeight: 9 * IN, sources: ICML },
  'icml-double': { name: 'ICML 双栏', width: 6.75 * IN, maxHeight: 9 * IN, sources: ICML },
  // CVPR, ICCV (the CVF kit): text area 6 7/8 in (17.46 cm) by 8 7/8 in (22.54 cm), columns 3 1/4 in (8.25 cm), 5/16 in apart
  'cvpr-single': { name: 'CVPR 单栏', width: 3.25 * IN, maxHeight: 8.875 * IN, sources: CVPR },
  'cvpr-double': { name: 'CVPR 双栏', width: 6.875 * IN, maxHeight: 8.875 * IN, sources: CVPR },
  // *ACL (ACL, EMNLP, NAACL): A4, columns 7.7 cm, 0.6 cm apart, 24.7 cm high
  'acl-single': { name: 'ACL 单栏', width: 77, maxHeight: 247, sources: ACL },
  'acl-double': { name: 'ACL 双栏', width: 160, maxHeight: 247, sources: ACL },
  // AAAI-27 (aaai2027.sty): \textwidth 7.0 in, \columnsep 0.375 in, \textheight 9.0 in on US letter, so LaTeX's
  // \columnwidth is (7.0 − 0.375) / 2 = 3.3125 in; the written instructions round the column to 3.3 in (6.975 in
  // across two), so both are accepted
  'aaai-single': { name: 'AAAI 单栏', width: [3.3 * IN, 3.3125 * IN], maxHeight: 9 * IN, sources: AAAI },
  'aaai-double': { name: 'AAAI 双栏', width: [6.975 * IN, 7 * IN], maxHeight: 9 * IN, sources: AAAI },
  // ACM sigconf (KDD, SIGIR, CHI, WWW, …; acmart): US letter, inner and outer margins 54 pt, columns 2pc apart, so a
  // text width of 506.295 pt (177.94 mm) and columns of 241.147 pt (84.75 mm); text height 626 pt (220.01 mm), as
  // pdfTeX reports \textwidth, \columnwidth and \textheight for \documentclass[sigconf]{acmart} v2.22
  'acm-single': { name: 'ACM 单栏', width: 84.75, maxHeight: 220.01, sources: ACM },
  'acm-double': { name: 'ACM 双栏', width: 177.94, maxHeight: 220.01, sources: ACM },
  'nature-single': { name: 'Nature 单栏', width: 89, ...nature },
  'nature-1.5': { name: 'Nature 一栏半', width: [120, 136], ...nature },
  'nature-double': { name: 'Nature 双栏', width: 183, ...nature },
  // 21p3 picas = 89.96 mm, given as 9 cm; 43p4 picas = 183.4 mm, given as 18.3 cm
  'science-1': { name: 'Science 1 栏', width: [89.9, 90], ...science },
  'science-2': { name: 'Science 2 栏', width: [183, 183.5], ...science },
  'science-legacy-1': { name: 'Science 旧版 1 栏', width: 57, ...scienceLegacy },
  'science-legacy-2': { name: 'Science 旧版 2 栏', width: 121, ...scienceLegacy },
  'science-legacy-3': { name: 'Science 旧版 3 栏', width: 184, ...scienceLegacy },
  'cell-single': { name: 'Cell 单栏', width: 85, ...cell },
  'cell-1.5': { name: 'Cell 一栏半', width: 114, ...cell },
  'cell-double': { name: 'Cell 双栏', width: 174, ...cell },
  'elsevier-single': { name: 'Elsevier 单栏', width: 90, ...elsevier },
  'elsevier-1.5': { name: 'Elsevier 一栏半', width: 140, ...elsevier },
  'elsevier-double': { name: 'Elsevier 双栏', width: 190, ...elsevier },
  'ieee-single': { name: 'IEEE 单栏', width: 88.9, ...ieee },
  'ieee-double': { name: 'IEEE 双栏', width: 182, ...ieee },
};

/** What does not meet the preset, in words. Empty when everything fits. */
export function checkPreset(key: string, scene: Scene, textMode: 'outline' | 'font'): string[] {
  const p = PRESETS[key];
  if (!p) return [`没有名为 ${key} 的期刊或会议预设。可用：${Object.keys(PRESETS).join('、')}`];
  const out: string[] = [];
  const [lo, hi] = typeof p.width === 'number' ? [p.width, p.width] : p.width;
  if (scene.width < lo - 0.01 || scene.width > hi + 0.01) {
    const mm = (x: number) => Math.round(x * 100) / 100;
    out.push(`${p.name}：宽度应为 ${lo === hi ? `${mm(lo)}` : `${mm(lo)}–${mm(hi)}`} mm，现在是 ${scene.width} mm`);
  }
  if (p.maxHeight && scene.height > p.maxHeight + 0.01) out.push(`${p.name}：高度不超过 ${Math.round(p.maxHeight * 100) / 100} mm，现在是 ${scene.height} mm`);
  const letters = scene.panelLabels ?? [];
  const sizes = p.panelLabels?.size !== undefined ? scene.textSizes : [...scene.textSizes, ...letters.map((l) => l.size)];
  if (p.panelLabels) {
    const r = p.panelLabels;
    const pattern = r.letterCase === 'lower' ? /^[a-z]$/ : /^[A-Z]$/;
    const off = letters.filter((l) => (r.size !== undefined && Math.abs(l.size - r.size) > 1e-6) || (r.bold && l.weight < 700) || !pattern.test(l.text));
    if (off.length) {
      const how = r.letterCase === 'lower' ? '小写、不加括号（a、b、c）' : '大写、不加括号（A、B、C）';
      out.push(
        `${p.name}：面板字母应是${r.size !== undefined ? ` ${r.size} pt` : ''}${r.bold ? '粗体' : ''}、${how}，现在是 ${off
          .map((l) => `${l.text}（${l.size} pt${l.weight >= 700 ? '，粗体' : ''}）`)
          .join('、')}`,
      );
    }
  }
  if (p.maxTextSizes !== undefined) {
    const distinct = [...new Set(scene.textSizes.map((x) => Math.round(x * 100) / 100))].sort((a, b) => a - b);
    if (distinct.length > p.maxTextSizes) out.push(`${p.name}：一张图里的字号不超过 ${p.maxTextSizes} 种，现在有 ${distinct.length} 种（${distinct.join('、')} pt）`);
  }
  if (p.text && sizes.length) {
    const small = Math.min(...sizes);
    const big = Math.max(...sizes);
    if (p.text.min !== undefined && small < p.text.min - 1e-6) out.push(`${p.name}：文字不小于 ${p.text.min} pt，最小的是 ${small} pt`);
    if (p.text.max !== undefined && big > p.text.max + 1e-6) out.push(`${p.name}：文字不大于 ${p.text.max} pt，最大的是 ${big} pt（图里的默认字号是 9 pt：写 style: { textSize: ${p.text.max} }，个别对象用 size 调）`);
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

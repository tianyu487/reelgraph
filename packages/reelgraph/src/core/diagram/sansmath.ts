/**
 * Formulas in the text font (GAPS.md G24): the common subset of TeX found in figure labels, set the way
 * Nature, Cell and Science set symbols, in the italic of the text font (Arimo, Arial's metrics) instead of
 * MathJax's New Computer Modern serif. Anything outside the subset returns null: the caller then falls back
 * to MathJax (math.ts), so nothing is ever drawn wrongly, only in the other style.
 *
 * Conventions (ISO 80000-2, which IUPAC and NIST follow, and TeX's own defaults):
 * - Latin letters italic (variables); \mathrm{…}, \mathsf{…}, \text{…} upright (labels such as V_\mathrm{OC}).
 * - Greek: lower case italic (a Greek variable is a variable: ISO; also TeX's default), upper case upright
 *   (TeX's default; ISO). \mathrm{\mu}, \upmu, \mathit{\Gamma} switch. Literal Greek letters follow the same rule.
 * - Digits, punctuation, operators and relations upright; '-' is the minus sign U+2212; ' is the prime U+2032 and
 *   ^\circ the degree sign, both at text size (the text font's ′ and ° are already raised).
 * - π, e, i, d are italic as TeX writes them; write \mathrm{e}, \mathrm{d}x where the upright ISO form is wanted.
 * - Spacing between atoms is TeX's table (The TeXbook ch. 18, tex.web math_spacing): thin 3 mu, medium 4 mu,
 *   thick 5 mu (1 mu = 1/18 em of the current style), with binary operators turned unary at the start, after an
 *   operator, relation, opening bracket or punctuation; the medium and thick spaces are dropped inside scripts.
 * - Scripts: 0.7 of the text size (as the plain-text superscripts of build.ts), second-level scripts 0.5 (TeX's
 *   5/10). A superscript is raised 0.36 em, a subscript lowered 0.14 em (build.ts's SUP_RISE, SUB_DROP); with
 *   both, the subscript goes down until 4 rule thicknesses (TeX's 4θ, θ = 0.04 em) separate a cap-height
 *   subscript from the superscript. After the scripts, TeX's \scriptspace (0.05 em).
 * - Italic correction (TeX's δ): after an italic letter whose ink runs past its advance, that overhang is added
 *   (the superscript is shifted by it; with a subscript alone it is not, and between two italic letters it is
 *   not either, as TeX does for a text font: the pair is shaped together, with the font's kerning).
 * - ≤ ≥ ≈ ≠ ≡ ∞ ∂ ∆ ∑ ∏ √ ∫ → ← ↔ † ¬ are Arimo's own (src/fonts/arimo-math-*.woff2, the characters the fontsource
 *   subsets leave out). The few Arimo has not (∝ ∇ ∈ ⊥ ∥ ≪ ≫ ⋯ ⊙ ⊕ ⊗ ∧ ∨ ⊂ ⊃ ⇒ ⇔ ⇐ ∀ ∅ ‖) come from Noto Sans SC,
 *   whose advances are a full em: their side bearings are set to Arimo's '=' and the symmetric ones are centred on
 *   Arimo's maths axis (the middle of its minus sign).
 *   ∓, ∘, ∼, ≃, ∗ (also '*'), ℏ, ⟨⟩, ≻ ≺, ⊤, ∃, ⊆ ⊇, ↦, ≜, ⌊⌋ ⌈⌉, ∪, ∉, ⟶ ⟹, ⋆ and others come from Noto Sans Math
 *   (src/fonts/noto-sans-math-symbols.woff2), set the same way; so do \mathcal / \mathscr, \mathbb and \mathfrak
 *   letters (Unicode's mathematical alphabets, upright). \widehat, \widetilde and \overline over one letter are
 *   \hat, \tilde, \bar; over more they fall back.
 * - \sum, \prod, \int: Arimo's text-size operators, centred on the axis (TeX's Rule 13), their limits set as
 *   scripts (a text-style formula), measured from the shifted glyph's ink (Rule 18a).
 * - \left … \right: the text font's own brackets around a body of one line's height (no scripts, fractions,
 *   radicals, accents or operators inside), an Inner atom as in TeX (so f\left(x\right) has a thin space that
 *   f(x) has not); a taller body, and \big, \Big …, fall back. \boldsymbol and \bm: bold, letters italic as
 *   without them.
 *
 * Every number about a glyph below was read from the font files with fontkit; tests/sansmath.test.ts reads
 * them again and fails if a font changes.
 */

/** A piece of text in one style, as shapeText draws it. */
export interface SansRun {
  text: string;
  italic: boolean;
  /** \mathbf, \textbf: weight 700. */
  bold: boolean;
  /** Font size relative to the formula's: 1, 0.7 (scripts), 0.5 (scripts of scripts). */
  scale: number;
  /** Baseline shift, em of the formula's size, upward. */
  rise: number;
  script: 'base' | 'sup' | 'sub' | 'supsup' | 'supsub' | 'subsup' | 'subsub';
}

/** A run, a horizontal space (em of the formula's size, may be negative), or the scripts of an atom. */
export type SansItem =
  | ({ kind: 'run' } & SansRun)
  | { kind: 'kern'; em: number }
  | {
      kind: 'scripts';
      sub: SansItem[] | null;
      sup: SansItem[] | null;
      /** where the superscript starts, after the subscript's start (em) */
      supShift: number;
      /**
       * After a group, fraction or radical (TeX Rule 18a): the scripts move with its ink, the superscript up to
       * its top less `supDrop`, the subscript down to its bottom less `subDrop` (em of the formula's size).
       */
      tall?: { supDrop: number; subDrop: number; supRise: number; subRise: number };
    }
  /** A group, fraction or radical carrying scripts (their nucleus, for Rule 18a). */
  | { kind: 'group'; items: SansItem[] }
  /** An accent over its body: `mark` centred on the body (`centre`: the mark's ink middle, em), raised above x-height letters. */
  | { kind: 'accent'; body: SansItem[]; mark: SansRun; centre: number; bottom: number; italic: boolean; xHeight: number; base: number }
  | {
      kind: 'frac';
      num: SansItem[];
      den: SansItem[];
      /** Of the fraction's style, em of the formula's size: rule thickness, maths axis (with the style's rise), scale. */
      rule: number;
      axis: number;
      scale: number;
    }
  | {
      kind: 'sqrt';
      body: SansItem[];
      /** Arimo's radical at the formula's weight (em of the radical's own size), and its size relative to the formula's. */
      radical: Radical;
      rise: number;
      scale: number;
    };

/**
 * Arimo's √ (U+221A) as drawn: a polygon of nine points, em, y up. The long stroke is lengthened (and the hook
 * moved) for a body taller or deeper than the glyph, keeping both edges' slopes, as a larger radical would be.
 */
export interface Radical {
  /** [x, y] of: top right, bottom right, bottom left, hook, serif ×3, inner joint, top left. */
  pts: [number, number][];
  /** Advance of the glyph. */
  advance: number;
  /** Thickness of the vinculum: the long stroke's thickness across it. */
  bar: number;
}

export interface SansMath {
  items: SansItem[];
}

/** A run placed: x from the start of the formula, em of the formula's size. */
export interface PlacedSansRun extends SansRun {
  x: number;
}

/** What a run's ink spans, em of the formula's size, y up from the run's own baseline (before its rise). */
export interface SansInk {
  width: number;
  top: number;
  bottom: number;
}

// ---- constants -----------------------------------------------------------------------------------

/** Script sizes per level (text, script, scriptscript). */
export const SANS_SCRIPT_SCALE = [1, 0.7, 0.5] as const;
/** Superscript raise and subscript drop, em of the parent's size (as build.ts's plain-text scripts). */
export const SANS_SUP_RISE = 0.36;
export const SANS_SUB_DROP = 0.14;
/** TeX's default rule thickness θ (cmex10 \fontdimen8), em: scripts are kept 4θ apart. */
const RULE = 0.04;
/** Arimo's cap height = digit height (OS/2 capHeight, '1'), em. */
const ARIMO_CAP = 0.688;
/** Arimo's x-height (OS/2 sxHeight), em: its accents are drawn for a letter this tall. */
export const ARIMO_X = 0.5283;
/**
 * \tilde, \hat, \bar: Arimo's spacing accents ˜ ˆ ¯ (upright), with the middle of their ink (em from the glyph's
 * origin). Italic letters lean (Arimo italic: 12°), so over one the accent moves right by tan 12° × the height
 * of its ink above the letter's middle (TeX's skew).
 */
export const SANS_ACCENTS: Record<string, { mark: string; centre: number; bottom: number }> = {
  tilde: { mark: '˜', centre: 0.16385, bottom: 0.5864 },
  hat: { mark: 'ˆ', centre: 0.1621, bottom: 0.5864 },
  bar: { mark: '¯', centre: 0.2761, bottom: 0.709 },
  ddot: { mark: '¨', centre: 0.15796, bottom: 0.5952 },
  acute: { mark: '´', centre: 0.13867, bottom: 0.5864 },
  grave: { mark: '`', centre: 0.15527, bottom: 0.5864 },
  check: { mark: 'ˇ', centre: 0.16162, bottom: 0.5864 },
};
// the wide forms over a single letter are the narrow ones (a longer body falls back)
SANS_ACCENTS.widehat = SANS_ACCENTS.hat;
SANS_ACCENTS.widetilde = SANS_ACCENTS.tilde;
SANS_ACCENTS.overline = SANS_ACCENTS.bar;
const ITALIC_SLANT = Math.tan((12 * Math.PI) / 180);
/** Subscript drop when there is a superscript too: a cap-height subscript stays 4θ below the superscript. */
export const SANS_SUBSUP_DROP = Math.max(SANS_SUB_DROP, SANS_SCRIPT_SCALE[1] * ARIMO_CAP + 4 * RULE - SANS_SUP_RISE);
/** TeX's \scriptspace (0.5 pt at 10 pt), em of the formula's size. */
export const SANS_SCRIPT_SPACE = 0.05;
/**
 * Fractions in text style (TeX's \textstyle \frac, Rule 15): numerator and denominator one style smaller,
 * their baselines TeX's num2 and denom2 from the axis (cmsy10: num2 0.3937, denom2 0.3445, axis 0.25, so
 * 0.1437 above and 0.5945 below it), kept at least one rule thickness clear of the rule; \nulldelimiterspace
 * (1.2 pt at 10 pt) on both sides.
 */
export const SANS_FRAC = { num: 0.3937 - 0.25, den: 0.3445 + 0.25, nullDelimiter: 0.12 } as const;
/** TeX's sup_drop and sub_drop (cmsy7 σ18 0.386 and σ19 0.05, em of the script size) for scripts on a tall nucleus. */
export const SANS_SUP_DROP = 0.386;
export const SANS_SUB_DROP_TALL = 0.05;
/** 1 mu, em of the current style. */
const MU = 1 / 18;
/** Arimo's word space (hmtx of U+0020: 569/2048), em: "\ " and "~". */
export const ARIMO_SPACE = 569 / 2048;

/**
 * Noto Sans Math symbols (src/fonts/noto-sans-math-symbols.woff2, one weight): [left bearing, right bearing,
 * ink bottom, ink top], em, read from the file with fontkit; their own advances. Set as the Noto Sans SC ones
 * are: Arimo's '=' side bearings, centred on Arimo's axis or left on the baseline (NOTO_ALIGN).
 */
export const NOTO_MATH: Record<string, [number, number, number, number]> = {
  '∼': [0.051, 0.051, 0.213, 0.344], '≃': [0.051, 0.051, 0.146, 0.41], '≅': [0.051, 0.051, 0.066, 0.49], '∗': [0.051, 0.051, 0.094, 0.462], '∘': [0.051, 0.051, 0.138, 0.418], '∓': [0.051, 0.051, 0.036, 0.52], 'ℏ': [0.028, 0.056, 0, 0.76], '⟨': [0.08, 0.025, -0.158, 0.784], '⟩': [0.025, 0.08, -0.158, 0.784], '≻': [0.051, 0.051, 0.015, 0.535], '≺': [0.051, 0.051, 0.018, 0.538], '⪰': [0.051, 0.051, -0.031, 0.608], '⪯': [0.051, 0.051, -0.042, 0.597], '⊤': [0.051, 0.051, 0, 0.654], '∃': [0.051, 0.051, 0, 0.715], '∄': [0.051, 0.051, -0.079, 0.803], '⊆': [0.051, 0.051, -0.084, 0.638], '⊇': [0.051, 0.051, -0.084, 0.638], '⊊': [0.051, 0.051, -0.163, 0.644], '⊋': [0.051, 0.051, -0.163, 0.644], '↦': [0.051, 0.051, 0.083, 0.473], '≜': [0.051, 0.051, 0.143, 0.788], '⌊': [0.08, 0.025, -0.158, 0.784], '⌋': [0.025, 0.08, -0.158, 0.784], '⌈': [0.08, 0.025, -0.158, 0.784], '⌉': [0.025, 0.08, -0.158, 0.784], '∋': [0.051, 0.051, -0.013, 0.569], '∖': [0.051, 0.051, -0.162, 0.719], '∪': [0.05, 0.05, 0, 0.664], '∉': [0.051, 0.051, -0.12, 0.689], '⟶': [0.051, 0.051, 0.083, 0.473], '⟵': [0.051, 0.051, 0.083, 0.473], '⟹': [0.051, 0.051, -0.033, 0.591], '⟸': [0.051, 0.051, -0.033, 0.591], '⟷': [0.051, 0.051, 0.083, 0.473], '↪': [0.051, 0.051, 0.084, 0.577], '⋆': [0.051, 0.051, 0.102, 0.455], '∠': [0.051, 0.051, 0, 0.515], '△': [0.051, 0.051, 0, 0.697], '▽': [0.051, 0.051, 0, 0.697], '⊢': [0.051, 0.051, 0, 0.654], '⊨': [0.051, 0.051, 0, 0.654], '∴': [0.051, 0.05, 0.047, 0.508], '∵': [0.051, 0.051, 0.048, 0.509], '⊎': [0.051, 0.051, 0, 0.696], '⊓': [0.051, 0.051, 0.004, 0.546], '⊔': [0.051, 0.051, 0.004, 0.546], '↻': [0.135, 0.135, -0.152, 0.708], '↺': [0.135, 0.135, -0.152, 0.708], '⇝': [0.051, 0.051, 0.084, 0.474], '⊖': [0.051, 0.051, -0.089, 0.645], '≔': [0.051, 0.051, 0.118, 0.438], '∣': [0.051, 0.051, -0.162, 0.718], '∤': [0.051, 0.051, -0.162, 0.718], '⟦': [0.08, 0.025, -0.158, 0.784], '⟧': [0.025, 0.08, -0.158, 0.784], '≲': [0.051, 0.051, -0.002, 0.563], '≳': [0.051, 0.051, -0.004, 0.561], '⊘': [0.051, 0.051, -0.089, 0.645], '↗': [0.051, 0.051, -0.061, 0.618], '↘': [0.051, 0.051, -0.062, 0.617], '↙': [0.051, 0.051, -0.059, 0.619], '↖': [0.051, 0.051, -0.062, 0.616], '⇄': [0.051, 0.051, -0.113, 0.667], '⇆': [0.051, 0.051, -0.113, 0.667], '⇌': [0.051, 0.051, -0.026, 0.581], '⊸': [0.051, 0.051, 0.139, 0.413], '⊣': [0.051, 0.051, 0, 0.654],
};

/** Per weight (400, 700; interpolated between) metrics read from the fonts, em. */
interface WeightMetrics {
  /** Middle of Arimo's minus sign: the maths axis. */
  axis: number;
  /** Middle of Noto Sans SC's minus sign. */
  notoAxis: number;
  /** Arimo '=' left side bearing: the side bearing given to the Noto symbols. */
  sb: number;
  /** Arimo italic: ink beyond the advance (italic correction), letters with none omitted. */
  ic: Record<string, number>;
  /** Noto Sans SC symbols: [left bearing, right bearing, ink bottom, ink top]; advance 1 em. */
  noto: Record<string, [number, number, number, number]>;
  /** Arimo's large operators (∑ ∏ ∫): [ink bottom, ink top], to centre them on the axis (TeX's Rule 13). */
  ops: Record<string, [number, number]>;
  /** Thickness of Arimo's minus sign: the fraction rule (TeX's θ, here the text font's own stroke). */
  rule: number;
  /** Arimo's √. */
  radical: Radical;
}

export const SANS_METRICS: Record<400 | 700, WeightMetrics> = {
  400: {
    axis: 0.3325,
    notoAxis: 0.369,
    sb: 0.0488,
    ic: {
      C: 0.0054, E: 0.0093, F: 0.0469, H: 0.001, J: 0.0078, K: 0.0366, N: 0.0005, T: 0.0591, U: 0.0049, V: 0.0776, W: 0.0786, X: 0.0313, Y: 0.0601, Z: 0.0278,
      d: 0.0264, f: 0.0864, i: 0.0225, j: 0.0229, k: 0.042, l: 0.0225, r: 0.0337, t: 0.0347, v: 0.0479, w: 0.0537, x: 0.0293, y: 0.0503,
      α: 0.0234, γ: 0.0474, δ: 0.0088, ε: 0.0117, ϵ: 0.0142, ζ: 0.041, ϑ: 0.0254, κ: 0.042, ξ: 0.0376, π: 0.0151, ϖ: 0.0137, σ: 0.0313, τ: 0.0513, χ: 0.0132,
      Γ: 0.0356, Ξ: 0.0229, Π: 0.001, Σ: 0.0269, Υ: 0.0601, Ψ: 0.0142, ℓ: 0.0356,
    },
    noto: { '∝': [0.034, 0.148, 0.176, 0.575],
      '∇': [0.151, 0.153, -0.016, 0.717],
      '∈': [0.124, 0.128, 0.053, 0.698], '⊥': [0.105, 0.105, 0.036, 0.739], '∥': [0.205, 0.205, -0.012, 0.77], '≪': [0.054, 0.055, -0.012, 0.763],
      '≫': [0.055, 0.054, -0.012, 0.763], '⋯': [0.101, 0.101, 0.314, 0.446],
      '⊙': [0.13, 0.13, 0.01, 0.75], '⊕': [0.13, 0.13, 0.01, 0.75], '⊗': [0.13, 0.13, 0.01, 0.75], '∧': [0.113, 0.113, -0.009, 0.77], '∨': [0.113, 0.113, -0.019, 0.76],
      '⊂': [0.124, 0.128, 0.053, 0.698], '⊃': [0.128, 0.124, 0.053, 0.698],
      '⇒': [0.04, 0.024, 0.044, 0.707], '⇔': [0.024, 0.024, 0.044, 0.707], '⇐': [0.024, 0.04, 0.045, 0.708],
      '∀': [0.113, 0.113, -0.015, 0.764], '∅': [0.13, 0.13, 0.01, 0.75], '‖': [0.404, 0.404, -0.12, 0.88],
      ...NOTO_MATH,
    },
    ops: { '∑': [-0.212, 0.688], '∏': [-0.212, 0.688], '∫': [-0.212, 0.736] },
    rule: 0.0713,
    radical: {
      pts: [[0.5479, 0.791], [0.3037, -0.0068], [0.252, -0.0068], [0.1138, 0.3799], [0.0249, 0.3799], [0.0249, 0.437], [0.1567, 0.437], [0.2749, 0.1001], [0.4849, 0.791]],
      advance: 0.5488,
      bar: 0.0602,
    },
  },
  700: {
    axis: 0.3325,
    notoAxis: 0.3745,
    sb: 0.0415,
    ic: {
      C: 0.0117, E: 0.0249, F: 0.0215, H: 0.0171, I: 0.0171, J: 0.0171, K: 0.0605, M: 0.0176, N: 0.0171, P: 0.0015, T: 0.0703, U: 0.0205, V: 0.0698, W: 0.0713, X: 0.0498, Y: 0.0752, Z: 0.0313,
      d: 0.0171, f: 0.0835, i: 0.0171, j: 0.0171, k: 0.0415, l: 0.0171, r: 0.0454, t: 0.0342, v: 0.0454, w: 0.0532, x: 0.0337, y: 0.0415,
      α: 0.0347, γ: 0.0449, δ: 0.0015, ε: 0.0093, ϵ: 0.0107, ζ: 0.0396, ϑ: 0.019, κ: 0.0366, ξ: 0.0459, π: 0.0098, ϖ: 0.0186, σ: 0.0317, τ: 0.0425, χ: 0.0229,
      Γ: 0.0396, Ξ: 0.0171, Π: 0.0166, Σ: 0.0161, Υ: 0.0752, Ψ: 0.0366, ℓ: 0.0044,
    },
    noto: { '∝': [0.028, 0.142, 0.17, 0.589],
      '∇': [0.14, 0.14, -0.013, 0.727],
      '∈': [0.121, 0.129, 0.058, 0.7], '⊥': [0.095, 0.095, 0.03, 0.737], '∥': [0.19, 0.19, -0.013, 0.773], '≪': [0.032, 0.033, -0.011, 0.769],
      '≫': [0.033, 0.032, -0.011, 0.769], '⋯': [0.086, 0.086, 0.299, 0.461],
      '⊙': [0.13, 0.13, 0.01, 0.75], '⊕': [0.13, 0.13, 0.01, 0.75], '⊗': [0.13, 0.13, 0.01, 0.75], '∧': [0.11, 0.11, -0.01, 0.778], '∨': [0.11, 0.11, -0.02, 0.768],
      '⊂': [0.121, 0.129, 0.058, 0.7], '⊃': [0.129, 0.121, 0.058, 0.7],
      '⇒': [0.04, 0.022, 0.033, 0.725], '⇔': [0.022, 0.022, 0.033, 0.725], '⇐': [0.022, 0.04, 0.033, 0.725],
      '∀': [0.11, 0.11, -0.016, 0.772], '∅': [0.13, 0.13, 0.01, 0.75], '‖': [0.398, 0.398, -0.12, 0.88],
      ...NOTO_MATH,
    },
    ops: { '∑': [-0.222, 0.688], '∏': [-0.222, 0.688], '∫': [-0.222, 0.726] },
    rule: 0.1094,
    radical: {
      pts: [[0.5518, 0.791], [0.3047, -0.0122], [0.2227, -0.0122], [0.0908, 0.356], [0.001, 0.356], [0.001, 0.437], [0.1528, 0.437], [0.2598, 0.127], [0.4609, 0.791]],
      advance: 0.5488,
      bar: 0.087,
    },
  },
};

/** How a Noto symbol is set vertically: centred on Arimo's axis (symmetric about it in Noto too), or left on the baseline. */
const NOTO_ALIGN: Record<string, 'centre' | 'axis' | 'baseline'> = {
  '∝': 'centre', '∈': 'centre', '≪': 'centre', '≫': 'centre', '⋯': 'centre',
  '⊙': 'centre', '⊕': 'centre', '⊗': 'centre', '∧': 'centre', '∨': 'centre', '⊂': 'centre', '⊃': 'centre',
  '⇒': 'centre', '⇔': 'centre', '⇐': 'centre', '‖': 'centre',
  '∇': 'baseline', '⊥': 'baseline', '∥': 'baseline', '∀': 'baseline', '∅': 'baseline',
};
// Noto Sans Math: operators and relations centred on the axis; letters, brackets and the rest on the baseline
for (const ch of '∼≃≅∗∘∓≻≺⪰⪯⊆⊇⊊⊋↦≜∋∉⟶⟵⟹⟸⟷↪⋆⇝≔≲≳⇄⇆⇌⊸⊎⊓⊔∪⊖⊘↻↺') NOTO_ALIGN[ch] = 'centre';
for (const ch of 'ℏ⟨⟩⌊⌋⌈⌉⟦⟧⊤∃∄∖∠△▽⊢⊨⊣∴∵∣∤↗↘↙↖') NOTO_ALIGN[ch] = 'baseline';

// ---- symbol tables -------------------------------------------------------------------------------

type AtomType = 'ord' | 'op' | 'bin' | 'rel' | 'open' | 'close' | 'punct' | 'inner';
interface Sym {
  ch: string;
  type: AtomType;
  /** Set in italic (ℓ). Letters are decided by the font context, not here. */
  italic?: boolean;
}

const sym = (ch: string, type: AtomType, italic?: boolean): Sym => ({ ch, type, ...(italic ? { italic } : {}) });

/** Single characters in maths mode. Letters and digits are handled apart. */
const CHARS: Record<string, Sym> = {
  '+': sym('+', 'bin'),
  '-': sym('−', 'bin'),
  '−': sym('−', 'bin'),
  '×': sym('×', 'bin'),
  '±': sym('±', 'bin'),
  '·': sym('·', 'bin'),
  '÷': sym('÷', 'bin'),
  '=': sym('=', 'rel'),
  '<': sym('<', 'rel'),
  '>': sym('>', 'rel'),
  ':': sym(':', 'rel'),
  ',': sym(',', 'punct'),
  ';': sym(';', 'punct'),
  '.': sym('.', 'ord'),
  '/': sym('/', 'ord'),
  '|': sym('|', 'ord'),
  '(': sym('(', 'open'),
  '[': sym('[', 'open'),
  ')': sym(')', 'close'),
  ']': sym(']', 'close'),
  '!': sym('!', 'close'),
  '?': sym('?', 'close'),
  '$': sym('$', 'ord'),
  '°': sym('°', 'ord'),
  'Å': sym('Å', 'ord'),
  'µ': sym('µ', 'ord'),
  '′': sym('′', 'ord'),
  '…': sym('…', 'inner'),
};
for (const [ch, type] of [['≈', 'rel'], ['≠', 'rel'], ['≤', 'rel'], ['≥', 'rel'], ['≡', 'rel'], ['∝', 'rel'], ['→', 'rel'], ['←', 'rel'], ['↔', 'rel'], ['∈', 'rel'], ['⊥', 'rel'], ['∥', 'rel'], ['≪', 'rel'], ['≫', 'rel'], ['∞', 'ord'], ['∂', 'ord'], ['∇', 'ord'], ['⋯', 'inner'],
  ['⊙', 'bin'], ['⊕', 'bin'], ['⊗', 'bin'], ['∧', 'bin'], ['∨', 'bin'], ['⊂', 'rel'], ['⊃', 'rel'], ['⇒', 'rel'], ['⇔', 'rel'], ['⇐', 'rel'],
  ['∀', 'ord'], ['∅', 'ord'], ['‖', 'ord'], ['†', 'ord'], ['¬', 'ord'], ['∑', 'op'], ['∏', 'op'], ['∫', 'op'],
  ['∼', 'rel'], ['≃', 'rel'], ['≅', 'rel'], ['∗', 'bin'], ['∘', 'bin'], ['∓', 'bin'], ['ℏ', 'ord'], ['⟨', 'open'], ['⟩', 'close'], ['≻', 'rel'], ['≺', 'rel'],
  ['⪰', 'rel'], ['⪯', 'rel'], ['⊤', 'ord'], ['∃', 'ord'], ['∄', 'ord'], ['⊆', 'rel'], ['⊇', 'rel'], ['⊊', 'rel'], ['⊋', 'rel'], ['↦', 'rel'], ['≜', 'rel'],
  ['⌊', 'open'], ['⌋', 'close'], ['⌈', 'open'], ['⌉', 'close'], ['⟦', 'open'], ['⟧', 'close'], ['∋', 'rel'], ['∖', 'bin'], ['∪', 'bin'], ['∩', 'bin'], ['∉', 'rel'],
  ['⟶', 'rel'], ['⟵', 'rel'], ['⟹', 'rel'], ['⟸', 'rel'], ['⟷', 'rel'], ['↪', 'rel'], ['⋆', 'bin'], ['∠', 'ord'], ['△', 'ord'], ['▽', 'ord'],
  ['⊢', 'rel'], ['⊨', 'rel'], ['⊣', 'rel'], ['∴', 'rel'], ['∵', 'rel'], ['⊎', 'bin'], ['⊓', 'bin'], ['⊔', 'bin'], ['↻', 'ord'], ['↺', 'ord'], ['⇝', 'rel'],
  ['⊖', 'bin'], ['⊘', 'bin'], ['≔', 'rel'], ['∣', 'rel'], ['∤', 'rel'], ['≲', 'rel'], ['≳', 'rel'], ['↗', 'rel'], ['↘', 'rel'], ['↙', 'rel'], ['↖', 'rel'],
  ['⇄', 'rel'], ['⇆', 'rel'], ['⇌', 'rel'], ['⊸', 'rel'], ['↑', 'rel'], ['↓', 'rel']] as const)
  CHARS[ch] = sym(ch, type);
// '*' is the asterisk operator in maths (x^*, a * b)
CHARS['*'] = CHARS['∗'];

/** Symbol commands. */
const COMMANDS: Record<string, Sym> = {
  times: CHARS['×'], pm: CHARS['±'], cdot: CHARS['·'], div: CHARS['÷'], bullet: sym('•', 'bin'),
  approx: CHARS['≈'], ne: CHARS['≠'], neq: CHARS['≠'], le: CHARS['≤'], leq: CHARS['≤'], ge: CHARS['≥'], geq: CHARS['≥'], equiv: CHARS['≡'], propto: CHARS['∝'],
  to: CHARS['→'], rightarrow: CHARS['→'], gets: CHARS['←'], leftarrow: CHARS['←'], leftrightarrow: CHARS['↔'], in: CHARS['∈'], perp: CHARS['⊥'], parallel: CHARS['∥'],
  ll: CHARS['≪'], gg: CHARS['≫'], mid: sym('|', 'rel'), vert: CHARS['|'], colon: sym(':', 'punct'),
  infty: CHARS['∞'], partial: CHARS['∂'], nabla: CHARS['∇'], ell: sym('ℓ', 'ord', true), prime: CHARS['′'], degree: CHARS['°'], AA: CHARS['Å'],
  ldots: CHARS['…'], dots: CHARS['…'], cdots: CHARS['⋯'],
  odot: CHARS['⊙'], oplus: CHARS['⊕'], otimes: CHARS['⊗'], wedge: CHARS['∧'], land: CHARS['∧'], vee: CHARS['∨'], lor: CHARS['∨'],
  subset: CHARS['⊂'], supset: CHARS['⊃'], Rightarrow: CHARS['⇒'], Leftarrow: CHARS['⇐'], Leftrightarrow: CHARS['⇔'],
  forall: CHARS['∀'], emptyset: CHARS['∅'], '|': CHARS['‖'], Vert: CHARS['‖'], lVert: sym('‖', 'open'), rVert: sym('‖', 'close'), lvert: sym('|', 'open'), rvert: sym('|', 'close'),
  dagger: CHARS['†'], neg: CHARS['¬'], lnot: CHARS['¬'], sum: CHARS['∑'], prod: CHARS['∏'], int: CHARS['∫'],
  sim: CHARS['∼'], simeq: CHARS['≃'], cong: CHARS['≅'], ast: CHARS['∗'], circ: CHARS['∘'], mp: CHARS['∓'], hbar: CHARS['ℏ'],
  langle: CHARS['⟨'], rangle: CHARS['⟩'], succ: CHARS['≻'], prec: CHARS['≺'], succeq: CHARS['⪰'], preceq: CHARS['⪯'], top: CHARS['⊤'],
  exists: CHARS['∃'], nexists: CHARS['∄'], subseteq: CHARS['⊆'], supseteq: CHARS['⊇'], subsetneq: CHARS['⊊'], supsetneq: CHARS['⊋'],
  mapsto: CHARS['↦'], triangleq: CHARS['≜'], lfloor: CHARS['⌊'], rfloor: CHARS['⌋'], lceil: CHARS['⌈'], rceil: CHARS['⌉'], ni: CHARS['∋'],
  setminus: CHARS['∖'], cup: CHARS['∪'], cap: CHARS['∩'], notin: CHARS['∉'], longrightarrow: CHARS['⟶'], longleftarrow: CHARS['⟵'],
  Longrightarrow: CHARS['⟹'], Longleftarrow: CHARS['⟸'], implies: CHARS['⟹'], impliedby: CHARS['⟸'], longleftrightarrow: CHARS['⟷'],
  hookrightarrow: CHARS['↪'], star: CHARS['⋆'], angle: CHARS['∠'], triangle: CHARS['△'], bigtriangleup: CHARS['△'], bigtriangledown: CHARS['▽'],
  vdash: CHARS['⊢'], models: CHARS['⊨'], dashv: CHARS['⊣'], therefore: CHARS['∴'], because: CHARS['∵'], uplus: CHARS['⊎'], sqcap: CHARS['⊓'],
  sqcup: CHARS['⊔'], circlearrowright: CHARS['↻'], circlearrowleft: CHARS['↺'], leadsto: CHARS['⇝'], ominus: CHARS['⊖'], oslash: CHARS['⊘'],
  coloneqq: CHARS['≔'], nmid: CHARS['∤'], lesssim: CHARS['≲'], gtrsim: CHARS['≳'], nearrow: CHARS['↗'], searrow: CHARS['↘'], swarrow: CHARS['↙'],
  nwarrow: CHARS['↖'], rightleftarrows: CHARS['⇄'], leftrightarrows: CHARS['⇆'], rightleftharpoons: CHARS['⇌'], multimap: CHARS['⊸'],
  uparrow: CHARS['↑'], downarrow: CHARS['↓'], lbrack: CHARS['['], rbrack: CHARS[']'],
  '%': sym('%', 'ord'), '$': CHARS['$'], '#': sym('#', 'ord'), '&': sym('&', 'ord'), _: sym('_', 'ord'), '{': sym('{', 'open'), '}': sym('}', 'close'),
};

/** Delimiters after \left and \right ('' is TeX's null delimiter '.'). */
const DELIMITERS: Record<string, string> = {
  '(': '(', ')': ')', '[': '[', ']': ']', '|': '|', '.': '', '\\{': '{', '\\}': '}', '\\|': '‖', '\\vert': '|', '\\Vert': '‖',
  '\\lvert': '|', '\\rvert': '|', '\\lVert': '‖', '\\rVert': '‖', '\\lbrace': '{', '\\rbrace': '}', '\\lbrack': '[', '\\rbrack': ']',
};

/** Greek letters: TeX name → character (\epsilon is the lunate ϵ and \phi the stroked ϕ, as in TeX and MathJax). */
const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ',
  varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
const isUpperGreek = (ch: string) => ch >= 'Α' && ch <= 'Ω';
const isGreek = (ch: string) => (ch >= 'Α' && ch <= 'Ω' && ch !== '΢') || (ch >= 'α' && ch <= 'ω') || 'ϵϑϕϖϱ'.includes(ch);

/** Operator names (upright, TeX's Op atoms; in a text-style formula their limits are scripts). */
const OPERATORS = new Set(
  'arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min Pr sec sin sinh sup tan tanh'.split(' '),
);

/** Spaces: em of the current style (mu commands) or of the formula (text-font spaces). */
const SPACES: Record<string, { em: number; mu: boolean }> = {
  ',': { em: 3 * MU, mu: true }, thinspace: { em: 3 * MU, mu: true },
  ':': { em: 4 * MU, mu: true }, '>': { em: 4 * MU, mu: true }, medspace: { em: 4 * MU, mu: true },
  ';': { em: 5 * MU, mu: true }, thickspace: { em: 5 * MU, mu: true },
  '!': { em: -3 * MU, mu: true }, negthinspace: { em: -3 * MU, mu: true },
  ' ': { em: ARIMO_SPACE, mu: false }, quad: { em: 1, mu: false }, qquad: { em: 2, mu: false },
};

/** TeX's inter-atom spacing (tex.web math_spacing), rows left atom, columns right atom, in the order of ATOMS. */
const ATOMS: AtomType[] = ['ord', 'op', 'bin', 'rel', 'open', 'close', 'punct', 'inner'];
const SPACING = ['02340001', '22*40001', '33**3**3', '44*04004', '00*00000', '02340001', '11*11111', '12341011'];
/** The space between two atoms, em of the current style: 0 none, 1 conditional thin, 2 thin, 3 conditional medium, 4 conditional thick. */
function spaceBetween(left: AtomType, right: AtomType, level: number): number {
  const code = SPACING[ATOMS.indexOf(left)][ATOMS.indexOf(right)];
  const scripts = level > 0;
  switch (code) {
    case '1':
      return scripts ? 0 : 3 * MU;
    case '2':
      return 3 * MU;
    case '3':
      return scripts ? 0 : 4 * MU;
    case '4':
      return scripts ? 0 : 5 * MU;
    default:
      return 0;
  }
}

// ---- parsing -------------------------------------------------------------------------------------

class Unsupported extends Error {}
const unsupported = (): never => {
  throw new Unsupported();
};

/** bs: \boldsymbol and \bm (bold, letters keep their italic). */
type Font = 'normal' | 'rm' | 'it' | 'bf' | 'bs' | 'cal' | 'bb' | 'frak';

interface CharNucleus {
  kind: 'char';
  ch: string;
  italic: boolean;
  bold: boolean;
  /** \circ in a superscript: a degree sign only when the superscript is nothing else. */
  circ?: boolean;
}
interface Atom {
  type: AtomType;
  /** char: one character; list: a group, laid out on its own; text: \text{…}; none: an empty nucleus (^2 at the start). */
  nucleus:
    | CharNucleus
    | { kind: 'list'; atoms: Node[] }
    | { kind: 'text'; text: string; italic: boolean; bold: boolean }
    | { kind: 'op'; text: string }
    | { kind: 'frac'; num: Node[]; den: Node[] }
    | { kind: 'sqrt'; body: Node[] }
    | { kind: 'accent'; base: Node[]; mark: string }
    | { kind: 'none' };
  sub?: Node[];
  sup?: Node[];
  /** Primes and degree signs written as superscripts: set at text size after the nucleus. */
  marks?: string;
}
/** A list is atoms and explicit spaces (which do not change the spacing between the atoms around them). */
type Node = { atom: Atom } | { space: number; mu: boolean };

class Parser {
  i = 0;
  constructor(readonly s: string) {}

  peek() {
    return this.s[this.i];
  }
  skipSpaces() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }
  /** A control sequence after the backslash: letters, or one other character. */
  command(): string {
    this.i++; // backslash
    if (this.i >= this.s.length) unsupported();
    const m = /^[A-Za-z]+/.exec(this.s.slice(this.i));
    if (m) {
      this.i += m[0].length;
      return m[0];
    }
    return this.s[this.i++];
  }
  /** Contents of a {…} argument, raw (for \text). */
  rawGroup(): string {
    this.skipSpaces();
    if (this.peek() !== '{') unsupported();
    let depth = 0;
    const start = this.i;
    for (; this.i < this.s.length; this.i++) {
      const c = this.s[this.i];
      if (c === '\\') {
        this.i++;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        this.i++;
        return this.s.slice(start + 1, this.i - 1);
      }
    }
    return unsupported();
  }

  /** A list up to the end or a closing brace (not consumed). */
  list(level: number, font: Font): Node[] {
    const out: Node[] = [];
    for (;;) {
      this.skipSpaces();
      const c = this.peek();
      if (c === undefined || c === '}' || this.atRight()) return out;
      if (c === '^' || c === '_' || c === "'") {
        // scripts on the previous atom, or on an empty one
        let last = out.length ? out[out.length - 1] : undefined;
        if (!last || !('atom' in last)) {
          last = { atom: { type: 'ord', nucleus: { kind: 'none' } } };
          out.push(last);
        }
        this.scripts(last.atom, level, font);
        continue;
      }
      const node = this.item(level, font);
      if (node) out.push(node);
    }
  }

  /** At a \right (which ends the list of its \left). */
  atRight(): boolean {
    return this.s.startsWith('\\right', this.i) && !/[A-Za-z]/.test(this.s[this.i + 6] ?? '');
  }

  /** The delimiter after \left or \right: a character from DELIMITERS, or '' for the null delimiter '.'. */
  delimiter(): string {
    this.skipSpaces();
    const c = this.peek();
    if (c === '\\') {
      const name = this.command();
      return DELIMITERS[`\\${name}`] ?? unsupported();
    }
    this.i++;
    return DELIMITERS[c] ?? unsupported();
  }

  /** ^…, _… and primes after an atom. */
  scripts(atom: Atom, level: number, font: Font) {
    for (;;) {
      this.skipSpaces();
      const c = this.peek();
      if (c === "'") {
        if (atom.sup || atom.sub) unsupported(); // x^2' and x_i' : TeX errors or stacks; not in the subset
        this.i++;
        atom.marks = (atom.marks ?? '') + '′';
      } else if (c === '^' && /^\^\s*(\*|\{\s*\*\s*\}|\\ast(?![A-Za-z])|\{\s*\\ast\s*\})/.test(this.s.slice(this.i))) {
        // x^*, x^{*}, x^\ast: the text font's asterisk, which sits raised already (as Nature sets k*), at text size;
        // with a subscript (x_1^*) a superscript ∗ stacked over it, as TeX does
        if (atom.sup) unsupported();
        this.i += /^\^\s*(\*|\{\s*\*\s*\}|\\ast(?![A-Za-z])|\{\s*\\ast\s*\})/.exec(this.s.slice(this.i))![0].length;
        if (atom.sub) atom.sup = [{ atom: { type: 'ord', nucleus: { kind: 'char', ch: '∗', italic: false, bold: false } } }];
        else atom.marks = (atom.marks ?? '') + '*';
      } else if (c === '_' && atom.marks?.endsWith('*') && !atom.sup && !atom.sub) {
        // x^*_1: the asterisk becomes a superscript over the subscript that follows
        atom.marks = atom.marks.slice(0, -1) || undefined;
        if (atom.marks) unsupported();
        atom.sup = [{ atom: { type: 'ord', nucleus: { kind: 'char', ch: '∗', italic: false, bold: false } } }];
      } else if (c === '^' || c === '_') {
        this.i++;
        const key = c === '^' ? 'sup' : 'sub';
        if (atom[key]) unsupported(); // double superscript: a TeX error
        if (level >= 2) unsupported(); // a third level
        const arg = this.argument(level + 1, font);
        // x^\prime, x^{\prime\prime}, 25^\circ: the text font's raised marks, at text size
        const marks = key === 'sup' ? marksOf(arg) : null;
        if (marks !== null) {
          if (atom.sub) unsupported();
          atom.marks = (atom.marks ?? '') + marks;
        } else if (hasCirc(arg)) unsupported();
        else atom[key] = arg;
      } else return;
    }
  }

  /** A script argument: one token or a {…} group. */
  argument(level: number, font: Font): Node[] {
    this.skipSpaces();
    const c = this.peek();
    if (c === undefined || c === '}' || c === '^' || c === '_') return unsupported();
    if (c === '{') {
      this.i++;
      const inner = this.list(level, font);
      if (this.peek() !== '}') unsupported();
      this.i++;
      return inner;
    }
    const node = this.item(level, font);
    return node ? [node] : unsupported();
  }

  /** One atom or space. */
  item(level: number, font: Font): Node | null {
    const c = this.peek();
    if (c === '{') {
      this.i++;
      const inner = this.list(level, font);
      if (this.peek() !== '}') unsupported();
      this.i++;
      return { atom: { type: 'ord', nucleus: { kind: 'list', atoms: inner } } };
    }
    if (c === '\\') {
      const name = this.command();
      if (name in SPACES) return { space: SPACES[name].em, mu: SPACES[name].mu };
      // \left( … \right): only around a body of one line's height (no scripts, fractions, radicals, accents or
      // large operators), where TeX's delimiters are the text font's own; a taller body falls back to MathJax
      if (name === 'left') {
        const open = this.delimiter();
        const inner = this.list(level, font);
        if (!this.atRight()) unsupported();
        this.command();
        const close = this.delimiter();
        if (!oneLine(inner)) unsupported();
        const atoms: Node[] = [];
        if (open) atoms.push({ atom: { type: 'open', nucleus: { kind: 'char', ch: open, italic: false, bold: false } } });
        atoms.push(...inner);
        if (close) atoms.push({ atom: { type: 'close', nucleus: { kind: 'char', ch: close, italic: false, bold: false } } });
        return { atom: { type: 'inner', nucleus: { kind: 'list', atoms } } };
      }
      // ^\circ, ^{\circ}: the degree sign (marksOf); \circ anywhere else is the ring operator ∘ (Noto Sans Math)
      if (name === 'circ' && level > 0) return { atom: { type: 'ord', nucleus: { kind: 'char', ch: '°', italic: false, bold: false, circ: true } } };
      if (name in GREEK) return { atom: { type: 'ord', nucleus: letter(GREEK[name], font) } };
      if (name.startsWith('up') && name.slice(2) in GREEK && !isUpperGreek(GREEK[name.slice(2)]))
        return { atom: { type: 'ord', nucleus: { kind: 'char', ch: GREEK[name.slice(2)], italic: false, bold: font === 'bf' || font === 'bs' } } };
      if (name in COMMANDS) return { atom: symbolAtom(COMMANDS[name]) };
      if (OPERATORS.has(name)) return { atom: { type: 'op', nucleus: { kind: 'op', text: name } } };
      const fonts: Record<string, Font> = { mathrm: 'rm', mathsf: 'rm', mathup: 'rm', mathit: 'it', mathbf: 'bf', boldsymbol: 'bs', bm: 'bs', mathcal: 'cal', mathscr: 'cal', mathbb: 'bb', mathfrak: 'frak' };
      if (name in fonts) {
        this.skipSpaces();
        if (this.peek() === '{') {
          this.i++;
          const inner = this.list(level, fonts[name]);
          if (this.peek() !== '}') unsupported();
          this.i++;
          return { atom: { type: 'ord', nucleus: { kind: 'list', atoms: inner } } };
        }
        // \mathrm x: one token
        const one = this.item(level, fonts[name]);
        return one ? { atom: { type: 'ord', nucleus: { kind: 'list', atoms: [one] } } } : unsupported();
      }
      const texts: Record<string, { italic: boolean; bold: boolean }> = {
        text: { italic: false, bold: false }, textrm: { italic: false, bold: false }, textup: { italic: false, bold: false }, textsf: { italic: false, bold: false },
        mbox: { italic: false, bold: false }, textit: { italic: true, bold: false }, textbf: { italic: false, bold: true },
      };
      if (name in texts) return { atom: { type: 'ord', nucleus: { kind: 'text', text: textContent(this.rawGroup()), ...texts[name] } } };
      if (name === 'operatorname') {
        const body = this.rawGroup().trim();
        if (!/^[A-Za-z]+$/.test(body)) unsupported();
        return { atom: { type: 'op', nucleus: { kind: 'op', text: body } } };
      }
      // \frac{a}{b} (\tfrac, \dfrac in text style is TeX's \frac too, but \dfrac asks for display style: not here)
      if (name === 'frac' || name === 'tfrac') {
        if (level >= 2) unsupported(); // a fraction in a second-level script: no smaller style
        const num = this.argument(level + 1, font);
        const den = this.argument(level + 1, font);
        return { atom: { type: 'inner', nucleus: { kind: 'frac', num, den } } };
      }
      if (name in SANS_ACCENTS) {
        const base = this.argument(level, font);
        // \widehat, \widetilde, \overline over more than one letter: drawn wider than any glyph here
        // one letter, maybe inside a group (\widehat{\boldsymbol{v}})
        const letters = (ns: Node[]): number =>
          ns.reduce((k, nd) => {
            if (!('atom' in nd)) return k;
            const a = nd.atom;
            if (a.sub || a.sup || a.marks) return k + 99;
            return k + (a.nucleus.kind === 'char' ? 1 : a.nucleus.kind === 'list' ? letters(a.nucleus.atoms) : 99);
          }, 0);
        const single = letters(base) === 1;
        if ((name.startsWith('wide') || name === 'overline') && !single) unsupported();
        return { atom: { type: 'ord', nucleus: { kind: 'accent', base, mark: name } } };
      }
      if (name === 'sqrt') {
        this.skipSpaces();
        if (this.peek() === '[') unsupported(); // \sqrt[n]{…}: the index is not set here
        return { atom: { type: 'ord', nucleus: { kind: 'sqrt', body: this.argument(level, font) } } };
      }
      return unsupported(); // \sum, \left, accents, environments, …
    }
    if (c === '~') {
      this.i++;
      return { space: ARIMO_SPACE, mu: false };
    }
    this.i += c.length;
    if (/[A-Za-z]/.test(c) || isGreek(c)) return { atom: { type: 'ord', nucleus: letter(c, font) } };
    if (/[0-9]/.test(c) && (font === 'cal' || font === 'bb' || font === 'frak')) return { atom: { type: 'ord', nucleus: letter(c, font) } };
    if (/[0-9]/.test(c)) return { atom: { type: 'ord', nucleus: { kind: 'char', ch: c, italic: font === 'it', bold: font === 'bf' || font === 'bs' } } };
    if (c in CHARS) return { atom: symbolAtom(CHARS[c]) };
    return unsupported(); // %, &, #, *, ", @, \\, Chinese and other characters MathJax treats otherwise
  }
}

/** Primes and degree signs only: x^\prime, x^{\prime\prime}, 25^\circ (as the text font's own marks). */
function marksOf(nodes: Node[]): string | null {
  let out = '';
  for (const n of nodes) {
    if (!('atom' in n) || n.atom.sub || n.atom.sup || n.atom.marks || n.atom.nucleus.kind !== 'char') return null;
    const ch = n.atom.nucleus.ch;
    if (ch !== '′' && ch !== '°') return null;
    out += ch;
  }
  return out || null;
}

function hasCirc(nodes: Node[]): boolean {
  return nodes.some((n) => {
    if (!('atom' in n)) return false;
    const u = n.atom.nucleus;
    const inner = u.kind === 'list' ? u.atoms : u.kind === 'frac' ? [...u.num, ...u.den] : u.kind === 'sqrt' ? u.body : [];
    return (u.kind === 'char' && !!u.circ) || hasCirc(inner) || hasCirc(n.atom.sub ?? []) || hasCirc(n.atom.sup ?? []);
  });
}

function symbolAtom(s: Sym): Atom {
  return { type: s.type, nucleus: { kind: 'char', ch: s.ch, italic: !!s.italic, bold: false } };
}

/** A letter in a font context. */
/** \mathcal, \mathbb, \mathfrak: Unicode's mathematical script, double-struck and fraktur letters (Noto Sans Math). */
const ALPHABETS: Record<'cal' | 'bb' | 'frak', { upper: number; lower: number; digits?: number; holes: Record<string, string> }> = {
  cal: { upper: 0x1d49c, lower: 0x1d4b6, holes: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' } },
  bb: { upper: 0x1d538, lower: 0x1d552, digits: 0x1d7d8, holes: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' } },
  frak: { upper: 0x1d504, lower: 0x1d51e, holes: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' } },
};
function alphabetChar(ch: string, font: 'cal' | 'bb' | 'frak'): string {
  const A = ALPHABETS[font];
  if (A.holes[ch]) return A.holes[ch];
  if (/[A-Z]/.test(ch)) return String.fromCodePoint(A.upper + ch.charCodeAt(0) - 65);
  if (/[a-z]/.test(ch)) return String.fromCodePoint(A.lower + ch.charCodeAt(0) - 97);
  if (/[0-9]/.test(ch) && A.digits) return String.fromCodePoint(A.digits + ch.charCodeAt(0) - 48);
  return unsupported(); // Greek, or digits in script and fraktur: MathJax's own
}

function letter(ch: string, font: Font): CharNucleus {
  if (font === 'cal' || font === 'bb' || font === 'frak') return { kind: 'char', ch: alphabetChar(ch, font), italic: false, bold: false };
  if (font === 'bf' && isGreek(ch) && !isUpperGreek(ch)) unsupported(); // TeX leaves lower-case Greek alone in \mathbf; MathJax does not
  // \boldsymbol: the letter as it would be without it (italic Latin and lower-case Greek), in bold
  const italic = font === 'it' || ((font === 'normal' || font === 'bs') && !isUpperGreek(ch));
  return { kind: 'char', ch, italic, bold: font === 'bf' || font === 'bs' };
}

/** A \left … \right body of one line: no scripts, fractions, radicals, accents or large operators, at any depth. */
function oneLine(nodes: Node[]): boolean {
  return nodes.every((n) => {
    if (!('atom' in n)) return true;
    const a = n.atom;
    if (a.sub || a.sup) return false;
    const u = a.nucleus;
    if (u.kind === 'list') return oneLine(u.atoms);
    if (u.kind === 'char') return !(u.ch in SANS_METRICS[400].ops);
    return u.kind === 'text' || u.kind === 'op' || u.kind === 'none';
  });
}

/** \text{…}: literal, with TeX's escapes; no maths inside. */
function textContent(raw: string): string {
  if (/[$^_~%&#]|\\(?![%&#_{}$ ])/.test(raw.replace(/\\[%&#_{}$ ]/g, ''))) unsupported();
  return raw.replace(/\\([%&#_{}$ ])/g, '$1').replace(/[{}]/g, '').replace(/\s+/g, ' ');
}

// ---- typesetting ---------------------------------------------------------------------------------

/** Metrics at a weight, interpolated between the 400 and 700 instances (the fonts' variable axis). */
function metricsAt(weight: number) {
  const t = Math.min(1, Math.max(0, (weight - 400) / 300));
  const lerp = (a: number, b: number) => a + (b - a) * t;
  const a = SANS_METRICS[400];
  const b = SANS_METRICS[700];
  return {
    axis: lerp(a.axis, b.axis),
    notoAxis: lerp(a.notoAxis, b.notoAxis),
    sb: lerp(a.sb, b.sb),
    ic: (ch: string) => lerp(a.ic[ch] ?? 0, b.ic[ch] ?? 0),
    noto: (ch: string): [number, number, number, number] | undefined => (a.noto[ch] ? (a.noto[ch].map((v, k) => lerp(v, b.noto[ch][k])) as [number, number, number, number]) : undefined),
    op: (ch: string): [number, number] | undefined => (a.ops[ch] ? [lerp(a.ops[ch][0], b.ops[ch][0]), lerp(a.ops[ch][1], b.ops[ch][1])] : undefined),
    rule: lerp(a.rule, b.rule),
    radical: {
      pts: a.radical.pts.map(([x, y], k) => [lerp(x, b.radical.pts[k][0]), lerp(y, b.radical.pts[k][1])] as [number, number]),
      advance: lerp(a.radical.advance, b.radical.advance),
      bar: lerp(a.radical.bar, b.radical.bar),
    },
  };
}
type Metrics = ReturnType<typeof metricsAt>;

const SCRIPT_NAMES: SansRun['script'][][] = [['base'], ['sup', 'sub'], ['supsup', 'supsub', 'subsup', 'subsub']];

interface Ctx {
  level: number;
  rise: number;
  script: SansRun['script'];
  m: Metrics;
  /** Weight of the formula's text: 700 makes bold runs no different. */
  weight: number;
}

/** Lays a list out: atom spacing (TeX's Rules 5, 6 and the spacing table), nuclei, scripts. */
function setList(nodes: Node[], ctx: Ctx): SansItem[] {
  const scale = SANS_SCRIPT_SCALE[ctx.level];
  // binary operators become ordinary where they cannot be binary (TeX Rules 5 and 6)
  const atoms = nodes.filter((n): n is { atom: Atom } => 'atom' in n).map((n) => n.atom);
  atoms.forEach((a, k) => {
    if (a.type !== 'bin') return;
    const prev = atoms[k - 1];
    if (!prev || ['bin', 'op', 'rel', 'open', 'punct'].includes(prev.type)) a.type = 'ord';
  });
  atoms.forEach((a, k) => {
    const next = atoms[k + 1];
    if (a.type === 'bin' && (!next || ['rel', 'close', 'punct'].includes(next.type))) a.type = 'ord';
  });

  const out: SansItem[] = [];
  let prev: Atom | null = null;
  nodes.forEach((node, k) => {
    if (!('atom' in node)) {
      out.push({ kind: 'kern', em: node.space * (node.mu ? scale : 1) });
      return;
    }
    const a = node.atom;
    if (prev) {
      const sp = spaceBetween(prev.type, a.type, ctx.level);
      if (sp) out.push({ kind: 'kern', em: sp * scale });
    }
    prev = a;
    // the next atom, to see whether an italic letter is followed by another (no italic correction mid-word)
    const nextNode = nodes.slice(k + 1).find((n) => 'atom' in n) as { atom: Atom } | undefined;
    const adjacent = nodes[k + 1] && 'atom' in nodes[k + 1];
    setAtom(a, ctx, out, adjacent ? nextNode?.atom : undefined);
  });
  return merge(out);
}

function run(text: string, italic: boolean, bold: boolean, ctx: Ctx, rise = 0): SansItem {
  return { kind: 'run', text, italic, bold: bold && ctx.weight < 700, scale: SANS_SCRIPT_SCALE[ctx.level], rise: ctx.rise + rise, script: ctx.script };
}

function setAtom(a: Atom, ctx: Ctx, out: SansItem[], next: Atom | undefined) {
  const scale = SANS_SCRIPT_SCALE[ctx.level];
  // where this atom's items start
  const marker: SansItem = { kind: 'kern', em: 0 };
  out.push(marker);
  const n = a.nucleus;
  let ic = 0;
  switch (n.kind) {
    case 'char': {
      const noto = ctx.m.noto(n.ch);
      if (noto) {
        const [lsb, rsb, y0, y1] = noto;
        const align = NOTO_ALIGN[n.ch];
        const shift = align === 'centre' ? ctx.m.axis - (y0 + y1) / 2 : align === 'axis' ? ctx.m.axis - ctx.m.notoAxis : 0;
        out.push({ kind: 'kern', em: -(lsb - ctx.m.sb) * scale });
        out.push(run(n.ch, false, false, ctx, shift * scale));
        out.push({ kind: 'kern', em: -(rsb - ctx.m.sb) * scale });
      } else if (ctx.m.op(n.ch)) {
        // a large operator in a text-style formula: its own size, centred on the axis (TeX's Rule 13)
        const [y0, y1] = ctx.m.op(n.ch)!;
        out.push(run(n.ch, false, false, ctx, (ctx.m.axis - (y0 + y1) / 2) * scale));
      } else {
        out.push(run(n.ch, n.italic, n.bold, ctx));
        // bold italic (\boldsymbol): the italic correction of the bold instance
        if (n.italic) ic = (n.bold && ctx.weight < 700 ? metricsAt(700) : ctx.m).ic(n.ch) * scale;
      }
      break;
    }
    case 'op':
      out.push(run(n.text, false, false, ctx));
      break;
    case 'text':
      out.push(run(n.text, n.italic, n.bold, ctx));
      break;
    case 'list':
      out.push(...setList(n.atoms, ctx));
      break;
    case 'frac': {
      // numerator and denominator one style smaller, on their own baselines (the layout places them)
      const inner: Ctx = { ...ctx, level: ctx.level + 1, rise: 0 };
      out.push({
        kind: 'frac',
        num: setList(n.num, { ...inner, script: scriptName(ctx, 'sup') }),
        den: setList(n.den, { ...inner, script: scriptName(ctx, 'sub') }),
        rule: ctx.m.rule * scale,
        axis: ctx.rise + ctx.m.axis * scale,
        scale,
      });
      break;
    }
    case 'sqrt':
      out.push({ kind: 'sqrt', body: setList(n.body, { ...ctx, rise: 0 }), radical: ctx.m.radical, rise: ctx.rise, scale });
      break;
    case 'accent': {
      const acc = SANS_ACCENTS[n.mark];
      const only = n.base.length === 1 && 'atom' in n.base[0] ? n.base[0].atom.nucleus : null;
      const mark = run(acc.mark, false, false, ctx) as { kind: 'run' } & SansRun;
      const { kind: _k, ...markRun } = mark;
      out.push({ kind: 'accent', body: setList(n.base, ctx), mark: markRun, centre: acc.centre * scale, bottom: acc.bottom * scale, italic: !!(only && only.kind === 'char' && only.italic), xHeight: ARIMO_X * scale, base: ctx.rise });
      break;
    }
    case 'none':
      break;
  }
  // Rule 18a: scripts on a group, fraction or radical go by its ink, not by the fixed raise alone
  // (and on a large operator: Rule 13 makes its shifted character a box, so 18a measures it too)
  const tall = (n.kind === 'list' || n.kind === 'frac' || n.kind === 'sqrt' || n.kind === 'accent' || (n.kind === 'char' && !!ctx.m.op(n.ch))) && (a.sub || a.sup);
  if (tall) {
    let k = out.length;
    // the nucleus's items: everything this atom added
    while (k > 0 && out[k - 1] !== marker) k--;
    out.push({ kind: 'group', items: out.splice(k) });
  }
  if (a.marks) {
    if (ic) out.push({ kind: 'kern', em: ic });
    ic = 0;
    out.push(run(a.marks, false, false, ctx));
  }
  if (!a.sub && !a.sup) {
    // italic correction, except between two italic letters of a word (shaped together, with kerning)
    const nn = next?.nucleus;
    const midWord = !a.marks && next && next.type === 'ord' && nn?.kind === 'char' && nn.italic && !nn.bold && !ctx.m.noto(nn.ch) && n.kind === 'char';
    if (ic && !midWord) out.push({ kind: 'kern', em: ic });
    return;
  }
  const lvl = ctx.level + 1;
  const sub = a.sub && setList(a.sub, { ...ctx, level: lvl, rise: ctx.rise - (a.sup ? SANS_SUBSUP_DROP : SANS_SUB_DROP) * scale, script: scriptName(ctx, 'sub') });
  const sup = a.sup && setList(a.sup, { ...ctx, level: lvl, rise: ctx.rise + SANS_SUP_RISE * scale, script: scriptName(ctx, 'sup') });
  // the superscript after the italic correction, the subscript tucked under (TeX Rule 18)
  out.push({
    kind: 'scripts',
    sub: sub ?? null,
    sup: sup ?? null,
    supShift: sup ? ic : 0,
    ...(tall
      ? {
          tall: {
            supDrop: SANS_SUP_DROP * SANS_SCRIPT_SCALE[lvl],
            subDrop: SANS_SUB_DROP_TALL * SANS_SCRIPT_SCALE[lvl],
            supRise: ctx.rise + SANS_SUP_RISE * scale,
            subRise: ctx.rise - (a.sup ? SANS_SUBSUP_DROP : SANS_SUB_DROP) * scale,
          },
        }
      : {}),
  });
  out.push({ kind: 'kern', em: SANS_SCRIPT_SPACE });
}

function scriptName(ctx: Ctx, which: 'sup' | 'sub'): SansRun['script'] {
  if (ctx.level === 0) return which;
  return `${ctx.script}${which}` as SansRun['script'];
}

/** Adjacent runs of one style, with nothing between them, become one (shaped with the font's kerning). */
function merge(items: SansItem[]): SansItem[] {
  const out: SansItem[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (it.kind === 'kern' && it.em === 0) continue;
    if (it.kind === 'kern' && last?.kind === 'kern') {
      last.em += it.em;
      continue;
    }
    if (
      it.kind === 'run' &&
      last?.kind === 'run' &&
      last.italic === it.italic &&
      last.bold === it.bold &&
      last.scale === it.scale &&
      last.rise === it.rise &&
      // a Noto symbol is never merged: its bearings are kerns of its own
      !hasNoto(last.text) &&
      !hasNoto(it.text)
    ) {
      last.text += it.text;
      continue;
    }
    out.push(it.kind === 'run' ? { ...it } : it.kind === 'kern' ? { ...it } : it);
  }
  return out;
}
const hasNoto = (t: string) => [...t].some((c) => c in SANS_METRICS[400].noto);

// ---- API -----------------------------------------------------------------------------------------

/**
 * A formula (the inside of $…$) in the text font, or null when it uses TeX outside the subset (the caller
 * then typesets it with MathJax). An empty formula gives no items.
 * @param opts.weight the label's weight (400–700): the italic corrections and symbol bearings are read at it.
 */
export function sansMath(tex: string, opts: { weight?: number } = {}): SansMath | null {
  const weight = opts.weight ?? 400;
  try {
    const p = new Parser(tex);
    const nodes = p.list(0, 'normal');
    if (p.i < tex.length) return null; // an unmatched }
    const items = setList(nodes, { level: 0, rise: 0, script: 'base', m: metricsAt(weight), weight });
    // no space at the very start or end (a lone \, aside, TeX adds none there either)
    return { items };
  } catch (e) {
    if (e instanceof Unsupported) return null;
    throw e;
  }
}

/** Every run of a formula, in drawing order (sub before sup; numerator before denominator). */
export function sansMathRuns(m: SansMath): SansRun[] {
  const out: SansRun[] = [];
  const walk = (items: SansItem[]) => {
    for (const it of items) {
      if (it.kind === 'run') {
        const { kind: _k, ...r } = it;
        out.push(r);
      } else if (it.kind === 'scripts') {
        if (it.sub) walk(it.sub);
        if (it.sup) walk(it.sup);
      } else if (it.kind === 'group') walk(it.items);
      else if (it.kind === 'accent') {
        walk(it.body);
        out.push(it.mark);
      } else if (it.kind === 'frac') {
        walk(it.num);
        walk(it.den);
      } else if (it.kind === 'sqrt') walk(it.body);
    }
  };
  walk(m.items);
  return out;
}

/** A filled polygon of a formula (fraction rule, radical, vinculum): em of the formula's size, y up from its baseline. */
export type SansShape = [number, number][];

/**
 * Places the runs: x of each from the start of the formula and the formula's advance, em of its size; and the
 * rules and radicals as polygons.
 * @param measure a run's advance in em of the formula's size, e.g. shapeText(run.text, { size: size * run.scale, … }).width / size;
 *   or its advance and ink (needed for fractions, radicals and scripts on them: without the ink a cap-height
 *   letter is assumed)
 */
export function layoutSansMath(m: SansMath, measure: (run: SansRun) => number | SansInk): { runs: PlacedSansRun[]; width: number; shapes: SansShape[]; top: number; bottom: number } {
  const ink = (r: SansRun): SansInk => {
    const v = measure(r);
    return typeof v === 'number' ? { width: v, top: ARIMO_CAP * r.scale, bottom: 0 } : v;
  };
  interface Sink {
    runs: PlacedSansRun[];
    shapes: SansShape[];
    top: number;
    bottom: number;
  }
  const empty = (): Sink => ({ runs: [], shapes: [], top: -Infinity, bottom: Infinity });
  const shape = (sink: Sink, pts: SansShape) => {
    sink.shapes.push(pts);
    for (const [, y] of pts) {
      sink.top = Math.max(sink.top, y);
      sink.bottom = Math.min(sink.bottom, y);
    }
  };
  const rect = (sink: Sink, x0: number, x1: number, y0: number, y1: number) => shape(sink, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  /** Lays items out from x, everything raised by dy; returns the end x. */
  const place = (items: SansItem[], x0: number, dy: number, sink: Sink): number => {
    let x = x0;
    let last: { top: number; bottom: number } | null = null;
    for (const it of items) {
      if (it.kind === 'kern') {
        x += it.em;
        last = null;
      } else if (it.kind === 'run') {
        last = null;
        const { kind: _k, ...r } = it;
        const k = ink(r);
        sink.runs.push({ ...r, rise: r.rise + dy, x });
        sink.top = Math.max(sink.top, r.rise + dy + k.top);
        sink.bottom = Math.min(sink.bottom, r.rise + dy + k.bottom);
        x += k.width;
      } else if (it.kind === 'group') {
        const g = empty();
        x = place(it.items, x, dy, g);
        merge2(sink, g);
        last = { top: g.top, bottom: g.bottom };
      } else if (it.kind === 'accent') {
        // the body; the mark centred over it, raised by what the body has above x-height (TeX Rule 12)
        const g = empty();
        const end = place(it.body, x, dy, g);
        const base = it.base + dy;
        const bodyTop = Number.isFinite(g.top) ? g.top - base : it.xHeight;
        const raise = Math.max(0, bodyTop - it.xHeight);
        const k = ink(it.mark);
        // the mark's own ink bottom (the font's; a measured ink stops at the baseline)
        const markBottom = raise + it.bottom;
        const skew = it.italic ? ITALIC_SLANT * (markBottom - bodyTop / 2) : 0;
        const mx = x + (end - x) / 2 + skew - it.centre;
        g.runs.push({ ...it.mark, rise: it.mark.rise + raise + dy, x: mx });
        g.top = Math.max(g.top, it.mark.rise + raise + dy + Math.max(k.top, it.bottom));
        merge2(sink, g);
        last = { top: g.top, bottom: g.bottom };
        x = end;
      } else if (it.kind === 'scripts') {
        // Rule 18a: on a tall nucleus, the superscript at least its top less sup_drop, the subscript its bottom less sub_drop
        let up = 0;
        let down = 0;
        if (it.tall && last && Number.isFinite(last.top)) {
          up = Math.max(0, last.top - it.tall.supDrop - it.tall.supRise);
          down = Math.max(0, it.tall.subRise - (last.bottom - it.tall.subDrop));
        }
        const subEnd = it.sub ? place(it.sub, x, dy - down, sink) : x;
        const supEnd = it.sup ? place(it.sup, x + it.supShift, dy + up, sink) : x;
        x = Math.max(subEnd, supEnd);
        last = null;
      } else if (it.kind === 'frac') {
        // Rule 15 in text style: num2 / denom2 from the axis, one rule thickness clear of the rule
        const t = it.rule;
        const a = it.axis + dy;
        const nm = empty();
        const dn = empty();
        const wn = place(it.num, 0, 0, nm);
        const wd = place(it.den, 0, 0, dn);
        const nb = Number.isFinite(nm.bottom) ? nm.bottom : 0;
        const dt = Number.isFinite(dn.top) ? dn.top : 0;
        const up = Math.max(a + SANS_FRAC.num * it.scale, a + t / 2 + t - nb);
        const downY = Math.min(a - SANS_FRAC.den * it.scale, a - t / 2 - t - dt);
        const w = Math.max(wn, wd);
        const nd = SANS_FRAC.nullDelimiter * it.scale;
        place(it.num, x + nd + (w - wn) / 2, up, sink);
        place(it.den, x + nd + (w - wd) / 2, downY, sink);
        rect(sink, x + nd, x + nd + w, a - t / 2, a + t / 2);
        x += w + 2 * nd;
        last = null;
      } else if (it.kind === 'sqrt') {
        // Rule 11: the body under a vinculum at least 1.25 bar thicknesses clear (text style); the radical
        // is Arimo's √, its long stroke lengthened where the body is taller or deeper than the glyph
        const s = it.scale;
        const R = it.radical;
        const t = R.bar * s;
        const clear = 1.25 * t;
        const b = empty();
        const wb = place(it.body, 0, 0, b);
        const bt = Number.isFinite(b.top) ? b.top : 0;
        const bb = Number.isFinite(b.bottom) ? b.bottom : 0;
        const [p1, p2, p3, p4, p5, p6, p7, p8, p9] = R.pts;
        const T0 = p1[1];
        const B0 = p2[1];
        const base = it.rise + dy;
        const top = Math.max(T0 * s, bt + clear + t) + base;
        const total = Math.max((T0 - B0) * s, bt - bb + clear + t);
        const bottom = top - total;
        // em of the radical's size, relative to its own baseline: the hook moves with the bottom
        const shift = (bottom - base) / s - B0;
        const H = total / s;
        const so = (p1[0] - p2[0]) / (p1[1] - p2[1]);
        const si = (p9[0] - p8[0]) / (p9[1] - p8[1]);
        const yb = B0 + shift;
        const inner = p8[1] + shift;
        const xTop = p2[0] + so * H;
        const xTopIn = p8[0] + si * (yb + H - inner);
        const pts: SansShape = [
          [xTop, yb + H],
          [p2[0], yb],
          [p3[0], yb],
          [p4[0], p4[1] + shift],
          [p5[0], p5[1] + shift],
          [p6[0], p6[1] + shift],
          [p7[0], p7[1] + shift],
          [p8[0], inner],
          [xTopIn, yb + H],
        ];
        shape(
          sink,
          pts.map(([px, py]) => [x + px * s, base + py * s]),
        );
        // the body after the radical's advance (lengthened with it), the vinculum over it
        const bodyX = x + (xTop + (R.advance - p1[0])) * s;
        place(it.body, bodyX, base, sink);
        rect(sink, x + xTopIn * s, bodyX + wb, top - t, top);
        x = bodyX + wb;
        last = null;
      }
    }
    return x;
  };
  const merge2 = (into: Sink, from: Sink) => {
    into.runs.push(...from.runs);
    into.shapes.push(...from.shapes);
    into.top = Math.max(into.top, from.top);
    into.bottom = Math.min(into.bottom, from.bottom);
  };
  const sink = empty();
  const width = place(m.items, 0, 0, sink);
  return { runs: sink.runs, width, shapes: sink.shapes, top: Number.isFinite(sink.top) ? sink.top : 0, bottom: Number.isFinite(sink.bottom) ? sink.bottom : 0 };
}

/** Formulas of a text: "a $x$ b" → ["x"] (a literal dollar is \$, as build.ts's splitMath). */
export function formulasOf(text: string): string[] {
  return text
    .split(/(?<!\\)\$/)
    .filter((_, i) => i % 2 === 1)
    .map((s) => s.replace(/\\\$/g, '$'));
}

/**
 * Characters the formulas of these texts draw in the text font, upright and italic (for loadText), and
 * whether any formula falls back to MathJax (then loadMath is needed).
 */
export function sansMathNeeds(texts: string[]): { upright: string; italic: string; fallback: boolean } {
  const upright = new Set<string>();
  const italic = new Set<string>();
  let fallback = false;
  for (const t of texts)
    for (const f of formulasOf(t)) {
      const m = sansMath(f);
      if (!m) {
        fallback = true;
        continue;
      }
      for (const r of sansMathRuns(m)) for (const ch of r.text) (r.italic ? italic : upright).add(ch);
    }
  return { upright: [...upright].join(''), italic: [...italic].join(''), fallback };
}

/** Every character sansMath may draw outside \text{…} (whose contents are the user's own characters). */
export const SANS_MATH_CHARS = (() => {
  const latin = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const greek = Object.values(GREEK).join('');
  const symbols = [...new Set([...Object.values(CHARS), ...Object.values(COMMANDS)].map((s) => s.ch))].join('');
  return {
    upright: latin + greek + '0123456789' + symbols + [...OPERATORS].join(''),
    italic: latin + greek + '0123456789' + 'ℓ',
  };
})();

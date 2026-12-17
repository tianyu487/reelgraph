/**
 * Formulas in the text font (sansmath.ts): what typesets and what falls back to MathJax, the TeX spacing,
 * scripts and italic corrections, every number read from the fonts (checked again here with fontkit), and
 * that every character it can draw exists in the bundled files.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import * as fontkit from 'fontkit';
import {
  ARIMO_SPACE,
  ARIMO_X,
  SANS_ACCENTS,
  SANS_MATH_CHARS,
  SANS_METRICS,
  SANS_SCRIPT_SPACE,
  SANS_SUB_DROP,
  SANS_SUBSUP_DROP,
  SANS_SUP_RISE,
  formulasOf,
  layoutSansMath,
  SANS_FRAC,
  SANS_SUP_DROP,
  sansMath,
  sansMathNeeds,
  sansMathRuns,
  type SansItem,
  type SansMath,
  NOTO_MATH,
} from '../src/core/diagram/sansmath';
import { ARIMO_SYMBOLS, MATH_SYMBOLS } from '../src/core/diagram/fonts-node';
import { loadText, setFaceSources, shapeText } from '../src/core/diagram/text';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
});

const MU = 1 / 18;
const ic = (ch: string) => SANS_METRICS[400].ic[ch] ?? 0;
const must = (tex: string, weight?: number): SansMath => {
  const m = sansMath(tex, { weight });
  if (!m) throw new Error(`fell back: ${tex}`);
  return m;
};
/** A compact view: runs as text/i/s(cale)/r(ise), kerns as numbers, scripts as {sub, sup, shift}. */
type View = string | number | { sub: View[] | null; sup: View[] | null; shift: number };
const view = (items: SansItem[]): View[] =>
  items.map((it) =>
    it.kind === 'kern'
      ? it.em
      : it.kind === 'run'
        ? `${it.text}|${it.italic ? 'i' : 'u'}${it.bold ? 'b' : ''}|${it.scale}|${+it.rise.toFixed(6)}`
        : it.kind === 'scripts'
          ? { sub: it.sub && view(it.sub), sup: it.sup && view(it.sup), shift: it.supShift }
          : `[${it.kind}]`,
  );
const close = (a: View[], b: View[]) => {
  // numbers to 1e-9, the rest exactly
  const norm = (v: View[]): unknown => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'number' ? Math.round(x * 1e9) / 1e9 : x)));
  expect(norm(a)).toEqual(norm(b));
};

// ---- replicas and figures ------------------------------------------------------------------------

/** Every formula in examples/replicas and examples/figures (grep of $…$), and what it should become. */
const TYPESET = [
  '|H|', 'T', 'f_c', 't', 'x', 'y', 'z', 's', 'k', 'A', 'm', 'N', 'f', 'mg', 'x = 0', 'c_0/2', '\\gamma', '\\omega', '\\nu', '\\theta', '\\chi^2/\\nu',
  'x = A e^{-\\gamma t}\\cos\\omega t', 'x = A e^{-\\gamma t}\\cos(\\omega t + \\varphi)', 'x(t) = A\\cos(\\omega t + \\varphi)',
  'V_\\mathrm{OC}', 'J_\\mathrm{sc}', 'V_\\mathrm{oc}', 'v_x/v_\\mathrm{rec}', '\\nu_\\mathrm{LFS}', '\\lambda_\\mathrm{rest}', 'f_\\nu',
  'T = 2\\pi\\sqrt{m/k}', '2\\pi\\sqrt{L/g}',
  'B_\\mathrm{ARM}', 'B_\\mathrm{IRM}', 'F_\\mathrm{final}', 'F_\\mathrm{max}', '^\\mathrm{FLAG}',
  ...['12–29', '19–42', '1–19', '40–64', '65–82', '6–24', '6–28', '85–104'].map((r) => `^\\text{${r}}`),
];
const FALLBACK: string[] = [];

describe('formulas of the replicas and figures', () => {
  it('finds them in the sources, each either typeset or deliberately left to MathJax', () => {
    const root = path.resolve(__dirname, '../../../examples');
    const found = new Set<string>();
    for (const dir of ['replicas', 'figures'])
      for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => n.endsWith('.ts'))) {
        const src = fs.readFileSync(path.join(root, dir, f), 'utf8');
        // string literals, read in order so that quotes inside other strings do not mislead; template
        // literals are code (their ${…} are not formulas)
        for (const m of src.matchAll(/'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`(?:\\.|[^`\\])*`|\/\/[^\n]*/g)) {
          const body = m[1] ?? m[2];
          if (body === undefined) continue;
          const text = body.replace(/\\\\/g, '\\');
          if (/(?<!\\)\$/.test(text)) for (const f2 of formulasOf(text)) found.add(f2);
        }
      }
    expect([...found].sort()).toEqual([...TYPESET, ...FALLBACK].sort());
    for (const t of TYPESET) expect(sansMath(t), t).not.toBeNull();
    for (const t of FALLBACK) expect(sansMath(t), t).toBeNull();
  });

  it('V_\\mathrm{OC}: italic V, upright OC at 0.7 lowered 0.14 em, no italic correction before a lone subscript', () => {
    close(view(must('V_\\mathrm{OC}').items), ['V|i|1|0', { sub: ['OC|u|0.7|-0.14'], sup: null, shift: 0 }, SANS_SCRIPT_SPACE]);
  });

  it('f_\\nu and \\lambda_\\mathrm{rest}: italic Greek subscript, upright label subscript', () => {
    close(view(must('f_\\nu').items), ['f|i|1|0', { sub: ['ν|i|0.7|-0.14'], sup: null, shift: 0 }, SANS_SCRIPT_SPACE]);
    close(view(must('\\lambda_\\mathrm{rest}').items), ['λ|i|1|0', { sub: ['rest|u|0.7|-0.14'], sup: null, shift: 0 }, SANS_SCRIPT_SPACE]);
  });

  it('x = A e^{-\\gamma t}\\cos\\omega t: thick spaces about =, unary minus, a thin space after cos', () => {
    close(view(must('x = A e^{-\\gamma t}\\cos\\omega t').items), [
      'x|i|1|0',
      ic('x') + 5 * MU,
      '=|u|1|0',
      5 * MU,
      // A and e: italic letters of one word, shaped together (Arimo's kerning, no italic correction between)
      'Ae|i|1|0',
      // in the superscript the minus is unary (first in its list) and scripts have no medium spaces
      // the italic correction of t ends the superscript; then \scriptspace and the thin space Ord–Op
      { sub: null, sup: ['−|u|0.7|0.36', 'γt|i|0.7|0.36', ic('t') * 0.7], shift: ic('e') },
      SANS_SCRIPT_SPACE + 3 * MU,
      'cos|u|1|0',
      3 * MU, // Op–Ord: thin
      'ωt|i|1|0',
      ic('t'),
    ]);
  });

  it('x(t) = A\\cos(\\omega t + \\varphi): no space between an operator name and its bracket, medium about +', () => {
    close(view(must('x(t) = A\\cos(\\omega t + \\varphi)').items), [
      'x|i|1|0', ic('x'), '(|u|1|0', 't|i|1|0', ic('t'), ')|u|1|0', 5 * MU, '=|u|1|0', 5 * MU,
      'A|i|1|0', 3 * MU, 'cos(|u|1|0', 'ωt|i|1|0', ic('t') + 4 * MU, '+|u|1|0', 4 * MU, 'φ|i|1|0', ')|u|1|0',
    ]);
  });

  it('\\chi^2/\\nu and c_0/2', () => {
    close(view(must('\\chi^2/\\nu').items), ['χ|i|1|0', { sub: null, sup: ['2|u|0.7|0.36'], shift: ic('χ') }, SANS_SCRIPT_SPACE, '/|u|1|0', 'ν|i|1|0']);
    close(view(must('c_0/2').items), ['c|i|1|0', { sub: ['0|u|0.7|-0.14'], sup: null, shift: 0 }, SANS_SCRIPT_SPACE, '/2|u|1|0']);
  });
});

// ---- conventions ---------------------------------------------------------------------------------

describe('letters, Greek and fonts', () => {
  const runs = (t: string) => sansMathRuns(must(t)).map((r) => `${r.text}|${r.italic ? 'i' : 'u'}${r.bold ? 'b' : ''}`);
  it('Latin italic, digits upright, lower-case Greek italic, upper-case Greek upright (ISO 80000-2, TeX)', () => {
    expect(runs('a1')).toEqual(['a|i', '1|u']);
    expect(runs('\\alpha\\Gamma')).toEqual(['α|i', 'Γ|u']);
    expect(runs('\\epsilon\\varepsilon\\phi\\varphi')).toEqual(['ϵεϕφ|i']);
    expect(runs('αΔ')).toEqual(['α|i', 'Δ|u']); // literal Greek: the same rule
  });
  it('\\mathrm, \\mathsf, \\upmu upright; \\mathit italic (Greek capitals and digits too); \\mathbf bold upright', () => {
    expect(runs('\\mathrm{d}x')).toEqual(['d|u', 'x|i']);
    expect(runs('\\mathrm{\\mu m}')).toEqual(['μm|u']);
    expect(runs('\\upmu\\mathsf{A}')).toEqual(['μA|u']);
    expect(runs('\\mathit{\\Gamma 2}')).toEqual(['Γ2|i']);
    expect(runs('\\mathbf{F}=m\\mathbf{a}')).toEqual(['F|ub', '=|u', 'm|i', 'a|ub']);
    expect(sansMath('\\mathbf{\\alpha}')).toBeNull(); // TeX and MathJax disagree: left to MathJax
    // in a bold label, \mathbf adds nothing
    expect(sansMathRuns(must('\\mathbf{F}', 700))[0].bold).toBe(false);
  });
  it('\\text keeps spaces and any characters, upright; \\textit italic', () => {
    expect(runs('E_\\text{max, 1}')).toEqual(['E|i', 'max, 1|u']);
    expect(runs('\\text{温度 T}')).toEqual(['温度 T|u']);
    expect(runs('\\textit{in vivo}')).toEqual(['in vivo|i']);
  });
  it("minus is U+2212; primes and degrees are the text font's marks at text size", () => {
    expect(runs('-1')).toEqual(['−1|u']);
    expect(runs("f'")).toEqual(['f|i', '′|u']);
    close(view(must("f'").items), ['f|i|1|0', ic('f'), '′|u|1|0']);
    expect(runs('f^{\\prime\\prime}')).toEqual(['f|i', '′′|u']);
    expect(runs('25^\\circ\\mathrm{C}')).toEqual(['25°C|u']);
    expect(runs('\\theta^{\\circ}')).toEqual(['θ|i', '°|u']);
  });
});

describe('spacing (TeX math_spacing, mu = 1/18 em)', () => {
  const kerns = (t: string) => must(t).items.filter((i) => i.kind === 'kern').map((i) => +(i as { em: number }).em.toFixed(9));
  it('relations thick, binary operators medium, punctuation thin after', () => {
    expect(kerns('1=2')).toEqual([+(5 * MU).toFixed(9), +(5 * MU).toFixed(9)]);
    expect(kerns('1+2')).toEqual([+(4 * MU).toFixed(9), +(4 * MU).toFixed(9)]);
    expect(kerns('1\\times 2')).toEqual([+(4 * MU).toFixed(9), +(4 * MU).toFixed(9)]);
    expect(kerns('1,2')).toEqual([+(3 * MU).toFixed(9)]);
  });
  it('a binary operator first, after a relation or an opening bracket, or last is unary (no space)', () => {
    expect(kerns('-1')).toEqual([]);
    expect(kerns('(-1)')).toEqual([]);
    expect(kerns('1=-2')).toEqual([+(5 * MU).toFixed(9), +(5 * MU).toFixed(9)]);
    expect(kerns('1+')).toEqual([]);
    expect(kerns('\\pm 1')).toEqual([]);
  });
  it('inside scripts the medium and thick spaces go, the thin space after an operator name stays (scaled)', () => {
    const m = must('e^{a+b=\\sin c}');
    const sc = m.items.find((i) => i.kind === 'scripts') as Extract<SansItem, { kind: 'scripts' }>;
    expect(sc.sup!.filter((i) => i.kind === 'kern').map((i) => +(i as { em: number }).em.toFixed(9))).toEqual([+(3 * MU * 0.7).toFixed(9)]);
  });
  it('explicit spaces: \\, \\: \\; \\! \\quad and "\\ " (Arimo\'s word space)', () => {
    expect(kerns('1\\,2')).toEqual([+(3 * MU).toFixed(9)]);
    expect(kerns('1\\:2')).toEqual([+(4 * MU).toFixed(9)]);
    expect(kerns('1\\;2')).toEqual([+(5 * MU).toFixed(9)]);
    expect(kerns('1\\!2')).toEqual([+(-3 * MU).toFixed(9)]);
    expect(kerns('1\\quad 2')).toEqual([1]);
    expect(kerns('1\\ 2')).toEqual([+ARIMO_SPACE.toFixed(9)]);
    // an explicit space does not change the spacing of the atoms around it
    expect(kerns('1\\,=2')).toEqual([+(8 * MU).toFixed(9), +(5 * MU).toFixed(9)]);
  });
  it('spaces in the source are ignored, as in TeX', () => {
    expect(view(must('a + b').items)).toEqual(view(must('a+b').items));
  });
});

describe('scripts', () => {
  it('x_i^2: subscript under, superscript after the italic correction, the subscript pushed 4θ below', () => {
    expect(SANS_SUBSUP_DROP).toBeCloseTo(0.7 * 0.688 + 0.16 - 0.36, 12);
    close(view(must('x_i^2').items), ['x|i|1|0', { sub: [`i|i|0.7|${+(-SANS_SUBSUP_DROP).toFixed(6)}`, ic('i') * 0.7], sup: ['2|u|0.7|0.36'], shift: ic('x') }, SANS_SCRIPT_SPACE]);
  });
  it('a second level: 0.5 of the size, raised from the first', () => {
    close(view(must('e^{-x^2}').items), [
      'e|i|1|0',
      { sub: null, sup: ['−|u|0.7|0.36', 'x|i|0.7|0.36', { sub: null, sup: [`2|u|0.5|${0.36 + 0.36 * 0.7}`], shift: ic('x') * 0.7 }, SANS_SCRIPT_SPACE], shift: ic('e') },
      SANS_SCRIPT_SPACE,
    ]);
    const supsub = sansMathRuns(must('x^{a_b}')).map((r) => r.script);
    expect(supsub).toEqual(['base', 'sup', 'supsub']);
  });
  it('a script with nothing before it, and operator limits as scripts', () => {
    close(view(must('^{14}C').items), [{ sub: null, sup: ['14|u|0.7|0.36'], shift: 0 }, SANS_SCRIPT_SPACE, 'C|i|1|0', ic('C')]);
    expect(sansMathRuns(must('\\max_i x')).map((r) => r.text)).toEqual(['max', 'i', 'x']);
  });
  it('layout: the superscript starts at the subscript plus the italic correction, the advance is the longer of the two', () => {
    const m = must('V_{ab}^{c}');
    const w: Record<string, number> = { V: 0.6, ab: 0.8, c: 0.3 };
    const { runs, width } = layoutSansMath(m, (r) => w[r.text]);
    expect(runs.map((r) => [r.text, +r.x.toFixed(9)])).toEqual([
      ['V', 0],
      ['ab', 0.6],
      ['c', +(0.6 + ic('V')).toFixed(9)],
    ]);
    expect(width).toBeCloseTo(0.6 + Math.max(0.8, ic('V') + 0.3) + SANS_SCRIPT_SPACE, 12);
  });
});

describe('fallbacks to MathJax', () => {
  it.each([
    '\\sqrt[3]{x}', '\\dfrac{a}{b}', 'x^{a_{\\frac{1}{2}}}', '\\left(\\frac{a}{b}\\right)', '\\left(x^2\\right)', '\\left(\\sum x\\right)', '\\left\\langle x\\right\\rangle', '\\Big( x \\Big)', '\\begin{pmatrix}a\\end{pmatrix}', '\\vec v',
    'x^{a^{b^c}}', 'x^2^3', 'x_1_2', '{x', 'x}', 'x^', '50%', 'a&b', '\\widehat{xy}', '\\overline{AB}', '\\mathcal{\\alpha}', '\\mathfrak{1}',
    '\\displaystyle x', '中', '\\text{a$b}', '\\\\', '\\mathtt{x}',
  ])('%s', (t) => expect(sansMath(t)).toBeNull());
  it.each([
    ['\\mp', '∓'], ['\\sim', '∼'], ['\\simeq', '≃'], ['\\hbar', 'ℏ'], ['f\\circ g', '∘'], ['\\langle x\\rangle', '⟨'], ['a*b', '∗'],
    ['\\mathcal{L}', 'ℒ'], ['\\mathcal{N}', '𝒩'], ['\\mathbb{R}', 'ℝ'], ['\\mathbb{E}', '𝔼'], ['\\mathbb{1}', '𝟙'], ['\\mathfrak{g}', '𝔤'],
    ['\\succ', '≻'], ['\\exists', '∃'], ['\\top', '⊤'], ['\\mapsto', '↦'], ['\\ni', '∋'], ['\\cong', '≅'], ['A\\subseteq B', '⊆'],
    ['A \\cup B', '∪'], ['\\widehat{x}', 'ˆ'], ['x_1^*', '∗'], ['x^*_1', '∗'],
  ])('%s: in the text font (Noto Sans Math)', (t, ch) => {
    const m = sansMath(t);
    expect(m, t).not.toBeNull();
    expect(sansMathRuns(m!).map((r) => r.text).join(''), t).toContain(ch);
  });
  it('x_1^* and x^*_1: the asterisk a superscript stacked over the subscript', () => {
    for (const t of ['x_1^*', 'x^*_1']) {
      const runs = sansMathRuns(must(t));
      expect(runs.map((r) => r.text).sort(), t).toEqual(['x', '∗', '1'].sort());
      expect(runs.find((r) => r.text === '∗')!.rise, t).toBeGreaterThan(0);
      expect(runs.find((r) => r.text === '1')!.rise, t).toBeLessThan(0);
    }
  });
  it('an empty formula draws nothing', () => expect(must('').items).toEqual([]));
});

describe('needs', () => {
  it('splits formulas like build.ts and lists the upright and italic characters', () => {
    expect(formulasOf('a $x$ b \\$5 $y_1$')).toEqual(['x', 'y_1']);
    const n = sansMathNeeds(['$V_\\mathrm{OC}$ × FF (V)', '$\\chi^2/\\nu$ = 1', '2$\\mathtt{F}$']);
    expect([...n.italic].sort().join('')).toBe(['V', 'χ', 'ν'].sort().join(''));
    expect([...n.upright].sort().join('')).toBe(['O', 'C', '2', '/'].sort().join(''));
    expect(n.fallback).toBe(true);
  });
});

// ---- fonts ---------------------------------------------------------------------------------------

interface Fk {
  unitsPerEm: number;
  hasGlyphForCodePoint(cp: number): boolean;
  getVariation(v: Record<string, number>): Fk;
  glyphForCodePoint(cp: number): { advanceWidth: number; bbox: { minX: number; maxX: number; minY: number; maxY: number } };
}
const req = createRequire(import.meta.url);
const filesOf = (pkg: string) => path.join(path.dirname(req.resolve(`${pkg}/package.json`)), 'files');
const open = (dir: string, re: RegExp): Fk[] =>
  fs
    .readdirSync(dir)
    .filter((f) => re.test(f))
    .map((f) => (fontkit as unknown as { create(b: Buffer): Fk }).create(fs.readFileSync(path.join(dir, f))));
const ARIMO = filesOf('@fontsource-variable/arimo');
const arimo = open(ARIMO, /^arimo-(latin|latin-ext|greek)-wght-normal\.woff2$/);
const arimoItalic = open(ARIMO, /^arimo-(latin|latin-ext|greek)-wght-italic\.woff2$/);
const noto = open(filesOf('@fontsource-variable/noto-sans-sc'), /-wght-normal\.woff2$/);
const arimoSymbols = open(path.resolve(__dirname, '../src/fonts'), /^arimo-math-wght-normal\.woff2$/);
const notoMath = open(path.resolve(__dirname, '../src/fonts'), /^noto-sans-math-symbols\.woff2$/);
function glyph(fonts: Fk[], ch: string, w: number) {
  const cp = ch.codePointAt(0)!;
  const f = fonts.find((x) => x.hasGlyphForCodePoint(cp));
  if (!f) throw new Error(`no glyph ${ch}`);
  const v = f.getVariation({ wght: w });
  const g = v.glyphForCodePoint(cp);
  const u = v.unitsPerEm;
  return { adv: g.advanceWidth / u, x0: g.bbox.minX / u, x1: g.bbox.maxX / u, y0: g.bbox.minY / u, y1: g.bbox.maxY / u };
}

describe('metrics read from the fonts', () => {
  it.each([400, 700] as const)('weight %i: italic corrections, axes, bearings, Noto symbols', (w) => {
    const M = SANS_METRICS[w];
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzαβγδεϵζηθϑικλμνξοπϖρϱσςτυφϕχψωΓΔΘΛΞΠΣΥΦΨΩℓ';
    for (const ch of letters) {
      const g = glyph(arimoItalic, ch, w);
      expect(M.ic[ch] ?? 0, ch).toBeCloseTo(Math.max(0, g.x1 - g.adv), 3);
    }
    const minus = glyph(arimo, '−', w);
    expect(M.axis).toBeCloseTo((minus.y0 + minus.y1) / 2, 3);
    const nm = glyph(noto, '−', w);
    expect(M.notoAxis).toBeCloseTo((nm.y0 + nm.y1) / 2, 3);
    expect(M.sb).toBeCloseTo(glyph(arimo, '=', w).x0, 3);
    for (const [ch, [l, r, y0, y1]] of Object.entries(M.noto)) {
      if (ch in NOTO_MATH) {
        // Noto Sans Math (one weight, its own advances)
        const f = notoMath[0];
        const gg = f.glyphForCodePoint(ch.codePointAt(0)!);
        const u = f.unitsPerEm;
        expect([l, r, y0, y1], ch).toEqual([gg.bbox.minX / u, (gg.advanceWidth - gg.bbox.maxX) / u, gg.bbox.minY / u, gg.bbox.maxY / u].map((v) => expect.closeTo(v, 3)));
        // and it is drawn from that file: in its unicode-range, not in Arimo's
        const cp = ch.codePointAt(0)!;
        const within = (list: string) => list.split(',').some((part) => {
          const m = /U\+([0-9A-F]+)(?:-([0-9A-F]+))?/i.exec(part)!;
          return cp >= parseInt(m[1], 16) && cp <= parseInt(m[2] ?? m[1], 16);
        });
        expect([within(MATH_SYMBOLS), within(ARIMO_SYMBOLS)], ch).toEqual([true, false]);
        expect(arimo.some((f2) => f2.hasGlyphForCodePoint(cp)), ch).toBe(false);
        continue;
      }
      const g = glyph(noto, ch, w);
      expect(g.adv, ch).toBe(1);
      expect([l, r, y0, y1], ch).toEqual([g.x0, g.adv - g.x1, g.y0, g.y1].map((v) => expect.closeTo(v, 3)));
      // and none of them is in the Arimo files (else they would come from there)
      expect([...arimo, ...arimoSymbols].some((f) => f.hasGlyphForCodePoint(ch.codePointAt(0)!)), ch).toBe(false);
    }
    // the large operators: Arimo's own (not Noto's), their ink read from the font
    for (const [ch, [y0, y1]] of Object.entries(M.ops)) {
      const g = glyph(arimoSymbols, ch, w);
      expect([y0, y1], ch).toEqual([g.y0, g.y1].map((v) => expect.closeTo(v, 3)));
      expect(M.noto[ch], ch).toBeUndefined();
    }
    // the fraction rule: the minus sign's thickness; the radical: Arimo's √ (bounding box, advance, stroke)
    expect(M.rule).toBeCloseTo(minus.y1 - minus.y0, 3);
    const r = glyph(arimoSymbols, '√', w);
    const xs = M.radical.pts.map((p) => p[0]);
    const ys = M.radical.pts.map((p) => p[1]);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), M.radical.advance]).toEqual([r.x0, r.x1, r.y0, r.y1, r.adv].map((v) => expect.closeTo(v, 3)));
    const [p1, p2, , , , , , , p9] = M.radical.pts;
    const slope = (p1[0] - p2[0]) / (p1[1] - p2[1]);
    expect(M.radical.bar).toBeCloseTo((p1[0] - p9[0]) * Math.cos(Math.atan(slope)), 3);
  });
  it.each([400, 700] as const)("weight %i: the radical's nine points are the glyph's outline", (w) => {
    const f = arimoSymbols[0].getVariation({ wght: w }) as unknown as { glyphForCodePoint(cp: number): { path: { commands: { command: string; args: number[] }[] } }; unitsPerEm: number };
    const cmds = f.glyphForCodePoint(0x221a).path.commands.filter((c) => c.command !== 'closePath');
    const pts = cmds.map((c) => [c.args[0] / f.unitsPerEm, c.args[1] / f.unitsPerEm]);
    expect(pts.length).toBe(9);
    expect(pts).toEqual(SANS_METRICS[w].radical.pts.map(([x, y]) => [expect.closeTo(x, 3), expect.closeTo(y, 3)]));
  });
  it("Arimo's word space and cap height", () => {
    expect(glyph(arimo, ' ', 400).adv).toBeCloseTo(ARIMO_SPACE, 9);
    expect(glyph(arimo, 'H', 400).y1).toBeCloseTo(0.688, 3);
    expect(glyph(arimo, '1', 400).y1).toBeCloseTo(0.688, 3);
    expect([SANS_SUP_RISE, SANS_SUB_DROP]).toEqual([0.36, 0.14]);
  });
  it('a Noto relation ends up with Arimo\'s bearings and centred on its axis', () => {
    const m = must('a\\propto b');
    const k = m.items.filter((i) => i.kind === 'kern').map((i) => (i as { em: number }).em);
    const [l, r, y0, y1] = SANS_METRICS[400].noto['∝'];
    // ic(a) = 0, thick space, then the bearing trimmed to Arimo's
    expect(k[0]).toBeCloseTo(5 * MU - (l - SANS_METRICS[400].sb), 12);
    expect(k[1]).toBeCloseTo(5 * MU - (r - SANS_METRICS[400].sb), 12);
    const rel = sansMathRuns(m).find((x) => x.text === '∝')!;
    expect(rel.rise + (y0 + y1) / 2).toBeCloseTo(SANS_METRICS[400].axis, 12);
  });
  it("Arimo's own relations and symbols are set as they are (no bearing kerns, on the baseline)", () => {
    for (const [tex, ch] of [['a\\le b', '≤'], ['a\\approx b', '≈'], ['a\\ne b', '≠'], ['\\partial x', '∂'], ['x\\to\\infty', '∞']]) {
      const m = must(tex);
      expect(sansMathRuns(m).find((x) => x.text.includes(ch))!.rise, tex).toBe(0);
      expect(SANS_METRICS[400].noto[ch], tex).toBeUndefined();
    }
    expect(must('a\\le b').items.filter((i) => i.kind === 'kern').map((i) => (i as { em: number }).em)).toEqual([5 * MU, 5 * MU]);
  });
});

describe('every glyph exists', () => {
  it('each character sansMath can draw shapes, upright and italic, at 400 and 700', async () => {
    await loadText('sans', SANS_MATH_CHARS.upright);
    await loadText('sans', SANS_MATH_CHARS.italic, true);
    for (const weight of [400, 700])
      for (const [text, italic] of [
        [SANS_MATH_CHARS.upright, false],
        [SANS_MATH_CHARS.italic, true],
      ] as const)
        for (const ch of text) expect(() => shapeText(ch, { family: 'sans', weight, size: 3, italic }), ch).not.toThrow();
  });

  it('every formula above typesets, loads, shapes and lays out', async () => {
    const all = [
      ...TYPESET, 'x_i^2', 'e^{-x^2}', 'a\\approx b \\le c \\ge d \\ne e \\equiv f \\propto g \\to h', '\\partial_t u = \\nabla^2 u', "f'(x) \\pm 0.5\\,\\mathrm{\\mu m}",
      '25^\\circ\\mathrm{C}', '\\Delta G \\ll \\infty', '\\ell \\cdots \\ldots', '\\mathbf{F} = m\\mathbf{a}', '\\text{温度 } T', 'x \\in X \\perp Y \\parallel Z', 'a \\leftarrow b \\leftrightarrow c',
      '\\ln x \\cdot \\exp y \\div 2 \\bullet 3', 'E_\\text{max}', '|H|',
      '\\sum_{i=1}^{n} x_i \\prod_k p_k \\int_0^1 f', 'a \\odot b \\oplus c \\otimes d \\wedge e \\vee f', 'A \\subset B \\supset C \\Rightarrow D \\Leftrightarrow E \\Leftarrow F',
      '\\forall x \\emptyset \\neg p \\dagger', '\\left\\| x \\right\\|_2 \\|y\\| \\lVert z \\rVert \\left[ a \\right] \\left. b \\right|', '\\boldsymbol{\\theta} \\bm{x}_t \\boldsymbol{\\Gamma 2}',
    ];
    const n = sansMathNeeds(all.map((t) => `$${t}$`));
    expect(n.fallback).toBe(false);
    await loadText('sans', n.upright);
    await loadText('sans', n.italic, true);
    const size = 2.5; // mm
    for (const weight of [400, 700])
      for (const t of all) {
        const m = must(t, weight);
        const { runs, width } = layoutSansMath(m, (r) => shapeText(r.text, { family: 'sans', weight: r.bold ? 700 : weight, size: size * r.scale, italic: r.italic }).width / size);
        expect(runs.length, t).toBeGreaterThan(0);
        expect(width, t).toBeGreaterThan(0);
        // a run starts after the one before; a Noto symbol may start before the pen (its wide bearing is
        // trimmed), but its ink then starts at Arimo's bearing
        for (const r of runs) {
          const noto = SANS_METRICS[400].noto[r.text];
          expect(r.x + (noto ? noto[0] * r.scale : 0), t).toBeGreaterThanOrEqual(-1e-9);
        }
      }
  });
});

describe('fractions, radicals and scripts on tall nuclei', () => {
  const size = 10; // mm
  const lay = async (t: string, weight = 400) => {
    const m = must(t, weight);
    const runs = sansMathRuns(m);
    await loadText('sans', runs.filter((r) => !r.italic).map((r) => r.text).join('') || 'x');
    await loadText('sans', runs.filter((r) => r.italic).map((r) => r.text).join('') || 'x', true);
    return layoutSansMath(m, (r) => {
      const sh = shapeText(r.text, { family: 'sans', weight: r.bold ? 700 : weight, size: size * r.scale, italic: r.italic });
      return { width: sh.width / size, top: -sh.inkTop / size, bottom: -sh.inkBottom / size };
    });
  };
  const ink = (r: { text: string; italic: boolean; scale: number }, weight = 400) => {
    const sh = shapeText(r.text, { family: 'sans', weight, size: size * r.scale, italic: r.italic });
    return { top: -sh.inkTop / size, bottom: -sh.inkBottom / size, width: sh.width / size };
  };

  it('\\frac{a}{b}: script size, rule on the axis with the minus sign\'s thickness, both one thickness clear, centred', async () => {
    const L = await lay('\\frac{a}{b}');
    const M = SANS_METRICS[400];
    expect(L.shapes.length).toBe(1);
    const ys = L.shapes[0].map((p) => p[1]);
    const xs = L.shapes[0].map((p) => p[0]);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(M.rule, 12);
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(M.axis, 12);
    const [a, b] = L.runs;
    expect([a.text, b.text, a.scale, b.scale]).toEqual(['a', 'b', 0.7, 0.7]);
    // the numerator: TeX's num2 above the axis unless that brings it within one thickness of the rule
    expect(a.rise).toBeCloseTo(Math.max(M.axis + SANS_FRAC.num, M.axis + 1.5 * M.rule - ink(a).bottom), 12);
    expect(a.rise + ink(a).bottom - (M.axis + M.rule / 2)).toBeGreaterThanOrEqual(M.rule - 1e-12);
    expect(M.axis - M.rule / 2 - (b.rise + ink(b).top)).toBeGreaterThanOrEqual(M.rule - 1e-12);
    // rule as wide as the wider of the two, null delimiter space on both sides, each centred
    const w = Math.max(ink(a).width, ink(b).width);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([SANS_FRAC.nullDelimiter, SANS_FRAC.nullDelimiter + w].map((v) => expect.closeTo(v, 12)));
    expect(L.width).toBeCloseTo(w + 2 * SANS_FRAC.nullDelimiter, 12);
    expect(a.x + ink(a).width / 2).toBeCloseTo(SANS_FRAC.nullDelimiter + w / 2, 12);
    expect(b.x + ink(b).width / 2).toBeCloseTo(SANS_FRAC.nullDelimiter + w / 2, 12);
  });

  it('\\sqrt{x} is Arimo\'s √ exactly, the vinculum on its top, the body right after its advance', async () => {
    for (const weight of [400, 700] as const) {
      const L = await lay('\\sqrt{x}', weight);
      const R = SANS_METRICS[weight].radical;
      expect(L.shapes[0]).toEqual(R.pts.map(([x, y]) => [expect.closeTo(x, 12), expect.closeTo(y, 12)]));
      const bar = L.shapes[1];
      expect(Math.max(...bar.map((p) => p[1]))).toBeCloseTo(R.pts[0][1], 12);
      expect(Math.max(...bar.map((p) => p[1])) - Math.min(...bar.map((p) => p[1]))).toBeCloseTo(R.bar, 12);
      expect(L.runs[0].x).toBeCloseTo(R.advance, 12);
      expect(Math.max(...bar.map((p) => p[0]))).toBeCloseTo(L.width, 12);
      expect(Math.min(...bar.map((p) => p[0]))).toBeCloseTo(R.pts[8][0], 12);
    }
  });

  it('a taller or deeper body lengthens the long stroke (same slopes) and keeps the vinculum 1.25 thicknesses clear', async () => {
    const R = SANS_METRICS[400].radical;
    const L = await lay('\\sqrt{x^2+y^2}');
    const body = L.runs.map((r) => ({ top: r.rise + ink(r).top, bottom: r.rise + ink(r).bottom }));
    const top = Math.max(...body.map((b) => b.top));
    const bottom = Math.min(...body.map((b) => b.bottom));
    const rad = L.shapes[0];
    const radTop = Math.max(...rad.map((p) => p[1]));
    expect(radTop).toBeCloseTo(Math.max(R.pts[0][1], top + 2.25 * R.bar), 12);
    expect(radTop - Math.min(...rad.map((p) => p[1]))).toBeCloseTo(Math.max(R.pts[0][1] - R.pts[1][1], top - bottom + 2.25 * R.bar), 12);
    const slope = (p: number[], q: number[]) => (p[0] - q[0]) / (p[1] - q[1]);
    expect(slope(rad[0], rad[1])).toBeCloseTo(slope(R.pts[0], R.pts[1]), 12);
    expect(slope(rad[8], rad[7])).toBeCloseTo(slope(R.pts[8], R.pts[7]), 12);
    expect(radTop - top).toBeGreaterThanOrEqual(2.25 * R.bar - 1e-12);
  });

  it('Rule 18a: a superscript on a group with a superscript of its own goes up with its ink', async () => {
    const plain = (await lay('x^3')).runs.find((r) => r.text === '3')!;
    const L = await lay('{x^2}^3');
    const two = L.runs.find((r) => r.text === '2')!;
    const three = L.runs.find((r) => r.text === '3')!;
    expect(plain.rise).toBeCloseTo(SANS_SUP_RISE, 12);
    expect(three.rise).toBeCloseTo(two.rise + ink(two).top - SANS_SUP_DROP * 0.7, 12);
    expect(three.rise).toBeGreaterThan(plain.rise);
    // a character nucleus keeps the fixed raise (TeX: u = 0 for a character)
    expect((await lay('\\frac{a}{b}^2')).runs.find((r) => r.text === '2')!.rise).toBeGreaterThan(SANS_SUP_RISE);
  });

  it('fractions and radicals in figure labels: T = 2π√(m/k) needs no MathJax', () => {
    expect(sansMathNeeds(['$T = 2\\pi\\sqrt{m/k}$', '$\\frac{1}{2}mv^2$']).fallback).toBe(false);
  });
});

describe('asterisk superscripts and accents in the text font', () => {
  const size = 10;
  const lay = async (t: string) => {
    const m = must(t);
    const runs = sansMathRuns(m);
    await loadText('sans', runs.filter((r) => !r.italic).map((r) => r.text).join('') || 'x');
    await loadText('sans', runs.filter((r) => r.italic).map((r) => r.text).join('') || 'x', true);
    return layoutSansMath(m, (r) => {
      const sh = shapeText(r.text, { family: 'sans', weight: r.bold ? 700 : 400, size: size * r.scale, italic: r.italic });
      return { width: sh.width / size, top: -sh.inkTop / size, bottom: -sh.inkBottom / size };
    });
  };
  it('the constants are the fonts’: x-height, and each accent’s ink middle', () => {
    expect(ARIMO_X).toBeCloseTo(glyph(arimo, 'x', 400).y1, 4);
    for (const { mark, centre, bottom } of Object.values(SANS_ACCENTS)) {
      const g = glyph(arimo, mark, 400);
      expect(centre, mark).toBeCloseTo((g.x0 + g.x1) / 2, 4);
      expect(bottom, mark).toBeCloseTo(g.y0, 4);
    }
  });
  it('k^*, k^{*}, k^\\ast: the text font’s raised asterisk at text size, upright, not a superscript', async () => {
    for (const t of ['k^*', 'k^{*}', 'k^\\ast', 'k^{\\ast}']) {
      const runs = sansMathRuns(must(t));
      expect(runs.map((r) => [r.text, r.italic, r.scale, r.rise])).toEqual([['k', true, 1, 0], ['*', false, 1, 0]]);
    }
    // k^*/k_\mathrm{F}: the whole formula in the text font
    expect(sansMath('k^*/k_\\mathrm{F}')).not.toBeNull();
    // a*b: a bare * is TeX's binary ∗ (Noto Sans Math), set as an operator
    expect(sansMathRuns(must('a*b')).map((r) => r.text)).toEqual(['a', '∗', 'b']);
  });
  it('\\tilde{R}: ˜ over R, raised by R’s height above x-height, centred on R leaning with the italic', async () => {
    const L = await lay('\\tilde{R}');
    const [r, t] = L.runs;
    expect([r.text, t.text]).toEqual(['R', '˜']);
    const R = glyph(arimoItalic, 'R', 400);
    const T = glyph(arimo, '˜', 400);
    // raised by cap height − x-height
    expect(t.rise).toBeCloseTo(R.y1 - ARIMO_X, 3);
    // its ink middle over R's advance middle, moved right by tan 12° × (the mark's bottom − half R's height)
    const markBottom = t.rise + T.y0;
    const want = R.adv / 2 + Math.tan((12 * Math.PI) / 180) * (markBottom - R.y1 / 2);
    expect(t.x + (T.x0 + T.x1) / 2).toBeCloseTo(want, 3);
    // the accent does not widen the formula
    expect(L.width).toBeCloseTo(R.adv, 3);
  });
  it('\\hat{x} on an x-height letter is not raised; \\bar{\\mathrm{v}} upright is not skewed; scripts still work', async () => {
    const H = await lay('\\hat{x}');
    // x is x-height tall: no raise (to the 4 decimals of the x-height constant)
    expect(H.runs[1].rise).toBeCloseTo(0, 4);
    const B = await lay('\\bar{\\mathrm{v}}');
    const v = glyph(arimo, 'v', 400);
    const bar = glyph(arimo, '¯', 400);
    expect(B.runs[1].x + (bar.x0 + bar.x1) / 2).toBeCloseTo(v.adv / 2, 3);
    expect(sansMath('\\tilde{R}_{1/2}')).not.toBeNull();
    expect(sansMath('r_\\mathrm{birth}/\\tilde{R}_{1/2}')).not.toBeNull();
  });
});

describe('large operators, \left … \right, \boldsymbol and the symbols from Noto Sans SC', () => {
  const kerns = (t: string) => must(t).items.filter((i) => i.kind === 'kern').map((i) => +(i as { em: number }).em.toFixed(9));
  it.each([400, 700] as const)('weight %i: ∑ ∏ ∫ are Arimo\'s, centred on the axis (TeX Rule 13)', (w) => {
    const M = SANS_METRICS[w];
    for (const [tex, ch] of [['\\sum x', '∑'], ['\\prod x', '∏'], ['\\int x', '∫']]) {
      const r = sansMathRuns(must(tex, w)).find((x) => x.text === ch)!;
      const [y0, y1] = M.ops[ch];
      expect(r.rise + (y0 + y1) / 2, tex).toBeCloseTo(M.axis, 12);
      expect([r.italic, r.bold], tex).toEqual([false, false]);
    }
  });
  it('an operator is an Op atom: thin space before an ordinary, none before an opening bracket', () => {
    expect(kerns('\\sum 1')).toEqual([+(3 * MU).toFixed(9)]);
    expect(kerns('a\\sum 1')).toEqual([+(3 * MU).toFixed(9), +(3 * MU).toFixed(9)]);
    expect(kerns('\\sum (1)')).toEqual([]);
  });
  it('its limits in a text-style formula are scripts set by the ink of the shifted operator (Rule 18a)', () => {
    const m = must('\\sum_{i=1}^{n} x');
    expect(m.items[0].kind).toBe('group');
    const sc = m.items.find((i) => i.kind === 'scripts') as Extract<SansItem, { kind: 'scripts' }>;
    expect(sc.tall).toBeDefined();
  });
  it('\\left( x \\right) is an inner atom of the text font\'s own brackets: as (x), and a thin space after f', () => {
    close(view(must('\\left( x \\right)').items), view(must('(x)').items));
    close(view(must('\\left. x \\right|').items), view(must('x|').items));
    const plain = kerns('f(x)').reduce((a, b) => a + b, 0);
    const left = kerns('f\\left(x\\right)').reduce((a, b) => a + b, 0);
    expect(left - plain).toBeCloseTo(3 * MU, 9);
    expect(sansMathRuns(must('\\left\\| x \\right\\|')).filter((r) => r.text === '‖').length).toBe(2);
  });
  it('\\boldsymbol and \\bm: bold, letters italic as without them, upper-case Greek and digits upright', () => {
    const runs = sansMathRuns(must('\\boldsymbol{\\theta x \\Gamma 2}'));
    expect(runs.map((r) => [r.text, r.italic, r.bold])).toEqual([['θx', true, true], ['Γ2', false, true]]);
    close(view(must('\\bm{x}').items), view(must('\\boldsymbol{x}').items));
    // a bold italic letter's italic correction is the bold instance's (here at the end of the group)
    expect(kerns('\\boldsymbol{f}')).toEqual([+SANS_METRICS[700].ic.f.toFixed(9)]);
    expect(kerns('f')).toEqual([+SANS_METRICS[400].ic.f.toFixed(9)]);
  });
  it('a Noto operator gets Arimo\'s bearings and sits on the axis; ∀ and ∅ on the baseline', () => {
    const M = SANS_METRICS[400];
    const [l, r, y0, y1] = M.noto['⊕'];
    expect(kerns('a\\oplus b')).toEqual([4 * MU - (l - M.sb), 4 * MU - (r - M.sb)].map((v) => +v.toFixed(9)));
    expect(sansMathRuns(must('a\\oplus b')).find((x) => x.text === '⊕')!.rise + (y0 + y1) / 2).toBeCloseTo(M.axis, 12);
    expect(sansMathRuns(must('\\forall x')).find((x) => x.text === '∀')!.rise).toBe(0);
    expect(sansMathRuns(must('\\emptyset')).find((x) => x.text === '∅')!.rise).toBe(0);
  });
});

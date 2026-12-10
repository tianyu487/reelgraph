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
  SANS_MATH_CHARS,
  SANS_METRICS,
  SANS_SCRIPT_SPACE,
  SANS_SUB_DROP,
  SANS_SUBSUP_DROP,
  SANS_SUP_RISE,
  formulasOf,
  layoutSansMath,
  sansMath,
  sansMathNeeds,
  sansMathRuns,
  type SansItem,
  type SansMath,
} from '../src/core/diagram/sansmath';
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
        : { sub: it.sub && view(it.sub), sup: it.sup && view(it.sup), shift: it.supShift },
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
];
const FALLBACK = ['T = 2\\pi\\sqrt{m/k}', '2\\pi\\sqrt{L/g}'];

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
    '\\frac{a}{b}', '\\sqrt{x}', '\\sum_i x_i', '\\int f', '\\left(x\\right)', '\\begin{pmatrix}a\\end{pmatrix}', '\\hat{x}', '\\vec v', '\\bar x',
    'x^{a^{b^c}}', 'x^2^3', 'x_1_2', '\\mp', '\\sim', '\\simeq', '\\hbar', '\\circ', '\\langle x\\rangle', 'a*b', '{x', 'x}', 'x^', '50%', 'a&b',
    '\\mathcal{L}', '\\mathbb{R}', '\\boldsymbol{x}', '\\displaystyle x', '中', '\\text{a$b}', '\\\\',
  ])('%s', (t) => expect(sansMath(t)).toBeNull());
  it('an empty formula draws nothing', () => expect(must('').items).toEqual([]));
});

describe('needs', () => {
  it('splits formulas like build.ts and lists the upright and italic characters', () => {
    expect(formulasOf('a $x$ b \\$5 $y_1$')).toEqual(['x', 'y_1']);
    const n = sansMathNeeds(['$V_\\mathrm{OC}$ × FF (V)', '$\\chi^2/\\nu$ = 1', '2$\\pi\\sqrt{x}$']);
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
      const g = glyph(noto, ch, w);
      expect(g.adv, ch).toBe(1);
      expect([l, r, y0, y1], ch).toEqual([g.x0, g.adv - g.x1, g.y0, g.y1].map((v) => expect.closeTo(v, 3)));
      // and none of them is in the Arimo files (else they would come from there)
      expect(arimo.some((f) => f.hasGlyphForCodePoint(ch.codePointAt(0)!)), ch).toBe(false);
    }
  });
  it("Arimo's word space and cap height", () => {
    expect(glyph(arimo, ' ', 400).adv).toBeCloseTo(ARIMO_SPACE, 9);
    expect(glyph(arimo, 'H', 400).y1).toBeCloseTo(0.688, 3);
    expect(glyph(arimo, '1', 400).y1).toBeCloseTo(0.688, 3);
    expect([SANS_SUP_RISE, SANS_SUB_DROP]).toEqual([0.36, 0.14]);
  });
  it('a Noto relation ends up with Arimo\'s bearings and centred on its axis', () => {
    const m = must('a\\approx b');
    const k = m.items.filter((i) => i.kind === 'kern').map((i) => (i as { em: number }).em);
    const [l, r, y0, y1] = SANS_METRICS[400].noto['≈'];
    // ic(a) = 0, thick space, then the bearing trimmed to Arimo's
    expect(k[0]).toBeCloseTo(5 * MU - (l - SANS_METRICS[400].sb), 12);
    expect(k[1]).toBeCloseTo(5 * MU - (r - SANS_METRICS[400].sb), 12);
    const rel = sansMathRuns(m).find((x) => x.text === '≈')!;
    expect(rel.rise + (y0 + y1) / 2).toBeCloseTo(SANS_METRICS[400].axis, 12);
    const le = sansMathRuns(must('a\\le b')).find((x) => x.text === '≤')!;
    expect(le.rise).toBeCloseTo(SANS_METRICS[400].axis - SANS_METRICS[400].notoAxis, 12);
    expect(sansMathRuns(must('\\partial x')).find((x) => x.text === '∂')!.rise).toBe(0);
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

/**
 * TeX → SVG paths with MathJax 4, loaded only when a diagram has a formula.
 *
 * Output is glyph outlines (fontCache 'none'), so a formula looks the same in
 * the editor, in an SVG file and in a PDF, with no font installed anywhere.
 * Inline line breaking is off: a formula is one piece.
 */

export interface MathBox {
  /** SVG markup of the formula's content, in MathJax units (1000 = 1 em), baseline at y = 0, y down. */
  body: string;
  width: number;
  /** Above the baseline. */
  ascent: number;
  /** Below the baseline. */
  descent: number;
}

export class TexError extends Error {}

type Converter = (tex: string, display: boolean) => MathBox;
let converter: Converter | null = null;
let loading: Promise<void> | null = null;
let retries: (<T>(code: () => T) => Promise<T>) | null = null;
const cache = new Map<string, MathBox>();

export const mathReady = () => converter !== null;

/**
 * Glyph ranges of the font that MathJax loads only when a formula uses them. These nine are the ones formulas
 * reach (\mathcal, \mathbb, \mathfrak, \mathscr, \mathtt, \mathsf, ≜ and other relations, long and wavy arrows,
 * ✓ □ ■): about 1.1 MB. Written as literal imports so the bundler makes them chunks in the editor and resolves
 * them under Node. The font's other ranges are scripts (Greek, Cyrillic, Hebrew …: another 9 MB) and are left
 * out; a formula that needs one is an error that says so.
 */
const DYNAMIC: Record<string, () => Promise<unknown>> = {
  'calligraphic': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/calligraphic.js'),
  'double-struck': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/double-struck.js'),
  'fraktur': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/fraktur.js'),
  'script': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/script.js'),
  'monospace': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/monospace.js'),
  'sans-serif': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/sans-serif.js'),
  'math': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/math.js'),
  'arrows': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/arrows.js'),
  'shapes': () => import('@mathjax/mathjax-newcm-font/js/svg/dynamic/shapes.js'),
};
/** Ranges a formula asked for that are not bundled. */
const unavailable = new Set<string>();

function loadDynamic(name: string): Promise<unknown> {
  const file = /\/dynamic\/([\w-]+)\.js$/.exec(name)?.[1] ?? name;
  const load = DYNAMIC[file];
  if (load) return load();
  // resolved without defining the glyphs: MathJax then marks the range as failed (no retry, no console
  // warning) and typeset reports which range the formula needed
  unavailable.add(file);
  return Promise.resolve();
}

export function loadMath(): Promise<void> {
  loading ??= (async () => {
    const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, , , , , , { MathJaxNewcmFont }, { handleRetriesFor }] = await Promise.all([
      import('@mathjax/src/js/mathjax.js'),
      import('@mathjax/src/js/input/tex.js'),
      import('@mathjax/src/js/output/svg.js'),
      import('@mathjax/src/js/adaptors/liteAdaptor.js'),
      import('@mathjax/src/js/handlers/html.js'),
      import('@mathjax/src/js/input/tex/base/BaseConfiguration.js'),
      import('@mathjax/src/js/input/tex/ams/AmsConfiguration.js'),
      import('@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'),
      import('@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js'),
      import('@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js'),
      import('@mathjax/mathjax-newcm-font/js/svg.js'),
      import('@mathjax/src/js/util/Retries.js'),
    ]);
    mathjax.asyncLoad = loadDynamic;
    retries = handleRetriesFor;
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({
      packages: ['base', 'ams', 'boldsymbol', 'newcommand', 'configmacros'],
      // \bm (the bm package) is \boldsymbol, as the text-font typesetting reads it
      macros: { bm: ['\\boldsymbol{#1}', 1] },
      // report mistakes instead of drawing them in red
      formatError: (_jax: unknown, err: { message: string }) => {
        throw new TexError(err.message);
      },
    });
    const svg = new SVG({ fontCache: 'none', fontData: MathJaxNewcmFont, linebreaks: { inline: false } });
    const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
    converter = (src, display) => {
      const node = doc.convert(src, { display, em: 16, ex: 8, containerWidth: 100000 });
      const html: string = adaptor.innerHTML(node);
      const m = /^<svg[^>]*viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"[^>]*>([\s\S]*)<\/svg>$/.exec(html.trim());
      if (!m) throw new TexError('公式排版失败');
      const body = m[5];
      if (/<text[\s>]/.test(body)) throw new TexError('公式里只能写数学内容；中文等文字请写在 $…$ 外面');
      if (/data-mjx-error|<g[^>]*merror/.test(body)) throw new TexError('公式有错误');
      const minY = Number(m[2]);
      const h = Number(m[4]);
      // strip MathJax's accessibility attributes; the SVG export has its own description
      return { body: body.replace(/ (data-[\w-]+|role|focusable|aria-hidden)="[^"]*"/g, ''), width: Number(m[3]), ascent: -minY, descent: h + minY };
    };
  })();
  return loading;
}

/** A typeset formula. Throws TexError when MathJax is not loaded yet or the TeX is wrong. */
export function typeset(tex: string, display = false): MathBox {
  const key = `${display ? 'D' : 'I'}${tex}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (!converter) throw new TexError('公式引擎还没有加载');
  let box: MathBox;
  try {
    box = converter(tex, display);
  } catch (err) {
    // a glyph range the formula needs is not loaded yet (prepareFormulas loads them before drawing)
    const retry = (err as { retry?: unknown }).retry;
    if (retry instanceof Promise) {
      retry.catch(() => {}); // a range that failed to load: reported here, not as an unhandled rejection
      throw new TexError(
        unavailable.size
          ? `公式 ${tex} 用到的字符不在内置的公式字体里（${[...unavailable].join('、')}）：换一个写法，或把这些字写在 $…$ 外面`
          : `公式 ${tex} 用到的字体还没有加载`,
      );
    }
    throw err;
  }
  cache.set(key, box);
  return box;
}

/**
 * Typesets these formulas once, waiting for the glyph ranges MathJax loads on demand (\mathcal, \mathbb,
 * \mathtt …), so that `typeset` finds them in the cache while a diagram is drawn. Wrong TeX is left for the
 * drawing to report.
 */
export async function prepareFormulas(texs: string[]): Promise<void> {
  await loadMath();
  for (const tex of new Set(texs)) {
    if (cache.has(`I${tex}`)) continue;
    try {
      const box = await retries!(() => converter!(tex, false));
      cache.set(`I${tex}`, box);
    } catch {
      // reported where the formula is drawn
    }
  }
}

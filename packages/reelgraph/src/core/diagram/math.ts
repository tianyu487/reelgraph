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
const cache = new Map<string, MathBox>();

export const mathReady = () => converter !== null;

export function loadMath(): Promise<void> {
  loading ??= (async () => {
    const [{ mathjax }, { TeX }, { SVG }, { liteAdaptor }, { RegisterHTMLHandler }, , , { MathJaxNewcmFont }] = await Promise.all([
      import('@mathjax/src/js/mathjax.js'),
      import('@mathjax/src/js/input/tex.js'),
      import('@mathjax/src/js/output/svg.js'),
      import('@mathjax/src/js/adaptors/liteAdaptor.js'),
      import('@mathjax/src/js/handlers/html.js'),
      import('@mathjax/src/js/input/tex/base/BaseConfiguration.js'),
      import('@mathjax/src/js/input/tex/ams/AmsConfiguration.js'),
      import('@mathjax/mathjax-newcm-font/js/svg.js'),
    ]);
    const adaptor = liteAdaptor();
    RegisterHTMLHandler(adaptor);
    const tex = new TeX({
      packages: ['base', 'ams'],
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
  const box = converter(tex, display);
  cache.set(key, box);
  return box;
}

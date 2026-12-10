/**
 * A scene as a standalone SVG file: sized in mm, everything as paths
 * (text and formulas included), so it needs no fonts to look right.
 */
import type { Item, Scene } from './build';
import { n } from './svgpath';
import { gradientDefs, type SceneGradient } from './gradient';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type TextMode = 'outline' | 'font';

/** The font family a text item is written in, in 'font' mode. Defaults to the bundled family. */
export type FontName = (family: string, weight: number, italic?: boolean) => string;

/**
 * A raster image as SVG: a nested viewport in image-pixel coordinates (it clips to the box), with the
 * pixels placed at their integer position. Browsers, resvg and Chrome's PDF all draw it the same way.
 */
export function imageSvg(im: NonNullable<Item['image']>, opacity?: number): string {
  const [bx, by, bw, bh] = im.box;
  const [vx, vy, vw, vh] = im.view;
  const [ax, ay, aw, ah] = im.at;
  return (
    `<svg x="${n(bx)}" y="${n(by)}" width="${n(bw)}" height="${n(bh)}" viewBox="${vx} ${vy} ${vw} ${vh}" preserveAspectRatio="none" overflow="hidden"${opacity !== undefined && opacity < 1 ? ` opacity="${n(opacity)}"` : ''}>` +
    `<image x="${ax}" y="${ay}" width="${aw}" height="${ah}" preserveAspectRatio="none"${im.pixelated ? ' style="image-rendering:pixelated" image-rendering="optimizeSpeed"' : ''} href="${im.href}"/></svg>`
  );
}

export function itemToSvg(i: Item, textMode: TextMode = 'outline', fontName?: FontName): string {
  if (i.image) return imageSvg(i.image, i.opacity);
  // an icon carries its own paint: nothing of the item's may be inherited by it
  if (i.icon) return i.body ?? '';
  const attrs = [
    i.transform ? `transform="${i.transform}"` : '',
    i.stroke && i.stroke !== 'none' ? `stroke="${esc(i.stroke)}" stroke-width="${n(i.width ?? 0)}" stroke-linecap="round" stroke-linejoin="round"` : '',
    `fill="${esc(i.fill ?? 'none')}"`,
    i.dash ? `stroke-dasharray="${i.dash}"` : '',
    i.fillRule ? `fill-rule="${i.fillRule}"` : '',
    i.opacity !== undefined && i.opacity < 1 ? `opacity="${n(i.opacity)}"` : '',
    i.color ? `color="${esc(i.color)}"` : '',
  ]
    .filter(Boolean)
    .join(' ');
  if (i.body !== undefined) return `<g ${attrs}>${i.body}</g>`;
  if (textMode === 'font' && i.text) {
    // real text, each character at the position the outline has; the fonts are embedded by the PDF export
    const t = i.text;
    // every character has its own x, so spaces are simply left out (no font needed for them)
    const keep = [...t.content].map((ch, k) => [ch, t.xs[k]] as const).filter(([ch]) => !/\s/u.test(ch));
    return `<text ${attrs} x="${keep.map(([, x]) => n(x)).join(' ')}" y="0" font-family="'${esc(fontName ? fontName(t.family, t.weight, !!t.italic) : t.family)}'" font-size="${n(t.size)}" font-weight="${t.weight}"${t.italic ? ' font-style="italic"' : ''} xml:space="preserve">${esc(keep.map(([ch]) => ch).join(''))}</text>`;
  }
  return `<path d="${i.d ?? ''}" ${attrs}/>`;
}

export function sceneToSvg(
  scene: Scene,
  options: { title?: string; desc?: string; includeAux?: boolean; text?: TextMode; head?: string; fontName?: FontName } = {},
): string {
  const shown = scene.items.filter((i) => options.includeAux || !i.aux);
  // linear gradients (schematic fills, gradient.ts): one definition per id, page coordinates as they are
  const defs = gradientDefs(shown as (Item & { gradient?: SceneGradient })[]);
  const body = shown
    .map((i) => itemToSvg(i, options.text, options.fontName))
    .join('\n  ');
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(scene.width)}mm" height="${n(scene.height)}mm" viewBox="0 0 ${n(scene.width)} ${n(scene.height)}">`,
    options.title ? `  <title>${esc(options.title)}</title>` : '',
    options.desc ? `  <desc>${esc(options.desc)}</desc>` : '',
    options.head ?? '',
    defs ? `  ${defs}` : '',
    `  ${body}`,
    '</svg>',
    '',
  ]
    .filter(Boolean)
    .join('\n');
}

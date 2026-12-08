/**
 * Vector icons (Bioicons and the like) made safe and self-contained for a figure.
 *
 * The icon is parsed and written out again from a whitelist: shapes, groups, clip paths, masks, gradients
 * and `use`. Stylesheets are resolved into attributes (they would otherwise leak into the whole figure),
 * ids are renamed so two icons cannot clash, and every reference must point inside the icon. Anything
 * that cannot be kept exactly as it looks — text (its font would be substituted), embedded bitmaps,
 * filters, patterns, markers, scripts, outside links — is an error naming the element, never dropped
 * silently: the icon must print the way its author drew it.
 */
import { DOMParser } from '@xmldom/xmldom';

export class IconError extends Error {}

/** Placeholder ids carry this prefix; the drawing replaces it with one unique to the object. */
export const ICON_ID = '\u0001';

export interface CleanIcon {
  /** The icon's content in its own user units (inside `viewBox`), ids prefixed with ICON_ID. */
  markup: string;
  viewBox: [number, number, number, number];
  /** The part shown, when cropped (`crop` of the icon); else the viewBox. */
  view?: [number, number, number, number];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/** Elements written out, with the attributes (besides presentation ones) each may carry. */
const ELEMENTS: Record<string, string[]> = {
  g: [],
  a: [],
  path: ['d', 'pathLength'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
  defs: [],
  clipPath: ['clipPathUnits'],
  mask: ['x', 'y', 'width', 'height', 'maskUnits', 'maskContentUnits'],
  linearGradient: ['x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'href'],
  radialGradient: ['cx', 'cy', 'r', 'fx', 'fy', 'fr', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'href'],
  stop: ['offset'],
  use: ['x', 'y', 'width', 'height', 'href'],
  symbol: ['viewBox', 'preserveAspectRatio', 'x', 'y', 'width', 'height'],
};

/**
 * Elements left out: editor metadata and descriptions, and elements browsers do not draw at all (flowRoot
 * is Inkscape's SVG 1.2 flowed text, color-profile only names an ICC profile).
 */
const METADATA = new Set(['metadata', 'title', 'desc', 'color-profile', 'flowRoot']);

/** Elements that cannot be kept exactly: the reason, in the error. */
const REFUSED: Record<string, string> = {
  text: '含文字（文字的字体在别的机器上会被替换）：在 Inkscape 或 Illustrator 里把文字转成路径，或换一个图标',
  tspan: '含文字（文字的字体在别的机器上会被替换）：在 Inkscape 或 Illustrator 里把文字转成路径，或换一个图标',
  textPath: '含文字（文字的字体在别的机器上会被替换）：在 Inkscape 或 Illustrator 里把文字转成路径，或换一个图标',
  image: '嵌有位图（打印分辨率无从保证）：换一个纯矢量的图标',
  filter: '用了滤镜（模糊、阴影等在不同渲染器里结果不同）：换一个图标',
  pattern: '用了图案填充：换一个图标',
  marker: '用了线端标记（marker）：换一个图标',
  script: '含脚本',
  foreignObject: '含 foreignObject（嵌入的 HTML）',
  svg: '含嵌套的 svg',
  switch: '含无法确定分支的 switch',
  animate: '含动画',
  animateTransform: '含动画',
  animateMotion: '含动画',
  set: '含动画',
};

/** Presentation properties kept (as attributes or from style sheets). */
const PROPS = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'clip-path',
  'clip-rule',
  'mask',
  'display',
  'visibility',
  'stop-color',
  'stop-opacity',
  'color',
  'mix-blend-mode',
  'isolation',
  'paint-order',
  'vector-effect',
  'shape-rendering',
]);

/** Properties that would change the picture but are not supported: refused unless 'none'. */
const PROPS_REFUSED = new Set(['filter', 'marker', 'marker-start', 'marker-mid', 'marker-end']);

const GENERIC = ['id', 'transform'];

const num = (s: string) => {
  const v = Number(s);
  if (!Number.isFinite(v)) throw new IconError(`不是数：${s}`);
  return v;
};

/** A CSS rule: compound simple selectors and declarations. */
interface Rule {
  selector: { tag?: string; id?: string; classes: string[] };
  specificity: number;
  order: number;
  decls: [string, string, boolean][];
}

function parseDecls(text: string): [string, string, boolean][] {
  const out: [string, string, boolean][] = [];
  for (const part of text.split(';')) {
    const k = part.indexOf(':');
    if (k < 0) {
      if (part.trim()) throw new IconError(`样式写法看不懂：${part.trim()}`);
      continue;
    }
    const name = part.slice(0, k).trim().toLowerCase();
    let value = part.slice(k + 1).trim();
    const important = /!\s*important\s*$/i.test(value);
    if (important) value = value.replace(/!\s*important\s*$/i, '').trim();
    out.push([name, value, important]);
  }
  return out;
}

function parseCss(css: string, rules: Rule[]) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // @font-face and @import only matter for text, which icons may not have; other at-rules change the picture
  css = css.replace(/@(font-face)\s*\{[^}]*\}/gi, '').replace(/@import[^;]*;/gi, '');
  if (/@/.test(css)) throw new IconError(`样式表里有不支持的 @ 规则：${/@[\w-]+/.exec(css)![0]}`);
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  let rest = css;
  while ((m = re.exec(css))) {
    rest = rest.replace(m[0], '');
    const decls = parseDecls(m[2]);
    for (const raw of m[1].split(',')) {
      const sel = raw.trim();
      const mm = /^([a-zA-Z][\w-]*|\*)?((?:[.#][\w-]+)*)$/.exec(sel);
      if (!mm || !sel) throw new IconError(`样式表的选择器 ${sel} 不支持（只认 .类名、标签名、#id 及其组合）`);
      const tag = mm[1] && mm[1] !== '*' ? mm[1] : undefined;
      const parts = mm[2].match(/[.#][\w-]+/g) ?? [];
      const ids = parts.filter((p) => p[0] === '#').map((p) => p.slice(1));
      if (ids.length > 1) throw new IconError(`样式表的选择器 ${sel} 不支持`);
      const classes = parts.filter((p) => p[0] === '.').map((p) => p.slice(1));
      rules.push({ selector: { tag, id: ids[0], classes }, specificity: ids.length * 10000 + classes.length * 100 + (tag ? 1 : 0), order: rules.length, decls });
    }
  }
  if (rest.trim()) throw new IconError(`样式表写法看不懂：${rest.trim().slice(0, 60)}`);
}

/**
 * Illustrator writes its namespaces as internal entities (`<!ENTITY ns_ai "http://…">`). Those — plain text,
 * no references inside, no external or parameter entities — are substituted and the DOCTYPE removed;
 * anything else in a DOCTYPE is refused.
 */
function expandEntities(raw: string): string {
  const m = /<!DOCTYPE[^[>]*(\[([\s\S]*?)\])?\s*>/i.exec(raw);
  if (!m) return raw;
  const values = new Map<string, string>();
  const subset = (m[2] ?? '').replace(/<!--[\s\S]*?-->/g, '');
  const rest = subset.replace(/<!ENTITY\s+([A-Za-z_][\w.-]*)\s+"([^"&<%]*)"\s*>/g, (_w, name: string, value: string) => {
    values.set(name, value);
    return '';
  });
  if (rest.trim()) throw new IconError(`图标文件的 DOCTYPE 里有不接受的声明：${rest.trim().slice(0, 60)}`);
  const body = raw.slice(0, m.index) + raw.slice(m.index + m[0].length);
  return body.replace(/&([A-Za-z_][\w.-]*);/g, (w, name: string) => {
    const v = values.get(name);
    return v === undefined ? w : v;
  });
}

const local = (el: Element) => el.localName ?? el.nodeName;

/**
 * Parse an SVG icon and write it out from the whitelist. Throws IconError (in Chinese) for anything that
 * would not look the same.
 */
export function sanitizeIcon(raw: string): CleanIcon {
  if (typeof raw !== 'string' || !raw.trim()) throw new IconError('图标文件是空的');
  raw = expandEntities(raw);
  let doc: Document;
  try {
    doc = new DOMParser({
      onError: (level: string, msg: string) => {
        if (level !== 'warning') throw new IconError(`不是合法的 SVG：${msg}`);
      },
    }).parseFromString(raw, 'image/svg+xml') as unknown as Document;
  } catch (e) {
    throw e instanceof IconError ? e : new IconError(`不是合法的 SVG：${e instanceof Error ? e.message : e}`);
  }
  const root = doc.documentElement;
  if (!root || local(root) !== 'svg') throw new IconError('最外层不是 <svg>');
  if (root.namespaceURI && root.namespaceURI !== SVG_NS) throw new IconError('最外层不是 SVG 命名空间的 <svg>');

  // the coordinate box: viewBox, else width × height in user units
  let viewBox: [number, number, number, number];
  const vb = root.getAttribute('viewBox');
  if (vb) {
    const p = vb.trim().split(/[\s,]+/).map(num);
    if (p.length !== 4) throw new IconError(`viewBox 应是四个数：${vb}`);
    viewBox = p as [number, number, number, number];
  } else {
    const dim = (a: string) => {
      const s = root.getAttribute(a);
      const m = s && /^\s*([\d.eE+-]+)\s*(px)?\s*$/.exec(s);
      if (!m) throw new IconError('没有 viewBox，width/height 也不是不带单位的数，图标的大小无法确定');
      return num(m[1]);
    };
    viewBox = [0, 0, dim('width'), dim('height')];
  }
  if (!(viewBox[2] > 0 && viewBox[3] > 0)) throw new IconError(`viewBox 的宽高应为正：${viewBox.join(' ')}`);

  // style sheets anywhere in the file apply to the whole file
  const rules: Rule[] = [];
  const styles = doc.getElementsByTagNameNS(SVG_NS, 'style');
  const plain = doc.getElementsByTagName('style');
  const seen = new Set<unknown>();
  for (const list of [styles, plain])
    for (let k = 0; k < list.length; k++) {
      const s = list[k];
      if (seen.has(s)) continue;
      seen.add(s);
      const type = s.getAttribute('type');
      if (type && type !== 'text/css') throw new IconError(`样式表类型 ${type} 不支持`);
      parseCss(s.textContent ?? '', rules);
    }
  rules.sort((a, b) => a.specificity - b.specificity || a.order - b.order);

  // ids: renamed in document order; references checked against them
  const idMap = new Map<string, string>();
  const dupIds = new Map<Element, string>();
  const collect = (el: Element) => {
    const id = el.getAttribute('id');
    if (id) {
      // a repeated id: references go to the first (as in browsers); the later one gets a name of its own
      if (idMap.has(id)) dupIds.set(el, `${ICON_ID}d${dupIds.size}`);
      else idMap.set(id, `${ICON_ID}${idMap.size}`);
    }
    for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) collect(c as Element);
  };
  collect(root);
  const ref = (where: string, target: string) => {
    let to = idMap.get(target);
    if (!to && /%[0-9a-f]{2}/i.test(target))
      try {
        to = idMap.get(decodeURIComponent(target)); // url(#%E5…): browsers match the decoded fragment
      } catch {
        /* not valid percent-encoding */
      }
    if (!to) throw new IconError(`${where} 引用的 #${target} 在图标里不存在`);
    return to;
  };
  /** A property value with url(#id) rewritten; outside urls refused. */
  const value = (where: string, name: string, v: string): string => {
    v = v.trim();
    if (/[<>"]/.test(v)) throw new IconError(`${where} 的 ${name} 值含非法字符`);
    return v.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (_w, _q, u: string) => {
      if (!u.startsWith('#')) throw new IconError(`${where} 的 ${name} 指向图标外面（${u.slice(0, 60)}）`);
      return `url(#${ref(where, u.slice(1))})`;
    });
  };

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const out: string[] = [];

  /** The element's own presentation values: attributes < style sheet (by specificity) < style="" < !important. */
  const propsOf = (el: Element, where: string): Map<string, string> => {
    const props = new Map<string, string>();
    const important = new Map<string, string>();
    for (let k = 0; k < el.attributes.length; k++) {
      const a = el.attributes[k];
      if (!a.prefix && PROPS.has(a.name)) props.set(a.name, a.value);
      if (!a.prefix && PROPS_REFUSED.has(a.name)) props.set(a.name, a.value);
    }
    const classes = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    const tag = local(el);
    const id = el.getAttribute('id');
    for (const r of rules) {
      const s = r.selector;
      if (s.tag && s.tag !== tag) continue;
      if (s.id && s.id !== id) continue;
      if (!s.classes.every((c) => classes.includes(c))) continue;
      for (const [k, v, imp] of r.decls) (imp ? important : props).set(k, v);
    }
    const inline = el.getAttribute('style');
    if (inline) for (const [k, v, imp] of parseDecls(inline)) (imp ? important : props).set(k, v);
    for (const [k, v] of important) props.set(k, v);
    for (const [k, v] of props) {
      if (PROPS_REFUSED.has(k)) {
        if (v.trim() !== 'none') throw new IconError(`${where} 用了 ${k}，不支持：换一个图标`);
        props.delete(k);
      } else if (!PROPS.has(k)) props.delete(k); // fonts, Inkscape's own properties: no effect on shapes
    }
    return props;
  };

  const write = (el: Element, path: string, _inSwitch = false): void => {
    const name = local(el);
    const ns = el.namespaceURI;
    if (ns && ns !== SVG_NS) return; // editor data (Inkscape, Illustrator, RDF)
    if (METADATA.has(name) || name === 'style') return;
    if (name === 'switch') {
      // drawn as a group (its transform and style kept) holding the branch a renderer takes: the first
      // child whose conditions hold; requiredExtensions never do
      let chosen: Element | null = null;
      for (let c = el.firstChild; c && !chosen; c = c.nextSibling) {
        if (c.nodeType !== 1) continue;
        const ce = c as Element;
        if (ce.namespaceURI && ce.namespaceURI !== SVG_NS) continue;
        if (ce.hasAttribute('requiredExtensions')) continue;
        if (ce.hasAttribute('systemLanguage')) throw new IconError(`${path} 按语言选择分支（systemLanguage），结果因机器而异`);
        chosen = ce;
      }
      if (!chosen) return;
      writeGroup(el, path, () => write(chosen!, `${path} > switch`, true));
      return;
    }
    if (REFUSED[name]) throw new IconError(`图标${REFUSED[name]}（${path} > ${name}）`);
    const allowed = ELEMENTS[name];
    if (!allowed) throw new IconError(`图标里有不支持的元素 <${name}>（${path}）`);
    writeElement(el, name, allowed, path, () => {
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 1) write(c as Element, `${path} > ${name}`);
        else if ((c.nodeType === 3 || c.nodeType === 4) && (c.nodeValue ?? '').trim()) throw new IconError(`<${name}> 里有文字内容`);
      }
    });
  };
  const writeGroup = (el: Element, path: string, inner: () => void) => writeElement(el, 'g', ELEMENTS.g, path, inner);
  const writeElement = (el: Element, name: string, allowed: string[], path: string, inner: () => void): void => {
    const where = `<${name}${el.getAttribute('id') ? ` id="${el.getAttribute('id')}"` : ''}>`;
    const props = propsOf(el, where);
    const container = name === 'defs' || name === 'clipPath' || name === 'mask' || name === 'linearGradient' || name === 'radialGradient' || name === 'symbol';
    if (props.get('display')?.trim() === 'none' && !container) return; // not drawn
    const attrs: string[] = [];
    for (const a of [...GENERIC, ...allowed]) {
      let v: string | null;
      if (a === 'href') v = el.getAttributeNS(XLINK_NS, 'href') ?? el.getAttribute('href');
      else v = el.getAttribute(a);
      if (v === null || v === '') continue;
      if (a === 'id') attrs.push(`id="${dupIds.get(el) ?? idMap.get(v)}"`);
      else if (a === 'href') {
        if (!v.startsWith('#')) throw new IconError(`${where} 链接到图标外面（${v.slice(0, 60)}）`);
        attrs.push(`href="#${ref(where, v.slice(1))}"`);
      } else if (a === 'transform' || a === 'gradientTransform') {
        if (!/^[\sa-zA-Z0-9.,()eE+-]*$/.test(v)) throw new IconError(`${where} 的 ${a} 写法看不懂：${v}`);
        attrs.push(`${a}="${v}"`);
      } else attrs.push(`${a}="${esc(value(where, a, v))}"`);
    }
    // as a style attribute: mix-blend-mode and isolation have no presentation-attribute form
    if (props.size) attrs.push(`style="${esc([...props].map(([k, v]) => `${k}:${value(where, k, v)}`).join(';'))}"`);
    if (name === 'stop' && !el.getAttribute('offset')) attrs.push('offset="0"');
    const tag = name === 'a' ? 'g' : name;
    out.push(`<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`);
    inner();
    out.push(`</${tag}>`);
  };

  // the root's own presentation values go on a group around the content
  const rootProps = propsOf(root, '<svg>');
  const rootAttrs = rootProps.size ? [`style="${esc([...rootProps].map(([k, v]) => `${k}:${value('<svg>', k, v)}`).join(';'))}"`] : [];
  if (rootProps.get('display')?.trim() === 'none') throw new IconError('整个图标是隐藏的（display: none）');
  out.push(`<g${rootAttrs.length ? ' ' + rootAttrs.join(' ') : ''}>`);
  for (let c = root.firstChild; c; c = c.nextSibling) {
    if (c.nodeType === 1) write(c as Element, 'svg');
    else if ((c.nodeType === 3 || c.nodeType === 4) && (c.nodeValue ?? '').trim()) throw new IconError('<svg> 里有文字内容');
  }
  out.push('</g>');
  return { markup: out.join(''), viewBox };
}

/**
 * The icon as a nested viewport at `box` (mm): `[x, y, width, height]`, ids made unique with `prefix`;
 * `view` (default the icon's viewBox) is the part of it shown, e.g. its inked area.
 */
export function iconSvg(icon: CleanIcon, box: readonly [number, number, number, number], prefix: string, n: (v: number) => string, view: readonly number[] = icon.viewBox): string {
  const [x, y, w, h] = box;
  return (
    `<svg x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" viewBox="${view.join(' ')}" overflow="hidden">` +
    icon.markup.split(ICON_ID).join(prefix) +
    '</svg>'
  );
}

// ---- licences and credits ----------------------------------------------------------------

/** Licences an icon may have, with the text and link of the credit. */
export const LICENCES: Record<string, { name: string; url?: string; credit: boolean; shareAlike?: boolean }> = {
  'CC0': { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', credit: false },
  'CC BY 3.0': { name: 'CC-BY 3.0 Unported', url: 'https://creativecommons.org/licenses/by/3.0/', credit: true },
  'CC BY 4.0': { name: 'CC-BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: true },
  'CC BY-SA 3.0': { name: 'CC-BY-SA 3.0 Unported', url: 'https://creativecommons.org/licenses/by-sa/3.0/', credit: true, shareAlike: true },
  'CC BY-SA 4.0': { name: 'CC-BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', credit: true, shareAlike: true },
  'MIT': { name: 'MIT', url: 'https://opensource.org/licenses/MIT', credit: true },
  'BSD': { name: 'BSD', url: 'https://opensource.org/licenses/BSD-3-Clause', credit: true },
  'own': { name: 'own work', credit: false },
};

/** Bioicons' folder names for the licences. */
export const BIOICONS_LICENCE: Record<string, string> = {
  'cc-0': 'CC0',
  'cc-by-3.0': 'CC BY 3.0',
  'cc-by-4.0': 'CC BY 4.0',
  'cc-by-sa-3.0': 'CC BY-SA 3.0',
  'cc-by-sa-4.0': 'CC BY-SA 4.0',
  'mit': 'MIT',
  'bsd': 'BSD',
};

export interface IconCredit {
  title: string;
  license: string;
  author?: string;
  authorUrl?: string;
}

/**
 * The credit line Bioicons asks for: "<name> icon by <author> <url> is licensed under <licence> <url>",
 * one per icon that needs it, joined with ", ". Icons under CC0 or the user's own need none.
 */
export function creditLine(icons: IconCredit[]): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const ic of icons) {
    const lic = LICENCES[ic.license];
    if (!lic?.credit) continue;
    const s = `${ic.title} icon by ${ic.author ?? 'unknown author'}${ic.authorUrl ? ` ${ic.authorUrl}` : ''} is licensed under ${lic.name}${lic.url ? ` ${lic.url}` : ''}`;
    if (!seen.has(s)) parts.push(s), seen.add(s);
  }
  return parts.join(', ');
}

/**
 * Vector icons: the sanitiser (what it keeps, rewrites and refuses), the icon object (sizes and positions
 * worked out from the viewBox), arrows to icons, the credit line, the audits and `reelgraph icons`.
 * That a sanitised icon draws exactly like the original is checked pixel by pixel in Chrome by the visual
 * test (tests/icons/check.mjs); of the 2132 Bioicons icons it accepts, 2131 were identical and one differed by 1/255.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DOMParser } from '@xmldom/xmldom';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildFigure, compileDiagram, connector, diagram, icon, label, markFaceSourcesSet, node, prepareDiagram, sceneToSvg, setFaceSources, svgIcon, type DiagramAsset } from '../src/core/diagram';
import { iconAudit, textCollisions } from '../src/core/diagram/audit';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { creditLine, ICON_ID, sanitizeIcon } from '../src/core/diagram/icons';
// @ts-expect-error plain JS module
import { iconPaths, runIcons, searchIndex } from '../scripts/icons.mjs';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const fixture = path.join(import.meta.dirname, 'icons/bioicons');
const read = (rel: string) => fs.readFileSync(path.join(fixture, rel), 'utf8');
const DOT = read('cc-0/Test_shapes/Me/dot.svg');
const FLASK = read('cc-by-4.0/Test_shapes/Me/flask.svg');
const wrap = (inner: string, vb = '0 0 10 10') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${vb}">${inner}</svg>`;
const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

/** The markup as a document, ids written with a visible prefix. */
const parsed = (markup: string) => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup.split(ICON_ID).join('i')}</svg>`, 'image/svg+xml');
const styleOf = (el: { getAttribute(n: string): string | null }) => Object.fromEntries((el.getAttribute('style') ?? '').split(';').filter(Boolean).map((d) => d.split(':') as [string, string]));

describe('sanitizeIcon', () => {
  it('resolves style sheets, renames ids, keeps the branch of a switch with its transform', () => {
    const c = sanitizeIcon(DOT);
    expect(c.viewBox).toEqual([0, 0, 100, 80]);
    expect(c.markup).not.toMatch(/class=|<style|switch|foreignObject|extraneous|ENTITY/);
    const doc = parsed(c.markup);
    // every reference points at an element of the icon
    const ids = new Set([...c.markup.split(ICON_ID).join('i').matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    const refs = [...c.markup.split(ICON_ID).join('i').matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)].map((m) => m[1] ?? m[2]);
    expect(refs.length).toBe(2);
    for (const r of refs) expect(ids.has(r)).toBe(true);
    // the switch became a group with its transform; the circle got the gradient from .st0
    const groups = [...doc.getElementsByTagName('g')];
    expect(groups.some((g) => g.getAttribute('transform') === 'translate(5 0)')).toBe(true);
    const circle = doc.getElementsByTagName('circle')[0];
    const grad = doc.getElementsByTagName('linearGradient')[0];
    expect(styleOf(circle).fill).toBe(`url(#${grad.getAttribute('id')})`);
    const rect = [...doc.getElementsByTagName('rect')].find((r) => r.getAttribute('x') === '30')!;
    expect(styleOf(rect)).toEqual({ fill: '#E69F00', stroke: '#000000', 'stroke-width': '2' });
    expect(styleOf(doc.getElementsByTagName('stop')[0])['stop-color']).toBe('#0072B2');
  });

  it('applies the cascade: attribute < tag < class < id < style="" < !important', () => {
    const one = (css: string, el: string) => styleOf(parsed(sanitizeIcon(wrap(`<style>${css}</style>${el}`)).markup).getElementsByTagName('rect')[0]).fill;
    expect(one('rect{fill:blue}', '<rect width="1" height="1" fill="black"/>')).toBe('blue');
    expect(one('.a{fill:red} rect{fill:blue}', '<rect class="a" width="1" height="1"/>')).toBe('red');
    expect(one('#r{fill:green} .a{fill:red}', '<rect id="r" class="a" width="1" height="1"/>')).toBe('green');
    expect(one('#r{fill:green}', '<rect id="r" width="1" height="1" style="fill:yellow"/>')).toBe('yellow');
    expect(one('.a{fill:red !important}', '<rect class="a" width="1" height="1" style="fill:yellow"/>')).toBe('red');
    expect(one('.a.b{fill:red} .a{fill:blue}', '<rect class="a b" width="1" height="1"/>')).toBe('red');
    expect(one('.a.b{fill:red} .a{fill:blue}', '<rect class="a" width="1" height="1"/>')).toBe('blue');
  });

  it('a repeated id is referenced at its first element; percent-encoded references are decoded', () => {
    const c = sanitizeIcon(wrap('<defs><linearGradient id="g"><stop offset="0" stop-color="#000"/></linearGradient><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><linearGradient id="名前"><stop offset="0"/></linearGradient></defs><rect width="1" height="1" fill="url(#g)"/><rect width="1" height="1" fill="url(#%E5%90%8D%E5%89%8D)"/>'));
    const doc = parsed(c.markup);
    const grads = [...doc.getElementsByTagName('linearGradient')].map((g) => g.getAttribute('id'));
    expect(new Set(grads).size).toBe(3);
    const fills = [...doc.getElementsByTagName('rect')].map((r) => styleOf(r).fill);
    expect(fills).toEqual([`url(#${grads[0]})`, `url(#${grads[2]})`]);
  });

  it('leaves out what is not drawn: metadata, editor data, hidden elements, event handlers', () => {
    const c = sanitizeIcon(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" viewBox="0 0 10 10"><title>x</title><metadata>m</metadata><sodipodi:namedview pagecolor="#fff"/><rect width="1" height="1" onclick="alert(1)"/><rect width="2" height="2" style="display:none"/><flowRoot/></svg>`,
    );
    expect(c.markup).toBe('<g><rect width="1" height="1"></rect></g>');
  });

  it('keeps mix-blend-mode, which only exists as a style property', () => {
    expect(sanitizeIcon(FLASK).markup).toContain('style="mix-blend-mode:multiply"');
  });

  it.each([
    ['<text x="1" y="5">A</text>', /含文字/],
    ['<image href="data:image/png;base64,AAAA" width="1" height="1"/>', /嵌有位图/],
    ['<script>alert(1)</script>', /含脚本/],
    ['<filter id="f"/><rect width="1" height="1" filter="url(#f)"/>', /滤镜/],
    ['<rect width="1" height="1" style="filter:blur(1px)"/>', /filter/],
    ['<use href="other.svg#a"/>', /图标外面/],
    ['<rect width="1" height="1" fill="url(https://example.org/p.svg#a)"/>', /图标外面/],
    ['<rect width="1" height="1" fill="url(#missing)"/>', /#missing 在图标里不存在/],
    ['<style>@media print { rect { fill: red } }</style>', /@ 规则/],
    ['<style>g rect { fill: red }</style>', /选择器 g rect 不支持/],
    ['<svg width="1" height="1"/>', /嵌套的 svg/],
    ['<foo/>', /不支持的元素 <foo>/],
  ])('refuses %s', (inner, msg) => {
    expect(() => sanitizeIcon(wrap(inner))).toThrow(msg);
  });

  it('refuses entities other than plain text, and a size it cannot tell', () => {
    expect(() => sanitizeIcon(`<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">&x;</svg>`)).toThrow(/DOCTYPE/);
    expect(() => sanitizeIcon('<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm"/>')).toThrow(/大小无法确定/);
    expect(sanitizeIcon('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8"/>').viewBox).toEqual([0, 0, 12, 8]);
  });
});

describe('icon object', () => {
  const ICONS = { flask: svgIcon(FLASK, { license: 'CC BY 4.0', author: 'Me', authorUrl: 'https://example.org/me' }), dot: svgIcon(DOT, { license: 'CC0' }) };
  async function build(objects: DiagramAsset['objects'], icons: DiagramAsset['icons'] = ICONS) {
    const c = compileDiagram(diagram({ label: 't', size: { width: 120, height: 70, unit: 'mm' }, icons, objects }));
    expect(c.errors).toEqual([]);
    await prepareDiagram(c);
    return { c, s: buildFigure(c) };
  }

  it('is sized from its viewBox and placed by an anchor', async () => {
    const { s } = await build({ f: icon({ icon: 'flask', at: ['10 mm', '50 mm'], origin: 'bottomLeft', width: 20 }) });
    // viewBox 60 × 90: 20 mm wide → 30 mm high, its bottom left at (10, 50)
    const it = s.items.find((i) => i.id === 'f')!;
    expect(it.icon!.box.map((v) => Number(v.toFixed(9)))).toEqual([10, 20, 20, 30]);
    expect(s.anchors['f.center']).toEqual([20, 35]);
    expect(s.anchors['f.topRight']).toEqual([30, 20]);
  });

  it('crop shows a part, and the size follows the part', async () => {
    const { s } = await build({ f: icon({ icon: 'flask', at: ['10 mm', '10 mm'], origin: 'topLeft', width: 20 }) }, { flask: svgIcon(FLASK, { license: 'CC BY 4.0', author: 'Me', crop: [10, 0, 40, 90] }) });
    const it = s.items.find((i) => i.id === 'f')!;
    near(it.icon!.box[3], 45);
    expect(it.body).toContain('viewBox="10 0 40 90"');
    const bad = compileDiagram(diagram({ label: 't', size: { width: 60, height: 60, unit: 'mm' }, icons: { flask: svgIcon(FLASK, { license: 'CC0', crop: [10, 0, 60, 90] }) }, objects: { f: icon({ icon: 'flask', at: ['10 mm', '10 mm'], width: 10 }) } }));
    expect(bad.errors.join()).toMatch(/icons\.flask：crop .* 超出了图标的 viewBox/);
  });

  it('after another icon with a gap, bottoms aligned; the caption 1.2 mm under the box', async () => {
    const { s } = await build({
      a: icon({ icon: 'dot', at: ['20 mm', '30 mm'], height: 16 }),
      b: icon({ icon: 'flask', after: 'a', gap: 9, align: 'bottom', height: 12, text: 'flask' }),
    });
    near(s.anchors['b.left'][0] - s.anchors['a.right'][0], 9);
    near(s.anchors['b.bottom'][1], s.anchors['a.bottom'][1]);
    const t = s.texts!.find((r) => r.id === 'b')!.box;
    near(t.y0, s.anchors['b.bottom'][1] + 1.2, 1e-3);
    near((t.x0 + t.x1) / 2, s.anchors['b.center'][0], 1e-3);
    expect(textCollisions(s)).toEqual([]);
  });

  it('elbow arrows between things side by side run level, outline to outline', async () => {
    const { s } = await build({
      a: icon({ icon: 'dot', at: ['20 mm', '30 mm'], height: 16 }),
      n: node({ at: ['70 mm', '34 mm'], text: 'cells', shape: 'ellipse', width: 20, height: 10 }),
      r: node({ at: ['70 mm', '55 mm'], text: 'reads', shape: 'round', width: 20, height: 6 }),
      e1: connector({ from: 'a', to: 'n', route: 'elbow' }),
      e2: connector({ from: 'a', to: 'r', route: 'elbow' }),
    });
    // dot: 16 high, 20 wide (100 × 80), y 22–38; ellipse y 29–39: shared 29–38, the line at 33.5
    const [s1, t1] = [s.anchors['e1.start'], s.anchors['e1.end']];
    near(s1[1], 33.5);
    near(t1[1], 33.5);
    near(s1[0], 30);
    near(((t1[0] - 70) / 10) ** 2 + ((t1[1] - 34) / 5) ** 2, 1);
    expect(t1[0]).toBeLessThan(70);
    // nothing shared with the reads box (y 52–58): out of the facing sides, turning half way
    expect(s.anchors['e2.start'][1]).toBe(30);
  });

  it('two icons from one file get ids of their own; the icon inherits no paint', async () => {
    const { s } = await build({ a: icon({ icon: 'dot', at: ['20 mm', '20 mm'], width: 10 }), b: icon({ icon: 'dot', at: ['50 mm', '20 mm'], width: 10 }) });
    const svg = sceneToSvg(s);
    expect(svg).toContain('id="rg-a-0"');
    expect(svg).toContain('id="rg-b-0"');
    expect(svg).not.toContain(ICON_ID);
    // no group with fill="none" around the icon's own <svg>
    expect(svg).toMatch(/\n {2}<svg x="15" /);
  });

  it('writes the credit Bioicons asks for with {icons:credit}', async () => {
    const { s } = await build({ f: icon({ icon: 'flask', at: ['20 mm', '20 mm'], width: 10 }), d: icon({ icon: 'dot', at: ['50 mm', '20 mm'], width: 10 }), cr: label({ at: ['5 mm', '60 mm'], text: '{icons:credit}', anchor: 'start', size: 5 }) });
    const line = 'flask icon by Me https://example.org/me is licensed under CC-BY 4.0 https://creativecommons.org/licenses/by/4.0/';
    expect(s.texts!.find((t) => t.id === 'cr')!.content).toBe(line);
    expect(creditLine([{ title: 'a', license: 'CC0' }])).toBe('');
  });

  it('reports what cannot be drawn', () => {
    const errs = (icons: DiagramAsset['icons'], objects: DiagramAsset['objects']) => compileDiagram(diagram({ label: 't', size: { width: 60, height: 60, unit: 'mm' }, icons, objects })).errors.join('\n');
    const f = { f: icon({ icon: 'flask', at: ['10 mm', '10 mm'], width: 10 }) };
    expect(errs({ flask: svgIcon(FLASK, { license: 'CC-BY' }) }, f)).toMatch(/icons\.flask\.license/);
    expect(errs({ flask: svgIcon(FLASK, { license: 'CC BY 4.0' }) }, f)).toMatch(/icons\.flask\.author：CC BY 4\.0 要求署名/);
    expect(errs({ flask: svgIcon('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><text>A</text></svg>', { license: 'CC0' }) }, f)).toMatch(/icons\.flask：图标含文字/);
    expect(errs(ICONS, { f: icon({ icon: 'nope', at: ['10 mm', '10 mm'], width: 10 }) })).toMatch(/没有名为 nope 的图标/);
    expect(errs(ICONS, { f: icon({ icon: 'flask', at: ['10 mm', '10 mm'], width: 10, height: 10 }) })).toMatch(/width 或 height/);
    expect(errs(ICONS, { l: label({ at: ['10 mm', '10 mm'], text: '{icons:list}' }) })).toMatch(/只有 \{icons:credit\}/);
  });

  it('text over an icon edge is a collision; credits and share-alike are reported', async () => {
    const { s, c } = await build({ f: icon({ icon: 'flask', at: ['20 mm', '20 mm'], width: 10 }), l: label({ at: ['23 mm', '20 mm'], text: 'edge' }) });
    expect(textCollisions(s).join()).toMatch(/压在图标 f 的边上/);
    const notes = iconAudit(c.icons!, '');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('flask icon by Me');
    expect(iconAudit(c.icons!, creditLine(c.icons!))).toEqual([]);
    expect(iconAudit([{ name: 'r', title: 'ring', license: 'CC BY-SA 4.0', author: 'Me' }], 'ring icon by Me is licensed under CC-BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/').join()).toMatch(/相同方式共享/);
  });
});

describe('reelgraph icons', () => {
  const run = async (args: string[], opts: Record<string, unknown> = {}, projectDir: string | null = null) => {
    const lines: string[] = [];
    await runIcons({ projectDir, args, opts: { 'no-crop': true, ...opts }, log: (l: string) => lines.push(l) });
    return lines.join('\n');
  };
  beforeAll(() => {
    process.env.REELGRAPH_BIOICONS = fixture;
  });

  it('searches names, categories and authors, leaving share-alike out unless asked', async () => {
    const idx = JSON.parse(read('icons.json'));
    expect(searchIndex(idx, ['test_shapes']).length).toBe(7);
    const out = await run(['search', 'ring']);
    expect(out).toMatch(/没有找到 ring（有 1 个相同方式共享许可的/);
    expect(await run(['search', 'ring'], { all: true })).toMatch(/ring .*CC BY-SA 4\.0/);
  });

  it('adds an icon with its licence and source, and refuses the ones it cannot use', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-icons-'));
    try {
      await expect(run(['add', 'dot'], {}, dir)).rejects.toThrow(/有 2 个叫 dot 的图标/);
      await expect(run(['add', 'ring'], {}, dir)).rejects.toThrow(/相同方式共享/);
      await expect(run(['add', 'labelled'], {}, dir)).rejects.toThrow(/labelled 不能直接用：图标含文字/);
      const out = await run(['add', 'flask'], {}, dir);
      expect(fs.readFileSync(path.join(dir, 'icons/flask.svg'), 'utf8')).toBe(FLASK);
      const rec = JSON.parse(fs.readFileSync(path.join(dir, 'icons/icons.json'), 'utf8')).flask;
      expect(rec).toMatchObject({
        title: 'flask',
        license: 'CC BY 4.0',
        author: 'Me',
        authorUrl: 'https://example.org/me',
        source: 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-by-4.0/Test_shapes/Me/flask.svg',
      });
      expect(rec.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(out).toContain("import flaskSvg from './icons/flask.svg?raw';");
      expect(out).toContain("license: 'CC BY 4.0', author: 'Me'");
      await run(['add', 'dot'], { author: 'Other', as: 'greenDot' }, dir);
      expect(fs.existsSync(path.join(dir, 'icons/greenDot.svg'))).toBe(true);
      // the index names the author as the site shows it; the folder writes it otherwise
      await run(['add', 'plate'], {}, dir);
      const plate = JSON.parse(fs.readFileSync(path.join(dir, 'icons/icons.json'), 'utf8')).plate;
      expect(plate.author).toBe('Ann Lee');
      expect(plate.source).toBe('https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons/cc-0/Test_shapes/ann_lee/plate.svg');
      await expect(run(['add', 'gone'], {}, dir)).rejects.toThrow(/索引里有 gone，但仓库里找不到它的文件/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Bioicons folder spellings', () => {
  it("tries the author as listed, with '_' or '-' for spaces, in lower case, and in both Unicode forms", () => {
    const p = iconPaths({ name: 'cpu', category: 'Computer_hardware', license: 'cc-0', author: 'Simon Dürr' });
    expect(p[0]).toBe('cc-0/Computer_hardware/Simon Dürr/cpu.svg'.normalize('NFC'));
    expect(p).toContain('cc-0/Computer_hardware/Simon_Dürr/cpu.svg'.normalize('NFD'));
    expect(p).toContain('cc-0/Computer_hardware/simon-dürr/cpu.svg'.normalize('NFC'));
    expect(iconPaths({ name: 'tecan-plate-reader', category: 'Lab_apparatus', license: 'cc-0', author: 'KeHan' })).toContain('cc-0/Lab_apparatus/kehan/tecan-plate-reader.svg');
  });
});

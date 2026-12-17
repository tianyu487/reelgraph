/**
 * reelgraph icons search <words…> | add <name> — vector icons from Bioicons (https://bioicons.com).
 *
 * `add` downloads the SVG as published, checks it with the same sanitiser the figure uses (an icon with
 * text, bitmaps or filters is refused before it is saved), writes it to the project's icons/ folder and
 * records where it came from and its licence in icons/icons.json. The snippet it prints declares the icon
 * with that licence, so the figure can credit it.
 *
 * REELGRAPH_BIOICONS=<folder or URL> reads another copy of Bioicons' static/icons (tests, offline use).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BIOICONS = 'https://raw.githubusercontent.com/duerrsimon/bioicons/main/static/icons';
const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const base = () => process.env.REELGRAPH_BIOICONS || BIOICONS;
const isUrl = (s) => /^https?:\/\//.test(s);

async function read(rel, as = 'text') {
  const b = base();
  if (isUrl(b)) {
    const url = `${b.replace(/\/$/, '')}/${rel.split('/').map(encodeURIComponent).join('/')}`;
    let res;
    try {
      res = await fetch(url);
    } catch (e) {
      throw new Error(`连不上 Bioicons（${url}）：${e.message}。可以把 Bioicons 仓库克隆下来，用 REELGRAPH_BIOICONS=<仓库>/static/icons 指向它`);
    }
    if (!res.ok) throw new Error(`Bioicons 返回 ${res.status}：${url}`);
    return { text: await res.text(), source: url };
  }
  const file = path.join(b, ...rel.split('/'));
  if (!fs.existsSync(file)) throw new Error(`没有文件 ${file}`);
  return { text: fs.readFileSync(file, 'utf8'), source: file };
}

/**
 * Bioicons' index names an author as shown on the site ('Marcel Tisch', 'KeHan', 'Simon Dürr'); the folder may write the
 * space as '_' or '-', be in lower case, or use the other Unicode form of an accented letter. The spellings are tried in
 * that order, and the one found is the icon's source.
 */
export function iconPaths(e) {
  const authors = [e.author, e.author.replace(/ /g, '_'), e.author.replace(/ /g, '-')];
  const all = [...authors, ...authors.map((a) => a.toLowerCase())].flatMap((a) =>
    ['NFC', 'NFD'].map((form) => `${e.license}/${e.category}/${a}/${e.name}.svg`.normalize(form)),
  );
  return [...new Set(all)];
}

async function readIcon(e) {
  const tried = [];
  for (const rel of iconPaths(e)) {
    try {
      return { ...(await read(rel)), rel };
    } catch (err) {
      // only a missing file moves on to the next spelling; a network failure is said as it is
      if (!/返回 404|没有文件/.test(String(err?.message))) throw err;
      tried.push(rel);
    }
  }
  throw new Error(`Bioicons 的索引里有 ${e.name}，但仓库里找不到它的文件（试过 ${tried.length} 种写法，如 ${tried[0]}）：换一个图标`);
}

async function index() {
  const { text } = await read('icons.json');
  return JSON.parse(text);
}

/** Bioicons' licence folders, and how they are written in a figure. */
const LICENCE = { 'cc-0': 'CC0', 'cc-by-3.0': 'CC BY 3.0', 'cc-by-4.0': 'CC BY 4.0', 'cc-by-sa-3.0': 'CC BY-SA 3.0', 'cc-by-sa-4.0': 'CC BY-SA 4.0', mit: 'MIT', bsd: 'BSD' };
const shareAlike = (l) => l.startsWith('cc-by-sa');

/** Search: every word must appear in the name, category or author; name matches first. */
export function searchIndex(entries, words) {
  const ws = words.flatMap((w) => w.toLowerCase().split(/[\s_-]+/)).filter(Boolean);
  const hay = (e) => `${e.name} ${e.category} ${e.author}`.toLowerCase().replace(/[_-]/g, ' ');
  const score = (e) => {
    const n = e.name.toLowerCase().replace(/[_-]/g, ' ');
    return ws.reduce((s, w) => s + (n === w ? 100 : n.split(' ').includes(w) ? 20 : n.includes(w) ? 10 : 1), 0) + (e.license === 'cc-0' ? 0.5 : 0);
  };
  return entries.filter((e) => ws.every((w) => hay(e).includes(w))).sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
}

async function loadSanitiser() {
  const { createServer } = await import('vite');
  const server = await createServer({ configFile: false, root: packageDir, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false } });
  try {
    return await server.ssrLoadModule(path.join(packageDir, 'src/core/diagram/icons.ts'));
  } finally {
    await server.close();
  }
}

/**
 * The inked part of an icon, [x, y, w, h] in its own units: drawn (sanitised, as the figure will) in Chrome
 * with the longest side 2000 px on a transparent page; every pixel with any coverage counts, and the box is
 * widened by one more pixel and rounded outwards, so no ink is cut off.
 */
export async function inkBounds(icons, svg) {
  const clean = icons.sanitizeIcon(svg);
  const [vx, vy, vw, vh] = clean.viewBox;
  const s = 2000 / Math.max(vw, vh);
  const w = Math.ceil(vw * s);
  const h = Math.ceil(vh * s);
  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vx} ${vy} ${w / s} ${h / s}">${clean.markup.split(icons.ICON_ID).join('q')}</svg>`;
  const { findChrome } = await import('./render-core.mjs');
  const puppeteer = (await import('puppeteer-core')).default;
  const { PNG } = await import('pngjs');
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] });
  try {
    const tab = await browser.newPage();
    await tab.setViewport({ width: w, height: h });
    await tab.setContent(`<html><body style="margin:0;background:transparent">${page}</body></html>`, { waitUntil: 'load' });
    const png = PNG.sync.read(Buffer.from(await tab.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } })));
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (png.data[(y * w + x) * 4 + 3] > 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    if (x1 < 0) throw new Error('图标是空白的（没有画出任何东西）');
    const down = (v) => Math.floor(v * 1e4) / 1e4;
    const up = (v) => Math.ceil(v * 1e4) / 1e4;
    const X0 = Math.max(vx, down(vx + (x0 - 1) / s));
    const Y0 = Math.max(vy, down(vy + (y0 - 1) / s));
    const X1 = Math.min(vx + vw, up(vx + (x1 + 2) / s));
    const Y1 = Math.min(vy + vh, up(vy + (y1 + 2) / s));
    // width and height rounded down, so the crop never ends past the viewBox (212.79026 must not print as 212.7903)
    return [X0, Y0, down(X1 - X0), down(Y1 - Y0)];
  } finally {
    await browser.close();
  }
}

const keyOf = (name) => {
  let k = name.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!/^[A-Za-z_]/.test(k)) k = `icon_${k}`;
  return k.charAt(0).toLowerCase() + k.slice(1);
};

export async function runIcons({ projectDir, args, opts, log = console.log }) {
  const [sub, ...words] = args;
  if (sub === 'search') {
    if (!words.length) throw new Error('写要找的词，例如 reelgraph icons search mouse');
    const hits = searchIndex(await index(), words);
    const shown = opts.all ? hits : hits.filter((e) => !shareAlike(e.license));
    if (!shown.length) return log(`没有找到 ${words.join(' ')}${hits.length ? `（有 ${hits.length} 个相同方式共享许可的，加 --all 显示）` : ''}`);
    log(`找到 ${shown.length} 个${shown.length > 40 ? '，显示前 40 个' : ''}：`);
    for (const e of shown.slice(0, 40)) log(`  ${e.name.padEnd(36)} ${LICENCE[e.license].padEnd(13)} ${e.category} / ${e.author}${shareAlike(e.license) ? '（相同方式共享，不建议）' : ''}`);
    log('\n加入项目：reelgraph icons add <名字>（重名时加 --author 或 --category）');
    return;
  }
  if (sub === 'add') {
    if (words.length !== 1) throw new Error('写一个图标名，例如 reelgraph icons add mouse');
    const [name] = words;
    let hits = (await index()).filter((e) => e.name === name || e.name.toLowerCase() === name.toLowerCase());
    if (opts.author) hits = hits.filter((e) => e.author === opts.author);
    if (opts.category) hits = hits.filter((e) => e.category === opts.category);
    if (!hits.length) throw new Error(`Bioicons 里没有 ${name}${opts.author || opts.category ? '（在所给的作者/类别里）' : ''}。先用 reelgraph icons search 找`);
    if (hits.length > 1) throw new Error(`有 ${hits.length} 个叫 ${name} 的图标，用 --author 或 --category 指定：\n${hits.map((e) => `  --category ${e.category} --author ${e.author}`).join('\n')}`);
    const e = hits[0];
    if (shareAlike(e.license) && !opts['share-alike'])
      throw new Error(`${name} 是 ${LICENCE[e.license]}（相同方式共享）：用了它的图也必须以同样的许可发布。确实要用，加 --share-alike`);
    const { text: svg, source, rel } = await readIcon(e);
    let authorUrl;
    try {
      authorUrl = JSON.parse((await read('authors.json')).text)[e.author];
    } catch {
      // no author list: the credit names the author only
    }
    const icons = await loadSanitiser();
    try {
      icons.sanitizeIcon(svg);
    } catch (err) {
      throw new Error(`${name} 不能直接用：${err.message}`);
    }
    const crop = opts['no-crop'] ? null : await inkBounds(icons, svg);
    const key = keyOf(opts.as ?? e.name);
    const dir = path.join(projectDir, 'icons');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${key}.svg`);
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') !== svg) throw new Error(`${path.relative(projectDir, file)} 已存在且内容不同；用 --as 另起名字`);
    fs.writeFileSync(file, svg);
    const listFile = path.join(dir, 'icons.json');
    const list = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : {};
    const author = e.author; // as Bioicons lists it (and keys its author pages)
    list[key] = {
      title: e.name,
      license: LICENCE[e.license],
      author,
      ...(authorUrl ? { authorUrl } : {}),
      // where Bioicons publishes it (also when read from a local copy); sha256 pins the exact file
      source: isUrl(source) ? source : `${BIOICONS}/${rel.split('/').map(encodeURIComponent).join('/')}`,
      ...(crop ? { crop } : {}),
      sha256: crypto.createHash('sha256').update(svg).digest('hex'),
    };
    fs.writeFileSync(listFile, JSON.stringify(list, null, 2) + '\n');
    const lit = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
    const r = list[key];
    log(`已保存 icons/${key}.svg（${r.license}，${author}）`);
    log('\n在图示里：');
    log(`  import ${key}Svg from './icons/${key}.svg?raw';`);
    log(`  icons: { ${key}: svgIcon(${key}Svg, { title: ${lit(r.title)}, license: ${lit(r.license)}, author: ${lit(r.author)}${r.authorUrl ? `, authorUrl: ${lit(r.authorUrl)}` : ''}, source: ${lit(r.source)}${r.crop ? `, crop: [${r.crop.join(', ')}]` : ''} }) },`);
    log(`  objects: { …: icon({ icon: '${key}', at: […], width: 12 }) }`);
    if (r.crop) log(`\ncrop 是图标里有颜色的范围（量出来的），四周的空白不占图上的位置；要整张原图，去掉 crop。`);
    if (r.license !== 'CC0') log(`\n${r.license} 要求署名：图注里写 {icons:credit} 生成的那句（reelgraph figure 会提示）。`);
    return;
  }
  throw new Error('用法：reelgraph icons search <词…> [--all]   或   reelgraph icons add <名字> [--author 作者] [--category 类别] [--as 名字]');
}

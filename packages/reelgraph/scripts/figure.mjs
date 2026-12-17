/**
 * reelgraph figure [id ...] [--format svg,pdf,png] [--out figures] [--dpi 600] [--at 0] [--strict] [--draft]
 *
 * Exports the project's diagrams as static figures:
 * - SVG: text and formulas as outlines, so the file looks the same everywhere.
 * - PDF: vector, text kept as text with the bundled fonts embedded (journals such
 *   as Nature ask that text is not outlined); formulas are outlines.
 * - PNG: at the given dpi.
 * Checks and journal presets are reported; with --strict a failure writes nothing. With --draft a figure with
 * objects that cannot be drawn is still written, without them, as <id>-draft (to look at while fixing it).
 */
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './render-core.mjs';
import { fileURLToPath } from 'node:url';
import { createProjectServer } from './vite-config.mjs';

/** The server module that draws figures (also loaded by the dev server's /api/figure). */
export const figureModule = fileURLToPath(new URL('../src/server/figure.tsx', import.meta.url));

const FORMATS = ['svg', 'pdf', 'png'];

/**
 * The page the figure is printed or photographed from. No CSS page size: Chrome
 * would centre the content on a page of another size (see exactPageSize).
 */
function page(svg) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:0}html,body{margin:0;padding:0;background:#fff}svg{display:block}</style></head><body>${svg}</body></html>`;
}

const MM = 72 / 25.4;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Chrome rounds screenshot sizes up to whole CSS pixels; keep exactly the pixels the page covers. */
async function cropPng(png, width, height) {
  const { PNG } = await import('pngjs');
  const src = PNG.sync.read(png);
  if (src.width === width && src.height === height) return png;
  if (src.width < width || src.height < height) {
    throw new Error(`截图 ${src.width}×${src.height} 小于页面 ${width}×${height} 像素`);
  }
  const out = new PNG({ width, height });
  PNG.bitblt(src, out, 0, 0, width, height, 0, 0);
  return PNG.sync.write(out);
}

/** Adds a pHYs chunk so the PNG says its resolution (and therefore its size in mm). */
export function withDpi(png, dpi) {
  const ppm = Math.round(dpi / 0.0254);
  const data = Buffer.alloc(9);
  data.writeUInt32BE(ppm, 0);
  data.writeUInt32BE(ppm, 4);
  data[8] = 1; // unit: metre
  const type = Buffer.from('pHYs');
  const chunk = Buffer.alloc(12 + 9);
  chunk.writeUInt32BE(9, 0);
  type.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(Buffer.concat([type, data])), 17);
  const ihdrEnd = 8 + 8 + 13 + 4; // signature + IHDR (length, type, data, crc)
  return Buffer.concat([png.subarray(0, ihdrEnd), chunk, png.subarray(ihdrEnd)]);
}

/**
 * Sets the page to exactly width × height mm, keeping the top-left corner where
 * Chrome put it (the content is drawn at 1 CSS px = 0.75 pt from the top-left).
 */
export async function exactPageSize(pdfBytes, widthMm, heightMm) {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.load(pdfBytes);
  const pageObj = doc.getPage(0);
  const { y, height } = pageObj.getMediaBox();
  const top = y + height;
  const w = widthMm * MM;
  const h = heightMm * MM;
  for (const set of ['setMediaBox', 'setCropBox', 'setTrimBox', 'setBleedBox']) pageObj[set](0, top - h, w, h);
  return doc.save({ useObjectStreams: false });
}

/** Loads the project's diagrams and draws them (no browser needed). */
export async function loadFigures({ projectDir, ids = [], at }) {
  const server = await createProjectServer(projectDir, { middlewareMode: true, hmr: false, ws: false });
  try {
    const { renderFigures } = await server.ssrLoadModule(figureModule);
    const project = (await server.ssrLoadModule(path.join(projectDir, 'video.tsx'))).default;
    let patch = {};
    try {
      patch = JSON.parse(fs.readFileSync(path.join(projectDir, 'canvas.json'), 'utf8'));
    } catch {
      // no manual edits
    }
    return await renderFigures({ project, patch, ids, at });
  } finally {
    await server.close();
  }
}

/** `reelgraph values <diagram>`: the diagram's quantities as JSON (for Manim scripts and other tools). */
export async function runValues({ projectDir, ids = [], at, out }) {
  if (ids.length !== 1) throw new Error('要写一个图示 id，例如 reelgraph values pendulum');
  const server = await createProjectServer(projectDir, { middlewareMode: true, hmr: false, ws: false });
  let result;
  try {
    const { diagramValues } = await server.ssrLoadModule(figureModule);
    const project = (await server.ssrLoadModule(path.join(projectDir, 'video.tsx'))).default;
    let patch = {};
    try {
      patch = JSON.parse(fs.readFileSync(path.join(projectDir, 'canvas.json'), 'utf8'));
    } catch {
      // no manual edits
    }
    result = await diagramValues({ project, patch, id: ids[0], at });
  } finally {
    await server.close();
  }
  const text = JSON.stringify(result, null, 2) + '\n';
  if (out) {
    const file = path.resolve(projectDir, out);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    console.log(file);
  } else process.stdout.write(text);
  return result;
}

/** Writes figure files. Returns the paths written. */
export async function writeFigures(figures, { outDir, formats = ['svg', 'pdf'], dpi = 600 }) {
  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  let browser = null;
  try {
    for (const f of figures) {
      if (formats.includes('svg')) {
        const file = path.join(outDir, `${f.id}.svg`);
        fs.writeFileSync(file, f.svgOutline);
        files.push(file);
      }
      if (!formats.includes('pdf') && !formats.includes('png')) continue;
      browser ??= await launchBrowser();
      const tab = await browser.newPage();
      try {
        if (formats.includes('pdf')) {
          await tab.setContent(page(f.svgText), { waitUntil: 'load' });
          await tab.evaluate(() => document.fonts.ready);
          const file = path.join(outDir, `${f.id}.pdf`);
          // Chrome sizes pages in steps of 1/300 in and rounds up; set the exact size afterwards
          const pdf = await tab.pdf({ width: `${f.width + 1}mm`, height: `${f.height + 1}mm`, printBackground: true, pageRanges: '1' });
          fs.writeFileSync(file, await exactPageSize(pdf, f.width, f.height));
          files.push(file);
        }
        if (formats.includes('png')) {
          await tab.setContent(page(f.svgOutline), { waitUntil: 'load' });
          const cssPx = (mm) => (mm * 96) / 25.4;
          await tab.setViewport({ width: Math.ceil(cssPx(f.width)), height: Math.ceil(cssPx(f.height)), deviceScaleFactor: dpi / 96 });
          // photograph whole CSS pixels (Chrome rounds a fractional clip down), then keep
          // exactly the page: width_px = round(width_mm / 25.4 × dpi)
          const shot = await tab.screenshot({ clip: { x: 0, y: 0, width: Math.ceil(cssPx(f.width)), height: Math.ceil(cssPx(f.height)) } });
          const file = path.join(outDir, `${f.id}.png`);
          fs.writeFileSync(file, withDpi(await cropPng(Buffer.from(shot), Math.round((f.width / 25.4) * dpi), Math.round((f.height / 25.4) * dpi)), dpi));
          files.push(file);
        }
      } finally {
        await tab.close();
      }
    }
  } finally {
    await browser?.close();
  }
  return files;
}

/** `reelgraph figure` */
export async function runFigure({ projectDir, ids = [], format = 'svg,pdf', out = 'figures', dpi = 600, at, strict = false, draft = false }) {
  const formats = String(format)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const bad = formats.filter((f) => !FORMATS.includes(f));
  if (bad.length) throw new Error(`不支持的格式 ${bad.join('、')}，可用：${FORMATS.join('、')}`);
  if (!(dpi > 0)) throw new Error('--dpi 必须是正数');
  const figures = await loadFigures({ projectDir, ids, at });
  if (!figures.length) throw new Error('项目里没有图示（diagram 素材）');
  let failed = false;
  for (const f of figures) {
    for (const e of f.errors) console.error(`✗ ${f.id}：${e}`);
    for (const w of f.warnings) console.warn(`! ${f.id}：${w}`);
    for (const s of f.suggestions ?? []) console.log(`· ${f.id}（建议）：${s}`);
    if (f.errors.length || (strict && f.warnings.length)) failed = true;
  }
  // --draft: what can be drawn is written, as <id>-draft, the objects that failed left out
  const drafts = draft ? figures.filter((f) => f.errors.length && f.svgOutline).map((f) => ({ ...f, id: `${f.id}-draft`, errors: [] })) : [];
  if (failed && !drafts.length) {
    throw new Error(strict ? '有检查未通过（--strict），没有写出文件' : `有图示无法绘制，没有写出文件${draft ? '' : '（加 --draft 可以先导出画得出来的部分）'}`);
  }
  const files = await writeFigures([...figures.filter((f) => !f.errors.length && !(strict && f.warnings.length)), ...drafts], { outDir: path.resolve(projectDir, out), formats, dpi });
  for (const file of files) console.log(file);
  if (drafts.length) throw new Error(`有图示无法完整绘制，只写出了草图（缺少画不出来的对象）：${drafts.map((f) => f.id).join('、')}`);
  return { figures, files };
}

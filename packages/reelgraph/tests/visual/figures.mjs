/**
 * Figure export test: exports every figure of examples/figures as SVG, PDF and PNG
 * and checks them.
 *
 * - PNG: compared with tests/visual/golden/figure-<id>.png (300 dpi).
 * - PDF: one page of exactly the figure's size; vector only (no images); every font
 *   embedded as TrueType (no Type 3, no system font); text extractable.
 *   With poppler installed (pdftoppm, pdftotext), the PDF is also rasterised and
 *   compared with the PNG: text kept as text must land where the outlines are.
 * - SVG: no <text>, exact size in mm.
 *
 * Run by `npm run test:visual` after the video frames.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { loadFigures, writeFigures } from '../../scripts/figure.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const goldenDir = path.join(here, 'golden');
const resultDir = path.join(repo, 'test-results/visual');
const DPI = 300;
const MM = 72 / 25.4;
/** Share of 4×4 blocks that may differ (as for the video frames). */
const MAX_DIFF_RATIO = Number(process.env.VISUAL_MAX_DIFF ?? 0.005);

function shrink(png, k) {
  const w = Math.floor(png.width / k), h = Math.floor(png.height / k);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) sum += png.data[((y * k + dy) * png.width + x * k + dx) * 4 + c];
        out.data[(y * w + x) * 4 + c] = Math.round(sum / (k * k));
      }
  return out;
}

/** Blocks that differ between two images of (nearly) the same size; the smaller size is compared. */
function compare(a, b) {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const crop = (p) => {
    if (p.width === w && p.height === h) return p;
    const o = new PNG({ width: w, height: h });
    PNG.bitblt(p, o, 0, 0, w, h, 0, 0);
    return o;
  };
  const A = crop(a), B = crop(b);
  const diff = new PNG({ width: w, height: h });
  pixelmatch(A.data, B.data, diff.data, w, h, { threshold: 0.05 });
  const sa = shrink(A, 4), sb = shrink(B, 4);
  const bad = pixelmatch(sa.data, sb.data, null, sa.width, sa.height, { threshold: 0.05 });
  return { bad, limit: Math.round(sa.width * sa.height * MAX_DIFF_RATIO), diff };
}

/**
 * The PDF (rasterised by poppler) against the PNG (Chrome): two different rasterisers,
 * so anti-aliased edge pixels are ignored and the rest counted. Measured on the four
 * example figures at 300 dpi: aligned 0.000–0.050 % of pixels differ (glyph hinting
 * of small text); the PDF shifted by 1 px (0.085 mm) right or down 0.107–0.501 %.
 */
const RENDERER_MAX_RATIO = 0.00075;

function compareRenderers(a, b) {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const crop = (p) => {
    if (p.width === w && p.height === h) return p;
    const o = new PNG({ width: w, height: h });
    PNG.bitblt(p, o, 0, 0, w, h, 0, 0);
    return o;
  };
  const diff = new PNG({ width: w, height: h });
  const bad = pixelmatch(crop(a).data, crop(b).data, diff.data, w, h, { threshold: 0.3 });
  return { bad, limit: Math.round(w * h * RENDERER_MAX_RATIO), diff };
}

const has = (cmd) => {
  try {
    execFileSync(cmd, ['-v'], { stdio: 'ignore' });
    return true;
  } catch (err) {
    return err.code !== 'ENOENT';
  }
};

/** Structure of the PDF, read with pdf-lib: page size, images, fonts. */
async function inspectPdf(file) {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef } = await import('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(file));
  const ctx = doc.context;
  const get = (o) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const fonts = [];
  let images = 0;
  for (const [, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const type = obj.get(PDFName.of('Type'));
    const sub = obj.get(PDFName.of('Subtype'));
    if (sub === PDFName.of('Image')) images++;
    if (type === PDFName.of('Font') && sub && sub !== PDFName.of('Type0')) {
      const desc = get(obj.get(PDFName.of('FontDescriptor')));
      const embedded = desc instanceof PDFDict && ['FontFile', 'FontFile2', 'FontFile3'].some((k) => desc.has(PDFName.of(k)));
      fonts.push({ name: String(obj.get(PDFName.of('BaseFont')) ?? ''), subtype: String(sub), embedded, truetype: desc instanceof PDFDict && desc.has(PDFName.of('FontFile2')) });
    }
  }
  const pages = doc.getPages();
  const box = pages[0].getMediaBox();
  void PDFArray;
  return { pages: pages.length, width: box.width / MM, height: box.height / MM, images, fonts };
}

export async function checkFigures({ update = false } = {}) {
  const projectDir = path.join(repo, 'examples/figures');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'reelgraph-figures-'));
  const failures = [];
  const poppler = has('pdftoppm') && has('pdftotext');
  try {
    const figures = await loadFigures({ projectDir });
    for (const f of figures) {
      for (const e of f.errors) failures.push(`${f.id}: ${e}`);
      for (const w of f.warnings) failures.push(`${f.id}: ${w}`);
    }
    const ok = figures.filter((f) => !f.errors.length);
    await writeFigures(ok, { outDir: out, formats: ['svg', 'pdf', 'png'], dpi: DPI });
    for (const f of ok) {
      const problems = [];
      // SVG
      const svg = fs.readFileSync(path.join(out, `${f.id}.svg`), 'utf8');
      if (/<text/.test(svg)) problems.push('SVG 里有 <text>（应为轮廓）');
      if (!svg.includes(`width="${f.width}mm" height="${f.height}mm"`)) problems.push('SVG 尺寸不对');
      // PDF structure
      const pdfFile = path.join(out, `${f.id}.pdf`);
      const pdf = await inspectPdf(pdfFile);
      if (pdf.pages !== 1) problems.push(`PDF 有 ${pdf.pages} 页`);
      if (Math.abs(pdf.width - f.width) > 0.001 || Math.abs(pdf.height - f.height) > 0.001) {
        problems.push(`PDF 页面 ${pdf.width.toFixed(3)}×${pdf.height.toFixed(3)} mm，应为 ${f.width}×${f.height} mm`);
      }
      if (pdf.images) problems.push(`PDF 里有 ${pdf.images} 张位图（应全部是矢量）`);
      if (figureText(f).length && !pdf.fonts.length) problems.push('PDF 里没有字体（文字应保留为文字）');
      for (const font of pdf.fonts) {
        if (font.subtype.includes('Type3')) problems.push(`PDF 字体 ${font.name} 是 Type 3`);
        else if (!font.embedded || !font.truetype) problems.push(`PDF 字体 ${font.name} 没有以 TrueType 嵌入`);
        if (!/ReelGraph/.test(font.name)) problems.push(`PDF 用了不是自带的字体 ${font.name}`);
      }
      // PNG size
      const png = PNG.sync.read(fs.readFileSync(path.join(out, `${f.id}.png`)));
      const wpx = Math.round((f.width / 25.4) * DPI), hpx = Math.round((f.height / 25.4) * DPI);
      if (png.width !== wpx || png.height !== hpx) problems.push(`PNG ${png.width}×${png.height} px，应为 ${wpx}×${hpx}`);
      let transparent = 0;
      for (let i = 3; i < png.data.length; i += 4) if (png.data[i] !== 255) transparent++;
      if (transparent) problems.push(`PNG 有 ${transparent} 个不透明度不足的像素（应为白底）`);
      // PDF text and placement (poppler)
      if (poppler) {
        const text = execFileSync('pdftotext', ['-layout', pdfFile, '-'], { encoding: 'utf8' });
        const expected = [...new Set(figureText(f))];
        const missing = expected.filter((s) => !text.replace(/\s/g, '').includes(s.replace(/\s/g, '')));
        if (missing.length) problems.push(`PDF 里提取不到文字：${missing.join('、')}`);
        const base = path.join(out, `${f.id}-pdf`);
        execFileSync('pdftoppm', ['-r', String(DPI), '-png', '-singlefile', pdfFile, base]);
        const { bad, limit, diff } = compareRenderers(PNG.sync.read(fs.readFileSync(`${base}.png`)), png);
        console.log(`    PDF 栅格与 PNG 比较：不同的像素 ${bad}（上限 ${limit}）`);
        if (bad > limit) {
          fs.mkdirSync(resultDir, { recursive: true });
          fs.writeFileSync(path.join(resultDir, `figure-${f.id}-pdf-vs-png.png`), PNG.sync.write(diff));
          problems.push(`PDF 和 PNG 不一致（${bad} 个像素）：文字位置或字形不同`);
        }
      }
      // golden
      const golden = path.join(goldenDir, `figure-${f.id}.png`);
      if (update || !fs.existsSync(golden)) {
        fs.copyFileSync(path.join(out, `${f.id}.png`), golden);
        console.log(`  写入基准  figure-${f.id}`);
      } else {
        const ref = PNG.sync.read(fs.readFileSync(golden));
        if (ref.width !== png.width || ref.height !== png.height) problems.push(`和基准尺寸不同（基准 ${ref.width}×${ref.height}）`);
        else {
          const { bad, limit, diff } = compare(ref, png);
          if (bad > limit) {
            fs.mkdirSync(resultDir, { recursive: true });
            fs.copyFileSync(path.join(out, `${f.id}.png`), path.join(resultDir, `figure-${f.id}-actual.png`));
            fs.copyFileSync(golden, path.join(resultDir, `figure-${f.id}-expected.png`));
            fs.writeFileSync(path.join(resultDir, `figure-${f.id}-diff.png`), PNG.sync.write(diff));
            problems.push(`和基准不同：${bad} 个块（上限 ${limit}）`);
          }
        }
      }
      console.log(`  ${problems.length ? '✗' : '✓'} figure-${f.id}`);
      failures.push(...problems.map((p) => `figure-${f.id}: ${p}`));
    }
    if (!poppler) console.log('  （没有安装 poppler-utils，跳过 PDF 文字提取和栅格比较）');
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
  return failures;
}

/** Plain-text runs of a figure (outside formulas), from its text-mode SVG. */
function figureText(f) {
  return [...f.svgText.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) =>
    m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'),
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const failures = await checkFigures({ update: process.argv.includes('--update') });
  if (failures.length) {
    console.error(`\n图示导出检查失败：\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log('\n图示导出检查通过。');
}

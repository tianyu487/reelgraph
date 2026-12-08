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
 * - Video: a frame of the encoded MP4 (the oscillator at half speed, frame 75, so diagram
 *   time 1.25 s) against the static figure at 1.25 s rasterised in the same box. A decoy
 *   0.02 s off must fail the same thresholds, so the check is known to see the difference.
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
import { launchBrowser } from '../../scripts/render-core.mjs';
import { runRender } from '../../scripts/render.mjs';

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
 * so anti-aliased edge pixels are ignored and the rest counted. How small that count is
 * depends on how much text and fine line work a figure has, so it is measured against the
 * figure itself: the same comparison with the PNG moved by 1 px (0.085 mm) left, right, up
 * and down. The images as placed must match at least twice as well as the best of those
 * four: text that lands a pixel off fails. Measured at 300 dpi, differing pixels aligned /
 * best 1 px shift (ratio): oscillator 142 / 3382 (0.04), damped 297 / 1182 (0.25), incline
 * 4 / 1208 (0.00), track 415 / 1868 (0.22), pendulum 160 / 950 (0.17), fitting 1161 / 4420 (0.26).
 * (Before phase 5 the limit was a fixed 0.075 % of the area; the text-dense `fitting`
 * figure, correctly placed, exceeds that while a 1 px shift of it is four times worse.)
 */
const RENDERER_MAX_SHARE = 0.5;

/**
 * Ink pixels (darker than mid-grey) of one image with no ink within one pixel in the other, both ways.
 * Glyphs that a rasteriser placed a pixel off cost nothing; a misplacement of two pixels or more counts.
 */
function inkMisses(a, b) {
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const ink = (p, x, y) => {
    const k = (y * p.width + x) * 4;
    return 0.299 * p.data[k] + 0.587 * p.data[k + 1] + 0.114 * p.data[k + 2] < 128;
  };
  let misses = 0;
  for (const [p, q] of [[a, b], [b, a]])
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        if (!ink(p, x, y)) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) near = ink(q, x + dx, y + dy);
        if (!near) misses++;
      }
  return misses;
}

function compareRenderers(a, b) {
  const w = Math.min(a.width, b.width) - 2, h = Math.min(a.height, b.height) - 2;
  const cut = (p, dx, dy) => {
    const o = new PNG({ width: w, height: h });
    PNG.bitblt(p, o, dx, dy, w, h, 0, 0);
    return o;
  };
  const A = cut(a, 1, 1);
  const diff = new PNG({ width: w, height: h });
  const bad = pixelmatch(A.data, cut(b, 1, 1).data, diff.data, w, h, { threshold: 0.3 });
  const shifted = Math.min(
    ...[[0, 1], [2, 1], [1, 0], [1, 2]].map(([dx, dy]) => pixelmatch(A.data, cut(b, dx, dy).data, null, w, h, { threshold: 0.3 })),
  );
  return { bad, limit: Math.floor(shifted * RENDERER_MAX_SHARE), diff };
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
      // raster images only where the figure has pictures, one each, at their own pixel count
      const pictures = [...svg.matchAll(/<image x="\d+" y="\d+" width="(\d+)" height="(\d+)"/g)].map((m) => [Number(m[1]), Number(m[2])]);
      if (poppler && has('pdfimages')) {
        // Chrome puts images inside form XObjects: count them with pdfimages, which looks everywhere
        const list = execFileSync('pdfimages', ['-list', pdfFile], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean).map((l) => l.trim().split(/\s+/));
        const sizes = list.map((c) => [Number(c[3]), Number(c[4])]);
        if (sizes.length !== pictures.length) problems.push(`PDF 里有 ${sizes.length} 张位图，图中有 ${pictures.length} 幅图像（其余应全部是矢量）`);
        for (const [w, h] of pictures) if (!sizes.some(([a, b]) => a === w && b === h)) problems.push(`PDF 里没有 ${w}×${h} 像素的图像（图像被重新采样了）`);
      } else if (pdf.images > pictures.length) problems.push(`PDF 里有 ${pdf.images} 张位图（应全部是矢量）`);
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
      // micrograph: the 20 µm scale bar measured in the PNG. The layout decides where the 200 µm-wide image
      // sits (read from the SVG); the bar must be 20/200 of its width, end 2 mm inside its right edge, and
      // its 2 pt bar lie 2 mm above its bottom edge
      if (f.id === 'micrograph') {
        const px = (mm) => (mm / 25.4) * DPI;
        const m = /<svg x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" viewBox="0 0 1000 750"/.exec(svg);
        if (!m) throw new Error('micrograph：SVG 里找不到整幅图像');
        const [ix, iy, iw, ih] = m.slice(1).map(Number);
        const right = ix + iw - 2;
        const length = (iw * 20) / 200;
        const row = Math.floor(px(iy + ih - 2 - (2 * 25.4) / 72 / 2));
        let x0 = -1;
        let x1 = -1;
        for (let x = Math.floor(px(right - length - 3)); x < Math.ceil(px(right + 1)); x++) {
          const k = (row * png.width + x) * 4;
          if (png.data[k] > 250 && png.data[k + 1] > 250 && png.data[k + 2] > 250) {
            if (x0 < 0) x0 = x;
            x1 = x;
          }
        }
        const want = [px(right - length), px(right)];
        console.log(`    比例尺：${x1 - x0 + 1} 像素（应为 ${(want[1] - want[0]).toFixed(1)}），从 ${x0} 到 ${x1}`);
        if (Math.abs(x0 - want[0]) > 1 || Math.abs(x1 + 1 - want[1]) > 1) problems.push(`比例尺在 PNG 里是像素 ${x0}–${x1}，应为 ${want[0].toFixed(1)}–${want[1].toFixed(1)}`);
      }
      // PDF text and placement (poppler)
      if (poppler) {
        const text = execFileSync('pdftotext', ['-layout', pdfFile, '-'], { encoding: 'utf8' });
        const expected = [...new Set(figureText(f))];
        const missing = expected.filter((s) => !text.replace(/\s/g, '').includes(s.replace(/\s/g, '')));
        if (missing.length) problems.push(`PDF 里提取不到文字：${missing.join('、')}`);
        const base = path.join(out, `${f.id}-pdf`);
        execFileSync('pdftoppm', ['-r', String(DPI), '-png', '-singlefile', pdfFile, base]);
        const pdfPng = PNG.sync.read(fs.readFileSync(`${base}.png`));
        const { bad, limit, diff } = compareRenderers(pdfPng, png);
        console.log(`    PDF 栅格与 PNG 比较：不同的像素 ${bad}（上限 ${limit}：错开 1 像素时最少 ${limit * 2} 的一半）`);
        // a pixel off at 300 dpi may be the rasteriser rounding glyph positions (poppler snaps baselines,
        // glyph by glyph): then every ink pixel still has ink within one pixel, at 300 dpi and at twice
        // that. Measured on stats at 600 dpi: as placed 104 missing ink pixels, moved 1 px (0.042 mm) 8421,
        // 2 px 48065; the limit (half the 1-px-shift count at 300 dpi, 2688 there) catches both.
        let rounding = false;
        if (bad > limit) {
          const m1 = inkMisses(pdfPng, png);
          let m2 = Infinity;
          if (m1 <= limit) {
            const hi = path.join(out, 'hi');
            fs.mkdirSync(hi, { recursive: true });
            await writeFigures([f], { outDir: hi, formats: ['png'], dpi: 2 * DPI });
            execFileSync('pdftoppm', ['-r', String(2 * DPI), '-png', '-singlefile', pdfFile, path.join(hi, `${f.id}-pdf`)]);
            m2 = inkMisses(PNG.sync.read(fs.readFileSync(path.join(hi, `${f.id}-pdf.png`))), PNG.sync.read(fs.readFileSync(path.join(hi, `${f.id}.png`))));
          }
          rounding = m1 <= limit && m2 <= limit;
          console.log(`    逐像素有差别；允许 1 像素取整后：${DPI} dpi 缺 ${m1} 个墨点，${2 * DPI} dpi 缺 ${Number.isFinite(m2) ? m2 : '—'} 个${rounding ? '：是栅格化取整，不是位置偏差' : ''}`);
        }
        if (bad > limit && !rounding) {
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

/** Measured: same moment 48.3 dB and no large differences; 0.02 s off 22.9 dB and ~20 000. */
const VIDEO_MIN_PSNR = 40;
const VIDEO_MAX_BIG = 100;

/** The MP4 frame against the static figure of the same diagram time. */
export async function checkVideoFrame() {
  const projectDir = path.join(repo, 'examples/figures');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reelgraph-video-'));
  const failures = [];
  try {
    const mp4 = path.join(dir, 'video.mp4');
    await runRender({ projectDir, out: mp4 });
    process.stdout.write('\n');
    // layer box of the oscillator in examples/figures/video.tsx; speed 0.5: frame 75 shows t = 1.25 s
    const box = { x: 40, y: 20, w: 1200, h: 680 };
    const frame = 75;
    const t = (0.5 * frame) / 30;
    const still = path.join(dir, 'frame.png');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mp4, '-vf', `select=eq(n\\,${frame})`, '-vframes', '1', still]);
    const video = PNG.sync.read(fs.readFileSync(still));
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: video.width, height: video.height });
      const raster = async (at) => {
        const [figure] = await loadFigures({ projectDir, ids: ['oscillator'], at });
        const svg = figure.svgOutline.replace(/width="[^"]*mm" height="[^"]*mm"/, `width="${box.w}" height="${box.h}" preserveAspectRatio="xMidYMid meet"`);
        await page.setContent(
          `<!doctype html><html><body style="margin:0;background:#fff;overflow:hidden"><div style="position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px">${svg}</div></body></html>`,
        );
        return PNG.sync.read(await page.screenshot({ type: 'png' }));
      };
      const compareBox = (a, b) => {
        let se = 0;
        let big = 0;
        let n = 0;
        for (let y = box.y; y < box.y + box.h; y++)
          for (let x = box.x; x < box.x + box.w; x++) {
            const i = (y * a.width + x) * 4;
            for (let k = 0; k < 3; k++) {
              const d = a.data[i + k] - b.data[i + k];
              se += d * d;
              if (Math.abs(d) > 64) big++;
              n++;
            }
          }
        return { psnr: 10 * Math.log10((255 * 255) / (se / n)), big };
      };
      const same = compareBox(video, await raster(t));
      const decoy = compareBox(video, await raster(t + 0.02));
      const passes = (r) => r.psnr >= VIDEO_MIN_PSNR && r.big <= VIDEO_MAX_BIG;
      console.log(`    MP4 第 ${frame} 帧 vs 静态图 t = ${t} s：${same.psnr.toFixed(1)} dB，明显不同的值 ${same.big}；对照 t + 0.02 s：${decoy.psnr.toFixed(1)} dB，${decoy.big}`);
      if (!passes(same)) failures.push(`视频第 ${frame} 帧和同一时刻的静态图不一致（${same.psnr.toFixed(1)} dB，${same.big} 处明显不同）`);
      if (passes(decoy)) failures.push('对照（相差 0.02 s 的静态图）也通过了：这个比较分辨不出时刻，阈值需要重新测量');
    } finally {
      await browser.close();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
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
  console.log('\n视频帧与静态图：');
  failures.push(...(await checkVideoFrame()));
  if (failures.length) {
    console.error(`\n图示导出检查失败：\n  ${failures.join('\n  ')}`);
    process.exit(1);
  }
  console.log('\n图示导出检查通过。');
}

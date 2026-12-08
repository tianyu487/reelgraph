/**
 * Icon checks that need Chrome (run by the visual test):
 *  1. every icon of examples/figures and of the fixture draws exactly as its author wrote it after the
 *     sanitiser (compare.ts: the same pixels, at most 2/255 in a channel);
 *  2. the crop `reelgraph icons add` measured holds all the ink: the icon drawn with everything outside the
 *     crop painted over is the same as drawn whole.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import puppeteer from 'puppeteer-core';
import { createServer } from 'vite';
import { findChrome } from '../../scripts/render-core.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(here, '../..');
const figures = path.resolve(packageDir, '../../examples/figures/icons');

function svgFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...svgFiles(p));
    else if (e.name.endsWith('.svg')) out.push(p);
  }
  return out;
}

export async function checkIcons() {
  const failures = [];
  const server = await createServer({ configFile: false, root: packageDir, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false } });
  try {
    const { compareIcons } = await server.ssrLoadModule(path.join(here, 'compare.ts'));
    const icons = await server.ssrLoadModule(path.join(packageDir, 'src/core/diagram/icons.ts'));
    // 1. sanitised = original (the fixture's refused icons are left out: they never reach a figure)
    const files = [...svgFiles(figures), ...svgFiles(path.join(here, 'bioicons'))].filter((f) => {
      try {
        icons.sanitizeIcon(fs.readFileSync(f, 'utf8'));
        return true;
      } catch {
        return false;
      }
    });
    for (const r of await compareIcons(files)) {
      const ok = r.differing === 0;
      console.log(`  ${ok ? '✓' : '✗'} ${path.relative(packageDir, r.file)}：${ok ? '与原图逐像素相同' : `${r.differing} 个像素不同（最大差 ${r.maxDiff}）`}`);
      if (!ok) failures.push(`图标 ${path.basename(r.file)} 经过清理后与原图不同`);
    }
    // 2. the measured crops hold all the ink
    const list = JSON.parse(fs.readFileSync(path.join(figures, 'icons.json'), 'utf8'));
    const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      for (const [key, rec] of Object.entries(list)) {
        if (!rec.crop) continue;
        const clean = icons.sanitizeIcon(fs.readFileSync(path.join(figures, `${key}.svg`), 'utf8'));
        const [vx, vy, vw, vh] = clean.viewBox;
        const [cx, cy, cw, ch] = rec.crop;
        // drawn whole on a transparent page at another resolution than the measurement (3000 px): no pixel lying
        // wholly outside the crop may have any coverage (Chrome's coverage is exact, so a pixel without
        // geometry in it stays transparent)
        const s = 3000 / Math.max(vw, vh);
        const w = Math.ceil(vw * s);
        const h = Math.ceil(vh * s);
        const body = clean.markup.split(icons.ICON_ID).join('q');
        await page.setViewport({ width: w, height: h });
        await page.setContent(`<html><body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vx} ${vy} ${w / s} ${h / s}">${body}</svg></body></html>`, { waitUntil: 'load' });
        const png = PNG.sync.read(Buffer.from(await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } }))).data;
        const left = (cx - vx) * s;
        const right = (cx + cw - vx) * s;
        const top = (cy - vy) * s;
        const bottom = (cy + ch - vy) * s;
        let lost = 0;
        for (let y = 0; y < h; y++)
          for (let x = 0; x < w; x++) {
            const outside = x + 1 <= left || x >= right || y + 1 <= top || y >= bottom;
            if (outside && png[(y * w + x) * 4 + 3] > 0) lost++;
          }
        console.log(`  ${lost ? '✗' : '✓'} ${key} 的 crop ${rec.crop.join(' ')}：${lost ? `外面还有 ${lost} 个像素的颜色` : '框外没有颜色'}`);
        if (lost) failures.push(`图标 ${key} 的 crop 裁掉了画面`);
      }
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
  return failures;
}

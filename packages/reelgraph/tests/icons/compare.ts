/**
 * Draws each icon as its author wrote it and as sanitised, both in Chrome at the same size, and reports
 * how many pixels differ (by more than `tol` of 255 in a channel).
 * From the command line: npx vite-node tests/icons/run-compare.ts <list.json | file.svg …> [--out report.json]
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';
import puppeteer from 'puppeteer-core';
import { ICON_ID, sanitizeIcon } from '../../src/core/diagram/icons';
// @ts-expect-error plain JS module
import { findChrome } from '../../scripts/render-core.mjs';

export interface Comparison {
  file: string;
  width: number;
  height: number;
  /** Pixels whose colour differs by more than `tol` in some channel (0–255). */
  differing: number;
  /** The largest channel difference. */
  maxDiff: number;
}

export async function compareIcons(files: string[], size = 256, tol = 2): Promise<Comparison[]> {
  const browser = await puppeteer.launch({ executablePath: findChrome(), headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const out: Comparison[] = [];
  try {
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8');
      const clean = sanitizeIcon(raw);
      const [, , vw, vh] = clean.viewBox;
      // without a viewBox the file has no scale of its own: both are drawn at its own size (1 unit = 1 px)
      const own = !/^<svg[^>]*\sviewBox=/.test(raw.replace(/^[\s\S]*?(?=<svg[\s>])/, ''));
      const s = own ? 1 : size / Math.max(vw, vh);
      const w = own ? vw : Math.max(1, Math.round(vw * s));
      const h = own ? vh : Math.max(1, Math.round(vh * s));
      // (a file without viewBox stays without one: a viewBox at a fractional size moves the edge pixels)
      const ours = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"${own ? '' : ` viewBox="${clean.viewBox.join(' ')}"`}>${clean.markup.split(ICON_ID).join('q')}</svg>`;
      // each drawn as an <img> (no scripts, no outside loads: as in a document) and screenshotted
      const shot = async (svg: string) => {
        await page.setViewport({ width: Math.ceil(w), height: Math.ceil(h) });
        await page.setContent(`<html><body style="margin:0;background:#fff"><img style="display:block" width="${w}" height="${h}" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}"></body></html>`, { waitUntil: 'load' });
        await page.evaluate(() => document.querySelector('img')!.decode().catch(() => {}));
        return PNG.sync.read(Buffer.from(await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: Math.ceil(w), height: Math.ceil(h) } }))).data;
      };
      const p = await shot(raw);
      const q = await shot(ours);
      let differing = 0;
      let maxDiff = 0;
      for (let i = 0; i < p.length; i += 4) {
        const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2]));
        if (d > tol) differing++;
        if (d > maxDiff) maxDiff = d;
      }
      const r = { differing, maxDiff };
      out.push({ file, width: w, height: h, ...r });
    }
  } finally {
    await browser.close();
  }
  return out;
}

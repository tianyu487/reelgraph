#!/usr/bin/env node
/**
 * Visual regression test: renders frames of examples/demo and compares them
 * with the reference images in tests/visual/golden, then exports the figures of
 * examples/figures and checks them (see figures.mjs).
 *
 *   npm run test:visual              compare
 *   npm run test:visual -- --update  replace the references with the current render
 *
 * One frame per scene and one in the middle of every transition. The demo is
 * copied to a temporary folder first, so local canvas edits do not count.
 * Frames are compared as averages of small pixel blocks, so the slightly different
 * text anti-aliasing of other machines passes; anything above the limit fails, and a
 * diff image is written to test-results/visual.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';
import { openRenderPage } from '../../scripts/render-core.mjs';
import { createProjectServer } from '../../scripts/vite-config.mjs';
import { copyDemo, repoDir as repo } from '../demo-copy.mjs';
import { checkFigures, checkVideoFrame } from './figures.mjs';
import { checkIcons } from '../icons/check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const goldenDir = path.join(here, 'golden');
const resultDir = path.join(repo, 'test-results/visual');
const update = process.argv.includes('--update');

/**
 * How far apart two colours may be and still count as the same (pixelmatch's scale).
 * At the default 0.1 a crossfade at 40% instead of 50% opacity went unnoticed; 0.05 catches it.
 */
const PIXEL_THRESHOLD = 0.05;
/**
 * Frames are compared as averages of BLOCK×BLOCK pixel squares. On Linux the export
 * pins text rendering, so the same Chrome version gives identical frames; elsewhere,
 * or with another Chrome, text edges differ a little, and averaging evens that out.
 * A moved, missing or recoloured element still changes whole blocks.
 */
const BLOCK = 4;
/**
 * Share of blocks that may differ before the test fails. Measured on the demo:
 * a title moved by 3 px changes 1.1% of blocks, a crossfade at the wrong opacity 4.9%.
 */
const MAX_DIFF_RATIO = Number(process.env.VISUAL_MAX_DIFF ?? 0.005);

/** Which frames to check, by name. */
function pickFrames(scenes) {
  const out = [];
  scenes.forEach((s, i) => {
    const overlapOut = scenes[i + 1]?.overlap ?? 0;
    const free = s.duration - s.overlap - overlapOut;
    out.push({ name: `scene-${s.id}`, frame: s.start + s.overlap + Math.floor(free * 0.7) });
    if (s.overlap > 0) out.push({ name: `transition-${s.id}`, frame: s.start + Math.floor(s.overlap / 2) });
  });
  return out;
}

/** Average k×k blocks: anti-aliasing noise on glyph edges evens out, real changes stay. */
function shrink(png, k) {
  const w = Math.floor(png.width / k), h = Math.floor(png.height / k);
  const out = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < k; dy++)
          for (let dx = 0; dx < k; dx++) sum += png.data[((y * k + dy) * png.width + x * k + dx) * 4 + c];
        out.data[(y * w + x) * 4 + c] = Math.round(sum / (k * k));
      }
  return out;
}

async function main() {
  const project = copyDemo('reelgraph-visual-');
  const server = await createProjectServer(project, { port: 0, host: '127.0.0.1' });
  await server.listen();
  const { browser, page, info } = await openRenderPage(`http://127.0.0.1:${server.httpServer.address().port}`);
  fs.mkdirSync(goldenDir, { recursive: true });
  fs.rmSync(resultDir, { recursive: true, force: true });
  const failures = [];
  try {
    const frames = pickFrames(await page.evaluate(() => window.__reel.scenes));
    const limit = Math.round(Math.floor(info.width / BLOCK) * Math.floor(info.height / BLOCK) * MAX_DIFF_RATIO);
    for (const { name, frame } of frames) {
      await page.evaluate((f) => window.__reel.setFrame(f), frame);
      const shot = await page.screenshot({ type: 'png' });
      const golden = path.join(goldenDir, `${name}.png`);
      if (update || !fs.existsSync(golden)) {
        fs.writeFileSync(golden, shot);
        console.log(`  写入基准  ${name}（第 ${frame} 帧）`);
        continue;
      }
      const a = PNG.sync.read(fs.readFileSync(golden));
      const b = PNG.sync.read(shot);
      if (a.width !== b.width || a.height !== b.height) {
        failures.push(`${name}: 尺寸不同（基准 ${a.width}×${a.height}，现在 ${b.width}×${b.height}）`);
        continue;
      }
      const diff = new PNG({ width: a.width, height: a.height });
      const raw = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: PIXEL_THRESHOLD });
      const sa = shrink(a, BLOCK);
      const sb = shrink(b, BLOCK);
      const bad = pixelmatch(sa.data, sb.data, null, sa.width, sa.height, { threshold: PIXEL_THRESHOLD });
      const status = bad > limit ? '✗' : '✓';
      console.log(
        `  ${status} ${name.padEnd(22)} 第 ${String(frame).padStart(3)} 帧  不同的块 ${String(bad).padStart(4)}（上限 ${limit}），不同像素 ${raw}`,
      );
      if (bad > limit) {
        fs.mkdirSync(resultDir, { recursive: true });
        fs.writeFileSync(path.join(resultDir, `${name}-actual.png`), shot);
        fs.copyFileSync(golden, path.join(resultDir, `${name}-expected.png`));
        fs.writeFileSync(path.join(resultDir, `${name}-diff.png`), PNG.sync.write(diff));
        failures.push(`${name}: ${bad} 个块不同`);
      }
    }
    const warnings = await page.evaluate(() => window.__reel.warnings);
    if (warnings.length) failures.push(...warnings.map((w) => `导出警告：${w}`));
  } finally {
    await browser.close();
    await server.close();
    fs.rmSync(project, { recursive: true, force: true });
  }
  console.log('\n图示（examples/figures）：');
  failures.push(...(await checkFigures({ update })));
  console.log('\n图标（清理前后逐像素比较，crop 不裁掉画面）：');
  failures.push(...(await checkIcons()));
  console.log('\n视频帧与静态图：');
  failures.push(...(await checkVideoFrame()));
  if (failures.length) {
    console.error(`\n画面比对失败：\n  ${failures.join('\n  ')}\n差异图在 ${resultDir}。如果改动是有意的，运行 npm run test:visual -- --update 更新基准。`);
    process.exit(1);
  }
  console.log(update ? '\n基准图已更新。' : '\n画面比对通过。');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import { expect, test } from '@playwright/test';
import {
  canvas,
  center,
  currentFrame,
  drag,
  openEditor,
  panelTitle,
  row,
  sceneTab,
  source,
  tab,
  writeSource,
} from './helpers';

test.beforeEach(async ({ page }) => openEditor(page));

test.describe('subtitles', () => {
  const cues = () => canvas().assets?.subs?.cues ?? {};

  test('a line on the timeline is moved and trimmed by dragging, in whole frames', async ({ page }) => {
    await tab(page, '画面');
    await sceneTab(page, '开场');
    const cue = page.locator('.tl-cue').first();
    const perSecond = (await page.locator('.tl-ruler').boundingBox())!.width / 3.5; // the intro is 3.5 s

    await cue.click(); // a click puts the playhead on the line (0.4 s = frame 12)
    expect(await currentFrame(page)).toBe(12);

    const body = await center(cue);
    await drag(page, body, { x: body.x + perSecond * 0.5, y: body.y });
    await expect.poll(cues).toEqual({ 400: null, 900: { end: 3.3, text: '画面和时间轴写在代码里' } });

    let box = (await cue.boundingBox())!;
    await drag(page, { x: box.x + box.width - 2, y: box.y + box.height / 2 }, { x: box.x + box.width - 2 - perSecond * 0.3, y: box.y + box.height / 2 });
    box = (await cue.boundingBox())!;
    await drag(page, { x: box.x + 2, y: box.y + box.height / 2 }, { x: box.x + 2 + perSecond * 0.2, y: box.y + box.height / 2 });
    await expect.poll(cues).toEqual({ 400: null, 1100: { end: 3, text: '画面和时间轴写在代码里' } });
  });

  test('an .srt file is imported into a new subtitle node', async ({ page }) => {
    await page.locator('.flow-toolbar .btn', { hasText: '字幕' }).click();
    await page.locator('.inspector input[type=file]').setInputFiles({
      name: 'talk.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from('1\n00:00:00,200 --> 00:00:01,500\n第一句\n\n2\n00:00:01,800 --> 00:00:03,000\n第二句\n'),
    });
    await expect.poll(() => canvas().assets?.captions?.cues).toEqual({
      200: { end: 1.5, text: '第一句' },
      1800: { end: 3, text: '第二句' },
    });
  });
});

test('baking writes the edits into video.tsx and empties the canvas layer', async ({ page }) => {
  await tab(page, '画面');
  await sceneTab(page, '开场');
  await row(page, 'title').click();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
  await expect.poll(() => canvas().scenes?.intro?.layers?.title?.x).toBe(99);

  await tab(page, '调整记录');
  await page.locator('.stat-row .btn', { hasText: '固化到代码' }).click();
  await page.locator('.modal .btn', { hasText: '写入 1 处' }).click();

  // the page reloads with the new code and says what happened
  await expect(page.locator('.banner-ok')).toContainText('已把 1 处手动调整写进 video.tsx', { timeout: 15_000 });
  // the page reloads as soon as video.tsx is written; bake writes canvas.json once it has
  // re-evaluated the new code, a moment later
  await expect.poll(canvas).toEqual({});
  expect(source()).toContain('x: 99, y: 206, w: 1088, h: 230,');
  await tab(page, '画面');
  await sceneTab(page, '开场');
  const box = (await page.locator('[data-layer="title"]').boundingBox())!;
  expect(box.x).toBeGreaterThan(0); // still drawn, at the baked position
});

test('saving video.tsx reloads the editor where it was', async ({ page }) => {
  await tab(page, '画面');
  await sceneTab(page, '数据图表');
  await page.keyboard.press('.');
  await page.keyboard.press('.');
  const frame = await currentFrame(page);
  await row(page, 'heading').click();

  writeSource(source().replace("dataHeading: text('数据驱动的画面')", "dataHeading: text('数据驱动的画面！')"));
  await expect(page.locator('[data-layer="heading"]')).toHaveText('数据驱动的画面！', { timeout: 15_000 });
  await expect(page.locator('.tab.is-active')).toHaveText('画面');
  await expect(page.locator('.scene-tab.is-active')).toContainText('数据图表');
  expect(await currentFrame(page)).toBe(frame);
  await expect(panelTitle(page)).toHaveText('heading');
});

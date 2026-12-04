import { expect, test } from '@playwright/test';
import {
  canvas,
  center,
  currentFrame,
  drag,
  field,
  openEditor,
  panelTitle,
  row,
  sceneTab,
  stageScale,
  tab,
} from './helpers';

test.beforeEach(async ({ page }) => {
  await openEditor(page);
  await tab(page, '画面');
  await sceneTab(page, '开场');
});

const title = () => canvas().scenes?.intro?.layers?.title;

test('dragging a layer moves it by the same distance; undo and redo', async ({ page }) => {
  const scale = await stageScale(page);
  const start = await center(page.locator('[data-layer="title"]'));
  // Alt: no snapping, so the distance is exact
  await drag(page, start, { x: start.x + 60, y: start.y + 40 }, ['Alt']);
  await expect.poll(() => title()?.x).toBeDefined();
  expect(title().x).toBeCloseTo(96 + 60 / scale, -0.5);
  expect(title().y).toBeCloseTo(206 + 40 / scale, -0.5);
  expect(title().keyframes).toBeUndefined(); // a still layer stays still

  await page.keyboard.press('Control+z');
  await expect.poll(canvas).toEqual({});
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => title()?.x).toBeGreaterThan(96);
});

test('resizing from a corner keeps the opposite corner in place', async ({ page }) => {
  await row(page, 'title').click();
  const scale = await stageScale(page);
  const handle = page.locator('.hit.is-selected .handle-resize').nth(7); // bottom right
  const from = await center(handle);
  await drag(page, from, { x: from.x + 50, y: from.y + 30 });
  await expect.poll(() => title()?.w).toBeDefined();
  expect(title().x ?? 96).toBe(96);
  expect(title().y ?? 206).toBe(206);
  expect(title().w).toBeCloseTo(1088 + 50 / scale, -0.5);
  expect(title().h).toBeCloseTo(230 + 30 / scale, -0.5);
});

test('arrow keys nudge by 1 px, with Shift by 10', async ({ page }) => {
  await row(page, 'title').click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(title).toMatchObject({ x: 97, y: 216 });
});

test('typing in the panel changes the text on the stage', async ({ page }) => {
  await row(page, 'title').click();
  await page.locator('#inspector-text').fill('改过的标题');
  await expect(page.locator('[data-layer="title"]')).toHaveText('改过的标题');
  await expect.poll(() => canvas().assets?.title?.text).toBe('改过的标题');
});

test.describe('keyframes', () => {
  test('dragging at another frame adds a keyframe, and the layer moves in between', async ({ page }) => {
    await row(page, 'title').click();
    await page.locator('.key-add').click(); // a keyframe where the playhead is
    await expect.poll(() => Object.keys(title()?.keyframes ?? {}).length).toBe(1);
    const [first] = Object.keys(title().keyframes).map(Number);

    // 20 frames later, drag the layer: that records a second keyframe
    for (let i = 0; i < 20; i++) await page.keyboard.press('.');
    const at = await center(page.locator('[data-layer="title"]'));
    await drag(page, at, { x: at.x + 100, y: at.y }, ['Alt']);
    await expect.poll(() => Object.keys(title()?.keyframes ?? {}).length).toBe(2);
    const keys = Object.keys(title().keyframes).map(Number).sort((a, b) => a - b);
    expect(keys).toEqual([first, first + 20]);
    const end = title().keyframes[keys[1]].x;
    expect(end).toBeGreaterThan(96 + 50);

    // halfway between them, the default easing is exactly halfway
    for (let i = 0; i < 10; i++) await page.keyboard.press(',');
    // the field shows the pose after the next render, so wait for it
    await expect
      .poll(async () => Number(await field(page, 'X').locator('input').inputValue()))
      .toBeCloseTo((96 + end) / 2, -0.5);

    // the second diamond on the timeline can be dragged to another time
    const diamond = row(page, 'title').locator('.tl-key').nth(1);
    const from = await center(diamond);
    const ruler = (await page.locator('.tl-ruler').boundingBox())!;
    const perFrame = ruler.width / 105;
    await drag(page, from, { x: from.x + perFrame * 10, y: from.y });
    await expect.poll(() => Object.keys(title()?.keyframes ?? {}).map(Number).sort((a, b) => a - b)).toEqual([first, first + 30]);
  });

  test('a keyframe gets an easing from the list', async ({ page }) => {
    await row(page, 'title').click();
    await page.locator('.key-add').click();
    for (let i = 0; i < 15; i++) await page.keyboard.press('.');
    await page.locator('.key-add').click();
    await page.locator('.key-list li').nth(1).locator('select').selectOption('outBack');
    await expect.poll(() => Object.values(title()?.keyframes ?? {}).map((k: any) => k.ease ?? '-')).toEqual(['-', 'outBack']);
  });

  test('stepping with , and . moves the playhead one frame', async ({ page }) => {
    const before = await currentFrame(page);
    await page.keyboard.press('.');
    await page.keyboard.press('.');
    await page.keyboard.press(',');
    expect(await currentFrame(page)).toBe(before + 1);
    await expect(panelTitle(page)).toBeVisible();
  });
});

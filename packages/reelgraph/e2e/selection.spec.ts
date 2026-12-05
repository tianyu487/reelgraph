import { expect, test, type Page } from '@playwright/test';
import { canvas, center, drag, openEditor, panelKicker, panelTitle, row, sceneTab, stageScale, tab } from './helpers';

test.beforeEach(async ({ page }) => {
  await openEditor(page);
  await tab(page, '画面');
  await sceneTab(page, '开场');
});

const intro = () => canvas().scenes?.intro?.layers ?? {};

/** Pick layers from the timeline: the first plainly, the rest with Shift. */
async function pick(page: Page, ...ids: string[]) {
  await row(page, ids[0]).click();
  for (const id of ids.slice(1)) await row(page, id).click({ modifiers: ['Shift'] });
}

/** A point on the stage in video pixels. */
async function stagePoint(page: Page, x: number, y: number) {
  const frame = (await page.locator('.stage-frame').boundingBox())!;
  const scale = await stageScale(page);
  return { x: frame.x + x * scale, y: frame.y + y * scale };
}

test('several layers line up with each other', async ({ page }) => {
  await pick(page, 'kicker', 'title', 'subtitle');
  await expect(panelTitle(page)).toHaveText('3 个图层');
  await page.locator('.inspector button[title="右对齐"]').click();
  // the widest (title, 96 + 1088) sets the right edge
  await expect.poll(intro).toMatchObject({ kicker: { x: 584 }, subtitle: { x: 184 } });
  expect(intro().title).toBeUndefined();
});

test('one layer lines up with the frame', async ({ page }) => {
  await pick(page, 'subtitle');
  await page.locator('.inspector button[title="水平居中"]').click();
  await expect.poll(() => intro().subtitle?.x).toBe(140); // (1280 - 1000) / 2
});

test('a box drawn from the background selects what it touches, never the background', async ({ page }) => {
  await drag(page, await stagePoint(page, 50, 140), await stagePoint(page, 700, 300));
  await expect(panelTitle(page)).toHaveText('2 个图层');
  await expect(page.locator('.inspector .link-list')).toContainText('kicker');
  await expect(page.locator('.inspector .link-list')).toContainText('title');
  await page.keyboard.press('Control+a');
  await expect(panelTitle(page)).toHaveText('3 个图层');
});

test('a group is picked as a whole; Alt picks one member', async ({ page }) => {
  await pick(page, 'kicker', 'title');
  await page.keyboard.press('Control+g');
  await expect.poll(intro).toMatchObject({ kicker: { group: 'g1' }, title: { group: 'g1' } });
  await page.keyboard.press('Escape');

  const onTitle = await center(page.locator('[data-layer="title"]'));
  await page.mouse.click(onTitle.x, onTitle.y);
  await expect(panelKicker(page)).toContainText('编组 g1');

  // dragging one member moves both (no Alt here: Alt would pick just the one member)
  await drag(page, onTitle, { x: onTitle.x + 40, y: onTitle.y + 20 });
  await page.keyboard.press('Escape');
  await expect.poll(() => intro().kicker?.x).toBeGreaterThan(96);
  expect(intro().title.x - 96).toBe(intro().kicker.x - 96);

  const again = await center(page.locator('[data-layer="title"]'));
  await page.keyboard.down('Alt');
  await page.mouse.click(again.x, again.y);
  await page.keyboard.up('Alt');
  await expect(panelTitle(page)).toHaveText('title');

  await pick(page, 'kicker', 'title');
  await page.keyboard.press('Control+Shift+g');
  await expect.poll(() => intro().kicker?.group).toBeUndefined();
});

test('a locked layer cannot be picked on the stage or deleted', async ({ page }) => {
  await row(page, 'subtitle').locator('.tl-lock').click();
  await expect.poll(() => intro().subtitle?.locked).toBe(true);

  await page.keyboard.press('Escape');
  const on = await center(page.locator('[data-layer="subtitle"]'));
  await page.mouse.click(on.x, on.y);
  await expect(panelTitle(page)).not.toHaveText('subtitle'); // the click went through to what is behind

  await row(page, 'subtitle').click();
  await page.keyboard.press('Delete');
  await page.waitForTimeout(400);
  expect(intro().subtitle).toEqual({ locked: true }); // still there, not deleted
});

test('the corner of a selection scales it proportionally around the opposite corner', async ({ page }) => {
  await pick(page, 'kicker', 'title', 'subtitle');
  const box = page.locator('.group-box');
  const before = (await box.boundingBox())!;
  const handle = await center(box.locator('.handle-resize').nth(2)); // bottom right
  await drag(page, handle, { x: before.x + before.width * 0.7, y: before.y + before.height * 0.7 });
  const after = (await box.boundingBox())!;
  expect(after.x).toBeCloseTo(before.x, 0);
  expect(after.y).toBeCloseTo(before.y, 0);
  expect(after.width / before.width).toBeCloseTo(0.7, 2);
  expect(after.height / before.height).toBeCloseTo(0.7, 2);
  await expect.poll(() => [intro().kicker?.scale, intro().title?.scale, intro().subtitle?.scale]).toEqual([0.7, 0.7, 0.7]);
});

test('the round handle turns a selection around its centre, in 15° steps with Shift', async ({ page }) => {
  await pick(page, 'kicker', 'title', 'subtitle');
  const box = (await page.locator('.group-box').boundingBox())!;
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const handle = await center(page.locator('.group-box .rotate-handle'));
  // from straight above the centre to straight right of it: a quarter turn
  await drag(page, handle, { x: middle.x + (middle.y - handle.y), y: middle.y + 2 }, ['Shift']);
  await expect.poll(() => [intro().kicker?.rotation, intro().title?.rotation, intro().subtitle?.rotation]).toEqual([90, 90, 90]);
  const turned = (await page.locator('.group-box').boundingBox())!;
  expect(turned.x + turned.width / 2).toBeCloseTo(middle.x, 0);
  expect(turned.y + turned.height / 2).toBeCloseTo(middle.y, 0);
  // one gesture, one undo step
  await page.keyboard.press('Control+z');
  await expect.poll(canvas).toEqual({});
});

test('with the full-frame background selected, a click still picks the layer above it; a drag moves the background', async ({ page }) => {
  await pick(page, 'backdrop');
  await expect(panelTitle(page)).toHaveText('backdrop');
  // the selected background is drawn on top (for its handles); clicking the title picks the title
  const onTitle = await stagePoint(page, 300, 300);
  await page.mouse.click(onTitle.x, onTitle.y);
  await expect(panelTitle(page)).toHaveText('title');
  expect(intro().backdrop).toBeUndefined();
  // a click where nothing lies above keeps the background
  await pick(page, 'backdrop');
  const empty = await stagePoint(page, 1200, 680);
  await page.mouse.click(empty.x, empty.y);
  await expect(panelTitle(page)).toHaveText('backdrop');
  // dragging it still moves it
  await drag(page, empty, { x: empty.x + 30, y: empty.y });
  await expect.poll(() => intro().backdrop?.x).toBeGreaterThan(0);
});

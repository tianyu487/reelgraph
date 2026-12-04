import { expect, test } from '@playwright/test';
import { canvas, center, drag, field, openEditor, panelKicker, tab } from './helpers';

test.beforeEach(async ({ page }) => openEditor(page));

const node = (id: string) => `.react-flow__node[data-id="${id}"]`;

test('shows the demo as nodes, with the output summing up the sequence', async ({ page }) => {
  expect(await page.locator('.react-flow__node').count()).toBeGreaterThan(20);
  await expect(page.locator(node('output'))).toContainText('6 个场景');
  await expect(page.locator(node('output'))).toContainText('19.60s');
  // one label per transition on the wires between scenes
  await expect(page.locator('.react-flow__edge-text')).toHaveCount(5);
});

test('wiring a new text node into a scene makes it a layer of that scene', async ({ page }) => {
  await page.locator('.flow-toolbar .btn', { hasText: '文本' }).click();
  const from = await center(page.locator(`${node('asset:text')} .react-flow__handle.source`));
  const to = await center(page.locator(`${node('scene:how')} .react-flow__handle[data-handleid="layers"]`));
  await drag(page, from, to);
  await expect.poll(() => canvas().assets?.text).toEqual({ type: 'text', text: '新文本' });
  await expect.poll(() => canvas().scenes?.how?.layers?.text?.asset).toBe('text');
});

test('only sound and subtitles can be wired to the output', async ({ page }) => {
  const tracksHandle = `${node('output')} .react-flow__handle[data-handleid="tracks"]`;
  // a video: refused
  await drag(page, await center(page.locator(`${node('asset:clip')} .react-flow__handle.source`)), await center(page.locator(tracksHandle)));
  await page.waitForTimeout(400);
  expect(canvas().tracks).toBeUndefined();
  // a new audio node: accepted as a whole-video track
  await page.locator('.flow-toolbar .btn', { hasText: '音频' }).click();
  await drag(page, await center(page.locator(`${node('asset:audio')} .react-flow__handle.source`)), await center(page.locator(tracksHandle)));
  await expect.poll(() => canvas().tracks?.audio).toEqual({ asset: 'audio' });
});

test('a transition is set from the wire between two scenes', async ({ page }) => {
  // the whole badge on the wire, as a user would click it
  await page.locator('.react-flow__edge-textwrapper', { hasText: '淡化' }).click();
  await expect(panelKicker(page)).toContainText('场景');
  await field(page, '方式').locator('select').selectOption('slideUp');
  await expect.poll(() => canvas().scenes?.how?.transition?.type).toBe('slideUp');
  // a hard cut removes the 0.5 s overlap, so the video gets longer
  await field(page, '方式').locator('select').selectOption('none');
  await expect.poll(() => canvas().scenes?.how?.transition).toBeNull();
  await expect(page.locator(node('output'))).toContainText('20.10s');
});

test('the preview plays the whole video and marks the transitions', async ({ page }) => {
  await tab(page, '预览');
  await expect(page.locator('.preview-transition')).toHaveCount(5);
  await expect(page.locator('.timecode')).toContainText('0.00s');
  await page.locator('.transport .btn-icon').click();
  await page.waitForTimeout(1200);
  await page.locator('.transport .btn-icon').click();
  const shown = Number(/([\d.]+)s/.exec((await page.locator('.timecode').textContent())!)![1]);
  expect(shown).toBeGreaterThan(0.5);
  expect(shown).toBeLessThan(3);
});

/**
 * The AI and diagrams (phase 4), with the scripted model in e2e/mock-model.mjs:
 * - one sentence gives a spring oscillator and its animation; the model's first
 *   version has ranges in which the spring is crushed, the automatic check hands
 *   that back with the parameter values, and the model fixes it before the editor
 *   reloads; the result passes every check;
 * - the AI then changes a value the user had adjusted by hand: the editor asks
 *   which one to keep instead of silently keeping either.
 * Runs on the demo copy and puts it back as it was afterwards.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { canvas, openEditor, projectDir, source, tab, writeSource } from './helpers';

const panel = (page: Page) => page.locator('.ai-panel');
const oscFile = path.join(projectDir, 'oscillator.ts');
const original = source();

test.describe.configure({ mode: 'serial' });

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/ai/reset')).ok()).toBe(true);
});

test.afterAll(() => {
  writeSource(original);
  fs.rmSync(oscFile, { force: true });
  fs.writeFileSync(path.join(projectDir, 'canvas.json'), '{}\n');
});

async function ask(page: Page, text: string) {
  await panel(page).getByLabel('给 AI 的消息').fill(text);
  await panel(page).getByRole('button', { name: '发送' }).click();
}

test('one sentence gives a spring oscillator and its animation that pass every check', async ({ page }) => {
  await openEditor(page);
  let loads = 0;
  page.on('load', () => loads++);
  await page.getByRole('button', { name: 'AI 助手' }).click();
  await ask(page, '绘制弹簧振子并生成简谐振动动画');

  // the first version is caught (in its ranges the spring can be crushed), fixed, checked again,
  // and only then the editor reloads
  const failed = panel(page).locator('.ai-check-failed');
  await expect(failed).toContainText('自动检查发现问题', { timeout: 30_000 });
  await expect(panel(page).locator('.ai-check')).toContainText('检查通过：7 个场景', { timeout: 60_000 });
  await expect.poll(() => loads, { timeout: 20_000 }).toBeGreaterThan(0);
  // what the check reported (read after the reload, which would close an open detail)
  await failed.locator('.ai-more').click();
  await expect(panel(page).locator('.ai-detail')).toContainText('图示 oscillator：在取值范围内检查未通过');
  await expect(panel(page).locator('.ai-detail')).toContainText(/L0 = [\d.]+ cm.*A = [\d.]+ cm|A = [\d.]+ cm.*L0 = [\d.]+ cm/);
  await expect(panel(page).locator('.ai-detail')).toContainText('最大压缩时弹簧不被压穿');
  const osc = fs.readFileSync(oscFile, 'utf8');
  expect(osc).toContain("A: param(0.03, 'm', { min: 0, max: 0.04");
  expect(osc).toContain("L0: param(0.06, 'm', { min: 0.06");
  expect(source()).toContain("'motion', 'outro', 'spring']");
  await expect(panel(page).locator('.ai-assistant').last()).toContainText('已把取值范围改为 A ≤ 4 cm、L0 ≥ 6 cm');

  // the editor shows it, and its own checks agree: now, over the animation, over the ranges
  await expect(page.locator('.tab', { hasText: '图示' })).toBeVisible({ timeout: 20_000 });
  await tab(page, '图示');
  await expect(page.locator('.diagram-title')).toHaveText('弹簧振子');
  // the diagram itself: A is a parameter like the others
  await expect(page.locator('[data-param="A"] .badge', { hasText: '关键帧' })).toHaveCount(0);
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 20_000 });
  // as the video shows it: half speed, A animated by the layer's keyframes
  await page.getByLabel('编辑的对象').selectOption({ label: '视频图层：弹簧振子 › figure' });
  await expect(page.locator('[data-param="A"] .badge', { hasText: '关键帧' })).toBeVisible();
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  await expect(page.locator('.check-good', { hasText: '整段时间内都通过' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 20_000 });
});

test('when the AI changes a value adjusted by hand, the editor asks which one to keep', async ({ page }) => {
  // the user set the amplitude to 2.5 cm by hand (against the code's 3 cm)
  fs.writeFileSync(
    path.join(projectDir, 'canvas.json'),
    JSON.stringify({ assets: { oscillator: { params: { A: { value: 0.025 } } } }, $codeAtEdit: { 'assets/oscillator/params/A/value': 0.03 } }),
  );
  await openEditor(page, { keepCanvas: true });
  await expect(page.locator('.banner-conflict')).toHaveCount(0);

  await page.getByRole('button', { name: 'AI 助手' }).click();
  await ask(page, '把振幅改成 4 cm');
  await expect(panel(page).locator('.ai-check')).toContainText('检查通过', { timeout: 30_000 });

  const banner = page.locator('.banner-conflict');
  await expect(banner).toContainText('代码把 图示「弹簧振子」的振幅 A 从 3.0 cm 改成了 4.0 cm，但你手动设为 2.5 cm。保留哪一个？', { timeout: 20_000 });
  // nothing changed by itself
  expect(canvas().assets.oscillator.params.A.value).toBe(0.025);

  await banner.getByRole('button', { name: '改用代码的 4.0 cm' }).click();
  await expect(banner).toHaveCount(0);
  await expect.poll(() => canvas().assets?.oscillator?.params?.A).toBeUndefined();
  // the code's value now holds; in this video the layer's keyframes then animate A from it
  expect(fs.readFileSync(oscFile, 'utf8')).toContain("A: param(0.04, 'm'");
  expect(canvas().$codeAtEdit).toBeUndefined();
});

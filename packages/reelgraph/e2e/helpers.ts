import fs from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';
import { demoDir } from '../tests/demo-copy.mjs';

export const projectDir = process.env.REELGRAPH_E2E_PROJECT!;
const sourceFile = path.join(projectDir, 'video.tsx');
const canvasFile = path.join(projectDir, 'canvas.json');
const pristineSource = fs.readFileSync(path.join(demoDir, 'video.tsx'), 'utf8');

/** The project's canvas layer as saved on disk. */
export const canvas = (): any => JSON.parse(fs.readFileSync(canvasFile, 'utf8'));
export const source = (): string => fs.readFileSync(sourceFile, 'utf8');
export const writeSource = (text: string) => fs.writeFileSync(sourceFile, text);

/**
 * Put the project back as it is in the repository and open the editor on it.
 * `keepCanvas`: open the project as it is now (code and canvas.json untouched).
 */
export async function openEditor(page: Page, { keepCanvas = false }: { keepCanvas?: boolean } = {}) {
  if (!keepCanvas && source() !== pristineSource) {
    writeSource(pristineSource);
    await page.waitForTimeout(1500); // let the dev server notice before the page loads
  }
  if (!keepCanvas) fs.writeFileSync(canvasFile, '{}\n');
  await page.goto('/');
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await expect(page.locator('.save-status')).toContainText('canvas.json');
}

export const tab = (page: Page, label: string) => page.locator('.tab', { hasText: label }).click();
export const sceneTab = (page: Page, label: string) => page.locator('.scene-tab', { hasText: label }).click();

/** A row of the timeline, by layer id. */
export const row = (page: Page, id: string) =>
  page.locator('.tl-rows .tl-row').filter({ has: page.locator('.tl-name', { hasText: new RegExp(`^${id}$`) }) });

export const panelTitle = (page: Page) => page.locator('.inspector h2');
export const panelKicker = (page: Page) => page.locator('.inspector .panel-kicker');

/** The inspector row with this label, e.g. field(page, 'X').locator('input'). */
export const field = (page: Page, label: string) =>
  page.locator('.inspector .row').filter({ has: page.locator('.row-label', { hasText: new RegExp(`^${label}`) }) }).first();

export async function center(target: Locator) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

/** Press, move in steps, release: what a hand does. */
export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, modifiers: string[] = []) {
  for (const key of modifiers) await page.keyboard.down(key);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  for (const key of modifiers.reverse()) await page.keyboard.up(key);
}

/** Screen pixels per video pixel on the stage. */
export async function stageScale(page: Page) {
  const box = (await page.locator('.stage-frame').boundingBox())!;
  return box.width / 1280;
}

/** The frame shown on the stage, counted from 0. */
export async function currentFrame(page: Page) {
  const text = await page.locator('.frame-count').textContent();
  return Number(/第\s*(\d+)/.exec(text ?? '')![1]) - 1;
}

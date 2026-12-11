import { expect, test } from '@playwright/test';
import { openEditor } from './helpers';

test('the interface switches between Chinese and English and remembers the choice', async ({ page }) => {
  await openEditor(page);
  const button = page.locator('.btn-lang');
  // Chinese by default
  await expect(page.locator('.tab', { hasText: '流程' })).toBeVisible();
  await expect(page.getByRole('button', { name: '导出 MP4' })).toBeVisible();
  await expect(button).toHaveText('EN');

  await button.click();
  await expect(page.locator('.tab', { hasText: 'Flow' })).toBeVisible();
  await expect(page.locator('.tab', { hasText: 'Stage' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export MP4' })).toBeVisible();
  await expect(page.getByRole('button', { name: '+ Scene' })).toBeVisible();
  await expect(button).toHaveText('中');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  // no Chinese left in the top bar and the flow toolbar (the project's own names are the user's text)
  const chrome = await page.locator('.tabs, .topbar-right, .flow-toolbar').allInnerTexts();
  // (the switch itself names Chinese in Chinese: 中)
  expect(chrome.join(' ').replace(/^中$/m, '')).not.toMatch(/[一-鿿]/);

  // remembered after a reload
  await page.reload();
  await expect(page.locator('.tab', { hasText: 'Flow' })).toBeVisible();

  await page.locator('.btn-lang').click();
  await expect(page.locator('.tab', { hasText: '流程' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
});

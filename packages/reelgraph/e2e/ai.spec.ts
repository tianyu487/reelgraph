import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { currentFrame, openEditor, row, sceneTab, source, tab } from './helpers';

const modelUrl = `http://127.0.0.1:${Number(process.env.REELGRAPH_E2E_PORT ?? 5191) + 1}`;
const panel = (page: Page) => page.locator('.ai-panel');

test.beforeEach(async ({ page, request }) => {
  expect((await request.post('/api/ai/reset')).ok()).toBe(true);
  await request.delete(`${modelUrl}/requests`);
  await openEditor(page);
});

async function ask(page: Page, text: string) {
  await panel(page).getByLabel('给 AI 的消息').fill(text);
  await panel(page).getByRole('button', { name: '发送' }).click();
}

test('the AI changes the code, the editor shows it, and the change can be undone', async ({ page, request }) => {
  const before = source();
  await tab(page, '画面');
  await sceneTab(page, '开场');
  await row(page, 'title').click();
  await page.getByRole('button', { name: 'AI 助手' }).click();
  await expect(panel(page).locator('.ai-model')).toHaveText('mock-model');
  await expect(panel(page).locator('.ai-context')).toContainText('选中图层：intro.title');

  await ask(page, '把这个标题改成「AI 写的标题」');
  await expect(panel(page).locator('.ai-user')).toHaveText('把这个标题改成「AI 写的标题」');
  await expect(panel(page).locator('.ai-check')).toContainText('检查通过：6 个场景', { timeout: 15_000 });
  await expect(panel(page).locator('.ai-file')).toContainText('video.tsx');
  expect(source()).toContain("title: text('AI 写的标题')");

  // the editor reloaded with the new code, still on the same scene, and the panel kept the conversation
  await expect(page.locator('[data-layer="title"]')).toHaveText('AI 写的标题', { timeout: 15_000 });
  await expect(page.locator('.scene-tab.is-active')).toContainText('开场');
  await expect(panel(page).locator('.ai-context')).toContainText('选中图层：intro.title'); // still selected
  await expect(panel(page).locator('.ai-assistant')).toHaveText('已把开场标题改成「AI 写的标题」。');

  // what reached the model: the key, the rules, the code, and what the user was looking at
  const sent = await (await request.get(`${modelUrl}/requests`)).json();
  expect(sent[0].auth).toBe('Bearer test-key');
  expect(sent[0].body.model).toBe('mock-model');
  expect(sent[0].body.messages[0].content).toContain('Keep ids stable');
  expect(sent[0].body.messages[0].content).toContain("title: text('用代码写视频\\n在画布上调整')");
  expect(sent[0].body.messages.at(-1).content).toMatch(/^\[视图：画面；场景：intro（开场）；.*选中图层：intro\.title/);

  await panel(page).getByRole('button', { name: '撤销这次修改' }).click();
  await expect(page.locator('[data-layer="title"]')).toHaveText(/用代码写视频/, { timeout: 15_000 });
  expect(source()).toBe(before);
  await expect(panel(page).locator('.ai-note')).toContainText('已撤销这次修改');
  await expect(panel(page).getByRole('button', { name: '撤销这次修改' })).toHaveCount(0);
});

test('broken code is caught by the check and fixed before the editor reloads', async ({ page }) => {
  const before = source();
  let loads = 0;
  await page.getByRole('button', { name: 'AI 助手' }).click();
  page.on('load', () => loads++);

  await ask(page, '写坏一次再修好');
  await expect(panel(page).locator('.ai-check-failed')).toContainText('自动检查发现问题');
  await expect(panel(page).locator('.ai-check')).toContainText('检查通过', { timeout: 15_000 });
  await panel(page).locator('.ai-check-failed .ai-more').click();
  await expect(panel(page).locator('.ai-detail')).toContainText('sequence 里的场景 nowhere 不存在');

  // the broken code was on disk for a moment, but the editor never reloaded with it
  expect(source()).toBe(before);
  await page.waitForTimeout(1000);
  expect(loads).toBe(0);
  await expect(panel(page).locator('.ai-changes')).toHaveCount(0);
});

test('a slow answer can be stopped', async ({ page }) => {
  await page.getByRole('button', { name: 'AI 助手' }).click();
  await ask(page, '慢慢想');
  await expect(panel(page).locator('.ai-working')).toBeVisible();
  await expect(panel(page).getByRole('button', { name: '发送' })).toBeDisabled();
  await panel(page).getByRole('button', { name: '停止' }).click();
  await expect(panel(page).locator('.ai-note')).toHaveText('已停止。');
  await expect(panel(page).locator('.ai-working')).toHaveCount(0);

  await ask(page, '你好');
  await expect(panel(page).locator('.ai-assistant')).toHaveText('你好，我是测试用的模型。');
});

test('Enter sends, Shift+Enter starts a new line, and typing does not trigger editor shortcuts', async ({ page }) => {
  await tab(page, '画面');
  await page.getByRole('button', { name: 'AI 助手' }).click();
  const box = panel(page).getByLabel('给 AI 的消息');
  const frame = await currentFrame(page);
  await box.click();
  await page.keyboard.type('第一行 ');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('...,,');
  await expect(box).toHaveValue('第一行 \n...,,');
  expect(await currentFrame(page)).toBe(frame); // ',' and '.' step frames on the stage, but not while typing
  await page.keyboard.press('Enter');
  await expect(panel(page).locator('.ai-user')).toHaveText('第一行 \n...,,');
  await expect(box).toHaveValue('');
});

test('the panel can hand the work to Claude Code installed on this machine', async ({ page, request }) => {
  // tests/fake-agent/agent.mjs plays `claude`: it edits the title and answers as Claude Code would
  const script = process.env.REELGRAPH_E2E_AGENT_SCRIPT!;
  fs.writeFileSync(
    script,
    JSON.stringify([{ edits: [{ file: 'video.tsx', find: "title: text('用代码写视频\\n在画布上调整')", replace: "title: text('本机写的标题')" }], text: '标题改好了。' }]),
  );
  fs.rmSync(`${script}.log`, { force: true });
  const before = source();
  try {
    await tab(page, '画面');
    await sceneTab(page, '开场');
    await page.getByRole('button', { name: 'AI 助手' }).click();
    await panel(page).getByLabel('由谁来改').selectOption({ label: '本机 Claude Code' });
    await expect(panel(page).locator('.ai-model')).toContainText('本机 Claude Code（0.0.0-fake (Claude Code)）');
    await expect(panel(page).locator('.ai-note')).toContainText('已切换到本机 Claude Code');

    await ask(page, '把标题改成「本机写的标题」');
    await expect(panel(page).locator('.ai-check')).toContainText('检查通过：6 个场景', { timeout: 20_000 });
    await expect(panel(page).locator('.ai-step', { hasText: '修改 video.tsx' })).toBeVisible();
    await expect(panel(page).locator('.ai-assistant')).toHaveText('标题改好了。');
    await expect(page.locator('[data-layer="title"]')).toHaveText('本机写的标题', { timeout: 15_000 });
    const [call] = fs.readFileSync(`${script}.log`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(call.prompt).toMatch(/^\[视图：画面；场景：intro（开场）.*\]\n把标题改成「本机写的标题」$/s);

    await panel(page).getByRole('button', { name: '撤销这次修改' }).click();
    await expect(page.locator('[data-layer="title"]')).toHaveText(/用代码写视频/, { timeout: 15_000 });
    expect(source()).toBe(before);
  } finally {
    expect((await request.post('/api/ai/backend', { data: { id: 'api' } })).ok()).toBe(true);
  }
});

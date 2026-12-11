/**
 * Screen recordings for chapters 9 (the editor) and 10 (the AI panel) of the tour.
 *
 *   node examples/tour/recordings/record.mjs        (from the repository root; needs Google Chrome and ffmpeg)
 *
 * Works on throwaway copies of examples/demo and examples/figures, each with its own editor, and on the
 * scripted stand-in for a model API (packages/reelgraph/e2e/mock-model.mjs): no key, the same replies every
 * time. That is why the AI chapter is marked "演示 · 脚本模型" in the video.
 * Films with Chrome's screencast and writes editor.mp4 and ai.mp4 (1600 × 900, 30 fps) and marks.json (when each step happened, in seconds
 * from the start of each clip) next to this file.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { copyDemo, copyFigures, repoDir } from '../../../packages/reelgraph/tests/demo-copy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(repoDir, 'packages/reelgraph/bin/reelgraph.mjs');
const W = 1600;
const H = 900;
const ports = { demo: 5300, model: 5301, figures: 5302, ai: 5303 };

const children = [];
function start(cmd, args, env = {}) {
  const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  children.push(p);
  return p;
}
async function waitFor(url, ms = 90_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`${url} did not answer`);
}
const editor = (project, port, env = {}) => start('node', [cli, 'dev', '--project', project, '--port', String(port), '--host', '127.0.0.1'], env);

/** A visible pointer: Playwright's recordings show none. A dot that follows the mouse and rings on a press. */
const pointer = () => {
  const install = () => {
    if (document.getElementById('tour-pointer')) return;
    const dot = document.createElement('div');
    dot.id = 'tour-pointer';
    Object.assign(dot.style, {
      position: 'fixed', left: '-40px', top: '-40px', width: '22px', height: '22px', margin: '-11px 0 0 -11px',
      borderRadius: '50%', background: 'rgba(230,159,0,0.55)', border: '2px solid #e69f00',
      pointerEvents: 'none', zIndex: 2147483647, transition: 'transform 80ms',
    });
    document.body.appendChild(dot);
    addEventListener('mousemove', (e) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px`; }, true);
    addEventListener('mousedown', () => { dot.style.transform = 'scale(0.7)'; dot.style.background = 'rgba(230,159,0,0.9)'; }, true);
    addEventListener('mouseup', () => { dot.style.transform = ''; dot.style.background = 'rgba(230,159,0,0.55)'; }, true);
  };
  if (document.body) install();
  else addEventListener('DOMContentLoaded', install);
};

/**
 * Films a page with Chrome's screencast (Playwright's own video needs a download this machine cannot make):
 * every repaint arrives as a JPEG with its time, and ffmpeg holds each one until the next.
 */
async function session(name, url, script) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: W, height: H }, locale: 'zh-CN' });
  await context.addInitScript(pointer);
  const page = await context.newPage();
  const marks = {};
  await page.goto(url);
  await page.locator('.react-flow__node').first().waitFor();
  await page.waitForTimeout(1500); // fonts and the first preview settle
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `tour-${name}-`));
  const shots = [];
  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', async (f) => {
    const file = path.join(dir, `${String(shots.length).padStart(6, '0')}.jpg`);
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    shots.push({ file, t: f.metadata.timestamp });
    await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await page.waitForTimeout(500);
  const t0 = Date.now() / 1000;
  const mark = (key) => (marks[key] = Date.now() / 1000 - t0);
  mark('start');
  await script(page, mark);
  await page.mouse.move(W - 2, H - 2); // one last repaint, so the end has a frame
  await page.waitForTimeout(300);
  mark('end');
  await cdp.send('Page.stopScreencast');
  await context.close();
  await browser.close();
  // each picture lasts until the next one; the clip runs from mark 'start' to mark 'end' (wall clock)
  const lines = [];
  const kept = shots.filter((s) => s.t <= t0 + marks.end);
  const first = kept.findLastIndex((s) => s.t <= t0) >= 0 ? kept.findLastIndex((s) => s.t <= t0) : 0;
  for (let i = first; i < kept.length; i++) {
    const from = Math.max(kept[i].t, t0);
    const to = i + 1 < kept.length ? kept[i + 1].t : t0 + marks.end;
    if (to <= from) continue;
    lines.push(`file '${kept[i].file}'`, `duration ${(to - from).toFixed(4)}`);
  }
  lines.push(`file '${kept.at(-1).file}'`);
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, `${lines.join('\n')}\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-t', String(marks.end),
    '-vf', `fps=30,scale=${W}:${H},format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-an', path.join(here, `${name}.mp4`)]);
  fs.rmSync(dir, { recursive: true, force: true });
  return Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, +v.toFixed(2)]));
}

const wait = (page, s) => page.waitForTimeout(s * 1000);
async function glide(page, to, steps = 25) {
  await page.mouse.move(to.x, to.y, { steps });
}
async function centre(locator) {
  const b = await locator.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function dragTo(page, from, to, steps = 30) {
  await glide(page, from);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

try {
  const demo = copyDemo('tour-demo-');
  const demoAi = copyDemo('tour-ai-');
  const figures = copyFigures('tour-figures-');
  start('node', [path.join(repoDir, 'packages/reelgraph/e2e/mock-model.mjs'), String(ports.model)]);
  editor(demo, ports.demo);
  editor(figures, ports.figures);
  editor(demoAi, ports.ai, {
    REELGRAPH_AI_PROVIDER: 'openai', OPENAI_API_KEY: 'test-key',
    OPENAI_BASE_URL: `http://127.0.0.1:${ports.model}/v1`, REELGRAPH_AI_MODEL: 'mock-model',
  });
  for (const p of [ports.demo, ports.figures, ports.ai, ports.model]) await waitFor(`http://127.0.0.1:${p}/`);

  const marks = {};

  // ── chapter 9, part 1: the demo project ────────────────────────────────────
  marks.editor = await session('editor-a', `http://127.0.0.1:${ports.demo}/`, async (page, mark) => {
    // the flow: assets, scenes and the output as nodes
    mark('flow');
    const nodes = page.locator('.react-flow__node');
    for (let i = 0; i < Math.min(4, await nodes.count()); i++) {
      await glide(page, await centre(nodes.nth(i)));
      await wait(page, 0.6);
    }
    await wait(page, 0.8);
    // the stage: drag the title
    mark('stage');
    await page.locator('.tab', { hasText: '画面' }).click();
    await page.locator('.scene-tab', { hasText: '开场' }).click();
    await wait(page, 1.2);
    const title = page.locator('[data-layer="title"]');
    const a = await centre(title);
    await dragTo(page, a, { x: a.x + 90, y: a.y + 50 });
    await wait(page, 1.5);
    mark('undo');
    await page.keyboard.press('Control+z');
    await wait(page, 1.5);
    // keyframes: one here, one 20 frames on with the title moved; the playhead runs between them
    mark('keys');
    const row = page.locator('.tl-rows .tl-row').filter({ has: page.locator('.tl-name', { hasText: /^title$/ }) });
    await glide(page, await centre(row));
    await row.click();
    await wait(page, 0.6);
    await glide(page, await centre(page.locator('.key-add')));
    await page.locator('.key-add').click();
    await wait(page, 0.6);
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('.');
      await page.waitForTimeout(40);
    }
    const b = await centre(title);
    await dragTo(page, b, { x: b.x + 220, y: b.y }, 40);
    await wait(page, 0.8);
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(',');
      await page.waitForTimeout(70);
    }
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('.');
      await page.waitForTimeout(70);
    }
    await wait(page, 1);
    // the interface in English and back
    mark('lang');
    const lang = page.locator('.btn-lang');
    await glide(page, await centre(lang));
    await lang.click();
    await page.locator('.tab', { hasText: 'Flow' }).waitFor();
    await wait(page, 2.5);
    await page.locator('.btn-lang').click();
    await page.locator('.tab', { hasText: '流程' }).waitFor();
    await wait(page, 1.5);
  });

  // ── chapter 9, part 2: dragging a diagram (examples/figures, the spring) ───
  marks.diagram = await session('editor-b', `http://127.0.0.1:${ports.figures}/`, async (page, mark) => {
    await page.locator('.tab', { hasText: '图示' }).click();
    await page.locator('[data-testid=diagram-canvas] [data-object]:visible').first().waitFor();
    await page.locator('.check-good', { hasText: '在整个取值范围内都通过' }).waitFor({ timeout: 30_000 });
    mark('diagram');
    await wait(page, 1.5);
    const screen = (x, y) =>
      page.locator('[data-testid=diagram-canvas]').evaluate((svg, [x, y]) => {
        const q = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
        return { x: q.x, y: q.y };
      }, [x, y]);
    // the block: dragging it asks which parameter, then changes only that one
    const grip = await screen(12 + 700 * 0.1 - 5, 30);
    await glide(page, grip);
    await page.mouse.click(grip.x, grip.y);
    await page.locator('.diagram-chooser').waitFor();
    await wait(page, 1.5);
    const choice = page.locator('.diagram-chooser button', { hasText: '振幅 A' });
    await glide(page, await centre(choice));
    await choice.click();
    await wait(page, 0.5);
    mark('drag');
    await glide(page, grip);
    await page.mouse.down();
    const right = await screen(12 + 700 * 0.1 - 5 + 7, 30);
    const left = await screen(12 + 700 * 0.1 - 5 - 14, 30);
    await page.mouse.move(right.x, right.y, { steps: 40 });
    await wait(page, 0.8);
    await page.mouse.move(left.x, left.y, { steps: 60 });
    await wait(page, 0.8);
    await page.mouse.up();
    await wait(page, 2.5);
  });

  // ── chapter 10: the AI panel with the scripted model ───────────────────────
  marks.ai = await session('ai', `http://127.0.0.1:${ports.ai}/`, async (page, mark) => {
    const panel = page.locator('.ai-panel');
    const open = page.getByRole('button', { name: 'AI 助手' });
    await glide(page, await centre(open));
    await open.click();
    await wait(page, 1);
    mark('ask');
    const box = panel.getByLabel('给 AI 的消息');
    await box.click();
    await box.pressSequentially('绘制弹簧振子并生成简谐振动动画', { delay: 90 });
    await wait(page, 0.6);
    const send = panel.getByRole('button', { name: '发送' });
    await glide(page, await centre(send));
    await send.click();
    await panel.locator('.ai-check-failed').waitFor({ timeout: 60_000 });
    mark('caught');
    await panel.locator('.ai-check', { hasText: '检查通过' }).waitFor({ timeout: 90_000 });
    mark('passed');
    await wait(page, 2.5);
    // what the check had found
    const more = panel.locator('.ai-check-failed .ai-more');
    await glide(page, await centre(more));
    await more.click();
    mark('detail');
    await wait(page, 4);
    // the new diagram in the editor
    mark('result');
    await page.locator('.tab', { hasText: '图示' }).click();
    await page.locator('.check-good', { hasText: '在整个取值范围内都通过' }).waitFor({ timeout: 30_000 });
    await wait(page, 3);
  });

  // part 1 and part 2 of the editor as one clip
  const list = path.join(os.tmpdir(), 'tour-concat.txt');
  fs.writeFileSync(list, `file '${path.join(here, 'editor-a.mp4')}'\nfile '${path.join(here, 'editor-b.mp4')}'\n`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', path.join(here, 'editor.mp4')]);
  const lenA = marks.editor.end;
  for (const [k, v] of Object.entries(marks.diagram)) marks.editor[`b_${k}`] = +(lenA + v).toFixed(2);
  delete marks.diagram;
  fs.rmSync(path.join(here, 'editor-a.mp4'));
  fs.rmSync(path.join(here, 'editor-b.mp4'));
  fs.writeFileSync(path.join(here, 'marks.json'), `${JSON.stringify(marks, null, 2)}\n`);
  console.log(JSON.stringify(marks, null, 2));
} finally {
  for (const c of children) c.kill();
}

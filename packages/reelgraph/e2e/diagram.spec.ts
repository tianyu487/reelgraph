/**
 * The diagram view (phase 3), on a throwaway copy of examples/figures with its own dev server.
 * Positions are page millimetres of the figure, converted to the screen by the canvas itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { createRequire } from 'node:module';

/** pngjs has no type declarations; only reading is needed here. */
const { PNG } = createRequire(import.meta.url)('pngjs') as {
  PNG: { sync: { read(data: Buffer): { width: number; height: number; data: Buffer } } };
};
import { figuresDir } from '../tests/demo-copy.mjs';

const dir = process.env.REELGRAPH_E2E_FIGURES!;
const url = process.env.REELGRAPH_E2E_FIGURES_URL!;
const canvasFile = path.join(dir, 'canvas.json');
const springFile = path.join(dir, 'spring.ts');
const pristine = fs.readFileSync(path.join(figuresDir, 'spring.ts'), 'utf8');
const canvasJson = () => JSON.parse(fs.readFileSync(canvasFile, 'utf8'));
const A = () => canvasJson().assets?.oscillator?.params?.A?.value;

const PT = 25.4 / 72;
const OMEGA = Math.sqrt(20 / 0.5);

/** The spring example with some text replaced. */
function variant(changes: [string, string][]) {
  let s = pristine;
  for (const [from, to] of changes) {
    expect(s).toContain(from);
    s = s.replace(from, to);
  }
  return s;
}

async function openDiagrams(page: Page, source = pristine, which?: string) {
  if (fs.readFileSync(springFile, 'utf8') !== source) {
    fs.writeFileSync(springFile, source);
    await page.waitForTimeout(1500); // let the dev server see it
  }
  fs.writeFileSync(canvasFile, '{}\n');
  await page.goto(`${url}/`);
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await page.locator('.tab', { hasText: '图示' }).click();
  if (which) await page.getByLabel('图示', { exact: true }).selectOption({ label: which });
  await expect(page.locator('[data-testid=diagram-canvas] [data-object]:visible').first()).toBeVisible();
}

test.afterAll(() => {
  fs.writeFileSync(springFile, pristine);
  fs.writeFileSync(canvasFile, '{}\n');
});

/** Page mm of the figure → screen pixels. */
const screen = (page: Page, x: number, y: number) =>
  page.locator('[data-testid=diagram-canvas]').evaluate(
    (svg, [x, y]) => {
      const q = new DOMPoint(x, y).matrixTransform((svg as SVGSVGElement).getScreenCTM()!);
      return { x: q.x, y: q.y };
    },
    [x, y],
  );

async function dragMm(page: Page, from: [number, number], to: [number, number], opts: { steps?: number; alt?: boolean; hold?: boolean } = {}) {
  const a = await screen(page, ...from);
  const b = await screen(page, ...to);
  if (opts.alt) await page.keyboard.down('Alt');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  const steps = opts.steps ?? 8;
  for (let i = 1; i <= steps; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
  if (!opts.hold) await page.mouse.up();
  if (opts.alt) await page.keyboard.up('Alt');
}

const group = (page: Page, id: string) => page.locator(`[data-testid=diagram-canvas] g[data-object="${id}"]`);
const html = (page: Page, id: string) => group(page, id).evaluateAll((gs) => gs.map((g) => g.innerHTML).join('\n'));
const tip = (page: Page) => page.locator('.diagram-tip');
const paramInput = (page: Page, name: string) => page.locator(`[data-param="${name}"] input[type=number]`);

// the block at t = 0: centre (12 + 700 (L0 + A + 1 cm), 33 − 7) mm, 14 mm square
const blockGrip: [number, number] = [12 + 700 * 0.1 - 5, 30]; // inside the block, away from the "m" label

test('dragging the block changes only A; everything that does not depend on A stays identical; undo restores', async ({ page }) => {
  await openDiagrams(page);
  const untouched = ['wall', 'floor', 'rest', 'law', 'period'];
  const before = Object.fromEntries(await Promise.all(untouched.map(async (id) => [id, await html(page, id)])));
  const blockBefore = await html(page, 'block');
  // law and period sit in this band, nothing that depends on A does
  const canvasBox = () => page.locator('[data-testid=diagram-canvas]').boundingBox();
  const band = async () => {
    const a = await screen(page, 0, 37);
    const b = await screen(page, 120, 50);
    return page.screenshot({ clip: { x: Math.round(a.x), y: Math.round(a.y), width: Math.round(b.x - a.x), height: Math.round(b.y - a.y) } });
  };
  // wait until the background checks are done, so nothing around the canvas changes any more
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 15_000 });
  const boxBefore = await canvasBox();
  const pixelsBefore = await band();

  // first press: the block depends on several parameters, so we are asked which one
  const grip = await screen(page, ...blockGrip);
  await page.mouse.click(grip.x, grip.y);
  const chooser = page.locator('.diagram-chooser');
  await expect(chooser).toBeVisible();
  await expect(chooser.locator('button')).toContainText(['弹簧原长 L0', '振幅 A']);
  await chooser.locator('button', { hasText: '振幅 A' }).click();

  // at t = 0, x = A: 7 mm on the page is 1 cm of A
  await dragMm(page, blockGrip, [blockGrip[0] + 7, blockGrip[1]], { hold: true });
  await expect(tip(page)).toHaveText('振幅 A = 4.0 cm');
  await page.mouse.up();
  // the edit, and what the code said when it was made (so a later code change can be noticed)
  await expect
    .poll(canvasJson)
    .toEqual({ assets: { oscillator: { params: { A: { value: 0.04 } } } }, $codeAtEdit: { 'assets/oscillator/params/A/value': 0.03 } });
  await expect(paramInput(page, 'A')).toHaveValue('4');
  await expect(page.locator('[data-param="A"] .param-code')).toHaveText('代码里：3.0 cm');

  for (const id of untouched) expect(await html(page, id), id).toBe(before[id]);
  expect(await html(page, 'block')).not.toBe(blockBefore);

  await page.keyboard.press('Control+z');
  await expect.poll(canvasJson).toEqual({});
  await expect(paramInput(page, 'A')).toHaveValue('3');
  expect(await html(page, 'block')).toBe(blockBefore);

  // the choice is remembered: no question the second time
  await dragMm(page, blockGrip, [blockGrip[0] - 3.5, blockGrip[1]]);
  await expect(chooser).toBeHidden();
  await expect.poll(A).toBe(0.025);

  // Pixels of the untouched part, in a complete render of the new state. (Right after a drag,
  // Chrome repaints only the area that changed, and on a software rasteriser the edge pixels of a
  // formula crossing that area can come out slightly differently, though nothing in it changed.)
  await page.waitForTimeout(800); // canvas.json saved
  await page.reload();
  await expect(page.locator('.tab', { hasText: '图示' })).toBeVisible();
  await page.locator('.tab', { hasText: '图示' }).click();
  await expect(group(page, 'block')).toBeVisible();
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 15_000 });
  expect(await canvasBox()).toEqual(boxBefore);
  for (const id of untouched) expect(await html(page, id), id).toBe(before[id]);
  const pixelsAfter = await band();
  if (!pixelsAfter.equals(pixelsBefore)) {
    // say where, so a failure on another machine can be understood from the log alone
    const a = PNG.sync.read(pixelsBefore);
    const b = PNG.sync.read(pixelsAfter);
    let n = 0;
    const box = { x0: Infinity, y0: Infinity, x1: -1, y1: -1 };
    for (let y = 0; y < Math.min(a.height, b.height); y++)
      for (let x = 0; x < Math.min(a.width, b.width); x++) {
        const i = (y * a.width + x) * 4;
        const j = (y * b.width + x) * 4;
        if (a.data[i] !== b.data[j] || a.data[i + 1] !== b.data[j + 1] || a.data[i + 2] !== b.data[j + 2]) {
          n++;
          box.x0 = Math.min(box.x0, x);
          box.y0 = Math.min(box.y0, y);
          box.x1 = Math.max(box.x1, x);
          box.y1 = Math.max(box.y1, y);
        }
      }
    expect.soft(`${a.width}×${a.height} vs ${b.width}×${b.height}: ${n} pixels differ in ${JSON.stringify(box)}`).toBe('identical');
  }
  expect(pixelsAfter.equals(pixelsBefore)).toBe(true);
});

test('when the position does not depend on A at this moment, dragging says so and changes nothing', async ({ page }) => {
  await openDiagrams(page);
  // φ = −π/2: at t = 0, cos(ωt + φ) = 0 and x does not change with A
  await paramInput(page, 'phi').fill('-1.5707963267949');
  await page.locator('.diagram-title').click();
  const grip: [number, number] = [12 + 700 * 0.07 - 5, 30]; // x = 0 now; the block's left edge is on the x = 0 guide
  const p = await screen(page, ...grip);
  await page.mouse.click(p.x, p.y);
  await page.locator('.diagram-chooser button', { hasText: '振幅 A' }).click();
  await dragMm(page, grip, [grip[0] + 7, grip[1]], { hold: true });
  await expect(tip(page)).toContainText('这一时刻 block 的位置与 振幅 A 无关');
  await page.mouse.up();
  await expect.poll(() => canvasJson().assets?.oscillator?.params?.phi?.value).toBeCloseTo(-Math.PI / 2, 10);
  expect(A()).toBeUndefined();
});

test('a drag stops where a check would fail; with Alt it goes through and the check turns red', async ({ page }) => {
  // A may go up to 6 cm here, but the spring is crushed (L0 − A ≤ 1 cm) from 5 cm on
  await openDiagrams(page, variant([["A: param(0.03, 'm', { min: 0, max: 0.04", "A: param(0.03, 'm', { min: 0, max: 0.06"]]));
  const p = await screen(page, ...blockGrip);
  await page.mouse.click(p.x, p.y);
  await page.locator('.diagram-chooser button', { hasText: '振幅 A' }).click();
  await dragMm(page, blockGrip, [blockGrip[0] + 7 * 2.5, blockGrip[1]], { hold: true }); // asks for 5.5 cm
  await expect(tip(page)).toContainText('被检查拦住——最大压缩时弹簧不被压穿');
  await page.mouse.up();
  await expect.poll(A).toBe(0.049);
  await expect(page.locator('.check-item', { hasText: '最大压缩时弹簧不被压穿' }).first()).toHaveClass(/is-ok/);

  const now: [number, number] = [blockGrip[0] + 7 * 1.9, blockGrip[1]];
  await dragMm(page, now, [now[0] + 7 * 0.6, now[1]], { alt: true });
  await expect.poll(A).toBe(0.055);
  await expect(page.locator('[aria-label="当前时刻的检查"] .check-item', { hasText: '最大压缩时弹簧不被压穿' })).toHaveClass(/is-bad/);
});

test('a check that fails later in time is found; clicking it jumps there and marks the object red', async ({ page }) => {
  // the wall moved right: with A = 4 cm and φ = 3.14 the block leaves the page on its way out
  await openDiagrams(
    page,
    variant([
      ["lab: frame({ origin: [12, 33]", "lab: frame({ origin: [36, 33]"],
      ["inside(['block', 'spring', 'law', 'period', 'ampl'])", "inside(['block', 'spring', 'ampl'])"],
    ]),
  );
  await paramInput(page, 'A').fill('4');
  await paramInput(page, 'phi').fill('3.14');
  await page.locator('.diagram-title').click();
  const item = page.locator('[aria-label="随时间的检查"] .check-item');
  await expect(item).toContainText('block 超出画幅');
  // right edge 36 + 700 (L0 + x + 2 cm) + half the 0.7 pt stroke reaches 120 mm
  const xc = (120 - 36 - 700 * 0.08 - (0.7 * PT) / 2) / 700;
  const tTrue = (2 * Math.PI - Math.acos(xc / 0.04) - 3.14) / OMEGA;
  const shown = Number(/t = ([\d.]+) s/.exec((await item.textContent()) ?? '')![1]);
  expect(shown).toBeGreaterThanOrEqual(Math.floor(tTrue * 1000) / 1000);
  expect(shown).toBeLessThanOrEqual(tTrue + 0.0015);

  await item.click();
  const t = Number(((await page.locator('.diagram-time output').textContent()) ?? '').replace(' s', ''));
  expect(Math.abs(t - shown)).toBeLessThan(0.0015);
  await expect(page.locator('[data-testid=diagram-canvas] g[data-red="block"]')).toHaveCount(1);
  await expect(page.locator('[aria-label="当前时刻的检查"] .check-item', { hasText: '超出画幅' })).toHaveClass(/is-bad/);
});

test('the range scan finds the crushed spring of the original ranges and previews that case', async ({ page }) => {
  await openDiagrams(
    page,
    variant([
      ["A: param(0.03, 'm', { min: 0, max: 0.04", "A: param(0.03, 'm', { min: 0, max: 0.05"],
      ["L0: param(0.06, 'm', { min: 0.06", "L0: param(0.06, 'm', { min: 0.04"],
    ]),
  );
  // the current picture is fine
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  const found = page.locator('[aria-label="取值范围内的检查"] .check-item', { hasText: '最大压缩时弹簧不被压穿' });
  await expect(found).toBeVisible({ timeout: 15_000 });
  await expect(found).toContainText(/弹簧原长 L0 = [\d.]+ cm/);
  await expect(found).toContainText(/振幅 A = [\d.]+ cm/);
  const [, l0, a] = /L0 = ([\d.]+) cm.*A = ([\d.]+) cm|A = ([\d.]+) cm.*L0 = ([\d.]+) cm/.exec((await found.textContent()) ?? '')!;
  expect(Number(l0) - Number(a)).toBeLessThanOrEqual(1 + 1e-9);

  await found.click();
  await expect(page.locator('.diagram-preview')).toContainText('正在预览');
  expect(canvasJson()).toEqual({}); // previewing changes nothing
  await page.locator('.diagram-preview button', { hasText: '退出预览' }).click();
  await expect(page.locator('.diagram-preview')).toBeHidden();
});

test('dragging a ball along its track is continuous and stops at the end', async ({ page }) => {
  await openDiagrams(page, pristine, '斜轨与光电门');
  // the ball's centre runs on a line r above the rail, from (10 + r sinθ, 44 − (L sinθ + r cosθ)) mm
  const th = (12 * Math.PI) / 180;
  const start = [10 + 2 * Math.sin(th), 44 - (100 * Math.sin(th) + 2 * Math.cos(th))];
  const dir = [Math.cos(th), Math.sin(th)]; // down the slope, on the page
  const at = (u: number): [number, number] => [start[0] + dir[0] * 100 * u, start[1] + dir[1] * 100 * u];
  const s = async () => Number(await paramInput(page, 's').inputValue());
  expect(await s()).toBe(0.12);

  const a = await screen(page, ...at(0.12));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  let last = 0.12;
  for (let k = 1; k <= 10; k++) {
    const b = await screen(page, ...at(0.12 + 0.08 * k));
    await page.mouse.move(b.x, b.y + 4); // a little off the track: projected onto it
    const now = await s();
    expect(now - last).toBeGreaterThan(0.06);
    expect(now - last).toBeLessThan(0.1);
    last = now;
  }
  const end = await screen(page, ...at(1.3));
  await page.mouse.move(end.x, end.y);
  await expect(tip(page)).toContainText('已到上限');
  await page.mouse.up();
  await expect.poll(() => canvasJson().assets?.track?.params?.s?.value).toBe(1);
});

test('a half-typed expression keeps the last valid picture and says what is wrong', async ({ page }) => {
  await openDiagrams(page);
  const c = await screen(page, 12 + 700 * 0.1, 26); // the "m" label in the block
  await page.mouse.click(c.x, c.y);
  await page.locator('.diagram-chooser button').first().click(); // close the question
  const at = page.locator('input[aria-label="mLabel.at"]');
  await expect(at).toHaveValue('block.center');
  const label = await html(page, 'mLabel');

  for (const text of ['block.', 'block.cen']) {
    await at.fill(text);
    await expect(page.locator('.diagram-error')).toContainText('画面保持上一次有效的状态');
    expect(await html(page, 'mLabel')).toBe(label);
  }
  await expect(page.locator('.diagram-error')).toContainText('block 没有锚点 cen');
  await at.fill('block.center');
  await expect(page.locator('.diagram-error')).toBeHidden();
});

test('double-clicking a diagram on the stage opens it; figures export from the diagram view', async ({ page }) => {
  await openDiagrams(page);
  await page.locator('.tab', { hasText: '画面' }).click();
  await page.locator('.scene-tab', { hasText: '斜面受力' }).click();
  await page.locator('.hit').first().dblclick();
  await expect(page.locator('.diagram-title')).toHaveText('斜面上的物块');
  await expect(page.locator('.diagram-bar button', { hasText: '回到画面' })).toBeVisible();

  await page.locator('button', { hasText: '导出 SVG / PDF / PNG' }).click();
  const result = page.locator('.figure-export-result');
  await expect(result).toContainText('已导出到 figures/', { timeout: 20_000 });
  for (const f of ['incline.svg', 'incline.pdf', 'incline.png']) expect(fs.existsSync(path.join(dir, 'figures', f))).toBe(true);
  const res = await page.request.get(`${url}/api/figure/file?name=incline.pdf`);
  expect(res.headers()['content-type']).toBe('application/pdf');
  expect((await res.body()).subarray(0, 5).toString()).toBe('%PDF-');
});

test('a differential equation and a fit: the accuracy self-check and the scans run in the editor', async ({ page }) => {
  await openDiagrams(page, pristine, '大角度单摆');
  const self = page.locator('[aria-label="当前时刻的检查"] .check-item', { hasText: '微分方程精度自检' });
  await expect(self).toHaveClass(/is-ok/);
  await expect(self).toContainText(/图上最大相差 .* mm，不超过 0.01 mm/);
  await expect(page.locator('.check-good', { hasText: '整段时间内都通过' })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 30_000 });
  // clicking the self-check marks what is drawn from the solution
  await self.click();
  await expect(page.locator('[data-testid=diagram-canvas] g[data-object="exact"]')).toBeVisible();
  // a new amplitude re-solves: everything still holds, including the period against K(k)
  await paramInput(page, 'theta0').fill('170');
  await page.locator('.diagram-title').click();
  await expect(page.locator('.check-sum')).toHaveText('全部通过');

  await page.getByLabel('图示', { exact: true }).selectOption({ label: '阻尼振动拟合' });
  await expect(page.locator('[data-testid=diagram-canvas] g[data-object="curve"]')).toBeVisible();
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  await expect(page.locator('.note-error')).toHaveCount(0);
});

test('data plots: log axes, legend, heat map and contours draw and pass their checks in the editor', async ({ page }) => {
  await openDiagrams(page, pristine, 'RC 低通滤波器的伯德图');
  await expect(group(page, 'mag')).toBeVisible();
  await expect(group(page, 'key')).toBeVisible();
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  // the corner frequency label and the curve follow R
  const before = { corner: await html(page, 'corner'), mag: await html(page, 'mag') };
  await paramInput(page, 'R').fill('2');
  await page.locator('.diagram-title').click();
  await expect.poll(() => html(page, 'corner')).not.toBe(before.corner);
  expect(await html(page, 'mag')).not.toBe(before.mag);
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 30_000 });

  for (const which of ['直径分布直方图', '衰减与置信带', '组图示例']) {
    await page.getByLabel('图示', { exact: true }).selectOption({ label: which });
    await expect(group(page, which === '组图示例' ? 'letters' : 'key')).toBeVisible();
    await expect(page.locator('.check-sum')).toHaveText('全部通过');
    await expect(page.locator('.note-error')).toHaveCount(0);
  }

  await page.getByLabel('图示', { exact: true }).selectOption({ label: '电偶极子的电势' });
  await expect(group(page, 'map')).toBeVisible();
  await expect(group(page, 'lines')).toBeVisible();
  await expect(group(page, 'bar')).toBeVisible();
  await paramInput(page, 'd').fill('0.2');
  await page.locator('.diagram-title').click();
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  await expect(page.locator('.check-good', { hasText: '在整个取值范围内都通过' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.note-error')).toHaveCount(0);
});

const facetSource = `import { axes, diagram, label, plot } from 'reelgraph/diagram';
export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },
  layout: { cols: [1, 1], rows: [1], gap: [8, 0], cells: { l: [0, 0], r: [0, 1] } },
  facets: {
    pan: {
      groups: ['L', 'R'],
      cells: ['l', 'r'],
      frame: { x: { range: [0, 4] }, y: { range: [0, 4] } },
      vars: { k: { L: 1, R: 2 } },
      objects: {
        curve: plot({ fn: 'x / [[k]]', range: [0, 4] }),
        note: label({ at: [1, 3], text: 'group [[group]]', anchor: 'start' }),
        ax: axes({ x: { ticks: 1 }, y: { ticks: 1 } }),
      },
    },
  },
  objects: {},
});
`;

test('a facet panel: editing one group\'s object writes that group\'s patch; the other group keeps the facet\'s value', async ({ page }) => {
  await openDiagrams(page, facetSource);
  for (const id of ['note·L', 'note·R', 'curve·L', 'curve·R']) await expect(group(page, id)).toBeVisible();
  const before = await group(page, 'note·L').boundingBox();
  const beforeR = await group(page, 'note·R').boundingBox();
  await page.mouse.click(beforeR!.x + beforeR!.width / 2, beforeR!.y + beforeR!.height / 2);
  const close = page.locator('.diagram-chooser button').first();
  if (await close.isVisible().catch(() => false)) await close.click();
  const at = page.locator('input[aria-label^="note·R.at"]').nth(1); // at y
  await expect(at).toHaveValue('3');
  await at.fill('1');
  await expect(page.locator('.diagram-error')).toBeHidden();
  await expect.poll(async () => (await group(page, 'note·R').boundingBox())!.y).toBeGreaterThan(beforeR!.y + 5);
  expect((await group(page, 'note·L').boundingBox())!.y).toBeCloseTo(before!.y, 0);
  await expect.poll(() => canvasJson().assets?.oscillator?.facets?.pan?.over?.objects?.note?.R?.at).toEqual([1, 1]);
  expect(canvasJson().assets.oscillator.facets.pan.over.objects.note.L).toBeUndefined();
});

test('a map: Natural Earth loads in the browser; graticule labels, scale bar and projection caption draw and pass', async ({ page }) => {
  await openDiagrams(page, pristine, '欧洲地图（等积圆锥投影）');
  for (const id of ['countries', 'grid', 'capitals', 'bar', 'caption']) await expect(group(page, id)).toBeVisible();
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  await expect(page.locator('.note-error')).toHaveCount(0);
  // the 1:50m outlines really arrived (tens of thousands of path commands, not an empty group)
  const outline = await group(page, 'countries').evaluate((g) => [...g.querySelectorAll('path')].reduce((n, p) => n + (p.getAttribute('d') ?? '').length, 0));
  expect(outline).toBeGreaterThan(100_000);
  // the lines and eight labels: three parallels on the left, five meridians below (one of them 0°)
  expect(await group(page, 'grid').locator('path').count()).toBeGreaterThanOrEqual(1 + 8);
  // the scale-bar notes are suggestions, not errors
  await expect(page.locator('.note-error')).toHaveCount(0);
});

test('a micrograph: 16-bit TIFFs decoded in the browser, coloured, cropped, with scale bars and a zoom', async ({ page }) => {
  await openDiagrams(page, pristine, '荧光显微图（合成示例）');
  await expect(page.locator('.check-sum')).toHaveText('全部通过');
  await expect(page.locator('.note-error')).toHaveCount(0);
  // three pictures: nested viewports in image pixels holding PNG data
  const views = group(page, 'merged').locator('svg');
  await expect(views).toHaveAttribute('viewBox', '0 0 1000 750');
  await expect(group(page, 'actinZoom').locator('svg')).toHaveAttribute('viewBox', '560 250 350 262.5');
  const href = await group(page, 'merged').locator('image').getAttribute('href');
  expect(href).toMatch(/^data:image\/png;base64,/);
  // the picture really has pixels: drawn into a canvas, its centre is not empty
  const lit = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src!;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i + 1];
    return [img.width, img.height, sum / (d.length / 4)];
  }, href);
  expect(lit.slice(0, 2)).toEqual([1000, 750]);
  expect(lit[2]).toBeGreaterThan(20);
  await expect(group(page, 'bar')).toBeVisible();
  await expect(group(page, 'outline')).toBeVisible();
});

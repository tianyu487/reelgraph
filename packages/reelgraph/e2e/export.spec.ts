/**
 * Exporting from the editor when the dev server does not listen on 127.0.0.1. On macOS
 * `localhost` resolves to ::1 only, so a server started with the default host refused the
 * headless browser that the export sent to 127.0.0.1 (net::ERR_CONNECTION_REFUSED). This
 * IPv4-only container stands in with another loopback address, 127.0.0.2: the export must
 * reach the server where it really listens.
 */
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { copyDemo, repoDir } from '../tests/demo-copy.mjs';
import { serverUrl } from '../scripts/project-api.mjs';
import { createProjectServer } from '../scripts/vite-config.mjs';

const VIDEO = `import { defineVideo, layer, scene, text } from 'reelgraph';

export default defineVideo({
  name: 'export test',
  width: 320,
  height: 180,
  fps: 10,
  assets: { title: text('Export') },
  scenes: {
    only: scene({ duration: 6, background: '#202830', layers: { title: layer('title', { x: 20, y: 60, w: 280, h: 60 }) } }),
  },
  sequence: ['only'],
});
`;

test('serverUrl: the address the server listens on, loopback for wildcards, IPv6 in brackets', () => {
  expect(serverUrl({ address: '::1', family: 'IPv6', port: 5173 })).toBe('http://[::1]:5173');
  expect(serverUrl({ address: '::', family: 'IPv6', port: 80 })).toBe('http://[::1]:80');
  expect(serverUrl({ address: '0.0.0.0', family: 'IPv4', port: 8 })).toBe('http://127.0.0.1:8');
  expect(serverUrl({ address: '127.0.0.2', family: 'IPv4', port: 9 })).toBe('http://127.0.0.2:9');
});

test('the editor exports an MP4 from a server that is not on 127.0.0.1', async ({ page }) => {
  test.setTimeout(120_000);
  const dir = copyDemo('reelgraph-e2e-export-', path.join(repoDir, 'packages/create-reelgraph/template'));
  fs.writeFileSync(path.join(dir, 'video.tsx'), VIDEO);
  const server = await createProjectServer(dir, { port: 0, host: '127.0.0.2', strictPort: false });
  await server.listen();
  try {
    const url = serverUrl(server.httpServer!.address());
    expect(url).toMatch(/^http:\/\/127\.0\.0\.2:/);
    await page.goto(`${url}/`);
    await page.getByRole('button', { name: '导出 MP4' }).first().click();
    const dialog = page.getByRole('dialog', { name: '导出 MP4' });
    const done = dialog.getByRole('link', { name: '下载 video.mp4' });
    const failed = dialog.locator('.error');
    await expect(done.or(failed).first()).toBeVisible({ timeout: 90_000 });
    expect(await failed.allTextContents()).toEqual([]);
    await expect(done).toBeVisible();
    expect(fs.statSync(path.join(dir, 'out/video.mp4')).size).toBeGreaterThan(1000);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

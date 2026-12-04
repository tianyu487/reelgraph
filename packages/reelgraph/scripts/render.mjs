/**
 * reelgraph render [--out out/video.mp4] [--scale 2] [--crf 18] [--url http://localhost:5173]
 * reelgraph still --frames 0,45,90 [--out stills] [--scale 2]
 *
 * Without --url they start their own server for the project and shut it down afterwards.
 */
import path from 'node:path';
import { renderVideo } from './render-core.mjs';

/** Starts a server for the project unless `url` points at a running editor. */
async function withServer(projectDir, url, fn) {
  if (url) return fn(url);
  const { createProjectServer } = await import('./vite-config.mjs');
  const server = await createProjectServer(projectDir, { port: 0, host: '127.0.0.1' });
  await server.listen();
  try {
    return await fn(`http://127.0.0.1:${server.httpServer.address().port}`);
  } finally {
    await server.close();
  }
}

/** `reelgraph still --frames 0,45,90 [--out stills]` */
export async function runStill({ projectDir, frames, out = 'stills', scale = 1, url = '' }) {
  const parts = String(frames ?? '')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  if (parts.length === 0) throw new Error('请用 --frames 指定要导出的帧号，例如 --frames 0,45,90');
  const bad = parts.filter((f) => !/^\d+$/.test(f));
  if (bad.length) throw new Error(`帧号要是不小于 0 的整数：${bad.join('，')}`);
  const list = parts.map(Number);
  const { renderStills } = await import('./render-core.mjs');
  const result = await withServer(projectDir, url, (base) =>
    renderStills({ url: base, frames: list, outDir: path.resolve(projectDir, out), scale }),
  );
  for (const file of result.files) console.log(file);
  for (const warning of result.warnings) console.warn(`注意：${warning}`);
  return result;
}

export async function runRender({ projectDir, out = 'out/video.mp4', scale = 1, crf = 18, url = '' }) {
  let server;
  if (!url) {
    const { createProjectServer } = await import('./vite-config.mjs');
    server = await createProjectServer(projectDir, { port: 0, host: '127.0.0.1' });
    await server.listen();
    url = `http://127.0.0.1:${server.httpServer.address().port}`;
  }

  const started = Date.now();
  try {
    const result = await renderVideo({
      url,
      out: path.resolve(projectDir, out),
      scale,
      crf,
      onProgress(frame, total) {
        if (frame % 10 === 0 || frame === total) process.stdout.write(`\r渲染中 ${frame}/${total} 帧`);
      },
    });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.log(
      `\n完成：${result.out}\n${result.width}×${result.height} · ${result.fps}fps · ${(result.totalFrames / result.fps).toFixed(2)}s · ${result.sounds} 段声音 · 用时 ${seconds}s`,
    );
    if (result.subtitles) console.log(`字幕文件：${result.subtitles}`);
    for (const warning of result.warnings) console.warn(`注意：${warning}`);
    return result;
  } finally {
    await server?.close();
  }
}

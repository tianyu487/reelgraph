/**
 * reelgraph render [--out out/video.mp4] [--scale 2] [--crf 18] [--url http://localhost:5173]
 *
 * Without --url it starts its own server for the project, renders and shuts it down.
 */
import path from 'node:path';
import { renderVideo } from './render-core.mjs';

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

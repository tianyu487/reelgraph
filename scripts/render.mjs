#!/usr/bin/env node
/**
 * npm run render -- [--out out/video.mp4] [--scale 2] [--crf 18] [--url http://localhost:5173]
 *
 * Without --url it starts its own dev server, renders and shuts it down.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderVideo } from './render-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { out: 'out/video.mp4', scale: 1, crf: 18, url: '' };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in opts)) throw new Error(`未知参数 ${argv[i]}`);
    const value = argv[++i];
    if (value === undefined) throw new Error(`参数 ${argv[i - 1]} 缺少取值`);
    opts[key] = typeof opts[key] === 'number' ? Number(value) : value;
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let server;
  let url = opts.url;
  if (!url) {
    const { createServer } = await import('vite');
    server = await createServer({ root, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } });
    await server.listen();
    const address = server.httpServer.address();
    url = `http://127.0.0.1:${address.port}`;
  }

  const started = Date.now();
  try {
    const result = await renderVideo({
      url,
      out: path.resolve(root, opts.out),
      scale: opts.scale,
      crf: opts.crf,
      onProgress(frame, total) {
        if (frame % 10 === 0 || frame === total) {
          process.stdout.write(`\r渲染中 ${frame}/${total} 帧`);
        }
      },
    });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.log(
      `\n完成：${result.out}\n${result.width}×${result.height} · ${result.fps}fps · ${(result.totalFrames / result.fps).toFixed(2)}s · ${result.sounds} 段声音 · 用时 ${seconds}s`,
    );
    if (result.subtitles) console.log(`字幕文件：${result.subtitles}`);
    for (const warning of result.warnings) console.warn(`注意：${warning}`);
  } finally {
    await server?.close();
  }
}

main().catch((err) => {
  console.error(`\n渲染失败：${err.message}`);
  process.exit(1);
});

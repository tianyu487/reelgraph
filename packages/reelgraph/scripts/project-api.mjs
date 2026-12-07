/**
 * Vite dev-server plugin: the small local API the editor talks to.
 *
 *   GET  /api/canvas        read canvas.json
 *   PUT  /api/canvas        write canvas.json
 *   POST /api/upload?name=  save an image, video or audio file to uploads/, returns { url }
 *   GET  /uploads/<file>    serve an uploaded file (with Range support, so videos can seek)
 *   POST /api/render        start an MP4 export
 *   GET  /api/render        export progress
 *   GET  /api/render/file   download the finished MP4
 *   POST /api/bake[?dry=1]  write the canvas edits into video.tsx (dry: only report)
 *   POST /api/figure        export one diagram { id } as SVG, PDF and PNG into figures/
 *   GET  /api/figure/file?name=  download an exported figure
 *   GET  /api/ai            AI panel: configuration, conversation, whether it is working
 *   POST /api/ai            AI panel: send a message { text, context }
 *   POST /api/ai/stop|undo|reset
 *   POST /api/ai/backend    AI panel: { id: 'api' | 'claude-code' | 'codex' }, who answers
 *
 * It only exists while `reelgraph dev` is running and only touches files inside the project folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createAiSession } from './ai-agent.mjs';
import { bake } from './bake.mjs';
import { writeFileAtomic } from './fsutil.mjs';
import { renderVideo } from './render-core.mjs';
import { figureModule, writeFigures } from './figure.mjs';

const FIGURE_TYPES = { '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.png': 'image/png' };

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.flac': 'audio/flac',
};

const UPLOAD_LIMIT = 2 * 1024 * 1024 * 1024;

/** Streams a request body to a file, so large videos never sit in memory. */
function saveBody(req, file, limit = UPLOAD_LIMIT) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file);
    let size = 0;
    const fail = (err) => {
      out.destroy();
      fs.rm(file, { force: true }, () => reject(err));
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        req.destroy();
        fail(new Error('文件超过 2 GB 上限'));
      }
    });
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', resolve);
    req.pipe(out);
  });
}

/** Sends a file, honouring a single-range request. Browsers need this to seek in video and audio. */
function sendFile(req, res, file, type) {
  const { size } = fs.statSync(file);
  res.setHeader('Content-Type', type);
  res.setHeader('Accept-Ranges', 'bytes');
  const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (!match || (match[1] === '' && match[2] === '')) {
    res.setHeader('Content-Length', size);
    return fs.createReadStream(file).pipe(res);
  }
  // "bytes=-500" means the last 500 bytes.
  let start = match[1] === '' ? Math.max(0, size - Number(match[2])) : Number(match[1]);
  let end = match[1] === '' || match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
  if (start >= size || start > end) {
    res.statusCode = 416;
    res.setHeader('Content-Range', `bytes */${size}`);
    return res.end();
  }
  res.statusCode = 206;
  res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  res.setHeader('Content-Length', end - start + 1);
  return fs.createReadStream(file, { start, end }).pipe(res);
}

function readBody(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('文件过大'));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

/**
 * The URL of a listening server, from its address: a wildcard address is reached on the loopback
 * address of the same family, an IPv6 address goes in brackets.
 * @param {import('node:net').AddressInfo | string | null | undefined} address
 */
export function serverUrl(address) {
  if (!address || typeof address !== 'object') return 'http://127.0.0.1:5173';
  const v6 = address.family === 'IPv6' || address.family === 6 || address.address.includes(':');
  let host = address.address;
  if (host === '::' || host === '0.0.0.0') host = v6 ? '::1' : '127.0.0.1';
  return `http://${v6 ? `[${host}]` : host}:${address.port}`;
}

export function projectApi({ projectDir }) {
  const canvasFile = path.join(projectDir, 'canvas.json');
  const uploadsDir = path.join(projectDir, 'uploads');
  const outFile = path.join(projectDir, 'out/video.mp4');
  const job = { state: 'idle', frame: 0, total: 0, error: '', warnings: [] };
  /** While the AI panel is changing files, the editor waits and reloads once at the end. */
  let holding = false;
  let ai = null;
  const inProject = (file) => !path.relative(projectDir, file).startsWith('..');

  return {
    name: 'reelgraph-project-api',
    apply: 'serve',

    handleHotUpdate({ file }) {
      if (holding && inProject(file)) return [];
    },

    configureServer(server) {
      // The headless browser that exports the video must reach this server where it really listens:
      // `localhost` is ::1 only on macOS (Node keeps the system's order), so 127.0.0.1 would be refused.
      const baseUrl = () => serverUrl(server.httpServer?.address());

      ai = createAiSession({
        projectDir,
        load: (id) => server.ssrLoadModule(id),
        invalidate: () => server.moduleGraph.invalidateAll(),
        hold: (on) => {
          holding = on;
        },
        reload: () => server.ws.send({ type: 'full-reload', path: '*' }),
      });

      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const isApi = url.pathname.startsWith('/api/');
        // Writes must come from the editor page itself, not from another site open in the browser.
        const origin = req.headers.origin;
        if (isApi && req.method !== 'GET' && origin && new URL(origin).host !== req.headers.host) {
          return json(res, 403, { error: 'cross-origin request refused' });
        }
        try {
          if (url.pathname === '/api/canvas') {
            if (req.method === 'GET') {
              let patch = {};
              try {
                patch = JSON.parse(fs.readFileSync(canvasFile, 'utf8'));
              } catch {
                // Missing or unreadable file means "no manual edits yet".
              }
              return json(res, 200, patch);
            }
            if (req.method === 'PUT') {
              const patch = JSON.parse((await readBody(req)).toString('utf8'));
              const text = JSON.stringify(patch, null, 2) + '\n';
              writeFileAtomic(canvasFile, text);
              ai.canvasWritten(text);
              return json(res, 200, { ok: true });
            }
          }

          if (url.pathname === '/api/upload' && req.method === 'POST') {
            const raw = path.basename(url.searchParams.get('name') ?? 'image.png');
            const ext = path.extname(raw).toLowerCase();
            if (!MIME[ext]) return json(res, 400, { error: `不支持的文件类型 ${ext || raw}。支持常见的图片、视频和音频格式。` });
            const stem = path.basename(raw, ext).replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 60) || 'image';
            fs.mkdirSync(uploadsDir, { recursive: true });
            let name = `${stem}${ext}`;
            for (let i = 2; fs.existsSync(path.join(uploadsDir, name)); i++) name = `${stem}-${i}${ext}`;
            await saveBody(req, path.join(uploadsDir, name));
            return json(res, 200, { url: `/uploads/${encodeURIComponent(name)}` });
          }

          if (url.pathname.startsWith('/uploads/') && req.method === 'GET') {
            const name = path.basename(decodeURIComponent(url.pathname.slice('/uploads/'.length)));
            const file = path.join(uploadsDir, name);
            const type = MIME[path.extname(name).toLowerCase()];
            if (!type || !fs.existsSync(file)) return json(res, 404, { error: 'not found' });
            return sendFile(req, res, file, type);
          }

          if (url.pathname === '/api/render') {
            if (req.method === 'POST' && job.state !== 'running') {
              Object.assign(job, { state: 'running', frame: 0, total: 0, error: '', warnings: [] });
              renderVideo({
                url: baseUrl(),
                out: outFile,
                onProgress: (frame, total) => Object.assign(job, { frame, total }),
              })
                .then((result) => Object.assign(job, { state: 'done', warnings: result.warnings }))
                .catch((err) => Object.assign(job, { state: 'error', error: err.message }));
            }
            return json(res, 200, job);
          }

          if (url.pathname === '/api/figure' && req.method === 'POST') {
            const { id } = JSON.parse((await readBody(req)).toString('utf8'));
            const { renderFigures } = await server.ssrLoadModule(figureModule);
            const project = (await server.ssrLoadModule(path.join(projectDir, 'video.tsx'))).default;
            let patch = {};
            try {
              patch = JSON.parse(fs.readFileSync(canvasFile, 'utf8'));
            } catch {
              // no manual edits
            }
            const [figure] = await renderFigures({ project, patch, ids: [String(id)] });
            if (figure.errors.length) return json(res, 200, { error: figure.errors.join('\n'), warnings: figure.warnings });
            const files = await writeFigures([figure], { outDir: path.join(projectDir, 'figures'), formats: ['svg', 'pdf', 'png'], dpi: 600 });
            return json(res, 200, { files: files.map((f) => path.basename(f)), warnings: figure.warnings });
          }

          if (url.pathname === '/api/figure/file' && req.method === 'GET') {
            const name = path.basename(url.searchParams.get('name') ?? '');
            const file = path.join(projectDir, 'figures', name);
            const type = FIGURE_TYPES[path.extname(name).toLowerCase()];
            if (!type || !fs.existsSync(file)) return json(res, 404, { error: 'not found' });
            return sendFile(req, res, file, type);
          }

          if (url.pathname === '/api/bake' && req.method === 'POST') {
            const result = await bake({
              projectDir,
              load: (id) => server.ssrLoadModule(id),
              invalidate: () => server.moduleGraph.invalidateAll(),
              dryRun: url.searchParams.has('dry'),
            });
            return json(res, 200, result);
          }

          if (url.pathname === '/api/ai') {
            if (req.method === 'GET') {
              await ai.refresh();
              return json(res, 200, ai.state());
            }
            if (req.method === 'POST') {
              const { text, context } = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
              if (!ai.send(text, context)) return json(res, 409, { error: 'AI 正在处理上一条消息' });
              return json(res, 200, ai.state());
            }
          }
          if (url.pathname.startsWith('/api/ai/') && req.method === 'POST') {
            const action = url.pathname.slice('/api/ai/'.length);
            if (action === 'backend') ai.setBackend(JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}').id);
            else if (action === 'stop') ai.stop();
            else if (action === 'undo') ai.undo();
            else if (action === 'reset') ai.reset();
            else return json(res, 404, { error: 'not found' });
            return json(res, 200, ai.state());
          }

          if (url.pathname === '/api/render/file' && req.method === 'GET') {
            if (!fs.existsSync(outFile)) return json(res, 404, { error: 'not rendered yet' });
            res.setHeader('Content-Type', 'video/mp4');
            res.setHeader('Content-Length', fs.statSync(outFile).size);
            res.setHeader('Content-Disposition', 'attachment; filename="video.mp4"');
            return fs.createReadStream(outFile).pipe(res);
          }
        } catch (err) {
          return json(res, 500, { error: err instanceof Error ? err.message : String(err) });
        }
        next();
      });
    },
  };
}

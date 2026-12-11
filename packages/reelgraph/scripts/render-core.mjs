/**
 * Frame-accurate export.
 *
 *   1. Picture: open the render page in headless Chrome, step through every
 *      frame, pipe screenshots into FFmpeg.
 *   2. Sound: the page lists every sound with its place on the timeline;
 *      FFmpeg trims, fades, delays and mixes them and adds the result to the file.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
];

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

export function findChrome() {
  const found = CHROME_CANDIDATES.find((p) => p && fs.existsSync(p));
  if (!found) {
    throw new Error('找不到 Chrome。请安装 Chrome，或用环境变量 CHROME_PATH 指定浏览器路径。');
  }
  return found;
}

/** Runs FFmpeg to completion and returns what it printed. Never rejects on a non-zero exit. */
function ffmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', (err) =>
      reject(new Error(err.code === 'ENOENT' ? '找不到 FFmpeg。请安装 FFmpeg，或用 FFMPEG_PATH 指定路径。' : err.message)),
    );
    child.on('close', (code) => resolve({ code, stderr }));
  });
}

const num = (n) => Number(n.toFixed(4)).toString();

const stamp = (seconds) => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

/** SubRip text for a list of { start, end, text } in seconds. */
export const formatSrt = (cues) =>
  cues.map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');

/**
 * Turns an asset address into something FFmpeg can open: files served by the
 * dev server get its URL, embedded data: files are written to a temp folder.
 */
function locate(src, baseUrl, tmpDir, index) {
  if (src.startsWith('blob:')) return null;
  if (src.startsWith('data:')) {
    const comma = src.indexOf(',');
    const header = src.slice(5, comma);
    const body = src.slice(comma + 1);
    const file = path.join(tmpDir, `embedded-${index}`);
    fs.writeFileSync(file, header.endsWith(';base64') ? Buffer.from(body, 'base64') : decodeURIComponent(body));
    return file;
  }
  return new URL(src, baseUrl).href;
}

/**
 * Mixes the clips into `out`, next to the picture from `silent`.
 * Returns warnings for sounds that had to be left out.
 */
async function mixAudio({ silent, out, clips, total, baseUrl, tmpDir }) {
  const warnings = [];
  const hasSound = new Map();
  const usable = [];

  for (const [i, clip] of clips.entries()) {
    const input = locate(clip.src, baseUrl, tmpDir, i);
    if (!input) {
      warnings.push(`${clip.id}：无法读取这个地址的声音，已跳过`);
      continue;
    }
    if (!hasSound.has(input)) {
      // With no output given FFmpeg just describes the input, which is all we need.
      const { stderr } = await ffmpeg(['-i', input]);
      const opened = /Input #0/.test(stderr);
      if (!opened) warnings.push(`${clip.id}：文件打不开，声音已跳过`);
      hasSound.set(input, opened && /Stream #0.*Audio:/.test(stderr));
    }
    // A video without a sound track is normal, not a problem worth reporting.
    if (hasSound.get(input)) usable.push({ ...clip, input });
  }

  if (usable.length === 0) {
    fs.copyFileSync(silent, out);
    return warnings;
  }

  const inputs = [];
  const chains = usable.map((clip, i) => {
    inputs.push('-ss', num(clip.from), '-t', num(clip.duration), '-i', clip.input);
    const steps = [
      'aresample=48000',
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      `volume=${num(clip.volume)}`,
    ];
    if (clip.fadeIn > 0) steps.push(`afade=t=in:st=0:d=${num(clip.fadeIn)}`);
    if (clip.fadeOut > 0) steps.push(`afade=t=out:st=${num(clip.duration - clip.fadeOut)}:d=${num(clip.fadeOut)}`);
    if (clip.at > 0) steps.push(`adelay=${Math.round(clip.at * 1000)}:all=1`);
    // Renumber timestamps from the samples themselves. A trimmed input followed by adelay can
    // carry timestamps that make amix emit garbage (seen with FFmpeg 6.1): silent, wrong length.
    steps.push('asetpts=N/SR/TB');
    return `[${i + 1}:a:0]${steps.join(',')}[a${i}]`;
  });
  const labels = usable.map((_, i) => `[a${i}]`).join('');
  // normalize=0: each sound keeps the loudness that was set for it, however many play at once.
  const mix =
    usable.length === 1
      ? `[a0]apad=whole_dur=${num(total)}[mix]`
      : `${labels}amix=inputs=${usable.length}:normalize=0:duration=longest,asetpts=N/SR/TB,apad=whole_dur=${num(total)}[mix]`;

  const { code, stderr } = await ffmpeg([
    '-y',
    '-loglevel', 'error',
    '-i', silent,
    ...inputs,
    '-filter_complex', [...chains, mix].join(';'),
    '-map', '0:v:0',
    '-map', '[mix]',
    '-c:v', 'copy',
    '-c:a', 'aac',
    '-b:a', '192k',
    '-t', num(total),
    '-movflags', '+faststart',
    out,
  ]);
  if (code !== 0) {
    // The picture is already rendered; do not throw it away because of the sound.
    fs.copyFileSync(silent, out);
    warnings.push(`混音失败，已导出无声版本：${stderr.trim().split('\n').pop()}`);
  }
  return warnings;
}

/**
 * @param {object} opts
 * @param {string} opts.url       Base URL of the running dev server, e.g. http://localhost:5173
 * @param {string} opts.out       Output file (.mp4)
 * @param {number} [opts.scale]   2 renders at double resolution
 * @param {number} [opts.crf]     x264 quality, lower is better (default 18)
 * @param {(frame: number, total: number) => void} [opts.onProgress]
 */
/**
 * On Linux, Chrome takes text hinting and anti-aliasing from the system's fontconfig,
 * so the same video came out with slightly different text on different machines.
 * The export browser gets the system configuration (fonts, aliases) with those
 * render settings fixed on top. Other systems do not read fontconfig.
 */
function pinnedFontConfig() {
  if (process.platform !== 'linux' || process.env.FONTCONFIG_FILE) return null;
  const file = path.join(os.tmpdir(), 'reelgraph-fonts.conf');
  const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <match target="font">
    <edit name="antialias" mode="assign"><bool>true</bool></edit>
    <edit name="hinting" mode="assign"><bool>false</bool></edit>
    <edit name="hintstyle" mode="assign"><const>hintnone</const></edit>
    <edit name="autohint" mode="assign"><bool>false</bool></edit>
    <edit name="rgba" mode="assign"><const>none</const></edit>
    <edit name="lcdfilter" mode="assign"><const>lcdnone</const></edit>
    <edit name="embeddedbitmap" mode="assign"><bool>false</bool></edit>
  </match>
</fontconfig>
`;
  try {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== xml) fs.writeFileSync(file, xml);
    return file;
  } catch {
    return null;
  }
}

/** Headless Chrome on the export page, sized to the video. The caller closes `browser`. */
/** Headless Chrome with the export settings (sRGB, pinned text rendering). The caller closes it. */
export async function launchBrowser() {
  const { default: puppeteer } = await import('puppeteer-core');
  const args = ['--hide-scrollbars', '--force-color-profile=srgb'];
  // Chrome's sandbox cannot start as root (containers, CI).
  if (process.getuid?.() === 0 || process.env.REELGRAPH_NO_SANDBOX) args.push('--no-sandbox');
  const env = { ...process.env };
  const fontConfig = pinnedFontConfig();
  if (fontConfig) env.FONTCONFIG_FILE = fontConfig;
  return puppeteer.launch({ executablePath: findChrome(), headless: true, args, env });
}

export async function openRenderPage(url, scale = 1) {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    page.on('pageerror', (err) => console.error('[render page]', err.message));
    await page.goto(new URL('/render.html', url).href, { waitUntil: 'load' });
    await page.waitForFunction('window.__reel && window.__reel.ready', { timeout: 60_000 });
    const info = await page.evaluate(() => window.__reel.info);
    if (info.totalFrames < 1) throw new Error('输出序列为空：请先把至少一个场景连到「输出」节点。');
    await page.setViewport({ width: info.width, height: info.height, deviceScaleFactor: scale });
    return { browser, page, info };
  } catch (err) {
    await browser.close();
    throw err;
  }
}

/** Shows a frame; a diagram that cannot be drawn there stops the export (its message would be in the picture). */
async function showFrame(page, frame, info) {
  const problem = await page.evaluate(async (f) => {
    await window.__reel.setFrame(f);
    return document.querySelector('[data-reel-error]')?.textContent ?? null;
  }, frame);
  if (problem) throw new Error(`第 ${frame} 帧（${(frame / info.fps).toFixed(2)} s）有图示画不出来，没有导出：${problem.trim().split('\n').slice(0, 3).join(' ')}\n运行 reelgraph check 查看全部问题。`);
}

/**
 * Single frames as PNG files: `<outDir>/frame-<n>.png`. Frames past the end are
 * clamped to the last one. Returns the files written.
 */
export async function renderStills({ url, frames, outDir, scale = 1 }) {
  const { browser, page, info } = await openRenderPage(url, scale);
  try {
    fs.mkdirSync(outDir, { recursive: true });
    const files = [];
    const clamped = frames.filter((f) => Math.round(f) < 0 || Math.round(f) > info.totalFrames - 1);
    for (const requested of frames) {
      const frame = Math.max(0, Math.min(info.totalFrames - 1, Math.round(requested)));
      await showFrame(page, frame, info);
      const file = path.join(outDir, `frame-${frame}.png`);
      fs.writeFileSync(file, await page.screenshot({ type: 'png' }));
      files.push(file);
    }
    const warnings = await page.evaluate(() => window.__reel.warnings);
    if (clamped.length) warnings.push(`视频只有第 0–${info.totalFrames - 1} 帧：${clamped.join('、')} 超出范围，导出的是最近的一帧`);
    return { ...info, files, warnings };
  } finally {
    await browser.close();
  }
}

export async function renderVideo({ url, out, scale = 1, crf = 18, onProgress }) {
  out = path.resolve(out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  // Before starting Chrome: a missing FFmpeg is said plainly, not found after the first frames.
  await ffmpeg(['-version']);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reelgraph-'));
  const silent = path.join(tmpDir, 'picture.mp4');

  const { browser, page, info } = await openRenderPage(url, scale);
  let encoder;
  try {
    const clips = await page.evaluate(() => window.__reel.audio);

    encoder = spawn(
      FFMPEG,
      [
        '-y',
        '-loglevel', 'error',
        '-f', 'image2pipe',
        '-framerate', String(info.fps),
        '-i', '-',
        '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2',
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-crf', String(crf),
        '-movflags', '+faststart',
        silent,
      ],
      { stdio: ['pipe', 'inherit', 'pipe'] },
    );
    let encoderError = '';
    encoder.stderr.on('data', (chunk) => (encoderError += chunk));
    // not once(encoder, 'close'): that rejects with the raw spawn error, which nothing awaits yet
    const closed = new Promise((resolve) => encoder.on('close', (code) => resolve([code])));
    const failed = new Promise((_, reject) =>
      encoder.on('error', (err) =>
        reject(new Error(err.code === 'ENOENT' ? '找不到 FFmpeg。请安装 FFmpeg，或用 FFMPEG_PATH 指定路径。' : err.message)),
      ),
    );
    // Without this, a missing ffmpeg surfaces as an unrelated EPIPE on the first write.
    encoder.stdin.on('error', () => {});

    const frames = (async () => {
      for (let frame = 0; frame < info.totalFrames; frame++) {
        await showFrame(page, frame, info);
        const shot = await page.screenshot({ type: 'png', optimizeForSpeed: true });
        if (!encoder.stdin.write(shot)) await once(encoder.stdin, 'drain');
        onProgress?.(frame + 1, info.totalFrames);
      }
      encoder.stdin.end();
      const [code] = await closed;
      if (code !== 0) throw new Error(`FFmpeg 失败（退出码 ${code}）：${encoderError.trim()}`);
    })();
    await Promise.race([frames, failed]);

    const warnings = await page.evaluate(() => window.__reel.warnings);
    warnings.push(
      ...(await mixAudio({ silent, out, clips, total: info.totalFrames / info.fps, baseUrl: url, tmpDir })),
    );
    // Subtitles are burned into the picture; the same lines also go into a file players and platforms can read.
    const cues = await page.evaluate(() => window.__reel.captions);
    const subtitles = out.replace(/\.[^./\\]+$/, '') + '.srt';
    if (cues.length > 0) fs.writeFileSync(subtitles, formatSrt(cues));
    else fs.rmSync(subtitles, { force: true }); // do not leave a stale file from an earlier export
    return { ...info, out, sounds: clips.length, subtitles: cues.length > 0 ? subtitles : null, warnings };
  } finally {
    encoder?.stdin.destroy();
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

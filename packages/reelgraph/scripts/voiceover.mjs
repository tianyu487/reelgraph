/**
 * `reelgraph voiceover`: a spoken voice-over from the video's subtitles, through a
 * text-to-speech service.
 *
 * Every subtitle line becomes one clip, placed where the line starts on the
 * final timeline. The service is chosen from environment variables or from
 * `.env` / `.env.local` in the project folder (the environment wins):
 *
 *   DASHSCOPE_API_KEY        Alibaba Cloud Model Studio (百炼): CosyVoice / Qwen-Audio-TTS
 *   DASHSCOPE_BASE_URL         its address; a workspace address such as
 *                              https://<WorkspaceId>.cn-beijing.maas.aliyuncs.com (default https://dashscope.aliyuncs.com)
 *   OPENAI_API_KEY           OpenAI (or a service with the same /audio/speech endpoint)
 *   OPENAI_BASE_URL            its address (default https://api.openai.com/v1)
 *   REELGRAPH_TTS_PROVIDER   'dashscope' or 'openai', when both keys are set (default: dashscope)
 *   REELGRAPH_TTS_MODEL      default cosyvoice-v3-flash / gpt-4o-mini-tts
 *   REELGRAPH_TTS_VOICE      default longanyang / coral
 *   REELGRAPH_TTS_RATE       speaking rate, 1 = normal (DashScope 0.5–2, OpenAI 0.25–4)
 *   REELGRAPH_TTS_INSTRUCTION  how to speak, in words ("平稳清晰的讲解语气")
 *
 * Files, all in voiceover/ of the project:
 *   script.json    one entry per subtitle line; `say` is what is spoken (edit it to spell out
 *                  numbers and symbols: "0.355(11)" → "零点三五五，误差零点零一一"). Kept across runs.
 *   clips/*.mp3    the audio, named by a hash of the text and the voice settings, so a line is
 *                  synthesised again only when its text or the settings change.
 *   voiceover.ts   generated: `voiceAssets` and `voiceTracks` to spread into defineVideo.
 *   voiceover.json what was generated, with each clip's length; `reelgraph check` compares it
 *                  with the subtitles and warns when they have moved.
 *
 * The key is read here and sent only to the service; it is never written to a file.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from './ai-config.mjs';
import { corePatch, createProjectServer, packageDir } from './vite-config.mjs';

export const VOICE_DIR = 'voiceover';

const DEFAULTS = {
  dashscope: { model: 'cosyvoice-v3-flash', voice: 'longanyang', baseUrl: 'https://dashscope.aliyuncs.com' },
  openai: { model: 'gpt-4o-mini-tts', voice: 'coral', baseUrl: 'https://api.openai.com/v1' },
};

function readEnvFiles(projectDir) {
  const out = {};
  for (const name of ['.env', '.env.local']) {
    try {
      Object.assign(out, parseEnv(fs.readFileSync(path.join(projectDir, name), 'utf8')));
    } catch {
      // no such file
    }
  }
  return out;
}

/**
 * DashScope addresses come in several spellings: the bare host, the host with /api/v1, or the
 * OpenAI-compatible address (/compatible-mode/v1) a user copied for the chat models. All of them
 * name the same host; speech synthesis lives under /api/v1 there.
 */
export function dashscopeHost(url) {
  const u = new URL(url);
  return `${u.protocol}//${u.host}`;
}

/**
 * @returns {{ ok: true, provider: 'dashscope' | 'openai', apiKey: string, baseUrl: string, model: string,
 *             voice: string, rate?: number, instruction?: string } | { ok: false, error: string }}
 */
export function loadTtsConfig(projectDir, env = process.env) {
  const all = { ...readEnvFiles(projectDir), ...Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== '')) };
  let provider = all.REELGRAPH_TTS_PROVIDER?.toLowerCase();
  if (provider && provider !== 'dashscope' && provider !== 'openai') {
    return { ok: false, error: `REELGRAPH_TTS_PROVIDER 只能是 dashscope 或 openai，现在是 ${provider}` };
  }
  provider ??= all.DASHSCOPE_API_KEY ? 'dashscope' : all.OPENAI_API_KEY ? 'openai' : undefined;
  if (!provider) {
    return {
      ok: false,
      error:
        '还没有配置语音合成服务。在项目文件夹的 .env.local 里写上 DASHSCOPE_API_KEY=…（阿里云百炼）' +
        '或 OPENAI_API_KEY=…（OpenAI）；百炼的业务空间地址写在 DASHSCOPE_BASE_URL。',
    };
  }
  const apiKey = provider === 'dashscope' ? all.DASHSCOPE_API_KEY : all.OPENAI_API_KEY;
  if (!apiKey) return { ok: false, error: `REELGRAPH_TTS_PROVIDER 是 ${provider}，但没有 ${provider === 'dashscope' ? 'DASHSCOPE_API_KEY' : 'OPENAI_API_KEY'}` };
  const d = DEFAULTS[provider];
  let baseUrl = (provider === 'dashscope' ? all.DASHSCOPE_BASE_URL : all.OPENAI_BASE_URL) || d.baseUrl;
  try {
    baseUrl = provider === 'dashscope' ? dashscopeHost(baseUrl) : new URL(baseUrl).href.replace(/\/+$/, '');
  } catch {
    return { ok: false, error: `语音服务地址不是网址：${baseUrl}` };
  }
  let rate;
  if (all.REELGRAPH_TTS_RATE) {
    rate = Number(all.REELGRAPH_TTS_RATE);
    const [lo, hi] = provider === 'dashscope' ? [0.5, 2] : [0.25, 4];
    if (!Number.isFinite(rate) || rate < lo || rate > hi) {
      return { ok: false, error: `REELGRAPH_TTS_RATE 应在 ${lo}–${hi} 之间，现在是 ${all.REELGRAPH_TTS_RATE}` };
    }
  }
  return {
    ok: true,
    provider,
    apiKey,
    baseUrl,
    model: all.REELGRAPH_TTS_MODEL || d.model,
    voice: all.REELGRAPH_TTS_VOICE || d.voice,
    ...(rate !== undefined && { rate }),
    ...(all.REELGRAPH_TTS_INSTRUCTION && { instruction: all.REELGRAPH_TTS_INSTRUCTION }),
  };
}

/** What decides how a line sounds: the clip's file name is a hash of this. The key is not part of it. */
export function voiceSettings(cfg) {
  const { provider, model, voice, rate, instruction } = cfg;
  return { provider, model, voice, ...(rate !== undefined && { rate }), ...(instruction && { instruction }) };
}

export function clipName(settings, say) {
  const hash = crypto.createHash('sha256').update(JSON.stringify({ ...settings, say })).digest('hex').slice(0, 16);
  return `${hash}.mp3`;
}

async function errorText(res) {
  const body = await res.text().catch(() => '');
  try {
    const j = JSON.parse(body);
    const msg = j.message ?? j.error?.message ?? j.error ?? body;
    const code = j.code ?? j.error?.code;
    return `${res.status}${code ? ` ${code}` : ''}：${typeof msg === 'string' ? msg : JSON.stringify(msg)}`;
  } catch {
    return `${res.status}：${body.slice(0, 300) || res.statusText}`;
  }
}

/** One line of text → MP3 bytes. */
export async function synthesize(cfg, text, fetchImpl = fetch) {
  if (cfg.provider === 'dashscope') {
    const res = await fetchImpl(`${cfg.baseUrl}/api/v1/services/audio/tts/SpeechSynthesizer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model,
        input: {
          text,
          voice: cfg.voice,
          format: 'mp3',
          sample_rate: 44100,
          ...(cfg.rate !== undefined && { rate: cfg.rate }),
          ...(cfg.instruction && { instruction: cfg.instruction }),
        },
      }),
    });
    if (!res.ok) throw new Error(`百炼语音合成失败 ${await errorText(res)}`);
    const json = await res.json();
    const url = json?.output?.audio?.url;
    if (!url) throw new Error(`百炼的回复里没有音频地址：${JSON.stringify(json).slice(0, 300)}`);
    const audio = await fetchImpl(url);
    if (!audio.ok) throw new Error(`下载合成的音频失败 ${audio.status}`);
    return Buffer.from(await audio.arrayBuffer());
  }
  const res = await fetchImpl(`${cfg.baseUrl}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.model,
      voice: cfg.voice,
      input: text,
      response_format: 'mp3',
      ...(cfg.rate !== undefined && { speed: cfg.rate }),
      ...(cfg.instruction && { instructions: cfg.instruction }),
    }),
  });
  if (!res.ok) throw new Error(`OpenAI 语音合成失败 ${await errorText(res)}`);
  return Buffer.from(await res.arrayBuffer());
}

// ── MP3 length, without FFmpeg ───────────────────────────────────────────────
// Each MPEG audio frame carries a fixed number of samples, so the length is the sum over the
// frames. A first frame holding a Xing / Info / VBRI header carries no sound and is not counted.

const BITRATES = {
  // [version][layer] → kbps by index (MPEG 1, MPEG 2/2.5; layers I, II, III)
  1: {
    1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
    2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
    3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  },
  2: {
    1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
    2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
    3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  },
};
const RATES = { 1: [44100, 48000, 32000], 2: [22050, 24000, 16000], 2.5: [11025, 12000, 8000] };

function frameAt(b, i) {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const v = (b[i + 1] >> 3) & 3; // 0: 2.5, 2: 2, 3: 1
  const l = (b[i + 1] >> 1) & 3; // 1: III, 2: II, 3: I
  const br = (b[i + 2] >> 4) & 15;
  const sr = (b[i + 2] >> 2) & 3;
  if (v === 1 || l === 0 || br === 0 || br === 15 || sr === 3) return null;
  const version = v === 3 ? 1 : v === 2 ? 2 : 2.5;
  const layer = 4 - l;
  const rate = RATES[version][sr];
  const kbps = BITRATES[version === 1 ? 1 : 2][layer][br];
  const pad = (b[i + 2] >> 1) & 1;
  const samples = layer === 1 ? 384 : layer === 3 && version !== 1 ? 576 : 1152;
  const length = layer === 1 ? (Math.floor((12 * kbps * 1000) / rate) + pad) * 4 : Math.floor(((samples / 8) * kbps * 1000) / rate) + pad;
  return { samples, rate, length, version, mono: (b[i + 3] >> 6) === 3 };
}

/** Seconds of sound in an MP3 file; null when it holds no MPEG audio frames. */
export function mp3Seconds(buf) {
  let i = 0;
  if (buf.length >= 10 && buf.toString('latin1', 0, 3) === 'ID3') {
    const size = ((buf[6] & 0x7f) << 21) | ((buf[7] & 0x7f) << 14) | ((buf[8] & 0x7f) << 7) | (buf[9] & 0x7f);
    i = 10 + size + (buf[5] & 0x10 ? 10 : 0);
  }
  let seconds = 0;
  let frames = 0;
  while (i < buf.length) {
    const f = frameAt(buf, i);
    if (!f || f.length < 4) {
      if (frames > 0 && i + 128 >= buf.length) break; // ID3v1 tag at the end
      i++;
      continue;
    }
    if (frames === 0) {
      const side = f.version === 1 ? (f.mono ? 17 : 32) : f.mono ? 9 : 17;
      const tag = buf.toString('latin1', i + 4 + side, i + 8 + side);
      const vbri = buf.toString('latin1', i + 36, i + 40);
      frames++;
      if (tag === 'Xing' || tag === 'Info' || vbri === 'VBRI') {
        i += f.length;
        continue;
      }
    } else frames++;
    seconds += f.samples / f.rate;
    i += f.length;
  }
  return frames > 0 ? seconds : null;
}

// ── The script: what each subtitle line says ────────────────────────────────

/**
 * Lines of the new subtitles, each with the `say` text kept from the old script when the
 * subtitle text is the same (the n-th line with that text takes the n-th old entry with it).
 */
export function mergeScript(cues, old = []) {
  const pool = new Map();
  for (const e of old) {
    if (typeof e?.text !== 'string') continue;
    if (!pool.has(e.text)) pool.set(e.text, []);
    pool.get(e.text).push(e);
  }
  return cues.map((c) => {
    const prev = pool.get(c.text)?.shift();
    const say = typeof prev?.say === 'string' && prev.say.trim() ? prev.say : c.text;
    return { start: round3(c.start), end: round3(c.end), text: c.text, say };
  });
}

const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Whether each clip fits: it must end before the next clip starts (else two voices talk at once)
 * and before the video ends. Running past its own subtitle line is only noted.
 */
export function fitReport(lines, totalSeconds) {
  const errors = [];
  const notes = [];
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    const limit = next ? next.start : totalSeconds;
    const label = `第 ${i + 1} 句（${fmt(l.start)} 起，“${short(l.text)}”）`;
    if (l.start + l.seconds > limit + 0.005) {
      const room = limit - l.start;
      errors.push(
        `${label}配音 ${l.seconds.toFixed(2)} s，` +
          (next ? `到下一句只有 ${room.toFixed(2)} s，会和下一句重叠` : `到片尾只有 ${room.toFixed(2)} s，会被截断`) +
          `：加长这段画面、把后面的字幕往后挪，或在 voiceover/script.json 里缩短 say。`,
      );
    } else if (l.start + l.seconds > l.end + 0.3) {
      notes.push(`${label}配音比字幕多说 ${(l.start + l.seconds - l.end).toFixed(2)} s（字幕先消失）。`);
    }
  });
  return { errors, notes };
}

const fmt = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const short = (t) => (t.length > 18 ? `${t.slice(0, 17)}…` : t);

/** The module video.tsx imports: an audio asset and a whole-video track per line. */
export function voiceoverModule(lines, fps) {
  const ids = lines.map((_, i) => `vo${String(i + 1).padStart(3, '0')}`);
  const out = [
    '// Generated by `reelgraph voiceover` — do not edit. Run it again after changing subtitles,',
    '// scene lengths or voiceover/script.json. Use it in video.tsx:',
    "//   import { voiceAssets, voiceTracks } from './voiceover/voiceover';",
    '//   assets: { ...voiceAssets, … },  tracks: { ...voiceTracks, … }',
    "import { audio, track } from 'reelgraph';",
    ...lines.map((l, i) => `import ${ids[i]}Src from './clips/${l.file}';`),
    '',
    'export const voiceAssets = {',
    ...lines.map((l, i) => `  ${ids[i]}: audio(${ids[i]}Src, { label: ${JSON.stringify(`配音 ${i + 1}：${short(l.text)}`)} }),`),
    '};',
    '',
    '/** Each clip starts where its subtitle line starts (frame numbers of the whole video). */',
    'export const voiceTracks = {',
    ...lines.map((l, i) => `  ${ids[i]}: track(${JSON.stringify(ids[i])}, { start: ${Math.round(l.start * fps)} }),`),
    '};',
    '',
  ];
  return out.join('\n');
}

/** Subtitle lines on the final timeline, with the canvas layer applied, and the video's length. */
async function projectCues(projectDir) {
  const server = await createProjectServer(projectDir, { middlewareMode: true, hmr: false, ws: false });
  try {
    let patch = {};
    try {
      patch = JSON.parse(fs.readFileSync(path.join(projectDir, 'canvas.json'), 'utf8'));
    } catch {
      // no manual edits
    }
    const project = (await server.ssrLoadModule(path.join(projectDir, 'video.tsx'))).default;
    const { resolveDoc } = await server.ssrLoadModule(corePatch);
    const { captionCues, totalFrames } = await server.ssrLoadModule(path.join(packageDir, 'src/core/timeline.ts'));
    const { doc } = resolveDoc(project.doc, patch);
    return { cues: captionCues(doc), fps: doc.fps, totalSeconds: totalFrames(doc) / doc.fps };
  } finally {
    await server.close();
  }
}

/**
 * The warning `reelgraph check` prints when voiceover.json was made for other subtitles:
 * lines added, removed, re-worded or moved by more than a frame.
 */
export function staleVoiceover(manifest, cues, fps) {
  const lines = manifest?.lines;
  if (!Array.isArray(lines)) return null;
  const tol = 1 / fps + 1e-6;
  const same =
    lines.length === cues.length &&
    lines.every((l, i) => l.text === cues[i].text && Math.abs(l.start - cues[i].start) <= tol);
  return same ? null : '配音（voiceover/）是按之前的字幕生成的，字幕或场景时长已经变了：运行 npx reelgraph voiceover 重新对齐。';
}

/**
 * @param {{ projectDir: string, dryRun?: boolean, env?: Record<string, string | undefined>,
 *           fetchImpl?: typeof fetch, log?: (s: string) => void }} opts
 */
export async function runVoiceover({ projectDir, dryRun = false, env = process.env, fetchImpl = fetch, log = console.log }) {
  const dir = path.join(projectDir, VOICE_DIR);
  const clipsDir = path.join(dir, 'clips');
  const { cues, fps, totalSeconds } = await projectCues(projectDir);
  if (cues.length === 0) throw new Error('视频里没有字幕。配音按字幕逐句生成：先给视频加上字幕（captions）。');

  const scriptFile = path.join(dir, 'script.json');
  let old = [];
  try {
    old = JSON.parse(fs.readFileSync(scriptFile, 'utf8')).lines ?? [];
  } catch {
    // first run
  }
  const script = mergeScript(cues, old);

  const cfg = loadTtsConfig(projectDir, env);
  if (!cfg.ok && !dryRun) throw new Error(cfg.error);
  const settings = cfg.ok ? voiceSettings(cfg) : null;

  const todo = settings ? script.filter((l) => !fs.existsSync(path.join(clipsDir, clipName(settings, l.say)))) : script;
  const chars = todo.reduce((n, l) => n + [...l.say].length, 0);
  if (dryRun) {
    log(`字幕 ${script.length} 句，需要合成 ${todo.length} 句（${chars} 个字符）${cfg.ok ? `，用 ${cfg.provider} · ${cfg.model} · ${cfg.voice}` : `。${cfg.error}`}`);
    for (const l of todo) log(`  ${fmt(l.start)}  ${l.say}`);
    return { script, todo, written: false };
  }

  fs.mkdirSync(clipsDir, { recursive: true });
  // The script is written first, so the lines are there to edit even if a request fails.
  fs.writeFileSync(scriptFile, `${JSON.stringify({ lines: script.map(({ start, end, text, say }) => ({ start, end, text, say })) }, null, 2)}\n`);

  log(`字幕 ${script.length} 句，合成 ${todo.length} 句（${chars} 个字符，${cfg.provider} · ${cfg.model} · ${cfg.voice}）…`);
  const lines = [];
  for (const [i, l] of script.entries()) {
    const file = clipName(settings, l.say);
    const full = path.join(clipsDir, file);
    if (!fs.existsSync(full)) {
      const bytes = await synthesize(cfg, l.say, fetchImpl);
      if (mp3Seconds(bytes) === null) throw new Error(`第 ${i + 1} 句：服务返回的不是 MP3 音频`);
      fs.writeFileSync(full, bytes);
      log(`  ✓ ${i + 1}/${script.length}  ${short(l.say)}`);
    }
    lines.push({ ...l, file, seconds: round3(mp3Seconds(fs.readFileSync(full))) });
  }

  // clips no line uses any more (old wordings, other voices) are left in place: they cost money to make
  fs.writeFileSync(path.join(dir, 'voiceover.ts'), voiceoverModule(lines, fps));
  fs.writeFileSync(
    path.join(dir, 'voiceover.json'),
    `${JSON.stringify({ voice: settings, fps, lines: lines.map(({ start, end, text, say, file, seconds }) => ({ start, end, text, say, file, seconds })) }, null, 2)}\n`,
  );

  const { errors, notes } = fitReport(lines, totalSeconds);
  log(`已写出 ${path.join(VOICE_DIR, 'voiceover.ts')}。在 video.tsx 里：`);
  log("  import { voiceAssets, voiceTracks } from './voiceover/voiceover';");
  log('  assets: { ...voiceAssets, … },  tracks: { ...voiceTracks, … }');
  if (notes.length) {
    log('提醒：');
    for (const n of notes) log(`- ${n}`);
  }
  if (errors.length) {
    log(`有 ${errors.length} 句配音放不下：`);
    for (const e of errors) log(`- ${e}`);
    process.exitCode = 1;
  }
  return { script, lines, errors, notes, written: true };
}

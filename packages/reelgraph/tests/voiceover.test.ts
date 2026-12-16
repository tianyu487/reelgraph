import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFolder } from '../scripts/check.mjs';
import {
  clipName,
  dashscopeHost,
  fitReport,
  loadTtsConfig,
  mergeScript,
  mp3Seconds,
  runVoiceover,
  staleVoiceover,
  synthesize,
  voiceSettings,
} from '../scripts/voiceover.mjs';
import { copyDemo } from './demo-copy.mjs';

// MPEG-1 Layer III, 128 kbit/s, 44.1 kHz, stereo, no padding: 417 bytes and 1152 samples a frame.
const FRAME = 1152 / 44100;
function fakeMp3(frames: number, { id3 = false, xing = false } = {}): Buffer {
  const frame = () => {
    const f = Buffer.alloc(417);
    f.set([0xff, 0xfb, 0x90, 0x00]);
    return f;
  };
  const parts: Buffer[] = [];
  if (id3) {
    const tag = Buffer.alloc(10 + 300);
    tag.write('ID3', 0, 'latin1');
    tag.set([4, 0, 0, 0, 0, 2, 0x2c], 3); // size 300 as a sync-safe integer: 2·128 + 44
    parts.push(tag);
  }
  if (xing) {
    const f = frame();
    f.write('Info', 4 + 32, 'latin1');
    parts.push(f);
  }
  for (let i = 0; i < frames; i++) parts.push(frame());
  return Buffer.concat(parts);
}

/** A stand-in for a speech service: 0.15 s of sound per character, and a log of the requests. */
function fakeService(perChar = 0.15) {
  const calls: { url: string; body: any; auth: string | null }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (url.startsWith('https://files.example/')) {
      const chars = Number(new URL(url).searchParams.get('chars'));
      return new Response(new Uint8Array(fakeMp3(Math.ceil((chars * perChar) / FRAME))));
    }
    const body = JSON.parse(String(init?.body));
    calls.push({ url, body, auth: new Headers(init?.headers).get('authorization') });
    const text: string = body.input?.text ?? body.input;
    if (url.endsWith('/audio/speech')) return new Response(new Uint8Array(fakeMp3(Math.ceil(([...text].length * perChar) / FRAME))));
    return Response.json({
      output: { audio: { data: '', url: `https://files.example/a.mp3?chars=${[...text].length}`, expires_at: 0 }, finish_reason: 'stop' },
      usage: { characters: [...text].length },
      request_id: 'r1',
    });
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const dashEnv = {
  DASHSCOPE_API_KEY: 'sk-test',
  DASHSCOPE_BASE_URL: 'https://ws-abc.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
  OPENAI_API_KEY: undefined,
  REELGRAPH_TTS_PROVIDER: undefined,
};

describe('MP3 length', () => {
  it('sums the frames, skipping an ID3 tag and a Xing/Info frame', () => {
    expect(mp3Seconds(fakeMp3(100))).toBeCloseTo(100 * FRAME, 9);
    expect(mp3Seconds(fakeMp3(100, { id3: true, xing: true }))).toBeCloseTo(100 * FRAME, 9);
    expect(mp3Seconds(Buffer.from('not audio at all'))).toBeNull();
  });
});

describe('configuration', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-tts-'));

  it('takes the host from any spelling of a DashScope address', () => {
    expect(dashscopeHost('https://ws-abc.cn-beijing.maas.aliyuncs.com/compatible-mode/v1')).toBe('https://ws-abc.cn-beijing.maas.aliyuncs.com');
    expect(dashscopeHost('https://dashscope.aliyuncs.com/api/v1')).toBe('https://dashscope.aliyuncs.com');
  });

  it('picks the service from the keys, with defaults for model and voice', () => {
    const cfg = loadTtsConfig(dir, dashEnv);
    expect(cfg).toMatchObject({ ok: true, provider: 'dashscope', baseUrl: 'https://ws-abc.cn-beijing.maas.aliyuncs.com', model: 'cosyvoice-v3-flash', voice: 'longanyang' });
    expect(loadTtsConfig(dir, { OPENAI_API_KEY: 'sk-o', DASHSCOPE_API_KEY: undefined })).toMatchObject({ ok: true, provider: 'openai', model: 'gpt-4o-mini-tts', baseUrl: 'https://api.openai.com/v1' });
  });

  it('reads .env.local, and the environment wins', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-tts-env-'));
    fs.writeFileSync(path.join(d, '.env.local'), 'DASHSCOPE_API_KEY=sk-file\nREELGRAPH_TTS_VOICE=longxiaochun\nREELGRAPH_TTS_RATE=1.1\n');
    expect(loadTtsConfig(d, {})).toMatchObject({ ok: true, apiKey: 'sk-file', voice: 'longxiaochun', rate: 1.1 });
    expect(loadTtsConfig(d, { REELGRAPH_TTS_VOICE: 'longanyang' })).toMatchObject({ voice: 'longanyang' });
  });

  it('says what is missing or out of range', () => {
    expect(loadTtsConfig(dir, { DASHSCOPE_API_KEY: undefined, OPENAI_API_KEY: undefined })).toMatchObject({ ok: false });
    const slow = loadTtsConfig(dir, { ...dashEnv, REELGRAPH_TTS_RATE: '3' });
    expect(slow.ok).toBe(false);
    expect(!slow.ok && slow.error).toMatch(/0\.5–2/);
    expect(loadTtsConfig(dir, { ...dashEnv, REELGRAPH_TTS_PROVIDER: 'openai' })).toMatchObject({ ok: false });
  });

  it('names a clip by its text and voice settings, never by the key', () => {
    const a = loadTtsConfig(dir, dashEnv);
    const b = loadTtsConfig(dir, { ...dashEnv, DASHSCOPE_API_KEY: 'sk-other' });
    if (!a.ok || !b.ok) throw new Error('config');
    expect(clipName(voiceSettings(a), '你好')).toBe(clipName(voiceSettings(b), '你好'));
    expect(clipName(voiceSettings(a), '你好')).not.toBe(clipName(voiceSettings(a), '你好。'));
    const c = loadTtsConfig(dir, { ...dashEnv, REELGRAPH_TTS_VOICE: 'longxiaochun' });
    if (!c.ok) throw new Error('config');
    expect(clipName(voiceSettings(c), '你好')).not.toBe(clipName(voiceSettings(a), '你好'));
  });
});

describe('requests', () => {
  it('DashScope: the SpeechSynthesizer endpoint, then the audio URL it returns', async () => {
    const { calls, fetchImpl } = fakeService();
    const cfg = loadTtsConfig('/nonexistent', { ...dashEnv, REELGRAPH_TTS_RATE: '0.9', REELGRAPH_TTS_INSTRUCTION: '平稳清晰' });
    if (!cfg.ok) throw new Error(cfg.error);
    const mp3 = await synthesize(cfg, '十个字的一句测试文本', fetchImpl);
    expect(calls[0].url).toBe('https://ws-abc.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer');
    expect(calls[0].auth).toBe('Bearer sk-test');
    expect(calls[0].body).toEqual({
      model: 'cosyvoice-v3-flash',
      input: { text: '十个字的一句测试文本', voice: 'longanyang', format: 'mp3', sample_rate: 44100, rate: 0.9, instruction: '平稳清晰' },
    });
    expect(mp3Seconds(mp3)).toBeCloseTo(Math.ceil(1.5 / FRAME) * FRAME, 9);
  });

  it('OpenAI: /audio/speech with speed and instructions', async () => {
    const { calls, fetchImpl } = fakeService();
    const cfg = loadTtsConfig('/nonexistent', { OPENAI_API_KEY: 'sk-o', DASHSCOPE_API_KEY: undefined, REELGRAPH_TTS_RATE: '1.2', REELGRAPH_TTS_INSTRUCTION: 'calm' });
    if (!cfg.ok) throw new Error(cfg.error);
    await synthesize(cfg, 'hello', fetchImpl);
    expect(calls[0].url).toBe('https://api.openai.com/v1/audio/speech');
    expect(calls[0].body).toEqual({ model: 'gpt-4o-mini-tts', voice: 'coral', input: 'hello', response_format: 'mp3', speed: 1.2, instructions: 'calm' });
  });

  it('passes the service error on', async () => {
    const fetchImpl = (async () => Response.json({ code: 'InvalidApiKey', message: 'Invalid API-key provided.' }, { status: 401 })) as unknown as typeof fetch;
    const cfg = loadTtsConfig('/nonexistent', dashEnv);
    if (!cfg.ok) throw new Error(cfg.error);
    await expect(synthesize(cfg, 'x', fetchImpl)).rejects.toThrow('401 InvalidApiKey：Invalid API-key provided.');
  });
});

describe('script and fit', () => {
  it('keeps an edited `say` for a line whose subtitle text is unchanged', () => {
    const cues = [
      { start: 1, end: 2, text: 'γ = 0.355(11) s⁻¹' },
      { start: 3, end: 4, text: '新的一句' },
    ];
    const old = [{ start: 0.5, end: 1.5, text: 'γ = 0.355(11) s⁻¹', say: '伽马等于零点三五五，误差零点零一一' }];
    expect(mergeScript(cues, old)).toEqual([
      { start: 1, end: 2, text: 'γ = 0.355(11) s⁻¹', say: '伽马等于零点三五五，误差零点零一一' },
      { start: 3, end: 4, text: '新的一句', say: '新的一句' },
    ]);
  });

  it('a clip may not run into the next one or past the end', () => {
    const line = (start: number, end: number, seconds: number) => ({ start, end, text: 't', say: 't', file: 'f.mp3', seconds });
    const ok = fitReport([line(0, 2, 1.9), line(3, 4, 1)], 10);
    expect(ok.errors).toEqual([]);
    const over = fitReport([line(0, 2, 3.2), line(3, 4, 1)], 10);
    expect(over.errors[0]).toMatch(/配音 3\.20 s，到下一句只有 3\.00 s/);
    expect(fitReport([line(0, 2, 2.5), line(3, 4, 1)], 10).notes[0]).toMatch(/多说 0\.50 s/);
    expect(fitReport([line(9, 9.5, 2)], 10).errors[0]).toMatch(/到片尾只有 1\.00 s/);
  });
});

describe('reelgraph voiceover on the demo', () => {
  it('writes clips, a module and a manifest; reuses clips; the check notices moved subtitles', async () => {
    const dir = copyDemo('rg-voice-');
    const quiet = () => {};
    const { calls, fetchImpl } = fakeService(0.15);
    const env = { ...dashEnv };

    const dry = await runVoiceover({ projectDir: dir, dryRun: true, env, fetchImpl, log: quiet });
    expect(dry.written).toBe(false);
    expect(calls).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, 'voiceover'))).toBe(false);

    const first = await runVoiceover({ projectDir: dir, env, fetchImpl, log: quiet });
    const lines = first.lines!;
    expect(lines).toHaveLength(6);
    expect(calls).toHaveLength(6);
    expect(first.errors).toEqual([]);
    // the clip length is what the file holds
    expect(lines[0].seconds).toBeCloseTo(Math.round(Math.ceil((11 * 0.15) / FRAME) * FRAME * 1000) / 1000, 6);
    const mod = fs.readFileSync(path.join(dir, 'voiceover', 'voiceover.ts'), 'utf8');
    // demo subtitles are a whole-video track: line 1 starts at 0.4 s = frame 12 at 30 fps
    expect(mod).toContain("vo001: track(\"vo001\", { start: 12 })");
    for (const l of lines) expect(fs.existsSync(path.join(dir, 'voiceover', 'clips', l.file))).toBe(true);

    // nothing changed: nothing is synthesised again
    await runVoiceover({ projectDir: dir, env, fetchImpl, log: quiet });
    expect(calls).toHaveLength(6);

    // one line re-worded for speaking: only that line goes to the service
    const scriptFile = path.join(dir, 'voiceover', 'script.json');
    const script = JSON.parse(fs.readFileSync(scriptFile, 'utf8'));
    script.lines[5].say = '开源，采用 MIT 许可证';
    fs.writeFileSync(scriptFile, JSON.stringify(script));
    await runVoiceover({ projectDir: dir, env, fetchImpl, log: quiet });
    expect(calls).toHaveLength(7);
    expect(calls[6].body.input.text).toBe('开源，采用 MIT 许可证');

    // the voice-over goes into the video and the project still passes the check
    const videoFile = path.join(dir, 'video.tsx');
    let video = fs.readFileSync(videoFile, 'utf8');
    video = video
      .replace("from 'reelgraph';", "from 'reelgraph';\nimport { voiceAssets, voiceTracks } from './voiceover/voiceover';")
      .replace('  assets: {', '  assets: {\n    ...voiceAssets,')
      .replace("subs: track('subs', { style: { fontSize: 26 } }),", "subs: track('subs', { style: { fontSize: 26 } }),\n    ...voiceTracks,");
    fs.writeFileSync(videoFile, video);
    const ok = await checkFolder(dir);
    expect(ok.errors).toEqual([]);
    expect(ok.warnings.some((w) => w.includes('voiceover'))).toBe(false);

    // a subtitle moved in the editor: the check says the voice-over is out of step
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'voiceover', 'voiceover.json'), 'utf8'));
    expect(staleVoiceover(manifest, manifest.lines.map((l: any) => ({ start: l.start, text: l.text })), 30)).toBeNull();
    const moved = manifest.lines.map((l: any, i: number) => ({ start: i === 2 ? l.start + 0.5 : l.start, text: l.text }));
    expect(staleVoiceover(manifest, moved, 30)).toMatch(/重新对齐/);
    video = video.replace("{ start: 6.9, end: 9.6, text: '图表是代码组件，数据变了画面就变' }", "{ start: 7.4, end: 9.6, text: '图表是代码组件，数据变了画面就变' }");
    fs.writeFileSync(videoFile, video);
    const later = await checkFolder(dir);
    expect(later.warnings.some((w) => w.includes('npx reelgraph voiceover'))).toBe(true);
  }, 120_000);

  it('reports a line too long for its gap and sets the exit code', async () => {
    const dir = copyDemo('rg-voice-long-');
    const { fetchImpl } = fakeService(0.3); // 18 characters → 5.4 s, where 3.5 s are free
    const before = process.exitCode;
    const out = await runVoiceover({ projectDir: dir, env: dashEnv, fetchImpl, log: () => {} });
    expect(out.errors!.length).toBeGreaterThan(0);
    expect(out.errors![0]).toMatch(/会和下一句重叠/);
    expect(process.exitCode).toBe(1);
    process.exitCode = before;
  }, 120_000);
});

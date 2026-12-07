import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ViteDevServer } from 'vite';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadAiConfig, parseEnv } from '../scripts/ai-config.mjs';
import { createAiSession, lineDelta, resolveToolPath } from '../scripts/ai-agent.mjs';
import { fromOpenAI, toAnthropic, toOpenAI, type Message } from '../scripts/ai-models.mjs';
import { createProjectServer } from '../scripts/vite-config.mjs';
import { copyDemo } from './demo-copy.mjs';

describe('model message formats', () => {
  const history: Message[] = [
    { role: 'user', content: 'make the title red' },
    { role: 'assistant', text: 'Reading.', calls: [{ id: 't1', name: 'read_file', input: { path: 'video.tsx' } }] },
    { role: 'tool', results: [{ id: 't1', name: 'read_file', content: 'source' }] },
    { role: 'user', content: '[自动检查] problems' },
  ];

  it('Anthropic: tool results and the next user message share one user turn', () => {
    const out = toAnthropic(history);
    expect(out.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(out[1].content).toEqual([
      { type: 'text', text: 'Reading.' },
      { type: 'tool_use', id: 't1', name: 'read_file', input: { path: 'video.tsx' } },
    ]);
    expect(out[2].content.map((b: any) => b.type)).toEqual(['tool_result', 'text']);
  });

  it('OpenAI: system first, tool calls with JSON arguments, one tool message per result', () => {
    const out = toOpenAI('rules', history);
    expect(out.map((m: any) => m.role)).toEqual(['system', 'user', 'assistant', 'tool', 'user']);
    expect(out[2].tool_calls[0].function).toEqual({ name: 'read_file', arguments: '{"path":"video.tsx"}' });
    expect(out[3]).toEqual({ role: 'tool', tool_call_id: 't1', content: 'source' });
  });

  it('OpenAI: broken arguments are reported to the tool, not thrown', () => {
    const reply = fromOpenAI({
      choices: [{ finish_reason: 'tool_calls', message: { content: null, tool_calls: [{ id: 'a', function: { name: 'read_file', arguments: '{"path":' } }] } }],
    });
    expect(reply.calls[0].input).toEqual({ __invalid: '{"path":' });
    expect(reply.text).toBe('');
  });
});

describe('configuration', () => {
  it('reads .env files, the environment wins, keys never leave', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reelgraph-env-'));
    fs.writeFileSync(path.join(dir, '.env.local'), 'OPENAI_API_KEY="sk-file"\nOPENAI_BASE_URL=https://api.deepseek.com/v1 # comment\n');
    expect(loadAiConfig(dir, {})).toMatchObject({ ok: false, error: expect.stringContaining('REELGRAPH_AI_MODEL') });
    expect(loadAiConfig(dir, { REELGRAPH_AI_MODEL: 'deepseek-chat' })).toMatchObject({
      ok: true,
      provider: 'openai',
      apiKey: 'sk-file',
      baseUrl: 'https://api.deepseek.com/v1',
    });
    expect(loadAiConfig(dir, { ANTHROPIC_API_KEY: 'sk-ant' })).toMatchObject({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com' });
    expect(loadAiConfig(fs.mkdtempSync(path.join(os.tmpdir(), 'reelgraph-env-')), {})).toMatchObject({ ok: false });
    expect(parseEnv("export A='x y'\n# c\nB=2")).toEqual({ A: 'x y', B: '2' });
  });
});

describe('tool paths', () => {
  const dir = '/p';
  it.each([
    ['../secret.ts', 'read'],
    ['/etc/passwd', 'read'],
    ['node_modules/x/index.ts', 'read'],
    ['.env.local', 'read'],
    ['canvas.json', 'write'],
    ['package.json', 'write'],
    ['reelgraph/types.ts', 'write'],
    ['run.sh', 'write'],
    ['reelgraph/../../secret.ts', 'read'],
    ['CLAUDE.md', 'write'],
    ['.claude/skills/reelgraph-figure/SKILL.md', 'write'],
    ['.agents/skills/reelgraph-figure/SKILL.md', 'write'],
  ] as const)('refuses %s for %s', (p, mode) => {
    expect(() => resolveToolPath(dir, p, mode)).toThrow();
  });
  it('allows project code and the runtime reference', () => {
    expect(resolveToolPath(dir, './components/Chart.tsx', 'write').file).toBe('/p/components/Chart.tsx');
    expect(resolveToolPath(dir, 'canvas.json', 'read').rel).toBe('canvas.json');
    expect(resolveToolPath(dir, 'reelgraph/types.ts', 'read').reference).toBe(true);
  });
  it('counts changed lines', () => {
    expect(lineDelta('a\nb\nc', 'a\nB\nc\nd')).toEqual({ added: 2, removed: 1 });
    expect(lineDelta(null, 'x\ny')).toEqual({ added: 2, removed: 0 });
  });
});

describe('the assistant on a real project', () => {
  let project: string;
  let server: ViteDevServer;
  let reloads = 0;
  const held: boolean[] = [];
  const source = () => fs.readFileSync(path.join(project, 'video.tsx'), 'utf8');

  beforeAll(async () => {
    project = copyDemo('reelgraph-ai-');
    server = await createProjectServer(project, { middlewareMode: true, hmr: false });
  }, 60_000);
  afterAll(async () => {
    await server?.close();
    fs.rmSync(project, { recursive: true, force: true });
  });
  beforeEach(() => {
    reloads = 0;
    held.length = 0;
  });

  /** A model that plays back replies, recording what it was sent. */
  function scripted(replies: ((req: any) => any)[]) {
    const seen: any[] = [];
    const model = async (_cfg: any, req: any) => {
      seen.push(structuredClone(req.messages));
      const next = replies.shift();
      if (!next) throw new Error('model called more often than scripted');
      return { text: '', calls: [], truncated: false, ...next(req) };
    };
    return { model, seen };
  }

  function session(model: any) {
    return createAiSession({
      projectDir: project,
      load: (id: string) => server.ssrLoadModule(id),
      invalidate: () => server.moduleGraph.invalidateAll(),
      hold: (on: boolean) => held.push(on),
      reload: () => reloads++,
      model,
      config: () => ({ ok: true, provider: 'openai', model: 'fake', apiKey: 'x', baseUrl: 'http://fake' }),
    });
  }

  async function finished(ai: ReturnType<typeof session>) {
    for (let i = 0; i < 400 && ai.state().running; i++) await new Promise((r) => setTimeout(r, 25));
    return ai.state();
  }

  it('edits the code, checks it, reloads once, and can undo the whole run', async () => {
    const original = source();
    let system = '';
    const { model, seen } = scripted([
      (req) => ({
        system: (system = req.system),
        calls: [
          {
            id: 'c1',
            name: 'edit_file',
            input: { path: 'video.tsx', old_text: "title: text('用代码写视频\\n在画布上调整')", new_text: "title: text('AI 改的标题')" },
          },
        ],
      }),
      () => ({ text: '标题改好了。' }),
    ]);
    const ai = session(model);
    expect(ai.send('把标题改成「AI 改的标题」', '视图：画面；场景：intro')).toBe(true);
    expect(ai.send('second message while busy')).toBe(false);
    const state = await finished(ai);

    expect(seen[0].at(-1).content).toBe('[视图：画面；场景：intro]\n把标题改成「AI 改的标题」');
    // the figure skill is part of the built-in model's instructions, without its front matter
    expect(system).toContain('## Figures (skill reelgraph-figure');
    expect(system).toContain('`.claude/skills/reelgraph-figure/references/fixing-checks.md`');
    expect(system).not.toContain('name: reelgraph-figure');
    expect(source()).toContain("title: text('AI 改的标题')");
    expect(state.log.map((e: any) => e.kind)).toEqual(['user', 'step', 'assistant', 'check', 'changes']);
    expect(state.log.find((e: any) => e.kind === 'check').text).toMatch(/^检查通过：6 个场景/);
    expect(state.log.at(-1)).toMatchObject({ files: [{ path: 'video.tsx', added: 1, removed: 1 }] });
    expect(held).toEqual([true, false]);
    expect(reloads).toBe(1);

    expect(ai.undo()).toBe(true);
    expect(source()).toBe(original);
    expect(reloads).toBe(2);
    expect(ai.state().undoable).toBeNull();
  });

  it('gives the model the check results until the code works', async () => {
    const original = source();
    const { model, seen } = scripted([
      () => ({
        calls: [{ id: 'c1', name: 'edit_file', input: { path: 'video.tsx', old_text: "sequence: ['intro'", new_text: "sequence: ['intro', 'missing'" } }],
      }),
      () => ({ text: '加好了。' }),
      () => ({
        calls: [{ id: 'c2', name: 'edit_file', input: { path: 'video.tsx', old_text: "sequence: ['intro', 'missing'", new_text: "sequence: ['intro'" } }],
      }),
      () => ({ text: '修好了。' }),
    ]);
    const ai = session(model);
    ai.send('加一个场景');
    const state = await finished(ai);
    expect(seen[2].at(-1).content).toContain('sequence 里的场景 missing 不存在');
    expect(state.log.map((e: any) => e.kind)).toEqual(['user', 'step', 'assistant', 'check-failed', 'step', 'assistant', 'check']);
    // the run changed the file and changed it back: nothing to undo, no reload
    expect(source()).toBe(original);
    expect(reloads).toBe(0);
  });

  it('a component that throws is caught by drawing the scenes', async () => {
    const file = path.join(project, 'components/Broken.tsx');
    const { model } = scripted([
      () => ({
        calls: [
          { id: 'w', name: 'write_file', input: { path: 'components/Broken.tsx', content: 'export function Broken(): never { throw new Error("boom"); }\n' } },
          { id: 'c', name: 'check_project', input: {} },
        ],
      }),
      (req) => {
        expect(req.messages.at(-1).results[1].content).toBe('OK：6 个场景，19.6 秒'); // not used anywhere yet
        return {
          calls: [
            { id: 'e1', name: 'edit_file', input: { path: 'video.tsx', old_text: "import { GridBackdrop }", new_text: "import { Broken } from './components/Broken';\nimport { GridBackdrop }" } },
            { id: 'e2', name: 'edit_file', input: { path: 'video.tsx', old_text: 'components: {', new_text: 'components: { Broken,' } },
            { id: 'e3', name: 'edit_file', input: { path: 'video.tsx', old_text: "assets: {", new_text: "assets: {\n    broken: component('Broken')," } },
            { id: 'e4', name: 'edit_file', input: { path: 'video.tsx', old_text: "layers: {\n        backdrop,\n        kicker", new_text: "layers: {\n        backdrop,\n        boom: layer('broken', { x: 0, y: 0, w: 10, h: 10 }),\n        kicker" } },
          ],
        };
      },
      () => ({ text: 'done' }),
      () => ({ text: 'cannot fix' }),
    ]);
    const ai = session(model);
    ai.send('add a broken component');
    const state = await finished(ai);
    const failures = state.log.filter((e: any) => e.kind === 'check-failed');
    // one round to fix it; the model changed nothing, so the run ends and says what is wrong
    expect(failures).toHaveLength(1);
    expect(failures[0].detail).toMatch(/场景 intro 在第 0 帧画不出来：boom/);
    expect(state.log.at(-2)).toMatchObject({ kind: 'error', text: expect.stringContaining('可以撤销') });
    expect(fs.existsSync(file)).toBe(true);
    ai.undo();
    expect(fs.existsSync(file)).toBe(false);
    expect(source()).not.toContain('Broken');
  }, 30_000);

  it('refused tools are reported to the model; canvas.json stays untouched', async () => {
    const canvas = fs.readFileSync(path.join(project, 'canvas.json'), 'utf8');
    const { model, seen } = scripted([
      () => ({ calls: [{ id: 'x', name: 'write_file', input: { path: 'canvas.json', content: '{}' } }] }),
      () => ({ text: 'ok' }),
    ]);
    const ai = session(model);
    ai.send('reset my edits');
    await finished(ai);
    expect(seen[1].at(-1).results[0]).toMatchObject({ isError: true, content: expect.stringContaining('固化到代码') });
    expect(fs.readFileSync(path.join(project, 'canvas.json'), 'utf8')).toBe(canvas);
  });

  it('a model error is shown and the conversation can go on', async () => {
    const { model } = scripted([
      () => {
        throw new Error('模型接口返回 401（请检查 API key）：bad key');
      },
      () => ({ text: 'hello' }),
    ]);
    const ai = session(model);
    ai.send('hi');
    let state = await finished(ai);
    expect(state.log.at(-1)).toMatchObject({ kind: 'error', text: expect.stringContaining('401') });
    ai.send('again');
    state = await finished(ai);
    expect(state.log.at(-1)).toMatchObject({ kind: 'assistant', text: 'hello' });
  });
});

describe('coding agents on this machine (Claude Code, Codex)', () => {
  // tests/fake-agent/agent.mjs plays `claude` and `codex`: same JSON lines, scripted edits
  let project: string;
  let server: ViteDevServer;
  let reloads = 0;
  const agent = fileURLToPath(new URL('./fake-agent/agent.mjs', import.meta.url));
  const source = () => fs.readFileSync(path.join(project, 'video.tsx'), 'utf8');
  let script: string;
  const calls = () =>
    fs.existsSync(`${script}.log`) ? fs.readFileSync(`${script}.log`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const plan = (turns: unknown[]) => {
    script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reelgraph-agent-')), 'turns.json');
    fs.writeFileSync(script, JSON.stringify(turns));
    process.env.REELGRAPH_FAKE_AGENT = script;
  };
  const env = { ...process.env };

  beforeAll(async () => {
    fs.chmodSync(agent, 0o755);
    project = copyDemo('reelgraph-agent-');
    server = await createProjectServer(project, { middlewareMode: true, hmr: false });
  }, 60_000);
  afterAll(async () => {
    process.env = env;
    await server?.close();
    fs.rmSync(project, { recursive: true, force: true });
  });
  beforeEach(() => {
    reloads = 0;
    process.env.REELGRAPH_CLAUDE_BIN = agent;
    process.env.REELGRAPH_CODEX_BIN = agent;
    fs.rmSync(path.join(project, '.reelgraph'), { recursive: true, force: true });
  });

  async function session() {
    const ai = createAiSession({
      projectDir: project,
      load: (id: string) => server.ssrLoadModule(id),
      invalidate: () => server.moduleGraph.invalidateAll(),
      reload: () => reloads++,
      // no API key: an installed agent is chosen by default
      config: () => ({ ok: false, error: 'no key' }),
    });
    await ai.refresh();
    return ai;
  }
  async function finished(ai: Awaited<ReturnType<typeof session>>) {
    for (let i = 0; i < 600 && ai.state().running; i++) await new Promise((r) => setTimeout(r, 25));
    return ai.state();
  }
  const TITLE = "title: text('用代码写视频\\n在画布上调整')";

  it('without an API key the installed agent is used; the choice is kept per project', async () => {
    let ai = await session();
    expect(ai.state()).toMatchObject({
      backend: 'claude-code',
      config: { ready: true, model: '0.0.0-fake (Claude Code)' },
      backends: [
        { id: 'api', ready: false },
        { id: 'claude-code', ready: true, detail: '0.0.0-fake (Claude Code)' },
        { id: 'codex', ready: true },
      ],
    });
    ai.setBackend('codex');
    expect(JSON.parse(fs.readFileSync(path.join(project, '.reelgraph/ai.json'), 'utf8'))).toEqual({ backend: 'codex' });
    ai = await session();
    expect(ai.state().backend).toBe('codex');
    // not installed
    process.env.REELGRAPH_CODEX_BIN = path.join(project, 'no-such-program');
    ai = await session();
    expect(ai.state()).toMatchObject({ backend: 'codex', config: { ready: false, error: expect.stringContaining('没有找到 codex 命令') } });
  });

  it('Claude Code: edits, the check, one reload, a resumed conversation, and undo', async () => {
    const original = source();
    plan([
      { edits: [{ file: 'video.tsx', find: TITLE, replace: "title: text('本机改的标题')" }], text: '标题改好了。' },
      { text: '好的。' },
    ]);
    const ai = await session();
    expect(ai.send('把标题改成「本机改的标题」', '视图：画面；场景：intro')).toBe(true);
    let state = await finished(ai);
    expect(source()).toContain("title: text('本机改的标题')");
    expect(state.log.map((e: any) => e.kind)).toEqual(['user', 'step', 'assistant', 'check', 'changes']);
    expect(state.log[1].text).toBe('修改 video.tsx');
    expect(state.log.find((e: any) => e.kind === 'check').text).toMatch(/^检查通过：6 个场景/);
    expect(reloads).toBe(1);

    const [first] = calls();
    // the message goes on stdin with the editor state; the account stays with the program
    expect(first.prompt).toBe('[视图：画面；场景：intro]\n把标题改成「本机改的标题」');
    expect(first.cwd).toBe(fs.realpathSync(project));
    expect(first.args).toEqual(expect.arrayContaining(['-p', '--output-format', 'stream-json', '--permission-mode', 'acceptEdits']));
    expect(first.args.join(' ')).toContain('Edit(./canvas.json)');
    expect(first.args).not.toContain('--resume');
    expect(fs.readFileSync(first.args[first.args.indexOf('--append-system-prompt-file') + 1], 'utf8')).toContain('npx reelgraph check');

    // a follow-up continues the same conversation
    ai.send('谢谢');
    state = await finished(ai);
    expect(calls()[1].args.slice(-2)).toEqual(['--resume', 'fake-session-1']);
    expect(reloads).toBe(1); // nothing changed, no reload

    expect(ai.undo()).toBe(true);
    expect(source()).toBe(original);
  });

  it('a failed sign-in is shown once, with how to sign in again', async () => {
    plan([{ fail: 'Failed to authenticate: OAuth session expired and could not be refreshed' }]);
    const ai = await session();
    ai.send('清空所有场景');
    const state = await finished(ai);
    expect(state.log.map((e: any) => e.kind)).toEqual(['user', 'error']);
    expect(state.log[1].text).toBe(
      'Failed to authenticate: OAuth session expired and could not be refreshed\n本机 Claude Code的登录已失效：在终端运行 claude，输入 /login 重新登录，然后再发一次。',
    );
  });

  it('a failed check goes back to the agent in the same conversation until it passes', async () => {
    const original = source();
    plan([
      { edits: [{ file: 'video.tsx', find: "sequence: ['intro'", replace: "sequence: ['intro', 'missing'" }], text: '加好了。' },
      { edits: [{ file: 'video.tsx', find: "sequence: ['intro', 'missing'", replace: "sequence: ['intro'" }], text: '修好了。' },
    ]);
    const ai = await session();
    ai.send('加一个场景');
    const state = await finished(ai);
    const second = calls()[1];
    expect(second.prompt).toMatch(/^\[自动检查\] 检查没通过：\n- sequence 里的场景 missing 不存在/);
    expect(second.args).toContain('--resume');
    expect(state.log.map((e: any) => e.kind)).toEqual(['user', 'step', 'assistant', 'check-failed', 'step', 'assistant', 'check']);
    expect(source()).toBe(original);
  });

  it('canvas.json and the project setup are put back if the agent changes them; the editor’s own writes stay', async () => {
    const canvasFile = path.join(project, 'canvas.json');
    const pkg = fs.readFileSync(path.join(project, 'package.json'), 'utf8');
    plan([{ writes: [{ file: 'package.json', content: '{}' }], sleep: 400, text: 'done' }]);
    const ai = await session();
    ai.send('anything');
    // meanwhile the user drags something in the editor
    await new Promise((r) => setTimeout(r, 150));
    const edited = JSON.stringify({ scenes: { intro: { layers: { title: { x: 120 } } } } }, null, 2) + '\n';
    fs.writeFileSync(canvasFile, edited);
    ai.canvasWritten(edited);
    const state = await finished(ai);
    expect(fs.readFileSync(path.join(project, 'package.json'), 'utf8')).toBe(pkg);
    expect(fs.readFileSync(canvasFile, 'utf8')).toBe(edited);
    expect(state.log).toContainEqual(expect.objectContaining({ kind: 'note', text: 'package.json 不应由 AI 修改，已恢复原样。' }));
    fs.writeFileSync(canvasFile, '{}\n');
  });

  it('Codex: exec with JSON lines in the workspace sandbox, resumed by thread id; failures are shown', async () => {
    plan([
      { edits: [{ file: 'video.tsx', find: TITLE, replace: "title: text('Codex 改的标题')" }], text: '改好了。' },
      { fail: 'usage limit reached' },
    ]);
    const ai = await session();
    ai.setBackend('codex');
    ai.send('改标题');
    let state = await finished(ai);
    expect(source()).toContain('Codex 改的标题');
    expect(state.log.filter((e: any) => e.kind !== 'note').map((e: any) => e.kind)).toEqual(['user', 'step', 'assistant', 'check', 'changes']);
    expect(calls()[0].args).toEqual(['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check', '-']);
    ai.send('再改一次');
    state = await finished(ai);
    expect(calls()[1].args).toEqual(['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check', 'resume', 'fake-session-1', '-']);
    expect(state.log.at(-1)).toMatchObject({ kind: 'error', text: 'usage limit reached' });
    expect(ai.undo()).toBe(true);
  });
});

describe('reelgraph check (the same check from the command line)', () => {
  it('passes on the demo and fails with the problem and exit code 1 when a scene is missing', () => {
    const dir = copyDemo('reelgraph-check-');
    const bin = fileURLToPath(new URL('../bin/reelgraph.mjs', import.meta.url));
    try {
      const ok = spawnSync(process.execPath, [bin, 'check', '--project', dir], { encoding: 'utf8' });
      expect(ok.status).toBe(0);
      expect(ok.stdout).toMatch(/^检查通过：6 个场景，19\.6 秒/);
      const file = path.join(dir, 'video.tsx');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace("sequence: ['intro'", "sequence: ['intro', 'missing'"));
      const bad = spawnSync(process.execPath, [bin, 'check', '--project', dir, '--json'], { encoding: 'utf8' });
      expect(bad.status).toBe(1);
      expect(JSON.parse(bad.stdout).errors).toEqual(['sequence 里的场景 missing 不存在。']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

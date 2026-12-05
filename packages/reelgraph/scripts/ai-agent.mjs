/**
 * The AI panel's assistant, running on the dev server.
 *
 * The model works on the project's code with a few tools (list, read, write,
 * edit, check). When it stops, the project is checked the way the editor will
 * use it; if that fails, the model gets the problems and another go. Every run
 * keeps the files as they were before it, so the whole run can be undone.
 *
 * While a run is in progress the editor does not reload on each write; it
 * reloads once at the end, so it never shows a half-finished change.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describeConfig, loadAiConfig } from './ai-config.mjs';
import { callModel } from './ai-models.mjs';
import { packageDir } from './vite-config.mjs';

const MAX_STEPS = 30;
const MAX_FIX_ROUNDS = 3;
const READ_LIMIT = 200_000;
const SKIP_DIRS = new Set(['node_modules', '.git', 'out', 'dist', 'stills', '.reelgraph']);
const READ_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.json', '.css', '.md', '.srt', '.vtt', '.txt', '.svg']);
const WRITE_EXT = new Set(['.ts', '.tsx', '.css', '.srt', '.vtt', '.svg', '.md']);
const NO_WRITE = new Set(['canvas.json', 'package.json', 'package-lock.json', 'tsconfig.json', 'AGENTS.md']);
/** Read-only reference: the reelgraph runtime's source, so the model can look up the API. */
const REFERENCE = 'reelgraph/';
const referenceDir = () => path.join(packageDir, 'src/core');

const stripAnsi = (s) => String(s).replace(/\u001b\[[0-9;]*m/g, '');

/**
 * Resolves a path the model gave to a file it may use. Throws with a reason otherwise.
 * @returns {{ file: string, rel: string, reference: boolean }}
 */
export function resolveToolPath(projectDir, given, mode) {
  if (typeof given !== 'string' || !given.trim()) throw new Error('缺少 path');
  const rel = path.posix.normalize(given.trim().replace(/\\/g, '/').replace(/^\.\//, ''));
  if (path.posix.isAbsolute(rel) || rel === '..' || rel.startsWith('../')) throw new Error(`只能使用项目文件夹里的相对路径：${given}`);
  if (rel.startsWith(REFERENCE)) {
    if (mode === 'write') throw new Error('reelgraph/ 下是 ReelGraph 自己的源码，只能读，不能改');
    const sub = rel.slice(REFERENCE.length);
    if (!/^[\w-]+\.tsx?$/.test(sub)) throw new Error(`reelgraph/ 下只有运行时的源文件，例如 reelgraph/types.ts`);
    return { file: path.join(referenceDir(), sub), rel, reference: true };
  }
  const parts = rel.split('/');
  if (parts.some((p) => SKIP_DIRS.has(p) || p.startsWith('.env'))) throw new Error(`不能访问 ${rel}`);
  const ext = path.posix.extname(rel).toLowerCase();
  if (mode === 'write') {
    if (NO_WRITE.has(rel)) {
      throw new Error(
        rel === 'canvas.json'
          ? 'canvas.json 是用户的手动调整，不要改它；需要把调整写进代码时，请用户点编辑器里的「固化到代码」'
          : `${rel} 不由你修改`,
      );
    }
    if (!WRITE_EXT.has(ext)) throw new Error(`不能写 ${ext || '无扩展名'} 文件：${rel}`);
  } else if (!READ_EXT.has(ext)) throw new Error(`不能读 ${ext || '无扩展名'} 文件：${rel}`);
  return { file: path.join(projectDir, ...parts), rel, reference: false };
}

/** Project files worth knowing about, relative, sorted. Uploads are listed by name only. */
export function listProjectFiles(projectDir) {
  const out = [];
  const walk = (dir, prefix) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
      const rel = prefix + e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), `${rel}/`);
      else if (out.length < 400) out.push(rel);
    }
  };
  walk(projectDir, '');
  return out.sort();
}

/** Lines added and removed, roughly (by counting lines, ignoring order). */
export function lineDelta(before, after) {
  const count = (text) => {
    const m = new Map();
    for (const l of (text ?? '').split('\n')) m.set(l, (m.get(l) ?? 0) + 1);
    return m;
  };
  const a = count(before);
  const b = count(after);
  let added = 0;
  let removed = 0;
  for (const [l, n] of b) added += Math.max(0, n - (a.get(l) ?? 0));
  for (const [l, n] of a) removed += Math.max(0, n - (b.get(l) ?? 0));
  if (before == null) removed = 0;
  return { added, removed };
}

export const TOOLS = [
  {
    name: 'list_files',
    description: 'List the files of the video project (relative paths). Files under reelgraph/ are the read-only ReelGraph runtime source.',
    schema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'read_file',
    description:
      'Read a text file of the project, e.g. components/Chart.tsx or canvas.json. reelgraph/types.ts, reelgraph/define.ts, reelgraph/animate.ts are the API source if you need details.',
    schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false },
  },
  {
    name: 'edit_file',
    description:
      'Replace one exact piece of text in a file with new text. old_text must appear exactly once; include enough surrounding lines to make it unique. Prefer this over write_file for changes to existing files.',
    schema: {
      type: 'object',
      properties: { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } },
      required: ['path', 'old_text', 'new_text'],
      additionalProperties: false,
    },
  },
  {
    name: 'write_file',
    description: 'Create a file or replace its whole content. Use for new files (e.g. a new component) or complete rewrites.',
    schema: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string' } },
      required: ['path', 'content'],
      additionalProperties: false,
    },
  },
  {
    name: 'check_project',
    description:
      'Load video.tsx the way the editor does and draw every scene. Returns problems to fix, or OK with a summary. It also runs automatically when you finish.',
    schema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

function systemPrompt(projectDir) {
  const read = (rel, limit) => {
    try {
      const text = fs.readFileSync(path.join(projectDir, rel), 'utf8');
      return text.length > limit ? `${text.slice(0, limit)}\n…（已截断，完整内容用 read_file 读取）` : text;
    } catch {
      return null;
    }
  };
  const agents =
    read('AGENTS.md', 30_000) ??
    '(This project has no AGENTS.md. Read reelgraph/define.ts and reelgraph/types.ts for the API. Keep ids stable; frames must be a pure function of useFrame(); everything passed to defineVideo except components must be JSON.)';
  const source = read('video.tsx', 60_000) ?? '(missing)';
  let canvas = read('canvas.json', 20_000) ?? '{}';
  try {
    // only the edits; the record of code values beside them ($codeAtEdit) is the editor's bookkeeping
    const parsed = JSON.parse(canvas);
    for (const key of Object.keys(parsed)) if (key.startsWith('$')) delete parsed[key];
    canvas = JSON.stringify(parsed, null, 2);
  } catch {
    // shown as it is
  }
  return `You are the assistant built into the ReelGraph video editor. The user talks to you in a side panel
while looking at their video. You change the video by editing the project's code with your tools.

How to work:
- Make the change the user asks for directly with the tools; do not ask for permission and do not paste code into the chat.
- Prefer edit_file for small changes. Read a file before editing it unless its current content is shown below.
- Keep element ids stable (see the rules below). Do not edit canvas.json.
- When you are done, reply with one to three short sentences saying what you changed, in the user's language.
  The project is then checked automatically and the editor reloads to show the result.
- If a request is unclear, ask one short question instead of guessing.
- Each user message starts with the editor state in square brackets: which view, scene, layers and frame
  they are looking at. "this", "here", "the selected one" refer to that.

${agents}

## Files in this project

${listProjectFiles(projectDir).join('\n')}

## Current video.tsx

\`\`\`tsx
${source}
\`\`\`

## Current canvas.json (the user's manual edits; read-only for you)

\`\`\`json
${canvas}
\`\`\`
`;
}

/**
 * @param {object} opts
 * @param {string} opts.projectDir
 * @param {(id: string) => Promise<any>} opts.load        ssrLoadModule
 * @param {() => void} opts.invalidate                   forget loaded modules
 * @param {(hold: boolean) => void} [opts.hold]          stop / resume reloading the editor on file changes
 * @param {() => void} [opts.reload]                     reload the editor now
 * @param {typeof callModel} [opts.model]                for tests
 * @param {() => any} [opts.config]                      for tests
 */
export function createAiSession({ projectDir, load, invalidate, hold = () => {}, reload = () => {}, model = callModel, config }) {
  const getConfig = config ?? (() => loadAiConfig(projectDir));
  /** Conversation in the neutral format of ai-models.mjs. */
  let history = [];
  /** What the panel shows. */
  let log = [];
  let nextId = 1;
  let running = null; // { controller }
  /** Snapshots of finished runs, newest last: { id, files: Map<rel, { before, after }> } */
  const runs = [];

  const add = (entry) => {
    const item = { id: nextId++, at: Date.now(), ...entry };
    log.push(item);
    return item;
  };

  async function check() {
    invalidate();
    try {
      let patch = {};
      try {
        patch = JSON.parse(fs.readFileSync(path.join(projectDir, 'canvas.json'), 'utf8'));
      } catch {
        // no manual edits
      }
      const [{ checkProject }, project] = await Promise.all([
        load(path.join(packageDir, 'src/server/check.tsx')),
        load(path.join(projectDir, 'video.tsx')),
      ]);
      return checkProject(project.default, patch);
    } catch (err) {
      return { errors: [`video.tsx 加载失败：${stripAnsi(err?.message ?? err)}`], warnings: [], summary: '' };
    } finally {
      invalidate();
    }
  }

  const checkText = (r) =>
    r.errors.length
      ? `检查没通过：\n- ${r.errors.join('\n- ')}${r.warnings.length ? `\n提醒：\n- ${r.warnings.join('\n- ')}` : ''}`
      : `OK：${r.summary}${r.warnings.length ? `\n提醒：\n- ${r.warnings.join('\n- ')}` : ''}`;

  async function runTool(call, run) {
    const input = call.input ?? {};
    if (input.__invalid !== undefined) throw new Error('参数不是合法的 JSON');
    switch (call.name) {
      case 'list_files':
        return [...listProjectFiles(projectDir), 'reelgraph/ (read-only: types.ts, define.ts, animate.ts, …)'].join('\n');
      case 'read_file': {
        const { file, rel } = resolveToolPath(projectDir, input.path, 'read');
        if (!fs.existsSync(file)) throw new Error(`没有这个文件：${rel}`);
        const text = fs.readFileSync(file, 'utf8');
        add({ kind: 'step', text: `读取 ${rel}` });
        return text.length > READ_LIMIT ? `${text.slice(0, READ_LIMIT)}\n…（文件太长，已截断）` : text;
      }
      case 'write_file':
      case 'edit_file': {
        const { file, rel } = resolveToolPath(projectDir, input.path, 'write');
        const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        let after;
        if (call.name === 'write_file') {
          if (typeof input.content !== 'string') throw new Error('缺少 content');
          after = input.content;
        } else {
          if (before === null) throw new Error(`没有这个文件：${rel}。新文件请用 write_file`);
          if (typeof input.old_text !== 'string' || !input.old_text) throw new Error('缺少 old_text');
          if (typeof input.new_text !== 'string') throw new Error('缺少 new_text');
          const count = before.split(input.old_text).length - 1;
          if (count === 0) throw new Error(`${rel} 里找不到 old_text，请先 read_file 看看当前内容`);
          if (count > 1) throw new Error(`old_text 在 ${rel} 里出现了 ${count} 次，请带上更多上下文让它唯一`);
          after = before.replace(input.old_text, () => input.new_text);
        }
        if (!run.files.has(rel)) run.files.set(rel, { before, after: before });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, after);
        run.files.get(rel).after = after;
        run.dirty = true;
        const { added, removed } = lineDelta(before, after);
        add({ kind: 'step', text: `${before === null ? '新建' : '修改'} ${rel}`, detail: `+${added} −${removed}` });
        return `已写入 ${rel}`;
      }
      case 'check_project': {
        const result = await check();
        run.dirty = false;
        run.unfixed = result.errors.length ? result : null;
        add({ kind: result.errors.length ? 'check-failed' : 'step', text: result.errors.length ? '检查发现问题' : `检查通过：${result.summary}` });
        return checkText(result);
      }
      default:
        throw new Error(`没有 ${call.name} 这个工具`);
    }
  }

  async function run(text, context, controller) {
    /** dirty: code changed since the last check; unfixed: the last check's failure, if any. */
    const runRecord = { id: nextId, files: new Map(), dirty: false, unfixed: null };
    const cfg = getConfig();
    if (!cfg.ok) {
      add({ kind: 'error', text: cfg.error });
      return;
    }
    history.push({ role: 'user', content: context ? `[${context}]\n${text}` : text });
    hold(true);
    let fixRounds = 0;
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const reply = await model(cfg, {
          system: systemPrompt(projectDir),
          messages: history,
          tools: TOOLS,
          signal: controller.signal,
        });
        history.push({ role: 'assistant', text: reply.text, calls: reply.calls, reasoning: reply.reasoning });
        if (reply.text) add({ kind: 'assistant', text: reply.text });

        if (reply.calls.length) {
          const results = [];
          for (const call of reply.calls) {
            if (controller.signal.aborted) throw new DOMException('stopped', 'AbortError');
            try {
              results.push({ id: call.id, name: call.name, content: await runTool(call, runRecord) });
            } catch (err) {
              results.push({ id: call.id, name: call.name, content: `错误：${err.message}`, isError: true });
              add({ kind: 'step', text: `${call.name} 失败`, detail: err.message, failed: true });
            }
          }
          history.push({ role: 'tool', results });
          continue;
        }
        if (reply.truncated) {
          history.push({ role: 'user', content: '上一条回复太长被截断了。请继续；改动较大时分几次用 edit_file。' });
          continue;
        }
        if (runRecord.dirty || runRecord.unfixed) {
          // Stopped without changing anything after a failed check: report it rather than ask again.
          const retry = runRecord.dirty;
          const result = retry ? await check() : runRecord.unfixed;
          runRecord.dirty = false;
          runRecord.unfixed = null;
          if (result.errors.length && retry && fixRounds < MAX_FIX_ROUNDS) {
            fixRounds++;
            add({ kind: 'check-failed', text: `自动检查发现问题，正在修正（第 ${fixRounds} 次）`, detail: result.errors.join('\n') });
            history.push({ role: 'user', content: `[自动检查] ${checkText(result)}\n请修正这些问题。` });
            runRecord.unfixed = result;
            continue;
          }
          if (result.errors.length) add({ kind: 'error', text: `修改后的代码仍有问题，可以撤销这次修改：\n${result.errors.join('\n')}` });
          else add({ kind: 'check', text: `检查通过：${result.summary}`, detail: result.warnings.join('\n') || undefined });
        }
        break;
      }
    } catch (err) {
      if (err?.name === 'AbortError' || controller.signal.aborted) add({ kind: 'note', text: '已停止。' });
      else add({ kind: 'error', text: err?.message ?? String(err) });
      // a call the model never saw the answer to would confuse the next turn
      const last = history[history.length - 1];
      if (last?.role === 'assistant' && last.calls?.length) history.pop();
    } finally {
      const changed = [...runRecord.files].filter(([, f]) => f.before !== f.after);
      if (changed.length) {
        runs.push(runRecord);
        add({
          kind: 'changes',
          run: runRecord.id,
          files: changed.map(([rel, f]) => ({ path: rel, created: f.before === null, ...lineDelta(f.before, f.after) })),
        });
      }
      hold(false);
      if (changed.length) reload();
    }
  }

  return {
    state() {
      const cfg = getConfig();
      return {
        running: !!running,
        config: describeConfig(cfg),
        undoable: runs.length ? runs[runs.length - 1].id : null,
        log,
      };
    },

    /** Starts a run; returns false if one is already going. */
    send(text, context) {
      if (running || typeof text !== 'string' || !text.trim()) return false;
      add({ kind: 'user', text: text.trim() });
      const controller = new AbortController();
      running = { controller };
      run(text.trim(), typeof context === 'string' ? context : '', controller).finally(() => {
        running = null;
      });
      return true;
    },

    stop() {
      running?.controller.abort();
    },

    /** Puts back the files of the newest run as they were before it. */
    undo() {
      if (running) throw new Error('AI 还在修改，先停止再撤销');
      const last = runs.pop();
      if (!last) return false;
      const touched = [];
      for (const [rel, f] of last.files) {
        const file = path.join(projectDir, ...rel.split('/'));
        const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
        if (now !== f.after) touched.push(rel);
        if (f.before === null) fs.rmSync(file, { force: true });
        else fs.writeFileSync(file, f.before);
      }
      add({
        kind: 'note',
        text: `已撤销这次修改，恢复了 ${[...last.files.keys()].join('、')}。${touched.length ? `（${touched.join('、')} 在那之后被改过，那些改动也一并撤销了）` : ''}`,
      });
      history.push({ role: 'user', content: '[编辑器] 用户撤销了你上一次的修改，文件已恢复原样。' });
      history.push({ role: 'assistant', text: '好的，已知晓。', calls: [] });
      reload();
      return true;
    },

    /** Forgets the conversation. Undo history stays, so earlier runs can still be undone. */
    reset() {
      if (running) throw new Error('AI 还在修改，先停止');
      history = [];
      log = [];
    },
  };
}

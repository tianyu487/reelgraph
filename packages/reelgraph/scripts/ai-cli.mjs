/**
 * The AI panel through a coding agent already installed and signed in on this
 * machine: Claude Code (`claude -p`) or Codex (`codex exec`). ReelGraph never
 * sees the account or its tokens; it starts the program in the project folder,
 * passes the user's message on stdin, and reads the agent's progress as JSON
 * lines. Usage counts against whatever the program is signed in with.
 *
 * Programs can be replaced for tests with REELGRAPH_CLAUDE_BIN / REELGRAPH_CODEX_BIN.
 */
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const CLI_AGENTS = {
  'claude-code': { label: '本机 Claude Code', bin: () => process.env.REELGRAPH_CLAUDE_BIN || 'claude', command: 'claude' },
  codex: { label: '本机 Codex', bin: () => process.env.REELGRAPH_CODEX_BIN || 'codex', command: 'codex' },
};

/** Files the agent must leave alone. canvas.json is the user's manual layer; it changes only through the editor. */
export const PROTECTED = ['canvas.json', 'package.json', 'package-lock.json', 'tsconfig.json', 'AGENTS.md', 'CLAUDE.md'];

const isWindows = process.platform === 'win32';
/** On Windows the programs are .cmd shims, which only start through the shell. */
const quote = (a) => (isWindows && /[\s"&|<>^()%!]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a);
const spawnArgs = (bin, args) => (isWindows ? [quote(bin), args.map(quote), { shell: true }] : [bin, args, {}]);

const found = new Map(); // program -> { at, result }

/**
 * Whether the program is installed, and its version. Cached for 30 s.
 * @returns {Promise<{ available: boolean, version?: string, error?: string }>}
 */
export function detectCli(kind) {
  const agent = CLI_AGENTS[kind];
  const program = agent.bin();
  const cached = found.get(program);
  if (cached && Date.now() - cached.at < 30_000) return cached.result;
  const result = new Promise((resolve) => {
    const [bin, args, opts] = spawnArgs(program, ['--version']);
    execFile(bin, args, { ...opts, timeout: 8000, windowsHide: true }, (err, stdout) => {
      if (err) resolve({ available: false, error: `没有找到 ${agent.command} 命令。安装并登录后重启 reelgraph dev。` });
      else resolve({ available: true, version: String(stdout).trim().split('\n')[0] });
    });
  });
  found.set(program, { at: Date.now(), result });
  return result;
}

/** What the agent is told besides the user's message (Claude: appended system prompt; Codex: first message). */
export function instructions() {
  return `You are working for the AI panel of the ReelGraph video editor. The user is looking at their video
in the editor while you work; the editor reloads when you finish.

- Read AGENTS.md in this folder first and follow it: it explains how the project is written.
- For figures, plots and diagrams use the reelgraph-figure skill (.claude/skills or .agents/skills in this folder).
- Make the change the user asks for directly. Do not ask for permission; ask one short question only if the request is unclear.
- Edit video.tsx, components/ and the other source files. Never edit canvas.json (the user's manual adjustments,
  kept by the editor), package.json, package-lock.json, tsconfig.json, AGENTS.md, CLAUDE.md or the skills in .claude/ and .agents/. Do not install packages.
- Keep element ids stable: manual adjustments are attached to them.
- After changing code, run \`npx reelgraph check\` and fix every problem it reports until it passes.
- Each user message starts with the editor state in square brackets (view, scene, selected layers, playhead frame);
  "this", "here" and "the selected one" refer to it.
- When you are done, reply in one to three short sentences, in the user's language, saying what you changed.
`;
}

/** Command-line arguments for a turn. The prompt itself goes on stdin. */
export function cliArgs(kind, { sessionId, instructionsFile }) {
  if (kind === 'claude-code') {
    const args = [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'acceptEdits',
      '--allowedTools',
      'Read,Edit,Write,Glob,Grep,Skill,Bash(npx reelgraph check *),Bash(npx reelgraph figure *),Bash(npx reelgraph values *)',
      '--disallowedTools',
      [...PROTECTED, '.claude/**', '.agents/**'].flatMap((f) => [`Edit(./${f})`, `Write(./${f})`]).join(','),
      '--append-system-prompt-file',
      instructionsFile,
    ];
    if (sessionId) args.push('--resume', sessionId);
    return args;
  }
  // codex: options before `resume`; '-' reads the prompt from stdin
  const base = ['exec', '--json', '--sandbox', 'workspace-write', '--skip-git-repo-check'];
  return sessionId ? [...base, 'resume', sessionId, '-'] : [...base, '-'];
}

/**
 * One line of the agent's JSON output, as what the panel shows.
 * @returns {{ sessionId?: string, text?: string, steps?: { text: string, detail?: string, failed?: boolean }[], done?: { ok: boolean, error?: string } } | null}
 */
export function parseEvent(kind, event, projectDir) {
  if (!event || typeof event !== 'object') return null;
  const rel = (p) => {
    if (typeof p !== 'string') return '';
    const r = path.relative(projectDir, path.resolve(projectDir, p));
    return r.startsWith('..') ? p : r.split(path.sep).join('/');
  };
  if (kind === 'claude-code') {
    if (event.type === 'system' && event.subtype === 'init') return { sessionId: event.session_id };
    if (event.type === 'assistant' && !event.parent_tool_use_id) {
      const out = { text: '', steps: [] };
      for (const block of event.message?.content ?? []) {
        if (block.type === 'text' && block.text?.trim()) out.text += (out.text ? '\n' : '') + block.text.trim();
        if (block.type === 'tool_use') out.steps.push(describeClaudeTool(block.name, block.input ?? {}, rel));
      }
      return out;
    }
    if (event.type === 'user') {
      const failed = (event.message?.content ?? []).find((b) => b.type === 'tool_result' && b.is_error);
      if (!failed) return null;
      const detail = typeof failed.content === 'string' ? failed.content : (failed.content ?? []).map((c) => c.text ?? '').join('\n');
      return { steps: [{ text: '上一步没成功', detail: detail.slice(0, 2000), failed: true }] };
    }
    if (event.type === 'result') {
      return {
        sessionId: event.session_id,
        done: event.is_error ? { ok: false, error: String(event.result || event.subtype || '运行失败') } : { ok: true },
      };
    }
    return null;
  }
  // codex
  if (event.type === 'thread.started') return { sessionId: event.thread_id };
  if (event.type === 'item.completed') {
    const item = event.item ?? {};
    if (item.type === 'agent_message' && item.text?.trim()) return { text: item.text.trim() };
    if (item.type === 'command_execution') {
      const failed = item.status === 'failed' || (typeof item.exit_code === 'number' && item.exit_code !== 0);
      return { steps: [{ text: `运行 ${item.command ?? ''}`.trim(), failed, detail: failed && item.aggregated_output ? String(item.aggregated_output).slice(-2000) : undefined }] };
    }
    if (item.type === 'file_change') {
      const files = (item.changes ?? []).map((c) => rel(c.path)).filter(Boolean);
      return { steps: [{ text: files.length ? `修改 ${files.join('、')}` : '修改文件' }] };
    }
    return null;
  }
  if (event.type === 'turn.completed') return { done: { ok: true } };
  if (event.type === 'turn.failed') return { done: { ok: false, error: event.error?.message ?? '运行失败' } };
  if (event.type === 'error') return { done: { ok: false, error: event.message ?? '运行失败' } };
  return null;
}

function describeClaudeTool(name, input, rel) {
  switch (name) {
    case 'Read':
      return { text: `读取 ${rel(input.file_path)}` };
    case 'Edit':
    case 'MultiEdit':
      return { text: `修改 ${rel(input.file_path)}` };
    case 'Write':
      return { text: `写入 ${rel(input.file_path)}` };
    case 'Bash':
      return { text: `运行 ${input.command ?? ''}`.trim() };
    case 'Glob':
    case 'Grep':
      return { text: `查找 ${input.pattern ?? ''}`.trim() };
    default:
      return { text: name };
  }
}

/**
 * Runs one turn of the agent in the project folder.
 * @param {object} o
 * @param {'claude-code' | 'codex'} o.kind
 * @param {string} o.projectDir
 * @param {string} o.prompt
 * @param {string | null} o.sessionId     continue this conversation
 * @param {AbortSignal} o.signal
 * @param {(e: NonNullable<ReturnType<typeof parseEvent>>) => void} o.onEvent
 * @returns {Promise<{ ok: boolean, sessionId: string | null, error?: string }>}
 */
export function runCli({ kind, projectDir, prompt, sessionId, signal, onEvent }) {
  const dir = path.join(projectDir, '.reelgraph');
  fs.mkdirSync(dir, { recursive: true });
  const instructionsFile = path.join(dir, 'ai-instructions.md');
  fs.writeFileSync(instructionsFile, instructions());
  const agent = CLI_AGENTS[kind];
  const [bin, args, opts] = spawnArgs(agent.bin(), cliArgs(kind, { sessionId, instructionsFile }));

  return new Promise((resolve) => {
    let session = sessionId;
    let done = null;
    let stderr = '';
    let buffer = '';
    const child = spawn(bin, args, { ...opts, cwd: projectDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const onAbort = () => child.kill('SIGTERM');
    signal.addEventListener('abort', onAbort, { once: true });

    const line = (text) => {
      if (!text.trim()) return;
      let event;
      try {
        event = JSON.parse(text);
      } catch {
        return; // not one of the JSON lines (a warning, a progress line)
      }
      const e = parseEvent(kind, event, projectDir);
      if (!e) return;
      if (e.sessionId) session = e.sessionId;
      if (e.done) done = e.done;
      onEvent(e);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      lines.forEach(line);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on('error', (err) => {
      signal.removeEventListener('abort', onAbort);
      resolve({ ok: false, sessionId: session, error: `无法启动 ${agent.command}：${err.message}` });
    });
    child.on('close', (code) => {
      signal.removeEventListener('abort', onAbort);
      line(buffer);
      if (signal.aborted) return resolve({ ok: false, sessionId: session, error: 'aborted' });
      if (done && !done.ok) return resolve({ ok: false, sessionId: session, error: done.error });
      if (code !== 0 && !done) {
        return resolve({ ok: false, sessionId: session, error: `${agent.command} 退出码 ${code}${stderr.trim() ? `：${stderr.trim().split('\n').slice(-6).join('\n')}` : ''}` });
      }
      resolve({ ok: true, sessionId: session });
    });
    child.stdin.end(prompt);
  });
}

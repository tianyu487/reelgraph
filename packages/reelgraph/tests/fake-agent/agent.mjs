#!/usr/bin/env node
/**
 * Stands in for `claude` and `codex` in tests: prints the same kind of JSON
 * lines and edits files as scripted. Which one it plays follows from the
 * arguments (`-p …` is Claude Code, `exec …` is Codex).
 *
 * REELGRAPH_FAKE_AGENT: a JSON file with a list of turns; each run takes the
 * first one: { edits?: [{ file, find, replace }], writes?: [{ file, content }],
 *              text?, fail?, sleep? (ms, before editing) }.
 * Every run is appended to <that file>.log as { args, prompt, cwd }.
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const claude = args.includes('-p');
if (args[0] === '--version') {
  console.log(process.env.REELGRAPH_FAKE_VERSION ?? (path.basename(process.argv[1]).includes('codex') ? 'codex-cli 0.0.0-fake' : '0.0.0-fake (Claude Code)'));
  process.exit(0);
}
const scriptFile = process.env.REELGRAPH_FAKE_AGENT;
const prompt = fs.readFileSync(0, 'utf8');
fs.appendFileSync(`${scriptFile}.log`, JSON.stringify({ args, prompt, cwd: process.cwd() }) + '\n');
const turns = JSON.parse(fs.readFileSync(scriptFile, 'utf8'));
const turn = turns.shift() ?? { text: '（没有安排）' };
fs.writeFileSync(scriptFile, JSON.stringify(turns));

const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const resumed = claude ? args[args.indexOf('--resume') + 1] : args.includes('resume') ? args[args.indexOf('resume') + 1] : null;
const session = resumed && args.includes(claude ? '--resume' : 'resume') ? resumed : 'fake-session-1';

if (claude) out({ type: 'system', subtype: 'init', session_id: session });
else out({ type: 'thread.started', thread_id: session });
if (!claude) out({ type: 'turn.started' });
if (turn.sleep) await new Promise((r) => setTimeout(r, turn.sleep));

for (const e of turn.edits ?? []) {
  const file = path.join(process.cwd(), e.file);
  const before = fs.readFileSync(file, 'utf8');
  if (!before.includes(e.find)) throw new Error(`fake agent: ${e.file} has no ${e.find}`);
  fs.writeFileSync(file, before.replace(e.find, e.replace));
  if (claude) {
    out({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 't', name: 'Edit', input: { file_path: file } }] } });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } });
  } else out({ type: 'item.completed', item: { id: 'i', type: 'file_change', changes: [{ path: file, kind: 'update' }], status: 'completed' } });
}
for (const w of turn.writes ?? []) {
  fs.writeFileSync(path.join(process.cwd(), w.file), w.content);
  if (claude) out({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'w', name: 'Write', input: { file_path: w.file } }] } });
  else out({ type: 'item.completed', item: { id: 'w', type: 'file_change', changes: [{ path: w.file, kind: 'add' }] } });
}
if (turn.fail) {
  if (claude) out({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: turn.fail }] } });
  if (claude) out({ type: 'result', subtype: 'error_during_execution', is_error: true, result: turn.fail, session_id: session });
  else out({ type: 'turn.failed', error: { message: turn.fail } });
  process.exit(1);
}
if (claude) {
  if (turn.text) out({ type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'text', text: turn.text }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: turn.text ?? '', session_id: session });
} else {
  if (turn.text) out({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: turn.text } });
  out({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } });
}

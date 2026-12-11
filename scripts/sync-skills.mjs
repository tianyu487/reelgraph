#!/usr/bin/env node
/**
 * Copies the project skills in skills/ (without their evals) to every place an agent looks for them:
 * .claude/skills (Claude Code) and .agents/skills (Codex and other agents) of the project template
 * and of the examples. `--check` only reports copies that differ (the unit tests run it).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECTS = ['packages/create-reelgraph/template', 'examples/demo', 'examples/figures', 'examples/showcase', 'examples/tour'];
const AGENT_DIRS = ['.claude/skills', '.agents/skills'];
const SKIP = new Set(['evals']);

function files(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p, base) : [path.relative(base, p)];
  });
}

export function syncSkills({ check = false } = {}) {
  const problems = [];
  for (const skill of fs.readdirSync(path.join(root, 'skills'))) {
    const src = path.join(root, 'skills', skill);
    const want = files(src).sort();
    for (const project of PROJECTS) {
      for (const agentDir of AGENT_DIRS) {
        const dest = path.join(root, project, agentDir, skill);
        const have = fs.existsSync(dest) ? files(dest).sort() : [];
        const stale = have.filter((f) => !want.includes(f));
        const differ = want.filter((f) => !have.includes(f) || !fs.readFileSync(path.join(src, f)).equals(fs.readFileSync(path.join(dest, f))));
        if (!stale.length && !differ.length) continue;
        if (check) {
          problems.push(`${path.relative(root, dest)}：${[...differ, ...stale].join('、')} 与 skills/${skill} 不同`);
          continue;
        }
        fs.rmSync(dest, { recursive: true, force: true });
        for (const f of want) {
          fs.mkdirSync(path.dirname(path.join(dest, f)), { recursive: true });
          fs.copyFileSync(path.join(src, f), path.join(dest, f));
        }
      }
    }
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = syncSkills({ check: process.argv.includes('--check') });
  if (problems.length) {
    console.error(problems.join('\n') + '\n运行 node scripts/sync-skills.mjs 同步。');
    process.exit(1);
  }
}

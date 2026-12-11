/**
 * `reelgraph check`: the checks the AI panel runs after every change, from the
 * command line. The project loads the way the editor loads it, every scene is
 * drawn, and every diagram's checks run (static time, parameter ranges, and
 * the time each layer shows it). Coding agents working in the folder (Claude
 * Code, Codex, …) run it after each change, as AGENTS.md asks.
 *
 * Exit code 0: passed (warnings may be printed); 1: problems found.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createProjectServer, packageDir } from './vite-config.mjs';

const stripAnsi = (s) => String(s).replace(/\u001b\[[0-9;]*m/g, '');

/** @returns {Promise<{ errors: string[], warnings: string[], summary: string }>} */
export async function checkFolder(projectDir) {
  const server = await createProjectServer(projectDir, { middlewareMode: true, hmr: false, ws: false });
  try {
    let patch = {};
    try {
      patch = JSON.parse(fs.readFileSync(path.join(projectDir, 'canvas.json'), 'utf8'));
    } catch {
      // no manual edits
    }
    let project;
    try {
      project = (await server.ssrLoadModule(path.join(projectDir, 'video.tsx'))).default;
    } catch (err) {
      return { errors: [`video.tsx 加载失败：${stripAnsi(err?.message ?? err)}`], warnings: [], summary: '' };
    }
    const { checkProject } = await server.ssrLoadModule(path.join(packageDir, 'src/server/check.tsx'));
    return await checkProject(project, patch);
  } finally {
    await server.close();
  }
}

export async function runCheck({ projectDir, json = false }) {
  const result = await checkFolder(projectDir);
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    if (result.errors.length) {
      console.log(`检查没通过（${result.errors.length} 处）：`);
      for (const e of result.errors) console.log(`- ${e.replace(/\n/g, '\n  ')}`);
    } else console.log(`检查通过：${result.summary}`);
    if (result.warnings.length) {
      console.log('提醒：');
      for (const w of result.warnings) console.log(`- ${w}`);
    }
  }
  if (result.errors.length) process.exitCode = 1;
  return result;
}

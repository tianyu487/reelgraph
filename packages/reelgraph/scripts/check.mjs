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
import { corePatch, createProjectServer, packageDir } from './vite-config.mjs';
import { staleVoiceover } from './voiceover.mjs';
import { duplicateKeys, projectSources } from './duplicate-keys.mjs';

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
    const result = await checkProject(project, patch);
    // a key written twice in one object: the first is dropped without a word (generated figure code)
    for (const f of projectSources(server, projectDir)) result.errors.push(...duplicateKeys(f, path.relative(projectDir, f)));
    // A voice-over is made for one set of subtitle times; say so when they have moved since.
    let manifest = null;
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(projectDir, 'voiceover', 'voiceover.json'), 'utf8'));
    } catch {
      // no voice-over
    }
    if (manifest) {
      const { resolveDoc } = await server.ssrLoadModule(corePatch);
      const { captionCues } = await server.ssrLoadModule(path.join(packageDir, 'src/core/timeline.ts'));
      const { doc } = resolveDoc(project.doc, patch);
      const stale = staleVoiceover(manifest, captionCues(doc), doc.fps);
      if (stale) result.warnings.push(stale);
    }
    return result;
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

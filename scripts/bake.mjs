#!/usr/bin/env node
/**
 * npm run bake [-- --dry-run]
 *
 * Writes the manual edits from project/canvas.json into project/video.tsx, so
 * the code is the whole truth again and canvas.json goes back to (almost)
 * empty. Node positions on the flow canvas have no place in code and stay.
 *
 * Safe by construction: after rewriting the source it is evaluated again, and
 * canvas.json becomes exactly the difference between the new code and the
 * video as it was. If a change could not be written into the source, it is
 * simply still in canvas.json. The video itself never changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bakeSource } from './bake-core.mjs';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {object} opts
 * @param {string} opts.root      Project root.
 * @param {(id: string) => Promise<any>} opts.load  Evaluates a module fresh (Vite's ssrLoadModule).
 * @param {() => void} opts.invalidate  Makes the next `load` re-read files from disk.
 * @param {boolean} [opts.dryRun] Report only, write nothing.
 */
export async function bake({ root, load, invalidate, dryRun = false }) {
  const sourceFile = path.join(root, 'project/video.tsx');
  const canvasFile = path.join(root, 'project/canvas.json');
  const { resolveDoc, diff, listChanges, combinePatches } = await load('/src/core/patch.ts');

  const read = async () => {
    invalidate();
    const doc = (await load('/project/video.tsx')).default.doc;
    return { ...doc, tracks: doc.tracks ?? {} };
  };

  let patch = {};
  try {
    patch = JSON.parse(fs.readFileSync(canvasFile, 'utf8'));
  } catch {
    // no file yet: nothing was edited by hand
  }

  const base = await read();
  const before = resolveDoc(base, patch);
  const changes = listChanges(diff(base, before.doc) ?? {}, base);
  if (changes.length === 0) return { baked: [], kept: [], changed: false };

  const source = fs.readFileSync(sourceFile, 'utf8');
  const result = bakeSource({ source, base, final: before.doc, changes });
  if (dryRun || result.source === source) return { baked: dryRun ? result.baked : [], kept: result.kept, changed: false };

  fs.writeFileSync(sourceFile, result.source);
  try {
    const rebuilt = await read();
    // Whatever the new code does not say yet is, by definition, what stays in the canvas layer.
    const remaining = diff(rebuilt, before.doc) ?? {};
    const left = listChanges(remaining, rebuilt);
    if (left.length > changes.length) throw new Error('改写后需要保留的调整反而变多了，已放弃这次固化');
    fs.writeFileSync(canvasFile, JSON.stringify(combinePatches(before.orphanPatch, remaining), null, 2) + '\n');
    const reasons = new Map(result.kept.map((k) => [k.path.join('/'), k.reason]));
    return {
      baked: changes.filter((c) => !left.some((l) => l.path.join('/').startsWith(c.path.join('/')))).map((c) => c.path),
      kept: left.map((l) => ({ path: l.path, reason: reasons.get(l.path.join('/')) ?? '这一处没有办法直接写进源码' })),
      changed: true,
    };
  } catch (err) {
    fs.writeFileSync(sourceFile, source); // put the code back exactly as it was
    throw err;
  }
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const { createServer } = await import('vite');
  const server = await createServer({ root: here, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  try {
    const result = await bake({
      root: here,
      load: (id) => server.ssrLoadModule(id),
      invalidate: () => server.moduleGraph.invalidateAll(),
      dryRun,
    });
    const show = (p) => p.join(' › ');
    if (result.baked.length === 0 && result.kept.length === 0) return console.log('画布层里没有需要固化的调整。');
    console.log(`${dryRun ? '可以固化' : '已固化'} ${result.baked.length} 处调整到 project/video.tsx${dryRun ? '（演练，未写入）' : ''}`);
    for (const p of result.baked) console.log(`  ✓ ${show(p)}`);
    if (result.kept.length) {
      console.log(`${result.kept.length} 处留在 project/canvas.json：`);
      for (const k of result.kept) console.log(`  · ${show(k.path)}  （${k.reason}）`);
    }
    if (!dryRun) console.log('成片没有变化。建议看一眼 git diff，再运行 npm run typecheck。');
  } finally {
    await server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`固化失败：${err.message}`);
    process.exit(1);
  });
}

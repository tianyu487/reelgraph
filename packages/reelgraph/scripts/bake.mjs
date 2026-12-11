/**
 * reelgraph bake [--dry-run]
 *
 * Writes the manual edits from canvas.json into video.tsx, so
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
import { bakeSource } from './bake-core.mjs';
import { writeFileAtomic } from './fsutil.mjs';
import { corePatch } from './vite-config.mjs';

/**
 * @param {object} opts
 * @param {string} opts.projectDir  The project folder (the one with video.tsx).
 * @param {(id: string) => Promise<any>} opts.load  Evaluates a module fresh (Vite's ssrLoadModule).
 * @param {() => void} opts.invalidate  Makes the next `load` re-read files from disk.
 * @param {boolean} [opts.dryRun] Report only, write nothing.
 */
export async function bake({ projectDir, load, invalidate, dryRun = false }) {
  const sourceFile = path.join(projectDir, 'video.tsx');
  const canvasFile = path.join(projectDir, 'canvas.json');
  const { resolveDoc, diff, listChanges, combinePatches, deepEqual, splitCanvas, joinCanvas, updateRecord } = await load(corePatch);

  const read = async () => {
    invalidate();
    const doc = (await load(sourceFile)).default.doc;
    return { ...doc, tracks: doc.tracks ?? {} };
  };

  let patch = {};
  let record = {};
  try {
    ({ patch, record } = splitCanvas(JSON.parse(fs.readFileSync(canvasFile, 'utf8'))));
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
    // The new code changes the document (that is the point). If it still evaluates to exactly the
    // old one, the module system handed back the old module: wait and read again rather than
    // writing a canvas layer computed from stale code.
    let rebuilt = await read();
    for (let i = 0; i < 20 && deepEqual(rebuilt, base); i++) {
      await new Promise((r) => setTimeout(r, 100));
      rebuilt = await read();
    }
    if (deepEqual(rebuilt, base)) throw new Error('改写后的 video.tsx 读出来和改写前一样，已放弃这次固化');
    // Whatever the new code does not say yet is, by definition, what stays in the canvas layer.
    const remaining = diff(rebuilt, before.doc) ?? {};
    const left = listChanges(remaining, rebuilt);
    if (left.length > changes.length) throw new Error('改写后需要保留的调整反而变多了，已放弃这次固化');
    // edits that stay keep the code value they were made against; baked ones need none
    const kept = combinePatches(before.orphanPatch, remaining);
    writeFileAtomic(canvasFile, JSON.stringify(joinCanvas(kept, updateRecord(record, kept, rebuilt)), null, 2) + '\n');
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

/** `reelgraph bake [--dry-run]` */
export async function runBake({ projectDir, dryRun = false }) {
  const { createProjectServer } = await import('./vite-config.mjs');
  const server = await createProjectServer(projectDir, { middlewareMode: true, hmr: false, ws: false });
  try {
    const result = await bake({
      projectDir,
      load: (id) => server.ssrLoadModule(id),
      invalidate: () => server.moduleGraph.invalidateAll(),
      dryRun,
    });
    const show = (p) => p.join(' › ');
    if (result.baked.length === 0 && result.kept.length === 0) return console.log('画布层里没有需要固化的调整。');
    console.log(`${dryRun ? '可以固化' : '已固化'} ${result.baked.length} 处调整到 video.tsx${dryRun ? '（演练，未写入）' : ''}`);
    for (const p of result.baked) console.log(`  ✓ ${show(p)}`);
    if (result.kept.length) {
      console.log(`${result.kept.length} 处留在 canvas.json：`);
      for (const k of result.kept) console.log(`  · ${show(k.path)}  （${k.reason}）`);
    }
    if (!dryRun) console.log('成片没有变化。建议看一眼 git diff，再运行类型检查。');
  } finally {
    await server.close();
  }
}

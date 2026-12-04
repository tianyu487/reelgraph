/**
 * A throwaway copy of examples/demo for tests: no canvas edits, no build
 * output, and the repository's node_modules so 'react' etc. resolve.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const demoDir = path.join(repoDir, 'examples/demo');

export function copyDemo(prefix = 'reelgraph-test-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const skip = new Set(['node_modules', 'out', 'dist', 'uploads', 'stills']);
  fs.cpSync(demoDir, dir, { recursive: true, filter: (src) => !skip.has(path.basename(src)) });
  fs.writeFileSync(path.join(dir, 'canvas.json'), '{}\n');
  fs.symlinkSync(path.join(repoDir, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  return dir;
}

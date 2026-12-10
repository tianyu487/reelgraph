/**
 * Font files on the server (figure export, checks): straight from the
 * fontsource packages on disk, using their unicode.json for the subsets.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { FaceSource } from './text';

const PACKAGES: [pkg: string, family: string, stem: string][] = [
  ['@fontsource-variable/arimo', 'Arimo Variable', 'arimo'],
  ['@fontsource-variable/noto-sans-sc', 'Noto Sans SC Variable', 'noto-sans-sc'],
  ['@fontsource-variable/jetbrains-mono', 'JetBrains Mono Variable', 'jetbrains-mono'],
];

function ranges(text: string): [number, number][] {
  return text.split(',').map((part) => {
    const m = /U\+([0-9a-f]+)(?:-([0-9a-f]+))?/i.exec(part.trim())!;
    const a = parseInt(m[1], 16);
    return [a, m[2] ? parseInt(m[2], 16) : a];
  });
}

export function nodeFaceSources(from = import.meta.url): FaceSource[] {
  const require = createRequire(from);
  const out: FaceSource[] = [];
  for (const [pkg, family, stem] of PACKAGES) {
    const dir = path.dirname(require.resolve(`${pkg}/package.json`));
    const table: Record<string, string> = JSON.parse(fs.readFileSync(path.join(dir, 'unicode.json'), 'utf8'));
    for (const [key, range] of Object.entries(table)) {
      const subset = key.replace(/^\[(\d+)\]$/, '$1');
      const file = path.join(dir, 'files', `${stem}-${subset}-wght-normal.woff2`);
      if (!fs.existsSync(file)) continue;
      out.push({ family, ranges: ranges(range), load: async () => fs.promises.readFile(file) });
      // italic files where the family has them (Arimo)
      const italic = path.join(dir, 'files', `${stem}-${subset}-wght-italic.woff2`);
      if (fs.existsSync(italic)) out.push({ family, italic: true, ranges: ranges(range), load: async () => fs.promises.readFile(italic) });
    }
  }
  return out;
}

let installed = false;
/** Installs the bundled fonts as the face sources once per process (server side). */
export function fontsReady(set: (sources: ReturnType<typeof nodeFaceSources>) => void, mark: () => void) {
  if (installed) return;
  set(nodeFaceSources(import.meta.url));
  mark();
  installed = true;
}

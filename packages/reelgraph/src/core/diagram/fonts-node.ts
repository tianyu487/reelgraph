/**
 * Font files on the server (figure export, checks): straight from the
 * fontsource packages on disk, using their unicode.json for the subsets.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  // Arimo's symbols the fontsource subsets leave out (src/fonts/README.md)
  const extra = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fonts');
  for (const [style, italic] of [['normal', false], ['italic', true]] as const) {
    const file = path.join(extra, `arimo-math-wght-${style}.woff2`);
    if (fs.existsSync(file)) out.push({ family: 'Arimo Variable', ...(italic ? { italic: true } : {}), ranges: ranges(ARIMO_SYMBOLS), load: async () => fs.promises.readFile(file) });
  }
  return out;
}

/** The characters of src/fonts/arimo-math-wght-*.woff2 (fonts.css has the same unicode-range). */
export const ARIMO_SYMBOLS = 'U+2070-2071,U+2074-208E,U+2090-209C,U+2100-2112,U+2114-2115,U+2117-2121,U+2123-214F,U+2153-2154,U+215B-215E,U+2184,U+2190,U+2192,U+2194-2195,U+21A8,U+2202,U+2206,U+220F,U+2211,U+2219-221A,U+221E-221F,U+2229,U+222B,U+2248,U+2260-2261,U+2264-2265,U+2302,U+2310,U+2320-2321,U+25A0-25A1,U+25AA-25AC,U+25B2,U+25BA,U+25BC,U+25C4,U+25CA-25CB,U+25CF,U+25D8-25D9,U+25E6,U+263A-263C,U+2640,U+2642,U+2660,U+2663,U+2665-2666,U+266A-266B,U+266F';

let installed = false;
/** Installs the bundled fonts as the face sources once per process (server side). */
export function fontsReady(set: (sources: ReturnType<typeof nodeFaceSources>) => void, mark: () => void) {
  if (installed) return;
  set(nodeFaceSources(import.meta.url));
  mark();
  installed = true;
}

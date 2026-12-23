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
  ['@fontsource-variable/source-serif-4', 'Source Serif 4 Variable', 'source-serif-4'],
  ['@fontsource-variable/source-sans-3', 'Source Sans 3 Variable', 'source-sans-3'],
];

function ranges(text: string): [number, number][] {
  return text.split(',').map((part) => {
    const m = /U\+([0-9a-f]+)(?:-([0-9a-f]+))?/i.exec(part.trim())!;
    const a = parseInt(m[1], 16);
    return [a, m[2] ? parseInt(m[2], 16) : a];
  });
}

/** Families with one static file per weight: package, family name, file stem, weights. */
const STATIC_PACKAGES: [string, string, string, number[]][] = [['@fontsource/carlito', 'Carlito', 'carlito', [400, 700]]];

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
      // italic files where the family has them (Arimo, Source Serif 4, Source Sans 3)
      const italic = path.join(dir, 'files', `${stem}-${subset}-wght-italic.woff2`);
      if (fs.existsSync(italic)) out.push({ family, italic: true, ranges: ranges(range), load: async () => fs.promises.readFile(italic) });
    }
  }
  // static families: one file per weight and style (Carlito 400/700, upright/italic)
  for (const [pkg, family, stem, weights] of STATIC_PACKAGES) {
    const dir = path.dirname(require.resolve(`${pkg}/package.json`));
    const table: Record<string, string> = JSON.parse(fs.readFileSync(path.join(dir, 'unicode.json'), 'utf8'));
    for (const [key, range] of Object.entries(table)) {
      const subset = key.replace(/^\[(\d+)\]$/, '$1');
      for (const weight of weights)
        for (const italic of [false, true]) {
          const file = path.join(dir, 'files', `${stem}-${subset}-${weight}-${italic ? 'italic' : 'normal'}.woff2`);
          if (fs.existsSync(file)) out.push({ family, weight, ...(italic ? { italic: true } : {}), ranges: ranges(range), load: async () => fs.promises.readFile(file) });
        }
    }
  }
  // Arimo's symbols the fontsource subsets leave out (src/fonts/README.md)
  const extra = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fonts');
  for (const [style, italic] of [['normal', false], ['italic', true]] as const) {
    const file = path.join(extra, `arimo-math-wght-${style}.woff2`);
    if (fs.existsSync(file)) out.push({ family: 'Arimo Variable', ...(italic ? { italic: true } : {}), ranges: ranges(ARIMO_SYMBOLS), load: async () => fs.promises.readFile(file) });
  }
  // maths symbols and letters neither Arimo nor Noto Sans SC has, from Noto Sans Math (src/fonts/README.md)
  const math = path.join(extra, 'noto-sans-math-symbols.woff2');
  if (fs.existsSync(math)) out.push({ family: 'Arimo Variable', ranges: ranges(MATH_SYMBOLS), load: async () => fs.promises.readFile(math) });
  return out;
}

/** The characters of src/fonts/arimo-math-wght-*.woff2 (fonts.css has the same unicode-range). */
export const ARIMO_SYMBOLS = 'U+2070-2071,U+2074-208E,U+2090-209C,U+2100-2101,U+2103-2109,U+210E,U+2114,U+2117-2118,U+211E-2121,U+2123,U+2125-2127,U+2129-212B,U+212E,U+2132,U+2135-214F,U+2153-2154,U+215B-215E,U+2184,U+2190,U+2192,U+2194-2195,U+21A8,U+2202,U+2206,U+220F,U+2211,U+2219-221A,U+221E-221F,U+2229,U+222B,U+2248,U+2260-2261,U+2264-2265,U+2302,U+2310,U+2320-2321,U+25A0-25A1,U+25AA-25AC,U+25B2,U+25BA,U+25BC,U+25C4,U+25CA-25CB,U+25CF,U+25D8-25D9,U+25E6,U+263A-263C,U+2640,U+2642,U+2660,U+2663,U+2665-2666,U+266A-266B,U+266F';

/** The characters of src/fonts/noto-sans-math-symbols.woff2 (fonts.css has the same unicode-range). */
export const MATH_SYMBOLS = 'U+2102,U+210A-210D,U+210F-2112,U+2115,U+2119-211D,U+2124,U+2128,U+212C-212D,U+212F-2131,U+2133-2134,U+2196-2199,U+21A6,U+21AA,U+21BA-21BB,U+21C4,U+21C6,U+21CC,U+21DD,U+2203-2204,U+2209,U+220B,U+2213,U+2216-2218,U+2220,U+2223-2224,U+222A,U+2234-2235,U+223C,U+2243,U+2245,U+2254,U+225C,U+2272-2273,U+227A-227B,U+2282-2283,U+2286-2287,U+228A-228B,U+228E,U+2293-2294,U+2296,U+2298,U+22A2-22A4,U+22A8,U+22B8,U+22C6,U+2308-230B,U+25B3,U+25BD,U+27E6-27E9,U+27F5-27F9,U+2AAF-2AB0,U+1D49C,U+1D49E-1D49F,U+1D4A2,U+1D4A5-1D4A6,U+1D4A9-1D4AC,U+1D4AE-1D4B9,U+1D4BB,U+1D4BD-1D4C3,U+1D4C5-1D4CF,U+1D504-1D505,U+1D507-1D50A,U+1D50D-1D514,U+1D516-1D51C,U+1D51E-1D539,U+1D53B-1D53E,U+1D540-1D544,U+1D546,U+1D54A-1D550,U+1D552-1D56B,U+1D7D8-1D7E1';

let installed = false;
/** Installs the bundled fonts as the face sources once per process (server side). */
export function fontsReady(set: (sources: ReturnType<typeof nodeFaceSources>) => void, mark: () => void) {
  if (installed) return;
  set(nodeFaceSources(import.meta.url));
  mark();
  installed = true;
}

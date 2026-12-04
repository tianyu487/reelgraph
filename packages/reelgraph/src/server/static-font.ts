/**
 * A static TrueType subset of a variable font at one weight, for PDF export.
 *
 * Chrome embeds variable fonts in PDFs as Type 3 fonts, which some journal
 * pre-press checks reject. fontkit can write a subset of a weight instance
 * (static glyf outlines), but only with the tables PDFKit needs; a browser also
 * needs cmap, OS/2, name and post. This file adds them and reassembles the font.
 *
 * The family is renamed (no reserved font names are reused) and the copyright
 * notice is carried over; the bundled fonts are under the SIL Open Font License.
 */

interface FkFont {
  unitsPerEm: number;
  copyright?: string;
  'OS/2': Record<string, unknown> & { panose?: number[]; achVendID?: string };
  post: { underlinePosition: number; underlineThickness: number };
  getVariation(v: Record<string, number>): FkFont;
  glyphForCodePoint(cp: number): { id: number };
  createSubset(): { includeGlyph(g: { id: number } | number): number; encode(): Uint8Array };
  variationAxes: Record<string, unknown>;
}

const u16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
const i16 = (v: number) => u16(v < 0 ? v + 0x10000 : v);
const u32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

function readTables(buf: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const count = view.getUint16(4);
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(buf[rec], buf[rec + 1], buf[rec + 2], buf[rec + 3]);
    const offset = view.getUint32(rec + 8);
    const length = view.getUint32(rec + 12);
    out.set(tag, buf.slice(offset, offset + length));
  }
  return out;
}

function checksum(data: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum = (sum + ((data[i] << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0))) >>> 0;
  }
  return sum;
}

function writeFont(tables: Map<string, Uint8Array>): Uint8Array {
  const tags = [...tables.keys()].sort();
  const n = tags.length;
  const pow = 2 ** Math.floor(Math.log2(n));
  const header = [...u32(0x00010000), ...u16(n), ...u16(pow * 16), ...u16(Math.log2(pow)), ...u16(n * 16 - pow * 16)];
  let offset = 12 + n * 16;
  const records: number[] = [];
  const bodies: Uint8Array[] = [];
  for (const tag of tags) {
    const data = tables.get(tag)!;
    const padded = new Uint8Array(Math.ceil(data.length / 4) * 4);
    padded.set(data);
    records.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(checksum(padded)), ...u32(offset), ...u32(data.length));
    bodies.push(padded);
    offset += padded.length;
  }
  const out = new Uint8Array(offset);
  out.set([...header, ...records], 0);
  let at = 12 + n * 16;
  for (const b of bodies) {
    out.set(b, at);
    at += b.length;
  }
  // head.checkSumAdjustment = 0xB1B0AFBA − checksum of the whole font (with the field at 0)
  const headAt = 12 + n * 16 + bodies.slice(0, tags.indexOf('head')).reduce((s, b) => s + b.length, 0);
  out.set([0, 0, 0, 0], headAt + 8);
  out.set(u32((0xb1b0afba - checksum(out)) >>> 0), headAt + 8);
  return out;
}

function utf16be(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) out.push(...u16(s.charCodeAt(i)));
  return out;
}

function nameTable(names: Record<number, string>): Uint8Array {
  const ids = Object.keys(names).map(Number).sort((a, b) => a - b);
  const strings = ids.map((id) => utf16be(names[id]));
  const head = [...u16(0), ...u16(ids.length), ...u16(6 + ids.length * 12)];
  const recs: number[] = [];
  let off = 0;
  ids.forEach((id, i) => {
    recs.push(...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(strings[i].length), ...u16(off));
    off += strings[i].length;
  });
  return new Uint8Array([...head, ...recs, ...strings.flat()]);
}

/** cmap with one format-4 subtable (BMP): one segment per character. */
function cmapTable(map: [number, number][]): Uint8Array {
  const pairs = map.filter(([cp]) => cp <= 0xfffe).sort((a, b) => a[0] - b[0]);
  const segs = [...pairs.map(([cp, gid]) => ({ start: cp, end: cp, delta: (gid - cp + 0x10000) & 0xffff })), { start: 0xffff, end: 0xffff, delta: 1 }];
  const segX2 = segs.length * 2;
  const pow = 2 ** Math.floor(Math.log2(segs.length));
  const sub = [
    ...u16(4),
    ...u16(16 + segs.length * 8),
    ...u16(0),
    ...u16(segX2),
    ...u16(pow * 2),
    ...u16(Math.log2(pow)),
    ...u16(segX2 - pow * 2),
    ...segs.flatMap((s) => u16(s.end)),
    ...u16(0),
    ...segs.flatMap((s) => u16(s.start)),
    ...segs.flatMap((s) => u16(s.delta)),
    ...segs.flatMap(() => u16(0)),
  ];
  return new Uint8Array([...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...sub]);
}

function os2Table(src: FkFont['OS/2'], weight: number, first: number, last: number): Uint8Array {
  const g = (k: string, d = 0) => (typeof src[k] === 'number' ? (src[k] as number) : d);
  // unicode and code page ranges are left empty: they are hints, and a subset covers few characters
  const panose = (src.panose ?? Array(10).fill(0)).slice(0, 10);
  const vendor = (typeof src.vendorID === 'string' ? src.vendorID : 'NONE').padEnd(4).slice(0, 4);
  return new Uint8Array([
    ...u16(4),
    ...i16(g('xAvgCharWidth', 500)),
    ...u16(weight),
    ...u16(g('usWidthClass', 5)),
    ...u16(0), // fsType: installable
    ...i16(g('ySubscriptXSize')),
    ...i16(g('ySubscriptYSize')),
    ...i16(g('ySubscriptXOffset')),
    ...i16(g('ySubscriptYOffset')),
    ...i16(g('ySuperscriptXSize')),
    ...i16(g('ySuperscriptYSize')),
    ...i16(g('ySuperscriptXOffset')),
    ...i16(g('ySuperscriptYOffset')),
    ...i16(g('yStrikeoutSize')),
    ...i16(g('yStrikeoutPosition')),
    ...i16(g('sFamilyClass')),
    ...panose,
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...[...vendor].map((c) => c.charCodeAt(0)),
    ...u16(weight >= 600 ? 0x20 : 0x40), // fsSelection: bold or regular
    ...u16(first),
    ...u16(last),
    ...i16(g('typoAscender')),
    ...i16(g('typoDescender')),
    ...i16(g('typoLineGap')),
    ...u16(g('winAscent')),
    ...u16(g('winDescent')),
    ...u32(0),
    ...u32(0),
    ...i16(g('xHeight')),
    ...i16(g('capHeight')),
    ...u16(0),
    ...u16(32),
    ...u16(0),
  ]);
}

function postTable(src: FkFont['post']): Uint8Array {
  return new Uint8Array([...u32(0x00030000), ...u32(0), ...i16(src.underlinePosition ?? -100), ...i16(src.underlineThickness ?? 50), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0)]);
}

/**
 * @param font   the variable font (fontkit)
 * @param weight wght axis value
 * @param chars  the characters to include
 * @param family the name the subset is installed under
 */
export function staticSubset(font: FkFont, weight: number, chars: string[], family: string): Uint8Array {
  const inst = 'wght' in (font.variationAxes ?? {}) ? font.getVariation({ wght: weight }) : font;
  const subset = inst.createSubset();
  const map: [number, number][] = [];
  for (const ch of new Set(chars)) {
    const cp = ch.codePointAt(0)!;
    const g = inst.glyphForCodePoint(cp);
    if (g.id === 0) continue;
    map.push([cp, subset.includeGlyph(g)]);
  }
  const tables = readTables(subset.encode());
  const cps = map.map(([cp]) => cp);
  tables.set('cmap', cmapTable(map));
  tables.set('OS/2', os2Table(inst['OS/2'], weight, Math.min(...cps, 0xffff), Math.max(...cps, 0)));
  tables.set('post', postTable(inst.post));
  const style = weight >= 600 ? 'Bold' : 'Regular';
  tables.set(
    'name',
    nameTable({
      0: font.copyright ?? '',
      1: family,
      2: style,
      3: `${family};${style}`,
      4: `${family} ${style}`,
      5: 'Version 1.0',
      6: `${family.replace(/[^A-Za-z0-9]/g, '')}-${style}`,
      13: 'This Font Software is licensed under the SIL Open Font License, Version 1.1.',
    }),
  );
  return writeFont(tables);
}

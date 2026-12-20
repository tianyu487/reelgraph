/**
 * Font files in the browser: read from the @font-face rules the page loaded
 * (src/fonts.css). Works in the editor, the export page and the single-file
 * demo, where the font files are inlined as data URLs.
 */
import type { FaceSource } from './text';

function parseRanges(text: string): [number, number][] {
  return text
    .split(',')
    .map((part) => /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => {
      if (m[1].includes('?')) return [parseInt(m[1].replace(/\?/g, '0'), 16), parseInt(m[1].replace(/\?/g, 'f'), 16)];
      const a = parseInt(m[1], 16);
      return [a, m[2] ? parseInt(m[2], 16) : a];
    });
}

export function browserFaceSources(): FaceSource[] {
  const out: FaceSource[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's stylesheet
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim();
      const src = rule.style.getPropertyValue('src');
      const url = /url\(["']?([^"')]+)["']?\)/.exec(src)?.[1];
      if (!family || !url) continue;
      const range = rule.style.getPropertyValue('unicode-range');
      const href = new URL(url, sheet.href ?? location.href).href;
      out.push({
        family,
        italic: /italic|oblique/.test(rule.style.getPropertyValue('font-style')),
        // a static file declares one weight; a variable one a range ("100 900")
        ...(/^\d+$/.test(rule.style.getPropertyValue('font-weight').trim()) && family === 'Carlito' ? { weight: Number(rule.style.getPropertyValue('font-weight').trim()) } : {}),
        ranges: range ? parseRanges(range) : [[0, 0x10ffff]],
        load: async () => {
          const res = await fetch(href);
          if (!res.ok) throw new Error(`字体文件加载失败：${href}`);
          return res.arrayBuffer();
        },
      });
    }
  }
  return out;
}

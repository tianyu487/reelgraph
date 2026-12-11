/**
 * The editor's interface language. Text is written in Chinese in the source, wrapped in tr(): tr('导出 MP4'),
 * tr('第 {0} 帧', n). In English the Chinese text is the key into EN (i18n-en.ts); {0}, {1} … are filled
 * from the arguments in both languages. A key may end in '@@context' where one Chinese word needs two English ones. Messages from the project check and the diagram engine are not
 * translated here. tests/i18n.test.ts fails on interface text outside tr() and on a key EN lacks.
 */
import { EN } from './i18n-en';

export type Lang = 'zh' | 'en';
const KEY = 'reelgraph.lang';

function stored(): Lang {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v === 'en' ? 'en' : 'zh';
  } catch {
    return 'zh';
  }
}

/** Read once: switching reloads the editor, so text built when a module loads is in the right language too. */
export const lang: Lang = stored();
if (typeof document !== 'undefined') document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';

/** `zh` in language `l`, with {0}, {1} … filled from `args`. */
export function translate(l: Lang, zh: string, ...args: unknown[]): string {
  // 'Chinese@@context': one Chinese word with two meanings in English (缩放: Zoom as a transition, Scale for a layer)
  const shown = zh.includes('@@') ? zh.slice(0, zh.indexOf('@@')) : zh;
  const text = l === 'en' ? (EN[zh] ?? shown) : shown;
  return args.length ? text.replace(/\{(\d+)\}/g, (whole, i: string) => (Number(i) < args.length ? String(args[Number(i)]) : whole)) : text;
}

/** Interface text in the editor's language. */
export function tr(zh: string, ...args: unknown[]): string {
  return translate(lang, zh, ...args);
}

/** Saves the choice and reloads; the project, the playhead and the selection come back as they were saved. */
export function setLang(next: Lang) {
  try {
    globalThis.localStorage?.setItem(KEY, next);
  } catch {
    // private mode: the choice lasts for this page only
  }
  if (next !== lang) location.reload();
}

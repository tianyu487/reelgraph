/**
 * The editor's interface language (src/editor/i18n.ts): every piece of interface text goes through tr(), every key
 * has an English entry with the same placeholders, and nothing Chinese is left outside tr() except where marked
 * (i18n-ignore-start … i18n-ignore-end: text for the AI, not for the person).
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EN } from '../src/editor/i18n-en';
import { translate } from '../src/editor/i18n';

const dir = path.join(__dirname, '../src/editor');
const CJK = /[　-〿一-鿿＀-￯]/;
const files = fs.readdirSync(dir).filter((f) => /\.tsx?$/.test(f) && !f.startsWith('i18n'));

function scan() {
  const keys = new Map<string, string>();
  const loose: string[] = [];
  const dynamic: string[] = [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const ignored: [number, number][] = [];
    for (const m of src.matchAll(/i18n-ignore-start[\s\S]*?i18n-ignore-end/g)) ignored.push([m.index!, m.index! + m[0].length]);
    const where = (n: ts.Node) => `${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
    const skip = (n: ts.Node) => ignored.some(([a, b]) => n.getStart(sf) >= a && n.getEnd() <= b);
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && n.expression.getText(sf) === 'tr') {
        const first = n.arguments[0];
        if (!first || !ts.isStringLiteral(first)) dynamic.push(where(n));
        else keys.set(first.text, where(n));
        n.arguments.slice(1).forEach(visit);
        return;
      }
      const text = ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text : ts.isJsxText(n) ? n.text : ts.isTemplateExpression(n) ? n.getText(sf) : null;
      if (text !== null && CJK.test(text) && !skip(n) && !ts.isImportDeclaration(n.parent)) loose.push(`${where(n)} ${text.trim().slice(0, 40)}`);
      if (ts.isTemplateExpression(n)) n.templateSpans.forEach((s) => visit(s.expression));
      else ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  return { keys, loose, dynamic };
}

describe('editor interface language', () => {
  const { keys, loose, dynamic } = scan();

  it('every piece of Chinese interface text goes through tr(), with a literal key', () => {
    expect(loose).toEqual([]);
    expect(dynamic).toEqual([]);
    expect(keys.size).toBeGreaterThan(400);
  });

  it('every key has English with the same placeholders, and English has no stale keys', () => {
    const missing = [...keys.keys()].filter((k) => !(k in EN));
    expect(missing).toEqual([]);
    const slots = (s: string) => [...s.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
    const wrong = [...keys.keys()].filter((k) => JSON.stringify(slots(k)) !== JSON.stringify(slots(EN[k])));
    expect(wrong).toEqual([]);
    const own = new Set(['界面语言', '切换到英文界面', '切换到中文界面']);
    const stale = Object.keys(EN).filter((k) => !keys.has(k) && !own.has(k));
    expect(stale).toEqual([]);
  });

  it('English text has no Chinese left in it (except the label that switches back to Chinese)', () => {
    const chinese = Object.entries(EN).filter(([k, v]) => CJK.test(v) && k !== '切换到中文界面').map(([k]) => k);
    expect(chinese).toEqual([]);
  });

  it('translate fills {0}, {1} … in both languages, and falls back to the Chinese for an unknown key', () => {
    expect(translate('zh', '已保存到 {0}', 'canvas.json')).toBe('已保存到 canvas.json');
    expect(translate('en', '已保存到 {0}', 'canvas.json')).toBe('Saved to canvas.json');
    expect(translate('en', '{0} / {1} 帧', 12, 1035)).toBe('12 / 1035 frames');
    expect(translate('en', '没有这个键')).toBe('没有这个键');
    // one Chinese word, two English ones: the context after @@ is not shown in Chinese
    expect(translate('zh', '缩放@@transition')).toBe('缩放');
    expect(translate('en', '缩放@@transition')).toBe('Zoom');
    expect(translate('en', '缩放')).toBe('Scale');
    // a fragment that English leaves out
    expect(translate('en', '有')).toBe('');
  });
});

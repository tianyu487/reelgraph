import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module of the CLI
import { duplicateKeys } from '../scripts/duplicate-keys.mjs';

describe('keys written twice in one object literal', () => {
  it('are reported with both lines; spreads, other objects and computed keys are not', () => {
    const code = "const a = { objects: {\n  c1: node(),\n  c2: line(),\n  'c1': line(),\n} };\nconst b = { c1: 1, ...x, [k]: 2, [k]: 3 };\n";
    expect(duplicateKeys('v.tsx', 'v.tsx', code)).toEqual(['v.tsx：第 4 行的 c1 在同一个对象里第 2 行已经写过，前面那个会被丢掉：改一个名字']);
  });
});

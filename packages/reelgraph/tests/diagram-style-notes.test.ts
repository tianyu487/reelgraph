/**
 * Suggestions against the habits that let readers pick out generated schematics in blind tests:
 * credits inside the figure, many explanatory phrases, flat text sizes, many dashed group frames.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildFigure, compileDiagram, connector, diagram, group, label, markFaceSourcesSet, node, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { iconAudit, styleNotes } from '../src/core/diagram/audit';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const notes = async (objects: DiagramAsset['objects']) => {
  const asset = diagram({ label: 't', size: { width: 180, height: 90, unit: 'mm' }, objects });
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return styleNotes(s, c.asset);
};
/** Eight nodes in two rows, text `size` pt (the stage names `big` pt when given). */
const nodes = (size: number, big?: number) =>
  Object.fromEntries(
    (Array.from({ length: 8 }, (_, k) => [
      `n${k}`,
      node({ at: [`${12 + (k % 4) * 42} mm`, `${15 + Math.floor(k / 4) * 40} mm`], text: k % 4 === 0 && big ? `Stage ${k}` : `Block ${k}`, width: 30, height: 12, size: k % 4 === 0 && big ? big : size }),
    ]) as [string, DiagramAsset['objects'][string]][]).concat([['c01', connector({ from: 'n0', to: 'n1' })]]),
  );

describe('styleNotes', () => {
  it('a credit or link inside the figure', async () => {
    const out = await notes({ ...nodes(8, 12), c: label({ at: ['5 mm', '85 mm'], text: 'Icon by DBCLS, licensed under CC BY 4.0', size: 6 }) });
    expect(out.some((m) => m.startsWith('c 在图里写了署名'))).toBe(true);
    expect((await notes(nodes(8, 12))).some((m) => m.includes('署名'))).toBe(false);
  });

  it('the size screens are for method schematics only', async () => {
    const asset = diagram({ label: 't', size: { width: 180, height: 90, unit: 'mm' }, objects: Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`l${k}`, label({ at: [`${10 + k * 20} mm`, '40 mm'], text: `F${k}`, size: 5.5 })])) });
    const c = compileDiagram(asset);
    await prepareDiagram(c);
    expect(styleNotes(buildFigure(c), c.asset)).toEqual([]);
  });

  it('text all of one size, and small', async () => {
    const flat = await notes(nodes(5.5));
    expect(flat.some((m) => m.includes('几乎一样大'))).toBe(true);
    expect(flat.some((m) => m.includes('多数文字只有 5.5 pt'))).toBe(true);
    const tiered = await notes(nodes(8, 12));
    expect(tiered.some((m) => m.includes('几乎一样大') || m.includes('多数文字只有'))).toBe(false);
  });

  it('many explanatory phrases; bold titles and node names do not count', async () => {
    const phrases = Object.fromEntries(
      Array.from({ length: 5 }, (_, k) => [`p${k}`, label({ at: [`${10 + k * 34} mm`, '50 mm'], text: `each step is checked here`, size: 6 })]),
    );
    expect((await notes({ ...nodes(8, 12), ...phrases })).some((m) => m.startsWith('说明性的短句有 5 处'))).toBe(true);
    const titles = Object.fromEntries(
      Array.from({ length: 5 }, (_, k) => [`p${k}`, label({ at: [`${10 + k * 34} mm`, '50 mm'], text: `(a) Channel Patch Compressor`, size: 6, weight: 700 })]),
    );
    expect((await notes({ ...nodes(8, 12), ...titles })).some((m) => m.startsWith('说明性'))).toBe(false);
    const four = Object.fromEntries(Object.entries(phrases).slice(0, 4));
    expect((await notes({ ...nodes(8, 12), ...four })).some((m) => m.startsWith('说明性'))).toBe(false);
  });

  it('more than two dashed group frames', async () => {
    const g = (m: string[], dash: boolean) => group({ members: m, dash, padding: 2 });
    const three = await notes({ ...nodes(8, 12), g1: g(['n0'], true), g2: g(['n1'], true), g3: g(['n2'], true) });
    expect(three.some((m) => m.startsWith('虚线分组框有 3 个（g1、g2、g3）'))).toBe(true);
    const two = await notes({ ...nodes(8, 12), g1: g(['n0'], true), g2: g(['n1'], true), g3: g(['n2'], false) });
    expect(two.some((m) => m.startsWith('虚线分组框'))).toBe(false);
  });

  it('icon credits go to the caption', () => {
    const [m] = iconAudit([{ name: 'cat', title: 'Cat', license: 'CC BY 4.0', author: 'A' }], '');
    expect(m).toContain('图注');
    expect(m).not.toContain('{icons:credit}');
  });
});

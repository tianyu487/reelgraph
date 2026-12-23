/**
 * Tools for figures that do not all look alike: serif text (Source Serif 4, TeX formulas by default) and
 * `stages` (tinted bands behind the stages of a pipeline, named at their foot).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildFigure, compileDiagram, connector, diagram, icon, label, look, LOOKS, markFaceSourcesSet, node, prepareDiagram, setFaceSources, stages, type DiagramAsset } from '../src/core/diagram';
import { colourAudit } from '../src/core/diagram/audit';
import { shapeText } from '../src/core/diagram/text';
import { mathOf } from '../src/core/diagram/build';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 120, height: 60, unit: 'mm' } as const;
const build = async (a: Partial<DiagramAsset>) => {
  const c = compileDiagram(diagram({ label: 't', size, objects: {}, ...a } as DiagramAsset));
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  expect(c.errors).toEqual([]);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return s;
};
const errors = (a: Partial<DiagramAsset>) => compileDiagram(diagram({ label: 't', size, objects: {}, ...a } as DiagramAsset)).errors.join('\n');

describe('serif text', () => {
  it('style.family serif sets text in Source Serif 4 and records it so', async () => {
    const objects = { t: label({ at: ['10 mm', '10 mm'], text: 'Attention module', size: 9 }) };
    const sans = await build({ objects });
    const serif = await build({ objects, style: { family: 'serif' } });
    const rec = (s: typeof sans) => s.items.find((i) => i.text)!.text!;
    expect(rec(sans).family).toBe('Noto Sans SC Variable');
    expect(rec(serif).family).toBe('Source Serif 4 Variable');
    // different letters: the widths differ (same text, same size)
    expect(Math.abs(sans.boxes.t.x1 - serif.boxes.t.x1)).toBeGreaterThan(0.3);
    // the recorded advances are the serif font's own
    const w = shapeText('Attention module', { family: 'serif', weight: 400, size: 9 * (25.4 / 72) }).width;
    expect(Math.abs(serif.boxes.t.x1 - serif.boxes.t.x0 - w)).toBeLessThan(0.3);
  });

  it('an object can name the family itself; Chinese falls back to Noto Sans SC', async () => {
    const s = await build({ objects: { t: label({ at: ['10 mm', '10 mm'], text: 'Encoder 编码器', family: 'serif' }) } });
    expect(s.items.find((i) => i.text)!.text!.family).toBe('Source Serif 4 Variable');
  });

  it('formulas in serif figures are TeX unless math says otherwise', () => {
    expect(mathOf({ family: 'serif' })).toBe('tex');
    expect(mathOf({ family: 'serif', math: 'sans' })).toBe('sans');
    expect(mathOf({})).toBe('sans');
  });
});

describe('stages', () => {
  const st = stages({ edges: [0, 40, 75, 120], fills: ['#fdf0d5', '#e3f2e1', '#dde8f6'], texts: ['encoder', 'decoder', ''] });

  it('writes one rectangle per band beneath everything, with the names at the foot', async () => {
    const s = await build({ objects: { n: node({ at: ['20 mm', '30 mm'], text: 'A', width: 14, height: 8 }), st } });
    // the bands are drawn first, whatever the order they were written in
    const first = s.items.slice(0, 3).map((i) => i.id);
    expect(first).toEqual(['st·0', 'st·1', 'st·2']);
    const b = s.boxes['st·1'];
    expect(b.x0).toBeCloseTo(40, 6);
    expect(b.x1).toBeCloseTo(75, 6);
    expect(b.y0).toBeCloseTo(0, 6);
    expect(b.y1).toBeCloseTo(60, 6);
    // names: bold, inside the band at its bottom left; none for ''
    const t = s.boxes['st·t1'];
    expect(t.x0).toBeGreaterThanOrEqual(40);
    expect(t.y1).toBeLessThanOrEqual(60 - 1.5 + 0.05);
    expect(t.y1).toBeGreaterThan(55);
    expect(s.items.find((i) => i.id === 'st·t1' && i.text)!.text!.weight).toBe(700);
    expect(s.boxes['st·t2']).toBeUndefined();
  });

  it('rounded bands (radius in mm)', async () => {
    const s = await build({ objects: { st: stages({ edges: [0, 60, 120], gap: 2, radius: 2, fills: ['#eee', '#ddd'] }) } });
    expect(s.items.find((i) => i.id === 'st·0')!.d).toMatch(/[AC]/i);
  });

  it('rows, extent and gap', async () => {
    const s = await build({ objects: { st: stages({ dir: 'rows', edges: [0, 30, 60], extent: [5, 115], gap: 2, fills: ['#eee', '#ddd'] }) } });
    expect(s.boxes['st·0'].y1).toBeCloseTo(29, 6);
    expect(s.boxes['st·1'].y0).toBeCloseTo(31, 6);
    expect(s.boxes['st·0'].x0).toBeCloseTo(5, 6);
    expect(s.boxes['st·0'].x1).toBeCloseTo(115, 6);
  });

  it("'auto' connectors cross the bands instead of going around", async () => {
    const s = await build({
      objects: {
        st,
        a: node({ at: ['20 mm', '30 mm'], text: 'A', width: 14, height: 8 }),
        b: node({ at: ['100 mm', '30 mm'], text: 'B', width: 14, height: 8 }),
        c: connector({ from: 'a', to: 'b', route: 'auto' }),
      },
    });
    const ys = s.paths.c.flat().map((p) => p[1]);
    for (const y of ys) expect(y).toBeCloseTo(30, 6);
  });

  it('refuses wrong edges, fills and names', () => {
    expect(errors({ objects: { st: stages({ edges: [0, 40, 30], fills: ['red', 'blue'] }) } })).toContain('递增');
    expect(errors({ objects: { st: stages({ edges: [0, 40, 80], fills: ['red'] }) } })).toContain('2 个');
    expect(errors({ objects: { st: stages({ edges: [0, 40, 80], fills: ['red', 'blue'], texts: ['a'] }) } })).toContain('2 个');
    expect(errors({ objects: { st: stages({ edges: [0, 40], fills: ['red'], textAt: 'left' }) } })).toContain("'bottom' 或 'top'");
  });
});

describe('looks and style.defaults', () => {
  it('defaults per type sit under the objects own fields', async () => {
    const s = await build({
      style: { defaults: { node: { fill: '#2f5597', color: '#ffffff', weight: 700 } } },
      objects: { a: node({ at: ['20 mm', '20 mm'], text: 'A', width: 14, height: 8 }), b: node({ at: ['60 mm', '20 mm'], text: 'B', width: 14, height: 8, fill: '#ffffff', color: '#000000' }) },
    });
    const fillOf = (id: string) => s.items.find((i) => i.id === id && !i.text && i.fill)!.fill;
    expect(fillOf('a')).toBe('#2f5597');
    expect(fillOf('b')).toBe('#ffffff');
    expect(s.items.find((i) => i.id === 'a' && i.text)!.text!.weight).toBe(700);
  });

  it('placement cannot be a default', () => {
    expect(errors({ style: { defaults: { node: { at: ['1 mm', '1 mm'] } } }, objects: {} })).toContain('style.defaults.node.at');
  });

  it('every look draws a small pipeline without errors, and they differ', async () => {
    const seen = new Set<string>();
    for (const name of Object.keys(LOOKS)) {
      const L = look(name);
      const s = await build({
        style: L.style,
        objects: {
          a: node({ at: ['20 mm', '20 mm'], text: 'Encoder', width: 22, height: 10, fill: L.palette[0] }),
          b: node({ at: ['70 mm', '20 mm'], text: 'Output $\\hat y$', width: 22, height: 10, fill: L.palette[1] }),
          c: connector({ from: 'a', to: 'b' }),
          // every fill of the palette, with the look's own text colour
          ...Object.fromEntries(L.palette.map((p, k) => [`p${k}`, node({ at: [`${14 + k * 17} mm`, '45 mm'], text: 'Text', fill: p })])),
        },
      });
      seen.add(JSON.stringify(s.items.filter((i) => ['a', 'b', 'c'].includes(i.id)).map((i) => [i.fill, i.stroke, i.width, i.text?.family, i.text?.size])));
      // the looks own palette is readable with its own text colour
      const kinds = { a: 'node', b: 'node', c: 'connector', ...Object.fromEntries(L.palette.map((_, k) => [`p${k}`, 'node'])) };
      expect(colourAudit(s, kinds).filter((m) => m.includes('对比度'))).toEqual([]);
    }
    expect(seen.size).toBe(Object.keys(LOOKS).length);
    expect(() => look('nope')).toThrow('可用');
  });
});

describe('colour audit: text on rounded boxes and formula pieces', () => {
  it('white text on a dark rounded node and on a dark node with an accent is read against the fill', async () => {
    for (const shape of ['round', 'rect'] as const)
      for (const t of ['Output y', 'Output $\\hat y$']) {
        const s = await build({ objects: { d: node({ at: ['30 mm', '15 mm'], text: t, width: 25, height: 10, shape, fill: '#2f5597', color: '#ffffff' }) } });
        expect(colourAudit(s, { d: 'node' })).toEqual([]);
      }
    // and white text on a white node is still found
    const s = await build({ objects: { d: node({ at: ['30 mm', '15 mm'], text: 'Output $\\hat y$', width: 25, height: 10, fill: '#ffffff', color: '#ffffff' }) } });
    expect(colourAudit(s, { d: 'node' }).length).toBeGreaterThan(0);
  });
});

describe('filled built-in icons', () => {
  it('fill paints the closed shapes of a built-in icon; an own icon refuses it', async () => {
    const s = await build({ objects: { r: icon({ icon: 'robot', at: ['20 mm', '20 mm'], width: 12, fill: '#9ec5fe', stroke: '#222222' }) } });
    const body = s.items.find((i) => i.id === 'r' && i.icon)!.body!;
    expect(body).toContain('#9ec5fe');
    expect(body).toContain('#222222');
    const plain = await build({ objects: { r: icon({ icon: 'robot', at: ['20 mm', '20 mm'], width: 12 }) } });
    expect(plain.items.find((i) => i.id === 'r' && i.icon)!.body!).not.toContain('#9ec5fe');
    expect(errors({ objects: { r: icon({ icon: 'robot', at: ['20 mm', '20 mm'], width: 12, fill: 'bleu' }) } })).toContain('不是颜色');
  });
});

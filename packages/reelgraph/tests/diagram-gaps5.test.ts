/**
 * After the fourth blind round: Carlito (Calibri's widths, static weight files), pictures in nodes and stand-ins
 * for pictures still to come, and the builders' bugs (touching boxes joined by a connector, groups over ellipses,
 * literal braces, the arrangement's `at` in messages).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { arrange, buildFigure, compileDiagram, connector, diagram, ellipse, frame, group, icon, image, label, look, LOOKS, markFaceSourcesSet, node, prepareDiagram, setFaceSources, tokens, type DiagramAsset } from '../src/core/diagram';
import { colourAudit, groupOverlaps, styleNotes } from '../src/core/diagram/audit';
import { mathOf } from '../src/core/diagram/build';
import { faceOf, shapeText } from '../src/core/diagram/text';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'images');
const rgb = `data:image/png;base64,${fs.readFileSync(path.join(dir, 'rgb.png')).toString('base64')}`; // 64 × 48

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 120, height: 80, unit: 'mm' } as const;
const compile = (a: Partial<DiagramAsset>) => compileDiagram(diagram({ label: 't', size, objects: {}, ...a } as DiagramAsset));
const build = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  expect(c.errors).toEqual([]);
  return { s: buildFigure(c), c };
};

describe('Carlito', () => {
  it('sets text in Carlito, its 700 file for bold (and 600), its own widths', async () => {
    const { s } = await build({ style: { family: 'carlito' }, objects: { a: label({ at: ['5 mm', '10 mm'], text: 'Encoder', size: 9 }), b: label({ at: ['5 mm', '20 mm'], text: 'Encoder', size: 9, weight: 700 }) } });
    const rec = (id: string) => s.items.find((i) => i.id === id && i.text)!.text!;
    expect(rec('a').family).toBe('Carlito');
    expect(faceOf('carlito', 'E'.codePointAt(0)!, false, 400)!.weight).toBe(400);
    expect(faceOf('carlito', 'E'.codePointAt(0)!, false, 600)!.weight).toBe(700);
    expect(faceOf('carlito', 'E'.codePointAt(0)!, true, 700)!.italic).toBe(true);
    const sz = 9 * (25.4 / 72);
    const w400 = shapeText('Encoder', { family: 'carlito', weight: 400, size: sz }).width;
    const w700 = shapeText('Encoder', { family: 'carlito', weight: 700, size: sz }).width;
    const arimo = shapeText('Encoder', { family: 'sans', weight: 400, size: sz }).width;
    expect(Math.abs(s.boxes.a.x1 - s.boxes.a.x0 - w400)).toBeLessThan(0.3);
    expect(w700).toBeGreaterThan(w400 + 0.05); // a different file, not the regular one
    expect(w400).toBeLessThan(arimo - 0.3); // Calibri is narrower than Arial
    // Chinese still from Noto Sans SC
    expect(faceOf('carlito', '编'.codePointAt(0)!)!.family).toBe('Noto Sans SC Variable');
  });

  it("formulas in Carlito figures are set in Carlito's italic; the office look uses Carlito", async () => {
    expect(mathOf({ family: 'carlito' })).toBe('sans');
    const { s } = await build({ style: { family: 'carlito' }, objects: { a: label({ at: ['5 mm', '10 mm'], text: 'Video $S_L$' }) } });
    const runs = s.items.filter((i) => i.id === 'a' && i.text).map((i) => [i.text!.content, i.text!.family, !!i.text!.italic]);
    expect(runs).toContainEqual(['S', 'Carlito', true]);
    expect(look('office').style.family).toBe('carlito');
  });
});

describe('pictures in nodes', () => {
  it('image fills the box: height from the picture, or cut to the box keeping the middle', async () => {
    const images = { pic: image(rgb) };
    const { s } = await build({ images, objects: { a: node({ at: ['30 mm', '30 mm'], image: 'pic', width: 32 }), b: node({ at: ['80 mm', '30 mm'], image: 'pic', width: 20, height: 20, text: 'input' }) } });
    const imgOf = (id: string) => s.items.find((i) => i.id === id && i.image)!.image!;
    // 64 × 48 at 32 mm wide: 24 mm tall, all of it shown
    expect(imgOf('a').box).toEqual([14, 18, 32, 24]);
    expect(imgOf('a').view).toEqual([0, 0, 64, 48]);
    expect(s.boxes.a.y1 - s.boxes.a.y0).toBeCloseTo(24 + 0.5 * (25.4 / 72), 6);
    // a square box: the middle 48 × 48 pixels
    expect(imgOf('b').view).toEqual([8, 0, 48, 48]);
    expect(imgOf('b').ppi).toBeCloseTo((25.4 * 48) / 20, 9);
    // the outline drawn over the picture, unfilled; the text over both
    const order = s.items.filter((i) => i.id === 'b').map((i) => (i.image ? 'image' : i.text ? 'text' : i.fill === 'none' ? 'outline' : 'other'));
    expect(order).toEqual(['image', 'outline', 'text']);
  });

  it('placeholders: grey with a pictogram, and check says to replace them', async () => {
    const { s, c } = await build({ objects: { a: node({ at: ['30 mm', '30 mm'], placeholder: 'photo', width: 24 }), v: node({ at: ['80 mm', '30 mm'], placeholder: 'video', width: 24, height: 14 }) } });
    expect(s.boxes.a.y1 - s.boxes.a.y0).toBeCloseTo(18 + 0.5 * (25.4 / 72), 6);
    expect(s.items.filter((i) => i.id === 'a' && i.fill === '#adb5bd').length).toBe(2);
    expect(styleNotes(s, c.asset).some((m) => m.startsWith('a、v 还是占位图'))).toBe(true);
  });

  it('refusals', () => {
    const e = (o: Record<string, unknown>) => compile({ images: { pic: image(rgb) }, objects: { a: node({ at: ['30 mm', '30 mm'], ...o } as never) } }).errors.join('\n');
    expect(e({ image: 'pic' })).toContain('要写 width');
    expect(e({ image: 'nope', width: 10 })).toContain('没有名为 nope 的图像');
    expect(e({ image: 'pic', placeholder: 'photo', width: 10 })).toContain('只写一个');
    expect(e({ placeholder: 'film', width: 10 })).toContain("'photo'");
    expect(e({ image: 'pic', width: 10, shape: 'ellipse' })).toContain("shape: 'rect' 或 'round'");
    expect(e({ text: undefined })).toContain('缺少文字');
  });
});

describe('builder bugs', () => {
  it('a connector between boxes that touch or overlap says so (icons: their whole box)', async () => {
    const one = async (y2: number) => {
      const c = compile({ objects: { c1: icon({ icon: 'car', at: ['81 mm', '42 mm'], width: 6.5 }), c2: icon({ icon: 'car', at: ['81 mm', `${y2} mm`], width: 6.5 }), k: connector({ from: 'c1', to: 'c2' }) } });
      await prepareDiagram(c);
      return buildFigure(c).errors.join('\n');
    };
    expect(await one(48.5)).toContain('c1 和 c2 的框首尾相接');
    expect(await one(48.5)).toContain('图标的框');
    expect(await one(46)).toContain('互相重叠');
    expect(await one(50)).toBe('');
  });

  it('a group cutting into an ellipse is reported; one only over its bounding box corner is not', async () => {
    const g = async (pad: number, x: number) => {
      const { s, c } = await build({ objects: { e: ellipse({ center: ['40 mm', '15 mm'], rx: '11 mm', ry: '8 mm' }), a: node({ at: [`${x} mm`, '30 mm'], text: 'A' }), g: group({ members: ['a'], padding: pad }) } });
      return groupOverlaps(s, c.asset);
    };
    expect((await g(14, 60)).join()).toContain('组 g 的框压在 e 上');
    // the group's corner reaches into the ellipse's box but not into the ellipse
    expect(await g(2, 55)).toEqual([]);
  });

  it('braces that are not a placeholder: the message says {{ }}', async () => {
    const c = compile({ objects: { l: label({ at: ['10 mm', '10 mm'], text: 'Score ∈ {0,1}' }) } });
    await prepareDiagram(c);
    expect(buildFigure(c).errors.join()).toContain('写成 {{0,1}}');
    const { s } = await build({ objects: { l: label({ at: ['10 mm', '10 mm'], text: 'Score ∈ {{0,1}}' }) } });
    expect(s.items.find((i) => i.text)!.text!.content).toBe('Score ∈ {0,1}');
  });

  it("an arrangement's `at` is reported as its own, not as the hidden mark", () => {
    const F = { s: frame({ box: [0, 0, 120, 80], x: { range: [0, 120] }, y: { range: [0, 80], reverse: true } }) };
    const errors = compile({ frames: F, objects: { a: node({ text: 'A' }), b: node({ text: 'B' }), in1: arrange({ items: ['a', 'b'], at: [3, 18] as never }) } }).errors.join('\n');
    expect(errors).toContain('objects.in1.at[0]');
    expect(errors).not.toContain('·at');
  });
});

describe('fifth round', () => {
  const errs = async (objects: DiagramAsset['objects'], extra: Partial<DiagramAsset> = {}) => {
    const c = compile({ objects, ...extra });
    if (c.errors.length) return c.errors.join('\n');
    await prepareDiagram(c);
    return buildFigure(c).errors.join('\n');
  };

  it('a fixed-width node whose text comes within 0.4 mm of its outline is refused', async () => {
    const tw = (await build({ objects: { a: node({ at: ['30 mm', '20 mm'], text: 'Graph neural network', size: 8 }) } })).s.texts!.find((t) => t.id === 'a')!;
    const w = tw.box.x1 - tw.box.x0;
    expect(await errs({ a: node({ at: ['30 mm', '20 mm'], text: 'Graph neural network', size: 8, width: w + 0.5 }) })).toContain('看起来像溢出');
    expect(await errs({ a: node({ at: ['30 mm', '20 mm'], text: 'Graph neural network', size: 8, width: w + 1.3 }) })).toBe('');
    // sized to its text (no width): the padding keeps it off the edge already
    expect(await errs({ a: node({ at: ['30 mm', '20 mm'], text: 'Graph neural network', size: 8 }) })).toBe('');
  });

  it('white text on a filled trapezoid is read against the fill; a fan-in draws one head; the ellipsis stays visible', async () => {
    const { s } = await build({ style: look('office').style, objects: { g: node({ at: ['30 mm', '20 mm'], text: 'G', shape: 'trapezoid', fill: '#2f5597', color: '#ffffff', width: 14, height: 12 }) } });
    expect(colourAudit(s, { g: 'node' })).toEqual([]);
    for (const route of ['curve', 'elbow'] as const) {
      const { s: f } = await build({
        objects: {
          t1: node({ at: ['20 mm', '20 mm'], text: 'tools' }), q1: node({ at: ['20 mm', '35 mm'], text: 'state' }), i1: node({ at: ['20 mm', '50 mm'], text: 'prompt' }),
          r1: icon({ icon: 'robot', at: ['60 mm', '35 mm'], width: 8 }), k: connector({ from: ['t1', 'q1', 'i1'], to: 'r1', route }),
        },
      });
      const heads = f.items.filter((i) => i.id === 'k' && i.fill && i.fill !== 'none');
      expect(heads.length).toBe(1);
      // pointing straight in (the middle branch)
      expect(heads[0].d).toBe('M56 35L54.4 35.512L54.4 34.488Z');
    }
    const { s: t } = await build({ objects: { t: tokens({ at: ['10 mm', '10 mm'], count: 6, text: 'x', ellipsis: 3, fill: '#2f5597', color: '#ffffff' }) } });
    expect(t.items.find((i) => i.id === 't' && i.text?.content === '⋯')!.fill).toBe('#333333');
  });

  it("over/under at a height of one's own (level)", async () => {
    const objects = {
      a: node({ at: ['20 mm', '50 mm'], text: 'A' }), b: node({ at: ['90 mm', '50 mm'], text: 'B' }),
      m: node({ at: ['55 mm', '50 mm'], text: 'M' }), top: node({ at: ['55 mm', '20 mm'], text: 'upper row', width: 80 }),
    };
    const { s } = await build({ objects: { ...objects, k: connector({ from: 'a', to: 'b', route: 'over', level: 'm.top + 3 mm' }) } });
    // the run along the top is at the level
    const line = s.items.filter((i) => i.id === 'k' && i.d).map((i) => i.d).join(' ');
    const ys = [...line.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map((m) => Number(m[2]));
    expect(Math.min(...ys)).toBeCloseTo(s.boxes.m.y0 + (0.5 * 25.4) / 72 / 2 - 3, 3); // m's top outline, 3 mm up
    expect(await errs({ ...objects, k: connector({ from: 'a', to: 'b', route: 'over', level: 'm.bottom - 3 mm' }) })).toContain('上边之上');
    expect(await errs({ ...objects, k: connector({ from: 'a', to: 'b', level: 'm.top' }) })).toContain("route: 'over'");
  });

  it('look palettes pass the contrast screen with white text', () => {
    const lum = (h: string) => {
      const c = [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255).map((u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    for (const h of LOOKS.office.palette) expect(1.05 / (lum(h) + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('Source Sans 3', () => {
  it("sets text in Source Sans 3 with its italic; formulas in its italic; the bands and sketch looks use it", async () => {
    const { s } = await build({ style: { family: 'sourcesans' }, objects: { a: label({ at: ['5 mm', '10 mm'], text: 'Encoder <i>x</i> $S_L$', size: 9 }) } });
    const runs = s.items.filter((i) => i.id === 'a' && i.text).map((i) => [i.text!.content, i.text!.family, !!i.text!.italic]);
    expect(runs[0][1]).toBe('Source Sans 3 Variable');
    expect(runs).toContainEqual(['S', 'Source Sans 3 Variable', true]);
    const sz = 9 * (25.4 / 72);
    const w = shapeText('Encoder', { family: 'sourcesans', weight: 400, size: sz }).width;
    expect(Math.abs(w - shapeText('Encoder', { family: 'sans', weight: 400, size: sz }).width)).toBeGreaterThan(0.2);
    expect(faceOf('sourcesans', '编'.codePointAt(0)!)!.family).toBe('Noto Sans SC Variable');
    expect(look('bands').style.family).toBe('sourcesans');
    expect(look('sketch').style.family).toBe('sourcesans');
  });
});

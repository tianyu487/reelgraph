/**
 * After the fourth blind round: Carlito (Calibri's widths, static weight files), pictures in nodes and stand-ins
 * for pictures still to come, and the builders' bugs (touching boxes joined by a connector, groups over ellipses,
 * literal braces, the arrangement's `at` in messages).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { arrange, buildFigure, compileDiagram, connector, diagram, ellipse, frame, group, icon, image, label, look, markFaceSourcesSet, node, prepareDiagram, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { groupOverlaps, styleNotes } from '../src/core/diagram/audit';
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

  it('formulas in Carlito figures are TeX; the office look uses Carlito', () => {
    expect(mathOf({ family: 'carlito' })).toBe('tex');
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

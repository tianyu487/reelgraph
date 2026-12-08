/**
 * Raster images in diagrams: decoding (values against tests/images/make.py), placing a part of an image
 * in a frame, channel colouring, scale bars and zoom insets, measured against values computed here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { decode as decodePng } from 'fast-png';
import {
  buildFigure,
  compileDiagram,
  decodeImage,
  diagram,
  image,
  imageFrame,
  label,
  markFaceSourcesSet,
  picture,
  prepareDiagram,
  scaleBar,
  sceneToSvg,
  setFaceSources,
  zoom,
  type DiagramAsset,
} from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import type { ImageItem } from '../src/core/diagram/build';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'images');
const uri = (file: string) => {
  const mime = file.endsWith('.png') ? 'image/png' : file.endsWith('.jpg') ? 'image/jpeg' : 'image/tiff';
  return `data:${mime};base64,${fs.readFileSync(path.join(dir, file)).toString('base64')}`;
};

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function build(asset: Partial<DiagramAsset> & Pick<DiagramAsset, 'objects'>) {
  const c = compileDiagram(diagram({ label: 't', size: { width: 80, height: 60, unit: 'mm' }, ...asset }));
  if (c.errors.length) return { errors: c.errors, scene: null };
  await prepareDiagram(c);
  return { errors: [] as string[], scene: buildFigure(c) };
}
const imageItems = (scene: { items: { id: string; image?: ImageItem }[] }) => scene.items.filter((i) => i.image).map((i) => i.image!);
const pixelsOf = (href: string) => decodePng(Uint8Array.from(Buffer.from(href.split(',')[1], 'base64')));

describe('decoding', () => {
  it('16-bit TIFF: every value as stored, both byte orders, and the ImageJ calibration', () => {
    for (const f of ['gray16.tif', 'gray16-be.tif']) {
      const d = decodeImage(uri(f));
      expect([d.width, d.height, d.samples, d.bits]).toEqual([64, 48, 1, 16]);
      for (const [x, y] of [[0, 0], [63, 47], [17, 5], [40, 30]]) expect(d.data[y * 64 + x]).toBe(100 * x + y);
    }
    expect(decodeImage(uri('gray16.tif')).filePixelSize).toEqual({ x: 0.5e-6, y: 0.5e-6 });
    expect(decodeImage(uri('gray16-be.tif')).filePixelSize).toBeUndefined();
  });

  it('float TIFF, 8-bit RGB and 16-bit gray PNG, JPEG', () => {
    const f = decodeImage(uri('float32.tif'));
    expect(f.bits).toBe(32);
    expect(f.data[5 * 64 + 37]).toBeCloseTo(3.7, 6);
    const p = decodeImage(uri('rgb.png'));
    expect([p.samples, p.bits]).toEqual([3, 8]);
    expect(Array.from(p.data.slice((7 * 64 + 9) * 3, (7 * 64 + 9) * 3 + 3))).toEqual([36, 35, 200]);
    const g = decodeImage(uri('gray16.png'));
    expect([g.samples, g.bits, g.data[10 * 64 + 21]]).toEqual([1, 16, 21000]);
    const j = decodeImage(uri('rgb.jpg'));
    expect([j.width, j.height, j.samples]).toEqual([64, 48, 3]);
  });

  it('asks for a data URI and names unknown formats', () => {
    expect(() => decodeImage('/assets/cells.tif')).toThrow(/\?inline/);
    expect(() => decodeImage(`data:image/gif;base64,${btoa('GIF89a....')}`)).toThrow(/PNG、JPEG、TIFF/);
  });
});

describe('pictures', () => {
  const cells = image(uri('gray16.tif'), { pixelSize: '0.5 um' });

  it('imageFrame keeps the proportions; the whole image fills the box pixel for pixel', async () => {
    const fr = imageFrame(cells, { at: [10, 10], width: 32 });
    expect(fr).toEqual({ box: [10, 10, 32, 24], x: { range: ['0 um', '32 um'] }, y: { range: ['0 um', '24 um'], reverse: true } });
    const { scene, errors } = await build({ images: { cells }, frames: { im: fr }, objects: { pic: picture({ frame: 'im', image: 'cells', range: [0, 6347] }) } });
    expect(errors).toEqual([]);
    const [im] = imageItems(scene!);
    expect(im.box).toEqual([10, 10, 32, 24]);
    expect(im.view).toEqual([0, 0, 64, 48]);
    expect(im.at).toEqual([0, 0, 64, 48]);
    expect(im.ppi).toBeCloseTo(64 / (32 / 25.4), 9);
    // linear display range: stored v → round(255 v / 6347)
    const png = pixelsOf(im.href);
    expect([png.width, png.height, png.channels]).toEqual([64, 48, 3]);
    for (const [x, y] of [[0, 0], [63, 47], [20, 7]]) {
      const v = Math.round((255 * (100 * x + y)) / 6347);
      expect(Array.from(png.data.slice((y * 64 + x) * 3, (y * 64 + x) * 3 + 3))).toEqual([v, v, v]);
    }
  });

  it('a region that does not fall on pixel edges: the covering pixels, clipped to the exact region', async () => {
    const fr = imageFrame(cells, { at: [5, 5], width: 40, region: ['3.25 um', '2 um', '13.25 um', '9.5 um'] });
    // 10 µm × 7.5 µm at 40 mm wide → 30 mm high
    expect(fr.box.slice(0, 3)).toEqual([5, 5, 40]);
    expect(fr.box[3]).toBeCloseTo(30, 12);
    const { scene } = await build({ images: { cells }, frames: { z: fr }, objects: { pic: picture({ frame: 'z', image: 'cells' }) } });
    const [im] = imageItems(scene!);
    expect(im.view).toEqual([6.5, 4, 20, 15]);
    expect(im.at).toEqual([6, 4, 21, 15]);
    // the window starts at pixel (6, 4): its first pixel is that value (full 16-bit scale)
    const png = pixelsOf(im.href);
    expect(png.data[0]).toBe(Math.round((255 * (600 + 4)) / 65535));
    const svg = sceneToSvg(scene!);
    expect(svg).toContain('<svg x="5" y="5" width="40" height="30" viewBox="6.5 4 20 15" preserveAspectRatio="none" overflow="hidden">');
    expect(svg).toContain('<image x="6" y="4" width="21" height="15" preserveAspectRatio="none" href="data:image/png;base64,');
  });

  it('channels are coloured linearly and added', async () => {
    const second = image(uri('second16.tif'), { pixelSize: '0.5 um' });
    const { scene, errors } = await build({
      images: { cells, second },
      frames: { im: imageFrame(cells, { at: [0, 0], width: 32 }) },
      objects: {
        pic: picture({
          frame: 'im',
          channels: [
            { image: 'cells', color: 'green', range: [347, 6347] },
            { image: 'second', color: 'magenta', range: [0, 2000] },
          ],
        }),
      },
    });
    expect(errors).toEqual([]);
    const png = pixelsOf(imageItems(scene!)[0].href);
    const at = (x: number, y: number) => Array.from(png.data.slice((y * 64 + x) * 3, (y * 64 + x) * 3 + 3));
    const t = (v: number, lo: number, hi: number) => Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    for (const [x, y] of [[0, 0], [30, 20], [63, 47], [10, 45]]) {
      const g = t(100 * x + y, 347, 6347);
      const m = t(50 * y, 0, 2000);
      expect(at(x, y)).toEqual([Math.round(m * 255), Math.round(Math.min(1, g) * 255), Math.round(m * 255)]);
    }
  });

  it('refuses what would misrepresent the image', async () => {
    const stretched = await build({
      images: { cells },
      frames: { im: { box: [0, 0, 32, 30], x: { range: ['0 um', '32 um'] }, y: { range: ['0 um', '24 um'], reverse: true } } },
      objects: { pic: picture({ frame: 'im', image: 'cells' }) },
    });
    expect(stretched.errors.join('\n')).toMatch(/图像会被拉伸.*高应为 24 mm/);
    const up = await build({
      images: { cells },
      frames: { im: { box: [0, 0, 32, 24], x: { range: ['0 um', '32 um'] }, y: { range: ['0 um', '24 um'] } } },
      objects: { pic: picture({ frame: 'im', image: 'cells' }) },
    });
    expect(up.errors.join('\n')).toMatch(/y 要向下/);
    const outside = await build({
      images: { cells },
      frames: { im: imageFrame(cells, { at: [0, 0], width: 30, region: ['20 um', '0 um', '40 um', '10 um'] }) },
      objects: { pic: picture({ frame: 'im', image: 'cells' }) },
    });
    expect(outside.errors.join('\n')).toMatch(/超出了图像：图像是 64 × 48 像素，即 32 × 24 µm/);
    // the file says 0.5 µm per pixel
    const wrong = await build({ images: { cells: image(uri('gray16.tif'), { pixelSize: '0.55 um' }) }, frames: { im: imageFrame(cells, { at: [0, 0], width: 30 }) }, objects: { pic: picture({ frame: 'im', image: 'cells' }) } });
    expect(wrong.errors.join('\n')).toMatch(/文件里记录的像素尺寸是 0\.5 µm，与这里写的 0\.55 µm 不一致/);
    const float = await build({ images: { f: image(uri('float32.tif')) }, frames: { im: imageFrame(image(uri('float32.tif')), { at: [0, 0], width: 32 }) }, objects: { pic: picture({ frame: 'im', image: 'f' }) } });
    expect(float.errors.join('\n')).toMatch(/浮点图像要写显示范围/);
  });

  it('without pixelSize the frame counts pixels', async () => {
    const photo = image(uri('rgb.png'));
    const fr = imageFrame(photo, { at: [0, 0], height: 24 });
    expect(fr).toEqual({ box: [0, 0, 32, 24], x: { range: [0, 64] }, y: { range: [0, 48], reverse: true } });
    const { scene } = await build({ images: { photo }, frames: { im: fr }, objects: { pic: picture({ frame: 'im', image: 'photo' }), mark: label({ frame: 'im', at: [9, 7], text: 'x' }) } });
    // pixel (9, 7) → 4.5 mm, 3.5 mm on the page: the label's anchor
    expect(scene!.anchors['mark.center'][0]).toBeGreaterThan(4);
    const png = pixelsOf(imageItems(scene!)[0].href);
    expect(Array.from(png.data.slice((7 * 64 + 9) * 3, (7 * 64 + 9) * 3 + 3))).toEqual([36, 35, 200]);
  });
});

describe('scale bars and zoom insets', () => {
  const cells = image(uri('gray16.tif'), { pixelSize: '0.5 um' });

  it('a scale bar is exactly its length on the page, labelled as written', async () => {
    // 32 µm across 32 mm: 1 µm = 1 mm
    const { scene, errors } = await build({
      images: { cells },
      frames: { im: imageFrame(cells, { at: [10, 10], width: 32 }) },
      objects: { pic: picture({ frame: 'im', image: 'cells' }), bar: scaleBar({ frame: 'im', length: '10 µm' }), bar2: scaleBar({ frame: 'im', length: '5 um', corner: 'top-left', text: '' }) },
    });
    expect(errors).toEqual([]);
    const a = scene!.anchors;
    expect(a['bar.right'][0] - a['bar.left'][0]).toBeCloseTo(10, 12);
    // bottom right, 2 mm in: right end at 42 − 2, bottom of the 2 pt bar at 34 − 2
    expect(a['bar.right'][0]).toBeCloseTo(40, 12);
    expect(a['bar.center'][1]).toBeCloseTo(32 - 0.35278 * 2 * 0.5, 4);
    expect(a['bar2.left'][0]).toBeCloseTo(12, 12);
    expect(a['bar2.right'][0] - a['bar2.left'][0]).toBeCloseTo(5, 12);
    expect((scene!.texts ?? []).map((t) => t.content)).toEqual(['10 µm']);
    const tooLong = await build({ images: { cells }, frames: { im: imageFrame(cells, { at: [0, 0], width: 32 }) }, objects: { bar: scaleBar({ frame: 'im', length: '30 um' }) } });
    expect(tooLong.scene!.errors.join('\n')).toMatch(/放不进 32 mm 宽的图像/);
  });

  it('a zoom outlines the inset region and joins it to the inset without crossing either', async () => {
    const { scene, errors } = await build({
      images: { cells },
      frames: {
        whole: imageFrame(cells, { at: [5, 10], width: 32 }),
        detail: imageFrame(cells, { at: [45, 10], width: 24, region: ['8 um', '4 um', '16 um', '10 um'] }),
      },
      objects: {
        a: picture({ frame: 'whole', image: 'cells' }),
        b: picture({ frame: 'detail', image: 'cells' }),
        z: zoom({ frame: 'whole', to: 'detail' }),
      },
    });
    expect(errors).toEqual([]);
    expect(scene!.anchors['z.region']).toEqual([5 + 12, 10 + 7]);
    const lines = scene!.items.filter((i) => i.id === 'z').map((i) => i.d!);
    // the outline (8–16 µm × 4–10 µm → 13–21 mm × 14–20 mm), then lines from its right side (facing the inset) to the inset's left corners
    expect(lines[0]).toBe('M13 14L21 14L21 20L13 20Z');
    expect(lines.slice(1)).toEqual(['M21 14L45 10', 'M21 20L45 28']);
  });
});

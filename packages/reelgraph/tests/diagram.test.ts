/**
 * Parametric diagrams (phase 2). The precision tests measure the drawn output
 * against values computed independently here, not against the engine itself.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  attached,
  axes,
  buildScene,
  compileDiagram,
  csv,
  CURVE_TOLERANCE,
  DataError,
  diagram,
  frame,
  holds,
  inside,
  label,
  line,
  markFaceSourcesSet,
  maxDeviation,
  noOverlap,
  param,
  plot,
  points,
  prepareDiagram,
  rect,
  sampleCurve,
  sceneToSvg,
  setFaceSources,
  spring,
  type DiagramAsset,
  type Scene,
} from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { checkPreset, PRESETS } from '../src/core/diagram/presets';
import { staticSubset } from '../src/server/static-font';
import { damped } from '../../../examples/figures/damped';
import { incline } from '../../../examples/figures/incline';
import { oscillator } from '../../../examples/figures/spring';

const here = path.dirname(fileURLToPath(import.meta.url));

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function scene(asset: DiagramAsset, t?: number, overrides?: Record<string, number>): Promise<Scene> {
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return buildScene(c, t, overrides);
}

function compileErrors(asset: DiagramAsset) {
  return compileDiagram(asset).errors.join('\n');
}

/** Path data → pieces of points (M/L only, as curves and data lines are written). */
function pieces(d: string): [number, number][][] {
  const out: [number, number][][] = [];
  for (const m of d.matchAll(/([ML])(-?[\d.]+) (-?[\d.]+)/g)) {
    const p: [number, number] = [Number(m[2]), Number(m[3])];
    if (m[1] === 'M') out.push([p]);
    else out[out.length - 1].push(p);
  }
  return out;
}

const base = (objects: DiagramAsset['objects'], extra: Partial<DiagramAsset> = {}): DiagramAsset =>
  diagram({ label: 't', size: { width: 100, height: 60, unit: 'mm' }, objects, ...extra });

describe('compile errors', () => {
  it('rejects a bare number where a length is needed, saying which unit', () => {
    const e = compileErrors(base({ r: rect({ center: [50, '30 mm'], size: ['10 mm', '10 mm'] }) }));
    expect(e).toMatch(/objects\.r\.center/);
    expect(e).toMatch(/mm/);
  });

  it('accepts 0 without a unit', () => {
    expect(compileErrors(base({ r: line({ from: [0, 0], to: ['10 mm', '10 mm'] }) }))).toBe('');
  });

  it('reports a dimension mismatch in a plotted function with its location', () => {
    const e = compileErrors(
      base(
        {
          ax: axes({ frame: 'p', x: { range: [0, '2 s'], ticks: '1 s', unit: 's' }, y: { range: [0, '2 m'], ticks: '1 m', unit: 'm' } }),
          f: plot({ frame: 'p', fn: 'u * 1 s', var: 'u', range: [0, '2 s'] }),
        },
        { frames: { p: frame({ origin: [10, 50], scale: { x: '1 s = 40 mm', y: '1 m = 20 mm' }, yUp: true }) } },
      ),
    );
    expect(e).toMatch(/objects\.f\.fn/);
  });

  it('finds anchor cycles and unknown anchors', () => {
    const cyc = compileErrors(base({ a: line({ from: 'b.end', to: ['1 mm', 0] }), b: line({ from: 'a.end', to: ['1 mm', 0] }) }));
    expect(cyc).toMatch(/循环|cycle/);
    const unknown = compileErrors(base({ a: line({ from: 'nothing.end', to: ['1 mm', 0] }) }));
    expect(unknown).toMatch(/nothing/);
  });

  it('rejects an unknown preset and unknown object type', () => {
    const e = compileErrors(base({ x: { type: 'blob' } as never }));
    expect(e).toMatch(/blob/);
    expect(checkPreset('nature-tiny', { width: 89, height: 50, items: [], anchors: {}, boxes: {}, checks: [], errors: [], textSizes: [], paths: {} }, 'font')[0]).toMatch(
      /nature-single/,
    );
  });
});

describe('geometry', () => {
  it('attaches the spring exactly to the block at every time', async () => {
    for (const t of [0, 0.13, 0.4, 0.77]) {
      const s = await scene(oscillator, t);
      const [ex, ey] = s.anchors['spring.end'];
      const [bx, by] = s.anchors['block.left'];
      expect(Math.hypot(ex - bx, ey - by)).toBe(0);
      expect(s.checks.every((c) => c.ok)).toBe(true);
    }
  });

  it('puts the block where x(t) says, to 0.1 µm', async () => {
    // independent computation: lab frame origin [12, 33] mm, 1 cm = 7 mm, y up
    const m = 0.5, k = 20, A = 0.03, L0 = 0.06;
    for (const t of [0, 0.21, 0.5]) {
      const x = A * Math.cos(Math.sqrt(k / m) * t);
      const s = await scene(oscillator, t);
      const [cx, cy] = s.anchors['block.center'];
      expect(Math.abs(cx - (12 + (L0 + x + 0.01) * 700))).toBeLessThan(1e-7);
      expect(Math.abs(cy - (33 - 0.01 * 700))).toBeLessThan(1e-7);
    }
  });

  it('draws forces to scale (1 N = 1 mm) in their true directions', async () => {
    const s = await scene(incline);
    const m = 2, g = 9.80665, th = Math.PI / 6, mu = 0.25;
    const W = m * g, N = W * Math.cos(th), f = mu * N;
    const want: Record<string, [number, number]> = {
      // page: x right, y down (the frame is y up)
      gravity: [0, W],
      normal: [-N * Math.sin(th), -N * Math.cos(th)],
      friction: [f * Math.cos(th), -f * Math.sin(th)],
    };
    for (const [id, [dx, dy]] of Object.entries(want)) {
      const [x0, y0] = s.anchors[`${id}.start`];
      const [x1, y1] = s.anchors[`${id}.end`];
      expect(Math.abs(x1 - x0 - dx)).toBeLessThan(1e-9);
      expect(Math.abs(y1 - y0 - dy)).toBeLessThan(1e-9);
    }
    expect(s.checks.every((c) => c.ok)).toBe(true);
  });
});

describe('curves', () => {
  it('stays within 0.01 mm of the true damped curve (measured on the written path)', async () => {
    const s = await scene(damped);
    const item = s.items.find((i) => i.id === 'model')!;
    const drawn = pieces(item.d!);
    // independent: plot box [16, 14, 98.4, 44] mm over t 0–4.1 s and x −3–3 cm:
    // t = 0, x = 0 at (16, 36) mm, 1 s = 24 mm, 1 cm = 44/6 mm, y up
    const A = 0.025, g = 0.45, w = (2 * Math.PI) / 1.6;
    const f = (u: number) => [16 + u * 24, 36 - A * Math.exp(-g * u) * Math.cos(w * u) * 100 * (44 / 6)] as const;
    const dev = maxDeviation(f, 0, 4, drawn, 40000);
    expect(dev).toBeLessThanOrEqual(CURVE_TOLERANCE);
    // and not wastefully dense: fewer than 2000 points for 96 mm of curve
    expect(drawn.flat().length).toBeLessThan(2000);
  });

  it('meets the tolerance on hard curves and breaks at poles', () => {
    const tan = (u: number) => [u * 10, -Math.tan(u) * 10] as const;
    const parts = sampleCurve((u) => (Math.abs(Math.tan(u)) > 50 ? null : tan(u)), -3, 3, CURVE_TOLERANCE);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    for (const fn of [(u: number) => [u * 30, Math.sin(1 / Math.max(u, 0.05)) * 10] as const, (u: number) => [u * 50, Math.exp(u) * 5] as const]) {
      const ps = sampleCurve(fn, 0.05, 1, CURVE_TOLERANCE);
      expect(maxDeviation(fn, 0.05, 1, ps, 40000)).toBeLessThanOrEqual(CURVE_TOLERANCE);
    }
  });
});

describe('CSV data', () => {
  it('places every measured point exactly at its value (round trip through the page)', async () => {
    const text = fs.readFileSync(path.join(here, '../../../examples/figures/data/damped.csv'), 'utf8');
    const rows = text
      .split('\n')
      .filter((l) => /^-?\d/.test(l))
      .map((l) => l.split(',').map(Number));
    const s = await scene(damped);
    const item = s.items.find((i) => i.id === 'measured')!;
    // circle markers: M(x−R) y A … ; centre = (first x + R, y)
    const R = (3.5 * (25.4 / 72)) / 2;
    const centres = [...item.d!.matchAll(/M(-?[\d.]+) (-?[\d.]+)A/g)].map((m) => [Number(m[1]) + R, Number(m[2])]);
    expect(centres.length).toBe(rows.length);
    centres.forEach(([px, py], i) => {
      const t = (px - 16) / 24; // s
      const xcm = (36 - py) / (44 / 6); // cm
      // 4 decimals in mm → 0.1 µm → 4e-6 s and 1.4e-5 cm at these scales
      expect(Math.abs(t - rows[i][0])).toBeLessThan(1e-5);
      expect(Math.abs(xcm - rows[i][1])).toBeLessThan(2e-5);
    });
  });

  it('parses strictly and says where a value is wrong', () => {
    const ok = csv('t,x\n0,1.5\n1e-1,-2\n', { columns: { t: 's', x: 'mm' } });
    expect(ok.columns.x.values).toEqual([1.5, -2]);
    expect(() => csv('t,x\n0,1.5\n1,abc\n', { columns: { t: 's', x: 'mm' } })).toThrow(DataError);
    // the row number is the file's line number, comment lines included
    expect(() => csv('# note\nt,x\n0,1.5\n1,abc\n', { columns: { t: 's', x: 'mm' } })).toThrow(/第 4 行 "x" 列不是数字："abc"/);
    expect(() => csv('t,x\n0,1\n', { columns: { t: 's', x: 'mm' } })).not.toThrow();
    expect(() => csv('t,t\n0,1\n', { columns: { t: 's' } })).toThrow(/两次/);
    expect(() => csv('t,x\n0,"1\n', { columns: { t: 's', x: 'mm' } })).toThrow(/引号/);
    expect(() => csv('t,x\n0,1,2\n', { columns: { t: 's', x: 'mm' } })).toThrow(/第 2 行有 3 个值/);
    expect(() => csv('t,x\n0\n', { columns: { t: 's', x: 'mm' } })).toThrow(/第 2 行有 1 个值/);
    expect(() => csv('t,x\n0,1\n', { columns: { t: 's', y: 'mm' } })).toThrow(/y/);
    expect(() => csv('t,x\n0,0x10\n', { columns: { t: 's', x: 'mm' } })).toThrow(DataError);
  });
});

describe('checks', () => {
  const two = (bx: string) =>
    base(
      {
        a: rect({ center: ['20 mm', '20 mm'], size: ['10 mm', '10 mm'] }),
        b: rect({ center: [bx, '20 mm'], size: ['10 mm', '10 mm'] }),
        s: spring({ from: ['0 mm', '20 mm'], to: ['14 mm', '20 mm'], coils: 4, diameter: '4 mm' }),
      },
      {
        params: { g: param(1, 'm', { min: 0, max: 3 }) },
        checks: [noOverlap(['a', 'b']), inside(['b']), attached('s.end', 'a.left'), holds('g < 2 m', 'g 太大')],
      },
    );

  it('passes when the drawing is right', async () => {
    const s = await scene(two('40 mm'));
    expect(s.checks.filter((c) => c.index >= 0).map((c) => c.ok)).toEqual([true, true, false, true]);
    expect(s.checks[2].message).toMatch(/1(\.0+)? ?mm|mm/);
  });

  it('fails overlap, outside, and a broken condition with a message', async () => {
    const s = await scene(two('25 mm'), 0, { g: 2.5 });
    expect(s.checks[0].ok).toBe(false);
    const out = await scene(two('99 mm'));
    expect(out.checks[1].ok).toBe(false);
    expect(s.checks[3]).toMatchObject({ ok: false });
    expect(s.checks[3].message).toMatch(/g 太大/);
  });
});

describe('SVG output', () => {
  it('has no <text> when text is outlined, and is identical on every run', async () => {
    for (const asset of [oscillator, damped, incline]) {
      const a = sceneToSvg(await scene(asset), { text: 'outline' });
      const b = sceneToSvg(await scene(asset), { text: 'outline' });
      expect(a).not.toMatch(/<text/);
      expect(a).toBe(b);
      expect(a).toMatch(new RegExp(`width="${asset.size.width}mm" height="${asset.size.height}mm"`));
    }
  });

  it('keeps text as text in font mode, one x per character, no whitespace characters', async () => {
    const svg = sceneToSvg(await scene(oscillator), { text: 'font', fontName: (f, w) => `F ${w}` });
    const texts = [...svg.matchAll(/<text[^>]*x="([^"]*)"[^>]*>([^<]*)<\/text>/g)];
    expect(texts.length).toBeGreaterThan(0);
    for (const [, xs, content] of texts) {
      expect(content).not.toMatch(/\s/);
      expect(xs.trim().split(/\s+/).length).toBe([...content].length);
    }
    expect(svg).toMatch(/周期/);
  });

  it('writes the template value with the right rounding and units', async () => {
    const s = await scene(oscillator);
    const period = s.items.filter((i) => i.id === 'period' && i.text).map((i) => i.text!.content).join('');
    // T = 2π√(0.5/20) = 0.99345… s
    expect(period).toMatch(/0\.99 s/);
  });
});

describe('journal presets', () => {
  it('has the sourced widths', () => {
    expect(PRESETS['nature-single'].width).toBe(89);
    expect(PRESETS['nature-double'].width).toBe(183);
    expect(PRESETS['science-2'].width).toEqual([183, 183.5]);
    expect(PRESETS['science-legacy-2'].width).toBe(121);
    expect(PRESETS['cell-double'].width).toBe(174);
    expect(PRESETS['elsevier-double'].width).toBe(190);
    expect(PRESETS['ieee-single'].width).toBe(88.9);
    for (const p of Object.values(PRESETS)) expect(p.sources.length).toBeGreaterThan(0);
  });

  it('reports width, text size and outlined text', async () => {
    const s = await scene(oscillator);
    const msgs = checkPreset('nature-single', s, 'outline');
    expect(msgs.some((m) => /89/.test(m))).toBe(true);
    expect(msgs.some((m) => /7 pt/.test(m) || /pt/.test(m))).toBe(true);
    expect(msgs.some((m) => /轮廓/.test(m))).toBe(true);
    const small = await scene(base({ l: label({ at: ['10 mm', '10 mm'], text: 'ok', size: 6 }) }, { size: { width: 89, height: 40, unit: 'mm' } }));
    expect(checkPreset('nature-single', small, 'font')).toEqual([]);
    expect(checkPreset('ieee-single', small, 'font').join()).toMatch(/9 pt/);
  });
});

describe('static font for PDF', () => {
  it('is a static TrueType with the requested characters at the requested weight', async () => {
    const fontkit = (await import('fontkit')) as unknown as { create(b: Uint8Array): any };
    const src = nodeFaceSources(import.meta.url).find((f) => f.family.startsWith('Noto') && f.ranges.some(([a, b]) => a <= 0x5468 && 0x5468 <= b))!;
    const variable = fontkit.create(new Uint8Array(await src.load()));
    const chars = [...'周的一'].filter((ch) => variable.glyphForCodePoint(ch.codePointAt(0)!).id > 0);
    expect(chars.length).toBeGreaterThan(0);
    for (const weight of [400, 700]) {
      const ttf = staticSubset(variable, weight, chars, `Test ${weight}`);
      const f = fontkit.create(ttf);
      expect(Object.keys(f.variationAxes ?? {})).toEqual([]);
      expect(f['OS/2'].usWeightClass).toBe(weight);
      expect(f.familyName).toBe(`Test ${weight}`);
      for (const ch of chars) {
        const g = f.glyphForCodePoint(ch.codePointAt(0)!);
        expect(g.id).toBeGreaterThan(0);
        // same outline as the variable instance at this weight
        const ref = variable.getVariation({ wght: weight }).glyphForCodePoint(ch.codePointAt(0)!);
        expect(Math.abs(g.advanceWidth - ref.advanceWidth)).toBeLessThanOrEqual(1);
        expect(g.path.toSVG()).toBe(ref.path.toSVG());
      }
      // checksums: whole file sums to 0xB1B0AFBA
      let sum = 0;
      const view = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
      for (let i = 0; i + 4 <= ttf.length; i += 4) sum = (sum + view.getUint32(i)) >>> 0;
      expect(sum).toBe(0xb1b0afba);
    }
  });
});

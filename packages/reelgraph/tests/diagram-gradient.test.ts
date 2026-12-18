/**
 * Linear gradient paint for schematic objects (gradient.ts, G41) and its SVG (svg.ts): the spec check
 * (Chinese errors), object boxes, the exact inverse of item transforms, content-addressed ids, and the
 * <linearGradient> written with the page coordinates as they are.
 */
import { describe, expect, it } from 'vitest';
import type { Item, Scene } from '../src/core/diagram/build';
import {
  boxOfLine,
  boxOfPoints,
  boxOfRect,
  checkGradientFill,
  gradientColours,
  gradientDefs,
  gradientPaint,
  gradientRefused,
  inverseTransform,
  objectPoint,
  stopColour,
  type SceneGradient,
} from '../src/core/diagram/gradient';
import { sceneToSvg } from '../src/core/diagram/svg';

const PALETTE = { blue: '#0072B2', red: '#D55E00', black: '#000000' };
const msgs = (c: ReturnType<typeof checkGradientFill>) => c.errors.map(([p, m]) => `${p}: ${m}`);

describe('checkGradientFill', () => {
  it('a plain list spreads the stops evenly; palette names and #rgb become #rrggbb', () => {
    const c = checkGradientFill({ gradient: ['blue', '#f80', 'red'], from: [0, 0], to: [1, 0] }, 'objects.a.fill', PALETTE);
    expect(c.errors).toEqual([]);
    expect(c.space).toBe('frame');
    expect(c.stops).toEqual([
      { offset: 0, color: '#0072b2' },
      { offset: 0.5, color: '#ff8800' },
      { offset: 1, color: '#d55e00' },
    ]);
  });
  it('placed stops keep their positions; equal positions make a hard edge', () => {
    const c = checkGradientFill({ gradient: [{ at: 0.2, color: 'blue' }, { at: 0.5, color: 'black' }, { at: 0.5, color: 'red' }], space: 'object' }, 'f', PALETTE);
    expect(c.errors).toEqual([]);
    expect(c.stops!.map((s) => s.offset)).toEqual([0.2, 0.5, 0.5]);
    // object space: default ends, left middle to right middle
    expect(c.from).toEqual([0, 0.5]);
    expect(c.to).toEqual([1, 0.5]);
  });
  it('fewer than two stops', () => {
    expect(msgs(checkGradientFill({ gradient: ['blue'], space: 'object' }, 'f', PALETTE))).toEqual(['f.gradient: 渐变至少要两个颜色，现在 1 个']);
    expect(msgs(checkGradientFill({ gradient: 'blue', space: 'object' }, 'f', PALETTE))[0]).toMatch(/^f.gradient: gradient 是颜色列表/);
  });
  it('stops out of range or out of order', () => {
    const c = checkGradientFill({ gradient: [{ at: 0.6, color: 'blue' }, { at: 0.4, color: 'red' }, { at: 1.2, color: 'red' }], space: 'object' }, 'f', PALETTE);
    expect(msgs(c)).toEqual(['f.gradient[1].at: at 要从小到大排列：0.4 小于前一个的 0.6', 'f.gradient[2].at: at 是颜色在 from → to 上的位置，要在 0 到 1 之间，现在是 1.2']);
    expect(c.stops).toBeUndefined();
  });
  it('mixed forms and bad colours', () => {
    expect(msgs(checkGradientFill({ gradient: ['blue', { at: 1, color: 'red' }], space: 'object' }, 'f', PALETTE))).toEqual(['f.gradient: gradient 要么全写颜色（等距），要么全写 { at, color }，不能混用']);
    for (const bad of ['navy', 'rgba(0,0,0,0.5)', '#00000080', 'none', 'url(#x)', '#12'])
      expect(msgs(checkGradientFill({ gradient: ['blue', bad], space: 'object' }, 'f', PALETTE)), bad).toEqual([
        `f.gradient[1]: 颜色 ${JSON.stringify(bad)} 不认识：写 #rrggbb、#rgb 或调色板名（blue、red、black）；渐变只用不透明的颜色，透明度写对象的 opacity`,
      ]);
    expect(msgs(checkGradientFill({ gradient: [{ at: 0, color: 'blue' }, { at: 1, colour: 'red' }], space: 'object' }, 'f', PALETTE))).toEqual([
      'f.gradient[1].colour: 渐变的颜色点只有 at 和 color，没有 colour',
      'f.gradient[1].color: 颜色 undefined 不认识：写 #rrggbb、#rgb 或调色板名（blue、red、black）；渐变只用不透明的颜色，透明度写对象的 opacity',
    ]);
  });
  it('keys, space and ends', () => {
    expect(msgs(checkGradientFill({ gradient: ['blue', 'red'], kind: 'radial', space: 'object' }, 'f', PALETTE))).toEqual(['f.kind: 渐变里没有 kind（可写 gradient、from、to、space、shape）']);
    expect(msgs(checkGradientFill({ gradient: ['blue', 'red'], space: 'box' }, 'f', PALETTE))[0]).toMatch(/^f.space: space 写 'frame'/);
    expect(msgs(checkGradientFill({ gradient: ['blue', 'red'], from: [0, 0] }, 'f', PALETTE))).toEqual(["f.to: space 为 'frame' 时要写 to（渐变从哪里到哪里）：和对象自身的点写法一样"]);
    expect(msgs(checkGradientFill({ gradient: ['blue', 'red'], space: 'page', from: [0, 0], to: ['3 mm', 0] }, 'f', PALETTE))[0]).toMatch(/^f.to: space 为 'page' 时 to 是页面坐标/);
    expect(msgs(checkGradientFill({ gradient: ['blue', 'red'], space: 'object', from: [0, 1.5] }, 'f', PALETTE))[0]).toMatch(/^f.from: space 为 'object' 时 from 是对象方框内的比例/);
    expect(msgs(checkGradientFill({ gradient: ['blue', 'red'], space: 'page', from: [5, 5], to: [5, 5] }, 'f', PALETTE))).toEqual(['f.to: from 和 to 是同一点，渐变没有方向']);
    expect(msgs(checkGradientFill('blue', 'f', PALETTE))).toEqual(['f: 渐变写成 { gradient: [颜色1, 颜色2, …], from, to }']);
  });
  it('stopColour', () => {
    expect(stopColour('#ABC')).toBe('#aabbcc');
    expect(stopColour(' #0072B2 ')).toBe('#0072b2');
    expect(stopColour('blue', PALETTE)).toBe('#0072b2');
    expect(stopColour('toString', PALETTE)).toBeNull();
  });
});

describe('object boxes', () => {
  it('a line: [0, ½] and [1, ½] are its two ends exactly, v runs across it', () => {
    const p = [12.5, 40] as const;
    const q = [52.5, 10] as const; // length 50
    const b = boxOfLine(p, q, 4);
    expect(objectPoint(b, [0, 0.5])).toEqual([12.5, 40]);
    expect(objectPoint(b, [1, 0.5])).toEqual([52.5, 10]);
    expect(objectPoint(b, [0.5, 0.5])).toEqual([32.5, 25]);
    expect(objectPoint(boxOfLine([0.1, 0.7], [0.3, 0.2], 2), [1, 0.5])).toEqual([0.3, 0.2]);
    // across: 4 mm wide, perpendicular to (40, −30)/50
    const [x0, y0] = objectPoint(b, [0, 0]);
    const [x1, y1] = objectPoint(b, [0, 1]);
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeCloseTo(4, 12);
    expect((x1 - x0) * 40 + (y1 - y0) * -30).toBeCloseTo(0, 12);
    expect(() => boxOfLine(p, p, 1)).toThrow('线的起点和终点是同一点，无法确定渐变方向');
  });
  it('a rectangle, turned 90°: u runs down the page', () => {
    const b = boxOfRect(30, 20, 10, 4, 90);
    const near = (a: number[], e: number[]) => a.forEach((x, k) => expect(x).toBeCloseTo(e[k], 12));
    near(objectPoint(b, [0, 0]), [32, 15]); // top-left corner turned onto the right side, top
    near(objectPoint(b, [1, 0]), [32, 25]);
    near(objectPoint(b, [0.5, 0.5]), [30, 20]);
    expect(objectPoint(boxOfRect(30, 20, 10, 4), [1, 1])).toEqual([35, 22]);
  });
  it('points: the axis-aligned box', () => {
    const b = boxOfPoints([[1, 5], [9, 2], [4, 8]]);
    expect(objectPoint(b, [0, 0])).toEqual([1, 2]);
    expect(objectPoint(b, [1, 1])).toEqual([9, 8]);
    expect(objectPoint(b, [0, 0.5])).toEqual([1, 5]);
  });
});

/** 2-D affine matrices [a, b, c, d, e, f] (SVG order) for checking transforms numerically. */
type M = [number, number, number, number, number, number];
const mul = (m: M, k: M): M => [m[0] * k[0] + m[2] * k[1], m[1] * k[0] + m[3] * k[1], m[0] * k[2] + m[2] * k[3], m[1] * k[2] + m[3] * k[3], m[0] * k[4] + m[2] * k[5] + m[4], m[1] * k[4] + m[3] * k[5] + m[5]];
function matrix(t: string): M {
  let m: M = [1, 0, 0, 1, 0, 0];
  for (const [, op, a] of t.matchAll(/(\w+)\(([^)]*)\)/g)) {
    const v = a.trim().split(/[\s,]+/).map(Number);
    if (op === 'translate') m = mul(m, [1, 0, 0, 1, v[0], v[1] ?? 0]);
    else if (op === 'scale') m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (op === 'rotate') {
      const r = (v[0] * Math.PI) / 180;
      const R: M = [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
      m = v.length === 3 ? mul(mul(mul(m, [1, 0, 0, 1, v[1], v[2]]), R), [1, 0, 0, 1, -v[1], -v[2]]) : mul(m, R);
    }
  }
  return m;
}
const apply = (m: M, [x, y]: readonly [number, number]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

describe('inverseTransform', () => {
  it('reverses the operations with the same numbers', () => {
    expect(inverseTransform('translate(31.25 -7.5) rotate(30)')).toBe('rotate(-30) translate(-31.25 7.5)');
    expect(inverseTransform('translate(4 0) translate(10 20) rotate(-12.5 3 4)')).toBe('rotate(12.5 3 4) translate(-10 -20) translate(-4 0)');
    expect(inverseTransform('scale(2) translate(1 1)')).toBe('translate(-1 -1) scale(0.5 0.5)');
    expect(() => inverseTransform('skewX(10)')).toThrow('渐变不支持变换 skewX');
    expect(() => inverseTransform('translate(1 1) junk')).toThrow('无法读出变换');
  });
  it('item transform ∘ inverse is the identity (to rounding)', () => {
    for (const t of ['translate(31.25 -7.5) rotate(30)', 'translate(4 0) translate(10 20) rotate(-12.5 3 4)', 'scale(3 0.5) rotate(77)']) {
      const m = mul(matrix(t), matrix(inverseTransform(t)));
      for (const p of [[0, 0], [100, -50], [12.345, 67.89]] as const) apply(m, p).forEach((x, k) => expect(Math.abs(x - p[k])).toBeLessThan(1e-12));
    }
  });
});

describe('gradientPaint', () => {
  const stops = [{ offset: 0, color: '#0072b2' }, { offset: 1, color: '#d55e00' }];
  it('page coordinates kept exactly; id stable and content-addressed', () => {
    const a = gradientPaint('ssp', stops, [12.5, 40.125], [52.5, 10]);
    expect(a.gradient).toMatchObject({ x1: 12.5, y1: 40.125, x2: 52.5, y2: 10, stops });
    expect(a.gradient.transform).toBeUndefined();
    expect(a.url).toBe(`url(#${a.gradient.id})`);
    expect(a.gradient.id).toMatch(/^rg-grad-ssp-[0-9a-z]+$/);
    // the same input gives the same id (deterministic between builds)
    expect(gradientPaint('ssp', stops, [12.5, 40.125], [52.5, 10]).gradient.id).toBe(a.gradient.id);
    // any difference gives another id
    const others = [
      gradientPaint('ssp2', stops, [12.5, 40.125], [52.5, 10]),
      gradientPaint('ssp', stops, [12.5, 40.125], [52.5, 10.000001]),
      gradientPaint('ssp', [stops[0], { offset: 1, color: '#d55e01' }], [12.5, 40.125], [52.5, 10]),
      gradientPaint('ssp', stops, [12.5, 40.125], [52.5, 10], 'translate(1 0)'),
    ].map((g) => g.gradient.id);
    expect(new Set([a.gradient.id, ...others]).size).toBe(5);
    expect(gradientPaint('a.b/c d', stops, [0, 0], [1, 0]).gradient.id).toMatch(/^rg-grad-a_b_c_d-/);
  });
  it('with the item transform: the inverse goes with it', () => {
    const g = gradientPaint('box', stops, [25, 20], [35, 20], 'translate(30 20) rotate(15)').gradient;
    expect(g.transform).toBe('rotate(-15) translate(-30 -20)');
    expect(g.x1).toBe(25);
  });
  it('refuses a gradient without direction', () => {
    expect(() => gradientPaint('ssp', stops, [5, 5], [5, 5])).toThrow('ssp：渐变的 from 和 to 是同一点（5, 5 mm），渐变没有方向');
  });
  it('colours for audits', () => {
    expect(gradientColours(gradientPaint('x', [...stops, { offset: 1, color: '#0072b2' }], [0, 0], [1, 1]).gradient)).toEqual(['#0072b2', '#d55e00']);
  });
});

describe('SVG', () => {
  const stops = [{ offset: 0, color: '#0072b2' }, { offset: 0.25, color: '#ffffff' }, { offset: 1, color: '#d55e00' }];
  const scene = (items: (Item & { gradient?: SceneGradient })[]): Scene =>
    ({ width: 80, height: 50, items, anchors: {}, boxes: {}, checks: [], errors: [], paths: {}, textSizes: [] }) as Scene;

  it('a <linearGradient> in <defs>, user space, exact page coordinates, sRGB', () => {
    // an arrow: shaft stroked, head filled, with one gradient from its start to its tip
    const p = gradientPaint('ssp', stops, [12.5, 40.125], [52.5, 10]);
    const svg = sceneToSvg(
      scene([
        { id: 'ssp', d: 'M12.5 40.125L50.1 11.8', stroke: p.url, width: 1, fill: 'none', gradient: p.gradient },
        { id: 'ssp', d: 'M52.5 10L49 9L51 13Z', fill: p.url, gradient: p.gradient },
      ]),
    );
    const id = p.gradient.id;
    expect(svg).toContain(
      `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="12.5" y1="40.125" x2="52.5" y2="10" spreadMethod="pad" color-interpolation="sRGB">` +
        '<stop offset="0" stop-color="#0072b2"/><stop offset="0.25" stop-color="#ffffff"/><stop offset="1" stop-color="#d55e00"/></linearGradient></defs>',
    );
    // defined once, used twice; the definition comes before its use
    expect(svg.split(`id="${id}"`)).toHaveLength(2);
    expect(svg.split(`url(#${id})`)).toHaveLength(3);
    expect(svg.indexOf('<defs>')).toBeLessThan(svg.indexOf(`url(#${id})`));
    expect(svg).toContain(`stroke="url(#${id})"`);
    expect(svg).toContain(`fill="url(#${id})"`);
  });
  it('coordinates are not rounded to the path precision', () => {
    const p = gradientPaint('a', stops, [1 / 3, 2 / 3], [10, 0]);
    const svg = sceneToSvg(scene([{ id: 'a', d: 'M0 0H10V1Z', fill: p.url, gradient: p.gradient }]));
    expect(svg).toContain(`x1="${1 / 3}" y1="${2 / 3}" x2="10" y2="0"`);
  });
  it('turned items get gradientTransform; repeat copies share one definition', () => {
    const t = 'translate(30 20) rotate(15)';
    const p = gradientPaint('box', stops, [25, 20], [35, 20], t);
    const svg = sceneToSvg(
      scene([
        { id: 'box', d: 'M-5 -2H5V2H-5Z', transform: t, fill: p.url, gradient: p.gradient },
        { id: 'box', d: 'M-5 -2H5V2H-5Z', transform: `translate(0 10) ${t}`, fill: p.url, gradient: p.gradient },
      ]),
    );
    expect(svg).toContain(`x1="25" y1="20" x2="35" y2="20" gradientTransform="rotate(-15) translate(-30 -20)"`);
    expect(svg.match(/<linearGradient /g)).toHaveLength(1);
    // on the page, the gradient of the copy lies 10 mm lower: item transform ∘ gradientTransform
    const copy = mul(matrix(`translate(0 10) ${t}`), matrix(p.gradient.transform!));
    apply(copy, [25, 20]).forEach((x, k) => expect(x).toBeCloseTo([25, 30][k], 12));
    apply(copy, [35, 20]).forEach((x, k) => expect(x).toBeCloseTo([35, 30][k], 12));
  });
  it('distinct gradients get distinct ids; ids stable from one build to the next', () => {
    const make = () =>
      sceneToSvg(
        scene([
          { id: 'a', d: 'M0 0H1V1Z', ...(({ url, gradient }) => ({ fill: url, gradient }))(gradientPaint('a', stops, [0, 0], [1, 0])) },
          { id: 'b', d: 'M0 0H1V1Z', ...(({ url, gradient }) => ({ fill: url, gradient }))(gradientPaint('b', stops, [0, 0], [1, 0])) },
        ]),
      );
    const svg = make();
    const ids = [...svg.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(make()).toBe(svg);
  });
  it('no gradients: the SVG is unchanged (no <defs>)', () => {
    const svg = sceneToSvg(scene([{ id: 'a', d: 'M0 0H1V1Z', fill: '#0072B2' }]));
    expect(svg).not.toContain('<defs>');
    expect(svg).toBe(
      ['<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="50mm" viewBox="0 0 80 50">', '  <path d="M0 0H1V1Z" fill="#0072B2"/>', '</svg>'].join('\n'),
    );
  });
  it('aux items are left out with their gradients; two definitions under one id are refused', () => {
    const p = gradientPaint('a', stops, [0, 0], [1, 0]);
    expect(sceneToSvg(scene([{ id: 'a', aux: true, d: 'M0 0H1V1Z', fill: p.url, gradient: p.gradient }]))).not.toContain('<defs>');
    expect(() => gradientDefs([{ gradient: p.gradient }, { gradient: { ...p.gradient, x2: 2 } }])).toThrow(`渐变 ${p.gradient.id} 有两个不同的定义`);
  });
});

describe('which objects may take a gradient', () => {
  it('schematic shapes yes, data no', () => {
    for (const t of ['rect', 'circle', 'polyline', 'node']) expect(gradientRefused(t)).toBeNull();
    for (const t of ['line', 'vector', 'connector', 'polyline', 'arc']) expect(gradientRefused(t, 'stroke')).toBeNull();
    expect(gradientRefused('bars')).toBe('bars 表示数据，不能用渐变填充：颜色表示数值要用色表（colormap / colorBy）并配色条，分组用不同的颜色');
    for (const t of ['points', 'dataLine', 'histogram', 'band', 'heatmap', 'boxplot', 'summary', 'contour', 'colorbar']) expect(gradientRefused(t)).toMatch(/表示数据，不能用渐变填充/);
    expect(gradientRefused('dataLine', 'stroke')).toMatch(/^dataLine 表示数据，不能用渐变描边/);
    expect(gradientRefused('label')).toBe('label 不能用渐变填充（可以填充的：rect、circle、ellipse、polyline、node）');
  });
});

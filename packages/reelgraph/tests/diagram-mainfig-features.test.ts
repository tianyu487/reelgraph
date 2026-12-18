/**
 * Features added for method figures (main figures of AI papers): symbols the fonts lack, inline bold and
 * colour, built-in icons, groups, arrangements and moved anchors, curved / skip / fan-out / shifted
 * connectors, token rows, category grids, more node shapes and stacks, panel titles and conference presets.
 * Positions are checked against values worked out from the geometry.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { arrange, buildFigure, compileDiagram, connector, diagram, frame, group, icon, label, markFaceSourcesSet, matrix, node, panelLabels, polyline, prepareDiagram, rect, setFaceSources, tokens, type DiagramAsset } from '../src/core/diagram';
import { PT } from '../src/core/diagram/build';
import { checkPreset } from '../src/core/diagram/presets';
import { SYMBOLS } from '../src/core/diagram/symbols';
import { BUILTIN_ICONS } from '../src/core/diagram/builtin-icons';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 120, height: 60, unit: 'mm' } as const;
const compile = (a: Partial<DiagramAsset>) => compileDiagram(diagram({ label: 't', size, ...a } as DiagramAsset));
const build = async (a: Partial<DiagramAsset>) => {
  const c = compile(a);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  const s = buildFigure(c);
  expect(s.errors).toEqual([]);
  return s;
};
const errorsOf = (a: Partial<DiagramAsset>) => compile(a).errors.join('\n');
type Scene = Awaited<ReturnType<typeof build>>;
const A = (s: Scene, k: string) => s.anchors[k];
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);
const ok = (s: Scene) => expect(s.checks.filter((c) => !c.ok).map((c) => c.message)).toEqual([]);

describe('symbols the fonts lack', () => {
  it('✗ ✔ ❄ 🔥 ⋮ are drawn as outlines of their advance, in the text colour', async () => {
    const at = 10;
    const s = await build({ objects: { t: label({ at: [`${at} mm`, '10 mm'], text: '✗✔❄🔥⋮', color: 'red', size: 10 }) } });
    const shapes = s.items.filter((i) => i.id === 't' && i.d && !i.text);
    expect(shapes.length).toBe(5);
    for (const i of shapes) expect(i.fill).toBe('#D55E00');
    const em = 10 * PT;
    const advance = ['✗', '✔', '❄', '🔥', '⋮'].reduce((sum, c) => sum + SYMBOLS[c].advance * em, 0);
    const box = s.texts!.find((t) => t.id === 't')!;
    close(box.box.x1 - box.box.x0, advance, 1e-3);
    expect(box.content).toBe('✗✔❄🔥⋮');
  });
});

describe('inline bold and colour', () => {
  it('<b> sets weight 700 and <color> the fill of those letters only, across lines', async () => {
    const s = await build({ objects: { t: label({ at: ['10 mm', '10 mm'], text: '<b>Ours <color blue>+3\nbetter</color></b> x' }) } });
    const runs = s.items.filter((i) => i.id === 't' && i.text);
    const ours = runs.find((r) => r.text!.content.startsWith('Ours'))!;
    expect(ours.text!.weight).toBe(700);
    expect(ours.fill).toBe('#000000');
    expect(runs.find((r) => r.text!.content.startsWith('+3'))!.fill).toBe('#0072B2');
    const better = runs.find((r) => r.text!.content === 'better')!;
    expect([better.fill, better.text!.weight]).toEqual(['#0072B2', 700]);
    const x = runs.find((r) => r.text!.content.trim() === 'x')!;
    expect([x.fill, x.text!.weight]).toEqual(['#000000', 400]);
  });
  it('tags that do not pair, nest or name a colour are errors', () => {
    expect(errorsOf({ objects: { t: label({ at: ['1 mm', '1 mm'], text: '<b>x <i>y</b></i>' }) } })).toMatch(/<\/b> 前面没有对应的 <b>/);
    expect(errorsOf({ objects: { t: label({ at: ['1 mm', '1 mm'], text: '<color nope>x</color>' }) } })).toMatch(/<color nope> 不是颜色/);
  });
});

describe('built-in icons', () => {
  it('draw by name in the stroke colour, with nothing to credit', async () => {
    const s = await build({ objects: { d: icon({ icon: 'database', at: ['20 mm', '20 mm'], width: 8, stroke: 'red' }), credit: label({ at: ['1 mm', '50 mm'], text: 'x{icons:credit}' }) } });
    const body = s.items.find((i) => i.id === 'd')!.body!;
    expect(body).toMatch(/#D55E00/i);
    expect(body).not.toMatch(/CURRENT/);
    expect(s.texts!.find((t) => t.id === 'credit')!.content).toBe('x');
    expect(Object.keys(BUILTIN_ICONS).length).toBeGreaterThanOrEqual(40);
  });
  it('an unknown name lists them', () => {
    expect(errorsOf({ objects: { d: icon({ icon: 'nosuch', at: ['20 mm', '20 mm'], width: 8 }) } })).toMatch(/内置图标：database、document/);
  });
});

describe('groups', () => {
  it('surround their members with the padding, drawn beneath them, the title making room above', async () => {
    const s = await build({
      objects: {
        a: node({ at: ['20 mm', '30 mm'], text: 'A', width: 10, height: 6 }),
        b: node({ at: ['50 mm', '34 mm'], text: 'B', width: 10, height: 6 }),
        g: group({ members: ['h', 'b'], padding: 2, fill: '#EEEEEE', dash: false }),
        h: group({ members: ['a'], padding: 1, text: 'Title', size: 6, fill: '#DDDDDD' }),
        c: connector({ from: 'g', to: 'b.right + 20 mm' }),
      },
    });
    // a: 15–25 × 27–33, b: 45–55 × 31–37
    // members' boxes reach half their 0.5 pt outline past the outline's middle
    const hw = (0.5 * PT) / 2;
    const tl = A(s, 'g.topLeft');
    const br = A(s, 'g.bottomRight');
    close(tl[0], 15 - hw - 1 - 2 - (0.5 * PT) / 2);
    close(br[0], 55 + hw + 2);
    close(br[1], 37 + hw + 2);
    // h: its title (6 pt) inside the top, so the top is higher than 27 − 1 by the title's height and a 1 mm gap
    expect(A(s, 'h.top')[1]).toBeLessThan(27 - 1 - 6 * PT * 0.6);
    // g holds h, so g's top reaches over h's title
    close(tl[1], A(s, 'h.top')[1] - (0.5 * PT) / 2 - 2);
    // drawn beneath: both groups' outlines come before the members' boxes, the outer one first
    const first = (id: string) => s.items.findIndex((i) => i.id === id);
    expect(first('g')).toBeLessThan(first('h'));
    expect(first('h')).toBeLessThan(first('a'));
    // the connector leaves g's right edge
    close(A(s, 'c.start')[0], br[0]);
    ok(s);
  });
});

describe('arrange and anchor offsets', () => {
  it('a row: gaps between boxes, tops lined up; a column: centres step apart, left edges lined up', async () => {
    const s = await build({
      objects: {
        a: node({ text: 'Tok', height: 6 }),
        b: node({ text: 'LLM', height: 10 }),
        c: node({ text: 'Head', height: 6 }),
        r: arrange({ items: ['a', 'b', 'c'], at: ['5 mm', '10 mm'], origin: 'left', gap: 7, align: 'top' }),
        x: node({ text: 'x' }),
        y: node({ text: 'y long' }),
        col: arrange({ items: ['x', 'y'], dir: 'column', at: ['100 mm', '10 mm'], step: 12, align: 'left' }),
      },
    });
    close(A(s, 'a.left')[0], 5);
    close(A(s, 'a.center')[1], 10);
    close(A(s, 'b.left')[0] - A(s, 'a.right')[0], 7);
    close(A(s, 'c.left')[0] - A(s, 'b.right')[0], 7);
    close(A(s, 'b.top')[1], A(s, 'a.top')[1]);
    close(A(s, 'c.top')[1], A(s, 'a.top')[1]);
    close(A(s, 'y.center')[1] - A(s, 'x.center')[1], 12);
    close(A(s, 'y.left')[0], A(s, 'x.left')[0]);
    // the arrangement's own anchors span its items
    close(A(s, 'r.right')[0], A(s, 'c.right')[0] + (0.5 * PT) / 2);
  });
  it('items placed twice are refused', () => {
    expect(errorsOf({ objects: { a: node({ text: 'a', at: ['1 mm', '1 mm'] }), b: node({ text: 'b', at: ['9 mm', '1 mm'] }), r: arrange({ items: ['a', 'b'], at: ['1 mm', '1 mm'] }) } })).toMatch(/由 r 排列，不要再写 at/);
  });
  it("'a.right + 2 mm' moves out of that side, '+ (x, y)' by page mm, and origin places a node's corner", async () => {
    const s = await build({
      objects: {
        a: node({ at: ['30 mm', '30 mm'], text: 'A', width: 10, height: 6 }),
        p: label({ at: 'a.right + 2 mm', text: 'p' }),
        q: label({ at: 'a.top - 1 mm', text: 'q' }),
        r: label({ at: 'a.topRight + (1 mm, -2 mm)', text: 'r' }),
        n: node({ at: ['80 mm', '40 mm'], origin: 'bottomLeft', text: 'N', width: 8, height: 4 }),
      },
    });
    const left = (id: string) => s.texts!.find((t) => t.id === id)!.box.x0;
    expect(left('p')).toBeGreaterThan(35 + 2 - 0.3);
    expect(left('p')).toBeLessThan(35 + 2 + 0.3);
    close(A(s, 'n.bottomLeft')[0], 80);
    close(A(s, 'n.bottomLeft')[1], 40);
    expect(errorsOf({ objects: { a: node({ at: ['30 mm', '30 mm'], text: 'A' }), p: label({ at: 'a.topLeft + 2 mm', text: 'p' }) } })).toMatch(/只有 left、right、top、bottom 锚点能写/);
  });
});

describe('connectors', () => {
  const boxes = {
    a: node({ at: ['20 mm', '30 mm'], text: 'A', width: 10, height: 6 }),
    m: node({ at: ['45 mm', '30 mm'], text: 'M', width: 10, height: 6 }),
    b: node({ at: ['70 mm', '30 mm'], text: 'B', width: 10, height: 6 }),
  };
  it("'over': out of the tops, clearance above every box between, into the other's top", async () => {
    const s = await build({ objects: { ...boxes, m: node({ at: ['45 mm', '25 mm'], text: 'M', width: 10, height: 6 }), k: connector({ from: 'a', to: 'b', route: 'over', clearance: 4 }) } });
    const p = s.paths.k[0];
    expect(p[0]).toEqual([20, 27]);
    // m's top is at 22 (its outline reaching half a 0.5 pt line higher): the level is 4 mm above that
    close(p[1][1], 22 - (0.5 * PT) / 2 - 4);
    close(p[2][1], 22 - (0.5 * PT) / 2 - 4);
    close(p[3][0], 70);
    ok(s);
  });
  it("'curve' leaves and enters square to the facing sides; a label goes clear of the curve", async () => {
    const s = await build({ objects: { a: boxes.a, b: node({ at: ['70 mm', '45 mm'], text: 'B', width: 10, height: 6 }), k: connector({ from: 'a', to: 'b', route: 'curve', text: 'two\nlines' }) } });
    const p = s.paths.k[0];
    expect(p[0]).toEqual([25, 30]);
    close(p[p.length - 1][0], 65);
    close(p[p.length - 1][1], 45);
    // the first stretch runs along x (square to the right side)
    close(p[1][1], 30, 0.05);
    const t = s.texts!.filter((x) => x.id === 'k');
    expect(t.length).toBe(2);
    ok(s);
  });
  it('one to many: a trunk, a branch into each, an arrow head on each branch', async () => {
    const s = await build({
      objects: {
        s: node({ at: ['15 mm', '30 mm'], text: 'S', width: 8, height: 6 }),
        e1: node({ at: ['50 mm', '15 mm'], text: '1', width: 8, height: 6 }),
        e2: node({ at: ['50 mm', '30 mm'], text: '2', width: 8, height: 6 }),
        e3: node({ at: ['50 mm', '45 mm'], text: '3', width: 8, height: 6 }),
        f: connector({ from: 's', to: ['e1', 'e2', 'e3'], route: 'elbow' }),
      },
    });
    const heads = s.items.filter((i) => i.id === 'f' && i.fill && i.fill !== 'none');
    expect(heads.length).toBe(3);
    // the branch point half way between S's right side (19) and the others' left sides (46)
    for (const p of s.paths.f) close(p[1][0], (19 + 46) / 2);
    expect(s.paths.f.map((p) => p[p.length - 1])).toEqual([[46, 15], [46, 30], [46, 45]]);
  });
  it('shift moves a straight connector sideways by that distance', async () => {
    const s = await build({ objects: { ...boxes, k1: connector({ from: 'a', to: 'b', shift: 1.5 }), k2: connector({ from: 'b', to: 'a', shift: 1.5 }) } });
    close(s.paths.k1[0][0][1], 30 + 1.5);
    close(s.paths.k2[0][0][1], 30 - 1.5);
    close(s.paths.k1[0][0][0], 25);
  });
  it('an open polyline takes arrow heads, its line stopping at their base', async () => {
    const s = await build({ objects: { p: polyline({ points: [['10 mm', '10 mm'], ['40 mm', '10 mm'], ['40 mm', '30 mm']], arrow: 'end' }) } });
    const line = s.items.find((i) => i.id === 'p' && i.fill === 'none')!;
    const head = s.items.find((i) => i.id === 'p' && i.fill && i.fill !== 'none')!;
    expect(head).toBeTruthy();
    const ys = [...line.d!.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => Number(m[2]));
    expect(Math.max(...ys)).toBeLessThan(30);
    expect(errorsOf({ objects: { p: polyline({ points: [['1 mm', '1 mm'], ['9 mm', '1 mm'], ['9 mm', '9 mm']], closed: true, arrow: 'end' }) } })).toMatch(/封闭的折线不能加箭头/);
  });
});

describe('token rows and category grids', () => {
  it('tokens: equal boxes gap apart, numbered texts, an ellipsis in place of one', async () => {
    const s = await build({ objects: { t: tokens({ at: ['10 mm', '20 mm'], count: 5, text: 'x_{#}', box: [6, 5], gap: 1, ellipsis: 3 }) } });
    close(A(s, 't.c0')[0], 13);
    close(A(s, 't.c1')[0] - A(s, 't.c0')[0], 7);
    close(A(s, 't.right')[0], 10 + 5 * 6 + 4 * 1);
    const texts = s.texts!.filter((x) => x.id === 't').map((x) => x.content);
    expect(texts).toEqual(['x₁', 'x₂', 'x₃', '⋯', 'x₅']);
    // four boxes (the fourth place is the ellipsis)
    expect(s.items.filter((i) => i.id === 't' && !i.text && i.fill === '#FFFFFF').length).toBe(4);
  });
  it('matrix: one cell per character, coloured by category; a missing colour is an error', async () => {
    const s = await build({ objects: { m: matrix({ at: ['10 mm', '10 mm'], rows: ['10', '11'], colors: { 1: 'blue', 0: '#EEEEEE' }, cell: 4 }) } });
    const cells = s.items.filter((i) => i.id === 'm');
    expect(cells.map((c) => c.fill)).toEqual(['#0072B2', '#EEEEEE', '#0072B2', '#0072B2']);
    expect(A(s, 'm.r1c0')).toEqual([12, 16]);
    expect(errorsOf({ objects: { m: matrix({ at: ['1 mm', '1 mm'], rows: ['12'], colors: { 1: 'blue' } }) } })).toMatch(/没有给这些值上色："2"/);
  });
});

describe('node shapes and stacks', () => {
  it('circle, trapezoid, cylinder, arrow and a stack of copies', async () => {
    const s = await build({
      objects: {
        c: node({ at: ['10 mm', '10 mm'], text: '+', shape: 'circle' }),
        t: node({ at: ['40 mm', '10 mm'], text: 'Enc', shape: 'trapezoid', width: 20, height: 10, narrow: 0.5 }),
        y: node({ at: ['70 mm', '10 mm'], text: 'DB', shape: 'cylinder' }),
        a: node({ at: ['100 mm', '10 mm'], text: 'Out', shape: 'arrow' }),
        k: node({ at: ['40 mm', '40 mm'], text: 'Block', stack: 3 }),
      },
    });
    close(A(s, 'c.right')[0] - A(s, 'c.left')[0], A(s, 'c.bottom')[1] - A(s, 'c.top')[1]);
    // trapezoid narrowing to the right: its right edge from 12.5 to 17.5 (half the 10 mm height)
    const d = s.items.find((i) => i.id === 't' && !i.text)!.d!;
    expect(d).toBe('M30 5L50 7.5L50 12.5L30 15Z');
    expect(s.items.filter((i) => i.id === 'y' && !i.text).length).toBe(2);
    expect(s.items.filter((i) => i.id === 'k' && !i.text).length).toBe(3);
    expect(s.items.filter((i) => i.id === 'k' && i.transform?.startsWith('translate(2.4 -2.4)')).length).toBe(1);
    ok(s);
  });
});

describe('panel titles and conference presets', () => {
  it('a title sits on the panel letter’s baseline, after it', async () => {
    const s = await build({
      frames: { a: frame({ box: [5, 10, 50, 30], x: { range: [0, 1] }, y: { range: [0, 1] } }) },
      objects: { pl: panelLabels({ of: ['a'], format: '(a)', titles: ['Pretraining'] }) },
    });
    const runs = s.items.filter((i) => i.id === 'pl' && i.text);
    const letter = runs.find((r) => r.text!.content.includes('a'))!;
    const title = runs.find((r) => r.text!.content === 'Pretraining')!;
    const y = (i: typeof letter) => Number(/translate\([-\d.]+ ([-\d.]+)\)/.exec(i.transform!)![1]);
    close(y(title), y(letter), 1e-3);
  });
  it('the conference widths come out to the author kits’ numbers', () => {
    const scene = (w: number) => ({ width: w, height: 50, items: [], textSizes: [], panelLabels: [], anchors: {}, boxes: {}, checks: [], errors: [], paths: {} }) as unknown as Scene;
    expect(checkPreset('cvpr-double', scene(174.625), 'font')).toEqual([]);
    expect(checkPreset('neurips', scene(139.7), 'font')).toEqual([]);
    expect(checkPreset('icml-single', scene(82.55), 'font')).toEqual([]);
    expect(checkPreset('acl-double', scene(160), 'font')).toEqual([]);
    expect(checkPreset('aaai-double', scene(177.5), 'font')).toEqual([]);
    // AAAI-27: aaai2027.sty's \columnwidth (7.0 in − 0.375 in) / 2 = 3.3125 in = 84.1375 mm, and the 3.3 in of the text
    expect(checkPreset('aaai-single', scene(84.1375), 'font')).toEqual([]);
    expect(checkPreset('aaai-single', scene(83.82), 'font')).toEqual([]);
    expect(checkPreset('aaai-double', scene(177.8), 'font')).toEqual([]);
    expect(checkPreset('icml-double', scene(171.45), 'font')).toEqual([]);
    expect(checkPreset('neurips', scene(150), 'font')[0]).toMatch(/宽度应为 139\.7 mm/);
  });
});

/**
 * Facets (facet.ts): one panel per group, written once. The expansion is compared with the same figure
 * written out by hand (deep equality, object order included), and both are compiled and drawn: the scenes
 * must be identical item for item. Then the messages.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { axes, legend, buildFigure, compileDiagram, csv, diagram, fit, frame, label, panelLabels, plot, points, prepareDiagram, markFaceSourcesSet, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { effectiveObject, expandFacets, facetEditPath, facetOrigins, writeObjectFields, type FacetSpec } from '../src/core/diagram/facet';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

type WithFacets = DiagramAsset & { facets?: Record<string, FacetSpec> };

const RAW = 'x,y,wave\n0,1.0,T1\n1,2.1,T1\n2,2.9,T1\n3,4.2,T1\n0,0.5,T2\n1,1.1,T2\n2,1.4,T2\n3,2.1,T2\n0,3.0,T3\n1,2.0,T3\n2,1.1,T3\n3,0.2,T3';
const T = csv(RAW, { columns: { x: 's', y: 'm', wave: 'text' }, source: 'test' });
const layout = { cols: [1, 1, 1], rows: [1], gap: [6, 4] as const, cells: { b1: [0, 0] as const, b2: [0, 1] as const, b3: [0, 2] as const } };
const base = { label: 't', size: { width: 150, height: 60, unit: 'mm' as const }, data: { t: T }, layout };

const facetSpec: FacetSpec = {
  data: 't',
  by: 'wave',
  groups: ['T1', 'T2', 'T3'],
  cells: ['b1', 'b2', 'b3'],
  frame: { x: { range: ['-0.5 s', '3.5 s'] }, y: { range: ['-0.5 m', '5 m'] } },
  share: { x: true, y: true },
  vars: { title: { T1: 'Wave 1', T2: 'Wave 2', T3: 'Wave 3' }, ty: { T1: '4.5 m', T2: '4.5 m', T3: '4 m' } },
  fits: { line: fit({ data: 't', x: 'x', y: 'y', model: 'a_[[group]] + b_[[group]] * x', params: { 'a_[[group]]': '0 m', 'b_[[group]]': '1 m/s' } }) },
  objects: {
    pts: points({ data: 't', x: 'x', y: 'y', size: 3 }),
    early: points({ data: 't', x: 'x', y: 'y', where: { x: ['0 s', '1 s'] }, size: 3, fill: 'red' }),
    fitted: plot({ fit: 'line', width: 1 }),
    slope: label({ at: ['0 s', '[[ty]]'], text: '[[title]] ([[index]]): slope {b_[[group]] in m/s}', size: 6 }),
    ax: axes({ x: { title: 'Time' }, y: { title: 'Height' } }),
  },
  over: { objects: { ax: { T2: { y: { title: null } }, T3: { y: { title: null } } }, pts: { T3: { fill: 'gray' } } } },
};

const facetAsset: WithFacets = { ...diagram({ ...base, objects: { letters: panelLabels({ of: ['ax'] }) } }), facets: { waves: facetSpec } };

/** The same figure written out by hand. */
const handAsset: DiagramAsset = diagram({
  ...base,
  frames: {
    'waves·T1': frame({ cell: 'b1', x: { range: ['-0.5 s', '3.5 s'] }, y: { range: ['-0.5 m', '5 m'] } }),
    'waves·T2': frame({ cell: 'b2', x: { same: 'waves·T1' }, y: { same: 'waves·T1' } }),
    'waves·T3': frame({ cell: 'b3', x: { same: 'waves·T1' }, y: { same: 'waves·T1' } }),
  },
  fits: Object.fromEntries(
    ['T1', 'T2', 'T3'].map((g) => [`line_${g}`, fit({ data: 't', x: 'x', y: 'y', model: `a_${g} + b_${g} * x`, params: { [`a_${g}`]: '0 m', [`b_${g}`]: '1 m/s' }, where: { wave: g } })]),
  ),
  objects: {
    ...Object.fromEntries(
      (
        [
          ['T1', 'Wave 1', 1, '4.5 m'],
          ['T2', 'Wave 2', 2, '4.5 m'],
          ['T3', 'Wave 3', 3, '4 m'],
        ] as const
      ).flatMap(([g, title, i, ty]) => [
        [`pts·${g}`, points({ frame: `waves·${g}`, data: 't', x: 'x', y: 'y', size: 3, where: { wave: g }, ...(g === 'T3' ? { fill: 'gray' } : {}) })],
        [`early·${g}`, points({ frame: `waves·${g}`, data: 't', x: 'x', y: 'y', where: { x: ['0 s', '1 s'], wave: g }, size: 3, fill: 'red' })],
        [`fitted·${g}`, plot({ frame: `waves·${g}`, fit: `line_${g}`, width: 1 })],
        [`slope·${g}`, label({ frame: `waves·${g}`, at: ['0 s', ty], text: `${title} (${i}): slope {b_${g} in m/s}`, size: 6 })],
        [`ax·${g}`, axes({ frame: `waves·${g}`, x: { title: 'Time' }, y: g === 'T1' ? { title: 'Height' } : {} })],
      ]),
    ),
    letters: panelLabels({ of: ['ax·T1', 'ax·T2', 'ax·T3'] }),
  },
});

const expand = (a: WithFacets) => {
  const errors: string[] = [];
  const out = expandFacets(a, (p, m) => errors.push(`${p}：${m}`));
  return { out, errors };
};

async function scene(a: DiagramAsset) {
  const c = compileDiagram(a);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  expect(c.errors).toEqual([]);
  return { c, s: buildFigure(c) };
}

describe('facets', () => {
  it('expand into exactly the hand-written frames, fits and objects (same order), facets removed', () => {
    const input = JSON.parse(JSON.stringify(facetAsset));
    const { out, errors } = expand(facetAsset);
    expect(errors).toEqual([]);
    expect(out).toEqual(handAsset);
    expect('facets' in out).toBe(false);
    expect(Object.keys(out.objects)).toEqual(Object.keys(handAsset.objects));
    expect(Object.keys(out.frames!)).toEqual(Object.keys(handAsset.frames!));
    // pure: the input is not changed
    expect(facetAsset).toEqual(input);
    // an asset without facets comes back as it is
    expect(expand(handAsset).out).toBe(handAsset);
  });

  it('draw exactly what the hand-written figure draws', async () => {
    const { out } = expand(facetAsset);
    const a = await scene(out);
    const b = await scene(handAsset);
    expect(a.s.items.length).toBeGreaterThan(20);
    expect(a.s.items).toEqual(b.s.items);
    expect(a.s.anchors).toEqual(b.s.anchors);
    expect(a.s.errors).toEqual([]);
    // the panels line up: one data-area width, shared top and bottom
    const boxes = ['waves·T1', 'waves·T2', 'waves·T3'].map((k) => (a.c.asset.frames![k] as { box: number[] }).box);
    for (const bx of boxes) {
      expect(bx[1]).toBe(boxes[0][1]);
      expect(bx[3]).toBe(boxes[0][3]);
      expect(bx[2]).toBeCloseTo(boxes[0][2], 9);
    }
  });

  it('each fit uses its group rows only (least squares worked out here)', async () => {
    const { out } = expand(facetAsset);
    const { c } = await scene(out);
    const v = c.model.evaluate(0);
    const rows = RAW.split('\n').slice(1).map((r) => r.split(','));
    for (const g of ['T1', 'T2', 'T3']) {
      const pts = rows.filter((r) => r[2] === g).map((r) => [Number(r[0]), Number(r[1])]);
      const n = pts.length;
      const mx = pts.reduce((a, p) => a + p[0], 0) / n;
      const my = pts.reduce((a, p) => a + p[1], 0) / n;
      const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
      expect(v[`b_${g}`], g).toBeCloseTo(b, 9);
      expect(v[`a_${g}`], g).toBeCloseTo(my - b * mx, 9);
    }
  });

  it('maps every generated id back to its facet, group and key', () => {
    const o = facetOrigins(facetAsset);
    expect(o['waves·T2']).toEqual({ facet: 'waves', group: 'T2', kind: 'frame', key: 'waves' });
    expect(o['ax·T3']).toEqual({ facet: 'waves', group: 'T3', kind: 'object', key: 'ax' });
    expect(o['line_T1']).toEqual({ facet: 'waves', group: 'T1', kind: 'fit', key: 'line' });
    expect(Object.keys(o)).toHaveLength(3 * (1 + 5 + 1));
  });

  it('a table per group (no by): templates name the table, numbers stay numbers', () => {
    const one = csv('x,y\n0,1\n1,2', { columns: { x: '', y: '' } });
    const a: WithFacets = {
      ...diagram({ ...base, data: { p: one, q: one }, objects: {} }),
      facets: {
        f: {
          groups: ['p', 'q'],
          cells: ['b1', 'b3'],
          frame: { x: { range: [0, 1] }, y: { range: [0, '[[top]]'] } },
          vars: { top: { p: 2, q: 3 } },
          objects: { pts: points({ data: '[[group]]', x: 'x', y: 'y' }), t: label({ frame: 'page', at: [0, 0], text: '[[@pts]] in [[frame]] / [[cell]]' }) },
        },
      },
    };
    const { out, errors } = expand(a);
    expect(errors).toEqual([]);
    expect(out.frames).toEqual({ 'f·p': { cell: 'b1', x: { range: [0, 1] }, y: { range: [0, 2] } }, 'f·q': { cell: 'b3', x: { range: [0, 1] }, y: { range: [0, 3] } } });
    expect(out.objects['pts·q']).toEqual({ type: 'points', frame: 'f·q', data: 'q', x: 'x', y: 'y' });
    expect((out.objects['t·p'] as { text: string; frame: string }).text).toBe('pts·p in f·p / b1');
    expect((out.objects['t·p'] as { frame: string }).frame).toBe('page');
  });
});

describe('facet messages', () => {
  const withFacet = (patch: Partial<FacetSpec>, extra: Partial<WithFacets> = {}) => expand({ ...facetAsset, ...extra, facets: { waves: { ...facetSpec, ...patch } as FacetSpec } }).errors;

  it('unknown group, cells count, unknown cell, missing column, non-text column', () => {
    expect(withFacet({ groups: ['T1', 'T2', 'T4'], vars: undefined, over: undefined })).toEqual(['facets.waves.groups：数据 t 的 "wave" 列里没有组 T4（有：T1、T2、T3）']);
    // vars and overrides naming the group left out say so too
    expect(withFacet({ groups: ['T1', 'T2', 'T4'] })).toContain('facets.waves.vars.title：没有组 T3（组：T1、T2、T4）');
    expect(withFacet({ cells: ['b1', 'b2'] })).toEqual(['facets.waves.cells：有 3 个组（T1、T2、T3），格子却有 2 个：每组一个格子']);
    expect(withFacet({ cells: ['b1', 'b2', 'c9'] })).toEqual(['facets.waves.cells：layout 里没有格子 c9（有：b1、b2、b3）']);
    expect(withFacet({ cells: ['b1', 'b1', 'b2'] })).toEqual(['facets.waves.cells：格子 b1 用了不止一次：每组一个格子']);
    expect(withFacet({ by: 'phase' })).toEqual(['facets.waves.by：数据 t 里没有 "phase" 列（有：x、y、wave）']);
    expect(withFacet({ by: 'x' })).toEqual(['facets.waves.by："x" 要是文字列（组名）']);
    expect(withFacet({ data: 'u' })).toEqual(['facets.waves.data：没有名为 u 的数据（有：t）']);
    expect(withFacet({ groups: ['T1', 'T1', 'T2'] })[0]).toBe('facets.waves.groups：组 T1 写了不止一次');
    expect(withFacet({}, { layout: undefined })).toEqual(['facets.waves.cells：分面的面板放在网格的格子里：图示里要有 layout']);
  });

  it('id collisions with the figure and between facets', () => {
    const own = expand({ ...facetAsset, objects: { ...facetAsset.objects, 'ax·T2': label({ at: [0, 0], text: 'x' }) } });
    expect(own.errors).toEqual(['facets.waves：生成的对象 ax·T2 和 objects.ax·T2 重名：给其中一个换名字']);
    // a facet with an error adds nothing; the figure's own objects stay
    expect(Object.keys(own.out.objects)).toEqual(['letters', 'ax·T2']);
    const fitClash = expand({ ...facetAsset, fits: { line_T1: facetSpec.fits!.line } });
    expect(fitClash.errors).toEqual(['facets.waves：生成的拟合 line_T1 和 fits.line_T1 重名：给其中一个换名字']);
    const two = expand({ ...facetAsset, facets: { waves: facetSpec, again: { ...facetSpec, cells: ['b3', 'b2', 'b1'] } } });
    expect(two.errors).toContain('facets.again：生成的对象 pts·T1 和 facets.waves 重名：给其中一个换名字');
    expect(two.errors).toContain('facets.again：生成的拟合 line_T1 和 facets.waves 重名：给其中一个换名字');
  });

  it('templates, vars and overrides name only what exists', () => {
    expect(withFacet({ objects: { t: label({ at: [0, 0], text: '[[titel]]' }) }, over: undefined })).toEqual(['facets.waves.objects.t.text：不认识 [[titel]]（可以用：group、index、cell、frame、title、ty、@t、@line）']);
    expect(withFacet({ vars: { title: { T1: 'a', T2: 'b' } } })).toEqual(['facets.waves.vars.title：没有给组 T3 值']);
    expect(withFacet({ vars: { title: { T1: 'a', T2: 'b', T3: 'c', T9: 'd' } } })).toEqual(['facets.waves.vars.title：没有组 T9（组：T1、T2、T3）']);
    expect(withFacet({ vars: { group: { T1: 'a', T2: 'b', T3: 'c' } } })).toEqual(['facets.waves.vars.group："group" 是分面自带的名字（group、index、cell、frame），换一个']);
    expect(withFacet({ over: { objects: { ax: { T9: { x: {} } } } } })).toEqual(['facets.waves.over.objects.ax：没有组 T9（组：T1、T2、T3）']);
    expect(withFacet({ over: { objects: { axis: { T1: {} } } } })).toEqual(['facets.waves.over.objects.axis：分面的 objects 里没有 axis（有：pts、early、fitted、slope、ax）']);
    expect(withFacet({ over: { frame: { T2: { y: { range: [0, 9] } } } } })).toEqual(['facets.waves.over.frame.T2.y：share.y 让组 T2 用第一个面板（T1）的 y 轴：改第一个面板的，或不要共享']);
    expect(withFacet({ objects: { p: points({ data: 't', x: 'x', y: 'y', where: { wave: 'T1' } }) }, over: undefined })).toEqual([
      'facets.waves.objects.p.where.wave：分面已经按 "wave" 分组（每个面板只读自己组的行），这里不要再写 wave',
    ]);
    expect(withFacet({ frame: { cell: 'b1', x: { range: [0, 1] }, y: { range: [0, 1] } } as FacetSpec['frame'] })).toEqual(['facets.waves.frame：面板坐标系只写 x、y、fit（格子由 cells 给，不写 cell）']);
    expect(withFacet({ groups: ['T 1', 'T2', 'T3'], by: undefined, data: undefined, vars: undefined, over: undefined })).toEqual(['facets.waves.groups：组名 "T 1" 不能放进拟合的名字（line_T 1）：拟合名只能用字母、数字和下划线']);
  });

  it('panel letters naming a key two facets share must say which', () => {
    const other: FacetSpec = { groups: ['x'], cells: ['b3'], frame: { x: { range: [0, 1] }, y: { range: [0, 1] } }, objects: { ax: axes({}) } };
    const { errors } = expand({ ...facetAsset, layout: { ...layout, cells: { ...layout.cells } }, facets: { waves: { ...facetSpec, groups: ['T1', 'T2'], cells: ['b1', 'b2'], vars: undefined, objects: { ax: axes({}) }, fits: undefined, over: undefined }, other } });
    expect(errors).toEqual(['objects.letters.of：ax 在几个分面里都有（waves、other）：写出具体的对象，如 ax·T1']);
  });
});

describe('editing a facet panel and legends naming facet objects', () => {
  it('a change to one group\'s object goes into that group\'s over patch; the others stay as written', () => {
    const a = structuredClone(facetAsset) as WithFacets;
    expect(facetEditPath(a, 'letters')).toEqual(['objects', 'letters']);
    expect(facetEditPath(a, 'slope·T2')).toEqual(['facets', 'waves', 'over', 'objects', 'slope', 'T2']);
    expect(facetEditPath(a, 'nothing')).toBeNull();
    // the panel as drawn: templates filled for its group
    expect((effectiveObject(a, 'slope·T2') as unknown as { at: unknown[] }).at).toEqual(['0 s', '4.5 m']);
    expect(writeObjectFields(a, 'slope·T2', { at: ['1 s', '3 m'] })).toBe(true);
    expect(a.facets!.waves.over!.objects!.slope.T2).toEqual({ at: ['1 s', '3 m'] });
    const { out, errors } = expand(a);
    expect(errors).toEqual([]);
    expect((out.objects['slope·T2'] as unknown as { at: unknown[] }).at).toEqual(['1 s', '3 m']);
    expect((out.objects['slope·T1'] as unknown as { at: unknown[] }).at).toEqual(['0 s', '4.5 m']);
    expect((out.objects['slope·T3'] as unknown as { at: unknown[] }).at).toEqual(['0 s', '4 m']);
    // a group that already had a patch keeps it (merged, not replaced)
    writeObjectFields(a, 'pts·T3', { size: 4 });
    expect(a.facets!.waves.over!.objects!.pts.T3).toEqual({ fill: 'gray', size: 4 });
    // the figure's own object is written in place
    writeObjectFields(a, 'letters', { format: 'A' });
    expect((a.objects.letters as { format?: string }).format).toBe('A');
  });

  it('a legend entry naming a facet object key becomes one entry per group, in order', () => {
    const a = { ...facetAsset, objects: { ...facetAsset.objects, key: legend({ at: ['5 mm', '5 mm'], entries: [{ of: 'pts', text: 'wave [[group]]', with: 'fitted' }, { of: 'letters' }] }) } } as WithFacets;
    const { out, errors } = expand(a);
    expect(errors).toEqual([]);
    expect((out.objects.key as { entries: unknown[] }).entries).toEqual([
      { of: 'pts·T1', text: 'wave T1', with: 'fitted·T1' },
      { of: 'pts·T2', text: 'wave T2', with: 'fitted·T2' },
      { of: 'pts·T3', text: 'wave T3', with: 'fitted·T3' },
      { of: 'letters' },
    ]);
    const plain = expand({ ...facetAsset, objects: { ...facetAsset.objects, key: legend({ at: ['5 mm', '5 mm'], entries: [{ of: 'pts' }] }) } } as WithFacets).out;
    expect((plain.objects.key as { entries: { text: string }[] }).entries.map((e) => e.text)).toEqual(['T1', 'T2', 'T3']);
  });
});

/**
 * Older low-priority gaps of data figures: frames without ranges, dB against other dimensionless units, title-only
 * axes, growing data lines, mm arcs in plot frames, spheres and bonds in scene3d, map facets, page heights that fill.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  arc, axes, line, node, buildFigure, compileDiagram, csv, dataLine, diagram, frame, geo, prepareDiagram, markFaceSourcesSet, setFaceSources,
  type DiagramAsset,
} from '../src/core/diagram';
import { PT } from '../src/core/diagram/build';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

const size = { width: 80, height: 50, unit: 'mm' } as const;
const run = async (a: Partial<DiagramAsset>) => {
  const c = compileDiagram(diagram({ label: 't', size, ...a } as DiagramAsset));
  if (c.errors.length) return { errors: c.errors, scene: null, c };
  await prepareDiagram(c);
  if (c.errors.length) return { errors: c.errors, scene: null, c };
  const s = buildFigure(c);
  return { errors: s.errors, scene: s, c };
};
const P = { p: frame({ box: [15, 5, 60, 35], x: { range: ['0 s', '10 s'] }, y: { range: ['0 dB', '30 dB'] } }) };

describe('frames and units', () => {
  it('says a plot frame needs ranges instead of a JavaScript error', async () => {
    const { errors } = await run({ frames: { p: frame({ box: [15, 5, 60, 35] } as never) }, objects: { ax: axes({ frame: 'p' } as never) } });
    expect(errors.join('\n')).toMatch('要写 x 的范围');
    expect(errors.join('\n')).not.toMatch('Cannot use');
  });
  it('refuses % data on a dB axis and dB data on a plain axis', async () => {
    const pct = { d: csv('t,a\n1,10\n2,20\n', { columns: { t: 's', a: '%' } }) };
    const r1 = await run({ data: pct, frames: P, objects: { l: dataLine({ frame: 'p', data: 'd', x: 't', y: 'a' }) } });
    expect(r1.errors.join('\n')).toMatch('坐标轴是 dB');
    const db = { d: csv('t,a\n1,10\n2,20\n', { columns: { t: 's', a: 'dB' } }) };
    const plain = { p: frame({ box: [15, 5, 60, 35], x: { range: ['0 s', '10 s'] }, y: { range: [0, 30] } }) };
    const r2 = await run({ data: db, frames: plain, objects: { l: dataLine({ frame: 'p', data: 'd', x: 't', y: 'a' }) } });
    expect(r2.errors.join('\n')).toMatch('对数电平');
    const r3 = await run({ data: db, frames: P, objects: { l: dataLine({ frame: 'p', data: 'd', x: 't', y: 'a' }) } });
    expect(r3.errors).toEqual([]);
    const r4 = await run({ frames: { p: frame({ box: [15, 5, 60, 35], x: { range: ['0 s', '1 s'] }, y: { range: ['0 dB', '50 %'] } }) }, objects: {} });
    expect(r4.errors.join('\n')).toMatch('一端是 dB');
    const r5 = await run({ frames: P, objects: { ax: axes({ frame: 'p', x: { unit: 's' }, y: { unit: '%' } }) } });
    expect(r5.errors.join('\n')).toMatch('range 写的是 dB');
  });
});

describe('axes with a title and no numbers', () => {
  it('put the title just off the box', async () => {
    const f = { p: frame({ box: [15, 5, 60, 35], x: { range: [0, 1] }, y: { range: [0, 1] } }) };
    const { scene } = await run({ frames: f, objects: { ax: axes({ frame: 'p', x: { ticks: [], title: 'Time' }, y: { ticks: [], title: 'Loss' } }) } });
    const t = scene!.texts!.find((x) => x.id === 'ax' && x.box.y0 > 40)!;
    // 0.5 mm + 1 mm below the box edge at y = 40, less half the line width
    expect(t.box.y0 - 40).toBeGreaterThan(1.2);
    expect(t.box.y0 - 40).toBeLessThan(1.8);
  });
});

describe('a data line growing over time', () => {
  const d = { d: csv('t,y\n0,0\n2,10\n4,20\n6,30\n', { columns: { t: 's', y: 'dB' } }) };
  it('ends where the line reaches x = upto, on the segment', async () => {
    const { scene, errors } = await run({ data: d, frames: P, objects: { l: dataLine({ frame: 'p', data: 'd', x: 't', y: 'y', upto: '3 s' } as never) } });
    expect(errors).toEqual([]);
    const path = scene!.items.filter((i) => i.id === 'l').map((i) => i.d).join('');
    const nums = path.match(/-?[\d.]+/g)!.map(Number);
    // x = 3 s → 15 + 60 × 0.3 = 33 mm; y = 15 dB → 40 − 35 × 0.5 = 22.5 mm
    expect(nums.slice(-2)).toEqual([33, 22.5]);
  });
  it('wants x in order', async () => {
    const bad = { d: csv('t,y\n0,0\n4,20\n2,10\n', { columns: { t: 's', y: 'dB' } }) };
    const { errors } = await run({ data: bad, frames: P, objects: { l: dataLine({ frame: 'p', data: 'd', x: 't', y: 'y', upto: '2 s' } as never) } });
    expect(errors.join('\n')).toMatch('从小到大');
  });
});

describe('an arc with a radius in mm in a plot frame', () => {
  it('is round on the page', async () => {
    const { errors, scene } = await run({ frames: P, objects: { a: arc({ frame: 'p', center: ['5 s', '15 dB'], r: '4 mm', from: '0 deg', to: '90 deg' }) } });
    expect(errors).toEqual([]);
    expect(scene!.items.find((i) => i.id === 'a')!.d).toBe('M49 22.5A4 4 0 0 0 45 18.5');
  });
});

describe('scene3d spheres and bonds', () => {
  const parts = {
    A: { shape: 'sphere', at: ['0 cm', '0 cm', '0 cm'], radius: '0.5 cm' },
    B: { shape: 'sphere', at: ['2 cm', '0 cm', '0 cm'], radius: '0.3 cm' },
    ab: { shape: 'bond', from: 'A', to: 'B', radius: '0.1 cm' },
  };
  it('draws a sphere as a circle of radius r × scale, with a highlight', async () => {
    const { errors, scene } = await run({ objects: { m: { type: 'scene3d', origin: ['40 mm', '25 mm'], scale: '1 cm = 10 mm', view: 'isometric', parts } as never } });
    expect(errors).toEqual([]);
    const circles = scene!.items.filter((i) => i.id === 'm' && /A5 5 /.test(i.d ?? ''));
    expect(circles).toHaveLength(1);
    expect(scene!.items.some((i) => i.id === 'm' && i.stroke === 'none' && /A2\.25 2\.25 /.test(i.d ?? ''))).toBe(true);
  });
  it('refuses a bond to a part that is not a sphere, or between touching spheres', async () => {
    const bad = { ...parts, ab: { shape: 'bond', from: 'A', to: 'X', radius: '0.1 cm' } };
    const r1 = await run({ objects: { m: { type: 'scene3d', origin: ['40 mm', '25 mm'], scale: '1 cm = 10 mm', parts: bad } as never } });
    expect(r1.errors.join('\n')).toMatch('键要连两个球');
    const near = { ...parts, B: { ...parts.B, at: ['0.8 cm', '0 cm', '0 cm'] } };
    const r2 = await run({ objects: { m: { type: 'scene3d', origin: ['40 mm', '25 mm'], scale: '1 cm = 10 mm', parts: near } as never } });
    expect(r2.errors.join('\n')).toMatch(/相接或重叠|相交/);
  });
});

describe('maps', () => {
  it('can be facets, one projection per panel', async () => {
    const { errors, c } = await run({
      size: { width: 120, height: 50, unit: 'mm' },
      layout: { cols: [1, 1], cells: { a: [0, 0], b: [0, 1] } },
      facets: { m: { groups: ['w', 'e'], cells: ['a', 'b'], frame: { projection: { name: 'laea' }, lon: ['-10 deg', '30 deg'], lat: ['35 deg', '60 deg'] },
        over: { frame: { e: { lon: ['10 deg', '50 deg'] } } }, objects: { land: geo({ source: 'natural-earth:countries', fill: '#dddddd' } as never) } } },
    } as never);
    expect(errors).toEqual([]);
    expect(Object.keys(c.asset.frames ?? {})).toEqual(expect.arrayContaining(['m·w', 'm·e']));
  });
  it('suggest a page height that fills the cell, checked by laying the figure out again', async () => {
    const { c } = await run({
      size: { width: 80, height: 80, unit: 'mm' },
      layout: { cells: { a: [0, 0] } },
      frames: { m: frame({ cell: 'a', projection: { name: 'laea' }, lon: ['-10 deg', '30 deg'], lat: ['35 deg', '60 deg'] } as never) },
      objects: { land: geo({ frame: 'm', source: 'natural-earth:countries' } as never) },
    } as never);
    const note = c.layout!.notes.find((s) => s.includes('地图坐标系 m'))!;
    expect(note).toMatch('已按这个高度重新排版核对');
    const H = Number(/改为 ([\d.]+) mm/.exec(note)![1]);
    const again = await run({
      size: { width: 80, height: H, unit: 'mm' },
      layout: { cells: { a: [0, 0] } },
      frames: { m: frame({ cell: 'a', projection: { name: 'laea' }, lon: ['-10 deg', '30 deg'], lat: ['35 deg', '60 deg'] } as never) },
      objects: { land: geo({ frame: 'm', source: 'natural-earth:countries' } as never) },
    } as never);
    expect(again.c.layout!.notes.filter((s) => s.includes('空出'))).toEqual([]);
    void PT;
  });
});

describe('a point mixing an anchor and a page coordinate', () => {
  it('works on the page frame, which has no ranges', async () => {
    const { errors, scene } = await run({ objects: {
      n: node({ at: ['50 mm', '20 mm'], text: 'n', width: 10, height: 8 }),
      l: line({ from: ['20 mm', '18 mm'], to: ['n.left', '18 mm'], arrow: 'end' }),
    } });
    expect(errors).toEqual([]);
    expect(scene!.anchors['l.end']).toEqual([45, 18]);
  });
});

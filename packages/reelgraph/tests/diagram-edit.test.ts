/**
 * Editing diagrams (phase 3): dependencies, dragging by solving for a parameter,
 * moving literal coordinates, scans over time and parameter ranges, pointOn, repeat.
 * Expected values are computed here from the physics, not taken from the engine.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildFigure,
  buildScene,
  circle,
  compileDiagram,
  diagram,
  frame,
  holds,
  inside,
  line,
  markFaceSourcesSet,
  param,
  pointOn,
  prepareDiagram,
  repeat,
  setFaceSources,
  type DiagramAsset,
} from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { run, scanRange, scanTime } from '../src/core/diagram/scan';
import { dragCandidates, dragTo, literalMove, startDrag } from '../src/core/diagram/solve';
import { damped } from '../../../examples/figures/damped';
import { incline } from '../../../examples/figures/incline';
import { oscillator } from '../../../examples/figures/spring';
import { track } from '../../../examples/figures/track';

beforeAll(() => {
  setFaceSources(nodeFaceSources(import.meta.url));
  markFaceSourcesSet();
});

async function compiled(asset: DiagramAsset) {
  const c = compileDiagram(asset);
  expect(c.errors).toEqual([]);
  await prepareDiagram(c);
  return c;
}

/** The oscillator with other ranges. */
const variant = (changes: { A?: object; L0?: object }): DiagramAsset => ({
  ...oscillator,
  params: {
    ...oscillator.params,
    A: { ...oscillator.params!.A, ...changes.A },
    L0: { ...oscillator.params!.L0, ...changes.L0 },
  },
});

const OMEGA = Math.sqrt(20 / 0.5);

describe('dependencies', () => {
  it('knows which parameters and objects every object depends on', async () => {
    const c = await compiled(oscillator);
    expect(new Set(c.info.block.params)).toEqual(new Set(['L0', 'A', 'phi', 'k', 'm']));
    expect(c.info.block.usesTime).toBe(true);
    expect(c.info.spring.uses).toEqual(['block']);
    expect(new Set(c.info.spring.params)).toEqual(new Set(['L0', 'A', 'phi', 'k', 'm']));
    expect(c.info.wall.params).toEqual([]);
    expect(c.info.law.params).toEqual([]);
    expect(new Set(c.info.period.params)).toEqual(new Set(['k', 'm'])); // through {T in s}
    expect(c.info.period.usesTime).toBe(false);
    // holds('L0 - A > 1 cm') depends on L0 and A only, not on time
    expect(c.checkInfo[1]).toMatchObject({ objects: [], usesTime: false });
    expect(new Set(c.checkInfo[1].params)).toEqual(new Set(['L0', 'A']));
  });

  it('offers non-fixed parameters as drag candidates, hint first', async () => {
    const c = await compiled(oscillator);
    expect(dragCandidates(c, 'block')[0]).toBe('L0'); // read directly by center
    expect(dragCandidates(c, 'block')).toContain('A');
    expect(dragCandidates(c, 'wall')).toEqual([]);
    const hinted = await compiled({ ...oscillator, objects: { ...oscillator.objects, block: { ...oscillator.objects.block, drag: 'A' } } });
    expect(dragCandidates(hinted, 'block')[0]).toBe('A');
    expect(compileDiagram({ ...oscillator, objects: { ...oscillator.objects, block: { ...oscillator.objects.block, drag: 'omega' } } }).errors.join()).toMatch(/drag/);
  });
});

describe('dragging', () => {
  it('solves a linear dependency exactly and writes the parameter, not a coordinate', async () => {
    const c = await compiled(oscillator);
    const s = startDrag(c, { object: 'block', anchor: 'center', param: 'A', t: 0 });
    const [x, y] = buildScene(c, 0).anchors['block.center'];
    // at t = 0, x = A: 1 cm of A moves the block 7 mm
    const r = dragTo(s, [x + 7, y + 3]);
    expect(r).toMatchObject({ param: 'A', status: 'ok' });
    expect(r.value).toBe(0.04);
    expect(r.message).toBe('振幅 A = 4.0 cm');
    // 4.2 mm → 0.6 cm → 3.6 cm, exactly on the 0.001 m step
    expect(dragTo(s, [x + 4.2, y]).value).toBe(0.036);
  });

  it('stops at min and max', async () => {
    const c = await compiled(oscillator);
    const s = startDrag(c, { object: 'block', anchor: 'center', param: 'A', t: 0 });
    const [x, y] = buildScene(c, 0).anchors['block.center'];
    expect(dragTo(s, [x + 50, y])).toMatchObject({ value: 0.04, status: 'max', message: '已到上限 4.0 cm' });
    expect(dragTo(s, [x - 50, y])).toMatchObject({ value: 0, status: 'min' });
  });

  it('says when the position does not depend on the parameter at this moment', async () => {
    const c = await compiled(oscillator);
    const t = Math.PI / 2 / OMEGA; // cos(ωt) = 0: x does not change with A
    const s = startDrag(c, { object: 'block', anchor: 'center', param: 'A', t });
    const [x, y] = buildScene(c, t).anchors['block.center'];
    const r = dragTo(s, [x + 10, y]);
    expect(r.status).toBe('independent');
    expect(r.value).toBe(0.03);
    expect(r.message).toMatch(/与 振幅 A 无关/);
  });

  it('stops where a check would start to fail, and goes through when told to', async () => {
    // A may go up to 6 cm here, but L0 - A > 1 cm with L0 = 6 cm needs A < 5 cm
    const c = await compiled(variant({ A: { max: 0.06 } }));
    const s = startDrag(c, { object: 'block', anchor: 'center', param: 'A', t: 0 });
    const [x, y] = buildScene(c, 0).anchors['block.center'];
    const r = dragTo(s, [x + 7 * 2.5, y]); // asks for A = 5.5 cm
    expect(r.status).toBe('blocked');
    expect(r.value).toBe(0.049); // the last value on the 1 mm step where the check holds
    expect(r.blockedBy?.message).toBe('最大压缩时弹簧不被压穿');
    const through = dragTo(s, [x + 7 * 2.5, y], { ignoreChecks: true });
    expect(through.value).toBe(0.055);
    expect(through.failing.map((f) => f.message)).toContain('最大压缩时弹簧不被压穿');
  });

  it('solves non-linear dependencies and stays on the branch it is on', async () => {
    const pend = diagram({
      label: 'pendulum',
      size: { width: 100, height: 100, unit: 'mm' },
      params: { theta: param(0, 'deg', { min: -180, max: 180 }), L: param(40, 'mm', { fixed: true }) },
      objects: { rod: line({ from: ['50 mm', '20 mm'], to: ['50 mm + L * sin(theta)', '20 mm + L * cos(theta)'] }) },
    });
    const c = await compiled(pend);
    const s = startDrag(c, { object: 'rod', anchor: 'end', param: 'theta', t: 0 });
    const want = (deg: number): [number, number] => [50 + 40 * Math.sin((deg * Math.PI) / 180), 20 + 40 * Math.cos((deg * Math.PI) / 180)];
    // precision for a 360° range: 0.1°
    expect(dragTo(s, want(30)).value).toBe(30);
    expect(dragTo(s, want(30)).residual).toBeLessThan(1e-9);
    // a target off the circle: the nearest point of the circle
    const r = dragTo(s, [50 + 10 * Math.sin(Math.PI / 4), 20 + 10 * Math.cos(Math.PI / 4)]);
    expect(r.value).toBe(45);
    // walk continuously past ±180°: no jump to the other end of the range
    let last = 0;
    for (let deg = 0; deg <= 179; deg += 7) {
      const v = dragTo(s, want(deg)).value;
      expect(Math.abs(v - last)).toBeLessThanOrEqual(7.05);
      last = v;
    }
  });

  it('moves objects without parameters by rewriting their literal coordinates', async () => {
    const c = await compiled(oscillator);
    // law: ['9.2 cm', '-1.6 cm'] in a 1 cm = 7 mm frame with y up
    expect(literalMove(c, 'law', [7, 7])).toEqual({ changes: { at: ['10.2 cm', '-2.6 cm'] } });
    // wall: from [0, '-0.4 cm'] → the bare 0 gets the frame's unit
    expect(literalMove(c, 'wall', [3.5, 0])).toEqual({ changes: { from: ['0.5 cm', '-0.4 cm'], to: ['0.5 cm', '3.2 cm'] } });
    expect(literalMove(c, 'spring', [1, 0])).toMatchObject({ error: expect.stringMatching(/to/) });
    const d = await compiled(damped);
    // page coordinates: mm, rounded to 0.01 mm
    expect(literalMove(d, 'legendData', [1.234, -0.5])).toEqual({ changes: { at: ['87.23 mm', '13.5 mm'] } });
    expect(literalMove(d, 'axes', [1, 1])).toMatchObject({ error: expect.stringMatching(/坐标系/) });
  });
});

describe('scans', () => {
  it('finds nothing wrong in the example as it is', async () => {
    const c = await compiled(oscillator);
    const times = Array.from({ length: 25 }, (_, i) => (i / 24) * 2);
    const range = run(scanRange(c, { times }));
    expect(range.failures).toEqual([]);
    expect(range.unbounded).toEqual([]);
    expect(range.samples).toBe(1 + 2 * 5 + 64);
    expect(run(scanTime(c, { from: 0, to: 2 })).failures).toEqual([]);
  });

  it('passes for every example over its whole ranges', async () => {
    for (const asset of [oscillator, damped, incline, track]) {
      const scan = run(scanRange(await compiled(asset), { times: [asset.at ?? 0] }));
      expect(scan.failures.map((f) => `${asset.label}: ${f.where} ${f.check.message}`)).toEqual([]);
    }
  });

  it('finds the crushed spring of the original ranges (A up to 5 cm, L0 down to 4 cm)', async () => {
    const c = await compiled(variant({ A: { max: 0.05 }, L0: { min: 0.04 } }));
    const range = run(scanRange(c, { times: [0] }));
    const crushed = range.failures.find((f) => f.check.message === '最大压缩时弹簧不被压穿')!;
    expect(crushed).toBeDefined();
    // it really fails there
    expect(crushed.values.L0 - crushed.values.A).toBeLessThanOrEqual(0.01 + 1e-12);
    expect(crushed.where).toMatch(/弹簧原长 L0 = .* cm、振幅 A = .* cm|振幅 A = .* cm、弹簧原长 L0 = .* cm/);
    // the same result every run
    expect(run(scanRange(c, { times: [0] })).failures).toEqual(range.failures);
  });

  it('reports the first time a check fails, to 1 ms', async () => {
    // a dot swinging: x = 50 mm − A sin(ωt), ω = 2π rad/s; it first leaves the page on the left
    const c = await compiled(
      diagram({
        label: 'swing',
        size: { width: 100, height: 40, unit: 'mm' },
        params: { A: param(48, 'mm', { min: 0, max: 48 }), omega: param(6.283185307179586, 'rad/s', { fixed: true }) },
        objects: { dot: circle({ center: ['50 mm - A * sin(omega * t)', '20 mm'], r: '5 mm' }) },
        checks: [inside(['dot'])],
      }),
    );
    expect(buildScene(c, 0).checks[0].ok).toBe(true);
    const out = run(scanTime(c, { from: 0, to: 1 })).failures[0];
    // left edge 50 − 48 sin(2πt) − 5 − half the 0.5 pt stroke reaches 0
    const half = (0.5 * 25.4) / 72 / 2;
    const tTrue = Math.asin((50 - 5 - half) / 48) / (2 * Math.PI);
    expect(out.check.kind).toBe('inside');
    expect(out.t).toBeGreaterThanOrEqual(tTrue - 1e-9);
    expect(out.t - tTrue).toBeLessThanOrEqual(1e-3);
  });

  it('finds a failure narrower than the time between samples', async () => {
    // A = 45.2 mm: the dot is off the page only for 36 ms around t = 0.25 s; 7 samples are 167 ms apart
    const c = await compiled(
      diagram({
        label: 'dip',
        size: { width: 100, height: 40, unit: 'mm' },
        params: { A: param(45.2, 'mm', { min: 0, max: 48 }) },
        objects: { dot: circle({ center: ['50 mm - A * sin(2 * pi * t / 1 s)', '20 mm'], r: '5 mm' }) },
        checks: [inside(['dot'])],
      }),
    );
    const half = (0.5 * 25.4) / 72 / 2;
    const tTrue = Math.asin((50 - 5 - half) / 45.2) / (2 * Math.PI);
    for (const samples of [6, 7, 120]) {
      const [out] = run(scanTime(c, { from: 0, to: 1, samples })).failures;
      expect(out, `${samples} samples`).toBeDefined();
      expect(out.t).toBeGreaterThanOrEqual(tTrue - 1e-9);
      expect(out.t - tTrue).toBeLessThanOrEqual(1e-3);
    }
  });

  it('lists parameters in checks that have no range', async () => {
    const c = await compiled(
      diagram({
        label: 'u',
        size: { width: 50, height: 50, unit: 'mm' },
        params: { a: param(1, 'cm') },
        objects: { dot: circle({ center: ['a', '10 mm'], r: '1 mm' }) },
        checks: [holds('a < 3 cm'), inside(['dot'])],
      }),
    );
    expect(run(scanRange(c, { times: [0] })).unbounded).toEqual(['a']);
  });
});

describe('pointOn and repeat', () => {
  const track = (s: number, n = 3) =>
    diagram({
      label: 'p',
      size: { width: 120, height: 60, unit: 'mm' },
      params: { s: param(s, '', { min: 0, max: 1 }), n: param(n, '', { min: 0, max: 6, step: 1 }) },
      objects: {
        rail: line({ from: ['10 mm', '50 mm'], to: ['110 mm', '10 mm'] }),
        ball: circle({ center: pointOn('rail', 's'), r: '2 mm' }),
        posts: repeat({ of: circle({ center: ['10 mm', '55 mm'], r: '1 mm' }), count: 'n', step: ['5 mm', 0] }),
      },
    });

  it('places a point at a fraction of the outline length', async () => {
    const c = await compiled(track(0.25));
    const [x, y] = buildScene(c).anchors['ball.center'];
    expect(x).toBeCloseTo(10 + 0.25 * 100, 12);
    expect(y).toBeCloseTo(50 - 0.25 * 40, 12);
    expect(c.info.ball.uses).toEqual(['rail']);
    expect(c.info.ball.params).toEqual(['s']);
  });

  it('drags a point along its path continuously', async () => {
    const c = await compiled(track(0.25));
    const s = startDrag(c, { object: 'ball', anchor: 'center', param: 's', t: 0 });
    // a target beside the rail: the nearest point on it
    const r = dragTo(s, [60 + 4, 30 + 10]); // the normal through (60, 30) is along (0.371, 0.928)
    const u = (60 - 10) / 100;
    const along = (4 * 100 - 10 * 40) / (100 * 100 + 40 * 40); // projection of the offset on the rail
    expect(r.value).toBeCloseTo(u + along, 3);
  });

  it('repeats a shape count times with anchors name_k', async () => {
    const c = await compiled(track(0.5, 4));
    const scene = buildScene(c);
    expect(scene.anchors['posts.center']).toEqual([10, 55]);
    expect(scene.anchors['posts.center_3']).toEqual([25, 55]);
    expect(scene.anchors['posts.center_4']).toBeUndefined();
    expect(scene.items.filter((i) => i.id === 'posts')).toHaveLength(4);
    expect(buildScene(c, 0, { n: 2.5 }).errors.join()).toMatch(/整数/);
  });
});

describe('strobe figures', () => {
  it('overlays the moments, earlier ones fainter, still objects once', async () => {
    const c = await compiled({ ...oscillator, snapshots: { at: ['0 s', 'T/4', 'T/2'] } });
    const fig = buildFigure(c);
    const blocks = fig.items.filter((i) => i.id.split('@')[0] === 'block' && i.d);
    // x = A cos(ωt): +A, 0, −A → centre 12 + 700 (L0 + x + 1 cm)
    const centre = (i: (typeof blocks)[number]) => Number(/translate\(([-\d.]+)/.exec(i.transform!)![1]);
    expect(blocks.map((b) => b.id)).toEqual(['block@0', 'block@1', 'block']);
    expect(blocks.map(centre)).toEqual([82, 61, 40]);
    expect(blocks.map((b) => Math.round((b.opacity ?? 1) * 1e4) / 1e4)).toEqual([0.3, 0.65, 1]);
    expect(fig.items.filter((i) => i.id === 'wall')).toHaveLength(1);
    expect(fig.items.filter((i) => i.id.startsWith('wall@'))).toHaveLength(0);
    expect(fig.checks.every((r) => r.ok)).toBe(true);
    expect(compileDiagram({ ...oscillator, snapshots: { at: ['0 s'] } }).errors.join()).toMatch(/2 到 12/);
    expect(compileDiagram({ ...oscillator, snapshots: { at: ['0 s', '2 cm'] } }).errors.join()).toMatch(/snapshots\.at\[1\]/);
  });
});

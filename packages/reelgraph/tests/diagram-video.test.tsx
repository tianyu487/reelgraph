/**
 * Diagrams in videos (phase 4): the layer's time (start, speed), parameters animated
 * by keyframes, and the guarantee that a video frame draws exactly the static figure
 * of the same moment.
 */
import { renderToString } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildScene, compileDiagram, markFaceSourcesSet, prepareDiagram, sceneToSvg, setFaceSources, type DiagramAsset } from '../src/core/diagram';
import { nodeFaceSources } from '../src/core/diagram/fonts-node';
import { frameAt, layerProblems, overridesAt, timeAt, timingOf } from '../src/core/diagram/layer';
import { run, scanTime } from '../src/core/diagram/scan';
import { paramsAt } from '../src/core/pose';
import type { Layer } from '../src/core/types';
import { oscillator } from '../../../examples/figures/spring';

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

const layer = (extra: Partial<Layer> = {}): Layer => ({ asset: 'osc', x: 0, y: 0, w: 1200, h: 600, ...extra });

describe('layer time', () => {
  it('maps layer frames to diagram time with a start and a speed', () => {
    const timing = timingOf({ ...oscillator, at: 0.5 }, layer({ time: { speed: 0.25 } }));
    expect(timing).toEqual({ from: 0.5, speed: 0.25 });
    expect(timeAt(timing, 30, 30)).toBe(0.75); // one video second = a quarter of a diagram second
    expect(frameAt(timing, 0.75, 30)).toBe(30);
    expect(timingOf(oscillator, layer({ time: { from: 2 } }))).toEqual({ from: 2, speed: 1 });
    expect(timingOf(oscillator)).toEqual({ from: 0, speed: 1 });
  });

  it('animates parameters with the keyframes and their easing', () => {
    const l = layer({ keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.03 }, ease: 'linear' }, 90: { x: 10 } } });
    expect(paramsAt(l, 0)).toEqual({ A: 0 });
    expect(paramsAt(l, 30)).toEqual({ A: 0.015 });
    expect(paramsAt(l, 75)).toEqual({ A: 0.03 }); // holds after its last keyframe
    const eased = layer({ keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.03 } } } }); // default inOutCubic
    expect(paramsAt(eased, 15)!.A).toBeCloseTo(0.03 * 4 * 0.25 ** 3, 15);
    expect(overridesAt(l, { from: 0, speed: 0.5 }, 0.25, 30)).toEqual({ A: 0.0075 }); // diagram 0.25 s at half speed = video 0.5 s = frame 15
  });

  it('reports keyframes on things that are not free parameters, values out of range, and bad speeds', async () => {
    const c = await compiled(oscillator);
    const bad = layerProblems(
      c,
      layer({ time: { speed: 0 }, keyframes: { 0: { params: { omega: 1, g: 2, A: 0.05 } }, 30: { params: { k: 10 } } } }),
    );
    expect(bad.errors.join('\n')).toMatch(/time\.speed 必须是正数/);
    expect(bad.errors.join('\n')).toMatch(/omega 不是这个图示的参数/);
    expect(bad.errors.join('\n')).toMatch(/g 不是这个图示的参数/);
    expect(bad.warnings).toEqual(['图层第 0 帧关键帧里 A = 5.0 cm，超出取值范围 0.0 cm – 4.0 cm']);
    expect(layerProblems(c, layer({ keyframes: { 0: { params: { A: 0.01 } } } }))).toEqual({ errors: [], warnings: [] });
  });

  it('checks over time use the keyframed values, and checks on animated parameters count as changing with time', async () => {
    // A may go to 6 cm; animated linearly 0 → 6 cm over 60 frames, it crushes the spring from A = 5 cm on
    const c = await compiled({ ...oscillator, params: { ...oscillator.params, A: { ...oscillator.params!.A, max: 0.06 } } });
    const l = layer({ keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.06 }, ease: 'linear' } } });
    const timing = timingOf(oscillator, l);
    const scan = run(scanTime(c, { from: 0, to: 2, overridesAt: (t) => overridesAt(l, timing, t, 30), animated: ['A'] }));
    const crushed = scan.failures.find((f) => f.check.message === '最大压缩时弹簧不被压穿')!;
    expect(crushed).toBeDefined();
    expect(crushed.t).toBeGreaterThanOrEqual(50 / 30 - 1e-9); // A = 5 cm at frame 50
    expect(crushed.t - 50 / 30).toBeLessThanOrEqual(1e-3);
    // without the animation nothing fails
    expect(run(scanTime(c, { from: 0, to: 2 })).failures).toEqual([]);
  });
});

describe('a video frame is the static figure of the same moment', () => {
  it('draws the same geometry in a layer (slow motion) as the static export at that time', async () => {
    const { VideoView } = await import('../src/core/view');
    const c = await compiled(oscillator);
    const doc = {
      name: 'test',
      width: 1200,
      height: 600,
      fps: 30,
      assets: { osc: oscillator },
      scenes: { s: { duration: 90, layers: { fig: layer({ time: { from: 0.1, speed: 0.25 } }) } } },
      sequence: ['s'],
      tracks: {},
    };
    for (const frame of [0, 17, 45, 89]) {
      const t = 0.1 + (0.25 * frame) / 30;
      const html = renderToString(<VideoView doc={doc as never} frame={frame} components={{}} />);
      const fromVideo = [...html.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
      const staticSvg = sceneToSvg(buildScene(c, t), { text: 'outline' });
      const fromStatic = [...staticSvg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
      expect(fromVideo.length).toBeGreaterThan(10);
      expect(fromVideo, `frame ${frame}`).toEqual(fromStatic);
    }
  });
});

describe('the project check (run after every AI edit) checks diagrams', () => {
  const project = (asset: DiagramAsset, extra: Partial<Layer> = {}) => ({
    doc: {
      name: 'test',
      width: 1280,
      height: 720,
      fps: 30,
      assets: { osc: asset },
      scenes: { s: { duration: 120, layers: { fig: layer(extra) } } },
      sequence: ['s'],
      tracks: {},
    },
    components: {},
  });

  it('passes a correct diagram', async () => {
    const { checkProject } = await import('../src/server/check');
    const r = await checkProject(project(oscillator, { time: { speed: 0.5 } }) as never);
    expect(r.errors).toEqual([]);
  });

  it('reports a range in which the figure is wrong, with the parameter values, so the model can fix it', async () => {
    const { checkProject } = await import('../src/server/check');
    const bad = { ...oscillator, params: { ...oscillator.params, A: { ...oscillator.params!.A, max: 0.05 }, L0: { ...oscillator.params!.L0, min: 0.04 } } };
    const r = await checkProject(project(bad) as never);
    expect(r.errors.join('\n')).toMatch(/图示 osc：在取值范围内检查未通过（checks\[1\]）：.*L0 = .* cm.*A = .* cm|A = .* cm.*L0 = .* cm/);
    expect(r.errors.join('\n')).toMatch(/最大压缩时弹簧不被压穿。请缩小这些参数的取值范围/);
  });

  it('reports compile errors, layer problems and failures over the layer time', async () => {
    const { checkProject } = await import('../src/server/check');
    const broken = { ...oscillator, objects: { ...oscillator.objects, block: { ...oscillator.objects.block, center: [5, '1 cm'] } } };
    expect((await checkProject(project(broken as DiagramAsset) as never)).errors.join('\n')).toMatch(/图示 osc：objects\.block\.center/);
    const keyed = await checkProject(project(oscillator, { keyframes: { 0: { params: { omega: 1 } } } }) as never);
    expect(keyed.errors.join('\n')).toMatch(/场景 s 的图层 fig 的关键帧里的 omega 不是这个图示的参数/);
    // A animated past the crushing point (and past its range)
    const wide = { ...oscillator, params: { ...oscillator.params, A: { ...oscillator.params!.A, max: 0.06 } } };
    const r = await checkProject(project(wide, { keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.06 }, ease: 'linear' } } }) as never);
    expect(r.errors.join('\n')).toMatch(/场景 s 的图层 fig：图示 osc 在 t = 1\.66\d s 起检查未通过（checks\[1\]）：最大压缩时弹簧不被压穿/);
  });
});

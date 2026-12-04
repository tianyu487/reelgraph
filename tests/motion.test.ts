import { describe, expect, it } from 'vitest';
import { resolveDoc } from '../src/core/patch';
import { poseAt } from '../src/core/pose';
import { activeScenes, audioClips, locate, sequenceEntries, totalFrames } from '../src/core/timeline';
import type { Layer, VideoDoc } from '../src/core/types';

const layer = (extra: Partial<Layer> = {}): Layer => ({ asset: 'a', x: 100, y: 50, w: 200, h: 100, ...extra });

describe('keyframes', () => {
  it('leaves a layer without keyframes exactly where it is', () => {
    expect(poseAt(layer({ rotation: 15 }), 40)).toEqual({ x: 100, y: 50, w: 200, h: 100, rotation: 15, opacity: 1, scale: 1 });
  });

  it('moves between two keyframes and holds outside them', () => {
    const l = layer({ keyframes: { 10: { x: 0 }, 30: { x: 400, ease: 'linear' } } });
    expect(poseAt(l, 0).x).toBe(0); // before the first keyframe
    expect(poseAt(l, 10).x).toBe(0);
    expect(poseAt(l, 20).x).toBe(200);
    expect(poseAt(l, 30).x).toBe(400);
    expect(poseAt(l, 99).x).toBe(400); // after the last keyframe
  });

  it('animates each property between the keyframes that mention it', () => {
    const l = layer({
      keyframes: {
        0: { x: 0, opacity: 0 },
        10: { opacity: 1, ease: 'linear' }, // says nothing about x
        20: { x: 100, ease: 'linear' },
      },
    });
    const mid = poseAt(l, 10);
    expect(mid.x).toBe(50); // x runs 0 -> 20, unaffected by the keyframe at 10
    expect(mid.opacity).toBe(1);
    expect(poseAt(l, 5).opacity).toBe(0.5);
    expect(mid.y).toBe(50); // never keyframed: the layer's own value
  });

  it('uses the easing of the keyframe it is heading to; "hold" jumps on arrival', () => {
    const eased = layer({ keyframes: { 0: { x: 0 }, 20: { x: 100, ease: 'outCubic' } } });
    expect(poseAt(eased, 10).x).toBeCloseTo(87.5); // 1 - (1 - 0.5)^3
    const held = layer({ keyframes: { 0: { x: 0 }, 20: { x: 100, ease: 'hold' } } });
    expect(poseAt(held, 19).x).toBe(0);
    expect(poseAt(held, 20).x).toBe(100);
    const smooth = layer({ keyframes: { 0: { x: 0 }, 20: { x: 100 } } });
    expect(poseAt(smooth, 10).x).toBeCloseTo(50); // default inOutCubic is symmetric
    expect(poseAt(smooth, 5).x).toBeLessThan(25);
  });

  it('keeps a hand-moved keyframe when the code is regenerated, and drops malformed ones', () => {
    const code = doc();
    code.scenes.a.layers.t.keyframes = { 0: { x: 0 }, 30: { x: 400 } };
    const { doc: merged } = resolveDoc(code, {
      scenes: { a: { layers: { t: { keyframes: { 30: { x: 250 }, soon: { x: 1 }, 45: 'nope' } } } } },
    });
    expect(merged.scenes.a.layers.t.keyframes).toEqual({ 0: { x: 0 }, 30: { x: 250 } });
  });
});

function doc(): VideoDoc {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    assets: { a: { type: 'text', text: 'hi' }, voice: { type: 'audio', src: '/v.mp3' } },
    scenes: {
      a: { duration: 90, layers: { t: layer() } },
      b: { duration: 60, transition: { type: 'fade', duration: 20 }, layers: { v: { asset: 'voice', x: 0, y: 0, w: 0, h: 0 } } },
      c: { duration: 20, transition: { type: 'slideLeft', duration: 40 }, layers: {} },
    },
    sequence: ['a', 'b', 'c'],
    tracks: {},
  };
}

describe('transitions', () => {
  it('overlaps scenes and shortens the video by the overlap', () => {
    const entries = sequenceEntries(doc());
    expect(entries.map((e) => [e.id, e.start, e.overlap, e.transition])).toEqual([
      ['a', 0, 0, null],
      ['b', 70, 20, 'fade'], // starts 20 frames before a ends
      ['c', 120, 10, 'slideLeft'], // asked for 40, limited to half of the shorter scene
    ]);
    expect(totalFrames(doc())).toBe(140); // 90 + 60 + 20 - 20 - 10
  });

  it('has two scenes on screen during a transition, each at its own frame', () => {
    const d = doc();
    expect(activeScenes(d, 69).map((s) => s.entry.id)).toEqual(['a']);
    expect(activeScenes(d, 70).map((s) => [s.entry.id, s.frame])).toEqual([['a', 70], ['b', 0]]);
    expect(activeScenes(d, 89).map((s) => [s.entry.id, s.frame])).toEqual([['a', 89], ['b', 19]]);
    expect(activeScenes(d, 90).map((s) => s.entry.id)).toEqual(['b']);
    expect(locate(d, 75)).toEqual({ id: 'b', frame: 5 }); // the incoming scene owns the frame
    expect(activeScenes(d, 9999).map((s) => [s.entry.id, s.frame])).toEqual([['c', 19]]);
  });

  it('never shows more than two scenes at once, however long the transitions are', () => {
    const d = doc();
    d.scenes.b.transition = { type: 'fade', duration: 500 };
    d.scenes.c.transition = { type: 'fade', duration: 500 };
    for (let f = 0; f < totalFrames(d); f++) expect(activeScenes(d, f).length).toBeLessThanOrEqual(2);
  });

  it('ignores a transition on the first scene and on hard cuts', () => {
    const d = doc();
    d.scenes.a.transition = { type: 'fade' };
    delete d.scenes.b.transition;
    expect(sequenceEntries(d).map((e) => e.overlap)).toEqual([0, 0, 10]);
  });

  it('moves the sound of a scene along with it', () => {
    const clip = audioClips(doc()).find((c) => c.id === 'b/v')!;
    expect(clip.at).toBeCloseTo(70 / 30);
  });

  it('drops what is left of a transition the code removed', () => {
    const code = doc();
    delete code.scenes.b.transition;
    const { doc: merged } = resolveDoc(code, { scenes: { b: { transition: { duration: 30 } } } });
    expect(merged.scenes.b.transition).toBeUndefined();
  });
});

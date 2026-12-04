import { describe, expect, it } from 'vitest';
import { audioLayer, track } from '../src/core/define';
import { resolveDoc } from '../src/core/patch';
import { audioClips, mediaGain, mediaTime } from '../src/core/timeline';
import type { VideoDoc } from '../src/core/types';

const doc = (): VideoDoc => ({
  width: 1280,
  height: 720,
  fps: 30,
  assets: {
    title: { type: 'text', text: 'Hello' },
    clip: { type: 'video', src: '/clip.mp4' },
    voice: { type: 'audio', src: '/voice.mp3' },
    music: { type: 'audio', src: '/music.mp3' },
  },
  scenes: {
    a: { duration: 90, layers: { title: { asset: 'title', x: 0, y: 0, w: 100, h: 100 } } },
    b: {
      duration: 120,
      layers: {
        clip: { asset: 'clip', x: 0, y: 0, w: 640, h: 360, start: 30, duration: 60, media: { from: 2, volume: 0.5 } },
        voice: audioLayer('voice', { start: 15, fadeOut: 0.5 }),
      },
    },
    draft: { duration: 60, layers: { voice: audioLayer('voice') } },
  },
  sequence: ['a', 'b'],
  tracks: { music: track('music', { volume: 0.4, fadeIn: 1, fadeOut: 2 }) },
});

describe('audioClips', () => {
  it('places every sound on the final timeline, in seconds', () => {
    const clips = audioClips(doc());
    expect(clips.map((c) => c.id)).toEqual(['b/clip', 'b/voice', 'music']);

    // scene b starts after scene a (90 frames = 3s); the clip starts 30 frames into it
    expect(clips[0]).toMatchObject({ src: '/clip.mp4', at: 4, from: 2, duration: 2, volume: 0.5 });
    // no duration given: plays until the scene ends
    expect(clips[1]).toMatchObject({ src: '/voice.mp3', at: 3.5, from: 0, duration: 3.5, volume: 1, fadeOut: 0.5 });
    // a track spans the whole video
    expect(clips[2]).toMatchObject({ src: '/music.mp3', at: 0, duration: 7, volume: 0.4, fadeIn: 1, fadeOut: 2 });
  });

  it('leaves out draft scenes, silent layers and layers without a file', () => {
    const d = doc();
    d.scenes.b.layers.clip.media = { volume: 0 };
    (d.assets.voice as { src: string }).src = '';
    expect(audioClips(d).map((c) => c.id)).toEqual(['music']);
  });

  it('keeps a track inside the video when its range runs past the end', () => {
    const d = doc();
    d.tracks!.music = track('music', { start: 180, duration: 900 });
    expect(audioClips(d).at(-1)).toMatchObject({ at: 6, duration: 1 });
  });
});

describe('media timing', () => {
  it('aims at the middle of a frame, offset by the source start', () => {
    expect(mediaTime(undefined, 0, 30)).toBeCloseTo(0.5 / 30);
    expect(mediaTime({ from: 2 }, 30, 30)).toBeCloseTo(3 + 0.5 / 30);
  });

  it('applies volume and both fades', () => {
    const media = { volume: 0.8, fadeIn: 1, fadeOut: 1 };
    expect(mediaGain(media, 14, 300, 30)).toBeCloseTo(0.4); // halfway through the fade in
    expect(mediaGain(media, 150, 300, 30)).toBeCloseTo(0.8);
    expect(mediaGain(media, 285, 300, 30)).toBeCloseTo(0.4); // halfway through the fade out
    expect(mediaGain(undefined, 0, 300, 30)).toBe(1);
  });
});

describe('tracks under a canvas patch', () => {
  it('keeps a manual volume change when the code is regenerated', () => {
    const { doc: merged } = resolveDoc(doc(), { tracks: { music: { media: { volume: 0.2 } } } });
    expect(merged.tracks!.music.media).toEqual({ volume: 0.2, fadeIn: 1, fadeOut: 2 });
  });

  it('shelves a track edit when the code no longer has the track', () => {
    const code = doc();
    delete code.tracks!.music;
    const { doc: merged, orphans } = resolveDoc(code, { tracks: { music: { media: { volume: 0.2 } } } });
    expect(merged.tracks).toEqual({});
    expect(orphans).toEqual([['tracks', 'music']]);
  });

  it('drops a track whose asset is not a sound', () => {
    const { doc: merged } = resolveDoc(doc(), { tracks: { bad: { asset: 'title' } } });
    expect(merged.tracks!.bad).toBeUndefined();
  });
});

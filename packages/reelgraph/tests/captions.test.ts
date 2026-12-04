import { describe, expect, it } from 'vitest';
import { cueAt, formatSrt, parseCaptions } from '../src/core/captions';
import { captions, track } from '../src/core/define';
import { resolveDoc } from '../src/core/patch';
import { captionCues, sequenceEntries } from '../src/core/timeline';
import type { VideoDoc } from '../src/core/types';

const SRT = `1
00:00:00,500 --> 00:00:02,000
Hello <i>there</i>

2
00:00:02,500 --> 00:00:04,250
Two lines
of text
`;

const VTT = `WEBVTT

NOTE made by hand

intro
00:01.000 --> 00:02.500 align:center
First

01:00:00.000 --> 01:00:01.000
An hour in
`;

describe('reading subtitle files', () => {
  it('reads SubRip', () => {
    expect(parseCaptions(SRT)).toEqual([
      { start: 0.5, end: 2, text: 'Hello there' },
      { start: 2.5, end: 4.25, text: 'Two lines\nof text' },
    ]);
  });

  it('reads WebVTT: header, notes, cue names and settings are skipped; hours are optional', () => {
    expect(parseCaptions(VTT)).toEqual([
      { start: 1, end: 2.5, text: 'First' },
      { start: 3600, end: 3601, text: 'An hour in' },
    ]);
  });

  it('survives Windows line endings and a byte-order mark', () => {
    expect(parseCaptions('﻿' + SRT.replace(/\n/g, '\r\n'))).toHaveLength(2);
  });

  it('writes SubRip that it can read back', () => {
    const cues = parseCaptions(SRT);
    expect(parseCaptions(formatSrt(cues))).toEqual(cues);
    expect(formatSrt([{ start: 3661.5, end: 3662, text: 'x' }])).toContain('01:01:01,500 --> 01:01:02,000');
  });
});

describe('subtitle assets', () => {
  const asset = captions(SRT);

  it('stores lines by start time in milliseconds', () => {
    expect(asset.cues).toEqual({ 500: { end: 2, text: 'Hello there' }, 2500: { end: 4.25, text: 'Two lines\nof text' } });
  });

  it('finds the line for a moment, and nothing in the gaps', () => {
    expect(cueAt(asset, 0.2)).toBeNull();
    expect(cueAt(asset, 0.5)?.text).toBe('Hello there');
    expect(cueAt(asset, 1.99)?.text).toBe('Hello there');
    expect(cueAt(asset, 2)).toBeNull();
    expect(cueAt(asset, 3)?.text).toBe('Two lines\nof text');
  });
});

const doc = (): VideoDoc => ({
  width: 1280,
  height: 720,
  fps: 30,
  assets: {
    whole: captions([
      { start: 1, end: 3, text: 'over the cut' },
      { start: 4, end: 20, text: 'runs past the end' },
    ]),
    local: captions([{ start: 0, end: 1, text: 'in scene b' }]),
    title: { type: 'text', text: 'x' },
  },
  scenes: {
    a: { duration: 90, layers: {} },
    b: {
      duration: 90,
      transition: { type: 'fade', duration: 30 },
      layers: { sub: { asset: 'local', x: 0, y: 0, w: 100, h: 50, start: 15 } },
    },
  },
  sequence: ['a', 'b'],
  tracks: { subs: track('whole') },
});

describe('subtitles on the final timeline', () => {
  it('moves the lines of a scene with the scene and keeps track lines where they are', () => {
    const d = doc();
    expect(sequenceEntries(d)[1].start).toBe(60); // b starts at 2s because of the transition
    expect(captionCues(d)).toEqual([
      { start: 1, end: 3, text: 'over the cut' },
      { start: 2.5, end: 3.5, text: 'in scene b' }, // 2s + 0.5s layer start
      { start: 4, end: 5, text: 'runs past the end' }, // cut at the end of the 5s video
    ]);
  });

  it('keeps a corrected line when the code is regenerated, and drops half a line', () => {
    const { doc: merged } = resolveDoc(doc(), {
      assets: { whole: { cues: { 1000: { text: 'fixed typo' }, 7000: { text: 'the code no longer has this line' } } } },
    });
    const cues = (merged.assets.whole as { cues: object }).cues;
    expect(cues).toEqual({ 1000: { end: 3, text: 'fixed typo' }, 4000: { end: 20, text: 'runs past the end' } });
  });

  it('accepts subtitles as a whole-video track but not, say, a text asset', () => {
    const { doc: merged } = resolveDoc(doc(), { tracks: { bad: { asset: 'title' } } });
    expect(Object.keys(merged.tracks!)).toEqual(['subs']);
  });
});

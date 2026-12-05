import { beforeEach, describe, expect, it } from 'vitest';
import type { VideoDoc } from '../src/core/types';
import {
  alignLayers,
  duplicateLayers,
  groupLayers,
  groupMembers,
  init,
  keepManual,
  patchToSave,
  selectedLayerIds,
  takeCodeValue,
  setLocked,
  toggleLayerSelection,
  undo,
  ungroupLayers,
  useEditor,
} from '../src/editor/store';

const doc = (): VideoDoc => ({
  width: 1000,
  height: 500,
  fps: 30,
  assets: { t: { type: 'text', text: 'x' } },
  scenes: {
    s: {
      duration: 60,
      layers: {
        a: { asset: 't', x: 0, y: 0, w: 100, h: 50 },
        b: { asset: 't', x: 300, y: 100, w: 100, h: 50 },
        c: { asset: 't', x: 600, y: 200, w: 100, h: 50 },
      },
    },
  },
  sequence: ['s'],
  tracks: {},
});

const layers = () => useEditor.getState().doc.scenes.s.layers;
const picked = () => selectedLayerIds(useEditor.getState().selection, 's');

beforeEach(() => init(doc(), {}, {}, 'browser'));

describe('groups', () => {
  it('puts layers in a new group and selects it', () => {
    expect(groupLayers('s', ['a', 'b'])).toBe('g1');
    expect(layers().a.group).toBe('g1');
    expect(layers().b.group).toBe('g1');
    expect(picked().sort()).toEqual(['a', 'b']);
    expect(groupMembers(useEditor.getState().doc.scenes.s, 'b').sort()).toEqual(['a', 'b']);
    expect(groupLayers('s', ['c'])).toBeNull(); // one layer is not a group
  });

  it('Shift-click adds or removes the whole group; Alt+Shift just the one layer', () => {
    groupLayers('s', ['a', 'b']);
    useEditor.setState({ selection: { kind: 'layer', sceneId: 's', layerId: 'c' } });
    toggleLayerSelection('s', 'a');
    expect(picked().sort()).toEqual(['a', 'b', 'c']);
    toggleLayerSelection('s', 'b');
    expect(picked()).toEqual(['c']);
    toggleLayerSelection('s', 'a', true);
    expect(picked().sort()).toEqual(['a', 'c']);
  });

  it('copies of a group become a new group', () => {
    groupLayers('s', ['a', 'b']);
    duplicateLayers('s', ['a', 'b']);
    const copies = picked();
    expect(copies).toHaveLength(2);
    expect(copies.map((id) => layers()[id].group)).toEqual(['g2', 'g2']);
    expect(layers().a.group).toBe('g1');
  });

  it('ungrouping dissolves the whole group, and undo brings it back', () => {
    groupLayers('s', ['a', 'b', 'c']);
    ungroupLayers('s', ['b']);
    expect(Object.values(layers()).every((l) => l.group === undefined)).toBe(true);
    undo();
    expect(layers().c.group).toBe('g1');
  });
});

describe('locking', () => {
  it('keeps locked layers out of aligning', () => {
    setLocked('s', ['b'], true);
    alignLayers('s', ['a', 'b', 'c'], 'top');
    expect(layers().a.y).toBe(0);
    expect(layers().b.y).toBe(100); // locked: unchanged
    expect(layers().c.y).toBe(0);
  });

  it('copies are never locked, and unlocking removes the field', () => {
    setLocked('s', ['a'], true);
    duplicateLayers('s', ['a']);
    expect(layers()[picked()[0]].locked).toBeUndefined();
    setLocked('s', ['a'], false);
    expect(layers().a).not.toHaveProperty('locked');
  });
});

import { updateCue } from '../src/editor/store';

describe('moving subtitle lines', () => {
  const withLines = (): VideoDoc => ({
    ...doc(),
    assets: {
      ...doc().assets,
      subs: { type: 'captions', cues: { 0: { end: 1, text: 'one' }, 2000: { end: 3, text: 'two' } } },
    },
  });

  it('moves a line to a new key and keeps its text', () => {
    init(withLines(), {}, {}, 'browser');
    expect(updateCue('subs', '0', { start: 0.5, end: 1.5 })).toBe('500');
    const cues = (useEditor.getState().doc.assets.subs as { cues: object }).cues;
    expect(cues).toEqual({ 500: { end: 1.5, text: 'one' }, 2000: { end: 3, text: 'two' } });
  });

  it('refuses to land exactly on another line instead of replacing it', () => {
    init(withLines(), {}, {}, 'browser');
    expect(updateCue('subs', '0', { start: 2 })).toBe('0');
    expect(Object.keys((useEditor.getState().doc.assets.subs as { cues: object }).cues)).toEqual(['0', '2000']);
  });
});

describe('code changed a value that was adjusted by hand', () => {
  it('asks which to keep; until then the manual value stays; both answers resolve it', () => {
    // an edit made against x = 0
    init(doc(), {}, { scenes: { s: { layers: { a: { x: 50 } } } } }, 'browser');
    const saved = patchToSave();
    expect(saved.$codeAtEdit).toEqual({ 'scenes/s/layers/a/x': 0 });
    expect(useEditor.getState().conflicts).toEqual([]);

    // the code (an AI, or the user in video.tsx) moves a to x = 30
    const code2 = doc();
    code2.scenes.s.layers.a.x = 30;
    init(code2, {}, saved, 'browser');
    expect(useEditor.getState().conflicts).toEqual([{ path: ['scenes', 's', 'layers', 'a', 'x'], was: 0, now: 30, manual: 50 }]);
    expect(layers().a.x).toBe(50); // nothing changes by itself

    keepManual(['scenes', 's', 'layers', 'a', 'x']);
    expect(useEditor.getState().conflicts).toEqual([]);
    expect(layers().a.x).toBe(50);
    expect(patchToSave().$codeAtEdit).toEqual({ 'scenes/s/layers/a/x': 30 });

    init(code2, {}, saved, 'browser');
    takeCodeValue(['scenes', 's', 'layers', 'a', 'x']);
    expect(useEditor.getState().conflicts).toEqual([]);
    expect(layers().a.x).toBe(30);
    expect(patchToSave()).toEqual({});
    undo();
    expect(layers().a.x).toBe(50); // one undo step
  });

  it('a later edit of the same value does not hide the conflict', () => {
    const code2 = doc();
    code2.scenes.s.layers.a.x = 30;
    init(code2, {}, { scenes: { s: { layers: { a: { x: 50 } } } }, $codeAtEdit: { 'scenes/s/layers/a/x': 0 } }, 'browser');
    expect(useEditor.getState().conflicts).toHaveLength(1);
    alignLayers('s', ['a', 'b'], 'left');
    expect(useEditor.getState().conflicts.map((c) => c.path.join('/'))).toContain('scenes/s/layers/a/x');
  });
});

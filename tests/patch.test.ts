import { describe, expect, it } from 'vitest';
import { combinePatches, diff, mergePatch, resolveDoc } from '../src/core/patch';
import type { VideoDoc } from '../src/core/types';

const base = (): VideoDoc => ({
  width: 1280,
  height: 720,
  fps: 30,
  assets: {
    title: { type: 'text', text: 'Hello' },
    logo: { type: 'image', src: '/logo.svg' },
  },
  scenes: {
    intro: {
      duration: 90,
      layers: {
        title: { asset: 'title', x: 100, y: 100, w: 800, h: 200, style: { fontSize: 80, color: '#fff' } },
        logo: { asset: 'logo', x: 0, y: 0, w: 100, h: 100 },
      },
    },
    outro: { duration: 60, layers: {} },
  },
  sequence: ['intro', 'outro'],
});

describe('diff + mergePatch', () => {
  it('round-trips: merging the diff onto the base gives the edited document', () => {
    const edited = base();
    edited.scenes.intro.layers.title.x = 240;
    edited.scenes.intro.layers.title.style!.fontSize = 96;
    delete edited.scenes.intro.layers.logo;
    edited.assets.note = { type: 'text', text: 'added by hand' };
    edited.sequence = ['outro', 'intro'];

    const patch = diff(base(), edited);
    expect(mergePatch(base(), patch)).toEqual(edited);
  });

  it('records only the fields that changed', () => {
    const edited = base();
    edited.scenes.intro.layers.title.x = 240;
    expect(diff(base(), edited)).toEqual({ scenes: { intro: { layers: { title: { x: 240 } } } } });
  });

  it('returns undefined when nothing changed', () => {
    expect(diff(base(), base())).toBeUndefined();
  });

  it('records a removal as null', () => {
    const edited = base();
    delete edited.scenes.intro.layers.logo;
    expect(diff(base(), edited)).toEqual({ scenes: { intro: { layers: { logo: null } } } });
  });
});

describe('regenerating the code under a canvas patch', () => {
  const patch = { scenes: { intro: { layers: { title: { x: 240 } } } } };

  it('keeps the manual edit and picks up every other change from the new code', () => {
    const next = base();
    next.scenes.intro.layers.title.x = 50; // the code moved it too: the hand edit wins
    next.scenes.intro.layers.title.y = 300; // untouched by hand: follows the code
    next.scenes.intro.layers.title.style!.fontSize = 120;
    next.assets.title = { type: 'text', text: 'Rewritten' };

    const { doc, orphans } = resolveDoc(next, patch);
    const layer = doc.scenes.intro.layers.title;
    expect(layer.x).toBe(240);
    expect(layer.y).toBe(300);
    expect(layer.style!.fontSize).toBe(120);
    expect(doc.assets.title).toEqual({ type: 'text', text: 'Rewritten' });
    expect(orphans).toEqual([]);
  });

  it('shelves edits whose element the code deleted, instead of rendering half a layer', () => {
    const next = base();
    delete next.scenes.intro.layers.title;

    const { doc, orphans, orphanPatch } = resolveDoc(next, patch);
    expect(doc.scenes.intro.layers.title).toBeUndefined();
    expect(orphans).toEqual([['scenes', 'intro', 'layers', 'title']]);
    expect(orphanPatch).toEqual(patch);
  });

  it('brings a shelved edit back when the element returns under the same id', () => {
    const removed = base();
    delete removed.scenes.intro.layers.title;
    const shelved = resolveDoc(removed, patch);
    const saved = combinePatches(shelved.orphanPatch, diff(removed, shelved.doc) ?? {});

    const { doc, orphans } = resolveDoc(base(), saved);
    expect(doc.scenes.intro.layers.title.x).toBe(240);
    expect(orphans).toEqual([]);
  });

  it('drops scenes from the playback order when the code no longer has them', () => {
    const next = base();
    delete next.scenes.outro;
    next.sequence = ['intro'];
    const { doc } = resolveDoc(next, { sequence: ['outro', 'intro'] });
    expect(doc.sequence).toEqual(['intro']);
  });

  it('never mutates the code document', () => {
    const code = base();
    const snapshot = JSON.stringify(code);
    resolveDoc(code, { scenes: { intro: { layers: { ghost: { x: 1 } } } }, assets: { title: null } });
    expect(JSON.stringify(code)).toBe(snapshot);
  });

  it('removes layers whose asset was deleted by hand', () => {
    const { doc } = resolveDoc(base(), { assets: { logo: null } });
    expect(doc.scenes.intro.layers.logo).toBeUndefined();
    expect(doc.scenes.intro.layers.title).toBeDefined();
  });
});

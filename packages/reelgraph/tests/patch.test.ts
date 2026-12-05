import { describe, expect, it } from 'vitest';
import { CODE_AT_EDIT, combinePatches, diff, findConflicts, joinCanvas, mergePatch, resolveDoc, splitCanvas, updateRecord } from '../src/core/patch';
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

describe('what the code said when a manual edit was made', () => {
  const moved = { scenes: { intro: { layers: { title: { x: 240 } } } } };

  it('is kept beside the patch in canvas.json and is not part of the patch', () => {
    const file = joinCanvas(moved, { 'scenes/intro/layers/title/x': 100 });
    expect(file[CODE_AT_EDIT]).toEqual({ 'scenes/intro/layers/title/x': 100 });
    expect(splitCanvas(file)).toEqual({ patch: moved, record: { 'scenes/intro/layers/title/x': 100 } });
    expect(resolveDoc(base(), file).doc).toEqual(resolveDoc(base(), moved).doc); // ignored when drawing
    expect(joinCanvas(moved, {})).toBe(moved);
  });

  it('records the code value at the first edit and keeps it until the user decides', () => {
    const r1 = updateRecord({}, moved, base());
    expect(r1).toEqual({ 'scenes/intro/layers/title/x': 100 });
    // the code moves the title to 120; the record still says 100
    const code2 = base();
    code2.scenes.intro.layers.title.x = 120;
    expect(updateRecord(r1, moved, code2)).toEqual(r1);
    // an edit the code had nothing for is recorded as null; edits that are gone are dropped
    const added = { assets: { note: { type: 'text', text: 'by hand' } } };
    expect(updateRecord(r1, added, base())).toEqual({ 'assets/note': null });
  });

  it('reports edits whose code value has changed since', () => {
    const record = updateRecord({}, moved, base());
    expect(findConflicts(base(), moved, record)).toEqual([]);
    const code2 = base();
    code2.scenes.intro.layers.title.x = 120;
    expect(findConflicts(code2, moved, record)).toEqual([{ path: ['scenes', 'intro', 'layers', 'title', 'x'], was: 100, now: 120, manual: 240 }]);
    // the code now says the same as the manual edit: the edit disappears from the patch, no conflict
    const code3 = base();
    code3.scenes.intro.layers.title.x = 240;
    expect(findConflicts(code3, diff(code3, resolveDoc(code3, moved).doc) ?? {}, record)).toEqual([]);
  });
});

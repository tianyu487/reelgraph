import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { bakeSource, printValue } from '../scripts/bake-core.mjs';
import * as helpers from '../src/core/define';
import { diff, listChanges, mergePatch, resolveDoc, type Patch } from '../src/core/patch';
import type { VideoDoc } from '../src/core/types';

/** Runs a video.tsx-like source the way the app would and returns the document it defines. */
function evaluate(source: string): VideoDoc {
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const exports: { default?: { doc: VideoDoc } } = {};
  new Function('exports', 'require', js)(exports, (id: string) => (id === 'reelgraph' ? helpers : {}));
  return { ...exports.default!.doc, tracks: exports.default!.doc.tracks ?? {} };
}

/** Bakes a canvas patch into a source and reports what is left over. */
function bake(source: string, patch: Patch) {
  const base = evaluate(source);
  const final = resolveDoc(base, patch).doc;
  const changes = listChanges(diff(base, final) ?? {}, base);
  const result = bakeSource({ source, base, final, changes });
  const rebuilt = evaluate(result.source);
  return { ...result, final, rebuilt, left: listChanges(diff(rebuilt, final) ?? {}, rebuilt).map((c) => c.path.join('/')) };
}

const SOURCE = `
import { defineVideo, layer, scene, text } from 'reelgraph';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
const heading = { fontSize: 52, color: '#fff' } as const;
const backdrop = layer('bg', { x: 0, y: 0, w: 1280, h: 720, z: -1 });

export default defineVideo({
  width: 1280,
  height: 720,
  fps: FPS,
  assets: {
    bg: text(''),
    title: text('Hello', { label: 'Title' }),
    note: text('Note'),
  },
  scenes: {
    intro: scene({
      duration: sec(3),
      background: '#000',
      layers: {
        backdrop,
        title: layer('title', {
          x: 96, y: 200, w: 800, h: 120,
          style: { fontSize: 92, color: '#fff' },
          start: sec(0.5),
          keyframes: { 0: { x: 96 }, [sec(1)]: { x: 400, ease: 'outBack' } },
        }),
        note: layer('note', { x: 96, y: 400, w: 800, h: 60, style: heading }),
      },
    }),
    outro: scene({ duration: 60, transition: { type: 'fade', duration: sec(0.5) }, layers: {} }),
  },
  sequence: ['intro', 'outro'],
});
`;

describe('printValue', () => {
  it('writes values the way they are written by hand', () => {
    expect(printValue({ x: 1, 'font-size': "it's", 30: [1, 'a'], nested: { ok: true } })).toBe(
      "{ 30: [1, 'a'], x: 1, 'font-size': 'it\\'s', nested: { ok: true } }",
    );
  });
});

describe('baking canvas edits into the source', () => {
  it('rewrites single values in place and leaves the rest of the file untouched', () => {
    const r = bake(SOURCE, {
      assets: { title: { text: 'Hi there', label: 'Headline' } },
      scenes: { intro: { background: '#123456', layers: { title: { x: 150, style: { fontSize: 100 } } } } },
      sequence: ['outro', 'intro'],
    });
    expect(r.left).toEqual([]);
    expect(r.kept).toEqual([]);
    expect(r.source).toContain("title: text('Hi there', { label: 'Headline' })");
    expect(r.source).toContain('x: 150, y: 200, w: 800, h: 120,');
    expect(r.source).toContain("style: { fontSize: 100, color: '#fff' }");
    expect(r.source).toContain("sequence: ['outro', 'intro']");
    // everything that was not edited is still written exactly as before
    expect(r.source).toContain('start: sec(0.5),');
    expect(r.source).toContain("[sec(1)]: { x: 400, ease: 'outBack' }");
    expect(r.source.split('\n').length).toBe(SOURCE.split('\n').length);
  });

  it('replaces an expression by the number it now is, but only that one', () => {
    const r = bake(SOURCE, { scenes: { intro: { duration: 100 }, outro: { transition: { type: 'wipe' } } } });
    expect(r.left).toEqual([]);
    expect(r.source).toContain('duration: 100,');
    expect(r.source).toContain("transition: { type: 'wipe', duration: sec(0.5) }");
  });

  it('adds and removes properties', () => {
    const r = bake(SOURCE, {
      scenes: {
        intro: { layers: { title: { opacity: 0.5, start: null }, note: { rotation: 10 } } },
        outro: { transition: null, label: 'End' },
      },
    });
    expect(r.left).toEqual([]);
    expect(r.rebuilt.scenes.intro.layers.title).not.toHaveProperty('start');
    expect(r.source).toContain("note: layer('note', { x: 96, y: 400, w: 800, h: 60, style: heading, rotation: 10 })");
    expect(r.source).toContain("outro: scene({ duration: 60, layers: {}, label: 'End' })");
  });

  it('writes a layer out again when the change sits behind a shared constant, a shorthand or a computed key', () => {
    const r = bake(SOURCE, {
      scenes: {
        intro: {
          layers: {
            note: { style: { fontSize: 60 } }, // style: heading  (shared constant)
            backdrop: { opacity: 0.5 }, //         backdrop,       (shorthand for a shared layer)
            title: { keyframes: { 30: { x: 500 } } }, // [sec(1)]  (key only known at run time)
          },
        },
      },
    });
    expect(r.left).toEqual([]);
    expect(r.source).toContain("style: { fontSize: 60, color: '#fff' }");
    expect(r.source).toContain("backdrop: layer('bg', { x: 0, y: 0, w: 1280, h: 720, opacity: 0.5, z: -1 })");
    expect(r.rebuilt.scenes.intro.layers.title.keyframes).toEqual({ 0: { x: 96 }, 30: { x: 500, ease: 'outBack' } });
    // the shared constants themselves are untouched, so other users of them are too
    expect(r.source).toContain("const heading = { fontSize: 52, color: '#fff' } as const;");
    expect(r.source).toContain("const backdrop = layer('bg', { x: 0, y: 0, w: 1280, h: 720, z: -1 });");
    // unchanged parts of a rewritten layer keep their original text
    expect(r.source).toContain('start: sec(0.5)');
  });

  it('adds elements made on the canvas, with the imports they need, and removes deleted ones', () => {
    const r = bake(SOURCE, {
      assets: {
        note: null,
        logo: { type: 'image', src: '/logo.png', label: 'Logo' },
        music: { type: 'audio', src: '/m.mp3' },
        subs: { type: 'captions', cues: { 500: { end: 2, text: 'Hi' } } },
      },
      scenes: {
        intro: { layers: { note: null, logo: { asset: 'logo', x: 10, y: 10, w: 100, h: 100, enter: 'fade' } } },
        extra: { duration: 45, layers: { t: { asset: 'title', x: 0, y: 0, w: 10, h: 10 } } },
      },
      tracks: { music: { asset: 'music', media: { volume: 0.5 } }, subs: { asset: 'subs', y: 40 } },
      sequence: ['intro', 'extra', 'outro'],
    });
    expect(r.left).toEqual([]);
    expect(r.source).toContain("logo: image('/logo.png', { label: 'Logo' })");
    expect(r.source).toContain("logo: layer('logo', { x: 10, y: 10, w: 100, h: 100, enter: 'fade' })");
    expect(r.source).toContain("music: track('music', { volume: 0.5 })");
    expect(r.source).toContain("subs: track('subs', { y: 40 })");
    expect(r.source).toMatch(/import \{ audio, captions, defineVideo, image, layer, scene, text, track \} from 'reelgraph';/);
    expect(r.source).not.toContain("note: text('Note')");
    expect(Object.keys(r.rebuilt.scenes)).toEqual(['intro', 'outro', 'extra']);
  });

  it('leaves alone what it cannot find and says why; the video still comes out the same', () => {
    const generated = SOURCE.replace(
      "    outro: scene({ duration: 60, transition: { type: 'fade', duration: sec(0.5) }, layers: {} }),",
      "    ...Object.fromEntries(['a', 'b'].map((id) => [id, scene({ duration: 30, layers: {} })])),",
    ).replace("sequence: ['intro', 'outro']", "sequence: ['intro', 'a', 'b']");
    const patch = { scenes: { a: { duration: 90 }, intro: { background: '#111' } }, width: 1920 };
    const r = bake(generated, patch);
    expect(r.left).toEqual(['scenes/a/duration']); // scene "a" is produced by code, not written out
    expect(r.kept.map((k) => k.path.join('/'))).toEqual(['scenes/a/duration']);
    expect(r.kept[0].reason).toMatch(/展开|运行时/);
    expect(r.source).toContain("background: '#111'");
    expect(r.source).toContain('width: 1920,');
    // code + leftover patch is exactly the video that was asked for
    expect(mergePatch(r.rebuilt, diff(r.rebuilt, r.final))).toEqual(r.final);
  });

  it('does nothing to a file without defineVideo', () => {
    const r = bakeSource({ source: 'export default 1;', base: {}, final: {}, changes: [{ path: ['width'], value: 2 }] });
    expect(r.source).toBe('export default 1;');
    expect(r.kept).toHaveLength(1);
  });
});

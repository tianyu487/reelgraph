/**
 * Your video. Write it here (or let an AI coding agent write it, see AGENTS.md),
 * then open the editor with `npm run dev` and adjust things by hand.
 *
 * Manual edits are saved in canvas.json, not in this file, so this file can be
 * rewritten without losing them. Keep the ids (the keys below) stable for that.
 */
import { captions, component, defineVideo, layer, scene, text, track } from 'reelgraph';
import { Counter } from './components/Counter';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
const BG = '#0e1116';

export default defineVideo({
  name: 'My video',
  width: 1280,
  height: 720,
  fps: FPS,
  components: { Counter },

  assets: {
    title: text('Hello, ReelGraph'),
    subtitle: text('Edit video.tsx, or drag things around in the editor.'),
    counter: component('Counter', { to: 87, suffix: '%', label: 'of this video was written in code' }),
    subs: captions([
      { start: 0.5, end: 3, text: 'Subtitles are a node too' },
      { start: 3.6, end: 6.2, text: 'Wired to the output, they run over the whole video' },
    ]),
  },

  scenes: {
    intro: scene({
      label: 'Intro',
      duration: sec(3.5),
      background: BG,
      layers: {
        title: layer('title', {
          x: 96, y: 230, w: 1088, h: 120,
          style: { fontSize: 88, fontWeight: 800 },
          enter: 'fadeUp',
          // Keyframes: frame number (from when the layer appears) -> what changes.
          keyframes: { 0: { scale: 0.96 }, [sec(3)]: { scale: 1, ease: 'linear' } },
        }),
        subtitle: layer('subtitle', {
          x: 96, y: 370, w: 1088, h: 60,
          style: { fontSize: 32, color: '#a9b1c3' },
          start: sec(0.5),
          enter: 'fade',
        }),
      },
    }),

    number: scene({
      label: 'Number',
      duration: sec(3.5),
      background: BG,
      transition: { type: 'slideLeft', duration: sec(0.5) },
      layers: {
        counter: layer('counter', { x: 96, y: 160, w: 1088, h: 300, start: sec(0.3) }),
      },
    }),
  },

  sequence: ['intro', 'number'],

  tracks: {
    subs: track('subs'),
  },
});

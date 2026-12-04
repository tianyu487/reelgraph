/**
 * Parametric diagrams: the figures for papers are in spring.ts, damped.ts,
 * incline.ts and track.ts. This video shows them; `npm run figures` exports them as SVG and PDF.
 */
import { defineVideo, layer, scene } from 'reelgraph';
import { damped } from './damped';
import { incline } from './incline';
import { oscillator } from './spring';
import { track } from './track';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
const full = { x: 40, y: 20, w: 1200, h: 680 };

export default defineVideo({
  name: '参数化图示',
  width: 1280,
  height: 720,
  fps: FPS,
  assets: { oscillator, damped, incline, track },
  scenes: {
    spring: scene({ label: '弹簧振子', duration: sec(4), background: '#ffffff', layers: { figure: layer('oscillator', full) } }),
    damping: scene({ label: '阻尼振动', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('damped', full) } }),
    slope: scene({ label: '斜面受力', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('incline', full) } }),
    apparatus: scene({ label: '斜轨与光电门', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('track', full) } }),
  },
  sequence: ['spring', 'damping', 'slope', 'apparatus'],
});

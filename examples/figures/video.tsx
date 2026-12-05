/**
 * Parametric diagrams: the figures for papers are in spring.ts, damped.ts,
 * incline.ts, track.ts, pendulum.ts (a differential equation) and fitting.ts (a
 * least-squares fit). This video shows them; `npm run figures` exports them as SVG, PDF and PNG.
 */
import { defineVideo, layer, scene } from 'reelgraph';
import { damped } from './damped';
import { fitting } from './fitting';
import { incline } from './incline';
import { pendulum } from './pendulum';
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
  assets: { oscillator, damped, incline, track, pendulum, fitting },
  scenes: {
    // half speed; the amplitude grows from 0 to 3 cm over the first 2 seconds (60 frames)
    spring: scene({
      label: '弹簧振子',
      duration: sec(4),
      background: '#ffffff',
      layers: {
        figure: layer('oscillator', {
          ...full,
          time: { speed: 0.5 },
          keyframes: { 0: { params: { A: 0 } }, 60: { params: { A: 0.03 }, ease: 'outCubic' } },
        }),
      },
    }),
    damping: scene({ label: '阻尼振动', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('damped', full) } }),
    slope: scene({ label: '斜面受力', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('incline', full) } }),
    apparatus: scene({ label: '斜轨与光电门', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('track', full) } }),
    // the pendulum swings in real time, from its own t = 0
    swing: scene({ label: '大角度单摆', duration: sec(4), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('pendulum', full) } }),
    fit: scene({ label: '阻尼振动拟合', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('fitting', full) } }),
  },
  sequence: ['spring', 'damping', 'slope', 'apparatus', 'swing', 'fit'],
});

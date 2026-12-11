/**
 * Parametric diagrams: the figures for papers are in spring.ts, damped.ts,
 * incline.ts, track.ts, pendulum.ts (a differential equation), fitting.ts (a
 * least-squares fit) and the data plots bode.ts (log axes, twin axis), histogram.ts,
 * decay.ts (error bands), field.ts (heat map, contours, colour bar) and panels.ts (a four-panel
 * figure: fit with confidence band, residuals, box plots, a broken axis), micrograph.ts (fluorescence
 * images with a scale bar and a magnified region), kinetics.ts (curves named at their ends, a callout), stats.ts (significance brackets with
 * P values computed from the data), protocol.ts (a pipeline of boxes and arrows, an experimental timeline) and workflow.ts (icons from
 * Bioicons joined by arrows, credited in the figure). This video shows them; `npm run figures` exports them as SVG, PDF and PNG.
 */
import { defineVideo, layer, scene } from 'reelgraph';
import { bode } from './bode';
import { damped } from './damped';
import { explode } from './explode';
import { decay } from './decay';
import { field } from './field';
import { fitting } from './fitting';
import { histogram } from './histogram';
import { incline } from './incline';
import { kinetics } from './kinetics';
import { micrograph } from './micrograph';
import { multipanel } from './panels';
import { pendulum } from './pendulum';
import { europe } from './map';
import { protocol } from './protocol';
import { workflow } from './workflow';
import { stats } from './stats';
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
  assets: { oscillator, damped, explode, incline, track, pendulum, fitting, bode, histogram, decay, field, multipanel, micrograph, kinetics, stats, protocol, workflow, europe },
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
    swing: scene({ label: '大角度单摆', duration: sec(4), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('pendulum', { ...full, time: { from: 0 } }) } }),
    fit: scene({ label: '阻尼振动拟合', duration: sec(3), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('fitting', full) } }),
    bodePlot: scene({ label: '伯德图', duration: sec(2), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('bode', full) } }),
    hist: scene({ label: '直方图', duration: sec(2), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('histogram', full) } }),
    bands: scene({ label: '衰减与置信带', duration: sec(2), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('decay', full) } }),
    potential: scene({ label: '电偶极子的电势', duration: sec(2), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('field', full) } }),
    grid: scene({ label: '组图', duration: sec(2), background: '#ffffff', transition: { type: 'fade' }, layers: { figure: layer('multipanel', full) } }),
  },
  sequence: ['spring', 'damping', 'slope', 'apparatus', 'swing', 'fit', 'bodePlot', 'hist', 'bands', 'potential', 'grid'],
});

import { diagram, frame, param, plot } from 'reelgraph/diagram';

/** The title card's curve: a damped wave drawn by ReelGraph across the dark background (tEnd is keyframed). */
export const titleWave = diagram({
  label: '片头曲线',
  alt: '一条从左到右画出的阻尼波形，作为片头装饰。',
  size: { width: 160, height: 30, unit: 'mm' },
  params: { tEnd: param(10, 's', { min: 0.05, max: 10 }) },
  frames: { w: frame({ box: [2, 3, 156, 24], x: { range: ['0 s', '10 s'] }, y: { range: ['-1.1 cm', '1.1 cm'] } }) },
  objects: {
    wave: plot({ frame: 'w', var: 'u', fn: '1 cm * exp(-0.18 s^-1 * u) * cos(2.4 rad/s * u)', range: ['0 s', 'tEnd'], stroke: 'orange', width: 2 }),
  },
});

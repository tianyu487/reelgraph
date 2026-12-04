import {
  circle, diagram, dimension, frame, ground, holds, inside, label, line, noOverlap, param, pointOn, rect, repeat,
} from 'reelgraph/diagram';

/**
 * Experiment apparatus: a ball rolling down an inclined track past photogates.
 * The ball sits on the track through pointOn (its position is the parameter s);
 * the photogates are one object repeated n times.
 */
export const track = diagram({
  label: '斜轨与光电门',
  size: { width: 120, height: 50, unit: 'mm' },
  alt: '倾斜轨道上有一个小球，轨道上等距安装若干光电门，小球的位置由沿轨道的比例 s 决定。',
  params: {
    theta: param(12, 'deg', { min: 6, max: 18, step: 0.5, label: '轨道倾角' }),
    L: param(1, 'm', { min: 0.9, max: 1, step: 0.01, label: '轨道长度' }),
    s: param(0.12, '', { min: 0, max: 1, step: 0.001, label: '小球位置（占轨道长度的比例）' }),
    n: param(4, '', { min: 2, max: 5, step: 1, label: '光电门个数' }),
    gap: param(0.15, 'm', { min: 0.12, max: 0.16, step: 0.01, label: '光电门间距', show: 'cm' }),
    r: param(2, 'cm', { fixed: true, label: '小球半径' }),
  },
  derived: {
    // the first photogate, measured along the track from its upper end
    first: { expr: '0.25 m', unit: 'm' },
  },
  frames: {
    lab: frame({ origin: [10, 44], scale: '1 m = 100 mm', yUp: true }),
  },
  objects: {
    floor: ground({ frame: 'lab', from: ['-0.04 m', 0], to: ['1.04 m', 0] }),
    post: rect({ frame: 'lab', center: ['0.015 m', 'L * sin(theta) / 2'], size: ['0.03 m', 'L * sin(theta)'], fill: '#E8E8E8', width: 0.5 }),
    rail: line({ frame: 'lab', from: [0, 'L * sin(theta)'], to: ['L * cos(theta)', 0], width: 1.2 }),
    // construction line: where the ball's centre runs, r above the rail (not exported)
    centres: line({
      frame: 'lab',
      from: ['r * sin(theta)', 'L * sin(theta) + r * cos(theta)'],
      to: ['L * cos(theta) + r * sin(theta)', 'r * cos(theta)'],
      aux: true,
      stroke: 'sky',
      dash: true,
    }),
    // dragging the ball changes s (it also depends on theta and L through the track)
    ball: circle({ frame: 'lab', center: pointOn('centres', 's'), r: 'r', fill: 'orange', stroke: 'black', width: 0.5, drag: 's' }),
    gates: repeat({
      frame: 'lab',
      of: line({
        frame: 'lab',
        from: ['first * cos(theta)', '(L - first) * sin(theta) - 1 cm'],
        to: ['first * cos(theta)', '(L - first) * sin(theta) + 6 cm'],
        stroke: 'blue',
        width: 1.4,
      }),
      count: 'n',
      step: ['gap * cos(theta)', '-gap * sin(theta)'],
    }),
    spacing: dimension({ frame: 'lab', from: 'gates.end', to: 'gates.end_1', offset: '3 mm', text: '{gap in cm:.0f}', size: 7 }),
    ballLabel: label({ frame: 'lab', at: ['0.62 m', '0.3 m'], text: '小球位置 $s$ = {s:.2f}', size: 8 }),
    angleText: label({ frame: 'lab', at: ['0.86 m', '0.05 m'], text: '倾角 {theta in deg:.1f}', size: 8 }),
  },
  checks: [
    holds('first + (n - 1) * gap < L', '光电门都在轨道上'),
    inside(['floor', 'rail', 'ball', 'gates', 'spacing', 'ballLabel', 'angleText']),
    noOverlap(['ballLabel', 'angleText', 'spacing']),
  ],
});

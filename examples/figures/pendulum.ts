import {
  angleMark, axes, circle, diagram, frame, holds, inside, label, line, noOverlap, ode, param, plot,
} from 'reelgraph/diagram';

/**
 * A pendulum at large amplitude, solved numerically (no small-angle approximation):
 * the swing on the left, θ(t) on the right with the small-angle curve for comparison.
 * The period comes from an event (ω crossing zero) and is checked against the exact
 * 4√(L/g)·K(k), k = sin(θ0/2).
 */
export const pendulum = diagram({
  label: '大角度单摆',
  size: { width: 170, height: 82, unit: 'mm' },
  alt: '大角度单摆：左边是摆的示意图，右边是数值解出的摆角随时间变化，并与小角近似的余弦曲线对比。',
  at: 0.3,
  params: {
    theta0: param(150, 'deg', { min: 10, max: 170, step: 1, label: '初始摆角' }),
    L: param(0.5, 'm', { min: 0.2, max: 0.6, step: 0.01, label: '摆长', show: 'cm' }),
    g: param(9.80665, 'm/s^2', { fixed: true, label: '重力加速度', source: '标准重力加速度（CGPM 1901）' }),
  },
  odes: {
    swing: ode({
      init: { theta: 'theta0', omega: '0 rad/s' },
      rates: { theta: 'omega', omega: '-g / L * sin(theta)' },
      to: '4.2 s',
      // released at +θ0 from rest: ω returns to 0 from positive to negative once per period
      events: { T: { when: 'omega', direction: 'down' } },
    }),
  },
  derived: {
    T0: { expr: '2 * pi * sqrt(L / g)', unit: 's', label: '小角近似周期' },
    Texact: { expr: '4 * sqrt(L / g) * ellipk(sin(theta0 / 2)^2)', unit: 's', label: '精确周期（椭圆积分）' },
  },
  frames: {
    // the pivot in the middle: beyond 90° the bob rises above it
    pend: frame({ origin: [37, 44], scale: '1 m = 50 mm', yUp: true }),
    // a plot frame with the same scales as before: 1 s = 17 mm, 1 rad = 8.5 mm, t = 0 and θ = 0 at (91, 46) mm
    plot: frame({ box: [91, 20.5, 71.4, 51], x: { range: ['0 s', '4.2 s'] }, y: { range: ['-3 rad', '3 rad'] } }),
  },
  objects: {
    vertical: line({ frame: 'pend', from: [0, 0], to: [0, '-L'], stroke: 'gray', dash: true, width: 0.4 }),
    rod: line({ frame: 'pend', from: [0, 0], to: ['L * sin(theta)', '-L * cos(theta)'], width: 0.8 }),
    pivot: circle({ frame: 'pend', center: [0, 0], r: '0.012 m', fill: 'black' }),
    bob: circle({ frame: 'pend', center: 'rod.end', r: '0.045 m', fill: '#E8EEF6', width: 0.7 }),
    // the rod swings through the θ label each time it passes the vertical (and crowds it at small
    // amplitudes); that is the motion itself, so the label may lie on those lines
    angle: angleMark({ frame: 'pend', at: [0, 0], from: '-pi/2', to: 'theta - pi/2', r: '0.12 m', text: '$\\theta$', size: 8, overlap: true }),
    axes: axes({
      frame: 'plot',
      x: { ticks: '1 s', unit: 's', format: '.0f', title: '$t$ / s' },
      y: { ticks: '1 rad', unit: 'rad', format: '.0f', title: '$\\theta$ / rad' },
    }),
    small: plot({ frame: 'plot', fn: 'theta0 * cos(2 * pi * u / T0)', var: 'u', range: ['0 s', '4.2 s'], stroke: 'gray', dash: true, width: 0.5 }),
    exact: plot({ frame: 'plot', fn: 'theta', var: 't', range: ['0 s', '4.2 s'], stroke: 'blue', width: 0.8 }),
    now: line({ frame: 'plot', from: ['t', '-3 rad'], to: ['t', '3 rad'], stroke: 'orange', width: 0.4 }),
    legendExact: label({ at: ['96 mm', '7 mm'], text: '数值解：$T$ = {T in s:.4f}', size: 7.5, color: 'blue' }),
    legendSmall: label({ at: ['128 mm', '7 mm'], text: '小角近似：$2\\pi\\sqrt{L/g}$ = {T0 in s:.4f}', size: 7.5, color: 'gray' }),
  },
  checks: [
    holds('abs(T - Texact) < 1e-6 s', '事件求出的周期与 4√(L/g)K(k) 一致'),
    inside(['pivot', 'rod', 'bob', 'angle', 'axes', 'exact', 'small', 'legendExact', 'legendSmall']),
    noOverlap(['legendExact', 'legendSmall']),
    noOverlap(['bob', 'axes']),
  ],
});

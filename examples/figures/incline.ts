import {
  angleMark, attached, diagram, frame, ground, holds, inside, param, polygon, rect, vector,
} from 'reelgraph/diagram';

/** A block on an incline with the three forces on it, drawn to scale. */
export const incline = diagram({
  label: '斜面上的物块',
  size: { width: 110, height: 72, unit: 'mm' },
  alt: '倾角 θ 的斜面上放着质量为 m 的物块，画出重力、支持力和摩擦力，箭头长度与力的大小成比例。',
  params: {
    theta: param(30, 'deg', { min: 22, max: 30, label: '倾角' }),
    m: param(2, 'kg', { min: 1, max: 2, label: '质量' }),
    mu: param(0.25, '', { min: 0, max: 0.35, label: '动摩擦因数' }),
    g: param(9.80665, 'm/s^2', { fixed: true, label: '重力加速度', source: '标准重力加速度（CGPM 1901）' }),
    base: param(9, 'cm', { min: 7, max: 10, label: '斜面底边' }),
    d: param(5.2, 'cm', { min: 4.5, max: 5.5, label: '物块位置（沿斜面）' }),
    size: param(1.6, 'cm', { label: '物块边长', fixed: true }),
  },
  derived: {
    W: 'm * g',
    N: 'm * g * cos(theta)',
    f: 'mu * N',
    // centre of the block: along the slope, then half a block up off it
    cx: 'd * cos(theta) - size / 2 * sin(theta)',
    cy: 'd * sin(theta) + size / 2 * cos(theta)',
  },
  frames: {
    lab: frame({ origin: [10, 60], scale: '1 cm = 9 mm', yUp: true }),
  },
  objects: {
    floor: ground({ frame: 'lab', from: ['-0.5 cm', 0], to: ['base + 0.5 cm', 0] }),
    slope: polygon({ frame: 'lab', points: [[0, 0], ['base', 0], ['base', 'base * tan(theta)']], fill: '#F2F2F2' }),
    block: rect({ frame: 'lab', center: ['cx', 'cy'], size: ['size', 'size'], rotate: 'theta', fill: '#E8EEF6', width: 0.7 }),
    gravity: vector({ frame: 'lab', from: 'block.center', value: [0, '-W'], scale: '1 N = 1 mm', text: '$mg$', stroke: 'blue', width: 0.8 }),
    normal: vector({ frame: 'lab', from: 'block.center', value: ['-N * sin(theta)', 'N * cos(theta)'], scale: '1 N = 1 mm', text: '$N$', stroke: 'green', width: 0.8 }),
    friction: vector({ frame: 'lab', from: 'block.center', value: ['f * cos(theta)', 'f * sin(theta)'], scale: '1 N = 1 mm', text: '$f$', stroke: 'red', width: 0.8 }),
    angle: angleMark({ frame: 'lab', at: [0, 0], from: 0, to: 'theta', r: '1.6 cm', text: '$\\theta$' }),
  },
  checks: [
    holds('mu < tan(theta)', '摩擦不足以让物块静止（μ < tan θ），图示为下滑时的受力'),
    holds('d + size / 2 < base / cos(theta)', '物块在斜面上'),
    attached('gravity.start', 'block.center'),
    inside(['slope', 'block', 'gravity', 'normal', 'friction', 'angle']),
  ],
});

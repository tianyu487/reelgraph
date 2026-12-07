import {
  attached, diagram, dimension, frame, ground, guide, holds, inside, label, noOverlap, param, rect, spring,
} from 'reelgraph/diagram';

/** A horizontal spring oscillator: static figure at t = 0, animation when t runs. */
export const oscillator = diagram({
  label: '弹簧振子',
  size: { width: 120, height: 60, unit: 'mm' },
  alt: '水平弹簧振子：弹簧左端固定在墙上，右端连接质量块，质量块在光滑水平面上做简谐振动。',
  params: {
    m: param(0.5, 'kg', { min: 0.1, max: 2, step: 0.01, label: '质量' }),
    k: param(20, 'N/m', { min: 1, max: 100, step: 0.5, label: '劲度系数' }),
    A: param(0.03, 'm', { min: 0, max: 0.04, step: 0.001, label: '振幅', show: 'cm' }),
    phi: param(0, 'rad', { min: '-pi', max: 'pi', label: '初相位' }),
    L0: param(0.06, 'm', { min: 0.06, max: 0.08, step: 0.001, label: '弹簧原长', show: 'cm' }),
  },
  derived: {
    omega: 'sqrt(k / m)',
    T: { expr: '2 * pi / omega', unit: 's' },
    x: 'A * cos(omega * t + phi)',
  },
  frames: {
    lab: frame({ origin: [12, 33], scale: '1 cm = 7 mm', yUp: true }),
  },
  objects: {
    wall: ground({ frame: 'lab', from: [0, '-0.4 cm'], to: [0, '3.2 cm'], side: 'left' }),
    floor: ground({ frame: 'lab', from: [0, 0], to: ['14.5 cm', 0] }),
    // drawn before the block, which hides it where they overlap
    rest: guide({ frame: 'lab', x: 'L0', extent: ['-0.3 cm', '2 cm'], text: '$x = 0$', stroke: 'gray', size: 8 }),
    block: rect({ frame: 'lab', center: ['L0 + x + 1 cm', '1 cm'], size: ['2 cm', '2 cm'], fill: '#E8EEF6', width: 0.7 }),
    spring: spring({ frame: 'lab', from: [0, '1 cm'], to: 'block.left', coils: 9, diameter: '0.8 cm', lead: '0.5 cm' }),
    ampl: dimension({ frame: 'lab', from: ['L0', '2.6 cm'], to: ['L0 + A', '2.6 cm'], text: '$A$', size: 8 }),
    mLabel: label({ at: 'block.center', text: '$m$', anchor: 'middle' }),
    law: label({ frame: 'lab', at: ['9.2 cm', '-1.6 cm'], text: '$x(t) = A\\cos(\\omega t + \\varphi)$', anchor: 'middle' }),
    period: label({ frame: 'lab', at: ['9.2 cm', '-2.6 cm'], text: '周期 $T = 2\\pi\\sqrt{m/k}$ = {T in s:.2f}', anchor: 'middle', size: 8 }),
  },
  checks: [
    attached('spring.end', 'block.left'),
    holds('L0 - A > 1 cm', '最大压缩时弹簧不被压穿'),
    inside(['block', 'spring', 'law', 'period', 'ampl']),
    noOverlap(['law', 'period', 'block']),
  ],
});

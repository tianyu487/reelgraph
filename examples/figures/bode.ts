import { axes, diagram, frame, inside, label, legend, noOverlap, param, plot } from 'reelgraph/diagram';

/**
 * Bode plot of an RC low-pass filter: |H| on a log–log frame (left axis) and the
 * phase on a second frame over the same box (right axis). Both curves come from
 * R and C; the corner frequency in the label is computed.
 */
export const bode = diagram({
  label: 'RC 低通滤波器的伯德图',
  size: { width: 89, height: 57, unit: 'mm' },
  alt: 'RC 低通滤波器的幅频特性（对数坐标，左轴）和相频特性（右轴），转折频率处幅值下降到 1/√2。',
  params: {
    R: param(1, 'kΩ', { min: 0.1, max: 10, label: '电阻 R' }),
    C: param(100, 'nF', { min: 10, max: 1000, label: '电容 C' }),
  },
  derived: { fc: '1 / (2 * pi * R * C)' },
  style: { textSize: 7 },
  frames: {
    gain: frame({ box: [14, 5, 58, 42], x: { range: ['10 Hz', '1e5 Hz'], log: true }, y: { range: [1e-3, 2], log: true } }),
    phase: frame({ box: [14, 5, 58, 42], x: { range: ['10 Hz', '1e5 Hz'], log: true }, y: { range: ['-100 deg', '0 deg'] } }),
  },
  objects: {
    gainAxes: axes({ frame: 'gain', x: { unit: 'Hz', title: '频率 / Hz' }, y: { title: '$|H|$' } }),
    phaseAxes: axes({ frame: 'phase', y: { unit: 'deg', ticks: '20 deg', side: 'right', title: '相位 / °' } }),
    mag: plot({ frame: 'gain', var: 'f', fn: '1 / sqrt(1 + (2 * pi * f * R * C)^2)', stroke: 'blue', width: 0.8 }),
    arg: plot({ frame: 'phase', var: 'f', fn: '-atan(2 * pi * f * R * C)', stroke: 'red', width: 0.8, dash: true }),
    key: legend({ at: ['17 mm', '29 mm'], size: 6.5, entries: [{ of: 'mag', text: '幅值 $|H|$' }, { of: 'arg', text: '相位' }] }),
    corner: label({ at: ['17 mm', '42 mm'], text: '$f_c$ = {fc in Hz:.0f}', size: 6.5, anchor: 'start' }),
  },
  checks: [inside(['gainAxes', 'phaseAxes', 'key', 'corner']), noOverlap(['key', 'corner'])],
});

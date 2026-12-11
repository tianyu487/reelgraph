import { axes, csv, diagram, fit, frame, label, plot, points, rect } from 'reelgraph/diagram';
import raw from '../../figures/data/oscillation.csv?raw';

/**
 * Figures with a mistake each, for chapter 8 of the tour: `npx reelgraph check` here reports them.
 * Exported as PNG into ../images/ (see README.md); the tour shows the pictures and the messages.
 */
const page = { width: 160, height: 90, unit: 'mm' } as const;
const data = { run: csv(raw, { columns: { t: 's', x: 'cm', dx: 'cm' }, source: '合成示例' }) };
const fits = { damp: fit({ data: 'run', x: 't', y: 'x', sigma: 'dx', model: 'A * exp(-gamma * t) * cos(omega * t + phi)', params: { A: '2 cm', gamma: '0.5 s^-1', omega: '4 rad/s', phi: '0 rad' } }) };
const frames = { p: frame({ box: [22, 6, 126, 66], x: { range: ['0 s', '4.3 s'] }, y: { range: ['-2 cm', '3 cm'] } }) };
const ax = axes({ frame: 'p', x: { ticks: '1 s', unit: 's', format: '.0f', title: '时间 $t$ / s' }, y: { ticks: '1 cm', unit: 'cm', format: '.0f', title: '位移 $x$ / cm' } });
const style = { textSize: 11 };

/** A label written across the curve. */
export const badText = diagram({
  label: '错误示例：文字压线', alt: '标注文字压在拟合曲线上。', size: page, style, data, fits, frames,
  objects: {
    ax,
    pts: points({ frame: 'p', data: 'run', x: 't', y: 'x', stroke: 'red', size: 3.5 }),
    curve: plot({ frame: 'p', fit: 'damp', stroke: 'blue', width: 1.5 }),
    note: label({ frame: 'p', at: ['0.25 s', '0.6 cm'], text: '振幅按指数衰减', anchor: 'start' }),
  },
});

/** A white box drawn after the points, over some of them. */
export const badCover = diagram({
  label: '错误示例：数据被遮挡', alt: '白色说明框画在数据点之后，盖住了几个点。', size: page, style, data, fits, frames,
  objects: {
    ax,
    pts: points({ frame: 'p', data: 'run', x: 't', y: 'x', stroke: 'red', size: 3.5 }),
    curve: plot({ frame: 'p', fit: 'damp', stroke: 'blue', width: 1.5 }),
    box: rect({ frame: 'p', center: ['1.55 s', '1.3 cm'], size: ['0.9 s', '0.9 cm'], fill: 'white', stroke: 'gray' }),
    boxText: label({ frame: 'p', at: ['1.55 s', '1.3 cm'], text: '说明', anchor: 'middle', size: 10 }),
  },
});

/** Two series told apart by red and green alone. */
export const badColour = diagram({
  label: '错误示例：只靠红绿区分', alt: '两条曲线一红一绿，没有其他区别。', size: page, style, data, frames,
  objects: {
    ax,
    a: plot({ frame: 'p', var: 'u', fn: '2.4 cm * exp(-0.45 s^-1 * u) * cos(3.9 rad/s * u)', stroke: '#d0312d', width: 1.5 }),
    b: plot({ frame: 'p', var: 'u', fn: '2.4 cm * exp(-0.9 s^-1 * u) * cos(3.9 rad/s * u)', stroke: '#4d9f3a', width: 1.5 }),
  },
});

/** The y range written without units, while the data are in cm: compiling stops before anything is drawn. */
export const badUnit = diagram({
  label: '错误示例：单位不一致', alt: 'y 轴范围没写单位。', size: page, style, data,
  frames: { p: frame({ box: [22, 6, 126, 66], x: { range: ['0 s', '4.3 s'] }, y: { range: [-2, 3] } }) },
  objects: { pts: points({ frame: 'p', data: 'run', x: 't', y: 'x' }) },
});

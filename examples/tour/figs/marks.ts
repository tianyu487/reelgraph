import { diagram, frame, rect } from 'reelgraph/diagram';

/**
 * Chapter 8: red boxes over the faulty figures of checks-demo/bad.ts (shown as PNG), on the same page and
 * plot frame, so a box sits exactly on the fault. Transparent; the video makes them pulse.
 */
const page = { width: 160, height: 90, unit: 'mm' } as const;
const frames = { p: frame({ box: [22, 6, 126, 66], x: { range: ['0 s', '4.3 s'] }, y: { range: ['-2 cm', '3 cm'] } }) };
const ring = { frame: 'p', fill: 'none', stroke: '#d62728', width: 3 } as const;

export const markText = diagram({
  label: '第 8 章：标出压线的文字', alt: '红框框住压在曲线上的标注文字。', size: page, frames,
  objects: { ring: rect({ ...ring, center: ['0.72 s', '0.6 cm'], size: ['1.15 s', '0.5 cm'] }) },
});

export const markCover = diagram({
  label: '第 8 章：标出遮挡数据的说明框', alt: '红框框住盖住数据点的白色说明框。', size: page, frames,
  objects: { ring: rect({ ...ring, center: ['1.55 s', '1.3 cm'], size: ['1.1 s', '1.25 cm'] }) },
});

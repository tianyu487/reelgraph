import { arrow, diagram, label, param, rect } from 'reelgraph/diagram';

/**
 * Chapter 1: the code layer and the canvas layer are merged into the video. Animated in the video by
 * two parameters: k (0 → 1) draws the two arrows into the output, v counts the versions of the code
 * while the canvas layer's manual edits stay the same.
 */
export const core = diagram({
  label: '第 1 章：代码层 + 画布层',
  alt: '左侧两张卡片：代码层（video.tsx、figs/*.ts，由你或 AI 编写）和画布层（canvas.json，只记手动改过的字段）；两支箭头画向右侧的“成片”卡片；代码层的版本号不断增加，画布层的手动调整保持不变。',
  size: { width: 160, height: 90, unit: 'mm' },
  style: { textSize: 11 },
  params: {
    k: param(1, '', { min: 0.02, max: 1, label: '箭头画出的比例' }),
    v: param(1, '', { min: 1, max: 9, label: '代码版本' }),
  },
  objects: {
    code: rect({ center: ['36 mm', '26 mm'], size: ['64 mm', '32 mm'], fill: '#e6f0f8', stroke: 'blue', width: 1.2 }),
    codeTitle: label({ at: ['36 mm', '16.5 mm'], text: '代码层', size: 15, color: 'blue', anchor: 'middle' }),
    codeFiles: label({ at: ['36 mm', '26 mm'], text: 'video.tsx · figs/*.ts', size: 9, anchor: 'middle' }),
    codeVersion: label({ at: ['36 mm', '34 mm'], text: '由你或 AI 编写 · 第 {v:.0f} 版', size: 9, anchor: 'middle' }),
    canvas: rect({ center: ['36 mm', '66 mm'], size: ['64 mm', '32 mm'], fill: '#fdf1db', stroke: 'orange', width: 1.2 }),
    canvasTitle: label({ at: ['36 mm', '56.5 mm'], text: '画布层', size: 15, color: '#9a6200', anchor: 'middle' }),
    canvasFile: label({ at: ['36 mm', '66 mm'], text: 'canvas.json', size: 9, anchor: 'middle' }),
    canvasNote: label({ at: ['36 mm', '74 mm'], text: '只记你手动改过的字段', size: 9, anchor: 'middle' }),
    out: rect({ center: ['132 mm', '46 mm'], size: ['44 mm', '32 mm'], fill: '#e3f2e6', stroke: 'green', width: 1.2 }),
    outTitle: label({ at: ['132 mm', '40.5 mm'], text: '成片', size: 15, color: '#00684a', anchor: 'middle' }),
    outNote: label({ at: ['132 mm', '51 mm'], text: '预览 · MP4 · PDF', size: 9, anchor: 'middle' }),
    // the arrows grow from the cards to the output as k goes from 0 to 1
    a1: arrow({ from: ['68 mm', '26 mm'], to: ['68 mm + k * 41.5 mm', '26 mm + k * 13 mm'], stroke: 'blue', width: 1.5 }),
    a2: arrow({ from: ['68 mm', '66 mm'], to: ['68 mm + k * 41.5 mm', '66 mm - k * 13 mm'], stroke: 'orange', width: 1.5 }),
    merge: label({ at: ['88 mm', '46 mm'], text: '按元素 id\n逐字段合并', size: 9, color: 'gray', anchor: 'middle' }),
  },
});

import { axes, connector, diagram, events, frame, intervals, node } from 'reelgraph/diagram';

/**
 * The two schematics that open many biology figures: an analysis pipeline (top) as boxes and arrows, each
 * box placed after the previous one and sized to its text, and an experimental timeline (bottom) on a real
 * time axis in weeks, with treatment periods and the days samples were taken (illustrative protocol).
 */
export const protocol = diagram({
  label: '流程与时间线（示意）',
  preset: 'nature-double',
  alt: '示意图：上为分析流程（采集、分割、定量、统计，及质量控制分支）；下为实验时间线：第 0 周给他莫昔芬，0–12 周 NTCU 处理，12–24 周观察，第 4、12、18、24 周取材。',
  size: { width: 183, height: 58, unit: 'mm' },
  style: { textSize: 7 },
  frames: {
    // the timeline: weeks across, nothing up (y only places the rows)
    t: frame({ box: [12, 34, 160, 12], x: { range: ['-1 week', '25 week'] }, y: { range: [0, 1] } }),
  },
  objects: {
    acquire: node({ at: ['22 mm', '12 mm'], text: '图像采集\n4 通道，0.2 µm' }),
    segment: node({ after: 'acquire', gap: 12, text: '细胞分割' }),
    measure: node({ after: 'segment', gap: 12, text: '单细胞定量' }),
    test: node({ after: 'measure', gap: 12, text: '统计检验\nWelch t，Holm 校正' }),
    qc: node({ below: 'segment', gap: 5, text: '质量控制', shape: 'pill', fill: '#F2F2F2' }),
    s1: connector({ from: 'acquire', to: 'segment' }),
    s2: connector({ from: 'segment', to: 'measure' }),
    s3: connector({ from: 'measure', to: 'test' }),
    toQc: connector({ from: 'segment', to: 'qc' }),
    back: connector({ from: 'qc', to: 'measure', route: 'corner', text: '通过', dash: true }),

    periods: intervals({
      frame: 't',
      y: 0.35,
      items: [
        { from: '0 week', to: '12 week', text: 'NTCU 处理', fill: 'blue' },
        { from: '12 week', to: '24 week', text: '观察', fill: '#E3E3E3' },
      ],
    }),
    dosing: events({ frame: 't', y: 0.85, items: [{ at: '0 week', text: '他莫昔芬' }, { at: '4 week', text: '取材' }, { at: '12 week', text: '取材' }, { at: '18 week', text: '取材' }, { at: '24 week', text: '取材' }] }),
    axT: axes({ frame: 't', x: { ticks: '4 week', unit: 'week', title: '时间 / 周' }, box: false }),
  },
});

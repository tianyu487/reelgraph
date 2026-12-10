import { apart3d, diagram, inside3d, label, param, scene3d, touch3d } from 'reelgraph/diagram';

/**
 * An exploded view of a light-sheet microscope (an illustration, not a real instrument's drawing): the sample
 * chamber with five ports, a stage below it, a sample needle above, and four objectives (illumination on x,
 * detection on y), each a tip cone and a body cylinder. `k` moves the parts apart (0 assembled, 1 exploded):
 * the checks say that the parts touch when assembled and do not overlap on the page when exploded.
 */
const arm = (axis: '+x' | '-x' | '+y' | '-y', color: string) => {
  const s = axis[0] === '+' ? 1 : -1;
  const at = (d: number) => (axis[1] === 'x' ? [`${s * d} mm`, 0, 0] : [0, `${s * d} mm`, 0]) as [string, number, number] | [number, string, number];
  const move = (axis[1] === 'x' ? [`${s} * k * 15 mm`, 0, 0] : [0, `${s} * k * 15 mm`, 0]) as [string, number, number] | [number, string, number];
  return {
    tip: { shape: 'cone' as const, axis, at: at(12), length: '6 mm', radius: ['3 mm', '5 mm'] as [string, string], color, explode: move },
    body: { shape: 'cylinder' as const, axis, at: at(18), length: '14 mm', radius: '5 mm', color, explode: move, guide: false },
  };
};
const xp = arm('+x', 'sky');
const xm = arm('-x', 'sky');
const yp = arm('+y', 'orange');
const ym = arm('-y', 'orange');

export const explode = diagram({
  label: '显微镜爆炸图（三维）',
  alt: '光片显微镜的等轴测爆炸图：中间是带五个孔的样品腔，下方样品台，上方样品针，x 方向两只照明物镜（蓝），y 方向两只探测物镜（橙），各部件沿轴向分开，虚线标出原位置。示意，不是真实仪器图纸。',
  size: { width: 160, height: 120, unit: 'mm' },
  style: { textSize: 7 },
  params: { k: param(1, '', { min: 0, max: 1.2, label: '分开程度（0 为装配好）' }) },
  objects: {
    mic: scene3d({
      origin: ['80 mm', '58 mm'],
      scale: '1 cm = 11 mm',
      width: 0.5,
      parts: {
        chamber: {
          shape: 'box',
          center: [0, 0, 0],
          size: ['24 mm', '24 mm', '20 mm'],
          color: '#BBBBBB',
          holes: [
            { axis: 'x', radius: '5 mm', depth: '6 mm' },
            { axis: 'x', radius: '5 mm', depth: '6 mm', from: '-' },
            { axis: 'y', radius: '5 mm', depth: '6 mm' },
            { axis: 'y', radius: '5 mm', depth: '6 mm', from: '-' },
            { axis: 'z', radius: '4 mm', depth: '6 mm' },
          ],
        },
        stage: { shape: 'box', center: [0, 0, '-15 mm'], size: ['40 mm', '40 mm', '10 mm'], color: 'gray', explode: [0, 0, '-k * 12 mm'] },
        needle: { shape: 'cylinder', axis: '+z', at: [0, 0, '10 mm'], length: '22 mm', radius: '0.6 mm', color: 'red', explode: [0, 0, 'k * 18 mm'] },
        tipxp: xp.tip, bodyxp: xp.body,
        tipxm: xm.tip, bodyxm: xm.body,
        tipyp: yp.tip, bodyyp: yp.body,
        tipym: ym.tip, bodyym: ym.body,
      },
      lines: { light: { points: [['60 mm', 0, 0], ['36 mm', 0, 0]], arrow: 'end', part: 'bodyxp' } },
    }),
    note: label({ at: ['4 mm', '116 mm'], text: '示意图：尺寸为示例值', size: 6, anchor: 'start', baseline: 'bottom', color: 'gray' }),
  },
  checks: [
    touch3d('mic', [['chamber', 'stage'], ['chamber', 'tipxp'], ['tipxp', 'bodyxp'], ['chamber', 'tipym'], ['tipym', 'bodyym'], ['chamber', 'needle']]),
    // apart on the page once exploded (assembled, the parts overlap on the page as they should)
    apart3d('mic', ['chamber', 'tipxp', 'tipxm', 'tipyp', 'tipym', 'needle'], 'k >= 0.9'),
    inside3d('mic'),
  ],
});

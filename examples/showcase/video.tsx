/**
 * The explainer video for the same experiment as figs/figure1.ts: every plot here reads data/dose.csv and
 * data/endpoint.csv through figs/assay.ts, so a changed well changes the paper figure and the video alike.
 * 1920 × 1080, 30 fps, about 35 s. `npm run render` writes out/video.mp4 (and the subtitles as out/video.srt).
 */
import { captions, defineVideo, layer, scene, text, track } from 'reelgraph';
import { figure1 } from './figs/figure1';
import { compare, methods, sweep } from './figs/scenes';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);

/** Plots sit between the heading line and the subtitles: 1600 × 900 keeps the diagrams' 16:9 page. */
const plotBox = { x: 160, y: 88, w: 1600, h: 900 };
const heading = { x: 96, y: 24, w: 1728, h: 64 };
const headingStyle = { fontSize: 40, fontWeight: 700, color: '#1d2733', align: 'left', valign: 'middle' } as const;
const fade = { type: 'fade', duration: 15 } as const;

export default defineVideo({
  name: '剂量-反应：从数据到论文插图与讲解视频',
  width: 1920,
  height: 1080,
  fps: FPS,
  assets: {
    title: text('一次剂量-反应实验', { label: '标题' }),
    subtitle: text('从原始数据到论文插图与讲解视频 · ReelGraph 演示 · 示意数据', { label: '副标题' }),
    h1: text('1  实验设计', { label: '小标题 1' }),
    h2: text('2  剂量-反应曲线：拟合与 95% 置信带', { label: '小标题 2' }),
    h3: text('3  单一浓度下的组间比较', { label: '小标题 3' }),
    h4: text('4  同一份数据 → 期刊插图（Nature 双栏，导出 PDF / SVG / PNG）', { label: '小标题 4' }),
    end1: text('数据 → 拟合与检验 → 论文插图 → 讲解视频', { label: '结尾 1' }),
    end2: text('图中每个数字都由数据计算得出，改一处数据，插图和视频一起更新', { label: '结尾 2' }),
    methods,
    sweep,
    compare,
    figure1,
    subs: captions(
      [
        { start: 0.3, end: 3.4, text: '演示：一次药物剂量-反应实验（示意数据）' },
        { start: 3.8, end: 8.8, text: '肿瘤细胞接种到 96 孔板，RG-7 单药或联合 S 处理 72 小时' },
        { start: 9.3, end: 13.5, text: '每个浓度 3 个复孔，用 4 参数 logistic 曲线拟合' },
        { start: 13.5, end: 18.2, text: '加入 S 后曲线左移：达到同样的抑制只需更低的浓度' },
        { start: 18.8, end: 23.8, text: '1 µM 时比较四组：Welch t 检验，Holm 校正' },
        { start: 24.3, end: 30.2, text: '同一份数据直接导出期刊插图，数字全部由数据计算' },
        { start: 30.8, end: 34.3, text: '数据 → 统计 → 插图 → 视频：一处修改，处处更新' },
      ],
      { label: '字幕' },
    ),
  },
  scenes: {
    intro: scene({
      label: '片头',
      duration: sec(4),
      background: '#10202e',
      layers: {
        title: layer('title', { x: 160, y: 380, w: 1600, h: 140, enter: 'fadeUp', style: { fontSize: 88, fontWeight: 700, color: '#ffffff', align: 'center' } }),
        subtitle: layer('subtitle', { x: 160, y: 540, w: 1600, h: 80, start: 12, enter: 'fadeUp', style: { fontSize: 36, color: '#b8c7d6', align: 'center' } }),
      },
    }),
    design: scene({
      label: '实验设计',
      duration: sec(6),
      background: '#ffffff',
      transition: fade,
      layers: {
        h: layer('h1', { ...heading, style: headingStyle }),
        fig: layer('methods', { ...plotBox, enter: 'fade', animFrames: 20 }),
      },
    }),
    curve: scene({
      label: '剂量-反应',
      duration: sec(10),
      background: '#ffffff',
      transition: fade,
      layers: {
        h: layer('h2', { ...heading, style: headingStyle }),
        // the marker waits a second, then sweeps from 0.005 µM to 20 µM over 7 s and stays there
        fig: layer('sweep', {
          ...plotBox,
          keyframes: {
            0: { params: { lc: -2.3 } },
            [sec(1)]: { params: { lc: -2.3 } },
            [sec(8)]: { params: { lc: 1.3 }, ease: 'inOutCubic' },
          },
        }),
      },
    }),
    groups: scene({
      label: '组间比较',
      duration: sec(6),
      background: '#ffffff',
      transition: fade,
      layers: {
        h: layer('h3', { ...heading, style: headingStyle }),
        fig: layer('compare', { ...plotBox, enter: 'fade', animFrames: 20 }),
      },
    }),
    paper: scene({
      label: '论文插图',
      duration: sec(7),
      background: '#ffffff',
      transition: fade,
      layers: {
        h: layer('h4', { ...heading, style: headingStyle }),
        // 183 × 124 mm at the height left between heading and subtitles
        fig: layer('figure1', { x: 311, y: 96, w: 1298, h: 880, enter: 'scale', animFrames: 20 }),
      },
    }),
    outro: scene({
      label: '片尾',
      duration: sec(4),
      background: '#10202e',
      transition: fade,
      layers: {
        end1: layer('end1', { x: 160, y: 400, w: 1600, h: 110, enter: 'fadeUp', style: { fontSize: 64, fontWeight: 700, color: '#ffffff', align: 'center' } }),
        end2: layer('end2', { x: 160, y: 540, w: 1600, h: 80, start: 10, enter: 'fadeUp', style: { fontSize: 34, color: '#b8c7d6', align: 'center' } }),
      },
    }),
  },
  sequence: ['intro', 'design', 'curve', 'groups', 'paper', 'outro'],
  tracks: { subs: track('subs', { x: 160, y: 996, w: 1600, h: 72, style: { fontSize: 32 } }) },
});

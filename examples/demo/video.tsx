/**
 * The code layer of the video. Written by you or by an AI coding agent.
 *
 * Everything here is ordinary TypeScript: compute timings, map over data,
 * import components. Manual edits made on the canvas are NOT written back to
 * this file. They live in project/canvas.json and are applied on top, so this
 * file can be regenerated without losing them. Keep ids stable for that reason.
 */
import { audio, captions, component, defineVideo, image, layer, scene, text, track, video } from 'reelgraph';
import clip from './assets/loop.webm';
import mark from './assets/mark.svg';
import pad from './assets/pad.mp3';
import { BarChart } from './components/BarChart';
import { GridBackdrop } from './components/GridBackdrop';
import { StepCards } from './components/StepCards';

const W = 1280;
const H = 720;
const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);

const INK = '#f4f1ea';
const MUTED = '#a9b1c3';
const AMBER = '#ffb224';
const TEAL = '#3dd6c4';
const BG = '#0e1116';

const heading = { fontSize: 52, fontWeight: 700, color: INK } as const;
const pill = (background: string) =>
  ({ fontSize: 32, fontWeight: 700, align: 'center', valign: 'middle', color: BG, background, radius: 44 }) as const;
const backdrop = layer('backdrop', { x: 0, y: 0, w: W, h: H, z: -1 });

export default defineVideo({
  name: 'ReelGraph 演示',
  width: W,
  height: H,
  fps: FPS,

  components: { BarChart, GridBackdrop, StepCards },

  assets: {
    backdrop: component('GridBackdrop', { color: BG, glow: AMBER }, { label: '网格背景' }),
    kicker: text('REELGRAPH'),
    title: text('用代码写视频\n在画布上调整'),
    subtitle: text('组件和时间轴写在代码里，位置、文字、时长随手可改'),

    howHeading: text('一份代码层，一份画布层'),
    steps: component(
      'StepCards',
      {
        accent: AMBER,
        steps: [
          { title: '写代码', body: '你或 AI 用 React 组件写出画面和时间轴' },
          { title: '上画布', body: '拖动、缩放、改字、调时长，所见即所得' },
          { title: '再生成', body: '代码重写后，手动调整的部分依然保留' },
        ],
      },
      { label: '步骤卡片' },
    ),
    howNote: text('手动修改只记录改过的字段，存放在 project/canvas.json'),

    dataHeading: text('数据驱动的画面'),
    chart: component(
      'BarChart',
      {
        color: TEAL,
        unit: '%',
        data: [
          { label: '示例 A', value: 86 },
          { label: '示例 B', value: 64 },
          { label: '示例 C', value: 47 },
          { label: '示例 D', value: 29 },
        ],
      },
      { label: '条形图' },
    ),
    chartCaption: text('图表是一个代码组件\n改数据就改画面\n（数字仅为示例）'),

    mediaHeading: text('视频和音频也是节点'),
    clip: video(clip, { label: '示例片段' }),
    mediaCaption: text('视频片段是舞台上的图层\n音频连到「输出」\n就是贯穿全片的配乐'),
    music: audio(pad, { label: '配乐' }),

    motionHeading: text('关键帧与转场'),
    pillMove: text('位置'),
    pillScale: text('缩放'),
    pillSpin: text('旋转'),
    pillFade: text('透明度'),
    motionCaption: text('每个属性各自在关键帧之间变化。在舞台上拖动图层，就在当前帧打点。'),

    // Subtitles: times in seconds. An .srt file works too: captions(srtText).
    subs: captions(
      [
        { start: 0.4, end: 2.8, text: '画面和时间轴写在代码里' },
        { start: 3.4, end: 6.2, text: '手动调整只记在画布层，重写代码不会丢' },
        { start: 6.9, end: 9.6, text: '图表是代码组件，数据变了画面就变' },
        { start: 10.3, end: 13.0, text: '视频、音频、字幕都是节点' },
        { start: 13.8, end: 16.4, text: '关键帧和转场，在画布上直接调' },
        { start: 17.2, end: 19.3, text: '开源，MIT 许可' },
      ],
      { label: '字幕' },
    ),

    mark: image(mark, { label: '标志' }),
    outroTitle: text('把提示词留给创意，把微调留给画布'),
    command: text('npm run dev'),
  },

  scenes: {
    intro: scene({
      label: '开场',
      duration: sec(3.5),
      background: BG,
      layers: {
        backdrop,
        kicker: layer('kicker', {
          x: 96, y: 150, w: 600, h: 40,
          style: { fontSize: 26, fontWeight: 700, letterSpacing: 8, color: AMBER },
          enter: 'fade',
        }),
        title: layer('title', {
          x: 96, y: 206, w: 1088, h: 230,
          style: { fontSize: 92, fontWeight: 800, lineHeight: 1.15, color: INK },
          start: sec(0.15),
          enter: 'fadeUp',
        }),
        subtitle: layer('subtitle', {
          x: 96, y: 470, w: 1000, h: 80,
          style: { fontSize: 30, color: MUTED },
          start: sec(0.7),
          enter: 'fadeUp',
        }),
      },
    }),

    how: scene({
      label: '工作方式',
      duration: sec(4),
      background: BG,
      transition: { type: 'fade', duration: sec(0.5) },
      layers: {
        backdrop,
        heading: layer('howHeading', { x: 96, y: 72, w: 1088, h: 80, style: heading, enter: 'fadeUp' }),
        cards: layer('steps', { x: 96, y: 196, w: 1088, h: 340, start: sec(0.3) }),
        note: layer('howNote', {
          x: 96, y: 584, w: 1088, h: 44,
          style: { fontSize: 24, color: MUTED },
          start: sec(1.6),
          enter: 'fade',
        }),
      },
    }),

    data: scene({
      label: '数据图表',
      duration: sec(4),
      background: BG,
      transition: { type: 'slideLeft', duration: sec(0.6) },
      layers: {
        backdrop,
        heading: layer('dataHeading', { x: 96, y: 72, w: 1088, h: 80, style: heading, enter: 'fadeUp' }),
        chart: layer('chart', { x: 96, y: 210, w: 720, h: 380, start: sec(0.3), enter: 'fade' }),
        caption: layer('chartCaption', {
          x: 880, y: 250, w: 320, h: 260,
          style: { fontSize: 28, lineHeight: 1.6, color: MUTED },
          start: sec(1),
          enter: 'slideLeft',
        }),
      },
    }),

    media: scene({
      label: '视频与音频',
      duration: sec(4),
      background: BG,
      transition: { type: 'wipe', duration: sec(0.6) },
      layers: {
        backdrop,
        heading: layer('mediaHeading', { x: 96, y: 72, w: 1088, h: 80, style: heading, enter: 'fadeUp' }),
        clip: layer('clip', {
          x: 96, y: 196, w: 640, h: 360,
          style: { fit: 'cover', radius: 20 },
          start: sec(0.3),
          enter: 'fade',
          // A slow push-in over the whole clip. Frames count from when the layer appears.
          keyframes: { 0: { scale: 1 }, [sec(3.6)]: { scale: 1.08, ease: 'linear' } },
        }),
        caption: layer('mediaCaption', {
          x: 800, y: 250, w: 400, h: 260,
          style: { fontSize: 28, lineHeight: 1.6, color: MUTED },
          start: sec(1),
          enter: 'slideLeft',
        }),
      },
    }),

    motion: scene({
      label: '关键帧',
      duration: sec(4),
      background: BG,
      transition: { type: 'zoom', duration: sec(0.5) },
      layers: {
        backdrop,
        heading: layer('motionHeading', { x: 96, y: 72, w: 1088, h: 80, style: heading, enter: 'fadeUp' }),
        move: layer('pillMove', {
          x: 96, y: 250, w: 224, h: 88,
          style: pill(AMBER),
          start: sec(0.4),
          enter: 'fade',
          keyframes: {
            0: { x: 96, y: 250 },
            [sec(1)]: { x: 150, y: 400, ease: 'outCubic' },
            [sec(2)]: { x: 40, y: 400 },
            [sec(3)]: { x: 96, y: 250, ease: 'outBack' },
          },
        }),
        scale: layer('pillScale', {
          x: 384, y: 300, w: 224, h: 88,
          style: pill(TEAL),
          start: sec(0.5),
          enter: 'fade',
          keyframes: {
            0: { scale: 1 },
            [sec(0.8)]: { scale: 1.4, ease: 'outBack' },
            [sec(1.6)]: { scale: 0.8 },
            [sec(2.4)]: { scale: 1.4, ease: 'outBack' },
            [sec(3.1)]: { scale: 1 },
          },
        }),
        spin: layer('pillSpin', {
          x: 672, y: 300, w: 224, h: 88,
          style: pill(INK),
          start: sec(0.6),
          enter: 'fade',
          keyframes: { 0: { rotation: 0 }, [sec(1.4)]: { rotation: 180 }, [sec(2.8)]: { rotation: 360 } },
        }),
        fade: layer('pillFade', {
          x: 960, y: 300, w: 224, h: 88,
          style: pill(AMBER),
          start: sec(0.7),
          enter: 'fade',
          keyframes: {
            0: { opacity: 1 },
            [sec(1)]: { opacity: 0.15, ease: 'linear' },
            [sec(2)]: { opacity: 1, ease: 'linear' },
            [sec(2.2)]: { opacity: 0.15, ease: 'hold' },
            [sec(2.6)]: { opacity: 1, ease: 'hold' },
          },
        }),
        caption: layer('motionCaption', {
          x: 96, y: 560, w: 1088, h: 44,
          style: { fontSize: 24, color: MUTED },
          start: sec(1.2),
          enter: 'fade',
        }),
      },
    }),

    outro: scene({
      label: '结尾',
      duration: sec(3),
      background: BG,
      transition: { type: 'fadeBlack', duration: sec(0.7) },
      layers: {
        backdrop,
        mark: layer('mark', { x: 550, y: 130, w: 180, h: 180, enter: 'scale', animFrames: 18 }),
        title: layer('outroTitle', {
          x: 140, y: 356, w: 1000, h: 70,
          style: { fontSize: 46, fontWeight: 700, align: 'center', color: INK },
          start: sec(0.3),
          enter: 'fadeUp',
        }),
        command: layer('command', {
          x: 490, y: 470, w: 300, h: 64,
          style: {
            fontSize: 26,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
            align: 'center',
            valign: 'middle',
            color: AMBER,
            background: '#171c26',
            radius: 14,
          },
          start: sec(0.7),
          enter: 'fade',
        }),
      },
    }),
  },

  sequence: ['intro', 'how', 'data', 'media', 'motion', 'outro'],

  // Sounds and subtitles over the whole video. On the canvas: a node wired to the output.
  tracks: {
    music: track('music', { volume: 0.6, fadeIn: 1.5, fadeOut: 2 }),
    subs: track('subs', { style: { fontSize: 26 } }),
  },
});

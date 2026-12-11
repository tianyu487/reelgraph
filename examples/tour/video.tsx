/**
 * ReelGraph 功能介绍：这段视频本身由 ReelGraph 制作。每一张图、每一段动画都是 ReelGraph 的图示，
 * 数据和拟合在渲染时现场计算。1920 × 1080，30 fps。
 *
 * 字幕按场景写（相对场景开始的秒数），由 `cues()` 换算到成片时间：每个场景以 15 帧淡入接上一个，
 * 所以场景在成片里的起点 = 前一场景起点 + 前一场景时长 − 15 帧。
 */
import { captions, defineVideo, fonts, image, layer, scene, text, track, video } from 'reelgraph';
import type { Layer, Scene } from 'reelgraph';
import { bode } from '../figures/bode';
import { damped } from '../figures/damped';
import { explode } from '../figures/explode';
import { field } from '../figures/field';
import { histogram } from '../figures/histogram';
import { incline } from '../figures/incline';
import { kinetics } from '../figures/kinetics';
import { europe } from '../figures/map';
import { micrograph } from '../figures/micrograph';
import { multipanel } from '../figures/panels';
import { pendulum } from '../figures/pendulum';
import { protocol } from '../figures/protocol';
import { oscillator } from '../figures/spring';
import { track as gateTrack } from '../figures/track';
import { workflow } from '../figures/workflow';
import { figure1 } from '../showcase/figs/figure1';
import { core } from './figs/core';
import { doseGroups, doseSweep } from './figs/dose';
import { fitBase, fitRes, fitText } from './figs/fit';
import { figure1Cell, figure1CellDraft } from './figs/journal';
import { markCover, markText } from './figs/marks';
import { titleWave } from './figs/title';
import badColourPng from './images/badColour.png';
import badColourDeutanPng from './images/badColour-deutan.png';
import badCoverPng from './images/badCover.png';
import badTextPng from './images/badText.png';
import editorClip from './recordings/editor.mp4';
import aiClip from './recordings/ai.mp4';

const FPS = 30;
const sec = (s: number) => Math.round(s * FPS);
const FADE_FRAMES = 15;
const fade = { type: 'fade', duration: FADE_FRAMES } as const;

// colours of the tour
const INK = '#10202e';
const MUTED = '#5a6b7b';
const ORANGE = '#e69f00';
const RED = '#c0392b';
const GREEN = '#1e8449';
const PANEL = '#eef2f5';

/** The chapter heading: its number in orange, its name in ink. */
const chapterNo = { x: 80, y: 36, w: 110, h: 72, style: { fontSize: 52, fontWeight: 800, color: ORANGE, valign: 'middle' } } as const;
const chapterName = { x: 180, y: 36, w: 1400, h: 72, style: { fontSize: 46, fontWeight: 700, color: INK, valign: 'middle' } } as const;
/** A step in the right-hand column: number k from 0. */
const step = (k: number, start: number) =>
  ({ x: 1320, y: 190 + k * 165, w: 540, h: 140, start, enter: 'fadeUp', animFrames: 18, style: { fontSize: 30, color: INK, lineHeight: 1.45 } }) as const;
/** The 16:9 figure area left of the steps. */
const figBox = { x: 60, y: 140, w: 1220, h: 686 } as const;
/** A caption under a card. */
const cap = (x: number, y: number, w: number, start = 0) =>
  ({ x, y, w, h: 44, start, enter: 'fade', style: { fontSize: 27, color: MUTED, align: 'center' } }) as const;
const heading = (no: string, name: string) => ({ no: layer(no, chapterNo), name: layer(name, chapterName) });
/** A message from the checker: red for an error, orange for a suggestion. */
const message = (y: number, start: number, duration: number, color = RED) =>
  ({ x: 1210, y, w: 650, h: 520, start, duration, enter: 'fadeUp', animFrames: 15, style: { fontSize: 27, color, lineHeight: 1.5 } }) as const;
/** A pulsing outline: on, dim, on, dim, on. */
const pulse = (start: number, duration: number) => ({
  start,
  duration,
  style: { background: 'transparent' },
  keyframes: { 0: { opacity: 0 }, 8: { opacity: 1 }, 20: { opacity: 0.25 }, 32: { opacity: 1 }, 44: { opacity: 0.25 }, 56: { opacity: 1 } },
});

/** Subtitles of one scene, in seconds from the start of that scene. */
type Cue = [start: number, end: number, text: string];

const scenes: Record<string, Scene> = {};
const subs: Record<string, Cue[]> = {};
const add = (id: string, s: Scene, cues: Cue[]) => {
  scenes[id] = s;
  subs[id] = cues;
};
const sceneOf = (label: string, seconds: number, layers: Record<string, Layer>, background = '#ffffff') =>
  scene({ label, duration: sec(seconds), background, transition: fade, layers });

// ── 00 片头 ────────────────────────────────────────────────────────────────
add(
  'intro',
  scene({
    label: '00 片头',
    duration: sec(8),
    background: INK,
    layers: {
      wave: layer('titleWave', {
        x: 160, y: 660, w: 1600, h: 300,
        style: { background: 'transparent' },
        keyframes: { 0: { params: { tEnd: 0.05 } }, [sec(4)]: { params: { tEnd: 10 }, ease: 'inOutCubic' } },
      }),
      title: layer('title', { x: 160, y: 240, w: 1600, h: 170, enter: 'fadeUp', animFrames: 20, style: { fontSize: 132, fontWeight: 800, color: '#ffffff', align: 'center' } }),
      tagline: layer('tagline', { x: 160, y: 440, w: 1600, h: 80, start: 12, enter: 'fadeUp', style: { fontSize: 44, color: '#d6e2ec', align: 'center' } }),
      madeWith: layer('madeWith', { x: 160, y: 545, w: 1600, h: 60, start: sec(1.5), enter: 'fade', style: { fontSize: 30, color: ORANGE, align: 'center' } }),
    },
  }),
  [[0.5, 7.5, 'ReelGraph 功能介绍——本视频由 ReelGraph 自己制作']],
);

// ── 01 核心思路 ─────────────────────────────────────────────────────────────
add(
  'core',
  sceneOf('01 核心思路', 20, {
    ...heading('no1', 'ch1'),
    core: layer('core', {
      ...figBox,
      keyframes: {
        0: { params: { k: 0.02, v: 1 } },
        [sec(1.5)]: { params: { k: 0.02 } },
        [sec(4.5)]: { params: { k: 1 }, ease: 'inOutCubic' },
        [sec(8)]: { params: { v: 1 } },
        [sec(15)]: { params: { v: 9 }, ease: 'linear' },
      },
    }),
    s1: layer('s11', step(0, sec(0.5))),
    s2: layer('s12', step(1, sec(4.5))),
    s3: layer('s13', step(2, sec(8))),
    s4: layer('s14', step(3, sec(14))),
  }),
  [
    [0.5, 4.3, '一份工程有两层：代码层描述图和动画，可以由你或 AI 编写'],
    [4.5, 7.8, '画布层只记录你在编辑器里手动改过的字段'],
    [8.0, 13.8, '两层按元素 id 逐字段合并：代码改了多少版，手动调整都不会丢'],
    [14.0, 19.5, '同一份工程，既是编辑器里的预览，也是导出的 MP4 和 PDF'],
  ],
);

// ── 02 数据图与拟合 ─────────────────────────────────────────────────────────
add(
  'fit',
  sceneOf('02 数据图与拟合', 16, {
    ...heading('no2', 'ch2'),
    // the points are uncovered over 3 s, then the curve is drawn over 3.5 s
    base: layer('fitBase', {
      ...figBox,
      keyframes: {
        0: { params: { tData: 0, tEnd: 0.01 } },
        [sec(0.5)]: { params: { tData: 0 } },
        [sec(3.5)]: { params: { tData: 4.4, tEnd: 0.01 }, ease: 'linear' },
        [sec(7)]: { params: { tEnd: 4.3 }, ease: 'inOutCubic' },
      },
    }),
    text: layer('fitText', { ...figBox, start: sec(7.5), enter: 'fade', animFrames: 20, style: { background: 'transparent' } }),
    res: layer('fitRes', { ...figBox, start: sec(10), enter: 'fadeUp', animFrames: 20, style: { background: 'transparent' } }),
    s1: layer('s21', step(0, sec(0.5))),
    s2: layer('s22', step(1, sec(3.8))),
    s3: layer('s23', step(2, sec(7.5))),
    s4: layer('s24', step(3, sec(10))),
  }),
  [
    [0.3, 3.5, '读入测量数据：每个点逐点保留，误差棒来自数据'],
    [3.7, 7.3, '拟合：模型写成公式，参数由加权最小二乘算出'],
    [7.5, 10.8, '参数和不确定度由拟合算出，图上没有手写的数字'],
    [11.0, 15.5, '残差图：一眼看出拟合是否合理'],
  ],
);

// four live figures: each parameter is swept while the scene plays
const card = (x: number, y: number) => ({ x, y, w: 860, h: 385 });
add(
  'gallery',
  sceneOf(
    '02 参数驱动的图集',
    13,
    {
      ...heading('no2', 'ch2b'),
      bode: layer('bode', {
        ...card(80, 120), enter: 'fadeUp',
        keyframes: { 0: { params: { C: 10 } }, [sec(1)]: { params: { C: 10 } }, [sec(9)]: { params: { C: 1000 }, ease: 'inOutQuad' } },
      }),
      capBode: layer('capBode', cap(80, 508, 860)),
      kin: layer('kinetics', {
        ...card(980, 120), start: 10, enter: 'fadeUp',
        keyframes: {
          0: { params: { k1: 0.1, k2: 0.4, k3: 1 } },
          [sec(1)]: { params: { k1: 0.1, k2: 0.4, k3: 1 } },
          [sec(9)]: { params: { k1: 0.3, k2: 0.6, k3: 1.5 }, ease: 'inOutQuad' },
        },
      }),
      capKin: layer('capKin', cap(980, 508, 860, 10)),
      field: layer('field', {
        ...card(80, 555), start: 20, enter: 'fadeUp',
        keyframes: { 0: { params: { d: 0.1 } }, [sec(1)]: { params: { d: 0.1 } }, [sec(9)]: { params: { d: 0.8 }, ease: 'inOutQuad' } },
      }),
      capField: layer('capField', cap(80, 943, 860, 20)),
      damped: layer('damped', {
        ...card(980, 555), start: 30, enter: 'fadeUp',
        keyframes: { 0: { params: { gamma: 0 } }, [sec(1)]: { params: { gamma: 0 } }, [sec(9)]: { params: { gamma: 2 }, ease: 'inOutQuad' } },
      }),
      capDamped: layer('capDamped', cap(980, 943, 860, 30)),
    },
    PANEL,
  ),
  [
    [0.3, 6.5, '每张图都由参数驱动：拖动一个参数，曲线、读数、标注一起重算'],
    [6.7, 12.5, '对数坐标、双纵轴、热图、等值线、色标……都由同一套引擎绘制'],
  ],
);

// ── 03 统计检验 ─────────────────────────────────────────────────────────────
add(
  'dose',
  sceneOf('03 剂量反应', 13, {
    ...heading('no3', 'ch3'),
    sweep: layer('doseSweep', {
      ...figBox,
      keyframes: { 0: { params: { lc: -2.5 } }, [sec(2)]: { params: { lc: -2.5 } }, [sec(11)]: { params: { lc: 1.45 }, ease: 'inOutQuad' } },
    }),
    s1: layer('s31', step(0, sec(0.5))),
    s2: layer('s32', step(1, sec(3))),
    s3: layer('s33', step(2, sec(6))),
  }),
  [
    [0.3, 5.8, '剂量反应：每一孔的数据都参与 4 参数 logistic 拟合'],
    [6.0, 12.5, '游标扫过浓度，读数由拟合模型实时计算；IC₅₀ 及其不确定度同样来自拟合'],
  ],
);
add(
  'groups',
  sceneOf('03 组间比较', 10, {
    ...heading('no3', 'ch3b'),
    groups: layer('doseGroups', { ...figBox, enter: 'fadeUp' }),
    s1: layer('s34', step(0, sec(0.8))),
    s2: layer('s35', step(1, sec(3))),
    s3: layer('s36', step(2, sec(5.5))),
  }),
  [
    [0.3, 5.3, '组间比较：Welch t 检验加 Holm 多重比较校正'],
    [5.5, 9.5, 'P 值在渲染时由数据算出，括号自动排布、互不遮挡'],
  ],
);

// ── 04 物理仿真 ─────────────────────────────────────────────────────────────
add(
  'pendulum',
  sceneOf('04 大角度单摆', 13, {
    ...heading('no4', 'ch4'),
    // 4.2 s of motion over 13 s of video: 0.32 times real speed, said on screen
    pend: layer('pendulum', { x: 110, y: 125, w: 1700, h: 820, time: { from: 0, speed: 0.32 } }),
    slow: layer('slowTag', { x: 1480, y: 44, w: 380, h: 56, style: { fontSize: 26, color: '#ffffff', background: MUTED, radius: 28, align: 'center', valign: 'middle' } }),
  }),
  [
    [0.3, 6.8, '大角度单摆：直接数值求解运动方程，不做小角近似'],
    [7.0, 12.5, '周期由事件检测得到，并与椭圆积分的精确解对照；画面为 0.32 倍慢放'],
  ],
);
add(
  'mechanics',
  sceneOf(
    '04 力学示意',
    13,
    {
      ...heading('no4', 'ch4b'),
      spring: layer('oscillator', {
        x: 60, y: 140, w: 860, h: 430, time: { from: 0, speed: 1 },
        keyframes: { 0: { params: { A: 0 } }, [sec(2)]: { params: { A: 0.03 }, ease: 'outCubic' } },
      }),
      capSpring: layer('capSpring', cap(60, 575, 860)),
      incline: layer('incline', {
        x: 1060, y: 140, w: 660, h: 432, start: 10, enter: 'fadeUp',
        keyframes: { 0: { params: { theta: 22 } }, [sec(2)]: { params: { theta: 22 } }, [sec(8)]: { params: { theta: 30 }, ease: 'inOutQuad' } },
      }),
      capIncline: layer('capIncline', cap(1000, 575, 860, 10)),
      track: layer('track', {
        x: 380, y: 635, w: 840, h: 350, start: 20, enter: 'fadeUp',
        keyframes: { 0: { params: { s: 0 } }, [sec(2)]: { params: { s: 0 } }, [sec(10)]: { params: { s: 0.8 }, ease: 'inQuad' } },
      }),
      capTrack: layer('capTrack', { x: 1240, y: 780, w: 600, h: 90, start: 20, enter: 'fade', style: { fontSize: 27, color: MUTED } }),
    },
    PANEL,
  ),
  [
    [0.3, 6.3, '弹簧振子、斜面、光电门：几何关系由约束保证，参数一变，整张图随之重算'],
    [6.5, 12.5, '图里的周期、角度、位置都是公式算出来的，不会和图形对不上'],
  ],
);

// ── 05 示意图 ───────────────────────────────────────────────────────────────
add(
  'explode',
  sceneOf('05 三维爆炸图', 11, {
    ...heading('no5', 'ch5'),
    explode: layer('explode', {
      x: 120, y: 140, w: 1000, h: 750,
      keyframes: {
        0: { params: { k: 0 } }, [sec(1.5)]: { params: { k: 0 } },
        [sec(5)]: { params: { k: 1.2 }, ease: 'inOutCubic' }, [sec(7)]: { params: { k: 1.2 } },
        [sec(10)]: { params: { k: 0 }, ease: 'inOutCubic' },
      },
    }),
    s1: layer('s51', step(0, sec(0.5))),
    s2: layer('s52', step(1, sec(4))),
  }),
  [
    [0.3, 5.5, '三维示意图：零件按真实尺寸建模，一个参数控制分开程度'],
    [5.7, 10.5, '投影、遮挡、标注线都自动计算'],
  ],
);
add(
  'schematics',
  sceneOf(
    '05 流程与图标',
    11,
    {
      ...heading('no5', 'ch5b'),
      protocol: layer('protocol', { x: 160, y: 140, w: 1600, h: 507, enter: 'slideLeft', animFrames: 24 }),
      workflow: layer('workflow', { x: 160, y: 680, w: 1600, h: 315, start: sec(3), enter: 'slideRight', animFrames: 24 }),
    },
    '#ffffff',
  ),
  [
    [0.3, 5.0, '流程图和时间线：方框按文字自动定大小，时间轴用真实的周数'],
    [5.2, 10.5, '内置开源科研图标库，署名自动写进图注'],
  ],
);

// ── 06 地图与图像 ───────────────────────────────────────────────────────────
add(
  'maps',
  sceneOf(
    '06 地图与图像',
    13,
    {
      ...heading('no6', 'ch6'),
      europe: layer('europe', {
        x: 60, y: 130, w: 900, h: 660, enter: 'fadeUp',
        keyframes: { 0: { scale: 1 }, [sec(12)]: { scale: 1.06, ease: 'linear' } },
      }),
      capEurope: layer('capEurope', cap(60, 830, 900)),
      micro: layer('micrograph', {
        x: 990, y: 300, w: 880, h: 308, start: sec(2.5), enter: 'fadeUp',
        keyframes: { 0: { scale: 1 }, [sec(9)]: { scale: 1.06, ease: 'linear' } },
      }),
      capMicro: layer('capMicro', cap(990, 640, 880, sec(2.5))),
    },
    '#ffffff',
  ),
  [
    [0.3, 6.0, '地图：等积圆锥投影，比例尺按投影计算，只在 44.5°N 附近准确，检查会提醒这一点'],
    [6.2, 12.5, '显微图：比例尺、放大框、单细胞定量都与像素尺寸挂钩'],
  ],
);

// ── 07 排版与期刊规范 ───────────────────────────────────────────────────────
const journalBox = { x: 60, y: 140, w: 1012, h: 686 } as const;
add(
  'journal',
  sceneOf('07 期刊规范', 17, {
    ...heading('no7', 'ch7'),
    nature: layer('figure1', { ...journalBox, duration: sec(5.5), exit: 'fade', animFrames: 12 }),
    draft: layer('figure1CellDraft', { ...journalBox, start: sec(5.5), duration: sec(5.5), enter: 'fade', exit: 'fade', animFrames: 12 }),
    cell: layer('figure1Cell', { ...journalBox, w: Math.round((1012 * 174) / 183), start: sec(11), enter: 'fade', animFrames: 12 }),
    tNature: layer('jNature', { x: 1130, y: 200, w: 740, h: 400, duration: sec(5.5), enter: 'fadeUp', style: { fontSize: 30, color: INK, lineHeight: 1.5 } }),
    tDraft: layer('jDraft', { x: 1130, y: 200, w: 740, h: 500, start: sec(5.5), duration: sec(5.5), enter: 'fadeUp', style: { fontSize: 28, color: RED, lineHeight: 1.5 } }),
    tCell: layer('jCell', { x: 1130, y: 200, w: 740, h: 400, start: sec(11), enter: 'fadeUp', style: { fontSize: 30, color: GREEN, lineHeight: 1.5 } }),
  }),
  [
    [0.3, 5.3, '期刊预设：这张组图按 Nature 双栏排版，宽 183 mm，文字不小于 5 pt'],
    [5.5, 10.8, '改投 Cell：换上 Cell 预设，导出时立即指出宽度和字号不合规'],
    [11.0, 16.5, '改成 174 mm、文字 6 pt 后通过检查；面板字母也换成 Cell 的大写样式'],
  ],
);
add(
  'panels',
  sceneOf('07 组图', 9, {
    ...heading('no7', 'ch7b'),
    panels: layer('multipanel', { x: 60, y: 140, w: 1220, h: 686, enter: 'fadeUp' }),
    hist: layer('histogram', { x: 1320, y: 250, w: 540, h: 345, start: sec(2), enter: 'fadeUp' }),
    capHist: layer('capHist', cap(1320, 610, 540, sec(2))),
    s1: layer('s71', { ...step(3, sec(4)), y: 690 }),
  }),
  [[0.3, 8.5, '组图：面板对齐、字号统一、面板字母自动编号；断轴、箱线图、直方图都内置']],
);

// ── 08 自动检查 ─────────────────────────────────────────────────────────────
const badBox = { x: 60, y: 160, w: 1120, h: 630 } as const;
add(
  'checks',
  sceneOf('08 自动检查', 26, {
    ...heading('no8', 'ch8'),
    // 1. a label across the curve
    badText: layer('badText', { ...badBox, duration: sec(6.5), enter: 'fade', exit: 'fade', animFrames: 12 }),
    markText: layer('markText', { ...badBox, ...pulse(sec(1), sec(5.5)) }),
    mText: layer('mText', message(200, sec(1), sec(5.5))),
    // 2. a box over the data
    badCover: layer('badCover', { ...badBox, start: sec(6.5), duration: sec(6.5), enter: 'fade', exit: 'fade', animFrames: 12 }),
    markCover: layer('markCover', { ...badBox, ...pulse(sec(7.5), sec(5.5)) }),
    mCover: layer('mCover', message(200, sec(7.5), sec(5.5))),
    // 3. red and green, and what a deuteranope sees
    badColour: layer('badColour', { x: 60, y: 170, w: 880, h: 495, start: sec(13), duration: sec(7), enter: 'fade', exit: 'fade', animFrames: 12 }),
    deutan: layer('badColourDeutan', { x: 980, y: 170, w: 880, h: 495, start: sec(14.5), duration: sec(5.5), enter: 'fade', exit: 'fade', animFrames: 12 }),
    capNormal: layer('capNormal', { ...cap(60, 670, 880, sec(13)), duration: sec(7) }),
    capDeutan: layer('capDeutan', { ...cap(980, 670, 880, sec(14.5)), duration: sec(5.5) }),
    mColour: layer('mColour', { x: 160, y: 740, w: 1600, h: 200, start: sec(15.5), duration: sec(4.5), enter: 'fadeUp', style: { fontSize: 28, color: '#b9770e', align: 'center', lineHeight: 1.5 } }),
    // 4. a unit error: nothing is drawn
    unitCode: layer('unitCode', {
      x: 160, y: 220, w: 1600, h: 220, start: sec(20), enter: 'fadeUp',
      style: { fontSize: 32, color: '#e8eef4', background: INK, radius: 12, padding: 32, fontFamily: fonts.mono, lineHeight: 1.6 },
    }),
    unitMsg: layer('unitMsg', { x: 160, y: 500, w: 1600, h: 200, start: sec(21.5), enter: 'fadeUp', style: { fontSize: 32, color: RED, align: 'center', lineHeight: 1.6 } }),
  }),
  [
    [0.3, 6.3, '自动检查①：文字压线。每次预览和导出都会检查'],
    [6.5, 12.8, '自动检查②：说明框盖住了数据点'],
    [13.0, 19.8, '自动检查③：红绿色盲读者看来，这两条曲线几乎同色'],
    [20.0, 25.5, '自动检查④：单位不一致时直接拒绝绘制，不会画出一张错图'],
  ],
);

// ── 09 编辑器 ───────────────────────────────────────────────────────────────
// recordings/record.mjs films the editor (46 s) and the AI panel (23 s); the cue times below are the
// moments it noted in recordings/marks.json.
add(
  'editor',
  sceneOf(
    '09 编辑器',
    47,
    {
      clip: layer('editorClip', { x: 160, y: 125, w: 1600, h: 900, style: { fit: 'contain', radius: 10 } }),
      ...heading('no9', 'ch9'),
    },
    PANEL,
  ),
  [
    [0.3, 5.6, '流程视图：素材、场景和输出连成一张图'],
    [5.75, 12.1, '画面视图：直接拖动图层，改动记进 canvas.json，随时撤销'],
    [12.25, 24.4, '关键帧：在两个时刻摆好位置，中间自动插值'],
    [24.5, 30.4, '界面语言可以在中文和英文之间切换'],
    [30.6, 36.0, '图示视图：参数、检查结果一目了然'],
    [36.2, 46.5, '拖动图形改的是参数：这里只有振幅 A 在变，检查实时重跑'],
  ],
);

// ── 10 AI 助手 ──────────────────────────────────────────────────────────────
// the clip is drawn 1.5 times larger (scale is about the layer's centre) while the AI panel is what matters:
// the box moves so that the clip's right edge meets the picture's margin (x = 1880) and its point y = 380 lands at y = 575
const AI_ZOOM = 1.5;
const aiWide = { x: 160, y: 125, scale: 1 };
const aiNear = { x: Math.round(1880 - 800 - AI_ZOOM * 800), y: Math.round(575 - 450 - AI_ZOOM * (380 - 450)), scale: AI_ZOOM };
add(
  'ai',
  sceneOf(
    '10 AI 助手',
    24,
    {
      clip: layer('aiClip', {
        ...aiWide,
        w: 1600,
        h: 900,
        style: { fit: 'contain', radius: 10 },
        keyframes: {
          [sec(1)]: aiWide,
          [sec(2.2)]: aiNear,
          [sec(18.4)]: aiNear,
          [sec(19.6)]: aiWide,
        },
      }),
      // a band behind the heading, which the enlarged clip would otherwise run under
      band: layer('blank', { x: 0, y: 0, w: 1920, h: 124, style: { background: PANEL } }),
      ...heading('no10', 'ch10'),
      demo: layer('demoTag', { x: 1520, y: 44, w: 340, h: 56, style: { fontSize: 26, color: '#ffffff', background: ORANGE, radius: 28, align: 'center', valign: 'middle' } }),
    },
    PANEL,
  ),
  [
    [0.3, 4.5, '演示：用脚本模型代替真实的 AI 服务，回复是预先写好的'],
    [4.6, 7.9, '一句话需求：绘制弹簧振子并生成简谐振动动画'],
    [8.0, 11.4, '自动检查发现：在取值范围内弹簧会被压穿，AI 随即修正'],
    [11.5, 14.6, '修正后全部检查通过，编辑器才重新载入'],
    [14.7, 18.5, '展开可以看到检查的原话：哪组参数出了问题'],
    [18.7, 23.5, '新图示进入编辑器，在整个取值范围内通过检查'],
  ],
);

// ── 11 导出与复现 ───────────────────────────────────────────────────────────
const outRow = (k: number) =>
  ({ x: 1000, y: 170 + k * 118, w: 860, h: 100, start: sec(1 + k * 1.2), enter: 'slideLeft', animFrames: 20, style: { fontSize: 30, color: INK, background: '#ffffff', radius: 12, padding: 22, valign: 'middle' } }) as const;
add(
  'export',
  sceneOf(
    '11 导出与复现',
    16,
    {
      ...heading('no11', 'ch11'),
      cli: layer('cli', {
        x: 60, y: 170, w: 880, h: 640, enter: 'fadeUp',
        style: { fontSize: 25, color: '#e8eef4', background: INK, radius: 12, padding: 30, fontFamily: fonts.mono, lineHeight: 1.7 },
      }),
      o1: layer('out1', outRow(0)),
      o2: layer('out2', outRow(1)),
      o3: layer('out3', outRow(2)),
      o4: layer('out4', outRow(3)),
      o5: layer('out5', outRow(4)),
      o6: layer('out6', outRow(5)),
    },
    PANEL,
  ),
  [
    [0.3, 7.5, '导出：视频、矢量图、字幕和数值报告，都从同一份工程生成'],
    [7.7, 15.5, '代码和画布文件就是全部来源：同样的输入在另一台电脑上导出，SVG 逐字节相同'],
  ],
);

// ── 12 结尾 ─────────────────────────────────────────────────────────────────
add(
  'outro',
  scene({
    label: '12 结尾',
    duration: sec(10),
    background: INK,
    transition: fade,
    layers: {
      wave: layer('titleWave', {
        x: 160, y: 700, w: 1600, h: 260,
        style: { background: 'transparent' },
        keyframes: { 0: { params: { tEnd: 0.05 } }, [sec(5)]: { params: { tEnd: 10 }, ease: 'inOutCubic' } },
      }),
      title: layer('title', { x: 160, y: 200, w: 1600, h: 170, enter: 'fadeUp', animFrames: 20, style: { fontSize: 120, fontWeight: 800, color: '#ffffff', align: 'center' } }),
      end1: layer('end1', { x: 160, y: 400, w: 1600, h: 70, start: 15, enter: 'fadeUp', style: { fontSize: 40, color: '#d6e2ec', align: 'center' } }),
      end2: layer('end2', { x: 160, y: 500, w: 1600, h: 60, start: sec(1.5), enter: 'fade', style: { fontSize: 32, color: ORANGE, align: 'center', fontFamily: fonts.mono } }),
      end3: layer('end3', { x: 160, y: 580, w: 1600, h: 60, start: sec(2.5), enter: 'fade', style: { fontSize: 28, color: '#9fb3c4', align: 'center' } }),
    },
  }),
  [[0.5, 9.5, '精确、可复现、可编辑——ReelGraph']],
);

const sequence = Object.keys(scenes);

/** Scene-relative cues → cues on the finished video's clock. */
function cues(): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  let startFrame = 0;
  sequence.forEach((id, i) => {
    if (i > 0) startFrame += scenes[sequence[i - 1]].duration - FADE_FRAMES;
    const t0 = startFrame / FPS;
    for (const [a, b, t] of subs[id]) out.push({ start: +(t0 + a).toFixed(2), end: +(t0 + b).toFixed(2), text: t });
  });
  return out;
}

export default defineVideo({
  name: 'ReelGraph 功能介绍',
  width: 1920,
  height: 1080,
  fps: FPS,
  assets: {
    titleWave, core, fitBase, fitText, fitRes, bode, kinetics, field, damped, doseSweep, doseGroups,
    pendulum, oscillator, incline, track: gateTrack, explode, protocol, workflow, europe, micrograph,
    figure1, figure1Cell, figure1CellDraft, multipanel, histogram, markText, markCover,
    badText: image(badTextPng, { label: '错误示例：文字压线' }),
    badCover: image(badCoverPng, { label: '错误示例：数据被遮挡' }),
    badColour: image(badColourPng, { label: '错误示例：只靠红绿区分' }),
    badColourDeutan: image(badColourDeutanPng, { label: '红绿色盲模拟' }),
    editorClip: video(editorClip, { label: '编辑器录屏' }),
    aiClip: video(aiClip, { label: 'AI 助手录屏' }),

    title: text('ReelGraph', { label: '片名' }),
    tagline: text('精确的科研插图与讲解视频编辑器', { label: '片名副标题' }),
    madeWith: text('本视频的每一张图、每一段动画都由 ReelGraph 生成', { label: '片头说明' }),

    no1: text('01', { label: '第 1 章编号' }),
    ch1: text('核心思路：代码 + 画布', { label: '第 1 章标题' }),
    s11: text('① 代码层\n图、数据、动画写成 TypeScript', { label: '第 1 章步骤 1' }),
    s12: text('② 画布层\n编辑器里的拖动和调参', { label: '第 1 章步骤 2' }),
    s13: text('③ 逐字段合并\n代码更新不冲掉手动修改', { label: '第 1 章步骤 3' }),
    s14: text('④ 一份工程\n预览、MP4、PDF 同源', { label: '第 1 章步骤 4' }),

    no2: text('02', { label: '第 2 章编号' }),
    ch2: text('数据图与拟合', { label: '第 2 章标题' }),
    s21: text('① 读入 CSV\n每个测量点逐点保留，误差棒来自数据', { label: '第 2 章步骤 1' }),
    s22: text('② 拟合\n模型写成公式，参数由最小二乘算出', { label: '第 2 章步骤 2' }),
    s23: text('③ 结果写进图里\n数值和不确定度由拟合算出，不手写', { label: '第 2 章步骤 3' }),
    s24: text('④ 残差\n一眼看出拟合是否合理', { label: '第 2 章步骤 4' }),
    ch2b: text('参数驱动：拖动参数，整张图重算', { label: '第 2 章图集标题' }),
    capBode: text('伯德图：电容 C 从 10 nF 到 1000 nF', { label: '图集说明 1' }),
    capKin: text('一级反应：三个速率常数同时增大', { label: '图集说明 2' }),
    capField: text('电偶极子电势：半间距 d 从 0.1 m 到 0.8 m', { label: '图集说明 3' }),
    capDamped: text('阻尼振动：阻尼系数 γ 从 0 到 2 s⁻¹（测量点不变）', { label: '图集说明 4' }),

    no3: text('03', { label: '第 3 章编号' }),
    ch3: text('统计：剂量反应拟合', { label: '第 3 章标题' }),
    s31: text('① 4 参数 logistic\n每孔数据都参与拟合', { label: '第 3 章步骤 1' }),
    s32: text('② IC₅₀ 与不确定度\n由拟合给出，95% 置信带', { label: '第 3 章步骤 2' }),
    s33: text('③ 游标读数\n由模型实时计算', { label: '第 3 章步骤 3' }),
    ch3b: text('统计：组间比较', { label: '第 3 章标题 2' }),
    s34: text('① Welch t 检验\n不假设方差相等', { label: '第 3 章步骤 4' }),
    s35: text('② Holm 校正\n多重比较', { label: '第 3 章步骤 5' }),
    s36: text('③ 显著性括号\nP 值现场计算，自动排布', { label: '第 3 章步骤 6' }),

    no4: text('04', { label: '第 4 章编号' }),
    ch4: text('物理仿真：大角度单摆', { label: '第 4 章标题' }),
    slowTag: text('画面为 0.32 倍慢放', { label: '慢放说明' }),
    ch4b: text('物理仿真：约束与几何', { label: '第 4 章标题 2' }),
    capSpring: text('弹簧振子：振幅 A 从 0 增到 3 cm，按真实时间振动', { label: '弹簧说明' }),
    capIncline: text('斜面：倾角 22° → 30°，力的分解随之重算', { label: '斜面说明' }),
    capTrack: text('斜轨与光电门：\n小球位置 s 从 0 到 0.8', { label: '斜轨说明' }),

    no5: text('05', { label: '第 5 章编号' }),
    ch5: text('示意图：三维爆炸图', { label: '第 5 章标题' }),
    s51: text('① 按尺寸建模\n一个参数控制分开程度', { label: '第 5 章步骤 1' }),
    s52: text('② 自动投影\n遮挡和标注线随之更新', { label: '第 5 章步骤 2' }),
    ch5b: text('示意图：流程、时间线与图标', { label: '第 5 章标题 2' }),

    no6: text('06', { label: '第 6 章编号' }),
    ch6: text('地图与显微图像', { label: '第 6 章标题' }),
    capEurope: text('等积圆锥投影；比例尺在 44.5°N 处准确', { label: '地图说明' }),
    capMicro: text('荧光显微图（合成示例）：比例尺、放大框、单细胞定量', { label: '显微图说明' }),

    no7: text('07', { label: '第 7 章编号' }),
    ch7: text('排版与期刊规范', { label: '第 7 章标题' }),
    jNature: text('Nature 双栏预设\n\n宽 183 mm\n文字 ≥ 5 pt\n面板字母 a b c d\n\n✓ 检查通过', { label: '期刊说明 1' }),
    jDraft: text('换成 Cell 双栏预设\n\n✗ 宽度应为 174 mm，现在是 183 mm\n✗ 文字不小于 6 pt，最小的是 5 pt', { label: '期刊说明 2' }),
    jCell: text('改为 174 mm、文字 6 pt\n面板字母改为 A B C D\n\n✓ 通过 Cell 规范检查', { label: '期刊说明 3' }),
    ch7b: text('排版：组图', { label: '第 7 章标题 2' }),
    capHist: text('直方图与分布曲线', { label: '直方图说明' }),
    s71: text('拟合 · 残差 · 箱线图 · 断轴\n面板对齐、字号统一', { label: '组图说明' }),

    no8: text('08', { label: '第 8 章编号' }),
    ch8: text('自动检查', { label: '第 8 章标题' }),
    mText: text('✗ 文字碰撞\n\n“振幅按指数衰减”（note）\n被 curve 的线条穿过。\n\n移开文字，或给有意重叠的对象写 overlap: true', { label: '检查提示 1' }),
    mCover: text('✗ 数据被遮挡\n\n后画的 box 是不透明的，\n盖住了 pts、curve 的数据。\n\n把它写在数据前面、给它透明的 fill，或移开', { label: '检查提示 2' }),
    capNormal: text('正常色觉', { label: '色觉说明 1' }),
    capDeutan: text('红绿色盲（绿色盲）模拟', { label: '色觉说明 2' }),
    mColour: text('建议：a（#d0312d）与 b（#4d9f3a）对红绿色盲读者几乎是同一种颜色（模拟后 ΔE = 8.7）\n可换色或加不同的标记、线型', { label: '检查提示 3' }),
    unitCode: text("frame({ x: { range: ['0 s', '4.3 s'] },\n        y: { range: [-2, 3] } })      // 漏写了 cm", { label: '单位错误代码' }),
    unitMsg: text('✗ objects.pts.y："x" 列是 长度（m），坐标轴需要 无量纲\n有图示无法绘制，没有写出文件', { label: '检查提示 4' }),

    no9: text('09', { label: '第 9 章编号' }),
    ch9: text('编辑器', { label: '第 9 章标题' }),
    no10: text('10', { label: '第 10 章编号' }),
    ch10: text('AI 助手', { label: '第 10 章标题' }),
    blank: text('', { label: '标题底色' }),
    demoTag: text('演示 · 脚本模型', { label: '演示标记' }),

    no11: text('11', { label: '第 11 章编号' }),
    ch11: text('导出与复现', { label: '第 11 章标题' }),
    cli: text(
      '$ npx reelgraph check\n检查通过：18 个场景，281.5 秒\n\n$ npx reelgraph render --out out/tour.mp4\n→ out/tour.mp4、out/tour.srt\n\n$ npx reelgraph figure fitBase --format pdf,svg\n→ figures/fitBase.pdf、figures/fitBase.svg\n\n$ npx reelgraph values fitBase\n"gamma": { "value": 0.443739…,\n           "uncertainty": 0.009532…,\n           "unit": "s^-1" }',
      { label: '命令行' },
    ),
    out1: text('MP4 · H.264，1920 × 1080', { label: '导出 1' }),
    out2: text('SVG · PDF · PNG，矢量与位图', { label: '导出 2' }),
    out3: text('SRT 字幕', { label: '导出 3' }),
    out4: text('数值报告：参数、不确定度、P 值', { label: '导出 4' }),
    out5: text('替代文字写进 SVG（无障碍）', { label: '导出 5' }),
    out6: text('源码 + canvas.json：完整可复现', { label: '导出 6' }),

    end1: text('精确 · 可复现 · 可编辑', { label: '结尾 1' }),
    end2: text('github.com/tianyu487/reelgraph', { label: '结尾 2' }),
    end3: text('本视频源码：examples/tour', { label: '结尾 3' }),

    subs: captions(cues(), { label: '字幕' }),
  },
  scenes,
  sequence,
  tracks: { subs: track('subs', { x: 160, y: 990, w: 1600, h: 70, style: { fontSize: 32 } }) },
});

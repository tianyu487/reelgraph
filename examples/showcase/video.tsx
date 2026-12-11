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
  name: 'Dose–response: from data to a paper figure and an explainer video',
  width: 1920,
  height: 1080,
  fps: FPS,
  assets: {
    title: text('A dose–response experiment', { label: 'Title' }),
    subtitle: text('From raw data to a paper figure and an explainer video · ReelGraph demo · illustrative data', { label: 'Subtitle' }),
    h1: text('1  The assay', { label: 'Heading 1' }),
    h2: text('2  Dose–response: fits with 95% confidence bands', { label: 'Heading 2' }),
    h3: text('3  Four groups at one concentration', { label: 'Heading 3' }),
    h4: text('4  The same data → a journal figure (Nature double column; PDF / SVG / PNG)', { label: 'Heading 4' }),
    end1: text('Data → fits and tests → paper figure → video', { label: 'Closing 1' }),
    end2: text('Every number comes from the data: one change updates the figure and the video', { label: 'Closing 2' }),
    methods,
    sweep,
    compare,
    figure1,
    subs: captions(
      [
        { start: 0.3, end: 3.4, text: 'A drug dose–response experiment (illustrative data)' },
        { start: 3.8, end: 8.8, text: 'Tumour cells in a 96-well plate, treated with RG-7 alone or with S for 72 h' },
        { start: 9.3, end: 13.5, text: 'Three wells per dose, fitted with a four-parameter logistic curve' },
        { start: 13.5, end: 18.2, text: 'With S the curve shifts left: the same inhibition needs a lower dose' },
        { start: 18.8, end: 23.8, text: 'Four groups at 1 µM: Welch\'s t-tests, Holm correction' },
        { start: 24.3, end: 30.2, text: 'The same data give the journal figure; every number is computed, none typed' },
        { start: 30.8, end: 34.3, text: 'Data → statistics → figure → video: change it once, it updates everywhere' },
      ],
      { label: 'Subtitles' },
    ),
  },
  scenes: {
    intro: scene({
      label: 'Intro',
      duration: sec(4),
      background: '#10202e',
      layers: {
        title: layer('title', { x: 160, y: 380, w: 1600, h: 140, enter: 'fadeUp', style: { fontSize: 88, fontWeight: 700, color: '#ffffff', align: 'center' } }),
        subtitle: layer('subtitle', { x: 160, y: 540, w: 1600, h: 80, start: 12, enter: 'fadeUp', style: { fontSize: 36, color: '#b8c7d6', align: 'center' } }),
      },
    }),
    design: scene({
      label: 'Assay',
      duration: sec(6),
      background: '#ffffff',
      transition: fade,
      layers: {
        h: layer('h1', { ...heading, style: headingStyle }),
        fig: layer('methods', { ...plotBox, enter: 'fade', animFrames: 20 }),
      },
    }),
    curve: scene({
      label: 'Dose–response',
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
      label: 'Groups',
      duration: sec(6),
      background: '#ffffff',
      transition: fade,
      layers: {
        h: layer('h3', { ...heading, style: headingStyle }),
        fig: layer('compare', { ...plotBox, enter: 'fade', animFrames: 20 }),
      },
    }),
    paper: scene({
      label: 'Paper figure',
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
      label: 'Closing',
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

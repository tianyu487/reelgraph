/**
 * Looks: whole sets of drawing habits, so that figures made with ReelGraph do not all share one style. People's
 * method figures differ in font, line weight, box shape, colour and how lines run; a figure set in one house style
 * next to them reads as machine-made (blind tests of rebuilt conference figures). A look is a `style` for the
 * diagram: the text family and size, and defaults per object type (`style.defaults`), which an object's own fields
 * override. `palette` lists fills that suit the look, for the boxes the figure colours itself.
 *
 * `style.defaults` is applied before compiling (`applyTypeDefaults`), so every check sees the same objects
 * as if the fields had been written on each.
 */
import type { DiagramAsset, DiagramObject } from './types';

export type TypeDefaults = Partial<Record<DiagramObject['type'], Record<string, unknown>>>;

export interface Look {
  /** What it looks like, and where such figures are common. */
  about: string;
  style: NonNullable<DiagramAsset['style']>;
  /** Fills for boxes in this look, in the order to use them. */
  palette: string[];
}

export const LOOKS: Record<string, Look> = {
  // thin grey outlines, pastel fills, rounded boxes: what ReelGraph drew before looks existed
  plain: {
    about: 'thin grey outlines, pastel fills, rounded boxes, Arial; the default',
    style: { textSize: 7, defaults: {} },
    palette: ['#dbe8f6', '#fde4cf', '#e3f2e1', '#ece3f5', '#fbf3c8'],
  },
  latex: {
    about: 'serif text and TeX formulas, square boxes with thin black outlines, white or light grey fills, straight black arrows; theory and ML papers drawn in TikZ',
    style: {
      family: 'serif',
      textSize: 8,
      defaults: {
        node: { shape: 'rect', lineWidth: 0.6, stroke: '#000000' },
        connector: { width: 0.6, stroke: '#000000' },
        group: { radius: 0, stroke: '#000000', width: 0.5 },
        label: { color: '#000000' },
      },
    },
    palette: ['#ffffff', '#f0f0f0', '#e3ecf7', '#fbe9d9', '#e8f3e4'],
  },
  office: {
    about: 'PowerPoint defaults: Calibri-width text (Carlito), solid blue boxes with white bold text, darker blue outline, thick grey arrows; very common in applied papers',
    style: {
      family: 'carlito',
      textSize: 9,
      defaults: {
        node: { shape: 'rect', fill: '#4472c4', stroke: '#2f528f', lineWidth: 1, color: '#ffffff', weight: 700 },
        connector: { width: 1.5, stroke: '#7f7f7f' },
        group: { radius: 0, stroke: '#a5a5a5', width: 1, dash: false },
      },
    },
    palette: ['#2f5597', '#b4500f', '#4e7a31', '#1f4e79', '#7030a0'],
  },
  bold: {
    about: 'large bold labels, soft rounded boxes without outlines, saturated accents, thick coloured curves; talk-style ICML/NeurIPS figure 1s',
    style: {
      textSize: 11,
      defaults: {
        node: { shape: 'round', stroke: 'none', weight: 700 },
        connector: { width: 1.6, stroke: '#7a7a7a' },
        label: { weight: 700 },
        group: { radius: 3, stroke: '#cccccc', width: 1.5, dash: false },
      },
    },
    palette: ['#d6ebff', '#ded6ff', '#ffe0b3', '#c8f0dc', '#ffd6d6'],
  },
  blocks: {
    about: 'strong saturated blocks with black outlines, tensor slabs and 3-D boxes (node depth), bold stage titles; vision and time-series architecture figures',
    style: {
      textSize: 8,
      defaults: {
        node: { shape: 'rect', lineWidth: 0.8, stroke: '#000000' },
        connector: { width: 0.9, stroke: '#000000' },
        group: { radius: 0, stroke: '#000000', width: 0.8 },
      },
    },
    palette: ['#5b8bd6', '#f4b183', '#a9d18e', '#ffd966', '#e0803a', '#c9a227'],
  },
  bands: {
    about: 'Source Sans text, tinted stage bands behind the figure (stages) named in bold at the foot, grey rounded boxes with dark outlines; bioinformatics and agent papers drawn in Illustrator',
    style: {
      family: 'sourcesans',
      textSize: 8,
      defaults: {
        node: { shape: 'round', fill: '#f2f2f2', stroke: '#404040', lineWidth: 0.8 },
        connector: { width: 0.8, stroke: '#262626' },
        stages: { size: 11 },
      },
    },
    palette: ['#fdf0cf', '#e4f1df', '#dfe9f7', '#efe2f4', '#fbe3dc'],
  },
  mono: {
    about: 'black, white and greys only, hairline boxes, a single accent colour; journals printed in black and white and minimalist authors',
    style: {
      textSize: 8,
      defaults: {
        node: { shape: 'rect', fill: '#ffffff', stroke: '#000000', lineWidth: 0.5 },
        connector: { width: 0.5, stroke: '#000000' },
        group: { radius: 0, stroke: '#7f7f7f', width: 0.5 },
      },
    },
    palette: ['#ffffff', '#e6e6e6', '#bfbfbf', '#8c8c8c', '#e06055'],
  },
  sketch: {
    about: 'Source Sans text, light fills with dark grey outlines, solid light group panels, curved arrows (route curve on the connectors that bow); figures drawn in Illustrator, Figma or draw.io',
    style: {
      family: 'sourcesans',
      textSize: 8,
      defaults: {
        node: { shape: 'round', lineWidth: 0.8, stroke: '#4d4d4d' },
        connector: { width: 1, stroke: '#4d4d4d' },
        group: { radius: 4, stroke: '#9e9e9e', width: 0.8, dash: false, fill: '#fafafa' },
      },
    },
    palette: ['#cfe2ff', '#ffe5b4', '#d4f4dd', '#f8d7da', '#e2d9f3'],
  },
};

/** A look's style, to write as the diagram's `style` (or spread: `style: { ...look('latex').style, textSize: 9 }`). */
export function look(name: string): Look {
  const l = LOOKS[name];
  if (!l) throw new Error(`没有叫 ${JSON.stringify(name)} 的样式，可用：${Object.keys(LOOKS).join('、')}`);
  return l;
}

const PLACING = new Set(['type', 'at', 'after', 'before', 'below', 'above', 'from', 'to', 'members', 'items', 'center']);

/** The objects with `style.defaults` of their type written under their own fields. */
export function applyTypeDefaults(asset: DiagramAsset, err: (path: string, msg: string) => void): DiagramAsset {
  const defaults = asset.style?.defaults as TypeDefaults | undefined;
  if (!defaults || !Object.keys(defaults).length) return asset;
  for (const [t, d] of Object.entries(defaults)) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) err(`style.defaults.${t}`, '每种对象的默认值写成一个对象（{ lineWidth: 0.6, … }）');
    else for (const k of Object.keys(d)) if (PLACING.has(k)) err(`style.defaults.${t}.${k}`, `${k} 是每个对象自己的位置或连接，不能写成默认值`);
  }
  const objects: Record<string, DiagramObject> = {};
  for (const [id, o] of Object.entries(asset.objects ?? {})) {
    const d = defaults[(o as { type: DiagramObject['type'] }).type];
    objects[id] = d && typeof d === 'object' ? ({ ...d, ...o } as DiagramObject) : o;
  }
  return { ...asset, objects };
}

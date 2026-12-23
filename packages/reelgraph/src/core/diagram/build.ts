/**
 * From a diagram description to SVG paths.
 *
 * `compileDiagram` checks everything once: the parameter model, every property
 * of every object (with the dimension it must have), anchors, data. Problems
 * are collected with their place, e.g. `objects.block.center[0]：需要 长度`.
 *
 * `buildScene` then draws the diagram at a time t: plain path data in page mm,
 * the anchors of every object, bounding boxes, and the result of every check.
 * Text and formulas are glyph outlines too, so the result needs no fonts.
 */
import { rowNumber, selectAndGroup } from './where';
import { isSymbol, SYMBOL_SPLIT, symbolPath } from './symbols';
import { expandArrangements } from './arrange';
import { expandStages } from './stages';
import { applyTypeDefaults } from './looks';
import { orthogonalRoute, portsOf, type Port, type RBox, type Side } from './route';
import { BUILTIN_ICONS, builtinIcon } from './builtin-icons';
import { creditLine, iconSvg, IconError, LICENCES, sanitizeIcon, type CleanIcon, type IconCredit } from './icons';
import {
  compileModel,
  constantQuantity,
  describeDims,
  dimsEqual,
  LEVEL_DIMS,
  unitKind,
  formatTemplate,
  formatValue,
  makeFrame,
  parseScale,
  parseUnit,
  toSI,
  fromSI,
  fromSIDelta,
  isAffine,
  type CompiledModel,
  type Dims,
  type AxisRange,
  type Frame,
  type FramePiece,
  type ModelExpression,
  type FitInfo,
} from '../expr';
import { typeset } from './math';
import { sampleCurve } from './sample';
import { decimalsFor, linearTicks, logTicks, niceStep } from './ticks';
import { colorScale, type ColorScale, type ColormapSpec } from './colorscale';
import { contourLines } from './contour';
import { boxStats, quantile7 } from './boxstats';
import { compileSignificance, fillSignificance, formatP, methodText } from './significance';
import { compactLetters } from './cld';
import { adjustP, runTest, TestError, type TestResult } from '../numeric/tests';
import { kaplanMeier, logRank, SurvivalError } from '../numeric/survival';
import { compileTable } from './table';
import { compileScene3d, type CompiledScene3d } from './three';
import { choroplethLookup, degText, describeProjection, geoShapes, graticule, mapOutline, mapScaleAt, naturalEarth, naturalEarthReady, parseNaturalEarthName, projectionEqualArea, readGeoJSON, readTopoJSON, selectFeatures, type GeoSource } from './geo';
import { boxOfLine, boxOfPoints, checkGradientFill, gradientPaint, gradientRefused, isGradientFill, objectPoint, type ResolvedStop, type SceneGradient } from './gradient';
import { layoutSansMath, sansMath, type SansRun } from './sansmath';
import { expandFacets } from './facet';
import { applyLayout, guessMargins, resolveInsets, withTitles, type Margins, type TitleOffsets } from './layout';
import { decodeImage, fullScale, pngDataUri, renderWindow, type ChannelPlan, type DecodedImage } from './raster';
import { contrast, danglingArrows, groupOverlaps, insetCoverMessage, insetCovers, linesAlongOutlines, shapeCovers, segmentHitsBox, segmentsCross, segmentsOf, textCollisions, type TextRecord } from './audit';
import { normalQuantile, studentQuantile } from '../numeric/stats';
import { brent } from '../numeric/roots';
import type { FitResult } from '../numeric/fit';
import { n, polyline } from './svgpath';
import { familyName, shapeText } from './text';
import type { AxisSpec, Check, DataTable, DiagramAsset, DiagramObject, Expr, Point, Shape, Style, TextStyle } from './types';

export const PT = 25.4 / 72;
/** mm an elbow connector between two same-side anchors goes out before it turns back. */
export const LOOP_OUT = 3;
const LENGTH: Dims = [1, 0, 0, 0, 0, 0, 0];
const NONE: Dims = [0, 0, 0, 0, 0, 0, 0];
const TIME: Dims = [0, 0, 1, 0, 0, 0, 0];
/** Curves are drawn within this distance of the true curve, in page mm. */
export const CURVE_TOLERANCE = 0.01;
/** Largest difference on the page (mm) between drawings from an ODE solution and one at a tenth of its tolerance. */
export const ODE_PAGE_TOLERANCE = 0.01;

/** A polygon cut to a rectangle (Sutherland–Hodgman). */
export function clipPolygon(pts: [number, number][], box: { x0: number; y0: number; x1: number; y1: number }): [number, number][] {
  let poly = pts;
  const edges: [(p: [number, number]) => boolean, (a: [number, number], b: [number, number]) => [number, number]][] = [
    [(p) => p[0] >= box.x0, (a, b) => [box.x0, a[1] + ((b[1] - a[1]) * (box.x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= box.x1, (a, b) => [box.x1, a[1] + ((b[1] - a[1]) * (box.x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= box.y0, (a, b) => [a[0] + ((b[0] - a[0]) * (box.y0 - a[1])) / (b[1] - a[1]), box.y0]],
    [(p) => p[1] <= box.y1, (a, b) => [a[0] + ((b[0] - a[0]) * (box.y1 - a[1])) / (b[1] - a[1]), box.y1]],
  ];
  for (const [inside, cut] of edges) {
    const out: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[(i + poly.length - 1) % poly.length];
      const b = poly[i];
      if (inside(b)) {
        if (!inside(a)) out.push(cut(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cut(a, b));
    }
    poly = out;
    if (!poly.length) break;
  }
  return poly;
}

/** Polylines cut to a rectangle (Liang–Barsky per segment); parts outside are dropped. */
export function clipPieces(pieces: [number, number][][], box: { x0: number; y0: number; x1: number; y1: number }): [number, number][][] {
  const out: [number, number][][] = [];
  const eps = 1e-9;
  for (const piece of pieces) {
    let current: [number, number][] = [];
    const flush = () => {
      if (current.length > 1) out.push(current);
      current = [];
    };
    for (let i = 0; i + 1 < piece.length; i++) {
      const [ax, ay] = piece[i];
      const [bx, by] = piece[i + 1];
      const dx = bx - ax;
      const dy = by - ay;
      let t0 = 0;
      let t1 = 1;
      let visible = true;
      for (const [p, q] of [
        [-dx, ax - box.x0],
        [dx, box.x1 - ax],
        [-dy, ay - box.y0],
        [dy, box.y1 - ay],
      ]) {
        if (p === 0) {
          if (q < -eps) visible = false;
          continue;
        }
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
      if (!visible || t0 > t1) {
        flush();
        continue;
      }
      const s: [number, number] = t0 > 0 ? [ax + t0 * dx, ay + t0 * dy] : [ax, ay];
      const e: [number, number] = t1 < 1 ? [ax + t1 * dx, ay + t1 * dy] : [bx, by];
      if (t0 > 0) flush();
      const last = current[current.length - 1];
      if (!last || last[0] !== s[0] || last[1] !== s[1]) current.push(s);
      current.push(e);
      if (t1 < 1) flush();
    }
    flush();
  }
  return out;
}

/** How a check is named in messages: checks[2], or the automatic accuracy check. */
export const checkName = (index: number) =>
  index === -2 ? '自动的文字碰撞检查' : index === -3 ? '自动的插图遮挡检查' : index === -4 ? '自动的连线贴边检查' : index === -5 ? '自动的箭头悬空检查' : index === -6 ? '自动的分组重叠检查' : index < 0 ? '自动的微分方程精度自检' : `checks[${index}]`;

/** Largest distance from a point of polyline a to polyline b (one direction of the Hausdorff distance). */
function polylineDistance(a: [number, number][], b: [number, number][]): number {
  if (!a.length || !b.length) return a.length || b.length ? Infinity : 0;
  // long polylines: every segment of b against a subsample of a (smooth at this scale)
  const step = Math.max(1, Math.floor(a.length / 400));
  const idx: number[] = [];
  for (let i = 0; i < a.length; i += step) idx.push(i);
  if (idx[idx.length - 1] !== a.length - 1) idx.push(a.length - 1);
  let worst = 0;
  for (const i of idx) {
    const [px, py] = a[i];
    let best = b.length === 1 ? Math.hypot(px - b[0][0], py - b[0][1]) : Infinity;
    for (let j = 0; j + 1 < b.length && best > 0; j++) {
      const [x0, y0] = b[j];
      const dx = b[j + 1][0] - x0, dy = b[j + 1][1] - y0;
      const L = dx * dx + dy * dy;
      const u = L > 0 ? Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
      best = Math.min(best, Math.hypot(px - x0 - u * dx, py - y0 - u * dy));
    }
    worst = Math.max(worst, best);
  }
  return worst;
}

/**
 * Okabe–Ito colours, distinguishable with colour vision deficiency. Gray is #767676, the lightest
 * gray with a 4.5:1 contrast on white (WCAG AA for text; #999999 was 2.85:1).
 */
export const PALETTE: Record<string, string> = {
  black: '#000000',
  orange: '#E69F00',
  sky: '#56B4E9',
  green: '#009E73',
  yellow: '#F0E442',
  blue: '#0072B2',
  red: '#D55E00',
  purple: '#CC79A7',
  gray: '#767676',
};
const colour = (c: string | undefined) => (c ? (PALETTE[c] ?? c) : undefined);
/** CSS colour names (CSS Color Module Level 4), for telling a typo ('bleu') from a colour. */
const CSS_COLOURS = new Set
  ('aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen none transparent currentcolor'.split(' '),
);
/** Whether a string is a colour the figure can paint: a palette name, a CSS name, #hex or rgb()/hsl(). */
export const isColour = (c: string) =>
  c in PALETTE || CSS_COLOURS.has(c.toLowerCase()) || /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(c) || /^(rgb|rgba|hsl|hsla)\([^()]+\)$/i.test(c) || /^url\(#/.test(c);

/** The stand-in colour of what a gradient paints, replaced by the gradient after drawing (gradient objects take no other colour). */
const GRADIENT_STANDIN = '#fe01fd';

/** Fluorescence-style channel colours: pure primaries and their mixes (not the print palette), or #rrggbb. */
const CHANNEL_COLOURS: Record<string, [number, number, number]> = {
  red: [1, 0, 0],
  green: [0, 1, 0],
  blue: [0, 0, 1],
  cyan: [0, 1, 1],
  magenta: [1, 0, 1],
  yellow: [1, 1, 0],
  gray: [1, 1, 1],
  grey: [1, 1, 1],
  white: [1, 1, 1],
};
export function channelColour(c: string): [number, number, number] | null {
  if (c in CHANNEL_COLOURS) return CHANNEL_COLOURS[c];
  const m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export interface Item {
  /** The object it belongs to. */
  id: string;
  aux?: boolean;
  /** Path data in page mm (before `transform`). */
  d?: string;
  /** Raw SVG content (a typeset formula). */
  body?: string;
  transform?: string;
  stroke?: string;
  fill?: string;
  /** Text colour for formula bodies (they use currentColor). */
  color?: string;
  /** The text an outline was made from, placed character by character (exports that keep text as text). */
  text?: { content: string; xs: number[]; family: string; weight: number; size: number; italic?: boolean; };
  /** A linear gradient this item's fill or stroke (`url(#id)`) refers to (gradient.ts, written into <defs>). */
  gradient?: SceneGradient;
  /** 'evenodd' for map areas with holes (geo.ts gives rings of either winding). */
  fillRule?: 'evenodd';
  /** Line width in mm. */
  width?: number;
  dash?: string;
  opacity?: number;
  /** A raster image (picture): see `imageSvg`. */
  image?: ImageItem;
  /** A vector icon: `body` holds it as a nested viewport filling `box` (page mm), drawn without the item's paint. */
  icon?: { name: string; box: [number, number, number, number] };
}

/**
 * A raster image on the page: `href` holds the pixels of the integer window `at` (x, y, w, h in image
 * pixels); `view` (fractional pixels, inside `at`) is what fills `box` (page mm). The rest is clipped.
 */
export interface ImageItem {
  href: string;
  box: [number, number, number, number];
  view: [number, number, number, number];
  at: [number, number, number, number];
  pixelated?: boolean;
  /** Effective resolution on the page, pixels per inch (for the export audit). */
  ppi: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface CheckResult {
  /** Index in the diagram's `checks`; negative for checks added automatically (see `odeAccuracy`). */
  index: number;
  kind: Check['kind'] | 'odeAccuracy' | 'textCollision' | 'insetCover' | 'lineAlong' | 'arrowHang' | 'groupOverlap';
  /** Objects the result is about, when the check does not name them itself. */
  objects?: string[];
  ok: boolean;
  message: string;
  /**
   * How far from failing, page mm (negative: failing by that much). Geometric checks
   * only; scans use it to find the worst moment between samples.
   */
  margin?: number;
}

/** How `$…$` is set: style.math, else TeX for serif figures (a LaTeX look), else in the text font (Arimo, Carlito: its italic). */
export const mathOf = (style?: { math?: 'sans' | 'tex'; family?: 'sans' | 'serif' | 'carlito' | 'sourcesans' }): 'sans' | 'tex' => style?.math ?? (style?.family === 'serif' ? 'tex' : 'sans');

export interface Scene {
  width: number;
  height: number;
  items: Item[];
  anchors: Record<string, [number, number]>;
  boxes: Record<string, Box>;
  checks: CheckResult[];
  /** Problems found while drawing at this time (a value out of its domain…). */
  errors: string[];
  /** Outlines of objects as polylines (page mm), for pointOn. */
  paths: Record<string, [number, number][][]>;
  /** Every text size used, in pt (formulas included), panel letters apart. For journal presets. */
  textSizes: number[];
  /** Panel letters (a, b, …) with their size in pt and weight, checked by their own preset rule. */
  panelLabels?: { text: string; size: number; weight: number }[];
  /** Every piece of text with its object and box (page mm), for the collision audit. */
  texts?: TextRecord[];
  /** Drawn for checks only (some objects left out): the collision audit does not run on it. */
  partial?: boolean;
}

type Values = Record<string, number>;
type Anchors = Record<string, [number, number]>;
type Num = (v: Values) => number;
type Pt = (v: Values, a: Anchors) => [number, number];

interface Out {
  item(i: Omit<Item, 'id'>): void;
  /** The object's outline as a polyline, for points placed on it (pointOn). */
  path(points: (readonly [number, number])[]): void;
  textSize(pt: number): void;
  /** A panel letter (journals have their own rule for them), instead of textSize. */
  panelLabel?(label: { text: string; size: number; weight: number }): void;
  /** A piece of text as drawn, for the collision audit. */
  text?(record: { box: Box; content: string; on?: string }): void;
  anchor(name: string, p: [number, number]): void;
  extend(points: (readonly [number, number])[], pad?: number): void;
  box(b: Box): void;
}

interface CompiledObject {
  id: string;
  /** Objects whose anchors or outline it uses. */
  deps: string[];
  /** Drawn beneath these objects (a group's members), though after them. */
  under?: string[];
  aux: boolean;
  draw: (v: Values, a: Anchors, out: Out) => void;
  /** Model names its own properties read (not through other objects). */
  reads: string[];
}

/** What an object depends on, through its own expressions and the objects it is attached to. */
export interface ObjectInfo {
  /** Parameters (direct or through derived quantities and other objects). */
  params: string[];
  /** Model names its own properties read directly. */
  reads: string[];
  /** Objects it uses, directly or indirectly. */
  uses: string[];
  usesTime: boolean;
  /** Parameter named by the object's drag hint. */
  drag?: string;
}

/** What a check depends on. */
export interface CheckInfo {
  index: number;
  /** Objects it looks at (with what they are attached to). */
  objects: string[];
  params: string[];
  usesTime: boolean;
}

export interface CompiledDiagram {
  asset: DiagramAsset;
  errors: string[];
  model: CompiledModel;
  objects: CompiledObject[];
  checks: ((v: Values, scene: Scene) => CheckResult)[];
  /** Every text template, so their characters can be loaded before drawing. */
  texts: string[];
  /** Has formulas: the formula engine must be loaded. */
  hasMath: boolean;
  /** Dependencies of every object that compiled. */
  info: Record<string, ObjectInfo>;
  /** Dependencies of every compiled check, in the order of `checks`. */
  checkInfo: CheckInfo[];
  /** Internal: where pointOn reads outlines while a scene is built. */
  bindPaths(paths: Record<string, [number, number][][]>): void;
  /** Internal: the scene being built, for objects that place themselves around what is already drawn (callout). */
  bindScene(scene: Scene | null): void;
  /** Internal: objects the checks look at (filled on first use). */
  checkObjects?: Set<string>;
  /** Internal: the last drawing of each object that does not change with time, with the parameter values it was drawn for. */
  drawCache?: Map<string, { key: number[]; items: Item[]; textSizes: number[]; panelLabels: NonNullable<Scene['panelLabels']>; texts: TextRecord[]; anchors: [string, [number, number]][]; paths?: [number, number][][]; box: Box | null; }>;
  /** Times of a strobe figure (seconds), from the values at the static time. */
  snapshotTimes?: (v: Values) => number[];
  /** The diagram as written, when `asset` has its layout applied (frames with boxes). */
  source?: DiagramAsset;
  /** Suggestions found while compiling (shown with the export's other suggestions). */
  notes?: string[];
  /** Icons drawn, with what their credit needs (licence, author). */
  icons?: (IconCredit & { name: string })[];
  /** Grid layout: the margins it was placed with, the data area of each cell, and whether they settled. */
  layout?: { margins: Record<string, Margins>; titles: TitleOffsets; boxes: Record<string, Box>; done: boolean; /** Images that do not fill their cells, and the height that would. */ notes: string[]; };
}

export const MARKERS = ['circle', 'square', 'rect', 'diamond', 'triangle', 'triangleDown', 'star', 'cross', 'plus'] as const;
export type Marker = (typeof MARKERS)[number];
/** Line-only markers: drawn with the stroke, never filled. */
const LINE_MARKERS = new Set<Marker>(['cross', 'plus']);

/**
 * A marker centred on (x, y) with "radius" R (mm): half the side of the square, the circle's radius; the
 * triangle, diamond and star have the same area as the circle, so equal sizes read as equal weight.
 */
export function markerPath(marker: Marker, x: number, y: number, R: number, n: (v: number) => string, aspect = 2): string {
  const poly = (pts: [number, number][]) => `M${pts.map(([a, b]) => `${n(x + a)} ${n(y + b)}`).join('L')}Z`;
  switch (marker) {
    case 'square':
      return `M${n(x - R)} ${n(y - R)}H${n(x + R)}V${n(y + R)}H${n(x - R)}Z`;
    case 'rect': {
      // the square's area 4R², width / height = aspect
      const [a, b] = [R * Math.sqrt(aspect), R / Math.sqrt(aspect)];
      return `M${n(x - a)} ${n(y - b)}H${n(x + a)}V${n(y + b)}H${n(x - a)}Z`;
    }
    case 'cross':
      return `M${n(x - R)} ${n(y - R)}L${n(x + R)} ${n(y + R)}M${n(x - R)} ${n(y + R)}L${n(x + R)} ${n(y - R)}`;
    case 'plus':
      return `M${n(x - R)} ${n(y)}H${n(x + R)}M${n(x)} ${n(y - R)}V${n(y + R)}`;
    case 'diamond': {
      // area 2a² = πR²
      const a = R * Math.sqrt(Math.PI / 2);
      return poly([[0, -a], [a, 0], [0, a], [-a, 0]]);
    }
    case 'triangle':
    case 'triangleDown': {
      // equilateral, centroid on the point, area (3√3/4)·r² = πR² (r: circumradius)
      const r = R * Math.sqrt((4 * Math.PI) / (3 * Math.sqrt(3)));
      const s = marker === 'triangle' ? -1 : 1;
      return poly([0, 1, 2].map((k) => [r * Math.sin((2 * Math.PI * k) / 3), s * r * Math.cos((2 * Math.PI * k) / 3)] as [number, number]));
    }
    case 'star': {
      // five points, inner radius 0.382 of the outer (a regular star), area = πR²
      const k = 0.381966;
      const unitArea = 5 * Math.sin(Math.PI / 5) * k; // area of the star with outer radius 1
      const r = R * Math.sqrt(Math.PI / unitArea);
      return poly([...Array(10).keys()].map((i) => {
        const rr = i % 2 ? r * k : r;
        const t = (i * Math.PI) / 5;
        return [rr * Math.sin(t), -rr * Math.cos(t)] as [number, number];
      }));
    }
    default:
      return `M${n(x - R)} ${n(y)}A${n(R)} ${n(R)} 0 1 0 ${n(x + R)} ${n(y)}A${n(R)} ${n(R)} 0 1 0 ${n(x - R)} ${n(y)}Z`;
  }
}

/** Objects whose `width` is a size (data units or mm), not a line width. */
const SIZED = new Set(['bars', 'boxplot', 'summary', 'node', 'icon', 'panel']);
/** Objects with a box outline that connectors cut at and `after`/`below` place against. */
const BOXED = new Set(['node', 'icon', 'group', 'tokens', 'matrix']);
/** What a node's `placeholder` stands for: a photograph or frame, a video, a 3-D rendering. */
const PLACEHOLDERS = ['photo', 'video', 'render'];
/** What `after`/`below`/… may chain from: anything drawn with center, left, right, top and bottom anchors. */
const CHAINABLE = new Set([...BOXED, 'rect', 'panel', 'circle', 'ellipse', 'sparkline', 'neurons', 'scatter', 'graph', 'molecule']);

const ANCHOR = /^([\p{L}_][\p{L}\p{N}_·]*)\.([\p{L}_][\p{L}\p{N}_]*)$/u;

function intersects(a: Box, b: Box) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/**
 * Compiles a diagram. With a `layout`, frames written with `cell` get boxes from the grid, at first with
 * guessed margins; prepareDiagram measures what each cell draws outside its data area and compiles again
 * until the boxes settle (`layout.done`).
 */
export function compileDiagram(input: DiagramAsset, options: { margins?: Record<string, Margins>; titles?: TitleOffsets } = {}): CompiledDiagram {
  // facets first: the layout places the frames they make (later rounds get the expanded asset as `source`)
  const facetErrors: string[] = [];
  const source = input.facets ? expandFacets(input, (p, m) => facetErrors.push(`${p}：${m}`)) : input;
  const c0 = compileLaidOut(source, options);
  if (facetErrors.length) c0.errors.unshift(...facetErrors);
  // what to compile again from (the layout's rounds, map data loaded later)
  c0.source ??= source;
  return c0;
}

function compileLaidOut(source: DiagramAsset, options: { margins?: Record<string, Margins>; titles?: TitleOffsets }): CompiledDiagram {
  const cellFrames = Object.entries(source.frames ?? {}).filter(([, f]) => f && 'cell' in f);
  if (!source.layout) {
    const c = compileAsset(source);
    if (cellFrames.length) c.errors.push(`frames.${cellFrames[0][0]}：写了 cell，图示里要有 layout（网格）`);
    return c;
  }
  const margins = options.margins ?? guessMargins(source);
  let placed: ReturnType<typeof applyLayout>;
  try {
    placed = applyLayout(withTitles(source, options.titles ?? {}), margins, (v) => constantQuantity(v).value);
  } catch (e) {
    const c = compileAsset({ ...source, frames: Object.fromEntries(Object.entries(source.frames ?? {}).filter(([, f]) => !(f && 'cell' in f))) });
    c.errors.unshift(`layout：${e instanceof Error ? e.message : String(e)}`);
    return c;
  }
  const c = compileAsset(placed.asset);
  c.source = source;
  c.layout = { margins, titles: options.titles ?? {}, boxes: placed.boxes, done: !cellFrames.length, notes: placed.notes };
  return c;
}

function compileAsset(input: DiagramAsset): CompiledDiagram {
  const errors: string[] = [];
  // the hidden mark an arrangement writes for its `at` (`a·at`, a rect with `center`) is reported as the arrangement's `at`
  const err = (path: string, message: string) => errors.push(`${path.replace(/^objects\.([^.]+)·at\.center/, 'objects.$1.at')}：${message}`);
  // rows selected with `where`, series split with `by`: views of the tables, one object per group
  // insets placed in their parent's box (after the layout has placed the cells)
  // rows and columns (`arrange`) written out as placements and an invisible group
  const asset = expandArrangements(expandStages(applyTypeDefaults(resolveInsets(selectAndGroup(input, err), err, (v) => constantQuantity(v).value), err), err), err);
  const texts: string[] = [];
  /** Placeholders of significance objects ({sig:method}, {sig:p1}, …), filled when they compile. */
  const sigRegistry = new Map<string, Record<string, string>>();
  let hasMath = false;

  if (asset.schema !== 1) err('schema', `不认识的格式版本 ${JSON.stringify(asset.schema)}，当前版本是 1`);
  const size = asset.size ?? { width: 0, height: 0, unit: 'mm' };
  if (!(size.width > 0 && size.height > 0)) err('size', '画幅的宽和高必须是正数');
  if (size.unit !== 'mm') err('size.unit', '画幅单位目前只支持 mm');

  const model = compileModel({ params: asset.params, derived: asset.derived, odes: asset.odes, fits: asset.fits, integrals: asset.integrals,
    stats: asset.stats, data: asset.data });
  model.errors.forEach((e) => errors.push(e.message));
  /** Whether a quantity comes from a differential equation (directly or through others). */
  const memo = new Map<string, boolean>();
  const fromOde = (name: string): boolean => {
    if (memo.has(name)) return memo.get(name)!;
    memo.set(name, false);
    const q = model.quantities.get(name);
    const r = !!q && (q.kind === 'state' || q.kind === 'event' || q.reads.some(fromOde));
    memo.set(name, r);
    return r;
  };
  /** Objects drawn from an ODE solution without reading it at the current time (curves over t). */
  const odeDrawn = new Set<string>();

  const frames = new Map<string, Frame>();
  frames.set('page', makeFrame({ origin: [0, 0], scale: '1 mm = 1 mm' }));
  // `x: { same: 'other' }` takes that plot frame's axis (range, log, breaks): panels that share an axis
  const sameAxis = (name: string, which: 'x' | 'y', seen: string[] = []): AxisRange => {
    const spec = asset.frames?.[name];
    if (!spec || !('box' in spec) || 'projection' in spec) throw new Error(`${seen.length ? `${seen[seen.length - 1]} 的 ${which}.same：` : ''}${name} 不是数据坐标系（frame({ box, x, y })）`);
    const a = spec[which];
    if (a && 'same' in a) {
      if (seen.includes(a.same) || a.same === name) throw new Error(`${which}.same 绕成了一个圈：${[...seen, name, a.same].join(' → ')}`);
      return sameAxis(a.same, which, [...seen, name]);
    }
    return a as AxisRange;
  };
  /** Frames that could not be made: their own error is enough, objects in them say nothing more. */
  const failedFrames = new Set<string>();
  for (const [name, raw] of Object.entries(asset.frames ?? {})) {
    try {
      // a map frame (projection) is made as it is; plot frames take shared axes first
      if ('projection' in raw) frames.set(name, makeFrame(raw));
      else frames.set(name, makeFrame('box' in raw ? { ...raw, x: sameAxis(name, 'x'), y: sameAxis(name, 'y') } : raw));
    } catch (e) {
      err(`frames.${name}`, e instanceof Error ? e.message : String(e));
      failedFrames.add(name);
    }
  }

  const style = asset.style ?? {};
  const textSize = (style.textSize ?? 9) * PT;

  // ---- property compilers ---------------------------------------------------
  const expressions: ModelExpression[] = [];
  /** While an object compiles: the model names its properties read. */
  let collect: Set<string> | null = null;
  /** Outlines of the scene being built, for pointOn. */
  let livePaths: Record<string, [number, number][][]> = {};
  /** The scene being built (callouts look at what is drawn before them). */
  let liveScene: Scene | null = null;
  /** Set by compileShape for an object drawn beneath others (a group: its members). */
  let under: string[] | undefined;
  const scalar = (path: string, e: Expr | undefined, dims: Dims, fallback?: number, unitHint = 'cm'): Num | null => {
    if (e === undefined) {
      if (fallback !== undefined) return () => fallback;
      err(path, `缺少这一项（需要 ${describeDims(dims)}）`);
      return null;
    }
    if (typeof e === 'number') {
      if (!Number.isFinite(e)) {
        err(path, '不是有限的数');
        return null;
      }
      if (e !== 0 && !dimsEqual(dims, NONE)) {
        err(path, `${e} 缺少单位：这里需要 ${describeDims(dims)}，例如 '${e} ${dimsEqual(dims, LENGTH) ? unitHint : '…'}'`);
        return null;
      }
      return () => e;
    }
    if (typeof e !== 'string') {
      err(path, '应是数字或表达式字符串');
      return null;
    }
    const x = model.expression(path, e);
    expressions.push(x);
    x.reads.forEach((r) => collect?.add(r));
    x.errors.forEach((m) => errors.push(m.message));
    if (x.errors.length || !x.type) return null;
    if (x.type.kind !== 'num' || !dimsEqual(x.type.dims, dims)) {
      err(path, `需要 ${describeDims(dims)}，这里是 ${x.type.kind === 'num' ? describeDims(x.type.dims) : '真假判断'}`);
      return null;
    }
    return (v) => x.run(v) as number;
  };

  const frameOf = (path: string, name: string | undefined): Frame | null => {
    const f = frames.get(name ?? 'page');
    if (!f && !failedFrames.has(name ?? '')) err(`${path}.frame`, `没有名为 ${name} 的坐标系（有：${[...frames.keys()].join('、')}）`);
    return f ?? null;
  };

  const isotropic = (path: string, f: Frame, what: string) => {
    if (!dimsEqual(f.x.dims, f.y.dims) || Math.abs(f.x.factor - f.y.factor) > 1e-12 * f.x.factor) {
      err(path, `${what}需要 x、y 两个方向比例相同的坐标系`);
      return false;
    }
    return true;
  };

  /** A length in a frame (uses the x scale; checked isotropic where it matters). */
  const pageLength = (path: string, e: Expr | undefined, f: Frame, fallbackMm?: number): Num | null => {
    const s = scalar(path, e, f.x.dims, fallbackMm === undefined ? undefined : fallbackMm / f.x.factor);
    return s && ((v) => s(v) * f.x.factor);
  };

  /** A length written in mm ('1.5 mm'): a page length in any frame (no equal scales needed). */
  const isMm = (e: unknown) => typeof e === 'string' && /^\s*[-+0-9.eE]+\s*mm\s*$/.test(e);
  const mmLength = (path: string, e: Expr): Num | null => {
    const s = scalar(path, e, frames.get('page')!.x.dims, undefined, 'mm');
    return s && ((v) => s(v) * 1000);
  };
  /** A length along x (k = 0) or y (k = 1) of a frame, in page mm; a length in mm is one on the page. */
  const axisLength = (path: string, e: Expr | undefined, f: Frame, k: 0 | 1): Num | null => {
    if (e === undefined) {
      err(path, '缺少这个长度');
      return null;
    }
    if (isMm(e)) return mmLength(path, e);
    const ax = k === 0 ? f.x : f.y;
    const s = scalar(path, e, ax.dims);
    return s && ((v) => Math.abs(s(v) * ax.factor));
  };

  const point = (path: string, p: Point | undefined, f: Frame, deps: string[]): Pt | null => {
    if (p === undefined) {
      err(path, '缺少这个点');
      return null;
    }
    if (p && typeof p === 'object' && !Array.isArray(p)) {
      const on = (p as { on?: unknown }).on;
      if (typeof on !== 'string' || !/^[\p{L}_][\p{L}\p{N}_]*$/u.test(on)) {
        err(`${path}.on`, "要写出点所在的对象，例如 pointOn('track', 's')");
        return null;
      }
      const s = scalar(`${path}.s`, (p as { s?: Expr }).s, NONE);
      if (!s) return null;
      deps.push(on);
      return (v) => {
        const u = s(v);
        if (!(u >= -1e-12 && u <= 1 + 1e-12)) throw new Error(`${path}.s：位置参数要在 0 到 1 之间，现在是 ${u}`);
        const pieces = livePaths[on];
        if (!pieces?.length) throw new Error(`${path}：${on} 没有可以放点的轮廓（直线、折线、矩形、圆、圆弧、地面、曲线才有）`);
        return pointAlong(pieces, Math.min(1, Math.max(0, u)));
      };
    }
    if (typeof p === 'string' && /^\s*[\p{L}_][\p{L}\p{N}_·]*\.[\p{L}_][\p{L}\p{N}_]*\s*[+-]/u.test(p)) {
      // an anchor moved: 'a.right + 2 mm' (out of that side; minus: in), 'a.top + (1 mm, -2 mm)' (page mm, x right, y down)
      const mm = /^\s*([^\s+-]+)\s*([+-])\s*(.+?)\s*$/u.exec(p)!;
      const base = point(path, mm[1], f, deps);
      if (!base) return null;
      const side = mm[1].slice(mm[1].lastIndexOf('.') + 1);
      const sign = mm[2] === '-' ? -1 : 1;
      const pageDims = frames.get('page')!.x.dims;
      const pair = /^\((.+),(.+)\)$/.exec(mm[3]);
      if (pair && sign < 0) {
        err(path, `"- (x, y)" 容易看错（减去一个向量）：写成 "${mm[1]} + (…, …)"，把两个分量的正负号写进括号里`);
        return null;
      }
      if (pair) {
        const dx = scalar(`${path}（x 偏移）`, pair[1].trim(), pageDims, undefined, 'mm');
        const dy = scalar(`${path}（y 偏移）`, pair[2].trim(), pageDims, undefined, 'mm');
        if (!dx || !dy) return null;
        return (v, a) => {
          const [x, y] = base(v, a);
          return [x + sign * dx(v) * 1000, y + sign * dy(v) * 1000];
        };
      }
      const OUT: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
      if (!OUT[side]) {
        err(path, `只有 left、right、top、bottom 锚点能写 "+ 距离"（朝外移）；其他锚点写 "${mm[1]} + (x, y)"（页面 mm，x 向右、y 向下）`);
        return null;
      }
      const d = scalar(`${path}（偏移）`, mm[3], pageDims, undefined, 'mm');
      if (!d) return null;
      return (v, a) => {
        const [x, y] = base(v, a);
        const k = sign * d(v) * 1000;
        return [x + OUT[side][0] * k, y + OUT[side][1] * k];
      };
    }
    if (typeof p === 'string') {
      const m = ANCHOR.exec(p);
      if (!m) {
        err(path, `"${p}" 不是锚点（写成 对象.锚点，例如 block.left），点也可以写成 [x, y]`);
        return null;
      }
      deps.push(m[1]);
      return (_v, a) => {
        const q = a[p];
        if (!q) {
          const have = Object.keys(a).filter((k) => k.startsWith(`${m[1]}.`)).map((k) => k.slice(m[1].length + 1));
          throw new Error(`${path}：${m[1]} 没有锚点 ${m[2]}${have.length ? `（它的锚点：${have.slice(0, 16).join('、')}${have.length > 16 ? ' …' : ''}）` : ''}`);
        }
        return q;
      };
    }
    if (!Array.isArray(p) || p.length !== 2) {
      err(path, '点要写成 [x, y] 或 对象.锚点');
      return null;
    }
    // a component written as an anchor: [ 'a.right', 'b.top' ] is a's x with b's y; [ 'a.center', 12 ] mixes an
    // anchor's x with a coordinate of the frame (offsets allowed: 'a.right + 2 mm')
    const anchorPart = (c: unknown) => {
      const m = typeof c === 'string' ? /^\s*([\p{L}_][\p{L}\p{N}_·]*)\.[\p{L}_]/u.exec(c) : null;
      return !!m && asset.objects[m[1]] !== undefined;
    };
    if (Array.isArray(p) && p.length === 2 && (anchorPart(p[0]) || anchorPart(p[1]))) {
      const hint0 = f === frames.get('page') ? 'mm' : 'cm';
      const part = (i: 0 | 1): ((v: Values, a: Record<string, [number, number]>) => number) | null => {
        if (anchorPart(p[i])) {
          const q = point(`${path}[${i}]`, p[i] as Point, f, deps);
          return q ? (v, a) => q(v, a)[i] : null;
        }
        if (f.map) {
          err(`${path}[${i}]`, '地图上的点不能把锚点和经纬度混写');
          return null;
        }
        const c = scalar(`${path}[${i}]`, p[i] as Expr, i === 0 ? f.x.dims : f.y.dims, undefined, hint0);
        if (!c) return null;
        // the other coordinate does not change this one on an unrotated frame: any value in range does (0 on the page
        // or a scale frame, which have no ranges)
        return i === 0 ? (v) => f.toPage([c(v), f.yRange?.[0] ?? 0])[0] : (v) => f.toPage([f.xRange?.[0] ?? 0, c(v)])[1];
      };
      const px = part(0);
      const py = part(1);
      return px && py ? (v, a) => [px(v, a), py(v, a)] : null;
    }
    const hint = f === frames.get('page') ? 'mm' : 'cm';
    // on a map a bare number would be read as radians: longitude and latitude are written with their unit
    if (f.map) {
      let bad = false;
      p.forEach((c, i) => {
        if (typeof c === 'number' && c !== 0) {
          err(`${path}[${i}]`, `${c} 缺少单位：地图上的${i === 0 ? '经度' : '纬度'}要写成 '${c} deg'`);
          bad = true;
        }
      });
      if (bad) return null;
    }
    const x = scalar(`${path}[0]`, p[0], f.x.dims, undefined, hint);
    const y = scalar(`${path}[1]`, p[1], f.y.dims, undefined, hint);
    return x && y ? (v) => f.toPage([x(v), y(v)]) : null;
  };

  const angle = (path: string, e: Expr | undefined, fallback?: number) => scalar(path, e, NONE, fallback);

  const strokeStyle = (o: Style, defaults: Partial<Item> = {}): Partial<Item> => ({
    stroke: colour(o.stroke ?? style.stroke) ?? '#000000',
    width: (o.width ?? style.width ?? 0.5) * PT,
    dash: o.dash === true ? `${n(4 * PT)} ${n(2.5 * PT)}` : typeof o.dash === 'string' ? o.dash : undefined,
    opacity: o.opacity ?? style.opacity,
    fill: colour(o.fill) ?? 'none',
    ...defaults,
  });

  /** The groups of a box plot or summary: rows of each name in `by`, in the order of `groups` (all rows without `by`). */
  const groupRows = (
    path: string,
    o: { by?: string; groups?: string[]; column: string },
    table: DataTable | undefined,
    vals: number[] | null,
  ): { name: string; rows: number[] }[] => {
    let groups: { name: string; rows: number[] }[] = [];
    if (o.by !== undefined) {
      const byCol = table?.columns[o.by];
      if (table && !byCol) err(`${path}.by`, `数据里没有 "${o.by}" 列`);
      else if (byCol && byCol.unit !== 'text') err(`${path}.by`, `"${o.by}" 不是文字列：在 csv 的 columns 里把它写成 '${o.by}': 'text'`);
      else if (byCol) {
        const names = byCol.text!;
        const present = [...new Set(names)];
        const order = o.groups ?? [];
        if (!Array.isArray(o.groups) || !order.length) err(`${path}.groups`, `要按顺序列出各组的名称（数据里有：${present.join('、')}）`);
        else {
          const missing = present.filter((g) => !order.includes(g));
          const absent = order.filter((g) => !present.includes(g));
          if (missing.length) err(`${path}.groups`, `数据里还有组 ${missing.join('、')}（${missing.map((g) => names.filter((x) => x === g).length).join('、')} 行），没有列在 groups 里：每一行都要画出来`);
          if (absent.length) err(`${path}.groups`, `数据里没有组 ${absent.join('、')}`);
          groups = order.map((g) => ({ name: g, rows: names.flatMap((x, i) => (x === g ? [i] : [])) }));
        }
      }
    } else if (o.groups !== undefined) err(`${path}.groups`, 'groups 要和 by（分组的文字列）一起写');
    else if (vals) groups = [{ name: o.column, rows: vals.map((_, i) => i) }];
    return groups;
  };

  /** Error-bar lengths: one column (both ways) or [down, up]; none may be negative. */
  const errPair = (path: string, table: DataTable | undefined, spec: string | readonly [string, string] | undefined, dims: Dims): { lo: number[]; hi: number[] } | null => {
    if (spec === undefined) return null;
    const two = Array.isArray(spec);
    if (two && spec.length !== 2) {
      err(path, "写一列（上下一样长），或 [向下的列, 向上的列]（不对称的误差）");
      return null;
    }
    const lo = column(two ? `${path}[0]` : path, table, two ? spec[0] : (spec as string), dims, true);
    const hi = two ? column(`${path}[1]`, table, spec[1], dims, true) : lo;
    if (!lo || !hi) return null;
    const neg = [lo, hi].map((c) => c.findIndex((e) => !(e >= 0))).find((k) => k >= 0);
    if (neg !== undefined) {
      err(path, `第 ${rowNumber(table, neg)} 行的误差棒长度是负数`);
      return null;
    }
    return { lo, hi };
  };
  /** Hatching lines over a page polygon (a bar): '/', '\\', '|', '-', 'x', '+', `gap` mm apart, cut to it. */
  const hatchLines = (pts: [number, number][], kind: string, gap: number): string => {
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const dirs: [number, number][] = { '/': [[1, -1]], '\\': [[1, 1]], '|': [[0, 1]], '-': [[1, 0]], x: [[1, -1], [1, 1]], '+': [[0, 1], [1, 0]] }[kind] as [number, number][];
    const out: string[] = [];
    for (const [dx, dy] of dirs) {
      const L = Math.hypot(dx, dy);
      const [ux, uy] = [dx / L, dy / L];
      // lines u·t + k·gap·n, n ⟂ u, covering the box; each cut to the box (bars are rectangles on the page)
      const [nx, ny] = [-uy, ux];
      const proj = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => x * nx + y * ny);
      const [p0, p1] = [Math.min(...proj), Math.max(...proj)];
      for (let k = Math.ceil(p0 / gap); k * gap <= p1; k++) {
        const c = k * gap;
        // the line {q : q·n = c}: through (c·n), along u; clip to [x0, x1] × [y0, y1] (Liang–Barsky)
        const [ox, oy] = [c * nx, c * ny];
        let t0 = -1e9;
        let t1 = 1e9;
        const clip = (pp: number, q: number) => {
          if (pp === 0) return q >= 0;
          const r = q / pp;
          if (pp < 0) t0 = Math.max(t0, r);
          else t1 = Math.min(t1, r);
          return true;
        };
        if (clip(-ux, ox - x0) && clip(ux, x1 - ox) && clip(-uy, oy - y0) && clip(uy, y1 - oy) && t1 - t0 > 1e-9)
          out.push(`M${n(ox + ux * t0)} ${n(oy + uy * t0)}L${n(ox + ux * t1)} ${n(oy + uy * t1)}`);
      }
    }
    return out.join('');
  };

  /** The sample of an object in a legend row (or a table swatch): `sw` mm wide, `half` mm above and below `cy`. */
  function legendSample(t: DiagramObject, x: number, cy: number, sw: number, half: number, out: Out, markerSize?: number, group?: string) {
      const ts = strokeStyle(t as Style);
      if (t.type === 'survival') {
      const l: [number, number][] = [
        [x, cy],
        [x + sw, cy]
      ];
      const c = group !== undefined ? colour(t.colors?.[group]) : undefined;
      out.item({
        ...ts,
        ...(c ? { stroke: c } : {}),
        d: polyline(l),
        fill: 'none'
      });
      out.extend(l, ts.width! / 2);
      return;
    }
    if ((t.type === 'pie' || t.type === 'pies') && group !== undefined) {
      // one slice's colour: a small filled box
      const r: [number, number][] = [
        [x, cy - half],
        [x + sw, cy - half],
        [x + sw, cy + half],
        [x, cy + half]
      ];
      out.item({
        d: polyline(r, true),
        fill: colour(t.fills?.[group]) ?? '#BBBBBB',
        stroke: t.stroke ? ts.stroke : 'none',
        width: ts.width
      });
      out.extend(r, ts.width! / 2);
      return;
    }
    if ((t.type === 'summary' && t.bars) || t.type === 'boxplot') {
        // a group's bar or box: a small box with that group's fill (and outline colour), as drawn
        const r: [number, number][] = [[x, cy - half], [x + sw, cy - half], [x + sw, cy + half], [x, cy + half]];
        const fillName = (group !== undefined ? t.fills?.[group] : undefined) ?? t.fill;
        const strokeName = (group !== undefined && t.type === 'boxplot' ? t.colors?.[group] : undefined) ?? (t.type === 'boxplot' || t.stroke ? ( t.stroke ?? undefined) : undefined);
        const fill = colour(fillName) ?? (t.type === 'summary' ? '#BBBBBB' : 'none');
        const stroke = t.type === 'boxplot' ? (colour(strokeName) ?? ts.stroke) : t.stroke ? ts.stroke : 'none';
        out.item({ d: polyline(r, true), fill, stroke, width: ts.width });
        out.extend(r, ts.width! / 2);
        return;
      }
      if (t.type === 'points') {
        // the same marker, at its size (or the legend's `markerSize`, for markers too small to read in a key)
        const R = ((markerSize ?? t.size ?? 3.4) * PT) / 2;
        const cx = x + sw / 2;
        const marker = (t.marker ?? 'circle') as Marker;
        const fill = colour(t.fill) ?? ts.stroke;
        const d = markerPath(marker, cx, cy, R, n, t.markerAspect);
        const edge = t.edge !== undefined ? { stroke: colour(t.edge), width: (t.edgeWidth ?? 0.5) * PT } : { stroke: 'none' };
        if (t.yerr !== undefined) {
          // a sample error bar through the marker, as tall as two markers
          const e: [number, number][] = [[cx, cy - 2 * R], [cx, cy + 2 * R]];
          out.item({ ...ts, d: `${polyline(e)}M${n(cx - R)} ${n(cy - 2 * R)}H${n(cx + R)}M${n(cx - R)} ${n(cy + 2 * R)}H${n(cx + R)}`, fill: 'none' });
        }
        if (t.xerr !== undefined) {
          // a horizontal one, as wide as two markers each side (within the sample width)
          const w = Math.min(2 * R, sw / 2);
          const e: [number, number][] = [[cx - w, cy], [cx + w, cy]];
          out.item({ ...ts, d: `${polyline(e)}M${n(cx - w)} ${n(cy - R)}V${n(cy + R)}M${n(cx + w)} ${n(cy - R)}V${n(cy + R)}`, fill: 'none' });
        }
        out.item(LINE_MARKERS.has(marker) ? { ...ts, d, fill: 'none' } : { ...ts, ...edge, d, fill: t.colorBy ? '#9A9A9A' : fill });
        out.extend([[cx - R, cy - R], [cx + R, cy + R]]);
      } else if (t.type === 'span') {
        // a shaded interval: a small box filled as it is
        const r: [number, number][] = [[x, cy - half], [x + sw, cy - half], [x + sw, cy + half], [x, cy + half]];
        out.item({ d: polyline(r, true), fill: colour(t.fill) ?? '#E6E6E6', opacity: t.opacity, stroke: t.stroke ? ts.stroke : 'none', width: ts.width });
        out.extend(r, 0);
      } else if (t.type === 'band' || t.type === 'bars' || t.type === 'histogram' || (t.fill && t.fill !== 'none')) {
        // filled things (bands, bars, areas): a small box filled as they are
        const r: [number, number][] = [[x, cy - half], [x + sw, cy - half], [x + sw, cy + half], [x, cy + half]];
        const filled = t.type === 'band' || t.type === 'bars' || t.type === 'histogram';
        out.item(
          filled
            ? { d: polyline(r, true), fill: bandFill(t as unknown as Style), opacity: t.opacity ?? (t.type === 'band' ? 0.25 : undefined), stroke: t.type !== 'band' && t.stroke ? ts.stroke : 'none', width: ts.width }
            : { ...ts, d: polyline(r, true) },
        );
        out.extend(r, ts.width! / 2);
      } else {
        const l: [number, number][] = [[x, cy], [x + sw, cy]];
        out.item({ ...ts, d: polyline(l), fill: 'none' });
        out.extend(l, ts.width! / 2);
      }
    }

  const scenes3d = new Map<string, CompiledScene3d>();
  /** Stacked bars by frame and stack name: the members compiled so far, in order. */
  const stacks = new Map<string, { path: string; xs: number[]; ys: number[]; offset: unknown }[]>();
  /** Out that marks the text it records as written on `bg` (for the colour audit). */
  const onColour = (out: Out, bg: string): Out => ({
    ...out,
    text: (t) => out.text?.({ ...t, on: bg })
  });
  const quietOut: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };

  // ---- text ---------------------------------------------------------------------
  const textOf = (path: string, template: string | undefined) => {
    if (template === undefined) return null;
    if (typeof template !== 'string') {
      err(path, '文字应是字符串');
      return null;
    }
    texts.push(template);
    const parts = splitMath(template);
    if (parts.length > 1) hasMath = true;
    if (parts.length % 2 === 0) err(path, '$ 没有成对出现（文字里的 $ 请写成 \\$）');
    {
      // inline styles: <i>…</i>, <b>…</b>, <color red>…</color> (each formula a whole, outside the tags' reach)
      const problem = styleTagProblem(parts.filter((_, i) => i % 2 === 0).join(''), isColour);
      if (problem) err(path, problem);
    }
    // placeholders (outside formulas) are checked against the model now, filled in when drawing
    for (const m of parts.filter((_, i) => i % 2 === 0).join(' ').matchAll(/\{\{|\}\}|\{([^{}]*)\}/g)) {
      if (m[1] === undefined) continue; // {{ and }}: literal braces
      const name = /^\s*([\p{L}_][\p{L}\p{N}_]*)/u.exec(m[1])?.[1];
      // {map:projection}: the projection of a map frame named map, for the caption
      const fr = name ? (asset.frames?.[name] as { projection?: unknown } | undefined) : undefined;
      if (name && fr && 'projection' in fr && !model.quantities.has(name)) {
        if (m[1].trim() !== `${name}:projection`) err(path, `占位符 {${m[1]}}：地图坐标系 ${name} 只有 {${name}:projection}（投影说明）`);
        continue;
      }
      if (name === 'icons' && !model.quantities.has('icons')) {
        if (m[1].trim() !== 'icons:credit') err(path, `占位符 {${m[1]}}：图标只有 {icons:credit}（图标署名）`);
        continue;
      }
      if (name && !model.quantities.has(name) && !model.fits.has(name) && !['significance', 'survival', 'letters'].includes((asset.objects?.[name] as { type?: string } | undefined)?.type ?? '')) err(path, `占位符 {${m[1]}} 里的 ${name} 不存在（{名字} 会被替换成数值；要写花括号本身，写成 {{ 和 }}）`);
      else if (name) collect?.add(name);
    }
    return template;
  };

  /** {map:projection} → the projection of map frame `map` with its parameters (describeProjection). */
  const fillProjection = (seg: string) =>
    seg.replace(/\{\s*([\p{L}_][\p{L}\p{N}_]*):projection\s*\}/gu, (whole, name: string) => {
      const m = !model.quantities.has(name) ? frames.get(name)?.map : undefined;
      return m ? escapeBraces(describeProjection(m.projection.def)) : whole;
    });
  const escapeBraces = (t: string) => t.replace(/[{}]/g, (c) => c + c);

  /** A size that must be above zero when the figure is drawn (bar and box widths). */
  const positive = <T extends ((v: Values) => number) | null>(path: string, fn: T): T =>
    (fn
      ? (v: Values) => {
          const x = fn(v);
          if (!(x > 0)) throw new Error(`${path} 必须大于 0（这里是 ${x}）`);
          return x;
        }
      : null) as T;

  /** Lays out one line: plain text in the bundled font, $…$ as formulas. */
  const drawText = (
    template: string,
    v: Values,
    at: [number, number],
    ts: TextStyle,
    out: Out,
    defaults: { anchor?: TextStyle['anchor']; baseline?: TextStyle['baseline']; /** degrees, clockwise on the page (-90 reads upwards, a y axis title) */ rotate?: number; } = {},
  ): Box => {
    if (ts.size !== undefined && !(typeof ts.size === 'number' && ts.size > 0)) throw new Error(`文字大小（size，pt）必须大于 0（这里是 ${ts.size}）`);
    const size = ts.size !== undefined ? ts.size * PT : textSize;
    const weight = ts.weight ?? 400;
    const color = colour(ts.color) ?? colour(style.stroke) ?? '#000000';
    // placeholders are filled in plain text only: inside $…$ braces belong to TeX
    const segments = splitMath(template).map((seg, i) => (
      i % 2 === 0 ? formatTemplate(fillSignificance(fillProjection(seg.includes('{icons:credit}') ? seg.split('{icons:credit}').join(iconCredit()) : seg), sigRegistry), model, v) : seg)
    );
    const pieces: { kind: 'text' | 'math'; width: number; ascent: number; descent: number; inkUp?: number; inkDown?: number; d?: string; body?: string; scale?: number; content?: string; xs?: number[]; rise?: number; size?: number; italic?: boolean; weight?: number; /** rules and radicals of a formula: outlines, not text */ shape?: boolean; /** <color …> */ color?: string; /** <u> */ underline?: boolean; /** <mark …> */ mark?: string; }[] = [];
    out.textSize(size / PT);
    segments.forEach((seg, i) => {
      if (!seg) return;
      // a formula in the text font (sansmath.ts), unless it needs TeX
      const sm = i % 2 === 1 && mathOf(style) === 'sans' ? sansMath(seg, { weight }) : null;
      if (sm) {
        const fam = ts.family ?? style.family ?? 'sans';
        const shapedOf = (r: SansRun) => shapeText(r.text, { family: fam, weight: r.bold ? 700 : weight, size: size * r.scale, italic: r.italic });
        const { runs, width, shapes } = layoutSansMath(sm, (r) => {
          const sh = shapedOf(r);
          return { width: sh.width / size, top: -sh.inkTop / size, bottom: -sh.inkBottom / size };
        });
        // fraction rules, radicals and vincula: filled outlines from the formula's start (a piece of no width)
        if (shapes.length) {
          const ys = shapes.flat().map((p) => p[1] * size);
          pieces.push({
            kind: 'text',
            width: 0,
            ascent: Math.max(0, ...ys),
            descent: Math.max(0, ...ys.map((y) => -y)),
            inkUp: Math.max(...ys),
            inkDown: Math.max(...ys.map((y) => -y)),
            // one winding for all (the radical and its vinculum overlap: opposite windings would cut a hole)
            d: shapes
              .map((sh) => (sh.reduce((a, [x0, y0], k) => a + x0 * sh[(k + 1) % sh.length][1] - sh[(k + 1) % sh.length][0] * y0, 0) < 0 ? [...sh].reverse() : sh))
              .map((sh) => `M${sh.map(([px, py]) => `${n(px * size)} ${n(-py * size)}`).join('L')}Z`)
              .join(''),
            shape: true,
          });
        }
        // each piece advances by the gap to the next run's x (negative for a superscript stacked over a subscript)
        if (runs.length && runs[0].x) pieces.push({ kind: 'text', width: runs[0].x * size, ascent: 0, descent: 0 });
        runs.forEach((r, k) => {
          const sh = shapedOf(r);
          const rise = r.rise * size;
          const next = k + 1 < runs.length ? runs[k + 1].x : width;
          pieces.push({
            kind: 'text',
            width: (next - r.x) * size,
            ascent: Math.max(0, sh.ascent * 0.8 + rise),
            descent: Math.max(0, sh.descent * 0.7 - rise),
            inkUp: -sh.inkTop + rise,
            inkDown: sh.inkBottom - rise,
            d: sh.d,
            content: r.text,
            xs: sh.xs,
            rise,
            size: size * r.scale,
            italic: r.italic,
            weight: r.bold ? 700 : weight,
          });
        });
        if (!runs.length && width) pieces.push({ kind: 'text', width: width * size, ascent: 0, descent: 0 });
        return;
      }
      if (i % 2 === 1) {
        const box = typeset(seg);
        const s = size / 1000;
        pieces.push({ kind: 'math', width: box.width * s, ascent: box.ascent * s, descent: box.descent * s, body: box.body, scale: s });
      } else {
        // superscripts and subscripts (s⁻¹, m², H₂O) are set as ordinary characters, smaller and raised or
        // lowered: the bundled fonts lack most of those code points, and the PDF keeps them as real text
        // <i>…</i>: italic (species and gene names), from the italic font files
        for (const [run, italic, bold, tint, under, mark] of scriptRuns(seg).flatMap((r) => styleRuns(r.text).map((t) => [{ ...r, text: t.text }, t.italic, t.bold, t.color, t.underline, t.mark] as const))) {
          if (!run.text) continue;
          const k = run.script === 'base' ? 1 : SCRIPT_SCALE;
          const rise = run.script === 'sup' ? SUP_RISE * size : run.script === 'sub' ? -SUB_DROP * size : 0;
          // symbols the fonts lack (✗ ✔ ❄ 🔥 ⋮ …) are outlines of our own (symbols.ts), the rest shaped from the fonts
          for (const part of run.text.split(SYMBOL_SPLIT)) {
          if (!part) continue;
          if (isSymbol(part)) {
            const sy = symbolPath(part, size * k);
            pieces.push({ kind: 'text', width: sy.width, ascent: Math.max(0, -sy.inkTop + rise), descent: Math.max(0, sy.inkBottom - rise), inkUp: -sy.inkTop + rise, inkDown: sy.inkBottom - rise, d: sy.d, rise, shape: true, color: tint && colour(tint), ...(under ? { underline: true } : {}), ...(mark ? { mark: colour(mark) } : {}) });
            continue;
          }
          const shaped = shapeText(part, { family: ts.family ?? style.family ?? 'sans', weight: bold ? Math.max(weight, 700) : weight, size: size * k, italic });
          pieces.push({
            kind: 'text',
            width: shaped.width,
            ascent: Math.max(0, shaped.ascent * 0.8 + rise),
            descent: Math.max(0, shaped.descent * 0.7 - rise),
            inkUp: -shaped.inkTop + rise,
            inkDown: shaped.inkBottom - rise,
            d: shaped.d,
            content: part,
            xs: shaped.xs,
            rise,
            size: size * k,
            italic,
            ...(bold ? { weight: Math.max(weight, 700) } : {}),
            ...(tint ? { color: colour(tint) } : {}),
            ...(under ? { underline: true } : {}),
            ...(mark ? { mark: colour(mark) } : {}),
          });
          }
        }
      }
    });
    const width = pieces.reduce((s, p) => s + p.width, 0);
    const ascent = Math.max(0, ...pieces.map((p) => p.ascent));
    const descent = Math.max(0, ...pieces.map((p) => p.descent));
    const anchor = ts.anchor ?? defaults.anchor ?? 'start';
    const baseline = ts.baseline ?? defaults.baseline ?? 'middle';
    const x0 = at[0] - (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0);
    const by =
      baseline === 'baseline' ? at[1] : baseline === 'top' ? at[1] + ascent : baseline === 'bottom' ? at[1] - descent : at[1] + (ascent - descent) / 2;
    // turned about `at`: laid out as usual, then rotated by the transform and the box
    const turn = defaults.rotate ? `rotate(${defaults.rotate} ${n(at[0])} ${n(at[1])}) ` : '';
    // <mark …>: a background as tall as the line (Arimo's ascent and descent, 0.905 and 0.212 em), behind the text
    const rectD = (a: number, b: number, y0: number, y1: number) => `M${n(a)} ${n(y0)}H${n(b)}V${n(y1)}H${n(a)}Z`;
    let xm = x0;
    for (const p of pieces) {
      if (p.mark && p.width > 0) out.item({ d: rectD(xm, xm + p.width, by - 0.905 * size, by + 0.212 * size), fill: p.mark, ...(turn ? { transform: turn.trim() } : {}) });
      xm += p.width;
    }
    let x = x0;
    for (const p of pieces) {
      // <u>: Arimo's underline (post table: its top 0.106 em below the baseline, 0.073 em thick)
      if (p.underline && p.width > 0) out.item({ d: rectD(x, x + p.width, by + 0.106 * size, by + 0.179 * size), fill: p.color ?? color, ...(turn ? { transform: turn.trim() } : {}) });
      if (p.kind === 'text') {
        if (p.d && p.shape) out.item({ d: p.d, transform: `${turn}translate(${n(x)} ${n(by - (p.rise ?? 0))})`, fill: p.color ?? color });
        else if (p.d) {
          out.item({
            d: p.d,
            transform: `${turn}translate(${n(x)} ${n(by - (p.rise ?? 0))})`,
            fill: p.color ?? color,
            text: { content: p.content!, xs: p.xs!, family: familyName(ts.family ?? style.family ?? 'sans'), weight: p.weight ?? weight, size: p.size ?? size, ...(p.italic ? { italic: true } : {}) },
          });
        }
      } else {
        out.item({ body: p.body, transform: `${turn}translate(${n(x)} ${n(by)}) scale(${n(p.scale!)})`, color, fill: color });
      }
      x += p.width;
    }
    // the box reaches as far as the ink does where glyphs go past the line metrics (a slash, a descender)
    const inkUp = Math.max(ascent, ...pieces.map((p) => p.inkUp ?? 0));
    const inkDown = Math.max(descent, ...pieces.map((p) => p.inkDown ?? 0));
    let box = { x0, y0: by - inkUp, x1: x0 + width, y1: by + inkDown };
    if (defaults.rotate) {
      // the corners turned about `at`: the box of the turned text (exact for -90; a little larger than the ink otherwise)
      const a = (defaults.rotate * Math.PI) / 180;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const pts = [
        [box.x0, box.y0],
        [box.x1, box.y0],
        [box.x0, box.y1],
        [box.x1, box.y1],
      ].map(([px, py]) => [at[0] + (px - at[0]) * c - (py - at[1]) * s, at[1] + (px - at[0]) * s + (py - at[1]) * c]);
      const xs = pts.map((q) => q[0]);
      const ys = pts.map((q) => q[1]);
      box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    }
    out.box(box);
    out.text?.({ box, content: segments.map((sg, i) => (i % 2 ? sg : untagged(sg))).join('') });
    return box;
  };

  /**
   * Several lines ('\n' in the text), each laid out by drawText: lines 1.2 × the size apart (as axis titles),
   * each aligned by `anchor` at the same x, the block placed by `baseline` (top: the first line's top at `at`,
   * bottom: the last line's bottom, middle: the block's middle, baseline: the first line's baseline). With
   * `rotate` (degrees, clockwise on the page) the whole block turns about `at`. One line: drawText itself.
   */
  const drawLines = (
    template: string,
    v: Values,
    at: [number, number],
    ts: TextStyle,
    out: Out,
    defaults: { anchor?: TextStyle['anchor']; baseline?: TextStyle['baseline']; rotate?: number; } = {},
  ): Box => {
    if (!template.includes('\n')) return drawText(template, v, at, ts, out, defaults);
    const lines = splitStyledLines(template);
    const size = ts.size !== undefined ? ts.size * PT : textSize;
    const gap = size * 1.2;
    const anchor = ts.anchor ?? defaults.anchor ?? 'start';
    const baseline = ts.baseline ?? defaults.baseline ?? 'middle';
    const m = lines.map((l) => drawText(l || ' ', v, [0, 0], { ...ts, anchor, baseline: 'baseline' }, quietOut, {}));
    const up0 = -m[0].y0;
    const downN = m[m.length - 1].y1;
    const k = lines.length - 1;
    const base0 =
      baseline === 'baseline' ? at[1] : baseline === 'top' ? at[1] + up0 : baseline === 'bottom' ? at[1] - downN - k * gap : at[1] + (up0 - k * gap - downN) / 2;
    const r = ((defaults.rotate ?? 0) * Math.PI) / 180;
    const turn = (p: [number, number]): [number, number] => [at[0] + (p[0] - at[0]) * Math.cos(r) - (p[1] - at[1]) * Math.sin(r), at[1] + (p[0] - at[0]) * Math.sin(r) + (p[1] - at[1]) * Math.cos(r)];
    const boxes = lines.map((l, i) => (
      l ? drawText(l, v, turn([at[0], base0 + i * gap]), { ...ts, anchor, baseline: 'baseline' }, out, { ...(defaults.rotate ? { rotate: defaults.rotate } : {}) }) : null)
    );
    const bs = boxes.filter((b): b is Box => !!b);
    return { x0: Math.min(...bs.map((b) => b.x0)), y0: Math.min(...bs.map((b) => b.y0)), x1: Math.max(...bs.map((b) => b.x1)), y1: Math.max(...bs.map((b) => b.y1)) };
  };

  /** The width (mm) of one line of styled text, with the tags open at its start reopened (they carry across lines). */
  const TAG = /<(\/?)(b|i|u|color|mark)(\s[^>]*)?>/g;
  const lineWidthOf = (line: string, open: string[], v: Values, ts: TextStyle): number => {
    const stack = [...open];
    for (const m of line.matchAll(TAG)) {
      if (m[1]) stack.pop();
      else stack.push(m[0]);
    }
    const close = stack.map((t) => `</${/^<(\w+)/.exec(t)![1]}>`).reverse().join('');
    const b = drawText(open.join('') + line + close, v, [0, 0], { ...ts, anchor: 'start', baseline: 'baseline' }, quietOut, {});
    return b.x1 - b.x0;
  };
  /** The tags still open after `line`, given those open before it. */
  const openAfter = (line: string, open: string[]): string[] => {
    const stack = [...open];
    for (const m of line.matchAll(TAG)) {
      if (m[1]) stack.pop();
      else stack.push(m[0]);
    }
    return stack;
  };
  /**
   * Breaks text into lines no wider than `maxW` mm, at spaces outside $…$ (a formula is never split), keeping the
   * lines already written. A word wider than `maxW` by itself is an error: the text does not fit, whatever the breaks.
   */
  const wrapText = (path: string, template: string, v: Values, ts: TextStyle, maxW: number): string => {
    const out: string[] = [];
    let open: string[] = [];
    for (const raw of template.split('\n')) {
      // the words: spaces inside $…$ belong to the formula
      const words: string[] = [];
      let cur = '';
      let inMath = false;
      for (const ch of raw) {
        if (ch === '$') inMath = !inMath;
        if (ch === ' ' && !inMath) {
          if (cur) words.push(cur);
          cur = '';
        } else cur += ch;
      }
      if (cur) words.push(cur);
      if (!words.length) {
        out.push('');
        continue;
      }
      let line = '';
      for (const w of words) {
        const tryLine = line ? `${line} ${w}` : w;
        if (!line || lineWidthOf(tryLine, open, v, ts) <= maxW + 1e-9) {
          line = tryLine;
          continue;
        }
        out.push(line);
        open = openAfter(line, open);
        line = w;
      }
      out.push(line);
      open = openAfter(line, open);
    }
    for (const [k, l] of out.entries()) {
      const w = lineWidthOf(l, k === 0 ? [] : openAfter(out.slice(0, k).join('\n'), []), v, ts);
      if (w > maxW + 1e-9) throw new Error(`${path}：“${l.replace(TAG, '')}” 一行就有 ${n(w)} mm，比 ${n(maxW)} mm 宽，断不开：加宽，或缩小文字`);
    }
    return out.join('\n');
  };
  /** The largest text size (pt, in 0.25 pt steps, not below 5 pt) at which every line is at most `maxW` mm wide. */
  const shrinkText = (path: string, template: string, v: Values, ts: TextStyle, maxW: number): number => {
    const start = ts.size ?? textSize / PT;
    const lines = template.split('\n');
    const widest = (size: number) => {
      let open: string[] = [];
      let w = 0;
      for (const l of lines) {
        w = Math.max(w, lineWidthOf(l, open, v, { ...ts, size }));
        open = openAfter(l, open);
      }
      return w;
    };
    for (let size = start; size >= 5 - 1e-9; size -= 0.25) if (widest(size) <= maxW + 1e-9) return size;
    throw new Error(`${path}：缩到 5 pt 仍有 ${n(widest(5))} mm 宽，放不进 ${n(maxW)} mm：改用 fit: 'wrap'，或加宽 maxWidth`);
  };

  // ---- geometry helpers -----------------------------------------------------------
  const arrowHead = (tip: [number, number], from: [number, number], w: number, out: Out, colourOf: string, opacity?: number) => {
    const len = Math.max(1.6, 6 * w);
    const dx = tip[0] - from[0];
    const dy = tip[1] - from[1];
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;
    const half = len * 0.32;
    const base: [number, number] = [tip[0] - ux * len, tip[1] - uy * len];
    const pts: [number, number][] = [tip, [base[0] - uy * half, base[1] + ux * half], [base[0] + uy * half, base[1] - ux * half]];
    // the head is as transparent as its line (opacity 0 hides the whole arrow)
    out.item({ d: polyline(pts, true), fill: colourOf, stroke: 'none', ...(opacity !== undefined ? { opacity } : {}) });
    out.extend(pts);
    return base; // where the shaft should end
  };

  /**
   * A connector's text next to `at` on a route, clear of the routes: tried on either side of the route's
   * direction `dir` there (above / right first), stepping out 0.5 mm at a time from 0.8 mm, until the text's box
   * (with 0.5 mm to spare) crosses no segment of `routes`.
   */
  const placeLabel = (label: string, v: Values, at: [number, number], dir: [number, number], routes: [number, number][][], ts: TextStyle, out: Out) => {
    const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
    const probe = drawLines(label, v, [0, 0], ts, quiet, { anchor: 'middle', baseline: 'middle' });
    const hw = (probe.x1 - probe.x0) / 2 + 0.5;
    const hh = (probe.y1 - probe.y0) / 2 + 0.5;
    const L = Math.hypot(dir[0], dir[1]) || 1;
    let nx = -dir[1] / L;
    let ny = dir[0] / L;
    // the first side tried: above a level stretch, right of an upright one
    if (Math.abs(ny) > Math.abs(nx) ? ny > 0 : nx < 0) [nx, ny] = [-nx, -ny];
    const segs = routes.flatMap((r) => r.slice(1).map((q, k) => [r[k], q] as const));
    const hits = (cx: number, cy: number) => {
      const b = { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
      return segs.some(([p, q]) => segmentHitsBox([p[0], p[1], q[0], q[1]], b));
    };
    for (let d = 0.8; d <= 20; d += 0.5)
      for (const sgn of [1, -1]) {
        // the box's near edge d mm from the route: its centre that far plus its half extent along the normal
        const ext = Math.abs(nx) * (hw - 0.5) + Math.abs(ny) * (hh - 0.5);
        const cx = at[0] + sgn * nx * (d + ext);
        const cy = at[1] + sgn * ny * (d + ext);
        if (!hits(cx, cy)) {
          drawLines(label, v, [cx, cy - (probe.y0 + probe.y1) / 2], ts, out, { anchor: 'middle', baseline: 'middle' });
          return;
        }
      }
    drawLines(label, v, [at[0] + nx * (0.8 + hh), at[1] + ny * (0.8 + hh)], ts, out, { anchor: 'middle', baseline: 'middle' });
  };

  /**
   * A route (polyline, or a curve as many points) with arrow heads: the head's length is measured back along
   * the route, the shaft stopping at its base and the head pointing from there to the tip.
   */
  const strokeRoute = (pts: [number, number][], start: boolean, end: boolean, w: number, out: Out, st: Partial<Item>) => {
    let line = pts.map((p) => [...p] as [number, number]);
    const len = Math.max(1.6, 6 * w);
    const trim = (ps: [number, number][]): [number, number][] => {
      // drop length `len` from the end of ps; the last point is the head's base
      let left = len;
      const out2 = [...ps];
      while (out2.length > 1) {
        const q = out2[out2.length - 1];
        const p = out2[out2.length - 2];
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d >= left) {
          out2[out2.length - 1] = [q[0] + ((p[0] - q[0]) * left) / d, q[1] + ((p[1] - q[1]) * left) / d];
          return out2;
        }
        left -= d;
        out2.pop();
      }
      return out2;
    };
    if (end) {
      const tip = line[line.length - 1];
      line = trim(line);
      arrowHead(tip, line[line.length - 1], w, out, st.stroke!, st.opacity);
      line[line.length - 1] = [...line[line.length - 1]] as [number, number];
    }
    if (start) {
      const tip = line[0];
      line = trim([...line].reverse()).reverse();
      arrowHead(tip, line[0], w, out, st.stroke!, st.opacity);
    }
    out.item({ ...st, fill: 'none', d: polyline(line) });
  };

  const drawLine = (a: [number, number], b: [number, number], arrow: string | undefined, st: Partial<Item>, out: Out) => {
    let s = a;
    let e = b;
    if (arrow === 'end' || arrow === 'both') e = arrowHead(b, a, st.width!, out, st.stroke!, st.opacity);
    if (arrow === 'start' || arrow === 'both') s = arrowHead(a, b, st.width!, out, st.stroke!, st.opacity);
    out.item({ ...st, d: polyline([s, e]), fill: 'none' });
    out.extend([a, b], st.width! / 2);
  };

  // ---- helpers for data plots ------------------------------------------------------------
  /** The fill of a band, bars or histogram: `fill`, else the stroke colour, else blue. */
  const bandFill = (o: Style) => colour(o.fill) ?? colour(o.stroke) ?? PALETTE.blue;
  /**
   * How many standard errors a fit's band spans: `sigma` as given, or for a confidence `level` the
   * two-sided quantile — normal when σ of the data was given (covariance not estimated from the
   * scatter), Student's t with the fit's degrees of freedom when it was not.
   */
  const bandFactor = (r: FitResult, level: number | undefined, sigma: number | undefined) => (
    sigma !== undefined ? sigma : r.absoluteSigma ? normalQuantile((1 + level!) / 2) : studentQuantile((1 + level!) / 2, r.dof));
  /** An expression of local variables, checked to give `dims` (null: any number). */
  const exprOf = (path: string, src: string | undefined, locals: Record<string, Dims>, dims: Dims | null, ...vars: string[]): ModelExpression | null => {
    if (typeof src !== 'string') {
      err(path, '要写成表达式字符串');
      return null;
    }
    const e = model.expression(path, src, locals);
    expressions.push(e);
    e.errors.forEach((m) => errors.push(m.message));
    if (e.errors.length) return null;
    e.reads.filter((r) => !vars.includes(r)).forEach((r) => collect?.add(r));
    if (!e.type || e.type.kind !== 'num') {
      err(path, '应是一个数，这里是真假判断');
      return null;
    }
    if (dims && !dimsEqual(e.type.dims, dims)) {
      err(path, `应是 ${describeDims(dims)}，这里是 ${describeDims(e.type.dims)}`);
      return null;
    }
    return e;
  };
  /** A heat map's value range: two scalars of one unit (from the first one's unit). */
  /** The colour scale of a heat map, colour-by-value or choropleth: errors and the report note recorded here. */
  const scaleOf = (path: string, o: { colormap?: ColormapSpec; acknowledge?: unknown; steps?: unknown } | undefined): ColorScale | null => {
    const r = colorScale(o?.colormap, { acknowledge: o?.acknowledge, steps: o?.steps }, (c) => (isColour(c) ? (colour(c) ?? null) : null));
    if ('error' in r) {
      err(`${path}.${r.at}`, r.error);
      return null;
    }
    if (r.note && !notes.includes(r.note)) notes.push(r.note);
    return r.scale;
  };
  /**
   * `extend`: values below / above the range are allowed and take the end colour; the colour bar shows a
   * triangle at that end. Without it a value outside the range is an error (the colour bar would lie).
   */
  const extendOf = (path: string, e: unknown): { below: boolean; above: boolean } => {
    if (e === undefined) return { below: false, above: false };
    if (e !== 'min' && e !== 'max' && e !== 'both') {
      err(path, "extend 写 'min'（允许低于下限）、'max'（允许高于上限）或 'both'");
      return { below: false, above: false };
    }
    return { below: e !== 'max', above: e !== 'min' };
  };
  const heatRange = (path: string, o: Extract<DiagramObject, { type: 'heatmap' }>) => {
    if (!Array.isArray(o.range) || o.range.length !== 2) {
      err(`${path}.range`, "要写数值范围 [下限, 上限]，例如 range: ['0 V', '5 V']");
      return null;
    }
    let dims: Dims = NONE;
    let unit = '';
    if (typeof o.range[0] === 'string') {
      const m = /^\s*[-+]?[\d.]+(?:[eE][-+]?\d+)?\s*(.*)$/.exec(o.range[0]);
      unit = m?.[1]?.trim() ?? '';
      try {
        dims = unit ? parseUnit(unit, { affine: true }).dims : NONE;
      } catch {
        // reported by scalar below
      }
    }
    const lo = scalar(`${path}.range[0]`, o.range[0], dims);
    const hi = scalar(`${path}.range[1]`, o.range[1], dims);
    return lo && hi ? { lo, hi, dims, unit } : null;
  };
  /**
   * A regular grid from data columns x, y, z (SI). Without `step` the grid is every distinct x by every
   * distinct y and each node needs exactly one row; with `step` [dx, dy] the nodes run from the smallest to
   * the largest value in those steps, every row must lie on a node, and nodes without a row are missing
   * (allowed only when `missingOk`). `z(i, j)`: the value at node (ux[i], uy[j]), undefined if missing.
   */
  const gridOf = (
    path: string,
    o: {
      data?: string;
      x?: string;
      y?: string;
      z?: string;
      step?: readonly [Expr, Expr];
    },
    f: Frame,
    zDims: Dims,
    missingOk: boolean
  ): {
    ux: number[];
    uy: number[];
    z: (i: number, j: number) => number | undefined;
    row: (i: number, j: number) => number | undefined;
    table: DataTable;
  } | null => {
    const table = tables[o.data ?? ''];
    if (!table) {
      err(`${path}.data`, `没有名为 ${o.data} 的数据`);
      return null;
    }
    const xs = column(`${path}.x`, table, o.x ?? '', f.x.dims);
    const ys = column(`${path}.y`, table, o.y ?? '', f.y.dims);
    if (!table.columns[o.z ?? '']) {
      err(`${path}.z`, `数据里没有 "${o.z}" 列`);
      return null;
    }
    const zs = column(`${path}.z`, table, o.z!, zDims);
    if (!xs || !ys || !zs) return null;
    let ux: number[];
    let uy: number[];
    let ix: (x: number) => number;
    let iy: (y: number) => number;
    if (o.step !== undefined) {
      const sx = scalar(`${path}.step[0]`, o.step?.[0], f.x.dims);
      const sy = scalar(`${path}.step[1]`, o.step?.[1], f.y.dims);
      if (!sx || !sy) return null;
      // steps are constants (a grid does not move): read them once
      const [dx, dy] = [sx({}), sy({})];
      if (!(dx > 0 && dy > 0)) {
        err(`${path}.step`, 'step 的两个间距都要大于 0');
        return null;
      }
      const nodes = (vals: number[], d: number, which: string, line: (k: number) => number) => {
        const lo = Math.min(...vals);
        const m = Math.round((Math.max(...vals) - lo) / d);
        if (m + 1 > 2000) {
          err(`${path}.step`, `${which} 方向有 ${m + 1} 个格点，超过 2000：间距写小了？`);
          return null;
        }
        const bad = vals.findIndex((v) => Math.abs((v - lo) / d - Math.round((v - lo) / d)) > 1e-6);
        if (bad >= 0) {
          err(`${path}.step`, `第 ${line(bad)} 行的 ${which} 不在间距为 step 的网格上`);
          return null;
        }
        return {
          u: [...Array(m + 1).keys()].map((k) => lo + k * d),
          at: (v: number) => Math.round((v - lo) / d)
        };
      };
      const nx = nodes(xs, dx, 'x', (k) => rowNumber(table, k));
      const ny = nodes(ys, dy, 'y', (k) => rowNumber(table, k));
      if (!nx || !ny) return null;
      [ux, uy, ix, iy] = [nx.u, ny.u, nx.at, ny.at];
    } else {
      ux = [...new Set(xs)].sort((a, b) => a - b);
      uy = [...new Set(ys)].sort((a, b) => a - b);
      const mx = new Map(ux.map((v, k) => [v, k]));
      const my = new Map(uy.map((v, k) => [v, k]));
      ix = (x) => mx.get(x)!;
      iy = (y) => my.get(y)!;
    }
    if (ux.length < 2 || uy.length < 2) {
      err(path, '网格至少要 2 × 2');
      return null;
    }
    const at = new Map<number, number>();
    for (let k = 0; k < xs.length; k++) {
      const key = iy(ys[k]) * ux.length + ix(xs[k]);
      if (at.has(key)) {
        err(path, `第 ${rowNumber(table, at.get(key)!)} 行和第 ${rowNumber(table, k)} 行是同一个格点 (x, y)`);
        return null;
      }
      at.set(key, k);
    }
    const holes = ux.length * uy.length - at.size;
    if (holes && !missingOk) {
      err(path, o.step === undefined ? `数据不是规则网格：${ux.length} 个不同的 x、${uy.length} 个不同的 y，应有 ${ux.length * uy.length} 行，实际 ${xs.length} 行（有意留空的格子写 missing 和 step）` : `网格有 ${holes} 个格点没有数据：有意留空写 missing`);
      return null;
    }
    if (holes && o.step === undefined) {
      err(`${path}.step`, `网格有 ${holes} 个格点没有数据：要写 step [dx, dy]，才知道网格的间距（缺的整行整列也算在内）`);
      return null;
    }
    const row = (i: number, j: number) => at.get(j * ux.length + i);
    return {
      ux,
      uy,
      row,
      z: (i, j) => (row(i, j) === undefined ? undefined : zs[row(i, j)!]),
      table
    };
  };
  /**
   * Numbers written in heat-map cells: the value in the label unit (default the range's) with the format
   * (default the decimals the range needs, at most 2), centred, black or white by WCAG contrast with the
   * cell. A number that does not fit inside its cell (0.2 mm margin) is an error, never an overlap.
   */
  const heatLabels = (
    path: string,
    o: { format?: string; unit?: string; size?: number } | undefined,
    zr: ReturnType<typeof heatRange>
  ): {
    draw: (z: number, bg: string, r: [number, number, number, number], at: string, v: Values, out: Out) => void;
  } | null => {
    if (o === undefined || !zr) return null;
    if (typeof o !== 'object' || o === null) {
      err(path, "labels 写 { format: '.2f', unit, size }（都可省略）");
      return null;
    }
    const shown = o.unit ?? zr.unit;
    let u: { mul: number; div: number } = { mul: 1, div: 1 };
    try {
      if (shown) {
        const pu = parseUnit(shown, { affine: true });
        if (!dimsEqual(pu.dims, zr.dims)) {
          err(`${path}.unit`, `${shown} 和热图数值的 ${describeDims(zr.dims)} 不一致`);
          return null;
        }
        u = pu;
      }
    } catch (e) {
      err(`${path}.unit`, e instanceof Error ? e.message : String(e));
      return null;
    }
    if (o.format !== undefined) {
      try {
        formatValue(1, '', o.format);
      } catch (e) {
        err(`${path}.format`, e instanceof Error ? e.message : String(e));
        return null;
      }
    }
    if (o.size !== undefined && !(typeof o.size === 'number' && o.size > 0)) err(`${path}.size`, 'size 是字号（pt），大于 0');
    const size = o.size ?? (style.textSize ?? 9) - 2;
    return {
      draw: (z, bg, r, at, v, out) => {
        const fmt = o.format ?? `.${Math.min(2, decimalsFor(niceStep(fromSI(zr.lo(v), u), fromSI(zr.hi(v), u))))}f`;
        const text = formatValue(fromSI(z, u), '', fmt).replace(/[{}]/g, (c) => c + c);
        const rgb = [1, 3, 5].map((k) => parseInt(bg.slice(k, k + 2), 16)) as [number, number, number];
        const ink = contrast(rgb, [0, 0, 0]) >= contrast(rgb, [255, 255, 255]) ? '#000000' : '#FFFFFF';
        const ts: TextStyle = { size, color: ink };
        const probe = drawText(text, v, [0, 0], ts, quietOut, {
          anchor: 'middle',
          baseline: 'middle'
        });
        const [w, h] = [probe.x1 - probe.x0, probe.y1 - probe.y0];
        if (w > r[2] - r[0] - 0.4 || h > r[3] - r[1] - 0.4) throw new Error(`${path}：${at} 的数字 "${text}" 宽 ${w.toFixed(2)} mm、高 ${h.toFixed(2)} mm，放不进 ${(r[2] - r[0]).toFixed(2)} × ${(r[3] - r[1]).toFixed(2)} mm 的格子：减小 size 或少写位数`);
        drawText(text, v, [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2], ts, onColour(out, bg), { anchor: 'middle', baseline: 'middle' });
      }
    };
  };
  const fmtIn = (si: number, unit: string) => {
    try {
      return formatValue(si, unit, '.4g');
    } catch {
      return String(Number(si.toPrecision(4)));
    }
  };

  // ---- curves on a frame: log axes and the box of a plot frame -------------------------------
  /**
   * y(u) for u from a to b, as page polylines within CURVE_TOLERANCE. On a log x axis the
   * sampling runs over log10(u); a value ≤ 0 on a log y axis is an error, not a gap; on a
   * plot frame the curve is clipped to the box.
   */
  /** The pieces of a plot frame: one per pair of kept intervals of a broken frame, else the frame itself. */
  /** The frame with x and y exchanged (horizontal bars, boxes): (position, value) → the page point of (value, position). */
  const swapFrame = (f: Frame): Frame => {
    const sw = (p: readonly [number, number]): [number, number] => [p[1], p[0]];
    return {
      ...f,
      x: f.y,
      y: f.x,
      xRange: f.yRange,
      yRange: f.xRange,
      xLog: f.yLog,
      yLog: f.xLog,
      yReverse: f.xReverse,
      xReverse: f.yReverse,
      xBreaks: f.yBreaks,
      yBreaks: f.xBreaks,
      toPage: (p) => f.toPage(sw(p)),
      fromPage: f.fromPage ? (q) => sw(f.fromPage!(q)) : undefined,
      lengthX: f.lengthY,
      lengthY: f.lengthX,
      pieces: f.pieces?.map((P) => ({ box: P.box, xRange: P.yRange, yRange: P.xRange, toPage: (p: readonly [number, number]) => P.toPage(sw(p)) })),
    } as Frame;
  };
  const piecesOf = (f: Frame): FramePiece[] =>
    f.pieces ?? (f.box ? [{ box: f.box, xRange: f.xRange!, yRange: f.yRange!, toPage: f.toPage }] : []);
  /** The break of a broken axis a value falls in (strictly inside), or null. */
  const inBreak = (breaks: [number, number][] | undefined, v: number) => breaks?.find(([p, q]) => v > p && v < q) ?? null;
  const fmtSI = (v: number) => String(Number(v.toPrecision(6)));
  /**
   * A polyline of data points (SI) on a plot frame, as page pieces: on a broken frame each piece maps
   * it with its own (continued) scale and cuts it to its rectangle, so a line crossing a break stops at
   * both edges of the gap.
   */
  const dataPieces = (f: Frame, pts: readonly (readonly [number, number])[]): [number, number][][] => {
    if (!f.pieces) return [pts.map((p) => f.toPage(p))];
    return f.pieces.flatMap((P) => clipPieces([pts.map((p) => P.toPage(p))], P.box));
  };

  const curveOnFrame = (f: Frame, path: string, yAt: (u: number) => number, a: number, b: number): [number, number][][] => {
    if (f.pieces) {
      // each piece on its own: sampled over its x interval, cut to its rectangle
      return f.pieces.flatMap((P) => {
        const lo = Math.max(a, P.xRange[0]);
        const hi = Math.min(b, P.xRange[1]);
        if (!(hi > lo)) return [];
        // the unbroken axis keeps its (possibly logarithmic) scale
        const sub = { ...f, pieces: undefined, box: P.box, toPage: P.toPage, xLog: f.xBreaks ? false : f.xLog, yLog: f.yBreaks ? false : f.yLog } as Frame;
        return curveOnFrame(sub, path, yAt, lo, hi);
      });
    }
    let bad: number | null = null;
    const map = (u: number): [number, number] => {
      const y = yAt(u);
      if (f.yLog && !(y > 0)) {
        bad ??= u;
        return [NaN, NaN];
      }
      return f.toPage([u, y]);
    };
    if (f.xLog && !(a > 0 && b > 0)) throw new Error(`${path}：对数 x 轴上的范围必须是正数`);
    let pieces = f.xLog ? sampleCurve((s) => map(Math.pow(10, s)), Math.log10(a), Math.log10(b), CURVE_TOLERANCE) : sampleCurve(map, a, b, CURVE_TOLERANCE);
    if (bad !== null) throw new Error(`${path}：在 x = ${Number((bad as number).toPrecision(6))}（SI）处函数值 ≤ 0，不能画在对数 y 轴上`);
    if (f.box) pieces = clipPieces(pieces, f.box);
    return pieces;
  };

  // ---- axes of a plot frame (on the edges of its box) ------------------------------------
  const MAJOR = 1.2; // tick lengths, mm
  const MINOR = 0.7;
  const boxAxes = (path: string, o: Extract<DiagramObject, { type: 'axes' }>, f: Frame): Draw | null => {
    const B = f.box!;
    const sides: {
      which: 'x' | 'y';
      spec: AxisSpec;
      side: 'bottom' | 'top' | 'left' | 'right';
      title: string | null;
      step: ((v: Values) => number) | null;
      categories: (string | null)[] | null;
      groups: { text: string; from: number; to: number }[];
      /** ticks of one's own: value (in the axis' quantity, or fn's) and label (null: the number) */
      list: { at: (v: Values) => number; text: string | null }[] | null;
      start: ((v: Values) => number) | null;
      /** a second scale: fn of the frame coordinate */
      fn: { run: (v: Values, x: number) => number } | null;
    }[] = [];
    for (const which of ['x', 'y'] as const) {
      const spec = o[which];
      if (!spec) continue;
      const p = `${path}.${which}`;
      if (spec.range !== undefined) err(`${p}.range`, '数据坐标系的轴范围由坐标系的 range 决定，这里不要再写');
      // a second scale: the axis shows fn(coordinate), in fn's own quantity
      let fn: { run: (v: Values, x: number) => number } | null = null;
      let dims = which === 'x' ? f.x.dims : f.y.dims;
      if (spec.scale !== undefined) {
        const vr = spec.scale?.var ?? which;
        const e = spec.scale && typeof spec.scale === 'object' ? exprOf(`${p}.scale.fn`, spec.scale.fn, { [vr]: dims }, null, vr) : null;
        if (!spec.scale || typeof spec.scale !== 'object') err(`${p}.scale`, "scale 写 { fn: 'c / x' }（这根轴显示的量，是坐标的函数）");
        if (spec.categories !== undefined) err(`${p}.scale`, 'scale 不能和 categories 一起用');
        if (e) {
          dims = (e.type as { dims: Dims }).dims;
          fn = { run: (v, x) => e.run({ ...v, [vr]: x }) as number };
        }
      }
      if (spec.unit !== undefined) {
        try {
          if (!dimsEqual(parseUnit(spec.unit, { affine: true }).dims, dims)) err(`${p}.unit`, `${spec.unit} 和这根轴的 ${describeDims(dims)} 不一致`);
          else if (!fn && (unitKind(spec.unit) === 'level') !== LEVEL_DIMS.has(dims) && unitKind(spec.unit) !== null)
            err(`${p}.unit`, LEVEL_DIMS.has(dims) ? `这根轴的 range 写的是 dB，unit 却是 ${spec.unit}：要一致` : `unit 是 ${spec.unit}（对数电平），这根轴的 range 却不是 dB：range 也写成 ${spec.unit}`);
        } catch (e) {
          err(`${p}.unit`, e instanceof Error ? e.message : String(e));
        }
      }
      const side = spec.side ?? (which === 'x' ? 'bottom' : 'left');
      if ((which === 'x') !== (side === 'bottom' || side === 'top')) err(`${p}.side`, which === 'x' ? 'x 轴只能在 bottom 或 top' : 'y 轴只能在 left 或 right');
      const log = which === 'x' ? f.xLog : f.yLog;
      if (log) hasMath = true; // decades are written 10^k, typeset
      const isList = Array.isArray(spec.ticks);
      if (log && spec.ticks !== undefined && !isList && !fn) err(`${p}.ticks`, '对数轴的刻度固定在 10 的整数次幂（不足一个数量级时在 1、2、5 倍处），不用写间距；要别的位置，写位置列表');
      if (log && typeof spec.minor === 'number') err(`${p}.minor`, '对数轴的次刻度在 2…9 倍处；写 minor: false 可以去掉');
      if (typeof spec.ticks === 'string' && /degC|°C|℃/.test(spec.ticks)) err(`${p}.ticks`, `刻度间隔是温差，要写成 K（例如 '10 K'），不能写 ${spec.ticks}（°C 表示绝对温度）`);
      const step = spec.ticks === undefined || isList ? null : scalar(`${p}.ticks`, spec.ticks as Expr, dims);
      let list: { at: (v: Values) => number; text: string | null }[] | null = null;
      if (isList) {
        const items = spec.ticks as readonly (Expr | { at: Expr; text: string })[];
        // an empty list: no ticks and no numbers (an axis that only names what it shows, in a schematic)
        if (!items.length && spec.minor !== undefined && spec.minor !== false) err(`${p}.minor`, '没有刻度（ticks: []）就不要写 minor');
        if (typeof spec.minor === 'number') err(`${p}.minor`, '写了刻度列表就不要再写 minor 个数');
        list = [];
        items.forEach((it, k) => {
          const isObj = it !== null && typeof it === 'object';
          const at = scalar(`${p}.ticks[${k}]${isObj ? '.at' : ''}`, isObj ? (it as { at: Expr }).at : (it as Expr), dims);
          const text = isObj ? textOf(`${p}.ticks[${k}].text`, (it as { text: string }).text) : null;
          if (at) list!.push({ at, text });
        });
      }
      let start: ((v: Values) => number) | null = null;
      if (spec.tickStart !== undefined) {
        if (step === null) err(`${p}.tickStart`, 'tickStart 要和刻度间距 ticks 一起写');
        else if (log) err(`${p}.tickStart`, '对数轴没有 tickStart');
        start = scalar(`${p}.tickStart`, spec.tickStart, dims);
      }
      let categories: (string | null)[] | null = null;
      if (spec.categories !== undefined) {
        if (!Array.isArray(spec.categories) || !spec.categories.length) err(`${p}.categories`, "categories 应是名称列表，例如 ['对照', '处理']，依次画在 1、2、… 处");
        else if (log) err(`${p}.categories`, '对数轴不能用 categories');
        else if (spec.ticks !== undefined || spec.minor !== undefined) err(`${p}.categories`, '用 categories 时不要再写 ticks 或 minor：刻度就在 1、2、… 处');
        else if (!dimsEqual(dims, NONE)) err(`${p}.categories`, `categories 画在 1、2、… 处，这根轴应是无量纲的，这里是 ${describeDims(dims)}`);
        else {
          const [lo, hi] = (which === 'x' ? f.xRange : f.yRange)!;
          if (!(lo < 1 && hi > spec.categories.length)) err(`${p}.categories`, `${spec.categories.length} 个类别画在 1…${spec.categories.length} 处，坐标范围要包住它们，例如 range: [0.5, ${spec.categories.length + 0.5}]`);
          categories = spec.categories.map((c, i) => textOf(`${p}.categories[${i}]`, c));
        }
      }
      if (spec.labels !== undefined && typeof spec.labels !== 'boolean') err(`${p}.labels`, 'labels 写 false 可以去掉刻度数字和标题（共用坐标轴的内侧面板）');
      if (spec.hidden !== undefined && typeof spec.hidden !== 'boolean') err(`${p}.hidden`, 'hidden 写 true 可以整根轴都不画');
      if (spec.format !== undefined && spec.format !== ',') {
        try {
          formatValue(1, '', spec.format);
        } catch (e) {
          err(`${p}.format`, e instanceof Error ? e.message : String(e));
        }
      }
      if (spec.rotate !== undefined && (typeof spec.rotate !== 'number' || !(spec.rotate > 0 && spec.rotate <= 90))) err(`${p}.rotate`, 'rotate 是刻度文字逆时针转的角度，0 到 90 度之间，例如 45');
      if (spec.rotate !== undefined && which !== 'x') err(`${p}.rotate`, '只有 x 轴的刻度文字可以转（y 轴的文字本来就是横排的）');
      const groups: { text: string; from: number; to: number }[] = [];
      if (spec.groups !== undefined) {
        if (which !== 'x' || !spec.categories) err(`${p}.groups`, 'groups 是 x 轴类别下方的分组括号，要和 categories 一起用');
        else if (!Array.isArray(spec.groups)) err(`${p}.groups`, "groups 应是列表，例如 [{ text: '处理', from: 'A', to: 'C' }]");
        else
          spec.groups.forEach((g, k) => {
            const q = `${p}.groups[${k}]`;
            const pos = (e: string | number, key: string) => {
              const i = typeof e === 'number' ? (Number.isInteger(e) && e >= 1 && e <= spec.categories!.length ? e : -1) : spec.categories!.indexOf(e) + 1;
              if (i < 1) err(`${q}.${key}`, `${JSON.stringify(e)} 不是这根轴的类别（${spec.categories!.join('、')}，或 1…${spec.categories!.length}）`);
              return i;
            };
            const from = pos(g?.from, 'from');
            const to = pos(g?.to, 'to');
            const text = textOf(`${q}.text`, g?.text);
            if (from > 0 && to > 0 && to < from) err(q, 'from 应在 to 的左边');
            if (text !== null && from > 0 && to >= from) groups.push({ text, from, to });
          });
      }
      sides.push({ which, spec, side, title: spec.labels === false ? null : textOf(`${p}.title`, spec.title), step, categories, groups,
        list,
        start,
        fn });
    }
    if (!sides.length) {
      err(path, '坐标轴至少要有 x 或 y');
      return null;
    }
    const tickSize = o.size ?? (style.textSize ?? 9) - 1;
    // the four-edge box by default only when both axes are drawn: a hidden axis draws nothing, its edge included
    const withBox = o.box ?? (sides.length === 2 && sides.every((s) => s.spec.hidden !== true));
    return (v, _an, outer) => {
      // how far up and left everything drawn reaches (tick numbers, titles): for panel letters
      let reachX = B.x0;
      let reachY = B.y0;
      const out: Out = {
        ...outer,
        extend: (pts, pad = 0) => {
          for (const [x, y] of pts) {
            reachX = Math.min(reachX, x - pad);
            reachY = Math.min(reachY, y - pad);
          }
          outer.extend(pts, pad);
        },
        box: (b) => {
          reachX = Math.min(reachX, b.x0);
          reachY = Math.min(reachY, b.y0);
          outer.box(b);
        },
      };
      const st = { ...strokeStyle(o), dash: undefined, fill: 'none' };
      const pieces = piecesOf(f);
      if (withBox) {
        // a broken frame: every piece has its own box
        for (const P of pieces) {
          const r: [number, number][] = [[P.box.x0, P.box.y0], [P.box.x1, P.box.y0], [P.box.x1, P.box.y1], [P.box.x0, P.box.y1]];
          out.item({ ...st, d: polyline(r, true) });
          out.extend(r, st.width! / 2);
        }
      }
      const lbl: TextStyle = { size: tickSize, color: o.color };
      for (const { which, spec, side, title, step, categories, groups, list, start, fn } of sides) {
        // hidden: nothing drawn (a panel with no axis line, e.g. ranges or a timeline), still a panel for letters
        if (spec.hidden === true) continue;
        // an absolute temperature in °C has an offset: values convert with it, the tick step (a difference) without
        const u = spec.unit ? parseUnit(spec.unit, { affine: true }) : { mul: 1, div: 1 };
        const toDisp = (si: number) => fromSI(si, u);
        const toSIv = (d: number) => toSI(d, u);
        const [lo, hi] = (which === 'x' ? f.xRange : f.yRange)!;
        const horizontal0 = which === 'x';
        const log = which === 'x' ? f.xLog : f.yLog;
        if (log && isAffine(u as { offset?: number })) throw new Error(`${path}.${which}.unit：°C 有零点偏移，不能用在对数轴上（用 K）`);
        const stepDisp = step ? fromSIDelta(step(v), u) : undefined;
        const breaks = which === 'x' ? f.xBreaks : f.yBreaks;
        // where on the page a value of this axis is: the frame's coordinate itself, or (a second scale) the
        // coordinate where fn equals the value, by root finding (in log space on a log axis)
        const pageOf = (coord: number) => (horizontal0 ? f.toPage([coord, f.yRange![0]])[0] : f.toPage([f.xRange![0], coord])[1]);
        let place: (si: number) => number = pageOf;
        let [qlo, qhi] = [lo, hi];
        let qlog = log;
        if (fn) {
          // fn over the range, on 400 steps evenly spaced on the page: finite, and strictly one way
          const N = 400;
          const xs = [...Array(N + 1).keys()].map((k) => (log ? lo * Math.pow(hi / lo, k / N) : lo + ((hi - lo) * k) / N));
          const gs = xs.map((x) => fn.run(v, x));
          if (!gs.every(Number.isFinite)) throw new Error(`${path}.${which}.scale：fn 在坐标范围内有不是有限数的值`);
          const up = gs[N] > gs[0];
          if (!gs.every((g, k) => k === 0 || (up ? g > gs[k - 1] : g < gs[k - 1]))) throw new Error(`${path}.${which}.scale：fn 在坐标范围内不是单调的，刻度位置不唯一`);
          [qlo, qhi] = up ? [gs[0], gs[N]] : [gs[N], gs[0]];
          // on a log axis a second scale like 1/x is logarithmic too (only if it stays positive)
          qlog = log && qlo > 0;
          if (log && isAffine(u as { offset?: number })) throw new Error(`${path}.${which}.unit：°C 有零点偏移，不能用在对数轴上`);
          place = (w: number) => {
            const g = (t: number) => fn.run(v, log ? Math.exp(t) : t) - w;
            const [a, b] = log ? [Math.log(lo), Math.log(hi)] : [lo, hi];
            const ga = g(a);
            const gb = g(b);
            // the end values themselves (a tick at either end of fn's range)
            // a tick at an end of fn's range may sit a rounding error outside it: that end
            const t = ga === 0 ? a : gb === 0 ? b : ga * gb > 0 ? (Math.abs(ga) < Math.abs(gb) ? a : b) : brent(g, a, b);
            return pageOf(log ? Math.exp(t) : t);
          };
        }
        const decimalsOf = (vals: number[]) => Math.max(0, ...vals.map((x) => [...Array(7).keys()].find((d) => Math.abs(Math.round(x * 10 ** d) - x * 10 ** d) < 1e-9 * Math.max(1, Math.abs(x * 10 ** d))) ?? 6));
        const ticks: {
          value: number;
          major: boolean;
          label?: string;
          si?: number;
        }[] = (
          categories
            ? categories.map((label, i) => ({ value: i + 1, major: true, label: label ?? '' }))
            : list
              ? list.map((t) => ({
                  value: toDisp(t.at(v)),
                  major: true,
                  ...(t.text !== null ? { label: t.text } : {})
                }))
              : qlog
              ? logTicks(toDisp(qlo), toDisp(qhi), spec.minor !== false)
              : start
                  ? linearTicks(toDisp(qlo) - toDisp(start(v)), toDisp(qhi) - toDisp(start(v)), stepDisp, typeof spec.minor === 'number' ? spec.minor : 0).map((t) => ({ ...t, value: t.value + toDisp(start(v)) }))
                  : linearTicks(toDisp(qlo), toDisp(qhi), stepDisp, typeof spec.minor === 'number' ? spec.minor : 0)
        ).filter((t) => fn !== null || !inBreak(breaks, toSIv(t.value))); // no ticks inside a gap
        if (list) {
          // every listed tick inside the range (of the coordinate, or of fn)
          const tol = 1e-9 * Math.max(Math.abs(qlo), Math.abs(qhi));
          for (const t of ticks) {
            const si = toSIv(t.value);
            if (si < qlo - tol || si > qhi + tol) throw new Error(`${path}.${which}.ticks：${t.label ?? t.value} 在这根轴的范围之外`);
            if (inBreak(breaks, si)) throw new Error(`${path}.${which}.ticks：${t.label ?? t.value} 落在断轴的断口里`);
          }
        }
        const decimals = list ? decimalsOf(ticks.filter((t) => t.label === undefined).map((t) => t.value)) : qlog || !ticks.length ? 0 : decimalsFor(stepDisp ?? niceStep(toDisp(qlo), toDisp(qhi)));
        const horizontal = which === 'x';
        // the edge, and the direction ticks point (outwards by default)
        const edge = side === 'bottom' ? B.y1 : side === 'top' ? B.y0 : side === 'left' ? B.x0 : B.x1;
        const outward = side === 'bottom' || side === 'right' ? 1 : -1;
        const dir = (spec.tickDir ?? 'out') === 'out' ? outward : -outward;
        // the axis line: one stretch per kept interval of a broken axis
        const stretches = horizontal
          ? [...new Map(pieces.map((P) => [`${P.box.x0},${P.box.x1}`, [P.box.x0, P.box.x1]])).values()]
          : [...new Map(pieces.map((P) => [`${P.box.y0},${P.box.y1}`, [P.box.y0, P.box.y1]])).values()];
        if (!withBox) {
          for (const [a, b] of stretches) {
            const line: [number, number][] = horizontal ? [[a, edge], [b, edge]] : [[edge, b], [edge, a]];
            out.item({ ...st, d: polyline(line) });
            out.extend(line, st.width! / 2);
          }
        }
        // break marks: a short slanted stroke on each side of every gap
        if (breaks?.length) {
          const marks: string[] = [];
          for (let i = 0; i + 1 < stretches.length; i++) {
            const sorted = [...stretches].sort((p, q) => p[0] - q[0]);
            // on the axis' edge, and on the opposite edge too when the box is drawn
            const opposite = side === 'bottom' ? B.y0 : side === 'top' ? B.y1 : side === 'left' ? B.x1 : B.x0;
            for (const e of withBox ? [edge, opposite] : [edge])
              for (const at of [sorted[i][1], sorted[i + 1][0]]) {
                const m: [number, number][] = horizontal
                  ? [[at - 0.5, e + 0.9], [at + 0.5, e - 0.9]]
                  : [[e - 0.9, at + 0.5], [e + 0.9, at - 0.5]];
                marks.push(polyline(m));
                out.extend(m, st.width! / 2);
              }
          }
          out.item({ ...st, d: marks.join('') });
        }
        const labelGap = (dir === outward ? MAJOR : 0) + 0.8;
        const rot = horizontal ? (spec.rotate ?? 0) : 0;
        const boxes: Box[] = [];
        const written = new Map<string, number>();
        for (const t of ticks) {
          const si = toSIv(t.value);
          const at = place(si);
          const len = t.major ? MAJOR : MINOR;
          const a: [number, number] = horizontal ? [at, edge] : [edge, at];
          const b: [number, number] = horizontal ? [at, edge + dir * len] : [edge + dir * len, at];
          out.item({ ...st, d: polyline([a, b]) });
          out.extend([a, b], st.width! / 2);
          if (!t.major) continue;
          if (o.grid) {
            // across every piece the value is in (each kept interval of the other axis)
            const g = pieces
              .filter((P) => (horizontal ? at >= P.box.x0 - 1e-9 && at <= P.box.x1 + 1e-9 : at >= P.box.y0 - 1e-9 && at <= P.box.y1 + 1e-9))
              .map((P) => polyline(horizontal ? [[at, P.box.y0], [at, P.box.y1]] : [[P.box.x0, at], [P.box.x1, at]]));
            out.item({ ...st, d: g.join(''), stroke: '#BBBBBB', width: 0.25 * PT });
          }
          if (spec.labels === false) continue;
          const fmt = spec.format === undefined || spec.format === ',' ? `${spec.format ?? ''}.${decimals}f` : spec.format;
          const text = (t.label ?? formatValue(t.value, '', fmt)).replace(/[{}]/g, (c) => (t.label ? c : c + c));
          // two different values written the same (0, 0, 0 on a range of 1e-299): the axis could not be read
          if (t.label === undefined) {
            const twin = written.get(text);
            if (twin !== undefined && twin !== t.value) throw new Error(`${path}.${horizontal ? 'x' : 'y'}：刻度 ${twin} 和 ${t.value} 都写成 "${text}"，读不出数值：给这根轴换一个单位（unit），或写 format（如 '.2e'）`);
            written.set(text, t.value);
          }
          if (rot) {
            // turned about its end, which sits a little out from the tick, at the middle of the line
            const pos: [number, number] = [at, edge + outward * (labelGap + 0.35 * tickSize * PT)];
            boxes.push(drawLines(text, v, pos, lbl, out, { anchor: 'end', baseline: 'middle', rotate: outward > 0 ? -rot : rot }));
            continue;
          }
          const pos: [number, number] = horizontal ? [at, edge + outward * labelGap] : [edge + outward * labelGap, at];
          boxes.push(
            drawLines(text, v, pos, lbl, out, horizontal ? { anchor: 'middle', baseline: outward > 0 ? 'top' : 'bottom' } : { anchor: outward > 0 ? 'start' : 'end', baseline: 'middle' }),
          );
        }
        // tick numbers must stay apart: overlapping ones mean the step is too small. Turned labels are
        // parallel strips: apart when the ticks' spacing across the strips is more than a line's height
        const lineHeight = tickSize * PT * 1.15;
        const tickAt = ticks.filter((t) => t.major).map((t) => place(toSIv(t.value)));
        for (let i = 1; i < boxes.length; i++) {
          const p = boxes[i - 1];
          const q = boxes[i];
          const apart = rot
            ? Math.abs(tickAt[i] - tickAt[i - 1]) * Math.sin((rot * Math.PI) / 180) >= lineHeight
            : !(Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 0.05 && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > 0.05);
          if (!apart) throw new Error(`${path}.${which}：刻度数字互相重叠，请把 ticks 设大一些（或减小字号${rot && rot < 90 ? '，或把 rotate 加大' : ''}）`);
        }
        // group brackets under the category labels: a line over the categories' span, the name under it
        let reachGroups: number | null = null;
        if (groups.length && spec.labels !== false) {
          const from = boxes.length ? (outward > 0 ? Math.max(...boxes.map((b) => b.y1)) : Math.min(...boxes.map((b) => b.y0))) : edge + outward * labelGap;
          const y = from + outward * 1.0;
          const tick = 0.8;
          let reach = y;
          for (const g of groups) {
            const x0 = f.toPage([g.from - 0.4, f.yRange![0]])[0];
            const x1 = f.toPage([g.to + 0.4, f.yRange![0]])[0];
            const line: [number, number][] = [[x0, y - outward * tick], [x0, y], [x1, y], [x1, y - outward * tick]];
            out.item({ ...st, d: polyline(line) });
            out.extend(line, st.width! / 2);
            const b = drawText(g.text, v, [(x0 + x1) / 2, y + outward * 0.8], lbl, out, { anchor: 'middle', baseline: outward > 0 ? 'top' : 'bottom' });
            reach = outward > 0 ? Math.max(reach, b.y1) : Math.min(reach, b.y0);
          }
          reachGroups = reach;
        }
        if (title) {
          const reach = reachGroups !== null ? reachGroups : boxes.length
            ? ( horizontal
              ? ( outward > 0 ? Math.max(...boxes.map((b) => b.y1)) : Math.min(...boxes.map((b) => b.y0)))
              : outward > 0 ? Math.max(...boxes.map((b) => b.x1)) : Math.min(...boxes.map((b) => b.x0)))
            : ticks.length
              ? edge + outward * labelGap
              // no ticks and no numbers (ticks: []): the title sits just off the box, not where numbers would be
              : edge + outward * 0.5;
          const gap = 1.0 * outward;
          // the layout may ask for a larger distance from the box edge, so titles of a column (row) line up
          const at = spec.titleOffset !== undefined && Math.abs(spec.titleOffset) > Math.abs(reach + gap - edge) ? edge + outward * Math.abs(spec.titleOffset) : reach + gap;
          // lines ('\n') stacked outwards from the box: the line read first is on top (x) or on the left (y,
          // reading upwards), so on the left and top sides the last line is the nearest
          const lines = splitStyledLines(title);
          const lh = tickSize * PT * 1.2;
          const nearFirst = outward > 0;
          lines.forEach((line, k) => {
            const step = (nearFirst ? k : lines.length - 1 - k) * lh * outward;
            if (horizontal) drawText(line, v, [(B.x0 + B.x1) / 2, at + step], { ...o, size: tickSize }, out, { anchor: 'middle', baseline: outward > 0 ? 'top' : 'bottom' });
            else drawText(line, v, [at + step, (B.y0 + B.y1) / 2], { ...o, size: tickSize }, out, { anchor: 'middle', baseline: outward > 0 ? 'top' : 'bottom', rotate: -90 });
          });
          out.anchor(`${side}Title`, horizontal ? [(B.x0 + B.x1) / 2, at] : [at, (B.y0 + B.y1) / 2]);
        }
      }
      out.anchor('bottomLeft', [B.x0, B.y1]);
      out.anchor('topRight', [B.x1, B.y0]);
      out.anchor('topLeft', [B.x0, B.y0]);
      out.anchor('reach', [reachX, reachY]);
    };
  };

  // ---- objects -------------------------------------------------------------------------
  const objects: CompiledObject[] = [];
  const tables = asset.data ?? {};
  for (const [name, table] of Object.entries(tables)) {
    if (table?.type !== 'table' || typeof table.columns !== 'object') err(`data.${name}`, '数据要用 csv(...) 生成');
  }

  /** A column in SI. `delta`: its values are differences (error bars), so an absolute unit such as °C is refused. */
  /** Whether the object being compiled is drawn on a map frame (its coordinate columns must say deg or rad). */
  let onMap = false;
  const column = (path: string, table: DataTable | undefined, col: string, dims: Dims, delta = false): number[] | null => {
    if (!table) return null;
    const c = table.columns[col];
    if (c && onMap && /\.[xy]$/.test(path) && c.unit.trim() === '' && dimsEqual(dims, NONE)) {
      err(path, `"${col}" 列没有单位：地图上的经纬度列要写 'deg'（否则会被当成弧度），如 columns: { ${col}: 'deg' }`);
      return null;
    }
    if (!c) {
      err(path, `数据里没有 "${col}" 列（有：${Object.keys(table.columns).join('、')}）`);
      return null;
    }
    if (c.unit === 'text') {
      err(path, `"${col}" 是文字列（unit 'text'），只能用来分组（by），不能当数值画`);
      return null;
    }
    let u;
    try {
      u = parseUnit(c.unit, { affine: true });
    } catch (e) {
      err(path, e instanceof Error ? e.message : String(e));
      return null;
    }
    if (delta && isAffine(u as { offset?: number })) {
      err(path, `"${col}" 列是误差（温差），单位要写 K，不能写 ${c.unit}（°C 表示绝对温度）`);
      return null;
    }
    if (!dimsEqual(u.dims, dims)) {
      err(path, `"${col}" 列是 ${describeDims(u.dims)}，坐标轴需要 ${describeDims(dims)}`);
      return null;
    }
    // dB and %, rad, counts are all dimensionless: compare the kind as well (10 % on a dB axis would be 0.1 dB)
    const kind = unitKind(c.unit);
    if (LEVEL_DIMS.has(dims) && kind === 'other') {
      err(path, `"${col}" 列的单位是 ${c.unit}，坐标轴是 dB（对数电平）：两者不能直接对应。先把数据换算成 dB，或把坐标轴改成 ${c.unit}`);
      return null;
    }
    if (!LEVEL_DIMS.has(dims) && kind === 'level') {
      err(path, `"${col}" 列是 ${c.unit}（对数电平），坐标轴不是：坐标轴的 range 也写成 ${c.unit}（如 ['0 ${c.unit}', '30 ${c.unit}']）`);
      return null;
    }
    return c.values.map((x) => toSI(x, u));
  };

  const notes: string[] = [];

  // ---- vector icons ---------------------------------------------------------------
  const iconCache = new Map<string, CleanIcon | null>();
  const usedIcons: (IconCredit & { name: string })[] = [];
  const iconOf = (path: string, name: unknown, tint?: string, paint?: string): CleanIcon | null => {
    if (typeof name !== 'string' || !name) {
      err(path, '缺少图标名（icons 里的名字）');
      return null;
    }
    // a built-in line icon (builtin-icons.ts) when the diagram's icons have none of that name, in the icon's colour
    if (!asset.icons?.[name] && name in BUILTIN_ICONS) {
      const key = `builtin|${name}|${tint ?? ''}|${paint ?? ''}`;
      if (!iconCache.has(key)) iconCache.set(key, sanitizeIcon(builtinIcon(name, colour(tint) ?? '#333333', colour(paint) ?? 'none')!));
      return iconCache.get(key)!;
    }
    if (tint !== undefined) err(path.replace(/\.icon$/, '.stroke'), `stroke（线条颜色）只用于内置图标（${name} 是 icons 里自己的图标，颜色在它的 SVG 里）`);
    if (paint !== undefined) err(path.replace(/\.icon$/, '.fill'), `fill（填充色）只用于内置图标（${name} 是 icons 里自己的图标，颜色在它的 SVG 里）`);
    if (iconCache.has(name)) return iconCache.get(name)!;
    const spec = asset.icons?.[name];
    let r: CleanIcon | null = null;
    if (!spec || spec.type !== 'icon')
      err(path, `没有名为 ${name} 的图标（icons 里有：${Object.keys(asset.icons ?? {}).join('、') || '无'}；内置图标：${Object.keys(BUILTIN_ICONS).join('、')}）`);
    else if (!LICENCES[spec.license]) err(`icons.${name}.license`, `许可证写 ${Object.keys(LICENCES).map((k) => `'${k}'`).join('、')} 之一（看图标来源页上写的）`);
    else if (LICENCES[spec.license].credit && !spec.author) err(`icons.${name}.author`, `${spec.license} 要求署名：写上作者（author）`);
    else
      try {
        r = sanitizeIcon(spec.svg);
        if (spec.crop !== undefined) {
          const c = spec.crop;
          const [vx, vy, vw, vh] = r.viewBox;
          // crops are printed to 4 decimals: one that ends a rounding past the viewBox is held to it
          const tol = Math.max(1e-9 * Math.max(vw, vh), 1.5e-4);
          if (!Array.isArray(c) || c.length !== 4 || !c.every((x) => typeof x === 'number' && Number.isFinite(x)) || !(c[2] > 0 && c[3] > 0))
            throw new IconError('crop 写 [x, y, 宽, 高]（图标自己的单位）');
          if (c[0] < vx - tol || c[1] < vy - tol || c[0] + c[2] > vx + vw + tol || c[1] + c[3] > vy + vh + tol)
            throw new IconError(`crop ${c.join(' ')} 超出了图标的 viewBox ${r.viewBox.join(' ')}`);
          const cx0 = Math.max(c[0], vx);
          const cy0 = Math.max(c[1], vy);
          r = { ...r, view: [cx0, cy0, Math.min(c[0] + c[2], vx + vw) - cx0, Math.min(c[1] + c[3], vy + vh) - cy0] };
        }
        usedIcons.push({ name, title: spec.title ?? name, license: spec.license, author: spec.author, authorUrl: spec.authorUrl });
      } catch (e) {
        err(`icons.${name}`, e instanceof IconError ? e.message : `图标读不出来：${e instanceof Error ? e.message : e}`);
      }
    iconCache.set(name, r);
    return r;
  };
  // {icons:credit} in any text: the credit line of every icon the figure draws (filled once all compiled)
  const iconCredit = () => creditLine(usedIcons).replace(/[{}]/g, (ch) => ch + ch);

  // ---- raster images -------------------------------------------------------------
  type Img = { d: DecodedImage; ps: [number, number] | null };
  const imageCache = new Map<string, Img | null>();
  const imageOf = (path: string, name: string | undefined): Img | null => {
    if (name === undefined) {
      err(path, '缺少图像名（images 里的名字）');
      return null;
    }
    if (imageCache.has(name)) return imageCache.get(name)!;
    const spec = asset.images?.[name];
    let r: Img | null = null;
    if (!spec || spec.type !== 'image') err(path, `没有名为 ${name} 的图像（images 里有：${Object.keys(asset.images ?? {}).join('、') || '无'}）`);
    else {
      try {
        const d = decodeImage(spec.src, spec.page ?? 0);
        let ps: [number, number] | null = null;
        if (spec.pixelSize !== undefined) {
          const [px, py] = Array.isArray(spec.pixelSize) ? spec.pixelSize : [spec.pixelSize, spec.pixelSize];
          const q = (e: Expr, k: string) => {
            const v = scalar(`images.${name}.pixelSize${k}`, e, LENGTH);
            return v ? v({}) : NaN;
          };
          ps = [q(px, Array.isArray(spec.pixelSize) ? '[0]' : ''), q(py, Array.isArray(spec.pixelSize) ? '[1]' : '')];
          if (!(ps[0] > 0 && ps[1] > 0)) {
            err(`images.${name}.pixelSize`, 'pixelSize 应是正的长度，例如 \'0.325 um\'');
            ps = null;
          }
          // the calibration stored in the file (ImageJ) must agree with the one written here
          const fp = d.filePixelSize;
          if (ps && fp && (Math.abs(fp.x - ps[0]) > 1e-6 * ps[0] || Math.abs(fp.y - ps[1]) > 1e-6 * ps[1])) {
            const um = (m: number) => `${Number((m * 1e6).toPrecision(8))} µm`;
            err(`images.${name}.pixelSize`, `文件里记录的像素尺寸是 ${um(fp.x)}${fp.x !== fp.y ? ` × ${um(fp.y)}` : ''}，与这里写的 ${um(ps[0])} 不一致`);
          }
        }
        r = { d, ps };
      } catch (e) {
        err(`images.${name}`, e instanceof Error ? e.message : String(e));
      }
    }
    imageCache.set(name, r);
    return r;
  };
  /** An image frame: plot frame, linear, no breaks, y running down; its ranges in image pixels. */
  const imageWindow = (path: string, f: Frame, img: Img) => {
    if (!f.box || !f.xRange || !f.yRange) {
      err(`${path}.frame`, '图像要放在数据坐标系里：frame: imageFrame(图像, { at, width })，或 frame({ box, x: { range }, y: { range, reverse: true } })');
      return null;
    }
    if (f.xLog || f.yLog || f.pieces) {
      err(`${path}.frame`, '图像的坐标系不能是对数轴或断轴');
      return null;
    }
    if (!f.yReverse) {
      err(`${path}.frame`, '图像坐标系的 y 要向下（像图像的行）：y: { range, reverse: true }（imageFrame 会自动设置）');
      return null;
    }
    if (f.xReverse) {
      err(`${path}.frame`, '图像坐标系的 x 不能 reverse（图像的列从左到右）');
      return null;
    }
    const want = img.ps ? LENGTH : NONE;
    if (!dimsEqual(f.x.dims, want) || !dimsEqual(f.y.dims, want)) {
      err(`${path}.frame`, img.ps ? '图像有 pixelSize，坐标系的范围要写成长度（例如 \'0 um\'）' : '图像没有 pixelSize，坐标系的范围是像素数（不带单位）');
      return null;
    }
    const [sx, sy] = img.ps ?? [1, 1];
    const px = [f.xRange[0] / sx, f.xRange[1] / sx];
    const py = [f.yRange[0] / sy, f.yRange[1] / sy];
    const W = img.d.width;
    const H = img.d.height;
    const tol = 1e-6;
    if (px[0] < -tol || py[0] < -tol || px[1] > W + tol || py[1] > H + tol) {
      const ext = img.ps ? `，即 ${Number(((W * sx) / 1e-6).toPrecision(8))} × ${Number(((H * sy) / 1e-6).toPrecision(8))} µm` : '';
      err(`${path}.frame`, `坐标系的范围超出了图像：图像是 ${W} × ${H} 像素${ext}`);
      return null;
    }
    // page mm per pixel must be the same both ways, or the image is stretched
    const B = f.box;
    const mx = (B.x1 - B.x0) / (px[1] - px[0]);
    const my = (B.y1 - B.y0) / (py[1] - py[0]);
    if (Math.abs(mx - my) > 1e-6 * mx) {
      err(
        `${path}.frame`,
        `图像会被拉伸：横向每像素 ${mx.toPrecision(6)} mm，纵向 ${my.toPrecision(6)} mm。宽 ${n(B.x1 - B.x0)} mm 时高应为 ${n((py[1] - py[0]) * mx)} mm（imageFrame 会按比例算）`,
      );
      return null;
    }
    // ranges divided by the pixel size carry rounding (9.5 µm / 0.5 µm = 19.000000000000004): to 1e-9 pixel
    const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, Math.round(v * 1e9) / 1e9));
    const view: [number, number, number, number] = [clamp(px[0], W), clamp(py[0], H), clamp(px[1], W) - clamp(px[0], W), clamp(py[1], H) - clamp(py[0], H)];
    const x0 = Math.floor(view[0] + 1e-9);
    const y0 = Math.floor(view[1] + 1e-9);
    const x1 = Math.ceil(view[0] + view[2] - 1e-9);
    const y1 = Math.ceil(view[1] + view[3] - 1e-9);
    return { view, at: [x0, y0, x1 - x0, y1 - y0] as [number, number, number, number], box: [B.x0, B.y0, B.x1 - B.x0, B.y1 - B.y0] as [number, number, number, number], ppi: 25.4 / mx };
  };

  type Draw = CompiledObject['draw'];
  /** A gradient fill or stroke, checked; its ends resolved at draw time. */
  interface Grad {
    key: 'fill' | 'stroke';
    stops: ResolvedStop[];
    radial?: boolean;
    ends: (v: Values, an: Record<string, [number, number]>, drawn: { anchors: Record<string, [number, number]>; points: [number, number][]; }) => [[number, number], [number, number]];
  }
  const gradientOf = (path: string, o: DiagramObject, f: Frame, deps: string[]): Grad | null => {
    const fill = (o as { fill?: unknown }).fill;
    const stroke = (o as { stroke?: unknown }).stroke;
    const key = isGradientFill(fill) ? 'fill' : isGradientFill(stroke) ? 'stroke' : null;
    if (!key) return null;
    const refused = gradientRefused(o.type, key);
    if (refused) {
      err(`${path}.${key}`, refused);
      return null;
    }
    const spec = (o as unknown as Record<string, unknown>)[key];
    const c = checkGradientFill(spec, `${path}.${key}`, PALETTE);
    c.errors.forEach(([p, m]) => err(p, m));
    if (c.errors.length || !c.stops) return null;
    const g = spec as { from?: Point; to?: Point };
    if (c.space === 'page') return { key, stops: c.stops, radial: c.radial, ends: () => [c.from as [number, number], c.to as [number, number]] };
    if (c.space === 'frame') {
      const a = point(`${path}.${key}.from`, g.from as Point, f, deps);
      const b = point(`${path}.${key}.to`, g.to as Point, f, deps);
      if (!a || !b) return null;
      return { key, stops: c.stops, radial: c.radial, ends: (v, an) => [a(v, an), b(v, an)] };
    }
    // 'object': fractions of the object's own box (a line: start → end; others: the box around what it draws)
    const fr = c.from ?? [0, 0.5];
    const to = c.to ?? [1, 0.5];
    return {
      key,
      stops: c.stops,
      radial: c.radial,
      ends: (_v, _an, drawn) => {
        const box = drawn.anchors.start && drawn.anchors.end ? boxOfLine(drawn.anchors.start, drawn.anchors.end, 0) : boxOfPoints(drawn.points);
        return [objectPoint(box, fr), objectPoint(box, to)];
      },
    };
  };
  const paintGradient = (id: string, draw: Draw, g: Grad): Draw => (v, an, out) => {
    const items: Omit<Item, 'id'>[] = [];
    const drawn = { anchors: {} as Record<string, [number, number]>, points: [] as [number, number][] };
    const local: Out = {
      ...out,
      item: (i) => items.push(i),
      anchor: (name, p) => {
        drawn.anchors[name] = p;
        out.anchor(name, p);
      },
      extend: (pts, pad) => {
        pts.forEach((p) => drawn.points.push([p[0], p[1]]));
        out.extend(pts, pad);
      },
    };
    draw(v, an, local);
    const [from, to] = g.ends(v, an, drawn);
    for (const it of items) {
      // the stand-in colour marks what the gradient paints (an arrow head is filled with the stroke's colour)
      const hit = (c: string | undefined) => !!c && c.toLowerCase() === GRADIENT_STANDIN;
      if (hit(it.fill) || hit(it.stroke)) {
        const { gradient, url } = gradientPaint(id, g.stops, from, to, it.transform, g.radial);
        out.item({ ...it, ...(hit(it.fill) ? { fill: url } : {}), ...(hit(it.stroke) ? { stroke: url } : {}), gradient });
      } else out.item(it);
    }
  };
  // (the switch keeps the indentation it had inside the object loop)
  const compileShape = (path: string, o: Shape, f: Frame, deps: string[], st: Partial<Item>): Draw | null => {
    let draw: Draw | null = null;
    switch (o.type) {
      case 'line': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        if (a && b)
          draw = (v, an, out) => {
            let p = a(v, an);
            let q = b(v, an);
            if (f.box) {
              const B = f.box;
              const inside = (r: [number, number]) => r[0] >= B.x0 - 1e-9 && r[0] <= B.x1 + 1e-9 && r[1] >= B.y0 - 1e-9 && r[1] <= B.y1 + 1e-9;
              if (o.clip === true) {
                if (o.arrow) throw new Error(`${path}：clip 和 arrow 不能一起用（箭头可能被裁掉）`);
                const cut = clipPieces([[p, q]], B);
                if (!cut.length) throw new Error(`${path}：整条线都在坐标框外`);
                [p, q] = [cut[0][0], cut[0][cut[0].length - 1]];
              } else if (!inside(p) || !inside(q))
                throw new Error(`${path}：线的${!inside(p) ? '起点' : '终点'}在坐标框外（超出坐标范围），请改端点；要画一条横穿面板、裁到框内的参考线，写 clip: true`);
            }
            drawLine(p, q, o.arrow, st, out);
            out.path([p, q]);
            out.anchor('start', p);
            out.anchor('end', q);
            out.anchor('mid', [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          };
        break;
      }
      case 'brace': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const SIDES = ['left', 'right', 'above', 'below'];
        if (!SIDES.includes(o.side)) err(`${path}.side`, `side 写 ${SIDES.join('、')} 之一（竖直的用 left/right，水平的用 above/below）`);
        if (o.shape !== undefined && o.shape !== 'brace' && o.shape !== 'bracket') err(`${path}.shape`, "shape 写 'brace'（花括号）或 'bracket'（方括号）");
        const depth = o.depth ?? 1.6;
        const gap = o.gap ?? 0.8;
        if (!(depth > 0)) err(`${path}.depth`, 'depth 是括号的深度（mm），要大于 0');
        if (!(gap >= 0)) err(`${path}.gap`, 'gap 是括号和文字的距离（mm），不小于 0');
        const text = o.text === undefined ? null : textOf(`${path}.text`, o.text);
        if (a && b && SIDES.includes(o.side))
          draw = (v, an, out) => {
            const p = a(v, an);
            const q = b(v, an);
            const vertical = o.side === 'left' || o.side === 'right';
            if (vertical ? Math.abs(p[0] - q[0]) > 1e-6 : Math.abs(p[1] - q[1]) > 1e-6)
              throw new Error(`${path}：side 是 ${o.side}，from 和 to 要在一条${vertical ? '竖' : '横'}线上（${vertical ? 'x' : 'y'} 相同）`);
            // local coordinates: u along the stretch (from the smaller page coordinate), n outwards
            const lo = vertical ? Math.min(p[1], q[1]) : Math.min(p[0], q[0]);
            const L = vertical ? Math.abs(p[1] - q[1]) : Math.abs(p[0] - q[0]);
            if (!(L > 0)) throw new Error(`${path}：from 和 to 是同一点`);
            const out_ = o.side === 'left' || o.side === 'above' ? -1 : 1;
            const base = vertical ? p[0] : p[1];
            const at = (u: number, nn: number): [number, number] => (vertical ? [base + out_ * nn, lo + u] : [lo + u, base + out_ * nn]);
            const P = (u: number, nn: number) => at(u, nn).map(n).join(' ');
            const h = depth / 2;
            const r = Math.min(h, L / 4);
            const d =
              o.shape === 'bracket'
                ? `M${P(0, 0)}L${P(0, depth)}L${P(L, depth)}L${P(L, 0)}`
                : `M${P(0, 0)}Q${P(0, h)} ${P(r, h)}L${P(L / 2 - r, h)}Q${P(L / 2, h)} ${P(L / 2, depth)}Q${P(L / 2, h)} ${P(L / 2 + r, h)}L${P(L - r, h)}Q${P(L, h)} ${P(L, 0)}`;
            out.item({ ...st, d, fill: 'none' });
            out.extend([at(0, 0), at(L, depth)], st.width! / 2);
            out.anchor('tip', at(L / 2, depth));
            out.anchor('start', at(0, 0));
            out.anchor('end', at(L, 0));
            if (text !== null) {
              const t = at(L / 2, depth + gap);
              if (vertical && o.upright) drawLines(text, v, t, o, out, { anchor: o.side === 'left' ? 'end' : 'start', baseline: 'middle' });
              else if (vertical) drawLines(text, v, t, o, out, { anchor: 'middle', baseline: 'bottom', rotate: o.side === 'left' ? -90 : 90 });
              else drawLines(text, v, t, o, out, { anchor: 'middle', baseline: o.side === 'above' ? 'bottom' : 'top' });
            }
          };
        break;
      }
      case 'polyline': {
        const pts = (o.points ?? []).map((p, i) => point(`${path}.points[${i}]`, p, f, deps));
        if (pts.length < 2) err(`${path}.points`, '至少要两个点');
        if (o.arrow !== undefined && (o.closed || !['start', 'end', 'both'].includes(o.arrow))) err(`${path}.arrow`, o.closed ? '封闭的折线不能加箭头' : "arrow 写 'start'、'end' 或 'both'");
        if (pts.every(Boolean))
          draw = (v, an, out) => {
            const ps = pts.map((p) => p!(v, an));
            if (o.arrow !== undefined && !o.closed) strokeRoute(ps, o.arrow === 'start' || o.arrow === 'both', o.arrow === 'end' || o.arrow === 'both', st.width!, out, st);
            else out.item({ ...st, d: polyline(ps, o.closed) });
            out.path(o.closed ? [...ps, ps[0]] : ps);
            out.extend(ps, st.width! / 2);
            ps.forEach((p, i) => out.anchor(`p${i}`, p));
            out.anchor('start', ps[0]);
            out.anchor('end', ps[ps.length - 1]);
          };
        break;
      }
      case 'rect': {
        const c = point(`${path}.center`, o.center, f, deps);
        const w = scalar(`${path}.size[0]`, o.size?.[0], f.x.dims);
        const h = scalar(`${path}.size[1]`, o.size?.[1], f.y.dims);
        // a bare number would be radians here (label's and ellipse's rotate are degrees): ask for the unit
        if (typeof o.rotate === 'number' && o.rotate !== 0) err(`${path}.rotate`, `${o.rotate} 没有单位：矩形的 rotate 要写成 '${o.rotate} deg'（不带单位会被当成弧度）`);
        const rot = angle(`${path}.rotate`, o.rotate, 0);
        const rad = o.radius === undefined ? () => 0 : pageLength(`${path}.radius`, o.radius, f);
        if (o.rotate !== undefined) isotropic(`${path}.rotate`, f, '旋转');
        if (c && w && h && rot && rad)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const W = w(v) * f.x.factor;
            const H = h(v) * f.y.factor;
            const deg = o.rotate === undefined ? 0 : f.angleToPage(rot(v));
            const r = Math.min(rad(v), W / 2, H / 2);
            const d =
              r > 0
                ? `M${n(-W / 2 + r)} ${n(-H / 2)}H${n(W / 2 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(W / 2)} ${n(-H / 2 + r)}V${n(H / 2 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(W / 2 - r)} ${n(H / 2)}H${n(-W / 2 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(-W / 2)} ${n(H / 2 - r)}V${n(-H / 2 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(-W / 2 + r)} ${n(-H / 2)}Z`
                : `M${n(-W / 2)} ${n(-H / 2)}H${n(W / 2)}V${n(H / 2)}H${n(-W / 2)}Z`;
            out.item({ ...st, d, transform: `translate(${n(cx)} ${n(cy)})${deg ? ` rotate(${n(deg)})` : ''}` });
            const t = (deg * Math.PI) / 180;
            const at = (dx: number, dy: number): [number, number] => [cx + dx * Math.cos(t) - dy * Math.sin(t), cy + dx * Math.sin(t) + dy * Math.cos(t)];
            const corners = [at(-W / 2, -H / 2), at(W / 2, -H / 2), at(W / 2, H / 2), at(-W / 2, H / 2)];
            out.extend(corners, st.width! / 2);
            out.path([...corners, corners[0]]);
            out.anchor('center', [cx, cy]);
            out.anchor('left', at(-W / 2, 0));
            out.anchor('right', at(W / 2, 0));
            out.anchor('top', at(0, -H / 2));
            out.anchor('bottom', at(0, H / 2));
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'circle': {
        const c = point(`${path}.center`, o.center, f, deps);
        // a radius in mm is a page length (a dot in a plot whose axes have different scales)
        const r = isMm(o.r) ? mmLength(`${path}.r`, o.r) : pageLength(`${path}.r`, o.r, f);
        if (!isMm(o.r)) isotropic(path, f, '圆（半径写成 mm 就不需要）');
        if (c && r)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const R = r(v);
            out.item({ ...st, d: `M${n(cx - R)} ${n(cy)}A${n(R)} ${n(R)} 0 1 0 ${n(cx + R)} ${n(cy)}A${n(R)} ${n(R)} 0 1 0 ${n(cx - R)} ${n(cy)}Z` });
            out.extend([[cx - R, cy - R], [cx + R, cy + R]], st.width! / 2);
            out.path(arcPoints(cx, cy, R, 0, 2 * Math.PI, 1));
            out.anchor('center', [cx, cy]);
            out.anchor('left', [cx - R, cy]);
            out.anchor('right', [cx + R, cy]);
            out.anchor('top', [cx, cy - R]);
            out.anchor('bottom', [cx, cy + R]);
          };
        break;
      }
      case 'expand': {
        // two lines from a box's corners to a detail panel's (a part shown enlarged elsewhere)
        const names = ([['from', o.from], ['to', o.to]] as const).map(([k, e]) => {
          if (typeof e !== 'string' || e.includes('.')) {
            err(`${path}.${k}`, `${k} 写对象名或坐标系名（被放大的框、详图面板）`);
            return null;
          }
          if (asset.objects[e] === undefined && !frames.get(e)?.box) {
            err(`${path}.${k}`, `没有叫 ${e} 的对象或坐标系`);
            return null;
          }
          if (asset.objects[e] !== undefined) deps.push(e);
          return e;
        });
        const eFill = o.fill === undefined ? null : colour(o.fill);
        const est: Partial<Item> = { ...st, stroke: o.stroke === undefined ? '#8C8C8C' : st.stroke, fill: 'none', ...(o.dash === undefined ? { dash: '1.2 0.9' } : {}) };
        const outline = o.outline ?? false;
        if (names[0] && names[1])
          draw = (v, an, out) => {
            const boxOf = (e: string): Box => {
              const b = liveScene?.boxes[e] ?? (frames.get(e)?.box as Box | undefined);
              if (!b) throw new Error(`${path}：${e} 还没画出来`);
              return b;
            };
            const A = boxOf(names[0]!);
            const B = boxOf(names[1]!);
            // the two lines are the outer tangents of the boxes: the edges of the convex hull of their eight corners
            // that run from a corner of one box to a corner of the other. They never cross either box, wherever the
            // detail panel sits (beside, below, diagonally off).
            // a circle or ellipse: its outline (the lines are then tangent to it), else the box's corners
            const round = (e: string) => ['circle', 'ellipse'].includes((asset.objects[e] as DiagramObject | undefined)?.type ?? '') && livePaths[e]?.length ? livePaths[e].flat() : null;
            const cs = (b: Box, k: 0 | 1) =>
              (round(names[k]!) ?? ([[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]] as [number, number][])).map((p) => ({ p: [p[0], p[1]] as [number, number], k }));
            const all = [...cs(A, 0), ...cs(B, 1)];
            const H = convexHull(all.map((c) => c.p));
            const owner = (p: [number, number]) => all.find((c) => c.p[0] === p[0] && c.p[1] === p[1])!.k;
            const bridges: [[number, number], [number, number]][] = [];
            H.forEach((p, k) => {
              const q = H[(k + 1) % H.length];
              if (owner(p) !== owner(q)) bridges.push(owner(p) === 0 ? [p, q] : [q, p]);
            });
            if (bridges.length !== 2) throw new Error(`${path}：${names[0]} 和 ${names[1]} 互相包含或重叠，引不出两条放大线；把详图面板放到旁边`);
            const dx = (B.x0 + B.x1) / 2 - (A.x0 + A.x1) / 2;
            const dy = (B.y0 + B.y1) / 2 - (A.y0 + A.y1) / 2;
            // the two edges that face each other, corner to corner
            const sideways = B.x0 >= A.x1 || B.x1 <= A.x0 ? !(B.y0 >= A.y1 || B.y1 <= A.y0) || Math.abs(dx) >= Math.abs(dy) : false;
            const facing: [[number, number], [number, number]][] = sideways
              ? dx > 0
                ? [[[A.x1, A.y0], [B.x0, B.y0]], [[A.x1, A.y1], [B.x0, B.y1]]]
                : [[[A.x0, A.y0], [B.x1, B.y0]], [[A.x0, A.y1], [B.x1, B.y1]]]
              : dy > 0
                ? [[[A.x0, A.y1], [B.x0, B.y0]], [[A.x1, A.y1], [B.x1, B.y0]]]
                : [[[A.x0, A.y0], [B.x0, B.y1]], [[A.x1, A.y0], [B.x1, B.y1]]];
            // the corners that face each other when those lines stay outside both boxes; else the outer tangents
            const inside = (b: Box) => ({ x0: b.x0 + 1e-6, y0: b.y0 + 1e-6, x1: b.x1 - 1e-6, y1: b.y1 - 1e-6 });
            const crosses = facing.some(([p, q]) => [A, B].some((b) => segmentHitsBox([p[0], p[1], q[0], q[1]], inside(b))));
            const pairs = crosses || round(names[0]!) || round(names[1]!) ? bridges : facing;
            if (eFill) out.item({ d: `${polyline([pairs[0][0], pairs[0][1], pairs[1][1], pairs[1][0]])}Z`, fill: eFill, stroke: 'none' });
            for (const [p, q] of pairs) out.item({ ...est, d: polyline([p, q]) });
            if (outline) out.item({ ...est, d: `M${n(A.x0)} ${n(A.y0)}H${n(A.x1)}V${n(A.y1)}H${n(A.x0)}Z` });
            out.extend(pairs.flat(), (st.width ?? 0) / 2);
          };
        break;
      }
      case 'panel': {
        // a background with a title bar: the frame of one stage or module, its contents drawn after it
        const at = point(`${path}.at`, o.at, f, deps);
        // width and height as a node's: `size` is the title's text size, in pt
        const sz = [o.width, o.height];
        if (!sz.every((x) => typeof x === 'number' && x > 0)) err(path, 'width 和 height 写面板的宽和高（mm，大于 0）');
        const PORIGINS = ['center', 'left', 'right', 'top', 'bottom', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
        const porigin = o.origin ?? 'topLeft';
        if (!PORIGINS.includes(porigin)) err(`${path}.origin`, `origin 写 ${PORIGINS.join('、')} 之一`);
        const title = o.title === undefined ? null : textOf(`${path}.title`, o.title);
        const bodyFill = colour(o.fill ?? '#F5F7FA');
        const barFill = o.headerFill === undefined ? null : colour(o.headerFill);
        const pRadius = o.radius ?? 1.5;
        const pPad = o.padding ?? 2;
        const pst: Partial<Item> = { ...st, stroke: o.stroke === undefined ? 'none' : st.stroke, fill: bodyFill ?? 'none' };
        if (at && sz.every((x) => typeof x === 'number' && x > 0) && (o.title === undefined || title !== null))
          draw = (v, an, out) => {
            const [w, h] = sz as [number, number];
            const [ax, ay] = at(v, an);
            const x0 = /Left$|^left$/.test(porigin) ? ax : /Right$|^right$/.test(porigin) ? ax - w : ax - w / 2;
            const y0 = /^top/.test(porigin) ? ay : /^bottom/.test(porigin) ? ay - h : ay - h / 2;
            const [x1, y1] = [x0 + w, y0 + h];
            out.item({ ...pst, d: roundRectPath(x0, y0, x1, y1, pRadius) });
            let bodyTop = y0 + pPad;
            if (title) {
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              const tb = drawLines(title, v, [0, 0], o, quiet, { anchor: 'start', baseline: 'top' });
              const barH = tb.y1 - tb.y0 + 1.6;
              if (barFill) {
                // the bar: the panel's top, its upper corners rounded
                const r = Math.min(pRadius, barH / 2, w / 2);
                out.item({ d: `M${n(x0)} ${n(y0 + barH)}V${n(y0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + r)} ${n(y0)}H${n(x1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1)} ${n(y0 + r)}V${n(y0 + barH)}Z`, fill: barFill, stroke: 'none' });
              }
              const ta = o.titleAt ?? 'left';
              drawLines(title, v, [ta === 'center' ? (x0 + x1) / 2 : x0 + pPad, y0 + 0.8 - tb.y0], o, out, { anchor: ta === 'center' ? 'middle' : 'start', baseline: 'top' });
              bodyTop = y0 + barH + pPad;
            }
            const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
            out.extend(corners, pst.stroke === 'none' ? 0 : (st.width ?? 0) / 2);
            out.path([...corners, corners[0]]);
            const set = (k: string, p: [number, number]) => out.anchor(k, p);
            set('center', [(x0 + x1) / 2, (y0 + y1) / 2]);
            set('left', [x0, (y0 + y1) / 2]);
            set('right', [x1, (y0 + y1) / 2]);
            set('top', [(x0 + x1) / 2, y0]);
            set('bottom', [(x0 + x1) / 2, y1]);
            set('topLeft', corners[0]);
            set('topRight', corners[1]);
            set('bottomRight', corners[2]);
            set('bottomLeft', corners[3]);
            // the area for contents: below the title bar, `padding` inside the edges
            set('bodyTopLeft', [x0 + pPad, bodyTop]);
            set('bodyTop', [(x0 + x1) / 2, bodyTop]);
            set('bodyTopRight', [x1 - pPad, bodyTop]);
            set('bodyCenter', [(x0 + x1) / 2, (bodyTop + y1 - pPad) / 2]);
            set('bodyLeft', [x0 + pPad, (bodyTop + y1 - pPad) / 2]);
            set('bodyRight', [x1 - pPad, (bodyTop + y1 - pPad) / 2]);
            set('bodyBottom', [(x0 + x1) / 2, y1 - pPad]);
          };
        break;
      }
      case 'key': {
        // a legend for a schematic: a swatch and a name per entry (no plotted series behind it)
        const at = point(`${path}.at`, o.at, f, deps);
        const entries = Array.isArray(o.entries) ? o.entries : [];
        if (!entries.length) err(`${path}.entries`, "写至少一项：{ swatch: 'box' | 'round' | 'circle' | 'line' | 'dash' | 'arrow' | 'marker', fill, stroke, dash, text }");
        const SW = ['box', 'round', 'circle', 'line', 'dash', 'arrow', 'marker'];
        const kTexts = entries.map((e, k) => {
          if (!SW.includes(e?.swatch ?? 'box')) err(`${path}.entries[${k}].swatch`, `swatch 写 ${SW.join('、')} 之一`);
          for (const c of ['fill', 'stroke'] as const) if (e?.[c] !== undefined && !isColour(e[c])) err(`${path}.entries[${k}].${c}`, `"${e[c]}" 不是颜色`);
          if (e?.dash !== undefined && !(e.dash === true || e.dash === false || (typeof e.dash === 'string' && /^\s*[\d.]+(\s+[\d.]+)*\s*$/.test(e.dash))))
            err(`${path}.entries[${k}].dash`, "dash 写 true（默认虚线）或 '1.2 0.9' 这样的线段与间隔（mm）");
          return textOf(`${path}.entries[${k}].text`, e?.text);
        });
        const kdir = o.dir ?? 'column';
        const kgap = o.gap ?? (kdir === 'row' ? 4 : 1.2);
        const kcols = o.columns ?? 1;
        if (!(Number.isInteger(kcols) && kcols >= 1)) err(`${path}.columns`, 'columns 写正整数（分成几栏）');
        if (o.columns !== undefined && kdir === 'row') err(`${path}.columns`, "columns 只和 dir: 'column'（默认）一起用：一行写不下就分栏");
        const colGap = o.columnGap ?? 4;
        if (at && entries.length && kTexts.every((t) => t !== null))
          draw = (v, an, out) => {
            const [ax, ay] = at(v, an);
            const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
            const sw = 3.2;
            const sh = 2;
            const boxes = entries.map((_, k) => drawLines(kTexts[k]!, v, [0, 0], o, quiet, { anchor: 'start', baseline: 'middle' }));
            const rowH = (k: number) => Math.max(sh, boxes[k].y1 - boxes[k].y0);
            // columns filled top to bottom, as many rows each as the first; rows line up across the columns
            const per = Math.ceil(entries.length / kcols);
            const rowHeights = Array.from({ length: per }, (_, r) => Math.max(...entries.map((_, k) => (k % per === r ? rowH(k) : 0))));
            const colWidth = (c: number) => Math.max(...entries.map((e, k) => (Math.floor(k / per) === c ? sw + 1.2 + (boxes[k].x1 - boxes[k].x0) : 0)));
            const all: [number, number][] = [];
            let rowX = ax;
            entries.forEach((e, k) => {
              const tb = boxes[k];
              let x: number;
              let y: number;
              let h: number;
              if (kdir === 'row') {
                x = rowX;
                y = ay;
                h = Math.max(...entries.map((_, j) => rowH(j)));
              } else {
                const c = Math.floor(k / per);
                const r = k % per;
                x = ax + Array.from({ length: c }, (_, j) => colWidth(j) + colGap).reduce((a0, b0) => a0 + b0, 0);
                y = ay + rowHeights.slice(0, r).reduce((a0, b0) => a0 + b0 + kgap, 0);
                h = rowHeights[r];
              }
              const cy = y + h / 2;
              const kind = e.swatch ?? 'box';
              const lineLike = ['line', 'dash', 'arrow'].includes(kind);
              const fc = colour(e.fill) ?? (lineLike ? '#595959' : '#D9D9D9');
              // a dashed edge needs an edge: gray unless a stroke is written
              const sc = e.stroke !== undefined ? colour(e.stroke)! : lineLike ? fc : e.dash ? '#595959' : 'none';
              const dashOf = e.dash === true ? '1.2 0.9' : typeof e.dash === 'string' ? e.dash : undefined;
              if (kind === 'box' || kind === 'round')
                out.item({ d: roundRectPath(x, cy - sh / 2, x + sw, cy + sh / 2, kind === 'round' ? 0.6 : 0), fill: fc, stroke: sc, width: 0.5 * PT, ...(dashOf ? { dash: dashOf } : {}) });
              else if (kind === 'circle' || kind === 'marker') out.item({ d: markerPath(kind === 'marker' ? ((e.marker as Marker) ?? 'circle') : 'circle', x + sw / 2, cy, 1, n), fill: fc, stroke: sc, width: 0.5 * PT, ...(dashOf ? { dash: dashOf } : {}) });
              else if (kind === 'arrow') strokeRoute([[x, cy], [x + sw, cy]], false, true, 0.5 * PT * 1.2, out, { stroke: sc, width: 0.5 * PT * 1.2, fill: 'none', ...(dashOf ? { dash: dashOf } : {}) });
              else out.item({ d: polyline([[x, cy], [x + sw, cy]]), stroke: sc, width: 0.75 * PT, fill: 'none', ...(kind === 'dash' || dashOf ? { dash: dashOf ?? '1 0.7' } : {}) });
              // every name starts at one x: a column reads as a list
              const tx = x + sw + 1.2;
              drawLines(kTexts[k]!, v, [tx, cy], o, out, { anchor: 'start', baseline: 'middle' });
              all.push([x, y], [tx + tb.x1 - tb.x0, y + h]);
              if (kdir === 'row') rowX = tx + (tb.x1 - tb.x0) + kgap;
            });
            out.extend(all, 0);
          };
        break;
      }
      case 'scatter': {
        // markers at points of a frame: an illustrative cloud (an embedding, clusters), not data
        const pts = Array.isArray(o.points) ? o.points.map((p, k) => point(`${path}.points[${k}]`, p as Point, f, deps)) : [];
        if (!pts.length) err(`${path}.points`, '写点的列表 [[x, y], …]（示意；真实数据用 points 读数据表）');
        const mk = (o.marker ?? 'circle') as Marker;
        const R = o.size ?? 0.6;
        const scFill = colour(o.fill) ?? PALETTE.blue;
        if (pts.length && pts.every(Boolean))
          draw = (v, an, out) => {
            const ps = pts.map((p) => p!(v, an));
            for (const [x, y] of ps) out.item({ d: markerPath(mk, x, y, R, n), fill: scFill, stroke: o.stroke === undefined ? 'none' : st.stroke, width: st.width });
            out.extend(ps, R);
            const xs = ps.map((p) => p[0]);
            const ys = ps.map((p) => p[1]);
            const [x0, x1, y0, y1] = [Math.min(...xs) - R, Math.max(...xs) + R, Math.min(...ys) - R, Math.max(...ys) + R];
            out.anchor('center', [(x0 + x1) / 2, (y0 + y1) / 2]);
            out.anchor('left', [x0, (y0 + y1) / 2]);
            out.anchor('right', [x1, (y0 + y1) / 2]);
            out.anchor('top', [(x0 + x1) / 2, y0]);
            out.anchor('bottom', [(x0 + x1) / 2, y1]);
            out.anchor('topLeft', [x0, y0]);
            out.anchor('bottomRight', [x1, y1]);
            ps.forEach((p, k) => out.anchor(`p${k}`, p));
          };
        break;
      }
      case 'graph':
      case 'molecule': {
        // nodes (atoms) at points, joined by edges (bonds) cut at their circles
        const isMol = o.type === 'molecule';
        const spec = (isMol ? o.atoms : o.nodes) ?? {};
        const gNames = Object.keys(spec);
        if (!gNames.length) err(`${path}.${isMol ? 'atoms' : 'nodes'}`, isMol ? "写原子：{ C1: { at: [x, y], el: 'C' }, … }" : '写结点：{ a: [x, y], … }');
        const gPts: Record<string, Pt | null> = {};
        const els: Record<string, string> = {};
        for (const k of gNames) {
          const raw = (spec as Record<string, unknown>)[k];
          if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(k)) err(`${path}.${isMol ? 'atoms' : 'nodes'}.${k}`, '名字只能用字母、数字和下划线');
          if (isMol) {
            const a = raw as { at?: Point; el?: string };
            const el = a?.el ?? 'C';
            if (!CPK[el]) err(`${path}.atoms.${k}.el`, `没有元素 ${el} 的配色（有：${Object.keys(CPK).join('、')}）`);
            els[k] = el;
            gPts[k] = point(`${path}.atoms.${k}.at`, a?.at, f, deps);
          } else gPts[k] = point(`${path}.nodes.${k}`, raw as Point, f, deps);
        }
        const gEdges = (isMol ? o.bonds : o.edges) ?? [];
        gEdges.forEach((e, k) => {
          if (!Array.isArray(e) || e.length < 2 || !gNames.includes(String(e[0])) || !gNames.includes(String(e[1]))) err(`${path}.${isMol ? 'bonds' : 'edges'}[${k}]`, `写 [起点名, 终点名${isMol ? ', 键级 1–3' : ''}]，名字要在 ${isMol ? 'atoms' : 'nodes'} 里`);
          if (isMol && e[2] !== undefined && ![1, 2, 3].includes(e[2] as number)) err(`${path}.bonds[${k}][2]`, '键级写 1、2 或 3');
        });
        const gR = o.r ?? (isMol ? 1.2 : 1.4);
        const gFill = colour(o.fill) ?? '#FFFFFF';
        const directed = !isMol && o.directed === true;
        const showLabels = o.labels ?? !isMol;
        if (gNames.length && gNames.every((k) => gPts[k]))
          draw = (v, an, out) => {
            const P: Record<string, [number, number]> = Object.fromEntries(gNames.map((k) => [k, gPts[k]!(v, an)]));
            // a symbol written in an atom needs room: no atom smaller than 1.1 mm then (a 5 pt letter is 1.3 mm high)
            const radius = (k: string) => (isMol ? Math.max(gR * (CPK[els[k]]?.r ?? 1) ** 0.5, showLabels ? 1.1 : 0) : gR);
            const ec = isMol ? '#404040' : colour(o.edgeColor) ?? '#595959';
            const ew = o.edgeWidth ?? (isMol ? 1.1 * PT : 0.6 * PT);
            for (const e of gEdges) {
              const [a, b] = [P[String(e[0])], P[String(e[1])]];
              const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
              if (L < 1e-9) continue;
              const [ux, uy] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
              const ra = radius(String(e[0]));
              const rb = radius(String(e[1])) + (directed ? 0.2 : 0);
              const p: [number, number] = [a[0] + ux * ra, a[1] + uy * ra];
              const q: [number, number] = [b[0] - ux * rb, b[1] - uy * rb];
              const order = isMol ? ((e[2] as number) ?? 1) : 1;
              // a double (triple) bond: parallel lines 0.55 mm apart
              for (let j = 0; j < order; j++) {
                const off = (j - (order - 1) / 2) * 0.55;
                const sh: [number, number] = [-uy * off, ux * off];
                const seg: [number, number][] = [[p[0] + sh[0], p[1] + sh[1]], [q[0] + sh[0], q[1] + sh[1]]];
                if (directed) strokeRoute(seg, false, true, ew, out, { stroke: ec, width: ew, fill: 'none' });
                else out.item({ d: polyline(seg), stroke: ec, width: ew, fill: 'none' });
              }
            }
            for (const k of gNames) {
              const [x, y] = P[k];
              const r = radius(k);
              const fc = isMol ? CPK[els[k]].fill : gFill;
              out.item({ ...st, fill: fc, stroke: o.stroke === undefined ? '#404040' : st.stroke, width: st.width ?? 0.5 * PT, d: `M${n(x - r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x + r)} ${n(y)}A${n(r)} ${n(r)} 0 1 0 ${n(x - r)} ${n(y)}Z` });
              out.anchor(k, [x, y]);
              if (showLabels) {
                const t = textOf(`${path}.label`, isMol ? els[k] : k);
                if (t) drawLines(t, v, [x, y], { ...o, size: o.size ?? Math.max(5, (r * 1.1) / PT) }, out, { anchor: 'middle', baseline: 'middle' });
              }
            }
            const all = gNames.map((k) => P[k]);
            const pad = Math.max(...gNames.map(radius));
            out.extend(all, pad);
            const xs = all.map((p) => p[0]);
            const ys = all.map((p) => p[1]);
            const [x0, x1, y0, y1] = [Math.min(...xs) - pad, Math.max(...xs) + pad, Math.min(...ys) - pad, Math.max(...ys) + pad];
            out.anchor('center', [(x0 + x1) / 2, (y0 + y1) / 2]);
            out.anchor('left', [x0, (y0 + y1) / 2]);
            out.anchor('right', [x1, (y0 + y1) / 2]);
            out.anchor('top', [(x0 + x1) / 2, y0]);
            out.anchor('bottom', [(x0 + x1) / 2, y1]);
            out.anchor('topLeft', [x0, y0]);
            out.anchor('bottomRight', [x1, y1]);
          };
        break;
      }
      case 'hull': {
        // a smooth outline round objects or points (a cluster, a region of a point cloud), drawn beneath them
        const of = Array.isArray(o.of) ? o.of : [];
        const hp = Array.isArray(o.points) ? o.points.map((p, k) => point(`${path}.points[${k}]`, p as Point, f, deps)) : [];
        if (!of.length && !hp.length) err(path, '写 of（对象名列表）或 points（点列表），轮廓把它们包起来');
        for (const m of of) {
          if (typeof m !== 'string' || asset.objects[m] === undefined) err(`${path}.of`, `没有对象 ${m}`);
          else deps.push(m);
        }
        const pad = o.padding ?? 1.5;
        const hst: Partial<Item> = { ...st, stroke: o.stroke === undefined ? '#8C8C8C' : st.stroke, fill: colour(o.fill) ?? 'none', ...(o.dash === undefined && o.fill === undefined ? { dash: '1.2 0.9' } : {}) };
        if (of.length) under = of.filter((m): m is string => typeof m === 'string');
        if (hp.every(Boolean))
          draw = (v, an, out) => {
            const src: [number, number][] = [];
            for (const m of of) {
              const b = liveScene?.boxes[m];
              if (!b) throw new Error(`${path}：${m} 还没画出来`);
              src.push([b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]);
            }
            for (const p of hp) src.push(p!(v, an));
            // every point grown into a circle of `padding` (48 sides), then the hull: a rounded outline
            const grown = src.flatMap(([x, y]) => Array.from({ length: 48 }, (_, k): [number, number] => [x + pad * Math.cos((k * Math.PI) / 24), y + pad * Math.sin((k * Math.PI) / 24)]));
            const H = convexHull(grown);
            out.item({ ...hst, d: `${polyline(H)}Z` });
            out.extend(H, (st.width ?? 0) / 2);
            out.path([...H, H[0]]);
            // anchors: the centre of its vertices (inside a convex outline), and where the outline is met going out
            // from there in the eight directions (connectors are cut at the outline itself, not at the box)
            const c: [number, number] = [H.reduce((a, q) => a + q[0], 0) / H.length, H.reduce((a, q) => a + q[1], 0) / H.length];
            out.anchor('center', c);
            const r2 = Math.SQRT1_2;
            const dirs: [string, [number, number]][] = [['left', [-1, 0]], ['right', [1, 0]], ['top', [0, -1]], ['bottom', [0, 1]], ['topLeft', [-r2, -r2]], ['topRight', [r2, -r2]], ['bottomLeft', [-r2, r2]], ['bottomRight', [r2, r2]]];
            for (const [k, d] of dirs) out.anchor(k, rayExit(H, c, d));
          };
        break;
      }
      case 'sparkline': {
        // an illustrative shape in a small box (a signal, a distribution), not data: no axes, no numbers
        const at = point(`${path}.at`, o.at, f, deps);
        const sz = o.size;
        if (!(Array.isArray(sz) && sz.length === 2 && sz.every((x) => typeof x === 'number' && x > 0))) err(`${path}.size`, 'size 写框的 [宽, 高]（mm）');
        const kind = o.kind ?? 'line';
        if (!['line', 'bars', 'area'].includes(kind)) err(`${path}.kind`, "kind 写 'line'（曲线）、'bars'（小柱）或 'area'（填充的曲线）");
        if ((o.fn === undefined) === (o.values === undefined)) err(path, "写 fn（x 从 0 到 1 的表达式，如 'sin(6 * pi * x)'）或 values（一列数，示意的高低）其中一个");
        const vals = Array.isArray(o.values) ? o.values : null;
        if (vals && !(vals.length >= 2 && vals.every((x) => typeof x === 'number' && Number.isFinite(x)))) err(`${path}.values`, 'values 写至少两个数');
        const sfn = typeof o.fn === 'string' ? model.expression(`${path}.fn`, o.fn, { x: NONE }) : null;
        if (o.fn !== undefined && !sfn) err(`${path}.fn`, "fn 写成 x（0 到 1）的表达式字符串，例如 'exp(-3 * x) * sin(12 * x)'");
        if (sfn) {
          expressions.push(sfn);
          sfn.reads.filter((r) => r !== 'x').forEach((r) => collect?.add(r));
          sfn.errors.forEach((m) => errors.push(m.message));
          if (!sfn.errors.length && sfn.type && (sfn.type.kind !== 'num' || !dimsEqual(sfn.type.dims, NONE))) err(`${path}.fn`, 'fn 的值要是没有单位的数（示意的高低）');
        }
        const SORIGINS = ['center', 'left', 'right', 'top', 'bottom', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
        const sorigin = o.origin ?? 'center';
        if (!SORIGINS.includes(sorigin)) err(`${path}.origin`, `origin 写 ${SORIGINS.join('、')} 之一`);
        const fills = o.fills;
        if (at && Array.isArray(sz) && sz.length === 2 && (vals || (sfn && !sfn.errors.length)))
          draw = (v, an, out) => {
            const [w, h] = sz as [number, number];
            const [ax, ay] = at(v, an);
            const ox = /Left$|^left$/.test(sorigin) ? 0 : /Right$|^right$/.test(sorigin) ? -w : -w / 2;
            const oy = /^top/.test(sorigin) ? 0 : /^bottom/.test(sorigin) ? -h : -h / 2;
            const x0 = ax + ox;
            const y0 = ay + oy;
            let ys: number[];
            if (vals) ys = vals as number[];
            else {
              const local = { ...v };
              const N = kind === 'bars' ? (o.count ?? 8) : 160;
              ys = Array.from({ length: N }, (_, k) => {
                local.x = kind === 'bars' ? (k + 0.5) / N : k / (N - 1);
                return sfn!.run(local) as number;
              });
            }
            if (!ys.every(Number.isFinite)) throw new Error(`${path}：fn 在 0 到 1 之间有算不出的值`);
            // bars from a zero base when all heights are positive; curves scaled to the box
            const lo = kind === 'line' ? Math.min(...ys) : Math.min(0, ...ys);
            const hi = Math.max(...ys);
            const span = hi - lo || 1;
            const Y = (y: number) => y0 + h - ((y - lo) / span) * h;
            if (kind === 'bars') {
              const N = ys.length;
              const bw = w / N;
              ys.forEach((y, k) => {
                const fc = colour(fills?.[k % fills.length]) ?? colour(o.fill) ?? colour(o.stroke) ?? PALETTE.blue;
                const a = x0 + k * bw + bw * 0.12;
                const b = x0 + (k + 1) * bw - bw * 0.12;
                const top = Math.min(Y(y), Y(0));
                const bot = Math.max(Y(y), Y(0));
                out.item({ d: `M${n(a)} ${n(top)}H${n(b)}V${n(bot)}H${n(a)}Z`, fill: fc, stroke: 'none' });
                out.anchor(`bar${k}`, [(a + b) / 2, Y(y)]);
              });
            } else {
              const pts = ys.map((y, k): [number, number] => [x0 + (w * k) / (ys.length - 1), Y(y)]);
              if (kind === 'area') out.item({ d: `${polyline(pts)}L${n(x0 + w)} ${n(y0 + h)}L${n(x0)} ${n(y0 + h)}Z`, fill: colour(o.fill) ?? '#DDE6F2', stroke: 'none' });
              out.item({ ...st, d: polyline(pts), fill: 'none' });
              out.path(pts);
              // points on the curve: its highest and lowest, its ends, and every tenth of the way along x
              const hiK = ys.indexOf(Math.max(...ys));
              const loK = ys.indexOf(Math.min(...ys));
              out.anchor('peak', pts[hiK]);
              out.anchor('trough', pts[loK]);
              out.anchor('start', pts[0]);
              out.anchor('end', pts[pts.length - 1]);
              for (let t = 0; t <= 10; t++) {
                const u = (t / 10) * (pts.length - 1);
                const k0 = Math.floor(u);
                const k1 = Math.min(pts.length - 1, k0 + 1);
                const w = u - k0;
                out.anchor(`at${t}`, [pts[k0][0] + (pts[k1][0] - pts[k0][0]) * w, pts[k0][1] + (pts[k1][1] - pts[k0][1]) * w]);
              }
            }
            const corners: [number, number][] = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
            out.extend(corners, (st.width ?? 0) / 2);
            out.anchor('center', [x0 + w / 2, y0 + h / 2]);
            out.anchor('left', [x0, y0 + h / 2]);
            out.anchor('right', [x0 + w, y0 + h / 2]);
            out.anchor('top', [x0 + w / 2, y0]);
            out.anchor('bottom', [x0 + w / 2, y0 + h]);
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'neurons': {
        // columns of units, every unit of a column joined to every unit of the next (a dense layer)
        const at = point(`${path}.at`, o.at, f, deps);
        const sizes = Array.isArray(o.sizes) ? o.sizes : [];
        if (!(sizes.length >= 1 && sizes.every((k) => Number.isInteger(k) && k >= 1 && k <= 40))) err(`${path}.sizes`, 'sizes 写每一列的单元个数，例如 [3, 5, 2]');
        const colGap = o.gap ?? 8;
        const rowStep = o.step ?? 3;
        const rr = o.r ?? 0.9;
        for (const [k, x] of [['gap', colGap], ['step', rowStep], ['r', rr]] as const) if (!(typeof x === 'number' && x > 0)) err(`${path}.${k}`, `${k} 写正数（mm）`);
        if (rowStep <= 2 * rr) err(`${path}.step`, `step（同一列相邻单元中心的距离）要大于直径 ${n(2 * rr)} mm`);
        const edges = o.edges ?? 'all';
        if (edges !== 'all' && edges !== 'none') err(`${path}.edges`, "edges 写 'all'（相邻两列全连）或 'none'");
        const nfills = o.fills;
        if (at && sizes.length && sizes.every((k) => Number.isInteger(k) && k >= 1))
          draw = (v, an, out) => {
            const [ax, ay] = at(v, an);
            const tallest = Math.max(...sizes);
            const H = (tallest - 1) * rowStep;
            // `at` is the middle of the first column; columns centred on that line
            const centre = (i: number, j: number): [number, number] => [ax + i * colGap, ay - ((sizes[i] - 1) * rowStep) / 2 + j * rowStep];
            const ew = o.edgeWidth ?? 0.35 * PT;
            const ec = colour(o.edgeColor) ?? '#9A9A9A';
            if (edges === 'all')
              for (let i = 0; i + 1 < sizes.length; i++)
                for (let j = 0; j < sizes[i]; j++)
                  for (let k = 0; k < sizes[i + 1]; k++) {
                    const p = centre(i, j);
                    const q = centre(i + 1, k);
                    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
                    const ux = (q[0] - p[0]) / L;
                    const uy = (q[1] - p[1]) / L;
                    out.item({ d: polyline([[p[0] + ux * rr, p[1] + uy * rr], [q[0] - ux * rr, q[1] - uy * rr]]), stroke: ec, width: ew, fill: 'none' });
                  }
            sizes.forEach((m, i) => {
              const fc = colour(nfills?.[i]) ?? colour(o.fill) ?? '#FFFFFF';
              for (let j = 0; j < m; j++) {
                const [cx, cy] = centre(i, j);
                out.item({ ...st, fill: fc, d: `M${n(cx - rr)} ${n(cy)}A${n(rr)} ${n(rr)} 0 1 0 ${n(cx + rr)} ${n(cy)}A${n(rr)} ${n(rr)} 0 1 0 ${n(cx - rr)} ${n(cy)}Z` });
                out.anchor(`l${i}n${j}`, [cx, cy]);
              }
              const top = centre(i, 0);
              const bottom = centre(i, m - 1);
              out.anchor(`top${i}`, [top[0], top[1] - rr]);
              out.anchor(`bottom${i}`, [bottom[0], bottom[1] + rr]);
            });
            const x0 = ax - rr;
            const x1 = ax + (sizes.length - 1) * colGap + rr;
            const y0 = ay - H / 2 - rr;
            const y1 = ay + H / 2 + rr;
            const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
            out.extend(corners, (st.width ?? 0) / 2);
            out.anchor('center', [(x0 + x1) / 2, ay]);
            out.anchor('left', [x0, ay]);
            out.anchor('right', [x1, ay]);
            out.anchor('top', [(x0 + x1) / 2, y0]);
            out.anchor('bottom', [(x0 + x1) / 2, y1]);
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'ellipse': {
        const c = point(`${path}.center`, o.center, f, deps);
        const rx = axisLength(`${path}.rx`, o.rx, f, 0);
        const ry = axisLength(`${path}.ry`, o.ry, f, 1);
        const rot = o.rotate ?? 0;
        if (!(typeof rot === 'number' && Number.isFinite(rot))) err(`${path}.rotate`, 'rotate 写角度（度，逆时针）');
        if (c && rx && ry)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const a = rx(v);
            const b = ry(v);
            const t = (-rot * Math.PI) / 180;
            const ct = Math.cos(t);
            const sn = Math.sin(t);
            const at = (u: number): [number, number] => [cx + a * Math.cos(u) * ct - b * Math.sin(u) * sn, cy + a * Math.cos(u) * sn + b * Math.sin(u) * ct];
            const pts = Array.from({ length: 97 }, (_, k) => at((2 * Math.PI * k) / 96));
            // 96 chords: at most r (1 − cos(π / 96)) ≈ 0.0005 r inside the ellipse (0.005 mm at r = 10 mm)
            out.item({ ...st, d: `${polyline(pts.slice(0, 96))}Z` });
            out.extend(pts, st.width! / 2);
            out.path(pts);
            out.anchor('center', [cx, cy]);
            out.anchor('right', at(0));
            out.anchor('bottom', at(Math.PI / 2));
            out.anchor('left', at(Math.PI));
            out.anchor('top', at((3 * Math.PI) / 2));
          };
        break;
      }
      case 'arc':
      case 'angle': {
        const c = point(`${path}.${o.type === 'arc' ? 'center' : 'at'}`, o.type === 'arc' ? o.center : o.at, f, deps);
        // a radius in mm is a page length: the arc is round on the page whatever the frame's scales (angles then
        // are angles on the page)
        const r = isMm(o.r) ? mmLength(`${path}.r`, o.r) : pageLength(`${path}.r`, o.r, f);
        const a0 = angle(`${path}.from`, o.from);
        const a1 = angle(`${path}.to`, o.to);
        const text = o.type === 'angle' ? textOf(`${path}.text`, o.text) : null;
        if (!isMm(o.r)) isotropic(path, f, '圆弧（半径写成 mm 就不需要）');
        if (o.type === 'arc' && o.arrow !== undefined && !['start', 'end', 'both'].includes(o.arrow)) err(`${path}.arrow`, "arrow 写 'start'、'end' 或 'both'");
        if (c && r && a0 && a1)
          draw = (v, an, out) => {
            const [cx, cy] = c(v, an);
            const R = r(v);
            const t0 = a0(v);
            const t1 = a1(v);
            const sy = f.yUp ? -1 : 1;
            const at = (t: number, rr = R): [number, number] => [cx + rr * Math.cos(t), cy + sy * rr * Math.sin(t)];
            const p0 = at(t0);
            const p1 = at(t1);
            const large = Math.abs(t1 - t0) > Math.PI ? 1 : 0;
            // increasing angle is counter-clockwise on screen when y is up (SVG sweep 0)
            const sweep =t1 > t0 === !f.yUp ? 1 : 0;
            const pts: [number, number][] = [p0, p1, [cx, cy]];
            for (let k = Math.ceil(Math.min(t0, t1) / (Math.PI / 2)); k * (Math.PI / 2) <= Math.max(t0, t1); k++) pts.push(at(k * (Math.PI / 2)));
            if (o.type === 'arc') {
              if (o.arrow !== undefined) strokeRoute(arcPoints(cx, cy, R, t0, t1, sy), o.arrow === 'start' || o.arrow === 'both', o.arrow === 'end' || o.arrow === 'both', st.width!, out, st);
              else out.item({ ...st, d: `M${n(p0[0])} ${n(p0[1])}A${n(R)} ${n(R)} 0 ${large} ${sweep} ${n(p1[0])} ${n(p1[1])}`, fill: 'none' });
              out.extend(pts.slice(0, 2).concat(pts.slice(3)), st.width! / 2);
              out.path(arcPoints(cx, cy, R, t0, t1, sy));
              out.anchor('center', [cx, cy]);
              out.anchor('start', p0);
              out.anchor('end', p1);
            } else {
              out.item({ ...st, d: `M${n(p0[0])} ${n(p0[1])}A${n(R)} ${n(R)} 0 ${large} ${sweep} ${n(p1[0])} ${n(p1[1])}`, fill: 'none' });
              out.extend(pts, 0);
              out.anchor('at', [cx, cy]);
              if (text) {
                // outside the arc on the bisector, its box 0.8 mm clear of the arc however wide the text is
                const probe = drawText(text, v, [0, 0], o, quietOut, { anchor: 'middle', baseline: 'middle' });
                const tm = (t0 + t1) / 2;
                const half = (Math.abs(Math.cos(tm)) * (probe.x1 - probe.x0)) / 2 + (Math.abs(Math.sin(tm)) * (probe.y1 - probe.y0)) / 2;
                drawText(text, v, at(tm, R + 0.8 + half), o, out, { anchor: 'middle', baseline: 'middle' });
              }
            }
          };
        break;
      }
      case 'spring': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const w = pageLength(`${path}.diameter`, o.diameter, f);
        const lead = o.lead === undefined ? null : pageLength(`${path}.lead`, o.lead, f);
        const coils = o.coils ?? 8;
        if (!Number.isInteger(coils) || coils < 1) err(`${path}.coils`, '圈数必须是正整数');
        if (a && b && w)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q = b(v, an);
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            const ux = (q[0] - p[0]) / L;
            const uy = (q[1] - p[1]) / L;
            const ld = lead ? lead(v) : 0.1 * L;
            if (!(L > 2 * ld)) throw new Error(`${path}：弹簧两端距离（${n(L)} mm）不够画出两端的直段`);
            const W = w(v) / 2;
            const pts: [number, number][] = [p, [p[0] + ux * ld, p[1] + uy * ld]];
            const zl = L - 2 * ld;
            for (let k = 0; k < 2 * coils; k++) {
              const s = ld + (zl * (k + 0.5)) / (2 * coils);
              const side = k % 2 === 0 ? 1 : -1;
              pts.push([p[0] + ux * s - uy * W * side, p[1] + uy * s + ux * W * side]);
            }
            pts.push([q[0] - ux * ld, q[1] - uy * ld], q);
            out.item({ ...st, d: polyline(pts), fill: 'none' });
            out.extend(pts, st.width! / 2);
            out.anchor('start', p);
            out.anchor('end', q);
          };
        break;
      }
      case 'ground': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const spacing = pageLength(`${path}.spacing`, o.spacing, f, 1.5);
        const depth = pageLength(`${path}.depth`, o.depth, f, 1.5);
        if (a && b && spacing && depth)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q = b(v, an);
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            const ux = (q[0] - p[0]) / L;
            const uy = (q[1] - p[1]) / L;
            // right of the direction from → to, as seen on the page (y down)
            const side = o.side === 'left' ? -1 : 1;
            const nx = -uy * side;
            const ny = ux * side;
            const gap = spacing(v);
            const dep = depth(v);
            const strokes: string[] = [polyline([p, q])];
            const pts: [number, number][] = [p, q];
            for (let s = gap / 2; s <= L + 1e-9; s += gap) {
              const s0: [number, number] = [p[0] + ux * s, p[1] + uy * s];
              const s1: [number, number] = [s0[0] + (nx - ux) * dep * Math.SQRT1_2, s0[1] + (ny - uy) * dep * Math.SQRT1_2];
              strokes.push(polyline([s0, s1]));
              pts.push(s1);
            }
            out.item({ ...st, d: strokes.join(''), fill: 'none' });
            out.path([p, q]);
            out.extend(pts, st.width! / 2);
            out.anchor('start', p);
            out.anchor('end', q);
            out.anchor('mid', [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          };
        break;
      }
      case 'guide': {
        if ((o.x === undefined) === (o.y === undefined)) {
          err(path, '参考线要写 x（竖线）或 y（横线）之一');
          break;
        }
        const vertical = o.x !== undefined;
        const pos = vertical ? scalar(`${path}.x`, o.x, f.x.dims) : scalar(`${path}.y`, o.y, f.y.dims);
        const along = vertical ? f.y.dims : f.x.dims;
        const ext = o.extent ? [scalar(`${path}.extent[0]`, o.extent[0], along), scalar(`${path}.extent[1]`, o.extent[1], along)] : null;
        const text = textOf(`${path}.text`, o.text);
        const gst = { ...st, dash: o.dash === false ? undefined : (st.dash ?? `${n(3 * PT)} ${n(2 * PT)}`) };
        if (pos && (!ext || (ext[0] && ext[1])))
          draw = (v, an, out) => {
            let p: [number, number];
            let q: [number, number];
            if (vertical) {
              const x = f.toPage([pos(v), 0])[0];
              p = ext ? [x, f.toPage([0, ext[0]!(v)])[1]] : [x, 0];
              q = ext ? [x, f.toPage([0, ext[1]!(v)])[1]] : [x, size.height];
            } else {
              const y = f.toPage([0, pos(v)])[1];
              p = ext ? [f.toPage([ext[0]!(v), 0])[0], y] : [0, y];
              q = ext ? [f.toPage([ext[1]!(v), 0])[0], y] : [size.width, y];
            }
            out.item({ ...gst, d: polyline([p, q]), fill: 'none' });
            out.extend([p, q], gst.width! / 2);
            out.anchor('start', p);
            out.anchor('end', q);
            if (text) {
              const top = vertical ? (p[1] < q[1] ? p : q) : p[0] > q[0] ? p : q;
              drawLines(text, v, vertical ? [top[0], top[1] - 1.2] : [top[0] + 1.2, top[1]], o, out, vertical ? { anchor: 'middle', baseline: 'bottom' } : { anchor: 'start' });
            }
          };
        break;
      }
      case 'dimension': {
        const a = point(`${path}.from`, o.from, f, deps);
        const b = point(`${path}.to`, o.to, f, deps);
        const off = o.offset === undefined ? () => 0 : pageLength(`${path}.offset`, o.offset, f);
        const text = textOf(`${path}.text`, o.text);
        if (a && b && off)
          draw = (v, an, out) => {
            const p0 = a(v, an);
            const q0 = b(v, an);
            const L = Math.hypot(q0[0] - p0[0], q0[1] - p0[1]) || 1;
            const nx = (q0[1] - p0[1]) / L;
            const ny = -(q0[0] - p0[0]) / L; // left of from → to on the page: "above" for a left-to-right dimension
            const k = off(v);
            const p: [number, number] = [p0[0] + nx * k, p0[1] + ny * k];
            const q: [number, number] = [q0[0] + nx * k, q0[1] + ny * k];
            const dst = { ...st, width: st.width! * 0.8 };
            drawLine(p, q, 'both', dst, out);
            if (k) {
              out.item({ ...dst, d: polyline([p0, p]) + polyline([q0, q]), fill: 'none', dash: undefined });
              out.extend([p0, q0]);
            }
            out.anchor('start', p);
            out.anchor('end', q);
            const mid: [number, number] = [(p[0] + q[0]) / 2 + nx * 1.2, (p[1] + q[1]) / 2 + ny * 1.2];
            out.anchor('mid', mid);
            if (text) drawLines(text, v, mid, o, out, { anchor: 'middle', baseline: Math.abs(nx) > Math.abs(ny) ? 'middle' : 'bottom' });
          };
        break;
      }
      case 'vector': {
        const a = point(`${path}.from`, o.from, f, deps);
        let scale: ReturnType<typeof parseScale> | null = null;
        try {
          scale = parseScale(o.scale);
          if (scale.page !== 'mm') throw new Error('比例右边要用页面长度（mm、cm、pt）');
        } catch (e) {
          err(`${path}.scale`, e instanceof Error ? e.message : String(e));
        }
        const fx = scale && scalar(`${path}.value[0]`, o.value?.[0], scale.dims);
        const fy = scale && scalar(`${path}.value[1]`, o.value?.[1], scale.dims);
        const text = textOf(`${path}.text`, o.text);
        if (a && fx && fy && scale)
          draw = (v, an, out) => {
            const p = a(v, an);
            const q: [number, number] = [p[0] + fx(v) * scale!.factor, p[1] + (f.yUp ? -1 : 1) * fy(v) * scale!.factor];
            drawLine(p, q, 'end', st, out);
            out.anchor('start', p);
            out.anchor('end', q);
            // a zero vector (no friction when μ = 0) has no arrow, so it gets no label either
            const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
            if (text && L > 0) {
              const side = o.textAt ?? 'tip';
              if (side === 'tip') drawText(text, v, [q[0] + ((q[0] - p[0]) / L) * 2, q[1] + ((q[1] - p[1]) / L) * 2], o, out, { anchor: 'middle' });
              else {
                // beside the middle of the shaft: the text's box 1.2 mm clear of it, on the side asked (left of the direction on the page)
                const ux = (q[0] - p[0]) / L;
                const uy = (q[1] - p[1]) / L;
                const [nx, ny] = side === 'left' ? [uy, -ux] : [-uy, ux];
                const probe = drawText(text, v, [0, 0], o, quietOut, { anchor: 'middle', baseline: 'middle' });
                const half = ( Math.abs(nx) * (probe.x1 - probe.x0)) / 2 + ( Math.abs(ny) * (probe.y1 - probe.y0)) / 2;
                const m: [number, number] = [(p[0] + q[0]) / 2 + nx * (1.2 + half), (p[1] + q[1]) / 2 + ny * (1.2 + half)];
                drawText(text, v, m, o, out, { anchor: 'middle', baseline: 'middle' });
              }
            }
          };
        break;
      }
      case 'label': {
        const a = point(`${path}.at`, o.at, f, deps);
        const text = textOf(`${path}.text`, o.text);
        if (text === null) err(`${path}.text`, '缺少文字');
        if (o.rotate !== undefined && !(typeof o.rotate === 'number' && Number.isFinite(o.rotate) && Math.abs(o.rotate) <= 360))
          err(`${path}.rotate`, 'rotate 是文字逆时针转的角度（度），例如 90（从下往上读）');
        const bg = o.background === undefined ? null : colour(o.background);
        if (o.background !== undefined && !bg) err(`${path}.background`, `${o.background} 不是颜色`);
        const bgPad = o.padding ?? 0.5;
        if (!(typeof bgPad === 'number' && bgPad >= 0)) err(`${path}.padding`, 'padding 写不小于 0 的数（mm）');
        if (o.padding !== undefined && o.background === undefined) err(`${path}.padding`, 'padding 只和 background 一起用（文字底下的色块）');
        if (o.maxWidth !== undefined && !(typeof o.maxWidth === 'number' && o.maxWidth > 0)) err(`${path}.maxWidth`, 'maxWidth 写正数（mm，文字最宽多少）');
        if (o.fit !== undefined && !['wrap', 'shrink'].includes(o.fit)) err(`${path}.fit`, "fit 写 'wrap'（在空格处换行）或 'shrink'（缩小字号，最小 5 pt）");
        if (o.fit !== undefined && o.maxWidth === undefined) err(`${path}.fit`, 'fit 要和 maxWidth 一起写');
        if (o.maxWidth !== undefined && o.rotate) err(`${path}.maxWidth`, 'maxWidth 不和 rotate 一起用');
        const o0 = o;
        const text0 = text;
        if (a && text0 !== null)
          draw = (v, an, out) => {
            // a width to keep to: broken into lines (default), or set smaller
            let o = o0;
            let text = text0!;
            if (o.maxWidth !== undefined) {
              if (o.fit === 'shrink') o = { ...o, size: shrinkText(path, text, v, o, o.maxWidth) };
              else text = wrapText(path, text, v, o, o.maxWidth);
            }
            // a background under the text (text on a line or an arrow): what is drawn before it is hidden there
            if (bg) {
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              const b0 = drawLines(text, v, a(v, an), o, quiet, o.rotate ? { rotate: -o.rotate } : {});
              const [x0, y0, x1, y1] = [b0.x0 - bgPad, b0.y0 - bgPad, b0.x1 + bgPad, b0.y1 + bgPad];
              out.item({ d: `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`, fill: bg, stroke: 'none' });
              out.extend([[x0, y0], [x1, y1]], 0);
            }
            // several lines ('\n'), turned about `at` (counter-clockwise, as axis labels)
            const box = drawLines(text, v, a(v, an), o, out, o.rotate ? { rotate: -o.rotate } : {});
            out.anchor('center', [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2]);
            out.anchor('left', [box.x0, (box.y0 + box.y1) / 2]);
            out.anchor('right', [box.x1, (box.y0 + box.y1) / 2]);
            out.anchor('top', [(box.x0 + box.x1) / 2, box.y0]);
            out.anchor('bottom', [(box.x0 + box.x1) / 2, box.y1]);
            out.anchor('topLeft', [box.x0, box.y0]);
            out.anchor('topRight', [box.x1, box.y0]);
            out.anchor('bottomLeft', [box.x0, box.y1]);
            out.anchor('bottomRight', [box.x1, box.y1]);
          };
        break;
      }
      case 'geo':
      case 'graticule': {
        const m = f.map;
        if (!m) {
          err(`${path}.frame`, `${o.type} 要画在地图坐标系上（frame({ projection, lon, lat, … })）`);
          break;
        }
        const st0 = strokeStyle(o as Style);
        if (o.type === 'graticule') {
          const lab = o.labels === true ? { lon: 'bottom' as const, lat: 'left' as const } : o.labels ? { lon: o.labels.lon ?? 'bottom', lat: o.labels.lat ?? 'left' } : null;
          if (o.labels !== undefined && typeof o.labels !== 'boolean') {
            if (lab && lab.lon !== false && lab.lon !== 'bottom' && lab.lon !== 'top') err(`${path}.labels.lon`, "经度标注写 'bottom'、'top' 或 false");
            if (lab && lab.lat !== false && lab.lat !== 'left' && lab.lat !== 'right') err(`${path}.labels.lat`, "纬度标注写 'left'、'right' 或 false");
          }
          const every = o.labelEvery === undefined ? [1, 1] : typeof o.labelEvery === 'number' ? [o.labelEvery, o.labelEvery] : [...o.labelEvery];
          if (!every.every((x) => Number.isInteger(x) && x >= 1)) err(`${path}.labelEvery`, 'labelEvery 写正整数（每几条线标一次），或 [经度, 纬度]');
          // labels are written once (the characters loaded with the figure's other text)
          if (lab) textOf(`${path}.labels`, '0123456789°NSEW.');
          const GAP = 1; // mm between a line's end and its label
          const DEG = Math.PI / 180;
          // a world map in Robinson or Mollweide: nothing is drawn outside its outline, whose edge the lines end on
          const outlined = m.projection.def.name === 'robinson' || m.projection.def.name === 'mollweide';
          draw = (v, _an, out) => {
            // over the whole box (a conic map's box shows more than its extent), except on a world map's outline
            const lines = graticule(m, { step: o.step, meridianLat: o.meridianLat, cover: outlined ? 'extent' : 'box' });
            const d = lines.flatMap((g) => g.points.map((q) => polyline(q))).join('');
            out.item({ ...st0, stroke: colour(o.stroke as string) ?? '#CCCCCC', width: (o.width ?? 0.35) * PT, fill: 'none', d });
            if (!lab) return;
            const ts = { size: o.size, color: o.color };
            const st = o.step ?? 30;
            const step = typeof st === 'number' ? [st, st] : [st[0], st[1]];
            const bx = { x0: m.left, y0: m.top, x1: m.left + (m.bounds.x1 - m.bounds.x0) * m.k, y1: m.top + (m.bounds.y1 - m.bounds.y0) * m.k };
            const own = (lo: number, la: number) => {
              const [X, Y] = m.projection.forward(lo * DEG, la * DEG);
              return [m.left + (X - m.bounds.x0) * m.k, m.top + (m.bounds.y1 - Y) * m.k];
            };
            type Cand = { text: string; at: [number, number]; anchor: 'start' | 'middle' | 'end'; baseline: 'top' | 'middle' | 'bottom'; k: number; box?: Box; };
            const bySide: Record<string, Cand[]> = {};
            for (const g of lines) {
              const pts = g.points.flat();
              const isLon = g.kind === 'meridian';
              const side = isLon ? lab.lon : lab.lat;
              if (side === false) continue;
              const k = Math.round(g.value / step[isLon ? 0 : 1]);
              if (k % every[isLon ? 0 : 1] !== 0) continue;
              // where the line leaves the map on that side: on the box's edge (or, on an outlined world map, at its
              // own end on the outline); a meridian leaving through the left edge is not named at the bottom
              const end = pts.reduce((q, p) => (
                side === 'bottom' ? (p[1] > q[1] ? p : q) : side === 'top' ? (p[1] < q[1] ? p : q) : side === 'left' ? (p[0] < q[0] ? p : q) : p[0] > q[0] ? p : q)
              );
              const onEdge = side === 'bottom' ? Math.abs(end[1] - bx.y1) < 1e-6 : side === 'top' ? Math.abs(end[1] - bx.y0) < 1e-6 : side === 'left' ? Math.abs(end[0] - bx.x0) < 1e-6 : Math.abs(end[0] - bx.x1) < 1e-6;
              const lat0 = Math.max(o.meridianLat?.[0] ?? m.lat[0], m.lat[0]);
              const lat1 = Math.min(o.meridianLat?.[1] ?? m.lat[1], m.lat[1]);
              const natural = side === 'bottom' ? own(g.value, lat0) : side === 'top' ? own(g.value, lat1) : side === 'left' ? own(m.lon[0], g.value) : own(m.lon[1], g.value);
              if (!onEdge && !(outlined && Math.hypot(end[0] - natural[0], end[1] - natural[1]) < 1e-6)) continue;
              const text = degText(Number(g.value.toFixed(6)), isLon ? 'lon' : 'lat');
              const c: Cand =
                side === 'bottom'
                  ? { text, at: [end[0], end[1] + GAP], anchor: 'middle', baseline: 'top', k }
                  : side === 'top'
                    ? { text, at: [end[0], end[1] - GAP], anchor: 'middle', baseline: 'bottom', k }
                    : side === 'left'
                      ? { text, at: [end[0] - GAP, end[1]], anchor: 'end', baseline: 'middle', k }
                      : { text, at: [end[0] + GAP, end[1]], anchor: 'start', baseline: 'middle', k };
              c.box = drawText(text, v, c.at, ts, quietOut, { anchor: c.anchor, baseline: c.baseline });
              (bySide[side] ??= []).push(c);
            }
            // labels closer than 1 mm to each other: every second (third, …) line only, counted from 0°
            for (const [side, cands] of Object.entries(bySide)) {
              const isLon = side === 'bottom' || side === 'top';
              const base = every[isLon ? 0 : 1];
              let nth = 1;
              const clash = (list: Cand[]) =>
                list.some((p, i) => list.some((q, j) => j > i && p.box!.x0 < q.box!.x1 + 1 && q.box!.x0 < p.box!.x1 + 1 && p.box!.y0 < q.box!.y1 + 1 && q.box!.y0 < p.box!.y1 + 1));
              let keep = cands;
              while (clash(keep) && nth < 12) {
                nth++;
                keep = cands.filter((c) => (c.k / base) % nth === 0);
              }
              const note = `经纬网 ${path.replace(/^objects\./, '')} 的${isLon ? '经度' : '纬度'}标注太密，改为每 ${nth * base} 条线标一次（labelEvery 可以指定）`;
              if (nth > 1 && !notes.includes(note)) notes.push(note);
              for (const c of keep) drawText(c.text, v, c.at, ts, out, { anchor: c.anchor, baseline: c.baseline });
            }
          };
          break;
        }
        // the features: bundled Natural Earth (loaded before drawing) or the figure's own GeoJSON/TopoJSON
        const ne = parseNaturalEarthName(o.source);
        let src: GeoSource | null = null;
        try {
          if (ne) {
            // not loaded yet: prepareDiagram loads it and compiles again; drawing before that is an error
            if (!naturalEarthReady(ne.scale)) {
              draw = () => {
                throw new Error(`${path}：Natural Earth 数据（${ne.scale}）还没有加载`);
              };
              break;
            }
            src = naturalEarth(ne.layer, ne.scale);
          } else {
            const raw = asset.geodata?.[o.source] as { type?: string } | undefined;
            if (!raw) err(`${path}.source`, `没有地图数据 ${o.source}：写 'natural-earth:countries'（land、coastline、borders，可加 :50m），或把 GeoJSON 放进 geodata`);
            else src = raw.type === 'Topology' ? readTopoJSON(raw, undefined, o.source) : readGeoJSON(raw, o.source);
          }
          if (src && o.select) src = selectFeatures(src, o.select, o.by ?? 'iso_a3');
        } catch (e) {
          err(`${path}.source`, e instanceof Error ? e.message : String(e));
          src = null;
        }
        if (src && o.select && src.features.length === 0) err(`${path}.select`, `没有找到 ${o.select.join('、')}`);
        // choropleth: each feature coloured by its row's value
        let colourOf: ((v: Values, index: number) => string | null) | null = null;
        if (src && o.data !== undefined) {
          const table = tables[o.data];
          if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
          const keyCol = table?.columns[o.key ?? ''];
          if (table && (!keyCol || keyCol.unit !== 'text')) err(`${path}.key`, 'key 是数据里写地区代码或名称的文字列');
          const scale = scaleOf(path, o);
          const ext = extendOf(`${path}.extend`, o.extend);
          const zr = heatRange(path, { type: 'heatmap', range: o.range } as unknown as Extract<DiagramObject, { type: 'heatmap' }>);
          const zs = zr && table ? column(`${path}.value`, table, o.value ?? '', zr.dims) : null;
          const equal = projectionEqualArea(m.projection.def);
          if (equal === false) notes.push(`地图 ${path.replace(/^objects\./, '')} 按面积填色，但投影（${describeProjection(m.projection.def)}）不是等面积的：面积大小会误导读者，宜用 albers 或 laea`);
          else if (equal === 'sphere') notes.push(`地图 ${path.replace(/^objects\./, '')}：Mollweide 只在球面上等面积（相对椭球，赤道到极地差约 1.3%）`);
          if (keyCol?.text && zs && zr && scale) {
            const look = choroplethLookup(src, keyCol.text, o.by ?? 'iso_a3');
            if (look.unmatched.length) err(`${path}.key`, `数据里的 ${look.unmatched.slice(0, 8).join('、')}${look.unmatched.length > 8 ? ` 等 ${look.unmatched.length} 个` : ''} 在地图上找不到`);
            if (look.duplicates.length) err(`${path}.key`, `数据里 ${look.duplicates.join('、')} 出现了不止一次`);
            if (look.missing.length) notes.push(`地图 ${path.replace(/^objects\./, '')}：${look.missing.length} 个地区没有数据，画成无填色`);
            colourOf = (v, i) => {
              const r = look.row[i];
              if (r === null) return null;
              const lo = zr.lo(v);
              const hi = zr.hi(v);
              const z = zs[r];
              const tol = 1e-12 * Math.max(Math.abs(lo), Math.abs(hi));
              if ((z < lo - tol && !ext.below) || ( z > hi + tol && !ext.above)) throw new Error(`${path}：第 ${rowNumber(table, r)} 行（${keyCol.text![r]}）的值在 range 之外（有意如此写 extend）`);
              return scale.at((z - lo) / (hi - lo));
            };
          }
        }
        if (src) {
          const source = src;
          const fill = colour(o.fill as string);
          // the outlines do not change with parameters: projected once per compiled frame
          let cached: ReturnType<typeof geoShapes> | null = null;
          draw = (v, _an, out) => {
            const shapes = (cached ??= geoShapes(source, m, { clip: o.clip }));
            for (const sh of shapes) {
              const c = colourOf ? colourOf(v, sh.index) : fill;
              if (sh.rings.length && c && c !== 'none') out.item({ d: sh.fill, fill: c, fillRule: 'evenodd', stroke: 'none', opacity: o.opacity });
              sh.rings.forEach((r) => out.extend(r, 0));
            }
            const lines = shapes.map((sh) => sh.stroke).join('');
            if (lines && o.stroke !== 'none') out.item({ ...st0, stroke: colour(o.stroke as string) ?? '#000000', width: (o.width ?? 0.35) * PT, fill: 'none', d: lines });
            if (o.outline) out.item({ ...st0, stroke: colour(o.stroke as string) ?? '#000000', width: (o.width ?? 0.35) * PT, fill: 'none', d: mapOutline(m).d });
          };
        }
        break;
      }
      case 'scene3d': {
        // exploded 3-D views: three.ts
        const s3 = compileScene3d({
          id: path.replace(/^objects\./, ''),
          path,
          o,
          scalar: (p, e, dims, fb) => scalar(p, e, dims, fb, 'mm'),
          origin: point(`${path}.origin`, o.origin as Point, f, deps),
          err,
          colour,
          st: strokeStyle(o as Style),
        });
        if (s3) {
          draw = s3.draw as Draw;
          scenes3d.set(path.replace(/^objects\./, ''), s3);
        }
        break;
      }
      case 'table': {
        // rows and columns of text templates, journal-style rules: table.ts
        const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
        const tab = compileTable({
          id: path.replace(/^objects\./, ''),
          path,
          o,
          at: point(`${path}.at`, o.at, f, deps),
          st: { ...strokeStyle(o), fill: 'none' },
          err,
          textOf,
          // decimal columns have no $…$, so the whole template is plain text
          fill: (t, v) => formatTemplate(fillSignificance(t, sigRegistry), model, v),
          drawText: (t, v, at, ts, out, d) => drawText(t, v, at, ts, out as Out, d),
          measureText: (t, v, ts) => drawText(t, v, [0, 0], ts, quiet, { anchor: 'start', baseline: 'baseline' }),
          target: (name) => asset.objects?.[name] as DiagramObject | undefined,
          sample: (of, box, out) => legendSample(asset.objects[of] as DiagramObject, box.x0, (box.y0 + box.y1) / 2, box.x1 - box.x0, (box.y1 - box.y0) / 2, out as Out),
        });
        if (tab) draw = tab as Draw;
        break;
      }
      case 'mapScale': {
        const m = f.map;
        if (!m) {
          err(`${path}.frame`, 'mapScale 要画在地图坐标系上（frame({ projection, lon, lat, … })）');
          break;
        }
        const a = point(`${path}.at`, o.at, f, deps);
        const len = scalar(`${path}.length`, o.length, LENGTH, undefined, 'km');
        // the text: as given, else the length as written ('500 km')
        const text = textOf(`${path}.text`, o.text ?? (typeof o.length === 'string' ? o.length.trim().replace(/[{}]/g, (c) => c + c) : undefined));
        if (text === null) err(`${path}.text`, "写 length（如 '500 km'），或写 text");
        const div = o.divisions ?? 1;
        if (!(Number.isInteger(div) && div >= 1 && div <= 10)) err(`${path}.divisions`, 'divisions 写 1–10 的整数（比例尺分几段）');
        if (!a || !len || text === null) break;
        const st0 = strokeStyle(o as Style);
        const name = path.replace(/^objects\./, '');
        // the scale along the parallel at the bar, and how far it is from the scale elsewhere on the map
        const D = 180 / Math.PI;
        const scaleNote = (lon: number, lat: number) => {
          const here = mapScaleAt(m, lon, lat);
          const ks: number[] = [];
          for (let i = 0; i <= 8; i++)
            for (let j = 0; j <= 8; j++) {
              const lo = m.lon[0] + ((m.lon[1] - m.lon[0]) * i) / 8;
              const la = m.lat[0] + ((m.lat[1] - m.lat[0]) * j) / 8;
              if (Math.abs(la) > 89.9) continue;
              const k = mapScaleAt(m, lo, la);
              if (Number.isFinite(k.east)) ks.push(k.east / here.east, k.north / here.east);
            }
          const lo = Math.min(...ks);
          const hi = Math.max(...ks);
          const out: string[] = [];
          if (hi - lo > 0.02)
            out.push(`地图 ${name} 的比例尺按 ${degText(Number(lat.toFixed(2)), 'lat')} 处东西方向画出；图内其他地方的比例是它的 ${lo.toFixed(2)}–${hi.toFixed(2)} 倍，图注宜说明比例尺只在该纬度附近准确`);
          if (Math.abs(here.north / here.east - 1) > 0.01) out.push(`地图 ${name}：比例尺所在处南北方向的比例是东西方向的 ${(here.north / here.east).toFixed(3)} 倍（投影不保角），比例尺只适用于东西方向`);
          if (Math.abs(here.angle) > 0.5) out.push(`地图 ${name}：比例尺所在处的纬线在图上倾斜 ${Math.abs(here.angle).toFixed(1)}°，比例尺按纬线方向的比例画成水平`);
          return { k: here.east, notes: out };
        };
        let noted = false;
        draw = (v, an, out) => {
          const p = a(v, an);
          const ll = f.fromPage!(p);
          const lon = ll[0] * D;
          const lat = ll[1] * D;
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new Error(`${path}.at 不在地图上`);
          const sc = scaleNote(lon, lat);
          if (!noted) {
            for (const nt of sc.notes) if (!notes.includes(nt)) notes.push(nt);
            noted = true;
          }
          const L = sc.k * len(v);
          const w = (o.width ?? 0.5) * PT;
          const tick = 1.2;
          const stroke = colour(o.stroke as string) ?? '#000000';
          const ticks = [...Array(div + 1).keys()].map((i) => `M${n(p[0] + (L * i) / div)} ${n(p[1])}V${n(p[1] - (i === 0 || i === div ? tick : tick / 2))}`).join('');
          out.item({ ...st0, stroke, width: w, fill: 'none', d: `M${n(p[0])} ${n(p[1])}H${n(p[0] + L)}${ticks}` });
          out.extend([p, [p[0] + L, p[1] - tick]], w / 2);
          drawText(text, v, [p[0] + L / 2, p[1] - tick - 0.6], o, out, { anchor: 'middle', baseline: 'bottom' });
          out.anchor('left', p);
          out.anchor('right', [p[0] + L, p[1]]);
        };
        break;
      }
      case 'span': {
        if (!f.box) {
          err(path, 'span 要画在数据坐标系（frame({ box, x, y })）里');
          break;
        }
        if (o.x === undefined && o.y === undefined) {
          err(path, "写 x: [起, 止]（整列高度）或 y: [起, 止]（整行宽度），例如 x: ['2 s', '5 s']");
          break;
        }
        const ends = (which: 'x' | 'y') => {
          const r = o[which];
          if (r === undefined) return null;
          if (!Array.isArray(r) || r.length !== 2) {
            err(`${path}.${which}`, `${which} 写成 [起, 止]`);
            return null;
          }
          const dims = which === 'x' ? f.x.dims : f.y.dims;
          const a = scalar(`${path}.${which}[0]`, r[0], dims);
          const b = scalar(`${path}.${which}[1]`, r[1], dims);
          return a && b ? ([a, b] as const) : null;
        };
        const ex = ends('x');
        const ey = ends('y');
        if ((o.x !== undefined && !ex) || (o.y !== undefined && !ey)) break;
        const fill = colour(o.fill) ?? '#E6E6E6';
        draw = (v, _an, out) => {
          const range = (which: 'x' | 'y', e: typeof ex): [number, number] => {
            const [lo, hi] = (which === 'x' ? f.xRange : f.yRange)!;
            if (!e) return [lo, hi];
            const a = e[0](v);
            const b = e[1](v);
            const tol = 1e-12 * Math.max(Math.abs(lo), Math.abs(hi));
            if (!(b > a)) throw new Error(`${path}.${which}：止要大于起`);
            if (a < lo - tol || b > hi + tol) throw new Error(`${path}.${which}：区间超出了 ${which} 轴的范围`);
            return [a, b];
          };
          const [x0, x1] = range('x', ex);
          const [y0, y1] = range('y', ey);
          const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
          // on a broken axis: the part in each kept interval (a gap stays empty)
          const shapes = piecesOf(f).map((P) => clipPolygon(corners.map((c) => P.toPage(c)), P.box)).filter((sh) => sh.length >= 3);
          out.item({ d: shapes.map((sh) => polyline(sh, true)).join(''), fill, opacity: o.opacity, stroke: o.stroke ? colour(o.stroke) : 'none', width: o.stroke ? st.width : undefined });
          shapes.forEach((sh) => out.extend(sh, 0));
        };
        break;
      }
      case 'band': {
        const fill = bandFill(o as unknown as Style);
        // a polygon in data (SI) or page coordinates, cut to the box (each piece of a broken frame)
        const poly = (shapes: [number, number][][], out: Out) => {
          const ds: string[] = [];
          for (const shape of shapes) {
            if (shape.length < 3) continue;
            ds.push(polyline(shape, true));
            out.extend(shape, 0);
          }
          if (ds.length) out.item({ d: ds.join(''), fill, opacity: o.opacity ?? 0.25, stroke: 'none' });
        };
        const dataPolygon = (pts: [number, number][]) =>
          f.box ? piecesOf(f).map((P) => clipPolygon(pts.map((p) => P.toPage(p)), P.box)) : [pts.map((p) => f.toPage(p))];
        if (o.data !== undefined) {
          const table = tables[o.data];
          if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
          const xs = column(`${path}.x`, table, o.x ?? '', f.x.dims);
          const hi = column(`${path}.hi`, table, o.hi ?? '', f.y.dims);
          // without `lo`: the area down to `base` (default 0), a constant level
          if (o.lo !== undefined && o.base !== undefined) err(`${path}.base`, 'base 用于只写 hi 的面积（到 base 为止）；写了 lo 就不要再写 base');
          let baseValue: number | null = null;
          if (o.lo === undefined) {
            if (f.yLog && o.base === undefined) err(`${path}.base`, '对数 y 轴上没有 0：写 base（面积的下边界），例如 1');
            try {
              const b = o.base === undefined ? { value: 0, dims: f.y.dims } : constantQuantity(o.base);
              if (!dimsEqual(b.dims, f.y.dims) && !(b.value === 0)) err(`${path}.base`, `base 应是 ${describeDims(f.y.dims)}`);
              baseValue = b.value;
            } catch (e) {
              err(`${path}.base`, e instanceof Error ? e.message : String(e));
            }
          }
          const lo = o.lo !== undefined ? column(`${path}.lo`, table, o.lo, f.y.dims) : xs && baseValue !== null ? xs.map(() => baseValue!) : null;
          if (xs && lo && hi) {
            const bad = xs.flatMap((x, i) =>
              ((f.xLog && !(x > 0)) || (f.yLog && !(lo[i] > 0)) ? [`第 ${rowNumber(table, i)} 行：不能画在对数轴上（≤ 0）`] : o.lo !== undefined && lo[i] > hi[i] ? [`第 ${rowNumber(table, i)} 行：下边界大于上边界`] : [])
            );
            if (f.box && !bad.length) {
              const [xlo, xhi] = f.xRange!;
              const [ylo, yhi] = f.yRange!;
              const tol = (a: number, b: number) => 1e-12 * Math.max(Math.abs(a), Math.abs(b));
              xs.forEach((x, i) => {
                if (x < xlo - tol(xlo, xhi) || x > xhi + tol(xlo, xhi) || Math.min(lo[i], hi[i]) < ylo - tol(ylo, yhi) || Math.max(lo[i], hi[i]) > yhi + tol(ylo, yhi)) bad.push(`第 ${rowNumber(table, i)} 行在坐标范围外`);
                else if (inBreak(f.xBreaks, x) || inBreak(f.yBreaks, lo[i]) || inBreak(f.yBreaks, hi[i])) bad.push(`第 ${rowNumber(table, i)} 行落在断轴的断口里`);
              });
            }
            if (bad.length) err(path, `${bad.slice(0, 5).join('；')}${bad.length > 5 ? `；另有 ${bad.length - 5} 行` : ''}。请调整坐标系的 range，或检查数据`);
            else
              draw = (_v, _an, out) => {
                const upper = xs.map((x, i) => [x, hi[i]] as [number, number]);
                const lower = xs.map((x, i) => [x, lo[i]] as [number, number]).reverse();
                poly(dataPolygon([...upper, ...lower]), out);
              };
          }
        } else if (o.fit !== undefined) {
          // the confidence band of a fitted curve: y(x) ± k·√(gᵀ C g), g = ∂y/∂p at x, C the covariance
          const fit = model.fits.get(o.fit);
          if (!fit) {
            err(`${path}.fit`, asset.fits?.[o.fit] ? `拟合 ${o.fit} 有错误，见上` : `没有名为 ${o.fit} 的拟合`);
            break;
          }
          if (!dimsEqual(fit.xDims, f.x.dims) || !dimsEqual(fit.yDims, f.y.dims)) {
            err(`${path}.fit`, `拟合 ${o.fit} 是 ${describeDims(fit.yDims)} 对 ${describeDims(fit.xDims)}，和坐标系的 ${describeDims(f.y.dims)} 对 ${describeDims(f.x.dims)} 不一致`);
            break;
          }
          if ((o.level === undefined) === (o.sigma === undefined)) {
            err(path, '拟合置信带写 level（置信水平，例如 0.95）或 sigma（几倍标准差，例如 1），二者选一');
            break;
          }
          if (o.level !== undefined && !(typeof o.level === 'number' && o.level > 0 && o.level < 1)) err(`${path}.level`, 'level 是 0 和 1 之间的数，例如 0.95');
          if (o.sigma !== undefined && !(typeof o.sigma === 'number' && o.sigma > 0)) err(`${path}.sigma`, 'sigma 是正数，例如 1 表示 ±1σ');
          fit.params.forEach((q) => collect?.add(q));
          const lo = Math.min(...fit.x);
          const hi = Math.max(...fit.x);
          const r0 = o.range ? scalar(`${path}.range[0]`, o.range[0], f.x.dims) : () => lo;
          const r1 = o.range ? scalar(`${path}.range[1]`, o.range[1], f.x.dims) : () => hi;
          if (r0 && r1)
            draw = (v, _an, out) => {
              const r = fit.result(v);
              const k = bandFactor(r, o.level, o.sigma);
              const np = r.p.length;
              const q = Float64Array.from(r.p);
              const halfWidth = (u: number) => {
                // central differences, step ~ε^(1/3) of each parameter's scale
                const g = new Float64Array(np);
                for (let j = 0; j < np; j++) {
                  const h = 6e-6 * Math.max(Math.abs(r.p[j]), r.stderr[j], 1e-300);
                  q[j] = r.p[j] + h;
                  const up = fit.curveWith(v, u, q);
                  q[j] = r.p[j] - h;
                  const dn = fit.curveWith(v, u, q);
                  q[j] = r.p[j];
                  g[j] = (up - dn) / (2 * h);
                }
                let s2 = 0;
                for (let i = 0; i < np; i++) for (let j = 0; j < np; j++) s2 += g[i] * r.cov[i * np + j] * g[j];
                return k * Math.sqrt(Math.max(0, s2));
              };
              const [a, b] = [r0(v), r1(v)];
              const upper = (u: number) => fit.curve(v, u) + halfWidth(u);
              const lower = (u: number) => fit.curve(v, u) - halfWidth(u);
              const shapes = (f.box ? piecesOf(f) : [{ toPage: f.toPage, box: null, xRange: [a, b] as [number, number] }]).flatMap((P) => {
                const lo2 = Math.max(a, P.xRange[0]);
                const hi2 = Math.min(b, P.xRange[1]);
                if (!(hi2 > lo2)) return [];
                const g = { ...f, pieces: undefined, box: undefined, toPage: P.toPage, ...(f.pieces ? { xLog: false, yLog: false } : {}) } as Frame;
                const edge = (fn: (u: number) => number, which: string) => {
                  const pieces = curveOnFrame(g, path, fn, lo2, hi2);
                  if (pieces.length !== 1) throw new Error(`${path}：置信带${which}边界在区间内不连续`);
                  return pieces[0];
                };
                const shape = [...edge(upper, '上'), ...edge(lower, '下').reverse()];
                return [P.box ? clipPolygon(shape, P.box) : shape];
              });
              poly(shapes, out);
            };
        } else if (Array.isArray(o.fn) && o.fn.length === 2) {
          if (o.range === undefined && !f.box) {
            err(`${path}.range`, "要写自变量的范围，例如 range: ['0 s', '2 s']");
            break;
          }
          const varName = o.var ?? 'x';
          const lower = exprOf(`${path}.fn[0]`, o.fn[0], { [varName]: f.x.dims }, f.y.dims, varName);
          const upper = exprOf(`${path}.fn[1]`, o.fn[1], { [varName]: f.x.dims }, f.y.dims, varName);
          const r0 = o.range ? scalar(`${path}.range[0]`, o.range[0], f.x.dims) : () => f.xRange![0];
          const r1 = o.range ? scalar(`${path}.range[1]`, o.range[1], f.x.dims) : () => f.xRange![1];
          if (lower && upper && r0 && r1)
            draw = (v, _an, out) => {
              const local = { ...v };
              const at = (e: ModelExpression) => (u: number) => {
                local[varName] = u;
                return e.run(local) as number;
              };
              const edge = (g: Frame, e: ModelExpression, which: string, a: number, b: number) => {
                const pieces = curveOnFrame(g, path, at(e), a, b);
                if (pieces.length !== 1) throw new Error(`${path}：${which}边界在区间内不连续，画不成一个带`);
                return pieces[0];
              };
              const [a, b] = [r0(v), r1(v)];
              if (!f.box) {
                poly([[...edge(f, upper, '上', a, b), ...edge(f, lower, '下', a, b).reverse()]], out);
                return;
              }
              // per piece: both edges over its x interval (not cut), the polygon cut to its rectangle
              const shapes = piecesOf(f).flatMap((P) => {
                const lo = Math.max(a, P.xRange[0]);
                const hi = Math.min(b, P.xRange[1]);
                if (!(hi > lo)) return [];
                const g = { ...f, pieces: undefined, box: undefined, toPage: P.toPage, ...(f.pieces ? { xLog: false, yLog: false } : {}) } as Frame;
                return [clipPolygon([...edge(g, upper, '上', lo, hi), ...edge(g, lower, '下', lo, hi).reverse()], P.box)];
              });
              poly(shapes, out);
            };
        } else err(path, "误差带写 data、x、lo、hi（数据列），或 fn: ['下边界', '上边界']，或 fit（拟合的置信带）");
        break;
      }
      case 'bars':
      case 'histogram': {
        if (f.xLog) err(path, '对数 x 轴上柱子没有固定的宽度；请用线性 x 轴');
        const fill = bandFill(o as unknown as Style);
        // a bar's `width` is its size on the axis (line width: `lineWidth`); a histogram's bins hold that, so its `width` is the line width
        const stroke = o.stroke ? strokeStyle(o.type === 'bars' ? { ...(o as unknown as Style), width: (o as { lineWidth?: number }).lineWidth } : (o as unknown as Style)) : null;
        // bars as [x0, x1, y] in SI, computed when drawn (widths and bins can depend on parameters)
        let bars:
          | ((v: Values) => { x0: number; x1: number; y: number; errLo?: number; errHi?: number; base?: number; value?: number }[]) | null = null;
        const base = o.type === 'bars' && o.base !== undefined ? scalar(`${path}.base`, o.base, f.y.dims) : () => (f.yLog ? f.yRange![0] : 0);
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        if (o.type === 'bars') {
          const xs = column(`${path}.x`, table, o.x, f.x.dims);
          const ys = column(`${path}.y`, table, o.y, f.y.dims);
          const es = errPair(`${path}.yerr`, table, o.yerr, f.y.dims);
          const w = positive(`${path}.width`, scalar(`${path}.width`, o.width, f.x.dims));
          if (o.dodge !== undefined && o.dodge !== false && !(o.dodge === true && o.offset !== undefined && /·/.test(path)))
            err(`${path}.dodge`, 'dodge: true 和 by 一起用：每组的柱子并排（一组一个 width 宽）');
          // `offset` moves every bar along x (bars of several series side by side: dodged)
          const off = o.offset !== undefined ? scalar(`${path}.offset`, o.offset, f.x.dims) : () => 0;
          // `stack`: bars of the objects sharing this name (in this frame) stand on each other, in the order written
          let below: number[] | null = null;
          if (o.stack !== undefined && xs && ys) {
            if (typeof o.stack !== 'string' || !o.stack) err(`${path}.stack`, "stack 写一个名字，同名的柱子按书写顺序叠起来，例如 stack: 'cells'");
            else {
              const key = `${o.frame ?? 'page'}|${o.stack}`;
              const prev = stacks.get(key) ?? [];
              if (o.base !== undefined) err(`${path}.base`, '堆叠的柱子从下面那层的顶上开始，不要写 base');
              // what lies under each bar: the earlier members' bars at the same x with the same sign (positive values
              // pile up from 0, negative ones down from 0, as matplotlib's and ggplot's stacked bars)
              below = xs.map((x, i) =>
                prev.reduce((sum, m) => sum + m.xs.reduce((t, mx, j) => t + (Math.abs(mx - x) <= 1e-12 * Math.max(1, Math.abs(x)) && (m.ys[j] < 0) === (ys[i] < 0) ? m.ys[j] : 0), 0), 0),
              );
              for (const m of prev) if (m.offset !== o.offset) err(`${path}.offset`, `和同一堆的 ${m.path} 的 offset 不同：一堆柱子要在同一个位置`);
              stacks.set(key, [...prev, { path, xs, ys, offset: o.offset }]);
            }
          }
          if (xs && ys && w && off)
            bars = (v) =>
              xs.map((x, i) => {
                const c = x + off(v);
                const b = below ? below[i] : undefined;
                return { x0: c - w(v) / 2, x1: c + w(v) / 2, y: b !== undefined ? b + ys[i] : ys[i], value: ys[i], ...(b !== undefined ? { base: b } : {}), ...(es ? { errLo: es.lo[i], errHi: es.hi[i] } : {}) };
              });
        } else {
          const xs = column(`${path}.column`, table, o.column, f.x.dims);
          const from = scalar(`${path}.bins.from`, o.bins?.from, f.x.dims);
          const to = scalar(`${path}.bins.to`, o.bins?.to, f.x.dims);
          const width = scalar(`${path}.bins.width`, o.bins?.width, f.x.dims);
          const yWant: Dims = o.density ? (f.x.dims.map((d) => -d) as unknown as Dims) : NONE;
          if (!dimsEqual(f.y.dims, yWant)) err(path, `直方图的 y 轴应是 ${o.density ? `1/(${describeDims(f.x.dims)})（概率密度）` : '无量纲的计数'}，坐标系的 y 是 ${describeDims(f.y.dims)}`);
          if (xs && from && to && width)
            bars = (v) => {
              const a = from(v);
              const b = to(v);
              const h = width(v);
              const nb = (b - a) / h;
              if (!(h > 0) || !(Math.abs(nb - Math.round(nb)) < 1e-9 * Math.max(1, nb)) || Math.round(nb) < 1) {
                throw new Error(`${path}.bins：(to − from) / width 应是正整数，这里是 ${Number(nb.toPrecision(6))}`);
              }
              const n = Math.round(nb);
              const counts = new Array(n).fill(0);
              const outside: number[] = [];
              xs.forEach((x, i) => {
                // bins are [edge, next edge); the last one includes its right edge
                // a value on an edge belongs to the bin it starts, also when the edges are decimal
                // fractions that binary floating point cannot hold exactly (0.3 with bins of 0.1)
                const q = (x - a) / h;
                const onEdge = Math.abs(q - Math.round(q)) <= 1e-9 * Math.max(1, Math.abs(q));
                let k = onEdge ? Math.round(q) : Math.floor(q);
                // only a value on the last edge itself joins the last bin; anything above it is outside
                if (k === n && onEdge) k = n - 1;
                if (k < 0 || k >= n || !Number.isFinite(x)) outside.push(rowNumber(table, i));
                else counts[k]++;
              });
              if (outside.length) {
                throw new Error(`${path}：有 ${outside.length} 个值落在分箱范围外（第 ${outside.slice(0, 5).join('、')}${outside.length > 5 ? ' …' : ''} 行），请扩大 bins 的 from–to`);
              }
              const scale = o.density ? 1 / (xs.length * h) : 1;
              return counts.map((c, k) => ({ x0: a + k * h, x1: a + (k + 1) * h, y: c * scale }));
            };
        }
        const hatch = o.hatch;
        if (hatch !== undefined && !['/', '\\', '|', '-', 'x', '+'].includes(hatch)) err(`${path}.hatch`, "hatch 写 '/'、'\\\\'、'|'、'-'、'x' 或 '+'");
        const hatchGap = o.hatchSpacing ?? 1.2;
        if (!(typeof hatchGap === 'number' && hatchGap > 0)) err(`${path}.hatchSpacing`, 'hatchSpacing 是阴影线的间距（mm），大于 0');
        if (o.hatchColor !== undefined && !isColour(o.hatchColor)) err(`${path}.hatchColor`, `"${o.hatchColor}" 不是颜色`);
        const hatchColour = colour(o.hatchColor) ?? '#000000';
        let labels: { u: { mul: number; div: number }; format: string; size?: number; position: 'outside' | 'inside' } | null = null;
        if (o.type === 'bars' && o.labels !== undefined) {
          const lb = o.labels;
          if (o.stack !== undefined) err(`${path}.labels`, '堆叠的柱子暂不支持数值标签（每层的值和累计值容易混淆）：请用 label 逐个写');
          const colUnit = table?.columns[o.y]?.unit ?? '';
          let u: { mul: number; div: number } = { mul: 1, div: 1 };
          try {
            const pu = parseUnit(lb?.unit ?? colUnit, { affine: true });
            if (!dimsEqual(pu.dims, f.y.dims)) err(`${path}.labels.unit`, `${lb?.unit} 和柱子数值的 ${describeDims(f.y.dims)} 不一致`);
            u = pu;
          } catch (e) {
            err(`${path}.labels.unit`, e instanceof Error ? e.message : String(e));
          }
          if (lb?.position !== undefined && lb.position !== 'outside' && lb.position !== 'inside') err(`${path}.labels.position`, "position 写 'outside'（柱子外，默认）或 'inside'");
          const vals = table?.columns[o.y]?.values ?? [];
          // default format: the decimals the column is written with (at most 3)
          const dec = Math.min(3, Math.max(0, ...vals.map((x) => (String(x).split('.')[1] ?? '').replace(/e.*$/, '').length)));
          const format = lb?.format ?? `.${dec}f`;
          try {
            formatValue(1, '', format);
          } catch (e) {
            err(`${path}.labels.format`, e instanceof Error ? e.message : String(e));
          }
          labels = { u, format, size: lb?.size, position: lb?.position ?? 'outside' };
        }
        if (bars && base)
          draw = (v, _an, out) => {
            const list = bars!(v);
            const b00 = base(v);
            const hatches: string[] = [];
            const labelAt: { r: (typeof list)[number]; b0: number }[] = [];
            if (f.yLog && !(b00 > 0)) throw new Error(`${path}：对数 y 轴上柱子的底（base）必须是正数`);
            const rects: string[] = [];
            const errs: string[] = [];
            const outside = (v: number, [lo, hi]: [number, number]) => v < lo - 1e-12 * Math.max(Math.abs(lo), Math.abs(hi)) || v > hi + 1e-12 * Math.max(Math.abs(lo), Math.abs(hi));
            for (const [k, r] of list.entries()) {
              const which = `${path}：第 ${k + 1} 根柱子`;
              const b0 = r.base ?? b00;
              if (f.yLog && !(r.y > 0)) throw new Error(`${which}的高度 ≤ 0，不能画在对数轴上`);
              if (f.box) {
                // nothing is cut off quietly: every bar (and its error bar) lies in the range, not in a gap
                if (outside(r.x0, f.xRange!) || outside(r.x1, f.xRange!) || outside(b0, f.yRange!) || outside(r.y, f.yRange!)) {
                  throw new Error(`${which}超出了坐标范围，请调整坐标系的 range`);
                }
                if (f.xBreaks?.some(([p, q]) => r.x0 < q && r.x1 > p)) throw new Error(`${which}跨过了 x 轴的断口`);
                if (inBreak(f.yBreaks, r.y) || inBreak(f.yBreaks, b0)) throw new Error(`${which}的顶端或底端落在 y 轴的断口里`);
                if (r.errLo !== undefined && (outside(r.y - r.errLo, f.yRange!) || outside(r.y + r.errHi!, f.yRange!))) throw new Error(`${which}的误差棒超出了坐标范围`);
                if (r.errLo !== undefined && (inBreak(f.yBreaks, r.y - r.errLo) || inBreak(f.yBreaks, r.y + r.errHi!))) throw new Error(`${which}的误差棒端点落在 y 轴的断口里`);
              }
              const corners: [number, number][] = [[r.x0, b0], [r.x1, b0], [r.x1, r.y], [r.x0, r.y]];
              const shapes = f.box ? piecesOf(f).map((P) => clipPolygon(corners.map((c) => P.toPage(c)), P.box)) : [corners.map((c) => f.toPage(c))];
              for (const pts of shapes) {
                if (pts.length < 3) continue;
                rects.push(polyline(pts, true));
                if (hatch) hatches.push(hatchLines(pts, hatch, hatchGap));
                out.extend(pts, stroke ? stroke.width! / 2 : 0);
              }
              if (labels && r.value !== undefined) labelAt.push({ r, b0 });
              if (r.errLo !== undefined) {
                const xm = (r.x0 + r.x1) / 2;
                const lo = f.toPage([xm, r.y - r.errLo]);
                const hi = f.toPage([xm, r.y + r.errHi!]);
                // the cap across the bar: a quarter of its width on the page, whichever page axis that is
                const ends = [f.toPage([r.x0, r.y]), f.toPage([r.x1, r.y])];
                const cap = Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) / 4;
                const stem = dataPieces(f, [[xm, r.y - r.errLo], [xm, r.y + r.errHi!]]);
                // caps across the stem: horizontal for upright bars, vertical for bars along x
                const upright = Math.abs(hi[0] - lo[0]) <= Math.abs(hi[1] - lo[1]);
                const capAt = (q: [number, number]) => (upright ? `M${n(q[0] - cap)} ${n(q[1])}H${n(q[0] + cap)}` : `M${n(q[0])} ${n(q[1] - cap)}V${n(q[1] + cap)}`);
                errs.push(stem.map((q) => polyline(q)).join('') + capAt(lo) + capAt(hi));
                out.extend([lo, hi], cap);
              }
            }
            out.item({ d: rects.join(''), fill, opacity: o.opacity, stroke: stroke?.stroke ?? 'none', width: stroke?.width });
            if (hatches.length) out.item({ d: hatches.join(''), fill: 'none', stroke: hatchColour, width: 0.35 * PT });
            if (labels)
              for (const { r, b0 } of labelAt) {
                // the bar's end on the page, and the direction from its base towards it
                const xm = (r.x0 + r.x1) / 2;
                const end = f.toPage([xm, r.y]);
                const start = f.toPage([xm, b0]);
                const [dx, dy] = [end[0] - start[0], end[1] - start[1]];
                const upright = Math.abs(dy) >= Math.abs(dx);
                const sgn = upright ? Math.sign(dy) || -1 : Math.sign(dx) || 1;
                const text = formatValue(fromSI(r.value!, labels.u), '', labels.format).replace(/[{}]/g, (c) => c + c);
                const ts: TextStyle = { size: labels.size };
                if (labels.position === 'inside') {
                  // inside, 0.8 mm from the end; ink by contrast with the fill
                  const rgb = [1, 3, 5].map((k) => parseInt(fill.slice(k, k + 2), 16)) as [number, number, number];
                  const ink = /^#[0-9a-f]{6}$/i.test(fill) ? (contrast(rgb, [0, 0, 0]) >= contrast(rgb, [255, 255, 255]) ? '#000000' : '#FFFFFF') : '#000000';
                  const pos: [number, number] = upright ? [end[0], end[1] - sgn * 0.8] : [end[0] - sgn * 0.8, end[1]];
                  const d = upright ? { anchor: 'middle' as const, baseline: sgn < 0 ? ('top' as const) : ('bottom' as const) } : { anchor: sgn > 0 ? ('end' as const) : ('start' as const), baseline: 'middle' as const };
                  const box = drawText(text, v, pos, { ...ts, color: ink }, quietOut, d);
                  const ends = [f.toPage([r.x0, b0]), f.toPage([r.x1, r.y])];
                  const bx = { x0: Math.min(ends[0][0], ends[1][0]), x1: Math.max(ends[0][0], ends[1][0]), y0: Math.min(ends[0][1], ends[1][1]), y1: Math.max(ends[0][1], ends[1][1]) };
                  if (box.x0 < bx.x0 + 0.2 || box.x1 > bx.x1 - 0.2 || box.y0 < bx.y0 + 0.2 || box.y1 > bx.y1 - 0.2) throw new Error(`${path}：数值 "${text}" 放不进它的柱子：改用 position: 'outside'，或减小 labels.size`);
                  drawText(text, v, pos, { ...ts, color: ink }, /^#[0-9a-f]{6}$/i.test(fill) ? onColour(out, fill) : out, d);
                } else {
                  // beyond the end (and beyond its error bar), 0.8 mm out
                  const tip = r.errLo !== undefined ? f.toPage([xm, r.value! < 0 && r.base === undefined ? r.y - r.errLo : r.y + (sgn === (upright ? -1 : 1) ? r.errHi! : -r.errLo)]) : end;
                  const pos: [number, number] = upright ? [end[0], tip[1] + sgn * 0.8] : [tip[0] + sgn * 0.8, end[1]];
                  drawText(text, v, pos, ts, out, upright ? { anchor: 'middle', baseline: sgn < 0 ? 'bottom' : 'top' } : { anchor: sgn > 0 ? 'start' : 'end', baseline: 'middle' });
                }
              }
            if (errs.length) out.item({ ...strokeStyle({ ...(o as unknown as Style), width: (o as { lineWidth?: number }).lineWidth, fill: undefined, stroke: o.stroke ?? 'black' }), d: errs.join(''), fill: 'none' });
          };
        break;
      }
      case 'boxplot': {
        if (f.xLog) err(path, '对数 x 轴上箱子没有固定的宽度；请用线性 x 轴');
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const vals = column(`${path}.column`, table, o.column, f.y.dims);
        const w = positive(`${path}.width`, scalar(`${path}.width`, o.width, f.x.dims));
        const whisker = o.whisker ?? 1.5;
        if (o.whiskerDash !== undefined && !(typeof o.whiskerDash === 'string' && /^\s*\d+(\.\d+)?([\s,]+\d+(\.\d+)?)*\s*$/.test(o.whiskerDash))) err(`${path}.whiskerDash`, "whiskerDash 写虚线的长度（mm），例如 '2 1'");
        if (whisker !== 'range' && !(typeof whisker === 'number' && whisker > 0)) err(`${path}.whisker`, "whisker 是正数（几倍四分位距，默认 1.5）或 'range'（最小值到最大值）");
        // the groups: rows of each name in `by`, in the order of `groups`
        const groups = groupRows(path, o, table, vals);
        const atList = o.at === undefined ? groups.map((_, i) => () => i + 1) : (Array.isArray(o.at) ? o.at : [o.at]).map((e, i) => scalar(`${path}.at[${i}]`, e, f.x.dims));
        if (o.at !== undefined && atList.length !== groups.length) err(`${path}.at`, `有 ${groups.length} 组，at 要写 ${groups.length} 个位置`);
        if (vals && groups.length && w && atList.every(Boolean) && atList.length === groups.length) {
          const stats = groups.map((g) => {
            try {
              return boxStats(g.rows.map((i) => vals[i]), whisker === 'range' ? 'range' : (whisker as number));
            } catch (e) {
              err(path, `组 ${g.name}：${e instanceof Error ? e.message : e}`);
              return null;
            }
          });
          // every value is drawn (box, whisker or outlier): it must be inside the range, not in a gap
          if (f.box) {
            const [ylo, yhi] = f.yRange!;
            const tol = 1e-12 * Math.max(Math.abs(ylo), Math.abs(yhi));
            const bad = vals.flatMap((y, i) => (
              y < ylo - tol || y > yhi + tol ? [`第 ${rowNumber(table, i)} 行（${o.column} = ${table!.columns[o.column].values[i]}）在坐标范围外`] : f.yLog && !(y > 0) ? [`第 ${rowNumber(table, i)} 行 ≤ 0，不能画在对数轴上`] : [])
            );
            if (bad.length) err(path, `${bad.slice(0, 5).join('；')}${bad.length > 5 ? `；另有 ${bad.length - 5} 行` : ''}。请调整坐标系的 range，或检查数据`);
          }
          // quartiles of fewer than 5 values say little: suggest showing the values themselves
          const few = groups.filter((g) => g.rows.length < 5);
          const shown = Object.values(asset.objects ?? {}).some((x) => x.type === 'points' && (x as { frame?: string }).frame === o.frame && (x as { data?: string }).data?.split('·')[0] === String(o.data).split('·')[0]);
          if (few.length && !shown) {
            const nt = `箱线图 ${path.replace(/^objects\./, '')}：${few.map((g) => `${g.name ?? '这一组'}只有 ${g.rows.length} 个值`).join('，')}（少于 5 个），四分位数代表不了分布，建议把每个值画成点（points），或同时画出`;
            if (!notes.includes(nt)) notes.push(nt);
          }
          const R = ((o.size ?? 2.6) * PT) / 2;
          const showOutliers = o.outliers ?? true;
          if (typeof showOutliers !== 'boolean') err(`${path}.outliers`, 'outliers 写 true 或 false');
          // the same values also drawn as points in this frame: an outlier would be drawn twice
          const nOut = stats.reduce((k, b) => k + (b ? b.outliers.length : 0), 0);
          if (showOutliers && nOut) {
            const twins = Object.entries(asset.objects ?? {}).filter(([, x]) => {
              const q = x as DiagramObject;
              return q.type === 'points' && q.data === o.data && q.y === o.column && !q.residual && (q.frame ?? 'page') === (o.frame ?? 'page');
            });
            if (twins.length)
              notes.push(`箱线图 ${path.replace(/^objects\./, '')} 的 ${nOut} 个离群点也在散点 ${twins.map(([k]) => k).join('、')} 里画了，会出现两次：给箱线图写 outliers: false`);
          }
          // colours per group: outline (colors) and fill (fills), each naming every group
          const perGroup = (key: 'colors' | 'fills') => {
            const m = (o as { colors?: Record<string, string>; fills?: Record<string, string>; })[key];
            if (m === undefined) return null;
            const names = groups.map((g) => g.name);
            const missing = names.filter((g) => !(g in m));
            const extra = Object.keys(m).filter((g) => !names.includes(g));
            if (missing.length || extra.length) err(`${path}.${key}`, `${missing.length ? `没有给组 ${missing.join('、')} 颜色` : ''}${missing.length && extra.length ? '；' : ''}${extra.length ? `没有组 ${extra.join('、')}` : ''}`);
            return m;
          };
          const strokes = perGroup('colors');
          const fills = perGroup('fills');
          if (stats.every(Boolean))
            draw = (v, _an, out) => {
              const half = w(v) / 2;
              let rects: string[] = [];
              let lines: string[] = [];
              // with whiskerDash, the whisker stems on their own (dashed), the caps staying with the solid lines
              let whisk: string[] = [];
              let meds: string[] = [];
              let dots: string[] = [];
              // with colours per group, each group is drawn as its own items
              const flush = (gi: number | null) => {
                const sk = gi !== null && strokes ? { stroke: colour(strokes[groups[gi].name]) } : {};
                const fill = gi !== null && fills ? colour(fills[groups[gi].name]) : colour(o.fill);
                out.item({ ...st, ...sk, d: rects.join(''), fill: fill ?? 'none' });
                out.item({ ...st, ...sk, d: lines.join(''), fill: 'none' });
                if (whisk.length) out.item({ ...st, ...sk, d: whisk.join(''), fill: 'none', dash: o.whiskerDash });
                whisk = [];
                out.item({ ...st, ...sk, d: meds.join(''), fill: 'none', width: st.width! * 2 });
                if (dots.length) out.item({ ...st, ...sk, d: dots.join(''), fill: 'none' });
                rects = [];
                lines = [];
                meds = [];
                dots = [];
              };
              stats.forEach((b, gi) => {
                const x = atList[gi]!(v);
                if (f.box) {
                  const [xlo, xhi] = f.xRange!;
                  if (x - half < xlo || x + half > xhi) throw new Error(`${path}：组 ${groups[gi].name} 的箱子超出了 x 范围`);
                  if (f.xBreaks?.some(([p, q]) => x - half < q && x + half > p)) throw new Error(`${path}：组 ${groups[gi].name} 的箱子跨过了 x 轴的断口`);
                  for (const y of [b!.q1, b!.median, b!.q3, b!.low, b!.high]) {
                    if (inBreak(f.yBreaks, y)) throw new Error(`${path}：组 ${groups[gi].name} 的四分位数或须端落在 y 轴的断口里`);
                  }
                }
                const corners: [number, number][] = [[x - half, b!.q1], [x + half, b!.q1], [x + half, b!.q3], [x - half, b!.q3]];
                const shapes = f.box ? piecesOf(f).map((P) => clipPolygon(corners.map((c) => P.toPage(c)), P.box)) : [corners.map((c) => f.toPage(c))];
                for (const sh of shapes) if (sh.length >= 3) rects.push(polyline(sh, true));
                const seg = (a: [number, number], c: [number, number]) => (f.box ? dataPieces(f, [a, c]) : [[f.toPage(a), f.toPage(c)]]);
                for (const q of seg([x - half, b!.median], [x + half, b!.median])) meds.push(polyline(q));
                for (const q of [...seg([x, b!.q3], [x, b!.high]), ...seg([x, b!.q1], [x, b!.low])]) (o.whiskerDash ? whisk : lines).push(polyline(q));
                for (const y of [b!.low, b!.high]) for (const q of seg([x - half / 2, y], [x + half / 2, y])) lines.push(polyline(q));
                if (showOutliers) for (const i of b!.outliers) {
                  const y = vals[groups[gi].rows[i]];
                  const [px, py] = f.toPage([x, y]);
                  dots.push(`M${n(px - R)} ${n(py)}A${n(R)} ${n(R)} 0 1 0 ${n(px + R)} ${n(py)}A${n(R)} ${n(R)} 0 1 0 ${n(px - R)} ${n(py)}Z`);
                  out.extend([[px - R, py - R], [px + R, py + R]]);
                }
                out.extend([f.toPage([x - half, b!.low]), f.toPage([x + half, b!.high])], st.width!);
                if (strokes || fills) flush(gi);
              });
              if (!(strokes || fills)) flush(null);
            };
        }
        break;
      }
      case 'summary': {
        if (f.xLog) err(path, '对数 x 轴上横线没有固定的宽度；请用线性 x 轴');
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const vals = column(`${path}.column`, table, o.column, f.y.dims);
        const w = positive(`${path}.width`, scalar(`${path}.width`, o.width, f.x.dims));
        const STATS = ['mean-sd', 'mean-sem', 'mean-ci95', 'median-iqr'];
        if (!STATS.includes(o.stat)) err(`${path}.stat`, `stat 写 ${STATS.join('、')} 之一（图注里要写明是哪一种）`);
        const groups = groupRows(path, o, table, vals);
        const atList = o.at === undefined ? groups.map((_, i) => () => i + 1) : (Array.isArray(o.at) ? o.at : [o.at]).map((e, i) => scalar(`${path}.at[${i}]`, e, f.x.dims));
        if (o.at !== undefined && atList.length !== groups.length) err(`${path}.at`, `有 ${groups.length} 组，at 要写 ${groups.length} 个位置`);
        // centre, low and high of each group
        const marks = vals
          ? groups.map((g) => {
              const xs = g.rows.map((i) => vals[i]);
              const k = xs.length;
              if (o.stat === 'median-iqr') {
                if (!k) return ( err(path, `组 ${g.name} 没有数据`), null);
                const sorted = [...xs].sort((a, b) => a - b);
                return { mid: quantile7(sorted, 0.5), lo: quantile7(sorted, 0.25), hi: quantile7(sorted, 0.75) };
              }
              if (k < 2) return ( err(path, `组 ${g.name} 只有 ${k} 个值，算不出标准差`), null);
              const mean = xs.reduce((a, b) => a + b, 0) / k;
              const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (k - 1));
              const half = o.stat === 'mean-sd' ? sd : o.stat === 'mean-sem' ? sd / Math.sqrt(k) : (studentQuantile(0.975, k - 1) * sd) / Math.sqrt(k);
              return { mid: mean, lo: mean - half, hi: mean + half };
            })
          : [];
        let strokes: Record<string, string> | undefined;
        if (o.colors !== undefined) {
          const names = groups.map((g) => g.name);
          const missing = names.filter((g) => !(g in o.colors!));
          const extra = Object.keys(o.colors).filter((g) => !names.includes(g));
          if (missing.length || extra.length) err(`${path}.colors`, `${missing.length ? `没有给组 ${missing.join('、')} 颜色` : ''}${missing.length && extra.length ? '；' : ''}${extra.length ? `没有组 ${extra.join('、')}` : ''}`);
          strokes = o.colors;
        }
        if (vals && groups.length && w && atList.every(Boolean) && atList.length === groups.length && marks.every(Boolean)) {
          if (f.box) {
            const [ylo, yhi] = f.yRange!;
            const tol = 1e-12 * Math.max(Math.abs(ylo), Math.abs(yhi));
            marks.forEach((m, gi) => {
              if (m!.lo < ylo - tol || m!.hi > yhi + tol) err(path, `组 ${groups[gi].name} 的范围 ${m!.lo} … ${m!.hi}（SI）超出了 y 轴范围`);
              else if (f.yLog && !(m!.lo > 0)) err(path, `组 ${groups[gi].name} 的下端 ≤ 0，不能画在对数轴上`);
            });
          }
          // `bars: true`: a bar from the axis (0, or the bottom of a log axis) to the centre value under each
          // whisker (a bar chart of means or medians computed from the rows)
          if (o.bars !== undefined && typeof o.bars !== 'boolean') err(`${path}.bars`, 'bars 写 true（画成柱子）');
          if (o.bars && f.box) {
            const [ylo, yhi] = f.yRange!;
            const b0 = f.yLog ? ylo : 0;
            if (!f.yLog && (b0 < Math.min(ylo, yhi) || b0 > Math.max(ylo, yhi))) err(path, '柱子从 0 画起，0 要在 y 轴范围内');
          }
          let fills: Record<string, string> | undefined;
          if (o.fills !== undefined) {
            const names = groups.map((g) => g.name);
            const missing = names.filter((g) => !(g in o.fills!));
            if (missing.length) err(`${path}.fills`, `没有给组 ${missing.join('、')} 填充色`);
            fills = o.fills;
          }
          draw = (v, _an, out) => {
            const half = w(v) / 2;
            const seg = (a: [number, number], c: [number, number]) => (f.box ? dataPieces(f, [a, c]) : [[f.toPage(a), f.toPage(c)]]);
            if (o.bars) {
              const b0 = f.yLog ? f.yRange![0] : 0;
              marks.forEach((m, gi) => {
                const x = atList[gi]!(v);
                const corners: [number, number][] = [[x - half, b0], [x + half, b0], [x + half, m!.mid], [x - half, m!.mid]];
                const shapes = f.box ? piecesOf(f).map((P) => clipPolygon(corners.map((c) => P.toPage(c)), P.box)) : [corners.map((c) => f.toPage(c))];
                const fl = colour(fills?.[groups[gi].name] ?? o.fill) ?? '#BBBBBB';
                for (const sh of shapes) if (sh.length >= 3) out.item({ d: polyline(sh, true), fill: fl, stroke: o.stroke ? st.stroke : 'none', width: st.width });
                out.extend(corners.map((c) => f.toPage(c)), 0);
              });
            }
            let d: string[] = [];
            const flush = (gi: number | null) => {
              const sk = gi !== null && strokes ? { stroke: colour(strokes[groups[gi].name]) } : {};
              out.item({ ...st, ...sk, d: d.join(''), fill: 'none' });
              d = [];
            };
            marks.forEach((m, gi) => {
              const x = atList[gi]!(v);
              if (f.box) {
                const [xlo, xhi] = f.xRange!;
                if (x - half < xlo || x + half > xhi) throw new Error(`${path}：组 ${groups[gi].name} 的横线超出了 x 范围`);
                for (const y of [m!.mid, m!.lo, m!.hi]) if (inBreak(f.yBreaks, y)) throw new Error(`${path}：组 ${groups[gi].name} 的端点落在 y 轴的断口里`);
              }
              // the centre line (the bar's top shows it when drawn as bars)
              if (!o.bars) for (const q of seg([x - half, m!.mid], [x + half, m!.mid])) d.push(polyline(q));
              for (const q of seg([x, m!.lo], [x, m!.hi])) d.push(polyline(q));
              for (const y of [m!.lo, m!.hi]) for (const q of seg([x - half / 2, y], [x + half / 2, y])) d.push(polyline(q));
              out.extend([f.toPage([x - half, m!.lo]), f.toPage([x + half, m!.hi])], st.width!);
              if (strokes) flush(gi);
            });
            if (!strokes) flush(null);
          };
        }
        break;
      }
      case 'significance': {
        // tests and bracket placement: significance.ts
        const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
        const sig = compileSignificance({
          id: path.replace(/^objects\./, ''),
          path,
          o,
          f,
          deps,
          st,
          asset,
          tables,
          err,
          column: (p, table, col) => column(p, table, col, f.y.dims),
          xValue: (p, e) => scalar(p, e, f.x.dims),
          drawText: (text, v, at, ts, out, d) => drawText(text.replace(/[{}]/g, (ch) => ch + ch), v, at, ts, out as Out, d),
          measureText: (text, v, ts) => drawText(text.replace(/[{}]/g, (ch) => ch + ch), v, [0, 0], ts, quiet, { anchor: 'middle', baseline: 'bottom' }),
          drawn: () => liveScene && { items: liveScene.items, texts: liveScene.texts ?? [] },
          texts,
          registry: sigRegistry,
        });
        if (sig) draw = sig as Draw;
        break;
      }
      case 'letters':
      case 'groupText': {
        if (!f.box) {
          err(path, '要画在数据坐标系（frame({ box, x, y })）里');
          break;
        }
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const vals = column(`${path}.column`, table, o.column, f.y.dims);
        const groups = groupRows(path, o, table, vals);
        const atList = o.at === undefined ? groups.map((_, i) => () => i + 1) : (Array.isArray(o.at) ? o.at : []).map((e, i) => scalar(`${path}.at[${i}]`, e, f.x.dims));
        if (o.at !== undefined && atList.length !== groups.length) err(`${path}.at`, `有 ${groups.length} 组，at 要写 ${groups.length} 个位置`);
        if (!vals || !groups.length || !atList.every(Boolean) || atList.length !== groups.length) break;
        const ts: TextStyle = {
          size: o.size,
          weight: o.weight,
          family: o.family,
          color: o.color
        };
        const col = table!.columns[o.column];
        const u = parseUnit(col.unit, { affine: true });
        if (o.type === 'letters') {
          const test = o.test ?? 'welch';
          if (!['welch', 'student', 'mannwhitney'].includes(test)) err(`${path}.test`, "test 写 'welch'（默认）、'student' 或 'mannwhitney'");
          const alpha = o.alpha ?? 0.05;
          if (!(typeof alpha === 'number' && alpha > 0 && alpha < 1)) err(`${path}.alpha`, 'alpha 是显著性水平，0 到 1 之间（默认 0.05）');
          const pairs: [number, number][] = [];
          for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) pairs.push([i, j]);
          if (pairs.length > 1 && o.adjust === undefined) err(`${path}.adjust`, `${groups.length} 组两两比较 ${pairs.length} 次，要写 adjust（'holm'、'bonferroni'、'bh'，或确有理由时 'none'）`);
          const adjust = o.adjust ?? 'none';
          let results: TestResult[] = [];
          try {
            results = pairs.map(([i, j]) =>
              runTest(
                test,
                groups[i].rows.map((r) => vals[r]),
                groups[j].rows.map((r) => vals[r])
              )
            );
          } catch (e) {
            err(path, e instanceof TestError ? e.message : String(e));
            break;
          }
          let ps: number[];
          try {
            ps = adjustP(
              results.map((r) => r.p),
              adjust
            );
          } catch (e) {
            err(`${path}.adjust`, e instanceof TestError ? e.message : String(e));
            break;
          }
          const differ = pairs.filter((_, k) => ps[k] < alpha);
          const lettersOf = compactLetters(groups.length, differ);
          const method = methodText(test, 'two-sided', adjust, pairs.length, results);
          const values = {
            method: `${method.en}; groups sharing a letter do not differ (P ≥ ${alpha})`,
            method_en: `${method.en}; groups sharing a letter do not differ (P ≥ ${alpha})`,
            method_zh: `${method.zh}；有相同字母的组之间差异不显著（P ≥ ${alpha}）`
          };
          sigRegistry.set(path.replace(/^objects\./, ''), values);
          texts.push(...Object.values(values), ...lettersOf);
          const yAt = o.y === undefined ? null : scalar(`${path}.y`, o.y, f.y.dims);
          const gap = o.gap ?? 1.5;
          if (!(typeof gap === 'number' && gap >= 0)) err(`${path}.gap`, 'gap 是字母离最高值的距离（mm）');
          draw = (v, _an, out) => {
            groups.forEach((g, i) => {
              const x = atList[i]!(v);
              const top = Math.max(...g.rows.map((r) => vals[r]));
              const [px, py] = f.toPage([x, yAt ? yAt(v) : top]);
              drawText(lettersOf[i], v, [px, yAt ? py : py - gap], ts, out, {
                anchor: 'middle',
                baseline: yAt ? 'middle' : 'bottom'
              });
            });
          };
          break;
        }
        // groupText: placeholders per group
        const yAt = scalar(`${path}.y`, o.y, f.y.dims);
        if (typeof o.text !== 'string') {
          err(`${path}.text`, "text 写每组的文字，例如 'n = {n}'");
          break;
        }
        const KEYS = ['n', 'mean', 'median', 'sd', 'min', 'max'];
        const unknown = [...o.text.matchAll(/\{([^{}:]+)(?::([^{}]*))?\}/g)].filter((m) => !KEYS.includes(m[1].trim()));
        if (unknown.length) err(`${path}.text`, `不认识的占位符 ${unknown.map((m) => m[0]).join('、')}：可用 {n}、{mean}、{median}、{sd}、{min}、{max}（可加格式，如 {mean:.1f}）`);
        let lines: string[];
        try {
          lines = groups.map((g) => {
            const xs = g.rows.map((r) => fromSI(vals[r], u));
            const srt = [...xs].sort((a, b) => a - b);
            const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
            const m = srt.length;
            const st: Record<string, number> = {
              n: xs.length,
              mean,
              median: m % 2 ? srt[(m - 1) / 2] : (srt[m / 2 - 1] + srt[m / 2]) / 2,
              sd: xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (xs.length - 1)) : NaN,
              min: srt[0],
              max: srt[m - 1]
            };
            return o.text.replace(/\{([^{}:]+)(?::([^{}]*))?\}/g, (_w, k: string, fmt?: string) => {
              const key = k.trim();
              if (!(key in st)) return _w;
              if (key === 'sd' && !Number.isFinite(st.sd)) throw new Error(`${path}：组 ${g.name} 只有一行，没有标准差`);
              return formatValue(st[key], '', fmt ?? (key === 'n' ? '.0f' : '.3g')).replace(/[{}]/g, (c) => c + c);
            });
          });
        } catch (e) {
          err(path, e instanceof Error ? e.message : String(e));
          break;
        }
        texts.push(...lines);
        if (yAt)
          draw = (v, _an, out) => {
            groups.forEach((_g, i) => {
              const [px, py] = f.toPage([atList[i]!(v), yAt(v)]);
              drawLines(lines[i], v, [px, py], ts, out, {
                anchor: 'middle',
                baseline: 'middle'
              });
            });
          };
        break;
      }
      case 'survival': {
        if (!f.box) {
          err(path, '生存曲线要画在数据坐标系（frame({ box, x, y })）里');
          break;
        }
        if (f.yLog || f.xLog) err(path, '生存曲线要用线性坐标轴');
        if (!dimsEqual(f.y.dims, NONE)) err(`${path}.frame`, `y 轴是生存概率（无量纲，可写 %），这里是 ${describeDims(f.y.dims)}`);
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const ts = column(`${path}.time`, table, o.time, f.x.dims);
        const ev = column(`${path}.event`, table, o.event, NONE);
        const groups = ts ? groupRows(path, { by: o.by, groups: o.groups, column: o.time }, table, ts) : [];
        const strokes = groups.map((g) => {
          if (o.by === undefined) return strokeStyle(o).stroke;
          const c = o.colors?.[g.name];
          if (c === undefined) {
            err(`${path}.colors`, `没有给组 ${g.name} 颜色`);
            return '#000000';
          }
          if (!isColour(c)) err(`${path}.colors.${g.name}`, `"${c}" 不是颜色`);
          return colour(c) ?? '#000000';
        });
        if (o.censorMarks !== undefined && typeof o.censorMarks !== 'boolean') err(`${path}.censorMarks`, 'censorMarks 写 true 或 false');
        if (!ts || !ev || !groups.length) break;
        const badEv = ev.findIndex((e) => e !== 0 && e !== 1);
        if (badEv >= 0) {
          err(`${path}.event`, `第 ${rowNumber(table, badEv)} 行的事件标记不是 0 或 1（1 表示发生事件，0 表示删失）`);
          break;
        }
        const badT = ts.findIndex((t) => !(t >= 0));
        if (badT >= 0) {
          err(`${path}.time`, `第 ${rowNumber(table, badT)} 行的时间是负数`);
          break;
        }
        let curves: { km: ReturnType<typeof kaplanMeier>; last: number }[];
        try {
          curves = groups.map((g) => ({
            km: kaplanMeier(
              g.rows.map((i) => ts[i]),
              g.rows.map((i) => ev[i])
            ),
            last: Math.max(...g.rows.map((i) => ts[i]))
          }));
        } catch (e) {
          err(path, e instanceof SurvivalError ? e.message : String(e));
          break;
        }
        if (groups.length >= 2) {
          try {
            const lr = logRank(
              groups.map((g) => ({
                time: g.rows.map((i) => ts[i]),
                event: g.rows.map((i) => ev[i])
              }))
            );
            const values = {
              p: formatP(lr.p),
              chi2: lr.chi2.toFixed(2),
              df: String(lr.df),
              method: 'log-rank test',
              method_en: 'log-rank test',
              method_zh: 'log-rank 检验'
            };
            sigRegistry.set(String(path.replace(/^objects\./, '')), values);
            texts.push(...Object.values(values));
          } catch (e) {
            err(path, e instanceof SurvivalError ? e.message : String(e));
          }
        }
        const [xlo, xhi] = f.xRange!;
        const late = curves.findIndex((c) => c.last > xhi + 1e-12 * Math.abs(xhi));
        if (late >= 0) err(path, `组 ${groups[late].name} 的时间到 ${fmtSI(curves[late].last)}（SI），超出了 x 轴范围`);
        if (xlo > 0) err(path, '生存曲线从 t = 0 画起，x 轴范围要包含 0');
        const [ylo, yhi] = f.yRange!;
        if (ylo > 0 || yhi < 1) err(`${path}.frame`, 'y 轴范围要包含 0 到 1（或 0 % 到 100 %）');
        const st = strokeStyle(o);
        draw = (_v, _an, out) => {
          curves.forEach(({ km, last }, gi) => {
            // the step line: S = 1 until the first event, each drop at its event time, flat to the last row
            const pts: [number, number][] = [[0, 1]];
            let s = 1;
            km.times.forEach((t, i) => {
              pts.push([t, s], [t, km.survival[i]]);
              s = km.survival[i];
            });
            pts.push([last, s]);
            const pieces = dataPieces(f, pts);
            out.item({
              ...st,
              stroke: strokes[gi],
              d: pieces.map((p) => polyline(p)).join(''),
              fill: 'none'
            });
            pieces.forEach((p) => (out.extend(p, st.width! / 2), out.path(p)));
            if (o.censorMarks !== false && km.censored.length) {
              const marks = km.censored.map(({ t, s: sc }) => {
                const [x, y] = f.toPage([t, sc]);
                return polyline([
                  [x, y - 0.6],
                  [x, y + 0.6]
                ]);
              });
              out.item({
                ...st,
                stroke: strokes[gi],
                d: marks.join(''),
                fill: 'none'
              });
            }
          });
        };
        break;
      }
      case 'pie':
      case 'pies': {
        // slice angles on the page (radians, counter-clockwise from +x with y up): a share s of the whole
        // turns by 2π·s from `start`, clockwise unless told otherwise
        const start = o.start === undefined ? () => Math.PI / 2 : scalar(`${path}.start`, o.start, NONE);
        if (o.direction !== undefined && o.direction !== 'clockwise' && o.direction !== 'counterclockwise') err(`${path}.direction`, "direction 写 'clockwise'（顺时针，默认）或 'counterclockwise'");
        const sign = o.direction === 'counterclockwise' ? 1 : -1;
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const st = strokeStyle(o);
        /** One slice of a disc or ring as path data, from angle a to b (b − a with the slice's sign); a whole turn is a circle. */
        const slice = (c: [number, number], R: number, r0: number, a: number, b: number) => {
          const P = (ang: number, rad: number): [number, number] => [c[0] + rad * Math.cos(ang), c[1] - rad * Math.sin(ang)];
          const whole = Math.abs(b - a) >= 2 * Math.PI - 1e-12;
          // SVG's sweep flag 1 turns clockwise on the page (y down): our clockwise is a decreasing angle
          const sweep = b < a ? 1 : 0;
          const large = Math.abs(b - a) > Math.PI ? 1 : 0;
          const pt = (q: [number, number]) => `${n(q[0])} ${n(q[1])}`;
          if (whole) {
            const ring = (rad: number, sw: number) => `M${pt(P(a, rad))}A${n(rad)} ${n(rad)} 0 1 ${sw} ${pt(P(a + Math.PI, rad))}A${n(rad)} ${n(rad)} 0 1 ${sw} ${pt(P(a, rad))}Z`;
            return ring(R, 1) + (r0 > 0 ? ring(r0, 0) : '');
          }
          if (r0 > 0) return `M${pt(P(a, R))}A${n(R)} ${n(R)} 0 ${large} ${sweep} ${pt(P(b, R))}L${pt(P(b, r0))}A${n(r0)} ${n(r0)} 0 ${large} ${1 - sweep} ${pt(P(a, r0))}Z`;
          return `M${pt(c)}L${pt(P(a, R))}A${n(R)} ${n(R)} 0 ${large} ${sweep} ${pt(P(b, R))}Z`;
        };
        const fillOf = (name: string, where: string) => {
          const c = o.fills?.[name];
          if (c === undefined) {
            err(`${path}.fills`, `没有给${where} ${name} 填充色`);
            return '#BBBBBB';
          }
          if (!isColour(c)) err(`${path}.fills.${name}`, `"${c}" 不是颜色`);
          return colour(c) ?? '#BBBBBB';
        };
        if (!o.fills || typeof o.fills !== 'object') err(`${path}.fills`, "要给每一块写填充色：fills: { a: 'blue', … }");
        if (o.type === 'pie') {
          const at = point(`${path}.at`, o.at, f, deps);
          if (!(typeof o.r === 'number' && o.r > 0)) err(`${path}.r`, 'r 是半径（mm），大于 0');
          const hole = o.hole ?? 0;
          if (!(typeof hole === 'number' && hole >= 0 && hole <= 0.9)) err(`${path}.hole`, 'hole 是中间空心的比例（0–0.9 倍半径）');
          const vals = column(`${path}.column`, table, o.column, NONE);
          const groups = groupRows(path, o, table, vals);
          for (const g of groups) if (g.rows.length !== 1) err(`${path}.by`, `组 ${g.name} 有 ${g.rows.length} 行：饼图每一块对应一行`);
          const fills = groups.map((g) => fillOf(g.name, '组'));
          const lbl = o.labels;
          if (lbl !== undefined && !(lbl && (lbl.show === 'percent' || lbl.show === 'value'))) err(`${path}.labels`, "labels 写 { show: 'percent' 或 'value', format, size }");
          if (lbl?.format !== undefined) {
            try {
              formatValue(1, '', lbl.format);
            } catch (e) {
              err(`${path}.labels.format`, e instanceof Error ? e.message : String(e));
            }
          }
          if (vals && at && start && groups.length && groups.every((g) => g.rows.length === 1)) {
            const v0 = groups.map((g) => vals[g.rows[0]]);
            const neg = groups.findIndex((_, i) => v0[i] < 0);
            if (neg >= 0) err(path, `组 ${groups[neg].name}（第 ${rowNumber(table, groups[neg].rows[0])} 行）是负数：饼图的每一块不能小于 0`);
            const total = v0.reduce((a, b) => a + b, 0);
            if (!(total > 0)) err(path, '各块的和要大于 0');
            draw = (v, an, out) => {
              const c = at(v, an);
              const R = o.r;
              const r0 = hole * R;
              let ang = start(v);
              groups.forEach((g, i) => {
                const span = (2 * Math.PI * v0[i]) / total;
                const a = ang;
                const b = ang + sign * span;
                ang = b;
                const mid = (a + b) / 2;
                const arcMid: [number, number] = [c[0] + R * Math.cos(mid), c[1] - R * Math.sin(mid)];
                out.anchor(`s${i + 1}`, arcMid);
                if (span === 0) return;
                out.item({
                  d: slice(c, R, r0, a, b),
                  fill: fills[i],
                  stroke: o.stroke ? st.stroke : 'none',
                  width: st.width
                });
                if (lbl) {
                  const share = v0[i] / total;
                  const num =
                    lbl.show === 'percent'
                      ? share * 100
                      : fromSI(
                          v0[i],
                          parseUnit(table!.columns[o.column].unit, {
                            affine: true
                          })
                        );
                  const text = (formatValue(num, '', lbl.format ?? (lbl.show === 'percent' ? '.0f' : `.${decimalsFor(niceStep(0, Math.max(...v0)))}f`)) + (lbl.show === 'percent' ? '%' : '')).replace(/[{}]/g, (x) => x + x);
                  const rgb = [1, 3, 5].map((k) => parseInt(fills[i].slice(k, k + 2), 16)) as [number, number, number];
                  const ink = contrast(rgb, [0, 0, 0]) >= contrast(rgb, [255, 255, 255]) ? '#000000' : '#FFFFFF';
                  const rad = r0 > 0 ? (r0 + R) / 2 : R * 0.62;
                  const pos: [number, number] = [c[0] + rad * Math.cos(mid), c[1] - rad * Math.sin(mid)];
                  const ts: TextStyle = {
                    size: lbl.size ?? (style.textSize ?? 9) - 1,
                    color: ink
                  };
                  const box = drawText(text, v, pos, ts, quietOut, {
                    anchor: 'middle',
                    baseline: 'middle'
                  });
                  // every corner inside the slice, 0.2 mm from its edges
                  const inSlice = ([x, y]: [number, number]) => {
                    const dx = x - c[0];
                    const dy = c[1] - y;
                    const d = Math.hypot(dx, dy);
                    if (d > R - 0.2 || d < r0 + 0.2) return false;
                    if (span >= 2 * Math.PI - 1e-12) return true;
                    let t = Math.atan2(dy, dx) - a;
                    t = sign < 0 ? -t : t;
                    t = ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
                    if (t > span) return false;
                    // distance to each straight edge (the rays at angles a and b)
                    const edge = (ea: number) => Math.abs(dx * Math.sin(ea) - dy * Math.cos(ea));
                    return edge(a) >= 0.2 && edge(b) >= 0.2;
                  };
                  const corners: [number, number][] = [
                    [box.x0, box.y0],
                    [box.x1, box.y0],
                    [box.x1, box.y1],
                    [box.x0, box.y1]
                  ];
                  if (!corners.every(inSlice)) throw new Error(`${path}：组 ${g.name}（${text}）的数字放不进它那一块：减小 labels.size、加大 r，或去掉 labels`);
                  drawText(text, v, pos, ts, onColour(out, fills[i]), {
                    anchor: 'middle',
                    baseline: 'middle'
                  });
                }
              });
              out.extend(
                [
                  [c[0] - R, c[1] - R],
                  [c[0] + R, c[1] + R]
                ],
                st.width! / 2
              );
            };
          }
          break;
        }
        // pies: one at each row of the frame
        const xs = column(`${path}.x`, table, o.x, f.x.dims);
        const ys = column(`${path}.y`, table, o.y, f.y.dims);
        if (!Array.isArray(o.parts) || !o.parts.length) err(`${path}.parts`, "parts 列出各块的数值列，例如 parts: ['a', 'b', 'c']");
        const parts = (o.parts ?? []).map((pc, i) => column(`${path}.parts[${i}]`, table, pc, NONE));
        const fills = (o.parts ?? []).map((pc) => fillOf(pc, '列'));
        if ((o.r === undefined) === (o.sizeBy === undefined)) err(path, '写 r（统一半径，mm）或 sizeBy（按面积表示一列的大小），只写一个');
        if (o.r !== undefined && !(typeof o.r === 'number' && o.r > 0)) err(`${path}.r`, 'r 是半径（mm），大于 0');
        let radius: ((i: number, v: Values) => number) | null = o.r !== undefined ? () => o.r! : null;
        if (o.sizeBy !== undefined) {
          const sb = o.sizeBy;
          const sv =
            sb &&
            column(
              `${path}.sizeBy.column`,
              table,
              sb.column,
              (() => {
                try {
                  return parseUnit(table?.columns[sb.column]?.unit ?? '', {
                    affine: true
                  }).dims;
                } catch {
                  return NONE;
                }
              })()
            );
          const ref = sb && sv && scalar(`${path}.sizeBy.value`, sb.value, parseUnit(table!.columns[sb.column].unit, { affine: true }).dims);
          if (!(sb && typeof sb.r === 'number' && sb.r > 0)) err(`${path}.sizeBy.r`, 'sizeBy.r 是 value 对应的半径（mm）');
          if (sv) {
            const neg = sv.findIndex((x) => !(x >= 0));
            if (neg >= 0) err(`${path}.sizeBy.column`, `第 ${rowNumber(table, neg)} 行小于 0：面积不能是负数`);
          }
          // area in proportion to the column: r = r_ref · √(value / value_ref)
          if (sv && ref) radius = (i, v) => sb.r * Math.sqrt(sv[i] / ref(v));
        }
        if (xs && ys && parts.every(Boolean) && start && radius) {
          const sums = xs.map((_, i) => parts.reduce((s2, col) => s2 + col![i], 0));
          const bad = xs.findIndex((_, i) => parts.some((col) => col![i] < 0) || !(sums[i] > 0));
          if (bad >= 0) err(path, `第 ${rowNumber(table, bad)} 行：各块不能小于 0，和要大于 0`);
          draw = (v, _an, out) => {
            // each pie whole, in row order: a later pie covers an earlier one where they overlap
            xs.forEach((x, i) => {
              const c = f.toPage([x, ys[i]]);
              if (f.box && (c[0] < f.box.x0 - 1e-9 || c[0] > f.box.x1 + 1e-9 || c[1] < f.box.y0 - 1e-9 || c[1] > f.box.y1 + 1e-9)) throw new Error(`${path}：第 ${rowNumber(table, i)} 行在坐标范围外`);
              const R = radius!(i, v);
              if (!(R > 0)) return;
              let ang = start(v);
              parts.forEach((col, k) => {
                const span = (2 * Math.PI * col![i]) / sums[i];
                const a = ang;
                ang += sign * span;
                if (span > 0)
                  out.item({
                    d: slice(c, R, 0, a, ang),
                    fill: fills[k],
                    stroke: 'none'
                  });
              });
              if (o.stroke !== undefined)
                out.item({
                  ...st,
                  d: slice(c, R, 0, 0, 2 * Math.PI),
                  fill: 'none'
                });
              out.extend(
                [
                  [c[0] - R, c[1] - R],
                  [c[0] + R, c[1] + R]
                ],
                st.width! / 2
              );
            });
          };
        }
        break;
      }
      case 'heatmap': {
        if (!f.box) {
          err(path, '热图要画在数据坐标系（frame({ box, x, y })）里');
          break;
        }
        if (f.pieces) {
          err(path, '热图不能画在断轴的坐标系里');
          break;
        }
        const scale = scaleOf(path, o);
        const ext = extendOf(`${path}.extend`, o.extend);
        const zr = heatRange(path, o);
        const missing = o.missing;
          if (missing !== undefined && missing !== 'none' && !isColour(missing)) err(`${path}.missing`, `"${missing}" 不是颜色：缺值的格子写一种颜色，或 'none'（留空）`);
          if (o.step !== undefined && o.data === undefined) err(`${path}.step`, 'step 只用于数据热图（data、x、y、z）');
        const labels = heatLabels(`${path
        }.labels`, o.labels, zr);
        // values of the cells, row by row: { rect in page mm, value in SI; hole: no data there }
        let cells:
          | ((v: Values) => { r: [number, number, number, number]; z: number; at: string;
              hole?: boolean; }[]) | null = null;
        if (o.fn !== undefined) {
          const [vx, vy] = o.vars ?? ['x', 'y'];
          const e = exprOf(`${path}.fn`, o.fn, { [vx]: f.x.dims, [vy]: f.y.dims }, zr?.dims ?? null, vx, vy);
          const [nx, ny] = o.cells ?? [96, 72];
          if (!(Number.isInteger(nx) && Number.isInteger(ny) && nx > 0 && ny > 0 && nx * ny <= 250_000)) err(`${path}.cells`, 'cells 应是两个正整数，总数不超过 25 万');
          else if (e) {
            const B = f.box;
            cells = (v) => {
              const local = { ...v };
              const out = [];
              for (let j = 0; j < ny; j++)
                for (let i = 0; i < nx; i++) {
                  const x0 = B.x0 + ((B.x1 - B.x0) * i) / nx;
                  const x1 = B.x0 + ((B.x1 - B.x0) * (i + 1)) / nx;
                  const y0 = B.y0 + ((B.y1 - B.y0) * j) / ny;
                  const y1 = B.y0 + ((B.y1 - B.y0) * (j + 1)) / ny;
                  // the value at the cell's centre (centre on the page: on log axes, the geometric mean)
                  const [cx, cy] = f.fromPage([(x0 + x1) / 2, (y0 + y1) / 2]);
                  local[vx] = cx;
                  local[vy] = cy;
                  // with `missing`, a cell where the expression has no value (sqrt of a negative…) is masked
                  let z: number;
                  if (missing === undefined) z = e.run(local) as number;
                  else
                    try {
                      z = e.run(local) as number;
                    } catch {
                      z = NaN;
                    }
                  out.push({ r: [x0, y0, x1, y1] as [number, number, number, number], z, at: `${vx} = ${Number(cx.toPrecision(4))}，${vy} = ${Number(cy.toPrecision(4))}（SI）` });
                }
              return out;
            };
          }
        } else if (o.data !== undefined) {
          const grid = zr ? gridOf (path, o, f, zr.dims, missing !== undefined) : null;
          if (grid) {
            const{ux, uy} = grid;
              // cell edges halfway between neighbours on the page; the outer ones half a spacing out
              const edges = (u: number[], page: (t: number) => number) => {
                const c = u.map(page);
                return c.map((_, k) => [k === 0 ? c[0] - (c[1] - c[0]) / 2 : (c[k - 1] + c[k]) / 2, k === c.length - 1 ? c[k] + (c[k] - c[k - 1]) / 2 : (c[k] + c[k + 1]) / 2]);
              };
              const ex = edges(ux, (x) => f.toPage([x, f.yRange![0]])[0]);
              const ey = edges(uy, (y) => f.toPage([f.xRange![0], y])[1]);
              const B = f.box;
              const outside = ex.some(([a, b]) => Math.min(a, b) < B.x0 - 1e-9 || Math.max(a, b) > B.x1 + 1e-9) || ey.some(([a, b]) => Math.min(a, b) < B.y0 - 1e-9 || Math.max(a, b) > B.y1 + 1e-9);
              if (outside) err(path, '网格（含半个格距的边）超出了坐标范围，请调整坐标系的 range');
              else
                cells = () =>
                  uy.flatMap((_y, j) =>
                    ux.map((_x, i) => {
                      const k = grid.row(i, j);
                      return { r: [Math.min(...ex[i]), Math.min(...ey[j]), Math.max(... ex[i]), Math.max(...ey[j])] as [number, number, number, number], z:k === undefined ? NaN : grid.z(i, j)!, at: k === undefined ? `格点 (${i + 1}, ${j + 1})`: `第 ${rowNumber(grid.table, k)} 行`,
                      hole: k === undefined };
                    }),
                  );
          }
        } else err(path, '热图要写 fn（两个变量的表达式）或 data、x、y、z（规则网格数据）');
        if (cells && zr && scale)
          draw = (v, _an, out) => {
            const [lo, hi] = [zr.lo(v), zr.hi(v)];
            if (!(hi > lo)) throw new Error(`${path}.range：要从小到大`);
            const list = cells!(v);
            let zmin = Infinity;
            let zmax = -Infinity;
            let first = '';
            for (const c of list) {
              if (!Number.isFinite(c.z)) {
                if (missing !== undefined) continue; throw new Error(`${path}：${c.at} 处的值不是有限数（有意留空写 missing）`);
              }
              if ( ((c.z < lo && !ext.below) || ( c.z > hi && !ext.above)) && !first) first = c.at;
              zmin = Math.min(zmin, c.z);
              zmax = Math.max(zmax, c.z);
            }
            if (first) {
              throw new Error(
                `${path}：数值超出了 range（实际最小 ${fmtIn(zmin, zr.unit)}，最大 ${fmtIn(zmax, zr.unit)}；首个在 ${first}），请把 range 改成覆盖它们，色标才不会说谎`,
              );
            }
            // one path per colour, twice: first every cell grown by 0.1 mm to the right and down (an
            // underlay, so anti-aliased edges never let the background through as light seams), then
            // the exact cells on top, which set where the colours meet
            const B = f.box!;
            const layer = (grow: number) => {
              const groups = new Map<string, string[]>();
              for (const c of list) {
                if (!Number.isFinite(c.z) && missing === 'none') continue;
                const col = Number.isFinite(c.z) ? scale.at( (c.z - lo) / (hi - lo)) : colour(missing)!;
                const [x0, y0] = [c.r[0], c.r[1]];
                const x1 = Math.min(c.r[2] + grow, B.x1);
                const y1 = Math.min(c.r[3] + grow, B.y1);
                (groups.get(col) ?? groups.set(col, []).get(col)!).push(`M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`);
              }
              for (const [col, ds] of groups) out.item({ d: ds.join(''), fill: col, stroke: 'none' });
            };
            layer(0.1);
            layer(0);
            out.extend([[B.x0, B.y0], [B.x1, B.y1]], 0);
            if (labels)
              for (const c of list) {
                if (!Number.isFinite(c.z)) continue;
                const bg = scale.at((c.z - lo) / (hi - lo));
                labels.draw(c.z, bg, c.r, c.at, v, out);
              }
          };
        break;
      }
      case 'picture': {
        const channels = o.channels;
        if ((o.image === undefined) === (channels === undefined)) {
          err(path, '写 image（一张图）或 channels（几张灰度图上色叠加），只写一个');
          break;
        }
        let first: Img | null = null;
        let plan: Parameters<typeof renderWindow>[1] | null = null;
        if (channels) {
          if (!Array.isArray(channels) || !channels.length) {
            err(`${path}.channels`, 'channels 至少要有一个通道');
            break;
          }
          const list: ChannelPlan[] = [];
          channels.forEach((ch, k) => {
            const cp = `${path}.channels[${k}]`;
            const img = imageOf(`${cp}.image`, ch.image);
            if (!img) return;
            if (!first) first = img;
            else if (img.d.width !== first.d.width || img.d.height !== first.d.height) {
              err(`${cp}.image`, `${ch.image} 是 ${img.d.width} × ${img.d.height} 像素，和第一个通道（${first.d.width} × ${first.d.height}）不一样大`);
              return;
            } else if (String(img.ps) !== String(first.ps)) {
              err(`${cp}.image`, `${ch.image} 的 pixelSize 和第一个通道不同`);
              return;
            }
            const sample = ch.sample ?? 0;
            if (!(Number.isInteger(sample) && sample >= 0 && sample < img.d.samples)) {
              err(`${cp}.sample`, `${ch.image} 每个像素有 ${img.d.samples} 个分量，sample 应在 0 到 ${img.d.samples - 1} 之间`);
              return;
            }
            const rgb = channelColour(ch.color);
            if (!rgb) {
              err(`${cp}.color`, `看不懂的颜色 "${ch.color}"（可用 red、green、blue、cyan、magenta、yellow、gray 或 #rrggbb）`);
              return;
            }
            const [lo, hi] = Array.isArray(ch.range) ? ch.range : [NaN, NaN];
            if (!(Number.isFinite(lo) && Number.isFinite(hi) && hi > lo)) {
              err(`${cp}.range`, 'range 应是 [黑, 满色]，按文件里存的数值，例如 [100, 4000]');
              return;
            }
            list.push({ img: img.d, sample, color: rgb, lo, hi });
          });
          if (list.length === channels.length) plan = { channels: list };
        } else {
          first = imageOf(`${path}.image`, o.image);
          if (first) {
            const full = fullScale(first.d);
            if (first.d.bits === 32 && o.range === undefined) err(`${path}.range`, '浮点图像要写显示范围 range: [黑, 白]');
            const [lo, hi] = o.range ?? [0, full];
            if (!(Number.isFinite(lo) && Number.isFinite(hi) && hi > lo)) err(`${path}.range`, 'range 应是 [黑, 白]，按文件里存的数值');
            else plan = { img: first.d, lo, hi };
          }
        }
        const img = first as Img | null;
        if (!img || !plan) break;
        const win = imageWindow(path, f, img);
        if (!win) break;
        const [ax, ay, aw, ah] = win.at;
        const pixels = renderWindow({ x0: ax, y0: ay, w: aw, h: ah }, plan);
        const href = pngDataUri(pixels.data, aw, ah, pixels.channels);
        const item: ImageItem = { href, box: win.box, view: win.view, at: win.at, ppi: win.ppi, ...(o.pixelated ? { pixelated: true } : {}) };
        const [bx, by, bw, bh] = win.box;
        draw = (_v, _an, out) => {
          out.item({ image: item, ...(o.opacity !== undefined ? { opacity: o.opacity } : {}) });
          out.extend([[bx, by], [bx + bw, by + bh]], 0);
          out.box({ x0: bx, y0: by, x1: bx + bw, y1: by + bh });
          out.anchor('topLeft', [bx, by]);
          // nothing of a picture reaches outside its box (panel letters align to this)
          out.anchor('reach', [bx, by]);
          out.anchor('topRight', [bx + bw, by]);
          out.anchor('bottomLeft', [bx, by + bh]);
          out.anchor('bottomRight', [bx + bw, by + bh]);
          out.anchor('center', [bx + bw / 2, by + bh / 2]);
        };
        break;
      }
      case 'scaleBar': {
        if (!f.box || f.xLog || f.pieces) {
          err(`${path}.frame`, '比例尺要放在图像的坐标系里（imageFrame）');
          break;
        }
        const len = scalar(`${path}.length`, o.length, f.x.dims, undefined, 'um');
        if (!len) break;
        const corner = o.corner ?? 'bottom-right';
        const inset = o.inset ?? 2;
        const thick = (o.thickness ?? 2) * PT;
        const col = colour(o.color) ?? '#ffffff';
        // the label: the length as written (um → µm), unless text says otherwise
        const written = typeof o.length === 'string' ? o.length.trim().replace(/(\d)\s*u(?=[a-zA-Z]*$)/, '$1 µ').replace(/\bu(?=m$|s$)/, 'µ') : '';
        const text = o.text ?? written;
        const B = f.box;
        draw = (v, _an, out) => {
          const L = f.lengthX(len(v));
          if (!(L > 0) || L > B.x1 - B.x0 - 2 * inset) throw new Error(`比例尺 ${text || o.length} 在页面上长 ${n(L)} mm，放不进 ${n(B.x1 - B.x0)} mm 宽的图像（两边各留 ${inset} mm）`);
          const right = corner.endsWith('right');
          const bottom = corner.startsWith('bottom');
          const x0 = right ? B.x1 - inset - L : B.x0 + inset;
          const yEdge = bottom ? B.y1 - inset : B.y0 + inset;
          const y0 = bottom ? yEdge - thick : yEdge;
          const r: [number, number][] = [[x0, y0], [x0 + L, y0], [x0 + L, y0 + thick], [x0, y0 + thick]];
          out.item({ d: polyline(r, true), fill: col, stroke: 'none' });
          out.extend(r, 0);
          out.path(r);
          out.anchor('left', [x0, y0 + thick / 2]);
          out.anchor('right', [x0 + L, y0 + thick / 2]);
          out.anchor('center', [x0 + L / 2, y0 + thick / 2]);
          if (text) drawText(text.replace(/[{}]/g, (c) => c + c), v, [x0 + L / 2, bottom ? y0 - 0.6 : y0 + thick + 0.6], { size: o.size, color: o.color ?? 'white', weight: 400 }, out, { anchor: 'middle', baseline: bottom ? 'bottom' : 'top' });
        };
        break;
      }
      case 'icon': {
        const tint = typeof o.stroke === 'string' ? o.stroke : undefined;
        if (tint !== undefined && !isColour(tint)) err(`${path}.stroke`, `${tint} 不是颜色`);
        const paint = typeof o.fill === 'string' ? o.fill : undefined;
        if (paint !== undefined && !isColour(paint)) err(`${path}.fill`, `${paint} 不是颜色`);
        const clean = iconOf(`${path}.icon`, o.icon, tint, paint);
        const rel = (['after', 'before', 'below', 'above'] as const).filter((k) => o[k] !== undefined);
        if ((o.at === undefined ? 0 : 1) + rel.length !== 1) {
          err(path, '写 at（位置），或 after / before / below / above 其中一个（紧挨另一个框或图标）');
          break;
        }
        if ((o.width === undefined) === (o.height === undefined)) {
          err(path, '写 width 或 height（mm）其中一个，另一边按图标的比例');
          break;
        }
        const size = (o.width ?? o.height) as number;
        if (!(typeof size === 'number' && size > 0)) err(`${path}.${o.width !== undefined ? 'width' : 'height'}`, '应是正数（mm）');
        const at = o.at !== undefined ? point(`${path}.at`, o.at, f, deps) : null;
        const next = rel.length ? (o[rel[0]] as string) : null;
        if (next !== null) {
          const t = asset.objects[next] as DiagramObject | undefined;
          if (!t || !CHAINABLE.has(t.type)) err(`${path}.${rel[0]}`, `${next} 不能接着排：after/below 等只能接 node、icon、group、tokens、matrix、rect、panel、circle、ellipse、sparkline、neurons、scatter、graph、molecule`);
          else deps.push(next);
        }
        const anchorName = o.origin ?? 'center';
        const ANCH: Record<string, [number, number]> = {
          center: [0.5, 0.5], left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1],
          topLeft: [0, 0], topRight: [1, 0], bottomLeft: [0, 1], bottomRight: [1, 1],
        };
        if (!ANCH[anchorName]) err(`${path}.origin`, `origin 写 ${Object.keys(ANCH).join('、')} 之一`);
        if (o.origin !== undefined && next !== null) err(`${path}.origin`, 'origin 只和 at 一起用');
        const align = o.align ?? 'center';
        const sideways = rel[0] === 'after' || rel[0] === 'before';
        if (!(align === 'center' || (sideways ? align === 'top' || align === 'bottom' : rel.length && (align === 'left' || align === 'right'))))
          err(`${path}.align`, sideways ? "after/before 时 align 写 'center'、'top' 或 'bottom'" : "below/above 时 align 写 'center'、'left' 或 'right'（只和 after/before/below/above 一起用）");
        const caption = o.text === undefined ? null : textOf(`${path}.text`, o.text);
        const textAt = o.textAt ?? 'below';
        if (textAt !== 'below' && textAt !== 'above') err(`${path}.textAt`, "textAt 写 'below' 或 'above'");
        const gap = o.gap ?? 6;
        const id = path.replace(/^objects\./, '').replace(/[^A-Za-z0-9_]/g, '-');
        if (clean && (at || next) && ANCH[anchorName])
          draw = (v, an, out) => {
            const view = clean.view ?? clean.viewBox;
            const [, , vw, vh] = view;
            const W = o.width !== undefined ? o.width : (o.height! * vw) / vh;
            const H = o.height !== undefined ? o.height : (o.width! * vh) / vw;
            let x0: number;
            let y0: number;
            if (at) {
              const [ax, ay] = at(v, an);
              const [fx, fy] = ANCH[anchorName];
              x0 = ax - fx * W;
              y0 = ay - fy * H;
            } else {
              const c = an[`${next}.center`];
              if (!c) throw new Error(`${path}：${next} 还没画出来`);
              const L = an[`${next}.left`];
              const R = an[`${next}.right`];
              const T = an[`${next}.top`];
              const B = an[`${next}.bottom`];
              const yAt = align === 'top' ? T[1] : align === 'bottom' ? B[1] - H : c[1] - H / 2;
              const xAt = align === 'left' ? L[0] : align === 'right' ? R[0] - W : c[0] - W / 2;
              const step = (o as { step?: number }).step;
              if (step !== undefined) {
                // centres `step` mm apart
                if (rel[0] === 'after') [x0, y0] = [c[0] + step - W / 2, yAt];
                else if (rel[0] === 'before') [x0, y0] = [c[0] - step - W / 2, yAt];
                else if (rel[0] === 'below') [x0, y0] = [xAt, c[1] + step - H / 2];
                else [x0, y0] = [xAt, c[1] - step - H / 2];
              } else if (rel[0] === 'after') [x0, y0] = [R[0] + gap, yAt];
              else if (rel[0] === 'before') [x0, y0] = [L[0] - gap - W, yAt];
              else if (rel[0] === 'below') [x0, y0] = [xAt, B[1] + gap];
              else [x0, y0] = [xAt, T[1] - gap - H];
            }
            const box: [number, number, number, number] = [x0, y0, W, H];
            let body = iconSvg(clean, box, `rg-${id}-`, n, view);
            if (o.flip) body = `<g transform="matrix(-1 0 0 1 ${n(2 * x0 + W)} 0)">${body}</g>`;
            out.item({ body, icon: { name: o.icon as string, box } });
            const corners: [number, number][] = [[x0, y0], [x0 + W, y0], [x0 + W, y0 + H], [x0, y0 + H]];
            out.extend(corners);
            out.box({ x0, y0, x1: x0 + W, y1: y0 + H });
            for (const [k, [fx, fy]] of Object.entries(ANCH)) out.anchor(k, [x0 + fx * W, y0 + fy * H]);
            if (caption !== null) {
              // lines stacked from the box outwards, the ink 1.2 mm clear of it
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              const lines = splitStyledLines(caption);
              const lineGap = (o.size !== undefined ? o.size * PT : textSize) * 1.25;
              const probes = lines.map((l) => drawText(l, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'baseline' }));
              const cx = x0 + W / 2;
              if (textAt === 'below') {
                let base = y0 + H + 1.2 - probes[0].y0;
                lines.forEach((l, k) => {
                  drawText(l, v, [cx, base], o, out, { anchor: 'middle', baseline: 'baseline' });
                  base += lineGap;
                });
              } else {
                let base = y0 - 1.2 - probes[lines.length - 1].y1;
                for (let k = lines.length - 1; k >= 0; k--) {
                  drawText(lines[k], v, [cx, base], o, out, { anchor: 'middle', baseline: 'baseline' });
                  base -= lineGap;
                }
              }
            }
          };
        break;
      }
      case 'node': {
        const rel = (['after', 'before', 'below', 'above'] as const).filter((k) => o[k] !== undefined);
        if ((o.at === undefined ? 0 : 1) + rel.length !== 1) {
          err(path, '写 at（位置），或 after / before / below / above 其中一个（紧挨另一个框）');
          break;
        }
        const at = o.at !== undefined ? point(`${path}.at`, o.at, f, deps) : null;
        const next = rel.length ? (o[rel[0]] as string) : null;
        if (next !== null) {
          const t = asset.objects[next] as DiagramObject | undefined;
          if (!t || !CHAINABLE.has(t.type)) err(`${path}.${rel[0]}`, `${next} 不能接着排：after/below 等只能接 node、icon、group、tokens、matrix、rect、panel、circle、ellipse、sparkline、neurons、scatter、graph、molecule`);
          else deps.push(next);
        }
        // a picture in the box (image), or a stand-in for one (placeholder): the text, if any, goes over it
        const pictured = o.image !== undefined || o.placeholder !== undefined;
        const text = pictured && o.text === undefined ? '' : textOf(`${path}.text`, o.text);
        if (text === null) err(`${path}.text`, '缺少文字');
        const pic = o.image !== undefined ? imageOf(`${path}.image`, o.image) : null;
        if (o.image !== undefined && o.placeholder !== undefined) err(`${path}.placeholder`, 'image（真实图片）和 placeholder（占位）只写一个');
        if (o.placeholder !== undefined && !PLACEHOLDERS.includes(o.placeholder)) err(`${path}.placeholder`, `placeholder 写 ${PLACEHOLDERS.map((x) => `'${x}'`).join('、')} 之一`);
        if (pictured && !['rect', 'round', undefined].includes(o.shape)) err(`${path}.shape`, "放图片的框只能是 shape: 'rect' 或 'round'");
        if (pictured && o.width === undefined) err(`${path}.width`, '放图片的框要写 width（mm）；height 不写时按图片比例（占位图按 4:3）');
        if (pictured && o.depth !== undefined) err(`${path}.depth`, '放图片的框不能写 depth');
        const [px, py] = o.padding ?? [2, 1.2];
        const gap = o.gap ?? 6;
        const NODE_ANCH: Record<string, [number, number]> = {
          center: [0.5, 0.5], left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1],
          topLeft: [0, 0], topRight: [1, 0], bottomLeft: [0, 1], bottomRight: [1, 1],
        };
        const origin = o.origin ?? 'center';
        if (!NODE_ANCH[origin]) err(`${path}.origin`, `origin 写 ${Object.keys(NODE_ANCH).join('、')} 之一`);
        if (o.origin !== undefined && next !== null) err(`${path}.origin`, 'origin 只和 at 一起用');
        const nalign = o.align ?? 'center';
        const nside = rel[0] === 'after' || rel[0] === 'before';
        if (!(nalign === 'center' || (nside ? nalign === 'top' || nalign === 'bottom' : rel.length && (nalign === 'left' || nalign === 'right'))))
          err(`${path}.align`, nside ? "after/before 时 align 写 'center'、'top' 或 'bottom'" : "below/above 时 align 写 'center'、'left' 或 'right'（只和 after/before/below/above 一起用）");
        if (o.step !== undefined && (next === null || o.gap !== undefined || !(typeof o.step === 'number' && o.step > 0)))
          err(`${path}.step`, 'step（和前一个的中心距离，mm，正数）只和 after/before/below/above 一起用，且不和 gap 同时写');
        const shape = o.shape ?? (o.depth ? 'rect' : 'round'); // a block (depth) has square corners
        const SHAPES = ['rect', 'round', 'ellipse', 'pill', 'circle', 'trapezoid', 'cylinder', 'arrow'];
        if (!SHAPES.includes(shape)) err(`${path}.shape`, `shape 写 ${SHAPES.map((x) => `'${x}'`).join('、')} 之一`);
        const taper = o.taper ?? 'right';
        if (!['right', 'left', 'up', 'down'].includes(taper)) err(`${path}.taper`, "taper（梯形变窄的一边）写 'right'、'left'、'up' 或 'down'");
        if (o.taper !== undefined && shape !== 'trapezoid') err(`${path}.taper`, "taper 只用于 shape: 'trapezoid'");
        const narrow = o.narrow ?? 0.6;
        if (!(typeof narrow === 'number' && narrow > 0.2 && narrow < 1)) err(`${path}.narrow`, 'narrow（窄边和宽边的比）写 0.2 到 1 之间的数');
        const stack = o.stack ?? 1;
        if (!(Number.isInteger(stack) && stack >= 1 && stack <= 8)) err(`${path}.stack`, 'stack（叠起来的层数，含最前面的）写 1 到 8 的整数');
        const depth3 = o.depth ?? 0;
        if (!(typeof depth3 === 'number' && depth3 >= 0)) err(`${path}.depth`, 'depth 写不小于 0 的数（mm，方块向右上方的厚度）');
        if (o.depth !== undefined && !['rect', undefined].includes(o.shape)) err(`${path}.depth`, "depth（立体的厚度）只用于 shape: 'rect'");
        if (o.depth !== undefined && o.stack !== undefined) err(`${path}.depth`, 'depth 和 stack 只写一个');
        if (o.wrap !== undefined && (typeof o.wrap !== 'boolean' || (o.wrap && typeof o.width !== 'number'))) err(`${path}.wrap`, 'wrap: true 要和固定的 width 一起写（文字在框宽内换行）');
        if (o.wrap && ['circle', 'trapezoid', 'arrow', 'cylinder', 'pill'].includes(shape)) err(`${path}.wrap`, "wrap 只用于 shape 'rect'、'round' 或 'ellipse'");
        const nst = { ...st, fill: colour(o.fill) ?? '#FFFFFF' };
        if ((at || next) && text !== null)
          draw = (v, an, out) => {
            const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
            // wrap: lines as wide as the box's text room allows (an ellipse's text sits in its inscribed rectangle)
            const lines = splitStyledLines(o.wrap ? wrapText(path, text, v, o, (o.width! - 2 * px) / (shape === 'ellipse' ? Math.SQRT2 : 1)) : text);
            const lineGap = (o.size !== undefined ? o.size * PT : textSize) * 1.25;
            const boxes = lines.map((l) => drawText(l, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'middle' }));
            const tw = Math.max(...boxes.map((b) => b.x1 - b.x0));
            const th = boxes.reduce((sum, b) => sum + (b.y1 - b.y0), 0) + (lines.length - 1) * (lineGap - (boxes[0].y1 - boxes[0].y0));
            const k = shape === 'ellipse' ? Math.SQRT2 : 1;
            // room the outline takes beyond the text's box: a cylinder's caps, an arrow's head, a trapezoid's slant
            const sideways = taper === 'right' || taper === 'left';
            const cap = shape === 'cylinder' ? Math.min(2, (tw + 2 * px) * 0.12) : 0;
            const disc = shape === 'circle' ? Math.hypot(tw, th) + 1.2 : 0;
            let W = o.width ?? (shape === 'circle' ? disc : (tw + 2 * px) * k + (shape === 'pill' ? th : 0));
            let H = o.height ?? (shape === 'circle' ? disc : (th + 2 * py) * k + 2 * cap);
            // a picture's box: its width, and the height its proportions give (a stand-in: 4:3)
            if (pictured && o.height === undefined) H = pic ? (W * pic.d.height) / pic.d.width : (W * 3) / 4;
            if (shape === 'trapezoid') {
              // the text sits in the narrow end's span
              if (sideways && o.height === undefined) H = (th + 2 * py) / narrow;
              if (!sideways && o.width === undefined) W = (tw + 2 * px) / narrow;
            }
            // an arrow's body (0.7 of its height) holds the text
            if (shape === 'arrow' && o.height === undefined) H = (th + 2 * py) / 0.7;
            const head = shape === 'arrow' ? H / 2 : 0;
            if (shape === 'arrow' && o.width === undefined) W += head;
            if (shape === 'circle' && (o.width === undefined) !== (o.height === undefined)) W = H = o.width ?? o.height!;
            const room = shape === 'trapezoid' ? (sideways ? [W, H * narrow] : [W * narrow, H]) : shape === 'arrow' ? [W - head, H * 0.7] : shape === 'cylinder' ? [W, H - 2 * cap] : [W, H];
            if (room[0] < tw - 1e-9 || room[1] < th - 1e-9) throw new Error(`${path}：文字（${n(tw)} × ${n(th)} mm）放不进 ${n(W)} × ${n(H)} mm 的框`);
            // a box of a given width: the text keeps off its outline (0.4 mm beyond half the line), or it reads as overflowing
            const edge = 0.4 + (st.width ?? 0) / 2;
            if (o.width !== undefined && !o.wrap && tw > 0 && room[0] < tw + 2 * edge - 1e-9)
              throw new Error(`${path}：文字宽 ${n(tw)} mm，离 ${n(W)} mm 宽的框边不到 ${n(edge)} mm，看起来像溢出：把 width 加到 ${n(W + tw + 2 * edge - room[0])} mm 以上，或缩短、换行（'\\n'）`);
            let cx: number;
            let cy: number;
            if (at) {
              const [ax, ay] = at(v, an);
              const [fx, fy] = NODE_ANCH[origin] ?? [0.5, 0.5];
              [cx, cy] = [ax + (0.5 - fx) * W, ay + (0.5 - fy) * H];
            } else {
              const c = an[`${next}.center`];
              const L = an[`${next}.left`];
              const R = an[`${next}.right`];
              const T = an[`${next}.top`];
              const B = an[`${next}.bottom`];
              if (!c) throw new Error(`${path}：${next} 还没画出来`);
              // lined up on the other's centre, or its top/bottom (left/right) edge
              const ly = nalign === 'top' ? T[1] + H / 2 : nalign === 'bottom' ? B[1] - H / 2 : c[1];
              const lx = nalign === 'left' ? L[0] + W / 2 : nalign === 'right' ? R[0] - W / 2 : c[0];
              const step = o.step;
              if (rel[0] === 'after') [cx, cy] = [step !== undefined ? c[0] + step : R[0] + gap + W / 2, ly];
              else if (rel[0] === 'before') [cx, cy] = [step !== undefined ? c[0] - step : L[0] - gap - W / 2, ly];
              else if (rel[0] === 'below') [cx, cy] = [lx, step !== undefined ? c[1] + step : B[1] + gap + H / 2];
              else [cx, cy] = [lx, step !== undefined ? c[1] - step : T[1] - gap - H / 2];
            }
            const r = shape === 'rect' ? 0 : shape === 'round' ? Math.min(1.2, W / 2, H / 2) : shape === 'pill' ? H / 2 : 0;
            let d: string;
            let lid = '';
            const xl = cx - W / 2;
            const yt = cy - H / 2;
            if (shape === 'circle' || shape === 'ellipse') {
              const a = W / 2;
              const b = H / 2;
              d = `M${n(cx - a)} ${n(cy)}A${n(a)} ${n(b)} 0 1 0 ${n(cx + a)} ${n(cy)}A${n(a)} ${n(b)} 0 1 0 ${n(cx - a)} ${n(cy)}Z`;
            } else if (shape === 'trapezoid') {
              const inX = sideways ? 0 : (W * (1 - narrow)) / 2;
              const inY = sideways ? (H * (1 - narrow)) / 2 : 0;
              const P: [number, number][] =
                taper === 'right' ? [[xl, yt], [xl + W, yt + inY], [xl + W, yt + H - inY], [xl, yt + H]]
                : taper === 'left' ? [[xl, yt + inY], [xl + W, yt], [xl + W, yt + H], [xl, yt + H - inY]]
                : taper === 'up' ? [[xl + inX, yt], [xl + W - inX, yt], [xl + W, yt + H], [xl, yt + H]]
                : [[xl, yt], [xl + W, yt], [xl + W - inX, yt + H], [xl + inX, yt + H]];
              d = `M${P.map((q) => `${n(q[0])} ${n(q[1])}`).join('L')}Z`;
            } else if (shape === 'cylinder') {
              // a body with an elliptical bottom, and the top as a whole ellipse over it
              const a = W / 2;
              d = `M${n(xl)} ${n(yt + cap)}V${n(yt + H - cap)}A${n(a)} ${n(cap)} 0 0 0 ${n(xl + W)} ${n(yt + H - cap)}V${n(yt + cap)}A${n(a)} ${n(cap)} 0 0 0 ${n(xl)} ${n(yt + cap)}Z`;
              lid = `M${n(xl)} ${n(yt + cap)}A${n(a)} ${n(cap)} 0 1 0 ${n(xl + W)} ${n(yt + cap)}A${n(a)} ${n(cap)} 0 1 0 ${n(xl)} ${n(yt + cap)}Z`;
            } else if (shape === 'arrow') {
              // a block arrow pointing right: a body H × 0.7 tall and a head H tall
              const bh = H * 0.35;
              d = `M${n(xl)} ${n(cy - bh)}H${n(xl + W - head)}V${n(yt)}L${n(xl + W)} ${n(cy)}L${n(xl + W - head)} ${n(yt + H)}V${n(cy + bh)}H${n(xl)}Z`;
            } else {
              const x0 = cx - W / 2;
              const y0 = cy - H / 2;
              d = r > 0
                ? `M${n(x0 + r)} ${n(y0)}H${n(x0 + W - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + W)} ${n(y0 + r)}V${n(y0 + H - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + W - r)} ${n(y0 + H)}H${n(x0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0)} ${n(y0 + H - r)}V${n(y0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + r)} ${n(y0)}Z`
                : `M${n(x0)} ${n(y0)}H${n(x0 + W)}V${n(y0 + H)}H${n(x0)}Z`;
            }
            // a stack: copies behind, each 1.2 mm up and to the right of the one in front
            for (let k = stack - 1; k >= 1; k--) {
              out.item({ ...nst, d, transform: `translate(${n(1.2 * k)} ${n(-1.2 * k)})` });
              if (lid) out.item({ ...nst, d: lid, transform: `translate(${n(1.2 * k)} ${n(-1.2 * k)})` });
              out.extend([[cx + W / 2 + 1.2 * k, cy - H / 2 - 1.2 * k]], (st.width ?? 0) / 2);
            }
            // a block: its top and right side behind the front, a little darker
            if (depth3 > 0) {
              const F = blockFaces(cx - W / 2, cy - H / 2, W, H, depth3);
              const base = typeof nst.fill === 'string' ? nst.fill : undefined;
              out.item({ ...nst, d: F.top, fill: base === 'none' ? 'none' : shadeHex(base ?? '#FFFFFF', 0.1) });
              out.item({ ...nst, d: F.side, fill: base === 'none' ? 'none' : shadeHex(base ?? '#FFFFFF', 0.22) });
              out.extend([F.reach], (st.width ?? 0) / 2);
            }
            if (pic) {
              // the image fills the box, cut to its proportions (the middle kept), then the outline over it
              const IW = pic.d.width;
              const IH = pic.d.height;
              const wide = IW / IH > W / H;
              const vw = wide ? (IH * W) / H : IW;
              const vh = wide ? IH : (IW * H) / W;
              const view: [number, number, number, number] = [(IW - vw) / 2, (IH - vh) / 2, vw, vh];
              const ax = Math.floor(view[0] + 1e-9);
              const ay = Math.floor(view[1] + 1e-9);
              const win: [number, number, number, number] = [ax, ay, Math.ceil(view[0] + vw - 1e-9) - ax, Math.ceil(view[1] + vh - 1e-9) - ay];
              const pixels = renderWindow({ x0: win[0], y0: win[1], w: win[2], h: win[3] }, { img: pic.d, lo: 0, hi: fullScale(pic.d) });
              out.item({ image: { href: pngDataUri(pixels.data, win[2], win[3], pixels.channels), box: [cx - W / 2, cy - H / 2, W, H], view, at: win, ppi: (25.4 * vw) / W } });
              out.item({ ...nst, d, fill: 'none' });
            } else if (o.placeholder !== undefined) {
              // a stand-in for a picture still to come: grey, with a pictogram of what goes there (check reminds)
              out.item({ ...nst, d, fill: typeof o.fill === 'string' ? nst.fill : '#e9ecef' });
              const s0 = Math.min(W, H) * 0.42;
              const ink = '#adb5bd';
              const x0 = cx - s0 / 2;
              const y0 = cy - s0 / 2;
              if (o.placeholder === 'video') {
                out.item({ d: `M${n(cx + s0 / 2)} ${n(cy)}A${n(s0 / 2)} ${n(s0 / 2)} 0 1 0 ${n(cx - s0 / 2)} ${n(cy)}A${n(s0 / 2)} ${n(s0 / 2)} 0 1 0 ${n(cx + s0 / 2)} ${n(cy)}Z`, fill: ink });
                out.item({ d: `M${n(cx - s0 * 0.14)} ${n(cy - s0 * 0.22)}L${n(cx + s0 * 0.24)} ${n(cy)}L${n(cx - s0 * 0.14)} ${n(cy + s0 * 0.22)}Z`, fill: '#ffffff' });
              } else if (o.placeholder === 'render') {
                out.item({ d: `M${n(cx + s0 / 2)} ${n(cy)}A${n(s0 / 2)} ${n(s0 / 2)} 0 1 0 ${n(cx - s0 / 2)} ${n(cy)}A${n(s0 / 2)} ${n(s0 / 2)} 0 1 0 ${n(cx + s0 / 2)} ${n(cy)}Z`, fill: ink });
                out.item({ d: `M${n(cx + s0 / 2)} ${n(cy)}A${n(s0 / 2)} ${n(s0 * 0.16)} 0 1 1 ${n(cx - s0 / 2)} ${n(cy)}`, fill: 'none', stroke: '#e9ecef', width: 0.4 * PT });
              } else {
                // mountains and a sun
                out.item({ d: `M${n(x0)} ${n(y0 + s0)}L${n(x0 + s0 * 0.38)} ${n(y0 + s0 * 0.4)}L${n(x0 + s0 * 0.62)} ${n(y0 + s0 * 0.72)}L${n(x0 + s0 * 0.76)} ${n(y0 + s0 * 0.55)}L${n(x0 + s0)} ${n(y0 + s0)}Z`, fill: ink });
                const sr = s0 * 0.11;
                out.item({ d: `M${n(x0 + s0 * 0.82 + sr)} ${n(y0 + s0 * 0.18)}A${n(sr)} ${n(sr)} 0 1 0 ${n(x0 + s0 * 0.82 - sr)} ${n(y0 + s0 * 0.18)}A${n(sr)} ${n(sr)} 0 1 0 ${n(x0 + s0 * 0.82 + sr)} ${n(y0 + s0 * 0.18)}Z`, fill: ink });
              }
              out.item({ ...nst, d, fill: 'none' });
            } else out.item({ ...nst, d });
            if (lid) out.item({ ...nst, d: lid });
            const corners: [number, number][] = [[cx - W / 2, cy - H / 2], [cx + W / 2, cy - H / 2], [cx + W / 2, cy + H / 2], [cx - W / 2, cy + H / 2]];
            out.extend(corners, (st.width ?? 0) / 2);
            out.path([...corners, corners[0]]);
            // the lines, centred as a block (in an arrow's body, a cylinder's body below its lid)
            const tx = shape === 'arrow' ? cx - head / 2 : cx;
            let y = cy - th / 2 + cap / 2;
            lines.forEach((l, i) => {
              const h = boxes[i].y1 - boxes[i].y0;
              drawText(l, v, [tx, y + h / 2], o, out, { anchor: 'middle', baseline: 'middle' });
              y += i < lines.length - 1 ? lineGap : h;
            });
            out.anchor('center', [cx, cy]);
            out.anchor('left', [cx - W / 2, cy]);
            out.anchor('right', [cx + W / 2, cy]);
            out.anchor('top', [cx, cy - H / 2]);
            out.anchor('bottom', [cx, cy + H / 2]);
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'tokens': {
        const at = point(`${path}.at`, o.at, f, deps);
        const dir = o.dir ?? 'row';
        if (dir !== 'row' && dir !== 'column') err(`${path}.dir`, "dir 写 'row' 或 'column'");
        if ((o.items === undefined) === (o.count === undefined)) err(path, '写 items（每个格子的文字），或 count 和 text（格子数和同一个文字模板）');
        if (o.count !== undefined && !(Number.isInteger(o.count) && o.count >= 1 && o.count <= 200)) err(`${path}.count`, 'count 写 1 到 200 的整数');
        if (o.count !== undefined && typeof o.text !== 'string') err(`${path}.text`, "count 要和 text 一起写（'{#}' 是序号，如 'x_{#}'）");
        const raw = o.items !== undefined ? (Array.isArray(o.items) ? o.items : []) : Array.from({ length: o.count ?? 0 }, () => o.text ?? '');
        const numbered = (t: string, k: number) => t.split('{#0}').join(String(k)).split('{#}').join(String(k + 1));
        const texts = raw.map((it, k) => {
          const t = typeof it === 'string' ? it : it && typeof it === 'object' ? it.text : undefined;
          if (typeof t !== 'string') {
            err(`${path}.items[${k}]`, "写文字，或 { text: '…', fill: '颜色' }");
            return null;
          }
          // x_{#} → x₁: a subscript written with _ outside $…$ is turned into the Unicode digit
          // (only outside $…$: inside a formula _1 is already a subscript)
          const filled = numbered(t, k)
            .split(/(\$[^$]*\$)/)
            .map((piece, j) => (j % 2 ? piece : piece.replace(/_(\d+)/g, (_, d: string) => [...d].map((c) => '₀₁₂₃₄₅₆₇₈₉'[Number(c)]).join(''))))
            .join('');
          return textOf(`${path}.items[${k}]`, filled);
        });
        const fillOf = (k: number) => {
          const it = raw[k];
          const own = it && typeof it === 'object' ? it.fill : undefined;
          return colour(o.fills?.[String(k)] ?? own ?? o.fill) ?? '#FFFFFF';
        };
        raw.forEach((it, k) => {
          const c = it && typeof it === 'object' ? it.fill : undefined;
          if (c !== undefined && !isColour(c)) err(`${path}.items[${k}].fill`, `"${c}" 不是颜色`);
        });
        const shape = o.shape ?? 'rect';
        if (shape !== 'rect' && shape !== 'round') err(`${path}.shape`, "shape 写 'rect' 或 'round'");
        const gap = o.gap ?? 1;
        if (!(typeof gap === 'number' && gap >= 0)) err(`${path}.gap`, 'gap 写不小于 0 的数（mm）');
        const origin = o.origin ?? (dir === 'row' ? 'left' : 'top');
        const OK_ORIGIN = dir === 'row' ? ['left', 'center', 'right'] : ['top', 'center', 'bottom'];
        if (!OK_ORIGIN.includes(origin)) err(`${path}.origin`, `${dir === 'row' ? '一行' : '一列'}的 origin 写 ${OK_ORIGIN.map((x) => `'${x}'`).join('、')} 之一`);
        const skipAt = o.ellipsis;
        if (skipAt !== undefined && !(Number.isInteger(skipAt) && skipAt >= 0 && skipAt < raw.length)) err(`${path}.ellipsis`, `ellipsis 写 0 到 ${raw.length - 1} 的序号（从 0 数）`);
        // a row skips with ⋯, a column with ⋮ (its font is loaded with the rest)
        const skipMark = o.dir === 'column' ? '⋮' : '⋯';
        if (skipAt !== undefined) textOf(`${path}.ellipsis`, skipMark);
        // the mark sits on the page between boxes, not on a fill: white token text would vanish there
        const light = (c: string | undefined) => {
          const h = c && colour(c);
          if (!h || !/^#[0-9a-f]{6}$/i.test(h)) return false;
          const [r, g, b] = [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255).map((u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6;
        };
        const skipStyle = light(o.color) ? { ...o, color: typeof o.stroke === 'string' && !light(o.stroke) ? o.stroke : '#333333' } : o;
        if (o.box !== undefined && !(Array.isArray(o.box) && o.box.length === 2 && o.box.every((x) => typeof x === 'number' && x > 0))) err(`${path}.box`, 'box 写格子的 [宽, 高]（mm，正数）');
        const tst = { ...st, fill: 'none' };
        const tStack = o.stack ?? 1;
        if (!(Number.isInteger(tStack) && tStack >= 1 && tStack <= 8)) err(`${path}.stack`, 'stack（叠起来的层数，含最前面的）写 1 到 8 的整数');
        const tDepth = o.depth ?? 0;
        if (!(typeof tDepth === 'number' && tDepth >= 0)) err(`${path}.depth`, 'depth 写不小于 0 的数（mm，每格向右上方的厚度）');
        if (o.stack !== undefined && o.depth !== undefined) err(`${path}.depth`, 'depth 和 stack 只写一个');
        if (at && texts.every((t) => t !== null) && raw.length)
          draw = (v, an, out) => {
            const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
            const probes = texts.map((t, k) => (k === skipAt ? null : drawText(t!, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'middle' })));
            const tw = Math.max(0, ...probes.map((b) => (b ? b.x1 - b.x0 : 0)));
            const th = Math.max(0, ...probes.map((b) => (b ? b.y1 - b.y0 : 0)));
            const W = o.box?.[0] ?? tw + 1.6;
            const H = o.box?.[1] ?? Math.max(5, th + 1.2);
            probes.forEach((b, k) => {
              if (b && (b.x1 - b.x0 > W + 1e-9 || b.y1 - b.y0 > H + 1e-9)) throw new Error(`${path}：第 ${k} 格的文字（${n(b.x1 - b.x0)} × ${n(b.y1 - b.y0)} mm）放不进 ${n(W)} × ${n(H)} mm`);
            });
            const N = raw.length;
            const along = dir === 'row' ? W : H;
            const total = N * along + (N - 1) * gap;
            const [ax, ay] = at(v, an);
            // the row's start (left or top edge) and its middle line
            const startAt = origin === 'center' ? -total / 2 : origin === 'right' || origin === 'bottom' ? -total : 0;
            const x0 = dir === 'row' ? ax + startAt : ax - W / 2;
            const y0 = dir === 'row' ? ay - H / 2 : ay + startAt;
            const r = shape === 'round' ? Math.min(0.8, W / 2, H / 2) : 0;
            const boxPath = (bx: number, by: number) =>
              r > 0
                ? `M${n(bx + r)} ${n(by)}H${n(bx + W - r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + W)} ${n(by + r)}V${n(by + H - r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + W - r)} ${n(by + H)}H${n(bx + r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx)} ${n(by + H - r)}V${n(by + r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + r)} ${n(by)}Z`
                : `M${n(bx)} ${n(by)}H${n(bx + W)}V${n(by + H)}H${n(bx)}Z`;
            // a stack: copies of the row behind, each 1.2 mm up and to the right (without their texts)
            for (let s2 = tStack - 1; s2 >= 1; s2--)
              for (let k = 0; k < N; k++) {
                if (k === skipAt) continue;
                const bx = (dir === 'row' ? x0 + k * (W + gap) : x0) + 1.2 * s2;
                const by = (dir === 'row' ? y0 : y0 + k * (H + gap)) - 1.2 * s2;
                out.item({ ...tst, fill: fillOf(k), d: boxPath(bx, by) });
                out.extend([[bx + W, by]], (st.width ?? 0) / 2);
              }
            for (let k = 0; k < N; k++) {
              const bx = dir === 'row' ? x0 + k * (W + gap) : x0;
              const by = dir === 'row' ? y0 : y0 + k * (H + gap);
              const cx = bx + W / 2;
              const cy = by + H / 2;
              if (tDepth > 0 && k !== skipAt) {
                const F = blockFaces(bx, by, W, H, tDepth);
                const base = fillOf(k);
                out.item({ ...tst, d: F.top, fill: base === 'none' ? 'none' : shadeHex(base, 0.1) });
                out.item({ ...tst, d: F.side, fill: base === 'none' ? 'none' : shadeHex(base, 0.22) });
                out.extend([F.reach], (st.width ?? 0) / 2);
              }
              if (k === skipAt) {
                drawText(skipMark, v, [cx, cy], skipStyle, out, { anchor: 'middle', baseline: 'middle' });
              } else {
                const d = r > 0
                  ? `M${n(bx + r)} ${n(by)}H${n(bx + W - r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + W)} ${n(by + r)}V${n(by + H - r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + W - r)} ${n(by + H)}H${n(bx + r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx)} ${n(by + H - r)}V${n(by + r)}A${n(r)} ${n(r)} 0 0 1 ${n(bx + r)} ${n(by)}Z`
                  : `M${n(bx)} ${n(by)}H${n(bx + W)}V${n(by + H)}H${n(bx)}Z`;
                out.item({ ...tst, fill: fillOf(k), d });
                drawText(texts[k]!, v, [cx, cy], o, out, { anchor: 'middle', baseline: 'middle' });
              }
              out.anchor(`c${k}`, [cx, cy]);
              out.anchor(`left${k}`, [bx, cy]);
              out.anchor(`right${k}`, [bx + W, cy]);
              out.anchor(`top${k}`, [cx, by]);
              out.anchor(`bottom${k}`, [cx, by + H]);
              out.anchor(`topLeft${k}`, [bx, by]);
              out.anchor(`topRight${k}`, [bx + W, by]);
              out.anchor(`bottomLeft${k}`, [bx, by + H]);
              out.anchor(`bottomRight${k}`, [bx + W, by + H]);
            }
            const x1 = dir === 'row' ? x0 + total : x0 + W;
            const y1 = dir === 'row' ? y0 + H : y0 + total;
            const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
            out.extend(corners, (st.width ?? 0) / 2);
            out.anchor('center', [(x0 + x1) / 2, (y0 + y1) / 2]);
            out.anchor('left', [x0, (y0 + y1) / 2]);
            out.anchor('right', [x1, (y0 + y1) / 2]);
            out.anchor('top', [(x0 + x1) / 2, y0]);
            out.anchor('bottom', [(x0 + x1) / 2, y1]);
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'matrix': {
        const at = point(`${path}.at`, o.at, f, deps);
        if ((o.rows === undefined) === (o.values === undefined)) {
          err(path, "写 rows（每行一个字符串，一个字符一格，如 '1100'）或 values（二维列表）其中一个");
          break;
        }
        const grid: string[][] = o.rows !== undefined ? (Array.isArray(o.rows) ? o.rows.map((r) => [...String(r)]) : []) : Array.isArray(o.values) ? o.values.map((r) => (Array.isArray(r) ? r.map((x) => String(x)) : [])) : [];
        if (!grid.length || !grid[0].length) err(path, '至少要有一行一格');
        else if (grid.some((r) => r.length !== grid[0].length)) err(path, `每行的格数要一样（第 1 行 ${grid[0].length} 格，第 ${grid.findIndex((r) => r.length !== grid[0].length) + 1} 行 ${grid.find((r) => r.length !== grid[0].length)!.length} 格）`);
        const colors = o.colors && typeof o.colors === 'object' ? o.colors : {};
        // numbers through a colour map (a similarity or attention matrix): `colormap` with `range` [lo, hi]
        let mScale: ColorScale | null = null;
        const mRange = o.range;
        if (o.colormap !== undefined || o.range !== undefined) {
          if (o.colors !== undefined) err(`${path}.colors`, 'colors（按类别）和 colormap（按数值）只写一个');
          const r = colorScale(o.colormap, {}, (c) => (isColour(c) ? (colour(c) ?? null) : null));
          if ('error' in r) err(`${path}.colormap`, r.error);
          else mScale = r.scale;
          if (!(Array.isArray(mRange) && mRange.length === 2 && mRange.every((x) => typeof x === 'number' && Number.isFinite(x)) && mRange[1] > mRange[0])) err(`${path}.range`, 'range 写 [最小, 最大]（数值配色的两端，例如 [0, 1]）');
          else {
            const bad = grid.flat().filter((x) => !Number.isFinite(Number(x)) || Number(x) < mRange[0] || Number(x) > mRange[1]);
            if (bad.length) err(`${path}.values`, `这些值不在 range [${mRange[0]}, ${mRange[1]}] 里或不是数：${[...new Set(bad)].slice(0, 6).join('、')}`);
          }
        } else {
          const missing = [...new Set(grid.flat())].filter((k) => !(k in colors));
          if (missing.length) err(`${path}.colors`, `没有给这些值上色：${missing.map((k) => JSON.stringify(k)).join('、')}`);
        }
        const cellColour = (k: string) => (mScale && Array.isArray(mRange) ? mScale.at((Number(k) - mRange[0]) / (mRange[1] - mRange[0])) : colour(colors[k])!);
        for (const [k, c] of Object.entries(colors)) if (!isColour(c)) err(`${path}.colors.${k}`, `"${c}" 不是颜色`);
        const cell = o.cell ?? 3;
        const [cw, ch] = typeof cell === 'number' ? [cell, cell] : Array.isArray(cell) && cell.length === 2 ? cell : [NaN, NaN];
        if (!(cw > 0 && ch > 0)) err(`${path}.cell`, 'cell 写格子边长，或 [宽, 高]（mm，正数）');
        const gap = o.gap ?? 0;
        if (!(typeof gap === 'number' && gap >= 0)) err(`${path}.gap`, 'gap 写不小于 0 的数（mm）');
        const origin = o.origin ?? 'topLeft';
        const MORIGINS = ['center', 'left', 'right', 'top', 'bottom', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
        if (!MORIGINS.includes(origin)) err(`${path}.origin`, `origin 写 ${MORIGINS.join('、')} 之一`);
        const rowLabels = (o.rowLabels ?? []).map((t, k) => textOf(`${path}.rowLabels[${k}]`, t));
        const colLabels = (o.colLabels ?? []).map((t, k) => textOf(`${path}.colLabels[${k}]`, t));
        if (o.rowLabels && o.rowLabels.length !== grid.length) err(`${path}.rowLabels`, `要写 ${grid.length} 个（每行一个）`);
        if (o.colLabels && o.colLabels.length !== (grid[0]?.length ?? 0)) err(`${path}.colLabels`, `要写 ${grid[0]?.length ?? 0} 个（每列一个）`);
        const cellText = o.text === true ? grid.map((r, i) => r.map((x, j) => textOf(`${path}.values[${i}][${j}]`, x))) : null;
        const mDepth = o.depth ?? 0;
        if (!(typeof mDepth === 'number' && mDepth >= 0)) err(`${path}.depth`, 'depth 写不小于 0 的数（mm，整块向右上方的厚度）');
        const hl = o.highlight === undefined ? [] : Array.isArray(o.highlight) ? o.highlight : [];
        const hlCells = hl.map((name) => {
          const m = typeof name === 'string' ? /^r(\d+)c(\d+)$/.exec(name) : null;
          if (!m || Number(m[1]) >= grid.length || Number(m[2]) >= (grid[0]?.length ?? 0)) {
            err(`${path}.highlight`, `"${name}" 不是格子名（写 'r行c列'，从 0 数，如 'r0c2'）`);
            return null;
          }
          return [Number(m[1]), Number(m[2])] as [number, number];
        });
        const hlColour = colour(o.highlightColor ?? '#D55E00');
        if (o.highlightColor !== undefined && !isColour(o.highlightColor)) err(`${path}.highlightColor`, `"${o.highlightColor}" 不是颜色`);
        // the lines between cells: in the stroke colour (default white) when they touch, none when apart
        const lineColour = o.stroke !== undefined ? colour(o.stroke) : gap > 0 ? 'none' : '#FFFFFF';
        const lw = o.width !== undefined ? st.width ?? 0.5 * PT : 0.5 * PT;
        const luminance = (hexc: string) => {
          const m = /^#([0-9a-f]{6})$/i.exec(hexc);
          if (!m) return 1;
          const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((u) => (u <= 0.03928 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
          return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        if (at && (mScale ? Array.isArray(mRange) : grid.flat().every((k) => k in colors)) && grid.length && cw > 0 && ch > 0)
          draw = (v, an, out) => {
            const R = grid.length;
            const C = grid[0].length;
            const GW = C * cw + (C - 1) * gap;
            const GH = R * ch + (R - 1) * gap;
            const [ax, ay] = at(v, an);
            const x0 = /Left$|^left$/.test(origin) ? ax : /Right$|^right$/.test(origin) ? ax - GW : ax - GW / 2;
            const y0 = /^top/.test(origin) ? ay : /^bottom/.test(origin) ? ay - GH : ay - GH / 2;
            // a block: the top row's tops and the right column's sides behind, each cell's colour darker
            if (mDepth > 0)
              for (let i = 0; i < R; i++)
                for (let j = 0; j < C; j++) {
                  if (i > 0 && j < C - 1 && gap === 0) continue;
                  const F = blockFaces(x0 + j * (cw + gap), y0 + i * (ch + gap), cw, ch, mDepth);
                  const base = cellColour(grid[i][j]);
                  if (i === 0 || gap > 0) out.item({ ...st, fill: shadeHex(base, 0.1), stroke: lineColour, width: lw, d: F.top });
                  if (j === C - 1 || gap > 0) out.item({ ...st, fill: shadeHex(base, 0.22), stroke: lineColour, width: lw, d: F.side });
                  out.extend([F.reach], lw / 2);
                }
            for (let i = 0; i < R; i++)
              for (let j = 0; j < C; j++) {
                const bx = x0 + j * (cw + gap);
                const by = y0 + i * (ch + gap);
                const fillC = cellColour(grid[i][j]);
                out.item({ ...st, fill: fillC, stroke: lineColour, width: lw, d: `M${n(bx)} ${n(by)}H${n(bx + cw)}V${n(by + ch)}H${n(bx)}Z` });
                out.anchor(`r${i}c${j}`, [bx + cw / 2, by + ch / 2]);
                if (cellText) drawText(cellText[i][j]!, v, [bx + cw / 2, by + ch / 2], { ...o, color: o.color ?? (luminance(fillC) < 0.25 ? '#FFFFFF' : '#000000') }, out, { anchor: 'middle', baseline: 'middle' });
              }
            // highlighted cells: outlined on top of the grid
            for (const c of hlCells) {
              if (!c) continue;
              const bx = x0 + c[1] * (cw + gap);
              const by = y0 + c[0] * (ch + gap);
              out.item({ fill: 'none', stroke: hlColour!, width: 0.8 * PT, d: `M${n(bx)} ${n(by)}H${n(bx + cw)}V${n(by + ch)}H${n(bx)}Z` });
            }
            // edges of each column (top, bottom) and row (left, right), for braces and connectors over a part
            for (let j = 0; j < C; j++) {
              const bx = x0 + j * (cw + gap);
              out.anchor(`topLeft${j}`, [bx, y0]);
              out.anchor(`topRight${j}`, [bx + cw, y0]);
              out.anchor(`bottomLeft${j}`, [bx, y0 + GH]);
              out.anchor(`bottomRight${j}`, [bx + cw, y0 + GH]);
            }
            for (let i = 0; i < R; i++) {
              const by = y0 + i * (ch + gap);
              out.anchor(`leftTop${i}`, [x0, by]);
              out.anchor(`leftBottom${i}`, [x0, by + ch]);
              out.anchor(`rightTop${i}`, [x0 + GW, by]);
              out.anchor(`rightBottom${i}`, [x0 + GW, by + ch]);
            }
            rowLabels.forEach((t, i) => t !== null && drawText(t, v, [x0 - 1, y0 + i * (ch + gap) + ch / 2], o, out, { anchor: 'end', baseline: 'middle' }));
            colLabels.forEach((t, j) => t !== null && drawText(t, v, [x0 + j * (cw + gap) + cw / 2, y0 - 1], o, out, { anchor: 'middle', baseline: 'bottom' }));
            const corners: [number, number][] = [[x0, y0], [x0 + GW, y0], [x0 + GW, y0 + GH], [x0, y0 + GH]];
            out.extend(corners, lw / 2);
            out.anchor('center', [x0 + GW / 2, y0 + GH / 2]);
            out.anchor('left', [x0, y0 + GH / 2]);
            out.anchor('right', [x0 + GW, y0 + GH / 2]);
            out.anchor('top', [x0 + GW / 2, y0]);
            out.anchor('bottom', [x0 + GW / 2, y0 + GH]);
            out.anchor('topLeft', corners[0]);
            out.anchor('topRight', corners[1]);
            out.anchor('bottomRight', corners[2]);
            out.anchor('bottomLeft', corners[3]);
          };
        break;
      }
      case 'group': {
        const members = Array.isArray(o.members) ? o.members : [];
        if (!members.length || !members.every((m) => typeof m === 'string')) {
          err(`${path}.members`, '写组里的对象名（列表，如 [\'enc\', \'dec\']）');
          break;
        }
        for (const m of members) {
          if (m === path.replace(/^objects\./, '')) err(`${path}.members`, '组不能包含自己');
          else if (!(asset.objects ?? {})[m]) err(`${path}.members`, `没有对象 ${m}`);
          else deps.push(m);
        }
        const pad = o.padding ?? 3;
        // one number, [sides, top and bottom], or [top, right, bottom, left] as in CSS
        const [pT, pR, pB, pL] = typeof pad === 'number' ? [pad, pad, pad, pad] : Array.isArray(pad) && pad.length === 2 ? [pad[1], pad[0], pad[1], pad[0]] : Array.isArray(pad) && pad.length === 4 ? pad : [NaN, NaN, NaN, NaN];
        if (![pT, pR, pB, pL].every((x) => typeof x === 'number' && x >= 0)) err(`${path}.padding`, 'padding 写一个数、[左右, 上下] 或 [上, 右, 下, 左]（mm，不小于 0）');
        const gx = Math.min(pL, pR);
        const gy = Math.min(pT, pB);
        const title = o.text === undefined ? null : textOf(`${path}.text`, o.text);
        const textAt = o.textAt ?? 'topLeft';
        const PLACES = ['topLeft', 'top', 'topRight', 'bottomLeft', 'bottom', 'bottomRight', 'aboveLeft', 'above'];
        if (!PLACES.includes(textAt)) err(`${path}.textAt`, `textAt 写 ${PLACES.map((x) => `'${x}'`).join('、')} 之一`);
        const radius = o.radius ?? 1.5;
        if (!(typeof radius === 'number' && radius >= 0)) err(`${path}.radius`, 'radius 写不小于 0 的数（mm）');
        // gray dashed outline, no fill, unless written
        const gst: Partial<Item> = {
          ...st,
          stroke: o.stroke === undefined ? '#8C8C8C' : st.stroke,
          fill: colour(o.fill) ?? 'none',
          ...(o.dash === undefined ? { dash: '1.4 0.9' } : {}),
        };
        under = members;
        draw = (v, an, out) => {
          const boxes = members.map((m) => {
            const b = liveScene?.boxes[m];
            if (!b) throw new Error(`${path}：组员 ${m} 没有画出东西`);
            return b;
          });
          let x0 = Math.min(...boxes.map((b) => b.x0)) - pL;
          let y0 = Math.min(...boxes.map((b) => b.y0)) - pT;
          let x1 = Math.max(...boxes.map((b) => b.x1)) + pR;
          let y1 = Math.max(...boxes.map((b) => b.y1)) + pB;
          // the title: inside on its side (that padding grows to hold it), or outside above
          const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
          const lines = title === null ? [] : splitStyledLines(title);
          const lineGap = (o.size !== undefined ? o.size * PT : textSize) * 1.25;
          const probes = lines.map((l) => drawText(l, v, [0, 0], o, quiet, { anchor: 'start', baseline: 'baseline' }));
          // the block's height: every line is probed at the same baseline, so the later ones are lineGap lower each
          const th = probes.length ? probes[probes.length - 1].y1 + (lines.length - 1) * lineGap - probes[0].y0 : 0;
          const inside = !textAt.startsWith('above');
          const top = textAt.startsWith('top') || !inside;
          if (lines.length && inside) {
            if (top) y0 -= th + 1;
            else y1 += th + 1;
          }
          // a title wider than the members: the box grows to hold it (both sides for a centred title)
          if (lines.length) {
            const tw = Math.max(...probes.map((b) => b.x1 - b.x0)) + 2 * Math.max(gx, 1.5);
            const grow = tw - (x1 - x0);
            if (grow > 0) {
              if (/Left$/.test(textAt)) x1 += grow;
              else if (/Right$/.test(textAt)) x0 -= grow;
              else {
                x0 -= grow / 2;
                x1 += grow / 2;
              }
            }
          }
          const W = x1 - x0;
          const H = y1 - y0;
          const r = Math.min(radius, W / 2, H / 2);
          const d = r > 0
            ? `M${n(x0 + r)} ${n(y0)}H${n(x1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1)} ${n(y0 + r)}V${n(y1 - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x1 - r)} ${n(y1)}H${n(x0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0)} ${n(y1 - r)}V${n(y0 + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x0 + r)} ${n(y0)}Z`
            : `M${n(x0)} ${n(y0)}H${n(x1)}V${n(y1)}H${n(x0)}Z`;
          out.item({ ...gst, d });
          const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
          out.extend(corners, (st.width ?? 0) / 2);
          out.path([...corners, corners[0]]);
          if (lines.length) {
            const anchor = /Left$/.test(textAt) ? 'start' : /Right$/.test(textAt) ? 'end' : 'middle';
            const x = anchor === 'start' ? x0 + Math.max(gx, 1.5) : anchor === 'end' ? x1 - Math.max(gx, 1.5) : (x0 + x1) / 2;
            // first baseline: from the top of the block
            let yTop = !inside ? y0 - 1 - th : top ? y0 + gy * 0.5 + 0.5 : y1 - gy * 0.5 - 0.5 - th;
            if (top && inside) yTop = y0 + Math.min(gy, 1.5);
            if (!top && inside) yTop = y1 - Math.min(gy, 1.5) - th;
            let base = yTop - probes[0].y0;
            lines.forEach((l) => {
              drawText(l, v, [x, base], o, out, { anchor, baseline: 'baseline' });
              base += lineGap;
            });
          }
          out.anchor('center', [(x0 + x1) / 2, (y0 + y1) / 2]);
          out.anchor('left', [x0, (y0 + y1) / 2]);
          out.anchor('right', [x1, (y0 + y1) / 2]);
          out.anchor('top', [(x0 + x1) / 2, y0]);
          out.anchor('bottom', [(x0 + x1) / 2, y1]);
          out.anchor('topLeft', corners[0]);
          out.anchor('topRight', corners[1]);
          out.anchor('bottomRight', corners[2]);
          out.anchor('bottomLeft', corners[3]);
        };
        break;
      }
      case 'connector': {
        // an end: a node (cut at its outline) or a point
        const end = (key: 'from' | 'to', e: unknown = o[key]) => {
          if (typeof e === 'string' && !e.includes('.')) {
            const t = asset.objects[e] as DiagramObject | undefined;
            const fr = !t && e !== 'page' ? frames.get(e) : undefined;
            // a plot's frame: its box
            if (fr?.box) return { frame: { ...fr.box } as Box, shape: 'rect' };
            if (!t || ['connector', 'callout'].includes(t.type)) {
              err(`${path}.${key}`, `${e} 不是对象或坐标系；连到一个点请写坐标或锚点（如 'a.right'）`);
              return null;
            }
            deps.push(e);
            // anything else drawn (a label, rect, brace, table, …): its box
            if (!BOXED.has(t.type)) return { node: e, shape: t.type === 'circle' || t.type === 'ellipse' ? 'ellipse' : t.type === 'hull' ? 'poly' : 'rect' };
            return { node: e, shape: t.type === 'icon' || t.type === 'matrix' || (t.type === 'tokens' && (t.shape ?? 'rect') === 'rect') ? 'rect' : t.type === 'group' ? ((t.radius ?? 1.5) > 0 ? 'round' : 'rect') : (({ circle: 'ellipse', trapezoid: 'rect', cylinder: 'rect', arrow: 'rect' } as Record<string, string>)[(t as { shape?: string }).shape ?? ''] ?? (t as { shape?: string }).shape ?? ((t as { depth?: number }).depth ? 'rect' : 'round')) };
          }
          const p = point(`${path}.${key}`, e as Point, f, deps);
          return p ? { p } : null;
        };
        // one end may be a list: one connector fanning out to several boxes (or in from several): a list of names (or
        // anchors), not a point. Two entries one of which is an anchor ['b.left', 'a.center'] are a point (b's x, a's y),
        // as everywhere else; a fan to two anchors is two connectors
        const many = (key: 'from' | 'to') => {
          const e = o[key] as unknown;
          if (!Array.isArray(e) || !e.every((x) => typeof x === 'string' && /^[\p{L}_][\p{L}\p{N}_·]*(\.[\p{L}_][\p{L}\p{N}_]*)?$/u.test(x))) return false;
          return o.fan === true || !(e.length === 2 && e.some((x) => (x as string).includes('.')));
        };
        const fanOut = many('to');
        const fanIn = many('from');
        const endsOf = (key: 'from' | 'to') => {
          const list = o[key] as unknown as (string | Point)[];
          if (list.length < 2) err(`${path}.${key}`, '列表里至少写两个对象');
          return list.map((e) => end(key, e));
        };
        if (fanOut && fanIn) err(path, 'from 和 to 不能都是列表（一个对多个，或多个对一个）');
        const As = fanIn ? endsOf('from') : [end('from')];
        const Bs = fanOut ? endsOf('to') : [end('to')];
        const A = As[0];
        const B = Bs[0];
        // one to many: elbows by default (a trunk and branches); otherwise straight
        const route = o.route ?? (fanIn || fanOut ? 'elbow' : 'straight');
        const via = o.via ?? 0.5;
        if (!(typeof via === 'number' && via > 0 && via < 1)) err(`${path}.via`, 'via 写 0 到 1 之间的数：拐弯（或分叉）的地方在两端之间的位置，0.5 是正中');
        if (o.via !== undefined && route !== 'elbow') err(`${path}.via`, "via（拐弯处的位置）只和 route: 'elbow' 一起用");
        const textAt = o.textAt;
        if (textAt !== undefined && !(typeof textAt === 'number' && textAt >= 0 && textAt <= 1)) err(`${path}.textAt`, 'textAt 写 0 到 1 之间的数：文字放在连线全长的这个位置（0 起点，1 终点）');
        const textSide = o.textSide;
        if (textSide !== undefined && !['above', 'below', 'left', 'right'].includes(textSide)) err(`${path}.textSide`, "textSide 写 'above'、'below'、'left' 或 'right'");
        const loopSide = o.side ?? 'right';
        if (!['top', 'right', 'bottom', 'left'].includes(loopSide)) err(`${path}.side`, "side 写 'top'、'right'、'bottom' 或 'left'（自环画在框的哪一边）");
        const ROUTES = ['straight', 'elbow', 'corner', 'curve', 'over', 'under', 'auto'];
        const margin = o.margin ?? 2;
        if (!(typeof margin === 'number' && margin > 0)) err(`${path}.margin`, 'margin 写正数（mm，自动路由离别的框至少多远）');
        if (o.margin !== undefined && route !== 'auto') err(`${path}.margin`, "margin 只和 route: 'auto' 一起用");
        const bend = o.bend;
        if (bend !== undefined && !(typeof bend === 'number' && Number.isFinite(bend))) err(`${path}.bend`, 'bend 写一个数（mm，曲线偏离直线的距离，正数向前进方向的左边）');
        if (bend !== undefined && route !== 'curve') err(`${path}.bend`, "bend 只和 route: 'curve' 一起用");
        const clearance = o.clearance ?? 3;
        // over/under at a height of one's own (a point or anchor: its y), instead of clearing everything between
        const levelAt = o.level !== undefined ? point(`${path}.level`, o.level, f, deps) : null;
        if (o.level !== undefined && route !== 'over' && route !== 'under') err(`${path}.level`, "level（跳连横段的高度）只和 route: 'over' 或 'under' 一起用");
        if (o.level !== undefined && o.clearance !== undefined) err(`${path}.level`, 'level 和 clearance 只写一个');
        if (!(typeof clearance === 'number' && clearance >= 0)) err(`${path}.clearance`, 'clearance 写不小于 0 的数（mm）');
        if (o.clearance !== undefined && route !== 'over' && route !== 'under') err(`${path}.clearance`, "clearance 只和 route: 'over' / 'under' 一起用");
        const shift = o.shift ?? 0;
        if (!(typeof shift === 'number' && Number.isFinite(shift))) err(`${path}.shift`, 'shift 写一个数（mm）');
        if (o.shift !== undefined && !['straight', 'elbow', 'corner'].includes(route)) err(`${path}.shift`, "shift（平行错开）只和 route: 'straight'、'elbow' 或 'corner' 一起用");
        if ((fanIn || fanOut) && !['straight', 'elbow', 'curve'].includes(route)) err(`${path}.route`, "一对多的连线 route 写 'elbow'（默认）、'straight' 或 'curve'");
        // both ends written as the same side anchor of a box or icon ('a.right', 'b.right'): an elbow goes round
        const sideOf = (e: unknown) => {
          const m = typeof e === 'string' ? /^([^.]+)\.(left|right|top|bottom)$/.exec(e) : null;
          const t = m ? (asset.objects[m[1]] as DiagramObject | undefined) : undefined;
          return m && t && BOXED.has(t.type) ? m[2] : null;
        };
        const sameSide = sideOf(o.from) && sideOf(o.from) === sideOf(o.to) ? sideOf(o.from) : null;
        // how each end leaves a side anchor: level ('h', out of left or right) or upright ('v', top or bottom)
        const endSides = [o.from, o.to].map((e) => {
          const sd = typeof e === 'string' ? sideOf(e) : null;
          return sd === 'left' || sd === 'right' ? 'h' : sd === 'top' || sd === 'bottom' ? 'v' : null;
        });
        if (!ROUTES.includes(route)) err(`${path}.route`, `route 写 ${ROUTES.map((r) => `'${r}'`).join('、')} 之一`);
        const label = o.text === undefined ? null : textOf(`${path}.text`, o.text);
        const arrow = o.arrow ?? 'end';
        const cst = { ...st, fill: 'none' };
        if (As.every(Boolean) && Bs.every(Boolean))
          draw = (v, an, out) => {
            type End = NonNullable<(typeof As)[number]>;
            const geo = (e: End) => {
              if ('p' in e) return { c: e.p!(v, an), box: null as Box | null, shape: '' };
              if ('frame' in e && e.frame) {
                const F = e.frame;
                return { c: [(F.x0 + F.x1) / 2, (F.y0 + F.y1) / 2] as [number, number], box: F as Box | null, shape: 'rect' };
              }
              // an outline drawn as a polygon (a hull): its own points, cut there rather than at the box
              if (e.shape === 'poly') {
                const P = livePaths[e.node!]?.[0];
                const bx = liveScene?.boxes[e.node!];
                if (!P || !bx || !an[`${e.node}.center`]) throw new Error(`${path}：${e.node} 还没画出来`);
                return { c: an[`${e.node}.center`], box: { ...bx } as Box | null, shape: 'poly', poly: P.slice(0, -1) as [number, number][] };
              }
              const tl = an[`${e.node}.topLeft`];
              const br = an[`${e.node}.bottomRight`];
              const c = an[`${e.node}.center`];
              if (!tl || !br || !c) {
                const bx = liveScene?.boxes[e.node!];
                if (!bx) throw new Error(`${path}：${e.node} 还没画出来`);
                return { c: [(bx.x0 + bx.x1) / 2, (bx.y0 + bx.y1) / 2] as [number, number], box: { ...bx } as Box | null, shape: e.shape as string };
              }
              return { c, box: { x0: tl[0], y0: tl[1], x1: br[0], y1: br[1] } as Box | null, shape: e.shape as string };
            };
            const a = geo(A!);
            const b = geo(B!);
            // two boxes that touch or overlap: an outline-to-outline join has no length, or runs backwards
            if (a.box && b.box && a.shape !== 'poly' && b.shape !== 'poly' && !(fanIn || fanOut)) {
              const gx = Math.max(a.box.x0, b.box.x0) - Math.min(a.box.x1, b.box.x1);
              const gy = Math.max(a.box.y0, b.box.y0) - Math.min(a.box.y1, b.box.y1);
              const holds = (p: Box, q: Box) => p.x0 <= q.x0 && p.y0 <= q.y0 && p.x1 >= q.x1 && p.y1 >= q.y1;
              if (gx < 0.05 && gy < 0.05 && !holds(a.box, b.box) && !holds(b.box, a.box)) {
                const icons = [o.from, o.to].some((e) => typeof e === 'string' && (asset.objects[e.split('.')[0]] as { type?: string } | undefined)?.type === 'icon');
                throw new Error(
                  `${path}：${String(o.from)} 和 ${String(o.to)} 的框${gx > -0.05 || gy > -0.05 ? '首尾相接' : '互相重叠'}，从框边连到框边没有长度或会画反` +
                    (icons ? '（图标的框是 width × height 的整块，图形本身可能只占一部分）' : '') +
                    '：把它们拉开，或连到锚点上',
                );
              }
            }
            // where the ray from the centre towards `to` leaves the outline
            const cut = (g: ReturnType<typeof geo>, toward: [number, number]): [number, number] => {
              if (!g.box) return g.c;
              const [cx, cy] = g.c;
              const dx = toward[0] - cx;
              const dy = toward[1] - cy;
              const hw = (g.box.x1 - g.box.x0) / 2;
              const hh = (g.box.y1 - g.box.y0) / 2;
              if (dx === 0 && dy === 0) return g.c;
              if (g.shape === 'poly' && 'poly' in g && g.poly) return rayExit(g.poly, g.c, [dx, dy]);
              let t: number;
              if (g.shape === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
              else t = Math.min(dx !== 0 ? hw / Math.abs(dx) : Infinity, dy !== 0 ? hh / Math.abs(dy) : Infinity);
              return [cx + dx * t, cy + dy * t];
            };
            /** Where the ray from p (inside g) along d leaves g's outline (box or ellipse). */
            const exit = (g: ReturnType<typeof geo>, p: [number, number], d: [number, number]): [number, number] => {
              if (!g.box) return p;
              if (g.shape === 'poly' && 'poly' in g && g.poly) return rayExit(g.poly, p, d);
              if (g.shape === 'ellipse') {
                const [cx, cy] = g.c;
                const A2 = ((g.box.x1 - g.box.x0) / 2) ** 2;
                const B2 = ((g.box.y1 - g.box.y0) / 2) ** 2;
                const px = p[0] - cx;
                const py = p[1] - cy;
                const qa = (d[0] * d[0]) / A2 + (d[1] * d[1]) / B2;
                const qb = 2 * ((px * d[0]) / A2 + (py * d[1]) / B2);
                const qc = (px * px) / A2 + (py * py) / B2 - 1;
                const t = (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa);
                return [p[0] + d[0] * t, p[1] + d[1] * t];
              }
              const tx = d[0] > 0 ? (g.box.x1 - p[0]) / d[0] : d[0] < 0 ? (g.box.x0 - p[0]) / d[0] : Infinity;
              const ty = d[1] > 0 ? (g.box.y1 - p[1]) / d[1] : d[1] < 0 ? (g.box.y0 - p[1]) / d[1] : Infinity;
              const t = Math.min(tx, ty);
              return [p[0] + d[0] * t, p[1] + d[1] * t];
            };
            /** Which side of g faces direction (dx, dy) most, and where its middle is. */
            const facing = (g: ReturnType<typeof geo>, dx: number, dy: number): { p: [number, number]; n: [number, number] } => {
              if (!g.box) return { p: g.c, n: Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1] };
              if (Math.abs(dx) >= Math.abs(dy)) {
                const sx = Math.sign(dx) || 1;
                return { p: [sx > 0 ? g.box.x1 : g.box.x0, g.c[1]], n: [sx, 0] };
              }
              const sy = Math.sign(dy) || 1;
              return { p: [g.c[0], sy > 0 ? g.box.y1 : g.box.y0], n: [0, sy] };
            };
            /** A cubic from the side of a facing b to the side of b facing a, leaving and entering square to them. */
            const sCurve = (a0: ReturnType<typeof geo>, b0: ReturnType<typeof geo>): [number, number][] => {
              const dx = b0.c[0] - a0.c[0];
              const dy = b0.c[1] - a0.c[1];
              const s0 = facing(a0, dx, dy);
              const e0 = facing(b0, -dx, -dy);
              const reach = Math.max(2, Math.hypot(e0.p[0] - s0.p[0], e0.p[1] - s0.p[1]) * 0.45);
              return bezier(s0.p, [s0.p[0] + s0.n[0] * reach, s0.p[1] + s0.n[1] * reach], [e0.p[0] + e0.n[0] * reach, e0.p[1] + e0.n[1] * reach], e0.p);
            };
            // one to many (or many to one): a trunk out of the single box, a branch into each of the others
            if (As.length > 1 || Bs.length > 1) {
              const one = geo((As.length > 1 ? B : A)!);
              const others = (As.length > 1 ? As : Bs).map((e) => geo(e!));
              const mx = others.reduce((sum, g) => sum + g.c[0], 0) / others.length - one.c[0];
              const my = others.reduce((sum, g) => sum + g.c[1], 0) / others.length - one.c[1];
              const routes: [number, number][][] = [];
              if (route === 'straight') for (const g of others) routes.push([cut(one, g.c), cut(g, one.c)]);
              else if (route === 'curve') for (const g of others) routes.push(sCurve(one, g));
              else {
                // the trunk leaves towards where the others all are: all of them above or below (left or right) of the
                // box decides it; else the larger mean offset
                const bx = (g: { c: [number, number]; box: Box | null }) => g.box ?? { x0: g.c[0], y0: g.c[1], x1: g.c[0], y1: g.c[1] };
                const ob = bx(one);
                const vertical = others.every((g) => bx(g).y0 >= ob.y1) || others.every((g) => bx(g).y1 <= ob.y0);
                const sideways = others.every((g) => bx(g).x0 >= ob.x1) || others.every((g) => bx(g).x1 <= ob.x0);
                const horiz = vertical !== sideways ? sideways : Math.abs(mx) >= Math.abs(my);
                const s0 = facing(one, horiz ? mx : 0, horiz ? 0 : my);
                const ends = others.map((g) => facing(g, horiz ? -mx : 0, horiz ? 0 : -my).p);
                // the branch point half way between the box and the nearest of the others
                const k = horiz ? 0 : 1;
                const near = ends.reduce((m, e) => (Math.abs(e[k] - s0.p[k]) < Math.abs(m[k] - s0.p[k]) ? e : m), ends[0]);
                const split = s0.p[k] + (near[k] - s0.p[k]) * via;
                const junction: [number, number] = horiz ? [split, s0.p[1]] : [s0.p[0], split];
                for (const e of ends) routes.push(horiz ? [s0.p, junction, [split, e[1]], e] : [s0.p, junction, [e[0], split], e]);
              }
              // the arrow heads at the many ends (fan out) or at the one end (fan in, drawn once)
              const w = cst.width ?? 0.5 * PT;
              routes.forEach((r0, k) => {
                const r = As.length > 1 ? [...r0].reverse() : r0;
                // an elbow's branches share the trunk, whose head is drawn once; straight and curved branches each
                // meet the one box at their own point and each get a head
                // branches meeting the one box at one point (a curve's facing side): one head there, on the straightest
                const at = (q: [number, number][]) => q[0]; // every route starts on the one box
                const crowd = routes.map((q, j) => j).filter((j) => Math.hypot(at(routes[j])[0] - at(r0)[0], at(routes[j])[1] - at(r0)[1]) < 1.5);
                const off = (j: number) => {
                  const g = others[j];
                  const [ux, uy] = [g.c[0] - one.c[0], g.c[1] - one.c[1]];
                  return Math.abs(ux) >= Math.abs(uy) ? Math.abs(uy) : Math.abs(ux);
                };
                const lead = crowd.reduce((m, j) => (off(j) < off(m) - 1e-9 ? j : m), crowd[0]);
                const once = route === 'elbow' ? k === 0 : lead === k;
                const headAtEnd = As.length > 1 ? (arrow === 'end' || arrow === 'both') && once : arrow === 'end' || arrow === 'both';
                const headAtStart = As.length > 1 ? arrow === 'start' || arrow === 'both' : (arrow === 'start' || arrow === 'both') && once;
                strokeRoute(r, headAtStart, headAtEnd, w, out, cst);
                out.extend(r, w / 2);
                out.path(r);
              });
              out.anchor('start', routes[0][0]);
              out.anchor('end', routes[0][routes[0].length - 1]);
              if (label) {
                // beside the trunk (the shared first stretch), clear of every branch
                const r = As.length > 1 ? [...routes[0]].reverse() : routes[0];
                const p0 = r[0];
                const p1 = r[1];
                placeLabel(label, v, [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], [p1[0] - p0[0], p1[1] - p0[1]], routes, o, out);
              }
              return;
            }
            let pts: [number, number][];
            const inside = (q: [number, number], B: Box | null) => !!B && q[0] > B.x0 + 1e-6 && q[0] < B.x1 - 1e-6 && q[1] > B.y0 + 1e-6 && q[1] < B.y1 - 1e-6;
            const nameOf = (e: unknown) => (e as { node?: string }).node ?? '终点';
            if (!a.box && inside(a.c, b.box)) throw new Error(`${path}：起点在 ${nameOf(B)} 的框里面，箭头会画反；起点写在框外，或写成锚点（如 'x.right'）`);
            if (!b.box && inside(b.c, a.box)) throw new Error(`${path}：终点在 ${nameOf(A)} 的框里面，箭头会画反；终点写在框外，或写成锚点（如 'x.left'）`);
            const selfLoop = !!(A as { node?: string }).node && (A as { node?: string }).node === (B as { node?: string }).node;
            if (selfLoop) {
              // a loop on one side of the box: out and back in, LOOP_OUT + 2 mm beyond it
              const Bx = a.box!;
              const reach = o.loopSize ?? LOOP_OUT + 2;
              if (!(reach > 0)) throw new Error(`${path}.loopSize：写正数（mm，自环伸出框外多远）`);
              const hor = loopSide === 'left' || loopSide === 'right';
              const half = (hor ? Bx.y1 - Bx.y0 : Bx.x1 - Bx.x0) / 4;
              const sgn = loopSide === 'right' || loopSide === 'bottom' ? 1 : -1;
              const at0 = hor ? (sgn > 0 ? Bx.x1 : Bx.x0) : sgn > 0 ? Bx.y1 : Bx.y0;
              const P = (along: number, out0: number): [number, number] => (hor ? [at0 + sgn * out0, a.c[1] + along] : [a.c[0] + along, at0 + sgn * out0]);
              pts = bezier(P(-half, 0), P(-half * 1.4, reach * 1.33), P(half * 1.4, reach * 1.33), P(half, 0));
            } else if (route === 'straight' && shift) {
              // moved sideways by `shift` (two connectors between the same boxes, one each way)
              const dx = b.c[0] - a.c[0];
              const dy = b.c[1] - a.c[1];
              const L = Math.hypot(dx, dy) || 1;
              const nx = (-dy / L) * shift;
              const ny = (dx / L) * shift;
              const pa: [number, number] = [a.c[0] + nx, a.c[1] + ny];
              const pb: [number, number] = [b.c[0] + nx, b.c[1] + ny];
              pts = [exit(a, pa, [dx / L, dy / L]), exit(b, pb, [-dx / L, -dy / L])];
            } else if (route === 'straight') pts = [cut(a, b.c), cut(b, a.c)];
            else if (route === 'auto') {
              // around everything drawn in the way: the cheapest route along lines `margin` mm off the boxes, each turn
              // costing as much as 6 mm of line (so it prefers few bends), out of and into the sides that suit
              const holds = (q: [number, number], bx: Box) => q[0] > bx.x0 && q[0] < bx.x1 && q[1] > bx.y0 && q[1] < bx.y1;
              const fb = o.frame !== undefined ? frames.get(o.frame)?.box : undefined;
              const ownNames = new Set([(A as { node?: string }).node, (B as { node?: string }).node].filter(Boolean) as string[]);
              const SKIP = new Set(['connector', 'expand', 'hull', 'callout', 'brace', 'panelLabels', 'axes']);
              const obstacles: RBox[] = [];
              for (const [id, bx] of Object.entries(liveScene?.boxes ?? {})) {
                const t = asset.objects[id] as (DiagramObject & { aux?: boolean }) | undefined;
                if (!t || id === path.replace(/^objects\./, '') || SKIP.has(t.type) || t.aux || (t as { backdrop?: boolean }).backdrop) continue;
                // a box around either end (a group, a panel, a background) is where the route runs, not in its way
                if (!ownNames.has(id) && (holds(a.c, bx) || holds(b.c, bx))) continue;
                if (fb && !((bx.x0 + bx.x1) / 2 >= fb.x0 && (bx.x0 + bx.x1) / 2 <= fb.x1 && (bx.y0 + bx.y1) / 2 >= fb.y0 && (bx.y0 + bx.y1) / 2 <= fb.y1)) continue;
                obstacles.push(ownNames.has(id) ? { ...(id === (A as { node?: string }).node ? a.box! : b.box!) } : bx);
              }
              const sideOfEnd = (e: unknown): Side[] | undefined => {
                const sd = typeof e === 'string' ? /\.(left|right|top|bottom)$/.exec(e)?.[1] : undefined;
                return sd ? [sd as Side] : undefined;
              };
              const portsFor = (g: typeof a, e: unknown): Port[] => {
                if (!g.box) return (sideOfEnd(e) ?? (['left', 'right', 'top', 'bottom'] as Side[])).map((side) => ({ at: g.c, side }));
                const ps = portsOf(g.box, sideOfEnd(e));
                // a hull: leave from its outline, straight out of its centre (its anchors), not from its box
                const poly = 'poly' in g ? (g.poly as [number, number][] | undefined) : undefined;
                if (!poly) return ps;
                const D: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
                const B0 = g.box;
                return ps.map((q) => {
                  const at = rayExit(poly, g.c, D[q.side]);
                  const stub: [number, number] =
                    q.side === 'left' ? [B0.x0 - margin, at[1]] : q.side === 'right' ? [B0.x1 + margin, at[1]] : q.side === 'top' ? [at[0], B0.y0 - margin] : [at[0], B0.y1 + margin];
                  return { side: q.side, at, stub };
                });
              };
              // the legs of connectors drawn before: kept apart from, not run along
              const busy: [number, number, number, number][] = [];
              for (const [id, P] of Object.entries(livePaths))
                if ((asset.objects[id] as DiagramObject | undefined)?.type === 'connector')
                  for (const line of P) for (let k = 1; k < line.length; k++) busy.push([line[k - 1][0], line[k - 1][1], line[k][0], line[k][1]]);
              // a leg ending in an arrow head is at least the head's length and 0.6 mm more, so the head sits on a
              // straight piece (not across the last turn)
              const headLeg = Math.max(1.6, 6 * (cst.width ?? 0.5 * PT)) + 0.6;
              const D: Record<Side, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
              const lengthen = (ps: Port[], head: boolean) =>
                !head || margin >= headLeg
                  ? ps
                  : ps.map((q) => {
                      const s0 = q.stub ?? [q.at[0] + D[q.side][0] * margin, q.at[1] + D[q.side][1] * margin];
                      const extra = headLeg - margin;
                      return { ...q, stub: [s0[0] + D[q.side][0] * extra, s0[1] + D[q.side][1] * extra] as [number, number] };
                    });
              const r = orthogonalRoute(
                lengthen(portsFor(a, o.from), arrow === 'start' || arrow === 'both'),
                lengthen(portsFor(b, o.to), arrow === 'end' || arrow === 'both'),
                obstacles,
                margin,
                6,
                busy,
              );
              if (!r) throw new Error(`${path}：找不到绕开其他框的路线（margin ${margin} mm）：减小 margin，挪开挡路的框，或改用别的 route`);
              pts = r;
            } else if (route === 'curve') {
              if (bend === undefined) pts = sCurve(a, b);
              else {
                // a single bow `bend` mm off the straight join, cut at the outlines along the tangents
                const dx = b.c[0] - a.c[0];
                const dy = b.c[1] - a.c[1];
                const L = Math.hypot(dx, dy) || 1;
                const ctrl: [number, number] = [(a.c[0] + b.c[0]) / 2 + (dy / L) * 2 * bend, (a.c[1] + b.c[1]) / 2 - (dx / L) * 2 * bend];
                const s0 = cut(a, ctrl);
                const e0 = cut(b, ctrl);
                pts = bezier(s0, [s0[0] + (ctrl[0] - s0[0]) * (2 / 3), s0[1] + (ctrl[1] - s0[1]) * (2 / 3)], [e0[0] + (ctrl[0] - e0[0]) * (2 / 3), e0[1] + (ctrl[1] - e0[1]) * (2 / 3)], e0);
              }
            } else if (route === 'over' || route === 'under') {
              // a skip connection: up (down) out of a, along above (below) everything between, and down (up) into b
              const up = route === 'over';
              const lo = Math.min(a.c[0], b.c[0]);
              const hi = Math.max(a.c[0], b.c[0]);
              const own = new Set([(A as { node?: string }).node, (B as { node?: string }).node]);
              const level = up ? Math.min(a.box?.y0 ?? a.c[1], b.box?.y0 ?? b.c[1]) : Math.max(a.box?.y1 ?? a.c[1], b.box?.y1 ?? b.c[1]);
              // only what the run would touch: start `clearance` beyond the two ends and step past each box
              // in the way (between the two, within `clearance` of the run); boxes further off are left alone
              const blocks = Object.entries(liveScene?.boxes ?? {})
                .filter(([id, bx]) => {
                  const t = asset.objects[id] as DiagramObject | undefined;
                  // a panel or background holding either end is behind them, not in the way
                  const holds = (q: [number, number]) => q[0] >= bx.x0 && q[0] <= bx.x1 && q[1] >= bx.y0 && q[1] <= bx.y1;
                  if (holds(a.c) || holds(b.c)) return false;
                  // in a panel (a frame with a box): only what lies in that panel is in the way, not the rest of the page
                  const fb = o.frame !== undefined ? frames.get(o.frame)?.box : undefined;
                  if (fb && !((bx.x0 + bx.x1) / 2 >= fb.x0 && (bx.x0 + bx.x1) / 2 <= fb.x1 && (bx.y0 + bx.y1) / 2 >= fb.y0 && (bx.y0 + bx.y1) / 2 <= fb.y1)) return false;
                  return !own.has(id) && !!t && t.type !== 'group' && t.type !== 'connector' && bx.x1 > lo && bx.x0 < hi;
                })
                .map(([, bx]) => bx);
              let y = level + (up ? -clearance : clearance);
              const fixed = levelAt ? levelAt(v, an)[1] : null;
              if (fixed !== null) {
                if (up ? fixed > level - 0.5 : fixed < level + 0.5) throw new Error(`${path}：level 的高度（y = ${n(fixed)} mm）要在两端框的${up ? '上' : '下'}边之${up ? '上' : '下'}`);
                y = fixed;
              }
              for (let moved = fixed === null, k = 0; moved && k < 50; k++) {
                moved = false;
                for (const bx of blocks)
                  if (bx.y0 - clearance < y && y < bx.y1 + clearance) {
                    y = up ? bx.y0 - clearance : bx.y1 + clearance;
                    moved = true;
                  }
              }
              const sa: [number, number] = [a.c[0], up ? (a.box?.y0 ?? a.c[1]) : (a.box?.y1 ?? a.c[1])];
              const eb: [number, number] = [b.c[0], up ? (b.box?.y0 ?? b.c[1]) : (b.box?.y1 ?? b.c[1])];
              pts = [sa, [sa[0], y], [eb[0], y], eb];
            }
            else if (route === 'corner') {
              // one bend: out of the source's side facing the target, into the target's top or bottom
              const dx = b.c[0] - a.c[0];
              const dy = b.c[1] - a.c[1];
              const s0 = cut(a, [a.c[0] + Math.sign(dx || 1), a.c[1]]);
              const e0 = cut(b, [b.c[0], b.c[1] - Math.sign(dy || 1)]);
              if (b.box && (s0[0] - b.box.x0) * (s0[0] - b.box.x1) <= 0) throw new Error(`${path}：route: 'corner' 的起点在终点框的正上下方，改用 'elbow' 或 'straight'`);
              if (a.box && (e0[1] - a.box.y0) * (e0[1] - a.box.y1) <= 0) throw new Error(`${path}：route: 'corner' 的终点在起点框的正左右方，改用 'elbow' 或 'straight'`);
              // shift: to the right of travel on each leg (the level leg up or down, the upright leg sideways)
              const sy = shift * (dx > 0 ? 1 : -1);
              const sx = shift * (dy > 0 ? -1 : 1);
              pts = [[s0[0], s0[1] + sy], [e0[0] + sx, s0[1] + sy], [e0[0] + sx, e0[1]]];
            } else {
              const dx = b.c[0] - a.c[0];
              const dy = b.c[1] - a.c[1];
              const span = (g: ReturnType<typeof geo>, k: 0 | 1): [number, number] => (g.box ? (k === 0 ? [g.box.x0, g.box.x1] : [g.box.y0, g.box.y1]) : [g.c[k], g.c[k]]);
              const [ay0, ay1] = span(a, 1);
              const [by0, by1] = span(b, 1);
              const [ax0, ax1] = span(a, 0);
              const [bx0, bx1] = span(b, 0);
              const sideBySide = a.box && b.box && Math.max(ay0, by0) < Math.min(ay1, by1) && (ax1 <= bx0 || bx1 <= ax0);
              const stacked = a.box && b.box && Math.max(ax0, bx0) < Math.min(ax1, bx1) && (ay1 <= by0 || by1 <= ay0);
              /**
               * Where the line at `at` across `axis` (0: a horizontal line at y = at; 1: vertical at x = at) meets
               * the outline on side `dir` (+1 right/down, -1 left/up): rounded corners, pill ends and ellipses included.
               */
              const edge = (g: ReturnType<typeof geo>, axis: 0 | 1, at: number, dir: 1 | -1): number => {
                const B = g.box!;
                const [lo, hi] = axis === 0 ? [B.x0, B.x1] : [B.y0, B.y1];
                const [clo, chi] = axis === 0 ? [B.y0, B.y1] : [B.x0, B.x1];
                const half = (hi - lo) / 2;
                const mid = (lo + hi) / 2;
                const cross = (chi - clo) / 2;
                const t = at - (clo + chi) / 2; // offset across, from the centre line
                if (g.shape === 'ellipse') return mid + dir * half * Math.sqrt(Math.max(0, 1 - (t / cross) ** 2));
                const W = B.x1 - B.x0;
                const H = B.y1 - B.y0;
                const r = g.shape === 'round' ? Math.min(1.2, W / 2, H / 2) : g.shape === 'pill' ? H / 2 : 0;
                // corners are quarter circles of radius r (pill ends are two of them each)
                const rr = r;
                const inset = Math.abs(t) > cross - rr ? rr - Math.sqrt(Math.max(0, rr * rr - (Math.abs(t) - (cross - rr)) ** 2)) : 0;
                return mid + dir * (half - inset);
              };
              if (sideBySide) {
                // boxes beside each other: one level line across the middle of the height they share
                // shift: to the right of the direction of travel, as a straight connector's (y down: going right, down)
                const y = (Math.max(ay0, by0) + Math.min(ay1, by1)) / 2 + shift * (ax1 <= bx0 ? 1 : -1);
                if (shift && !(y > Math.max(ay0, by0) && y < Math.min(ay1, by1))) throw new Error(`${path}：shift ${shift} mm 让连线移出了两个框共同的高度范围`);
                const right = ax1 <= bx0 ? 1 : -1;
                pts = [[edge(a, 0, y, right), y], [edge(b, 0, y, right === 1 ? -1 : 1), y]];
              } else if (stacked) {
                const x = (Math.max(ax0, bx0) + Math.min(ax1, bx1)) / 2 + shift * (ay1 <= by0 ? -1 : 1);
                if (shift && !(x > Math.max(ax0, bx0) && x < Math.min(ax1, bx1))) throw new Error(`${path}：shift ${shift} mm 让连线移出了两个框共同的宽度范围`);
                const down = ay1 <= by0 ? 1 : -1;
                pts = [[x, edge(a, 1, x, down)], [x, edge(b, 1, x, down === 1 ? -1 : 1)]];
              } else if (sameSide) {
                // both ends on the same side of their boxes ('c.right' to 'd.right'): out of that side by LOOP_OUT mm,
                // along, and back in; a straight join would run along both outlines, where it cannot be seen
                const [ax, ay] = a.c;
                const [bx, by] = b.c;
                if (sameSide === 'right' || sameSide === 'left') {
                  const x = sameSide === 'right' ? Math.max(ax, bx) + LOOP_OUT : Math.min(ax, bx) - LOOP_OUT;
                  pts = [a.c, [x, ay], [x, by], b.c];
                } else {
                  const y = sameSide === 'bottom' ? Math.max(ay, by) + LOOP_OUT : Math.min(ay, by) - LOOP_OUT;
                  pts = [a.c, [ax, y], [bx, y], b.c];
                }
              } else if (endSides[0] && endSides[1] && (endSides[0] === 'h') !== (endSides[1] === 'h')) {
                // a side anchor at each end, one level and one upright ('a.right' to 'b.top'): one bend
                const s0 = a.c;
                const e0 = b.c;
                pts = endSides[0] === 'h' ? [s0, [e0[0], s0[1]], e0] : [s0, [s0[0], e0[1]], e0];
              } else if (endSides[0] ? endSides[0] === 'h' : endSides[1] ? endSides[1] === 'h' : Math.abs(dx) >= Math.abs(dy)) {
                // out of the facing sides, horizontally (or the way a side anchor leaves: 'a.right' goes right first,
                // whatever the boxes' offsets); turn at `via` of the way
                const s = cut(a, [a.c[0] + Math.sign(dx || 1), a.c[1]]);
                const e = cut(b, [b.c[0] - Math.sign(dx || 1), b.c[1]]);
                const mx = s[0] + (e[0] - s[0]) * via;
                pts = Math.abs(s[1] - e[1]) < 1e-9 ? [s, e] : [s, [mx, s[1]], [mx, e[1]], e];
              } else {
                const s = cut(a, [a.c[0], a.c[1] + Math.sign(dy || 1)]);
                const e = cut(b, [b.c[0], b.c[1] - Math.sign(dy || 1)]);
                const my = s[1] + (e[1] - s[1]) * via;
                pts = Math.abs(s[0] - e[0]) < 1e-9 ? [s, e] : [s, [s[0], my], [e[0], my], e];
              }
            }
            const w = cst.width ?? 0.5 * PT;
            // a route of no length draws nothing: say so (its two ends are one point)
            const routeLength = pts.slice(1).reduce((acc, q, k) => acc + Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]), 0);
            if (!(routeLength > 1e-6)) throw new Error(`${path}：起点和终点是同一个点（${n(pts[0][0])}, ${n(pts[0][1])} mm），连线长度为零`);
            // arrow heads on the first/last segment, the line stopping at their base
            strokeRoute(pts, arrow === 'start' || arrow === 'both', arrow === 'end' || arrow === 'both', w, out, cst);
            out.extend(pts, w / 2);
            out.path(pts);
            out.anchor('start', pts[0]);
            out.anchor('end', pts[pts.length - 1]);
            // the label beside the middle of the longest segment
            let best = route === 'curve' ? Math.floor((pts.length - 1) / 2) : 0;
            if (route !== 'curve') for (let i = 1; i < pts.length - 1; i++) if (Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) > Math.hypot(pts[best + 1][0] - pts[best][0], pts[best + 1][1] - pts[best][1])) best = i;
            const p = pts[best];
            const q = pts[best + 1];
            const mid: [number, number] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
            out.anchor('middle', mid);
            /** Whether a text box (0.3 mm to spare) meets this route. */
            const hitsOwn = (bx: Box) => {
              const b2 = { x0: bx.x0 - 0.3, y0: bx.y0 - 0.3, x1: bx.x1 + 0.3, y1: bx.y1 + 0.3 };
              return pts.slice(1).some((qq, k) => segmentHitsBox([pts[k][0], pts[k][1], qq[0], qq[1]], b2));
            };
            if (label && selfLoop && textAt === undefined) {
              // beyond the loop's far point, on its side
              const apex = pts[Math.floor(pts.length / 2)];
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              const probe = drawLines(label, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'bottom' });
              if (loopSide === 'top') drawLines(label, v, [apex[0], apex[1] - 0.8 - probe.y1], o, out, { anchor: 'middle', baseline: 'bottom' });
              else if (loopSide === 'bottom') drawLines(label, v, [apex[0], apex[1] + 0.8], o, out, { anchor: 'middle', baseline: 'top' });
              else if (loopSide === 'left') drawLines(label, v, [apex[0] - 1, apex[1]], o, out, { anchor: 'end', baseline: 'middle' });
              else drawLines(label, v, [apex[0] + 1, apex[1]], o, out, { anchor: 'start', baseline: 'middle' });
            } else if (label && (textAt !== undefined || textSide !== undefined)) {
              // where it was asked: a fraction of the route's length, on the side asked (else clear of the route)
              let at0 = mid;
              let dir: [number, number] = [q[0] - p[0], q[1] - p[1]];
              if (textAt !== undefined) {
                at0 = pointAlong([pts], textAt);
                const e0 = pointAlong([pts], Math.max(0, textAt - 0.01));
                const e1 = pointAlong([pts], Math.min(1, textAt + 0.01));
                dir = [e1[0] - e0[0], e1[1] - e0[1]];
              }
              if (textSide === undefined) placeLabel(label, v, at0, dir, [pts], o, out);
              else {
                const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
                const probe = drawLines(label, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'bottom' });
                const place: [[number, number], { anchor: 'middle' | 'start' | 'end'; baseline: 'bottom' | 'top' | 'middle' }] =
                  textSide === 'above' ? [[at0[0], at0[1] - 0.8 - probe.y1], { anchor: 'middle', baseline: 'bottom' }]
                  : textSide === 'below' ? [[at0[0], at0[1] + 0.8], { anchor: 'middle', baseline: 'top' }]
                  : textSide === 'left' ? [[at0[0] - 1, at0[1]], { anchor: 'end', baseline: 'middle' }]
                  : [[at0[0] + 1, at0[1]], { anchor: 'start', baseline: 'middle' }];
                // on a slanting or curved stretch the text may meet the route right beside the point: move it further
                // out on the side asked, 0.25 mm at a time (up to 8 mm), until it is clear
                const away: [number, number] = textSide === 'above' ? [0, -1] : textSide === 'below' ? [0, 1] : textSide === 'left' ? [-1, 0] : [1, 0];
                let at1: [number, number] = place[0];
                let moved = 0;
                while (hitsOwn(drawLines(label, v, at1, o, quiet, place[1])) && moved < 8) {
                  moved += 0.25;
                  at1 = [place[0][0] + away[0] * moved, place[0][1] + away[1] * moved];
                }
                if (hitsOwn(drawLines(label, v, at1, o, quiet, place[1]))) throw new Error(`${path}：文字放在 textSide: '${textSide}' 会压在这条连线自己身上；换一边，或改 textAt`);
                drawLines(label, v, at1, o, out, place[1]);
              }
            } else if (label && route === 'curve') placeLabel(label, v, mid, [q[0] - p[0], q[1] - p[1]], [pts], o, out);
            else if (label) {
              const horizontal = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]);
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              const probe = drawLines(label, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'bottom' });
              // the ink (descenders included) 0.8 mm clear of the line; beside an upright stretch, 1 mm to its right
              const place: [[number, number], { anchor: 'middle' | 'start'; baseline: 'bottom' | 'middle' }] = horizontal
                ? [[mid[0], mid[1] - 0.8 - probe.y1], { anchor: 'middle', baseline: 'bottom' }]
                : [[mid[0] + 1, mid[1]], { anchor: 'start', baseline: 'middle' }];
              // where that would sit on another stretch of this route (an elbow's upright part), clear of it instead
              if (hitsOwn(drawLines(label, v, place[0], o, quiet, place[1]))) placeLabel(label, v, mid, [q[0] - p[0], q[1] - p[1]], [pts], o, out);
              else drawLines(label, v, place[0], o, out, place[1]);
            }
          };
        break;
      }
      case 'events':
      case 'intervals': {
        if (!f.box || !f.xRange || !f.yRange || f.pieces) {
          err(`${path}.frame`, '时间轴要画在数据坐标系里（x 是时间）');
          break;
        }
        const items0 = Array.isArray(o.items) ? o.items : [];
        if (!items0.length) err(`${path}.items`, '至少要有一项');
        const time = (p: string, e: Expr) => scalar(p, e, f.x.dims, undefined, 'd');
        const yv = o.y === undefined ? null : scalar(`${path}.y`, o.y, f.y.dims);
        const B = f.box;
        const yPage = (v: Values) => (yv ? f.toPage([f.xRange![0], yv(v)])[1] : o.type === 'events' ? B.y1 : (B.y0 + B.y1) / 2);
        const inRange = (p: string, t: number) => {
          const [lo, hi] = f.xRange!;
          if (t < lo - 1e-9 * Math.abs(hi - lo) || t > hi + 1e-9 * Math.abs(hi - lo)) throw new Error(`${p} 在时间轴的范围之外`);
        };
        if (o.type === 'events') {
          const items = items0 as { at: Expr; text: string }[];
          const ats = items.map((it, k) => time(`${path}.items[${k}].at`, it.at));
          const texts = items.map((it, k) => textOf(`${path}.items[${k}].text`, it.text));
          const marker = o.marker ?? 'triangle';
          const below = o.side === 'below';
          if (o.side !== undefined && o.side !== 'above' && o.side !== 'below') err(`${path}.side`, "side 写 'above'（默认，文字在上）或 'below'（标记朝上，文字在下）");
          if (ats.every(Boolean) && texts.every((t) => t !== null))
            draw = (v, _an, out) => {
              const y0 = yPage(v);
              const size = 1.8;
              const fillC = colour(o.fill) ?? colour(o.stroke) ?? colour(style.stroke) ?? '#000000';
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              // labels in rows: each goes into the lowest row where it overlaps nothing already there
              const rows: Box[][] = [];
              const order = ats.map((a, k) => ({ k, t: a!(v) })).sort((p, q) => p.t - q.t);
              for (const { k, t } of order) {
                inRange(`${path}.items[${k}].at`, t);
                const x = f.toPage([t, f.yRange![0]])[0];
                const tip: [number, number] = [x, y0];
                // s: the side the marker and text go to (−1 up, +1 down)
                const sgn = below ? 1 : -1;
                if (marker === 'triangle') {
                  const tri: [number, number][] = [tip, [x - size / 2, y0 + sgn * size], [x + size / 2, y0 + sgn * size]];
                  out.item({ d: polyline(tri, true), fill: fillC, stroke: 'none' });
                  out.extend(tri);
                } else if (marker === 'arrow')
                  ( arrowHead(tip, [x, y0 + sgn * size * 2],st.width ?? 0.5 * PT, out, fillC), out.item({ ...st, fill: 'none', d: polyline([[x, y0 + sgn * size * 2], [x, y0 + sgn * size * 0.8]]) }));
                else out.item({ ...st, fill: 'none', d: polyline([[x, y0], [x, y0 + sgn * size]]) });
                out.anchor(`e${k + 1}`, tip);
                const probe = drawLines(texts[k]!, v, [x, 0], o, quiet, { anchor: 'middle', baseline: below ? 'top' : 'bottom' });
                const h = probe.y1 - probe.y0;
                let row = 0;
                // the edge of row r nearest the marker
                const near = (r: number) => y0 + sgn * (size + 0.6 + r * (h + 0.5));
                const boxAt = (r: number): Box =>below ? { x0: probe.x0, x1: probe.x1, y0: near(r), y1: near(r) + h } : { x0: probe.x0, x1: probe.x1, y0: near(r) - h, y1: near(r) };
                while ((rows[row] ?? []).some((b) => b.x0 < boxAt(row).x1 + 0.6 && boxAt(row).x0 < b.x1 + 0.6)) row++;
                (rows[row] ??= []).push(boxAt(row));
                if (row > 0) out.item({ ...st, fill: 'none', width: 0.35 * PT, stroke: PALETTE.gray, d: polyline([[x, y0 + sgn * (size + 0.3)], [x, near(row) - sgn * 0.2]]) });
                if (below) drawLines(texts[k]!, v, [x, near(row) - probe.y0], o, out, { anchor: 'middle', baseline: 'top' });
                else drawLines(texts[k]!, v, [x, near(row) - probe.y1], o, out, { anchor: 'middle', baseline: 'bottom' });
              }
            };
        } else {
          const items = items0 as { from: Expr; to: Expr; text?: string; fill?: string; row?: number; }[];
          items.forEach((it, k) => {
            if (it.row !== undefined && !(Number.isInteger(it.row) && it.row >= 0)) err(`${path}.items[${k}].row`, 'row 是 0、1、2…（第几行，往下数）');
          });
          const textAt = o.textAt ?? 'auto';
          if (!['auto', 'inside', 'right', 'above'].includes(textAt)) err(`${path}.textAt`, "textAt 写 'auto'、'inside'、'right' 或 'above'");
          const rowGap = o.rowGap ?? 1;
          if (!(typeof rowGap === 'number' && rowGap >= 0)) err(`${path}.rowGap`, 'rowGap 是行间距（mm），不小于 0');
          const spans = items.map((it, k) => [time(`${path}.items[${k}].from`, it.from), time(`${path}.items[${k}].to`, it.to)] as const);
          const texts = items.map((it, k) => (it.text === undefined ? null : textOf(`${path}.items[${k}].text`, it.text)));
          const height = o.height ?? 4;
          if (spans.every(([a, b]) => a && b))
            draw = (v, _an, out) => {
              const y00 = yPage(v);
              const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
              // every bar first, then the texts on top (a text beside one bar must not be painted over by the next)
              const bars = spans.map(([a, b], k) => {
                const t0 = a!(v);
                const t1 = b!(v);
                inRange(`${path}.items[${k}].from`, t0);
                inRange(`${path}.items[${k}].to`, t1);
                if (!(t1 > t0)) throw new Error(`${path}.items[${k}]：to 要晚于 from`);
                const row = items[k].row ?? 0;
                const yc = y00 + row * (height + rowGap);
                if (yc + height / 2 > B.y1 + 1e-9) throw new Error(`${path}.items[${k}]：第 ${items[k].row} 行在坐标框外`);
                const x0 = f.toPage([t0, f.yRange![0]])[0];
                const x1 = f.toPage([t1, f.yRange![0]])[0];
                const fill = colour(items[k].fill) ?? colour(o.fill) ?? PALETTE.sky;
                const r: [number, number][] = [[x0, yc - height / 2], [x1, yc - height / 2], [x1, yc + height / 2], [x0, yc + height / 2]];
                out.item({ ...st, fill, d: polyline(r, true) });
                out.extend(r, (st.width ?? 0) / 2);
                out.anchor(`i${k + 1}`, [(x0 + x1) / 2, yc]);
                return { x0, x1, yc, row, fill };
              });
              // the texts placed so far: none may overlap another (0.3 mm apart), or a bar it is not on
              const placed: Box[] = [];
              const clash = (bx: Box, own: number) =>
                placed.some((p) => bx.x0 < p.x1 + 0.3 && p.x0 < bx.x1 + 0.3 && bx.y0 < p.y1 + 0.3 && p.y0 < bx.y1 + 0.3) ||
                bars.some((q, j) => j !== own && bx.x0 < q.x1 && q.x0 < bx.x1 && bx.y0 < q.yc + height / 2 && q.yc - height / 2 < bx.y1);
              bars.forEach(({ x0, x1, yc, row, fill }, k) => {
                const t = texts[k];
                if (!t) return;
                const probe = drawText(t, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'middle' });
                const fits = probe.x1 - probe.x0 + 1 <= x1 - x0 && probe.y1 - probe.y0 + 0.4 <= height;
                // inside in a colour readable on the fill, else beside or above the bar
                const lum = (() => {
                  const m = /^#([0-9a-f]{6})$/i.exec(fill);
                  if (!m) return 1;
                  const c = parseInt(m[1], 16);
                  return (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
                })();
                const w = probe.x1 - probe.x0;
                // room on the right: up to the next bar of the same row (or the frame's edge)
                const nextX = Math.min(B.x1, ...bars.filter((q, j) => j !== k && q.row === row && q.x0 >= x1 - 1e-9).map((q) => q.x0));
                const roomRight = nextX - 0.3 - (x1 + 0.8);
                const rightBox = (): Box => {
                  const bx = drawText(t, v, [x1 + 0.8, yc], o, quiet, { anchor: 'start', baseline: 'middle' });
                  return bx;
                };
                const low = drawText(t, v, [0, 0], o, quiet, { anchor: 'middle', baseline: 'bottom' }).y1;
                const aboveAt: [number, number] = [(x0 + x1) / 2, yc - height / 2 - 0.6 - low];
                const aboveBox = (): Box => drawText(t, v, aboveAt, o, quiet, { anchor: 'middle', baseline: 'bottom' });
                const where =
                  textAt === 'auto' ? (fits ? 'inside' : w <= roomRight && !clash(rightBox(), k) ? 'right' : !clash(aboveBox(), k) ? 'above' : 'none') : textAt;
                const room = `右边只有 ${Math.max(0, roomRight).toFixed(1)} mm（要 ${w.toFixed(1)} mm）`;
                if (where === 'none')
                  throw new Error(`${path}.items[${k}]：文字“${t}”放不进条里，${room}，上方也和别的文字或条重叠：缩写文字、减小字号，或调整 row 把相邻的条错开`);
                let box: Box;
                if (where === 'inside') {
                  if (!fits) throw new Error(`${path}.items[${k}]：文字放不进条里（要 ${(w + 1).toFixed(1)} mm 宽、${(probe.y1 - probe.y0 + 0.4).toFixed(1)} mm 高，条只有 ${(x1 - x0).toFixed(1)} × ${height.toFixed(1)} mm）：缩写文字、减小字号，或写 textAt: 'right'`);
                  box = drawText(t, v, [(x0 + x1) / 2, yc], { ...o, color: o.color ?? (lum < 0.5 ? '#FFFFFF' : '#000000') }, out, { anchor: 'middle', baseline: 'middle' });
                } else if (where === 'right') {
                  if (w > roomRight + 1e-9) throw new Error(`${path}.items[${k}]：条右边放不下文字（${room}）`);
                  if (clash(rightBox(), k)) throw new Error(`${path}.items[${k}]：条右边的文字“${t}”会和别的文字或条重叠`);
                  box = drawText(t, v, [x1 + 0.8, yc], o, out, { anchor: 'start', baseline: 'middle' });
                } else {
                  if (clash(aboveBox(), k)) throw new Error(`${path}.items[${k}]：条上方的文字“${t}”会和别的文字重叠：调整 row 或缩写文字`);
                  box = drawText(t, v, aboveAt, o, out, { anchor: 'middle', baseline: 'bottom' });
                }
                placed.push(box);
              });
            };
        }
        break;
      }
      case 'directLabels': {
        const entries = Array.isArray(o.entries) ? o.entries : [];
        if (!entries.length) err(`${path}.entries`, "要列出曲线和名字，例如 entries: [{ of: 'fast', text: '快' }]");
        const end = o.at ?? 'end';
        const ok = entries.every((e, k) => {
          const t = asset.objects[e.of] as DiagramObject | undefined;
          if (!t) err(`${path}.entries[${k}].of`, `没有对象 ${e.of}`);
          else if (!['plot', 'dataLine', 'line', 'polyline', 'arc'].includes(t.type)) err(`${path}.entries[${k}].of`, `${e.of} 不是曲线（plot、dataLine、line…）`);
          else {
            deps.push(e.of);
            return true;
          }
          return false;
        });
        const texts = entries.map((e, k) => {
          if (e.text === undefined) err(`${path}.entries[${k}].text`, '缺少名字（text）');
          return textOf(`${path}.entries[${k}].text`, e.text);
        });
        const gap = o.gap ?? 1;
        if (ok && texts.every((t) => t !== null))
          draw = (v, an, out) => {
            const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
            const sign = end === 'end' ? 1 : -1;
            // where each name wants to be, and how tall it is
            const wants = entries.map((e, k) => {
              const p = an[`${e.of}.${end}`];
              if (!p) throw new Error(`${path}：${e.of} 没有${end === 'end' ? '终' : '起'}点`);
              const target = asset.objects[e.of] as Style;
              const colourOf = colour(o.color) ?? colour(target.stroke) ?? colour(style.stroke) ?? '#000000';
              const b = drawText(texts[k]!, v, [0, 0], { ...o, color: colourOf }, quiet, { anchor: 'start', baseline: 'middle' });
              return { k, p, h: b.y1 - b.y0, colour: colourOf };
            });
            // 1-D placement: keep the order of the curve ends, push apart overlapping names by the least
            // total squared movement (pool adjacent violators over the cumulative spacing)
            const order = [...wants].sort((a, b) => a.p[1] - b.p[1]);
            const space = 0.3;
            const offs: number[] = [0];
            for (let i = 1; i < order.length; i++) offs.push(offs[i - 1] + (order[i - 1].h + order[i].h) / 2 + space);
            const blocks: { sum: number; n: number; from: number }[] = [];
            order.forEach((w, i) => {
              blocks.push({ sum: w.p[1] - offs[i], n: 1, from: i });
              while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) {
                const b = blocks.pop()!;
                blocks[blocks.length - 1].sum += b.sum;
                blocks[blocks.length - 1].n += b.n;
              }
            });
            const ys: number[] = [];
            for (const b of blocks) for (let j = 0; j < b.n; j++) ys.push(b.sum / b.n + offs[b.from + j]);
            order.forEach((w, i) => {
              const y = ys[i];
              const x = w.p[0] + sign * gap;
              const moved = Math.abs(y - w.p[1]) > 0.8;
              // a moved name gets a leader from near the curve end
              const tx = moved ? x + sign * 1.2 : x;
              if (moved) out.item({ ...strokeStyle(o, { stroke: w.colour, width: 0.5 * PT }), dash: undefined, fill: 'none', d: polyline([[w.p[0] + sign * 0.4, w.p[1]], [tx - sign * 0.3, y]]) });
              const b = drawText(texts[w.k]!, v, [tx, y], { ...o, color: w.colour }, out, { anchor: end === 'end' ? 'start' : 'end', baseline: 'middle' });
              out.anchor(`label${w.k + 1}`, [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]);
            });
          };
        break;
      }
      case 'callout': {
        const to = point(`${path}.to`, o.to, f, deps);
        const text = textOf(`${path}.text`, o.text);
        if (text === null) err(`${path}.text`, '缺少文字');
        const DIRS = { ne: [1, -1], nw: [-1, -1], e: [1, 0], w: [-1, 0], n: [0, -1], se: [1, 1], sw: [-1, 1], s: [0, 1] } as const;
        const dir = o.dir ?? 'auto';
        if (dir !== 'auto' && !(dir in DIRS)) err(`${path}.dir`, `dir 写 'auto' 或 ${Object.keys(DIRS).join('、')}`);
        const baseLength = o.length ?? 5;
        // it avoids what is drawn before it: depend on those objects (they draw first, and their parameters key the cache)
        const self = path.replace(/^objects\./, '');
        for (const [other, ob] of Object.entries(asset.objects ?? {})) {
          if (other === self) break;
          if (ob && ob.type !== 'panelLabels') deps.push(other);
        }
        if (to && text !== null)
          draw = (v, an, out) => {
            const target = to(v, an);
            const quiet: Out = { item: () => {}, path: () => {}, textSize: () => {}, anchor: () => {}, extend: () => {}, box: () => {}, text: () => {} };
            const probe = drawLines(text, v, [0, 0], o, quiet, { anchor: 'start', baseline: 'top' });
            const tw = probe.x1 - probe.x0;
            const th = probe.y1 - probe.y0;
            // a candidate: the arrow from its tail to 0.6 mm short of the target, the text beyond the tail
            const place = (d: readonly [number, number], length = baseLength) => {
              const n = Math.hypot(d[0], d[1]);
              const ux = d[0] / n;
              const uy = d[1] / n;
              const tail: [number, number] = [target[0] + ux * length, target[1] + uy * length];
              const head: [number, number] = [target[0] + ux * 0.6, target[1] + uy * 0.6];
              const x0 = ux > 0.3 ? tail[0] + 0.5 : ux < -0.3 ? tail[0] - 0.5 - tw : tail[0] - tw / 2;
              const y0 = uy > 0.3 ? tail[1] + 0.5 : uy < -0.3 ? tail[1] - 0.5 - th : tail[1] - th / 2;
              return { tail, head, box: { x0, y0, x1: x0 + tw, y1: y0 + th } };
            };
            const bounds = f.box ?? { x0: 0, y0: 0, x1: size.width, y1: size.height };
            const cost = (cand: ReturnType<typeof place>) => {
              const b = cand.box;
              let k = 0;
              if (b.x0 < bounds.x0 || b.y0 < bounds.y0 || b.x1 > bounds.x1 || b.y1 > bounds.y1) k += 100;
              const sc = liveScene;
              if (!sc) return k;
              const grow = { x0: b.x0 - 0.3, y0: b.y0 - 0.3, x1: b.x1 + 0.3, y1: b.y1 + 0.3 };
              for (const t of sc.texts ?? []) if (t.box.x0 < grow.x1 && grow.x0 < t.box.x1 && t.box.y0 < grow.y1 && grow.y0 < t.box.y1) k += 10;
              for (const i of sc.items) {
                if (i.aux || !i.d || i.text || i.body || i.image) continue;
                if (i.transform && !/^translate\(/.test(i.transform)) continue;
                const m = i.transform ? /^translate\((-?[\d.]+) (-?[\d.]+)\)$/.exec(i.transform) : null;
                const dx = m ? Number(m[1]) : 0;
                const dy = m ? Number(m[2]) : 0;
                for (const [a, b2, c2, d2] of segmentsOf(i.d)) {
                  const sgm: [number, number, number, number] = [a + dx, b2 + dy, c2 + dx, d2 + dy];
                  if (segmentHitsBox(sgm, grow)) k += 1;
                  if (segmentsCross(sgm, [cand.tail[0], cand.tail[1], cand.head[0], cand.head[1]])) k += 1;
                  // the arrow's tail must not touch a line either
                  if (pointToSegment(cand.tail, sgm) < 0.8) k += 1;
                }
              }
              return k;
            };
            let best = place(DIRS[(dir === 'auto' ? 'ne' : dir) as keyof typeof DIRS]);
            if (dir === 'auto') {
              // eight directions at the given length, then farther out, until one crosses nothing
              let bestCost = Infinity;
              search: for (const factor of [1, 1.6, 2.3])
                for (const d of Object.values(DIRS)) {
                  const cand = place(d, baseLength * factor);
                  const k = cost(cand);
                  if (k < bestCost) {
                    bestCost = k;
                    best = cand;
                    if (k === 0) break search;
                  }
                }
            }
            const st = { ...strokeStyle(o), fill: 'none' };
            out.item({ ...st, d: polyline([best.tail, best.head]) });
            // arrow head
            const ang = Math.atan2(best.head[1] - best.tail[1], best.head[0] - best.tail[0]);
            const L = 1.1;
            const W = 0.45;
            const hd: [number, number][] = [
              best.head,
              [best.head[0] - L * Math.cos(ang) + W * Math.sin(ang), best.head[1] - L * Math.sin(ang) - W * Math.cos(ang)],
              [best.head[0] - L * Math.cos(ang) - W * Math.sin(ang), best.head[1] - L * Math.sin(ang) + W * Math.cos(ang)],
            ];
            out.item({ d: polyline(hd, true), fill: st.stroke, stroke: 'none' });
            out.extend([best.tail, best.head], 0.3);
            drawLines(text, v, [best.box.x0, best.box.y0], o, out, { anchor: 'start', baseline: 'top' });
            out.anchor('tail', best.tail);
            out.anchor('head', best.head);
          };
        break;
      }
      case 'zoom': {
        const names = Array.isArray(o.to) ? o.to : [o.to];
        const targets = names.map((name, k) => frameOf(`${path}.to${Array.isArray(o.to) ? `[${k}]` : ''}`, name));
        if (!names.length || targets.some((t) => !t)) break;
        const g = targets[0]!;
        const linear = (q: Frame) => q.box && q.xRange && q.yRange && !q.xLog && !q.yLog && !q.pieces;
        if (!linear(f) || targets.some((t) => !linear(t!))) {
          err(path, 'zoom 的坐标系都要是线性的数据坐标系（imageFrame）');
          break;
        }
        if (targets.some((t) => !dimsEqual(f.x.dims, t!.x.dims) || !dimsEqual(f.y.dims, t!.y.dims))) {
          err(`${path}.to`, '放大图的单位和这个坐标系不同');
          break;
        }
        const same = (p: [number, number], q: [number, number]) => Math.abs(p[0] - q[0]) <= 1e-9 * Math.abs(p[1] - p[0]) && Math.abs(p[1] - q[1]) <= 1e-9 * Math.abs(p[1] - p[0]);
        if (targets.some((t) => !same(t!.xRange!, g.xRange!) || !same(t!.yRange!, g.yRange!))) {
          err(`${path}.to`, `${names.join('、')} 显示的区域不一样：一个 zoom 只连显示同一区域的几幅图`);
          break;
        }
        const [gx0, gx1] = g.xRange!;
        const [gy0, gy1] = g.yRange!;
        const tol = 1e-9 * Math.max(Math.abs(f.xRange![1] - f.xRange![0]), Math.abs(f.yRange![1] - f.yRange![0]));
        if (gx0 < f.xRange![0] - tol || gx1 > f.xRange![1] + tol || gy0 < f.yRange![0] - tol || gy1 > f.yRange![1] + tol) {
          err(`${path}.to`, `${names.join('、')} 显示的区域不在这个坐标系的范围之内`);
          break;
        }
        // the insets as one block
        const T: Box = {
          x0: Math.min(...targets.map((t) => t!.box!.x0)),
          y0: Math.min(...targets.map((t) => t!.box!.y0)),
          x1: Math.max(...targets.map((t) => t!.box!.x1)),
          y1: Math.max(...targets.map((t) => t!.box!.y1)),
        };
        const st = { ...strokeStyle(o, { stroke: colour(o.stroke) ?? '#ffffff' }), fill: 'none' };
        const lineSt = { ...st, stroke: colour(o.stroke) ?? PALETTE.gray };
        draw = (_v, _an, out) => {
          const a = f.toPage([gx0, gy0]);
          const b = f.toPage([gx1, gy1]);
          const R = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
          const corners = (q: Box): [number, number][] => [[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1]];
          out.item({ ...st, d: polyline(corners(R), true) });
          out.extend(corners(R), (st.width ?? 0) / 2);
          out.anchor('region', [(R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2]);
          if (o.lines === 'none') return;
          if (R.x1 > T.x0 && T.x1 > R.x0 && R.y1 > T.y0 && T.y1 > R.y0) return;
          // an inset beside or below the region: lines from the side that faces it to the inset's near
          // side (they cross neither box and leave the rest of the image clear)
          const facing: [[number, number], [number, number]][] | null =
            T.x0 >= R.x1
              ? [[[R.x1, R.y0], [T.x0, T.y0]], [[R.x1, R.y1], [T.x0, T.y1]]]
              : T.x1 <= R.x0
                ? [[[R.x0, R.y0], [T.x1, T.y0]], [[R.x0, R.y1], [T.x1, T.y1]]]
                : T.y0 >= R.y1
                  ? [[[R.x0, R.y1], [T.x0, T.y0]], [[R.x1, R.y1], [T.x1, T.y0]]]
                  : T.y1 <= R.y0
                    ? [[[R.x0, R.y0], [T.x0, T.y1]], [[R.x1, R.y0], [T.x1, T.y1]]]
                    : null;
          if (facing) {
            for (const [from, to] of facing) {
              out.item({ ...lineSt, d: polyline([from, to]) });
              out.extend([from, to], (st.width ?? 0) / 2);
            }
            return;
          }
          // otherwise (cannot happen for separate boxes) the hull edges joining the two rectangles
          const pts = [...corners(R).map((p) => ({ p, r: true })), ...corners(T).map((p) => ({ p, r: false }))].sort((u, w) => u.p[0] - w.p[0] || u.p[1] - w.p[1]);
          const cross = (o2: number[], a2: number[], b2: number[]) => (a2[0] - o2[0]) * (b2[1] - o2[1]) - (a2[1] - o2[1]) * (b2[0] - o2[0]);
          const half = (list: typeof pts) => {
            const h: typeof pts = [];
            for (const q of list) {
              while (h.length >= 2 && cross(h[h.length - 2].p, h[h.length - 1].p, q.p) <= 1e-12) h.pop();
              h.push(q);
            }
            return h.slice(0, -1);
          };
          const hull = [...half(pts), ...half([...pts].reverse())];
          for (let k = 0; k < hull.length; k++) {
            const u = hull[k];
            const w = hull[(k + 1) % hull.length];
            if (u.r === w.r) continue;
            const [from, to] = u.r ? [u.p, w.p] : [w.p, u.p];
            out.item({ ...lineSt, d: polyline([from, to]) });
            out.extend([from, to], (st.width ?? 0) / 2);
          }
        };
        break;
      }
      case 'colorbar': {
        const found = asset.objects[o.of] as DiagramObject | undefined;
        // a heat map, or points coloured by value (their colorBy has the same range and colour map)
        const target: Extract<DiagramObject, { type: 'heatmap' }> | undefined =
          found?.type === 'heatmap' ? found : found?.type === 'points' && found.colorBy ? ({ type: 'heatmap', range: found.colorBy.range, colormap: found.colorBy.colormap,
                  acknowledge: found.colorBy.acknowledge,
                  steps: found.colorBy.steps,
                  extend: found.colorBy.extend } as Extract<DiagramObject, { type: 'heatmap' }>) : undefined;
        if (!target) {
          err(`${path}.of`, `${o.of} 不是热图，也不是按数值着色（colorBy）的散点`);
          break;
        }
        const zr = heatRange(found!.type === 'heatmap' ? `objects.${o.of}` : `objects.${o.of}.colorBy`, target);
        let [bx, by, bw, bh] = (o.box ?? [NaN, NaN, NaN, NaN]) as readonly number[];
        if (o.box === undefined && o.frame !== undefined) {
          // beside a plot frame: to the right of its box, as tall as it
          const B = frames.get(o.frame)?.box;
          const gap = o.gap ?? 2;
          const w = o.barWidth ?? 3;
          if (!B) {
            err(`${path}.frame`, `${o.frame} 不是数据坐标系（有框的 frame），色标没法放在它旁边`);
            break;
          }
          if (!(Number.isFinite(gap) && gap >= 0)) err(`${path}.gap`, 'gap 是色标和框的距离（mm），不小于 0');
          if (!(Number.isFinite(w) && w > 0)) err(`${path}.barWidth`, 'barWidth 是色标的宽度（mm）');
          [bx, by, bw, bh] = [B.x1 + gap, B.y0, w, B.y1 - B.y0];
        } else if (o.gap !== undefined || o.barWidth !== undefined) err(`${path}.box`, 'gap 和 barWidth 用于放在坐标系旁边的色标（写 frame、不写 box）');
        if (![bx, by, bw, bh].every(Number.isFinite) || !(bw > 0 && bh > 0)) {
          err(`${path}.box`, 'box 应是 [左, 上, 宽, 高]（mm），或者不写 box、写 frame（放在那个坐标系右边）');
          break;
        }
        // the target's own scale (its errors are reported with the target)
        const sr = colorScale( target.colormap, { acknowledge: target.acknowledge, steps: target.steps }, (c) => (isColour(c) ? (colour(c) ?? null) : null));
        const scale = 'scale' in sr ? sr.scale : null;
        const ext = {
          below: target.extend === 'min' || target.extend === 'both',
          above: target.extend === 'max' || target.extend === 'both'
        };
        if (zr && o.unit !== undefined) {
          try {
            if (!dimsEqual(parseUnit(o.unit, { affine: true }).dims, zr.dims)) err(`${path}.unit`, `${o.unit} 和热图数值的 ${describeDims(zr.dims)} 不一致`);
          } catch (e) {
            err(`${path}.unit`, e instanceof Error ? e.message : String(e));
          }
        }
        if (o.format !== undefined) {
          try {
            formatValue(1, '', o.format);
          } catch (e) {
            err(`${path}.format`, e instanceof Error ? e.message : String(e));
          }
        }
        if (typeof o.ticks === 'string' && /degC|°C|℃/.test(o.ticks)) err(`${path}.ticks`, `刻度间隔是温差，要写成 K（例如 '10 K'），不能写 ${o.ticks}`);
        const step = o.ticks !== undefined && zr ? scalar(`${path}.ticks`, o.ticks, zr.dims) : null;
        const title = textOf(`${path}.title`, o.title);
        const vertical = bh >= bw;
        const tickSize = o.size ?? (style.textSize ?? 9) - 1;
        if (zr && scale)
          draw = (v, _an, out) => {
            const [lo, hi] = [zr.lo(v), zr.hi(v)];
            // one strip per band (a table entry covers t in [i/256, (i+1)/256); a step its bin), each
            // reaching a hair into the next, which is drawn over it, so no seam shows
            const bands = scale.bands();
            bands.forEach(([a, b0,col], i) => {
              const b = b0 + (i < bands.length - 1 ? 0.002 : 0);
              const r: [number, number][] = vertical
                ? [[bx, by + bh * (1 - Math.min(1, b))], [bx + bw, by + bh * (1 - Math.min(1, b))], [bx + bw, by + bh * (1 - a)], [bx, by + bh * (1 - a)]]
                : [[bx + bw * a, by], [bx + bw * Math.min(1, b), by], [bx + bw * Math.min(1, b), by + bh], [bx + bw * a, by + bh]];
              out.item({ d: polyline(r, true), fill: col, stroke: 'none' });
            });
            // extend: a triangle beyond each open end, 5% of the bar's length (matplotlib's extendfrac),
            // in the end colour; the outline goes round it
            const tri = 0.05 * (vertical ? bh : bw);
            const lowTip: [number, number] = vertical ? [bx + bw / 2, by + bh + tri] : [bx - tri, by + bh / 2];
            const highTip: [number, number] = vertical ? [bx + bw / 2, by - tri] : [bx + bw + tri, by + bh / 2];
            if (ext.below) {
              const t: [number, number][] = vertical ? [[bx, by + bh], [bx + bw, by + bh], lowTip] : [[bx, by], [bx, by + bh], lowTip];
              out.item({
                d: polyline(t, true),
                fill: scale.at(0),
                stroke: 'none'
              });
            }
            if (ext.above) {
              const t: [number, number][] = vertical ? [[bx, by], [bx + bw, by], highTip] : [[bx + bw, by], [bx + bw, by + bh], highTip];
              out.item({
                d: polyline(t, true),
                fill: scale.at(1),
                stroke: 'none'
              });
            }
            const st = { ...strokeStyle(o), dash: undefined, fill: 'none' };
            // the outline clockwise from the top left (vertical) / bottom left (horizontal)
            const frameR: [number, number][] = vertical
              ? [[bx, by], ...(ext.above ? [highTip] : []), [bx + bw, by], [bx + bw, by + bh], ...(ext.below ? [lowTip] : []), [bx, by + bh]]
              : [[bx, by], [bx + bw, by], ...(ext.above ? [highTip] : []), [bx + bw, by + bh], [bx, by + bh], ...(ext.below ? [lowTip] : [])];
            out.item({ ...st, d: polyline(frameR, true) });
            out.extend(frameR, st.width! / 2);
            // shown in the unit written (default: the unit of the range, e.g. cm^2, never bare SI numbers)
            const shown = o.unit ?? zr.unit;
            let u: { mul: number; div: number } = { mul: 1, div: 1 };
            try {
              if (shown) u = parseUnit(shown, { affine: true });
            } catch {
              // a bad unit is reported above
            }
            const toDisp = (si: number) => fromSI(si, u);
            const stepDisp = step ? fromSIDelta(step(v), u) : undefined;
            const ticks = linearTicks(toDisp(lo), toDisp(hi), stepDisp);
            const decimals = decimalsFor(stepDisp ?? niceStep(toDisp(lo), toDisp(hi)));
            const lbl: TextStyle = { size: tickSize, color: o.color };
            const boxes: Box[] = [];
            for (const t of ticks) {
              if (!t.major) continue;
              const frac = (toSI(t.value, u) - lo) / (hi - lo);
              if (vertical) {
                const y = by + bh * (1 - frac);
                out.item({ ...st, d: polyline([[bx + bw, y], [bx + bw + MAJOR, y]]) });
                boxes.push(drawText(formatValue(t.value, '', o.format ?? `.${decimals}f`).replace(/[{}]/g, (c) => c + c), v, [bx + bw + MAJOR + 0.8, y], lbl, out, { anchor: 'start', baseline: 'middle' }));
              } else {
                const x = bx + bw * frac;
                out.item({ ...st, d: polyline([[x, by + bh], [x, by + bh + MAJOR]]) });
                boxes.push(drawText(formatValue(t.value, '', o.format ?? `.${decimals}f`).replace(/[{}]/g, (c) => c + c), v, [x, by + bh + MAJOR + 0.8], lbl, out, { anchor: 'middle', baseline: 'top' }));
              }
            }
            if (title) {
              if (vertical) drawLines(title, v, [Math.max(bx + bw + MAJOR + 0.8, ...boxes.map((b) => b.x1)) + 1, by + bh / 2], { ...o, size: tickSize }, out, { anchor: 'middle', baseline: 'top', rotate: -90 });
              else drawLines(title, v, [bx + bw / 2, Math.max(by + bh + MAJOR + 0.8, ...boxes.map((b) => b.y1)) + 1], { ...o, size: tickSize }, out, { anchor: 'middle', baseline: 'top' });
            }
          };
        break;
      }
      case 'contour': {
        if (!f.box) {
          err(path, '等高线要画在数据坐标系（frame({ box, x, y })）里');
          break;
        }
        if (f.pieces) {
          err(path, '等高线不能画在断轴的坐标系里');
          break;
        }
        if (o.data !== undefined) {
          if (o.fn !== undefined) err(path, '写 fn（表达式）或 data、x、y、z（规则网格数据），只写一个');
          if (!Array.isArray(o.levels) || !o.levels.length) {
            err(`${path}.levels`, '至少要有一个等值');
            break;
          }
          // the z column's dimension, from its unit
          const zc = tables[o.data]?.columns[o.z ?? ''];
          let zd: Dims | null = null;
          try {
            zd = zc && zc.unit !== 'text' ? parseUnit(zc.unit, { affine: true }).dims : null;
          } catch {
            // reported by gridOf
          }
          const grid = gridOf(path, o, f, zd ?? NONE, true);
          if (!grid) break;
          const levels = o.levels.map((l, i) => scalar(`${path}.levels[${i}]`, l, zd ?? NONE));
          const { ux, uy } = grid;
          // marching squares runs on the grid's own nodes: they must be evenly spaced on the page
          const px = ux.map((x) => f.toPage([x, f.yRange![0]])[0]);
          const py = uy.map((y) => f.toPage([f.xRange![0], y])[1]);
          const even = (c: number[]) => c.every((v, k) => k === 0 || Math.abs(v - c[k - 1] - (c[1] - c[0])) <= 1e-6 * Math.abs(c[c.length - 1] - c[0]));
          if (!even(px) || !even(py)) {
            err(path, '网格数据的等值线要求格点在页面上等距（线性坐标轴、等间距的 x 和 y）');
            break;
          }
          // the bilinear interpolation of the nodes, as a function of the page point (NaN next to a missing node)
          const bil = (p: [number, number]) => {
            const fi = ((p[0] - px[0]) / (px[px.length - 1] - px[0])) * (px.length - 1);
            const fj = ((p[1] - py[0]) / (py[py.length - 1] - py[0])) * (py.length - 1);
            const i = Math.min(px.length - 2, Math.max(0, Math.floor(fi)));
            const j = Math.min(py.length - 2, Math.max(0, Math.floor(fj)));
            const [s1, t1] = [fi - i, fj - j];
            const z00 = grid.z(i, j);
            const z10 = grid.z(i + 1, j);
            const z01 = grid.z(i, j + 1);
            const z11 = grid.z(i + 1, j + 1);
            if (z00 === undefined || z10 === undefined || z01 === undefined || z11 === undefined) return NaN;
            return z00 * (1 - s1) * (1 - t1) + z10 * s1 * (1 - t1) + z01 * (1 - s1) * t1 + z11 * s1 * t1;
          };
          const G = {
            x0: Math.min(px[0], px[px.length - 1]),
            x1: Math.max(px[0], px[px.length - 1]),
            y0: Math.min(py[0], py[py.length - 1]),
            y1: Math.max(py[0], py[py.length - 1])
          };
          const st = { ...strokeStyle(o), fill: 'none' };
          if (levels.every(Boolean))
            draw = (v, _an, out) => {
              const all: [number, number][][] = [];
              for (const lev of levels) {
                const c = lev!(v);
                // the marching-squares grid (box split evenly) falls on the nodes, which are evenly spaced
                const g = (p: [number, number]) => bil(p) - c;
                all.push(
                  ...contourLines(g, {
                    box: G,
                    nx: ux.length - 1,
                    ny: uy.length - 1,
                    tolerance: CURVE_TOLERANCE
                  })
                );
              }
              out.item({
                ...st,
                d: all.map((p) => polyline(p)).join(''),
                fill: 'none'
              });
              all.forEach((p) => out.extend(p, st.width! / 2));
              all.forEach((p) => out.path(p));
            };
          break;
        }
        if (o.fn === undefined) {
          err(path, '等高线要写 fn（两个变量的表达式）或 data、x、y、z（规则网格数据）');
          break;
        }
        const [vx, vy] = o.vars ?? ['x', 'y'];
        const e = exprOf(`${path}.fn`, o.fn, { [vx]: f.x.dims, [vy]: f.y.dims }, null, vx, vy);
        const levels = Array.isArray(o.levels) && e?.type?.kind === 'num' ? o.levels.map((l, i) => scalar(`${path}.levels[${i}]`, l, (e.type as { dims: Dims }).dims)) : [];
        if (!Array.isArray(o.levels) || !o.levels.length) err(`${path}.levels`, '至少要有一个等值，例如 levels: [\'1 V\', \'2 V\']');
        const [nx, ny] = o.grid ?? [80, 60];
        if (!(Number.isInteger(nx) && Number.isInteger(ny) && nx >= 2 && ny >= 2 && nx * ny <= 250_000)) err(`${path}.grid`, 'grid 应是两个不小于 2 的整数，总数不超过 25 万');
        const st = { ...strokeStyle(o), fill: 'none' };
        if (e && levels.length && levels.every(Boolean))
          draw = (v, _an, out) => {
            const local = { ...v };
            const B = f.box!;
            const all: [number, number][][] = [];
            for (const lev of levels) {
              const c = lev!(v);
              const g = ([px, py]: [number, number]) => {
                const [x, y] = f.fromPage([px, py]);
                local[vx] = x;
                local[vy] = y;
                return (e.run(local) as number) - c;
              };
              const lines = contourLines(g, { box: B, nx, ny, tolerance: CURVE_TOLERANCE });
              all.push(...clipPieces(lines, B));
            }
            out.item({ ...st, d: all.map((p) => polyline(p)).join(''), fill: 'none' });
            all.forEach((p) => out.extend(p, st.width! / 2));
            all.forEach((p) => out.path(p));
          };
        break;
      }
      case 'panelLabels': {
        // letters for the panels of a figure: left-aligned in each column with the furthest-reaching
        // axes of that column, on one line per row just above the highest thing drawn in that row
        const ids = Array.isArray(o.of) ? o.of : [];
        if (!ids.length) err(`${path}.of`, "要列出各面板的坐标轴对象，例如 of: ['axA', 'axB']");
        // a panel is named by its axes or picture, or by its frame (a schematic or timeline panel without axes)
        const frameBox = (id: string) => (asset.objects[id] === undefined && frames.get(id)?.box) || null;
        // or by a schematic panel, group or rectangle drawn before it: the letter goes over its top left corner
        const BOXED_PANELS = ['panel', 'group', 'rect'];
        const objectBox = (id: string) =>
          BOXED_PANELS.includes((asset.objects[id] as DiagramObject | undefined)?.type ?? '') ? ((liveScene?.boxes[id] as Box | undefined) ?? null) : null;
        for (const [i, id] of ids.entries()) {
          if (frameBox(id)) continue;
          if (BOXED_PANELS.includes((asset.objects[id] as DiagramObject | undefined)?.type ?? '')) {
            deps.push(id);
            continue;
          }
          const t = asset.objects[id] as DiagramObject | undefined;
          const tf = t && 'frame' in t && t.frame !== undefined ? asset.frames?.[t.frame as string] : undefined;
          if (!t || (t.type !== 'axes' && t.type !== 'picture') || !tf || !('box' in tf)) err(`${path}.of[${i}]`, `${id} 不是数据坐标系上的坐标轴（axes）、图像（picture）、有框的坐标系（frame），也不是 panel、group 或 rect`);
          else deps.push(id);
        }
        const fmt = o.format ?? 'a';
        const m = /^([^aA]*)([aA])([^aA]*)$/.exec(fmt);
        if (!m) err(`${path}.format`, "format 写字母 a 或 A 的样子，例如 '(a)'、'a'、'A'、'a)'");
        const letters = o.letters;
        if (letters !== undefined) {
          if (!Array.isArray(letters) || letters.length !== ids.length || !letters.every((l) => typeof l === 'string' && /^[\p{L}\p{N}]{1,3}$/u.test(l)))
            err(`${path}.letters`, `letters 是每个面板的字母，和 of 一样多（${ids.length} 个），例如 ['a', 'b', 'c', 'f']`);
          else if (new Set(letters).size !== letters.length) err(`${path}.letters`, `有重复的字母：${letters.filter((l, i) => letters.indexOf(l) !== i).join('、')}`);
          if (o.start !== undefined) err(`${path}.start`, '写了 letters 就不要再写 start');
        }
        // 8 pt by default (Nature's rule), larger with large text
        const size = o.size ?? Math.max(8, (style.textSize ?? 9) + 1);
        // a title after each letter on the same line ("(a) Pretraining"), regular weight at the text size
        const titles = o.titles === undefined ? null : Array.isArray(o.titles) ? o.titles.map((t, i) => (t === null || t === '' ? null : textOf(`${path}.titles[${i}]`, t))) : null;
        if (o.titles !== undefined && (!Array.isArray(o.titles) || o.titles.length !== ids.length)) err(`${path}.titles`, `titles 是每个面板的标题，和 of 一样多（${ids.length} 个；不要标题的写 ''）`);
        const titleSize = o.titleSize ?? style.textSize ?? 9;
        if (m && ids.length)
          draw = (v, an, out) => {
            const at = ids.map((id) => {
              const B = frameBox(id) || objectBox(id);
              // a frame: its box's corner, and whatever is drawn in it reaches no further left or up than that
              return B ? { top: [B.x0, B.y0] as [number, number], reach: [B.x0, B.y0] as [number, number] } : { top: an[`${id}.topLeft`], reach: an[`${id}.reach`] };
            });
            if (at.some((a) => !a.top || !a.reach)) throw new Error(`${path}：坐标轴还没画出来`);
            const same = (p: number, q: number) => Math.abs(p - q) < 1e-6;
            ids.forEach((_, i) => {
              const col = at.filter((a) => same(a.top[0], at[i].top[0]));
              const row = at.filter((a) => same(a.top[1], at[i].top[1]));
              const x = Math.min(...col.map((a) => a.reach[0]));
              const y = Math.min(...row.map((a) => Math.min(a.reach[1] - 0.6, a.top[1] - 1.5)));
              const code = m[2].charCodeAt(0) + (o.start ?? 0) + i;
              // letters as written; uppercase when the format is ('A')
              const own = letters?.[i] !== undefined ? (m[2] === 'A' ? letters[i].toUpperCase() : letters[i]) : String.fromCharCode(code);
              const letter = `${m[1]}${own}${m[3]}`.replace(/[{}]/g, (c) => c + c);
              const weight = o.weight ?? 700;
              // the size is recorded as a panel letter, not as text (journals set them apart)
              const quiet: Out = { ...out, textSize: () => {} };
              const lb = drawText(letter, v, [x, y], { ...o, size, weight }, quiet, { anchor: 'start', baseline: 'bottom' });
              out.panelLabel?.({ text: `${m[1]}${own}${m[3]}`, size, weight });
              const title = titles?.[i];
              if (title) {
                // on the letter's baseline, one word space after it
                const probe = drawText(letter, v, [0, 0], { ...o, size, weight }, { ...quiet, item: () => {}, box: () => {}, text: () => {} }, { anchor: 'start', baseline: 'baseline' });
                const base = lb.y1 - probe.y1;
                drawText(title, v, [lb.x1 + size * PT * 0.3, base], { ...o, size: titleSize, weight: o.titleWeight ?? 400 }, out, { anchor: 'start', baseline: 'baseline' });
              }
              out.anchor(`p${i + 1}`, [x, y]);
            });
          };
        break;
      }
      case 'legend': {
        const a = point(`${path}.at`, o.at, f, deps);
        if (!Array.isArray(o.entries) || !o.entries.length) err(`${path}.entries`, '图例至少要有一项：[{ of: \'curve\', text: \'…\' }]');
        const rows = (o.entries ?? []).map((e, i) => {
          const target = asset.objects[e?.of] as DiagramObject | undefined;
          if (!target) err(`${path}.entries[${i}].of`, `没有对象 ${e?.of}，图例的每一项都要对应一个画出来的对象`);
          else if (target.aux) err(`${path}.entries[${i}].of`, `${e.of} 是辅助对象，导出时不画，不能放进图例`);
          let partner: DiagramObject | undefined;
          if (e?.with !== undefined) {
            partner = asset.objects[e.with] as DiagramObject | undefined;
            if (!partner) err(`${path}.entries[${i}].with`, `没有对象 ${e.with}`);
            else if (partner.aux) err(`${path}.entries[${i}].with`, `${e.with} 是辅助对象，导出时不画，不能放进图例`);
          }
          if (e?.group !== undefined && target && (target.type === 'summary' || target.type === 'boxplot' || target.type === 'pie' || target.type === 'pies' || target.type === 'survival')) {
            const names = target.type === 'pies' ? target.parts : ((target as { groups?: string[] }).groups ?? null);
            if (names && !names.includes(e.group)) err(`${path}.entries[${i}].group`, `${e.of} 没有组 ${e.group}（有 ${names.join('、')}）`);
          }
          return { target, partner, group: e?.group, text: textOf(`${path}.entries[${i}].text`, e?.text) };
        });
        const size = o.size ?? (style.textSize ?? 9) - 1;
        const heading = o.title === undefined ? null : textOf(`${path}.title`, o.title);
        // several columns (`columns`), or all in one row (`direction: 'row'`); entries go down the first column
        // first (`order: 'columns'`, default) or along the first row (`order: 'rows'`)
        const nEntries = rows.length;
        if (o.columns !== undefined && !(Number.isInteger(o.columns) && o.columns >= 1)) err(`${path}.columns`, 'columns 写正整数（图例分几列）');
        if (o.direction !== undefined && o.direction !== 'row' && o.direction !== 'column') err(`${path}.direction`, "direction 写 'row'（排成一行）或 'column'（一列，默认）");
        if (o.direction === 'row' && o.columns !== undefined) err(`${path}.columns`, "direction: 'row' 已经是一行，不要再写 columns");
        if (o.order !== undefined && o.order !== 'rows' && o.order !== 'columns') err(`${path}.order`, "order 写 'columns'（先填第一列，默认）或 'rows'（先填第一行）");
        if (o.markerSize !== undefined && !(typeof o.markerSize === 'number' && o.markerSize > 0)) err(`${path}.markerSize`, 'markerSize 是图例里点的大小（pt），要大于 0');
        if (o.background !== undefined && !isColour(o.background)) err(`${path}.background`, `"${o.background}" 不是颜色`);
        if (o.border !== undefined && !isColour(o.border)) err(`${path}.border`, `"${o.border}" 不是颜色`);
        if (o.padding !== undefined && !(typeof o.padding === 'number' && o.padding >= 0)) err(`${path}.padding`, 'padding 是背景框比图例多出的边距（mm）');
        if (o.anchor !== undefined && !['start', 'middle', 'end'].includes(o.anchor)) err(`${path}.anchor`, "anchor 写 'start'（左上角在 at，默认）、'middle' 或 'end'");
        const ncol = o.direction === 'row' ? nEntries : Math.min(o.columns ?? 1, Math.max(1, nEntries));
        const nrow = Math.ceil(nEntries / ncol);
        const cell = (i: number): [number, number] => (o.order === 'rows' ? [Math.floor(i / ncol), i % ncol] : [i % nrow, Math.floor(i / nrow)]);
        if (a && rows.every((r) => r.target && r.text !== null))
          draw = (v, an, out) => {
            const [x00, y] = a(v, an);
            const rowH = size * PT * 1.45;
            const sw = 6; // sample width, mm
            const gapText = 1.5; // sample to text
            const gapCol = o.columnGap ?? 3; // mm between columns
            // each column as wide as its widest entry
            const widths = rows.map((r) => {
              const b = drawText(r.text!, v, [0, 0], { ...o, size, anchor: 'start' as const, baseline: 'middle' as const }, quietOut, { anchor: 'start', baseline: 'middle' });
              return sw + gapText + (b.x1 - b.x0);
            });
            const colW = [...Array(ncol).keys()].map((c) => Math.max(0, ...rows.map((_, i) => (cell(i)[1] === c ? widths[i] : 0))));
            const total = colW.reduce((p, w) => p + w, 0) + gapCol * (ncol - 1);
            const x0 = x00 - (o.anchor === 'middle' ? total / 2 : o.anchor === 'end' ? total : 0);
            const colX = colW.map((_, c) => x0 + colW.slice(0, c).reduce((p, w) => p + w + gapCol, 0));
            // a title takes the first row, flush with the samples
            // (a title of several lines, '\n', takes a row per line)
            const headLines = heading === null ? [] : splitStyledLines(heading);
            const first = headLines.length;
            if (o.background !== undefined || o.border !== undefined) {
              // the box behind the key: every row and column, `padding` mm round them
              const pad = o.padding ?? 1;
              const rowsDrawn = first + (o.order === 'rows' ? Math.ceil(nEntries / ncol) : nrow);
              const headW = Math.max(0, ...headLines.map((l) => (l ? drawText(l, v, [0, 0], { ...o, size, anchor: 'start' as const, baseline: 'middle' as const }, quietOut, { anchor: 'start', baseline: 'middle' }) : { x0: 0, x1: 0 })).map((b) => b.x1 - b.x0));
              const r: [number, number][] = [
                [x0 - pad, y - pad],
                [x0 + Math.max(total, headW) + pad, y - pad],
                [x0 + Math.max(total, headW) + pad, y + rowsDrawn * rowH + pad],
                [x0 - pad, y + rowsDrawn * rowH + pad],
              ];
              const bst = strokeStyle({ stroke: o.border, width: o.border ? 0.5 * PT : undefined } as Style);
              out.item({ d: polyline(r, true), fill: colour(o.background) ?? 'none', stroke: o.border ? bst.stroke : 'none', width: bst.width });
              out.extend(r, o.border ? bst.width! / 2 : 0);
            }
            headLines.forEach((l, i) => {
              if (l) drawText(l, v, [x0, y + rowH * (i + 0.5)], { ...o, size, anchor: 'start' as const, baseline: 'middle' as const }, out, { anchor: 'start', baseline: 'middle' });
            });
            rows.forEach(({ target, partner, group, text }, i) => {
              const [r, c] = cell(i);
              const cy = y + rowH * (r + first + 0.5);
              const x = colX[c];
              // a partner (`with`) first, underneath: a line through the marker
              if (partner) legendSample(partner, x, cy, sw, rowH * 0.3, out, o.markerSize);
              legendSample(target!, x, cy, sw, rowH * 0.3, out, o.markerSize, group);
              drawText(text!, v, [x + sw + gapText, cy], { ...o, size, anchor: 'start' as const, baseline: 'middle' as const }, out, { anchor: 'start', baseline: 'middle' });
            });
          };
        break;
      }
      case 'axes': {
        if (f.box) {
          draw = boxAxes(path, o, f);
          break;
        }
        const ax = o.x;
        const ay = o.y;
        const xr = ax && [scalar(`${path}.x.range[0]`, ax.range?.[0], f.x.dims), scalar(`${path}.x.range[1]`, ax.range?.[1], f.x.dims)];
        const yr = ay && [scalar(`${path}.y.range[0]`, ay.range?.[0], f.y.dims), scalar(`${path}.y.range[1]`, ay.range?.[1], f.y.dims)];
        for (const [k, a] of [
          ['x', ax],
          ['y', ay]
        ] as const) {
          if (Array.isArray(a?.ticks)) err(`${path}.${k}.ticks`, '刻度列表只用于数据坐标系（frame({ box, … })）；这里写间距');
          if (a?.tickStart !== undefined || a?.scale !== undefined) err(`${path}.${k}`, 'tickStart 和 scale 只用于数据坐标系（frame({ box, … })）');
        }
        const xt = ax?.ticks === undefined || Array.isArray(ax.ticks) ? null : scalar(`${path}.x.ticks`, ax.ticks as Expr, f.x.dims);
        const yt = ay?.ticks === undefined || Array.isArray(ay.ticks) ? null : scalar(`${path}.y.ticks`, ay.ticks as Expr, f.y.dims);
        const unitOk = (p: string, unit: string | undefined, dims: Dims) => {
          if (unit === undefined) return;
          try {
            if (!dimsEqual(parseUnit(unit, { affine: true }).dims, dims)) err(p, `${unit} 和这根轴的 ${describeDims(dims)} 不一致`);
          } catch (e) {
            err(p, e instanceof Error ? e.message : String(e));
          }
        };
        unitOk(`${path}.x.unit`, ax?.unit, f.x.dims);
        unitOk(`${path}.y.unit`, ay?.unit, f.y.dims);
        const xTitle = textOf(`${path}.x.title`, ax?.title);
        const yTitle = textOf(`${path}.y.title`, ay?.title);
        if (!ax && !ay) err(path, '坐标轴至少要有 x 或 y');
        const tickSize = o.size ?? (style.textSize ?? 9) - 1;
        if ((!xr || (xr[0] && xr[1])) && (!yr || (yr[0] && yr[1])))
          draw = (v, an, out) => {
            const [x0, x1] = xr ? [xr[0]!(v), xr[1]!(v)] : [0, 0];
            const [y0, y1] = yr ? [yr[0]!(v), yr[1]!(v)] : [0, 0];
            const cx = Math.min(Math.max(0, Math.min(x0, x1)), Math.max(x0, x1)); // where the y axis stands
            const cy = Math.min(Math.max(0, Math.min(y0, y1)), Math.max(y0, y1));
            const tickStyle = { ...st, dash: undefined };
            const ticks = (a: number, b: number, step: number) => {
              const out: number[] = [];
              const k0 = Math.ceil(Math.min(a, b) / step - 1e-9);
              const k1 = Math.floor(Math.max(a, b) / step + 1e-9);
              if (k1 - k0 > 200) throw new Error(`${path}：刻度太密（超过 200 个）`);
              for (let k = k0; k <= k1; k++) out.push(k * step);
              return out;
            };
            const lbl: TextStyle = { size: tickSize, color: o.color };
            if (ax) {
              const p = f.toPage([x0, cy]);
              const q = f.toPage([x1, cy]);
              drawLine(p, [q[0] + 2, q[1]], 'end', tickStyle, out);
              if (xt) {
                for (const x of ticks(x0, x1, xt(v))) {
                  const t = f.toPage([x, cy]);
                  if (o.grid && yr) out.item({ ...tickStyle, d: polyline([f.toPage([x, y0]), f.toPage([x, y1])]), stroke: '#BBBBBB', width: 0.25 * PT });
                  out.item({ ...tickStyle, d: polyline([t, [t[0], t[1] + 1]]) });
                  if (Math.abs(x) < 1e-12 * Math.abs(xt(v)) && ay) continue; // 0 is written once, at the y axis
                  drawText(formatTick(x, ax.unit, ax.format), v, [t[0], t[1] + 1.6], lbl, out, { anchor: 'middle', baseline: 'top' });
                }
              }
              // above the end of the axis, clear of the last tick number below it
              if (xTitle) drawText(xTitle, v, [q[0] + 2, q[1] - 1.6], { ...o, size: tickSize }, out, { anchor: 'end', baseline: 'bottom' });
              out.anchor('xEnd', q);
            }
            if (ay) {
              const p = f.toPage([cx, y0]);
              const q = f.toPage([cx, y1]);
              const dir = q[1] < p[1] ? -1 : 1;
              drawLine(p, [q[0], q[1] + 2 * dir], 'end', tickStyle, out);
              if (yt) {
                for (const y of ticks(y0, y1, yt(v))) {
                  const t = f.toPage([cx, y]);
                  if (o.grid && xr) out.item({ ...tickStyle, d: polyline([f.toPage([x0, y]), f.toPage([x1, y])]), stroke: '#BBBBBB', width: 0.25 * PT });
                  out.item({ ...tickStyle, d: polyline([t, [t[0] - 1, t[1]]]) });
                  const zero = Math.abs(y) < 1e-12 * Math.abs(yt(v));
                  if (zero && ax && Math.abs(cx - x0) > 1e-15) continue;
                  drawText(formatTick(y, ay.unit, ay.format), v, [t[0] - 1.6, t[1]], lbl, out, { anchor: 'end', baseline: 'middle' });
                }
              }
              if (yTitle) drawText(yTitle, v, [q[0] + 1.8, q[1] + 2 * dir], { ...o, size: tickSize }, out, { anchor: 'start', baseline: 'top' });
              out.anchor('yEnd', q);
            }
            out.anchor('origin', f.toPage([cx, cy]));
          };
        break;
      }
      case 'plot': {
        if (o.fit !== undefined) {
          const fit = model.fits.get(o.fit);
          if (!fit) {
            err(`${path}.fit`, asset.fits?.[o.fit] ? `拟合 ${o.fit} 有错误，见上` : `没有名为 ${o.fit} 的拟合`);
            break;
          }
          if (o.fn !== undefined) err(path, 'fn 和 fit 只能写一个');
          if (!dimsEqual(fit.xDims, f.x.dims) || !dimsEqual(fit.yDims, f.y.dims)) {
            err(`${path}.fit`, `拟合 ${o.fit} 是 ${describeDims(fit.yDims)} 对 ${describeDims(fit.xDims)}，和坐标系的 ${describeDims(f.y.dims)} 对 ${describeDims(f.x.dims)} 不一致`);
            break;
          }
          fit.params.forEach((q) => collect?.add(q));
          const lo = Math.min(...fit.x);
          const hi = Math.max(...fit.x);
          const r0 = o.range ? scalar(`${path}.range[0]`, o.range[0], f.x.dims) : () => lo;
          const r1 = o.range ? scalar(`${path}.range[1]`, o.range[1], f.x.dims) : () => hi;
          if (r0 && r1)
            draw = (v, _an, out) => {
              const pieces = curveOnFrame(f, path, (u) => fit.curve(v, u), r0(v), r1(v));
              out.item({ ...st, d: pieces.map((p) => polyline(p)).join(''), fill: 'none' });
              pieces.forEach((p) => out.extend(p, st.width! / 2));
              pieces.forEach((p) => out.path(p));
              if (pieces.length) {
                out.anchor('start', pieces[0][0]);
                const last = pieces[pieces.length - 1];
                out.anchor('end', last[last.length - 1]);
              }
            };
          break;
        }
        if (o.range === undefined && !f.box) {
          err(`${path}.range`, "要写自变量的范围，例如 range: ['0 s', '2 s']");
          break;
        }
        const varName = o.var ?? 'x';
        // var 't': a curve over time, e.g. the solution of a differential equation, θ(t)
        const overTime = varName === 't';
        if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(varName) || (model.quantities.has(varName) && !overTime)) {
          err(`${path}.var`, `自变量名 "${varName}" 不能用（已被占用或不合法）`);
          break;
        }
        if (overTime && !dimsEqual(f.x.dims, TIME)) {
          err(`${path}.var`, `以时间 t 为自变量时，坐标系的 x 轴要是时间，这里是 ${describeDims(f.x.dims)}`);
          break;
        }
        // on a plot frame the curve spans the x axis unless a range is given
        const r0 = o.range ? scalar(`${path}.range[0]`, o.range[0], f.x.dims) : () => f.xRange![0];
        const r1 = o.range ? scalar(`${path}.range[1]`, o.range[1], f.x.dims) : () => f.xRange![1];
        const fn = typeof o.fn === 'string' ? model.expression(`${path}.fn`, o.fn, overTime ? {} : { [varName]: f.x.dims }) : null;
        if (!fn) err(`${path}.fn`, '函数要写成表达式字符串，例如 \'A * sin(omega * x)\'');
        else if (overTime) {
          // the whole curve is drawn at every moment: it depends on what the time-dependent values depend on, not on t
          expressions.push(fn);
          for (const r of fn.reads) {
            if (r === 't') continue;
            if (model.quantities.get(r)?.usesTime) model.upstreamParams(r).forEach((p) => collect?.add(p));
            else collect?.add(r);
          }
          if (fn.reads.some(fromOde)) odeDrawn.add(path.split('.')[1]);
          fn.errors.forEach((m) => errors.push(m.message));
          if (!fn.errors.length && fn.type && (fn.type.kind !== 'num' || !dimsEqual(fn.type.dims, f.y.dims))) {
            err(`${path}.fn`, `函数值需要 ${describeDims(f.y.dims)}（y 轴），这里是 ${fn.type.kind === 'num' ? describeDims(fn.type.dims) : '真假判断'}`);
          }
        } else {
          expressions.push(fn);
          fn.reads.filter((r) => r !== varName).forEach((r) => collect?.add(r));
          fn.errors.forEach((m) => errors.push(m.message));
          if (!fn.errors.length && fn.type && (fn.type.kind !== 'num' || !dimsEqual(fn.type.dims, f.y.dims))) {
            err(`${path}.fn`, `函数值需要 ${describeDims(f.y.dims)}（y 轴），这里是 ${fn.type.kind === 'num' ? describeDims(fn.type.dims) : '真假判断'}`);
          }
        }
        if (r0 && r1 && fn && !fn.errors.length)
          draw = (v, _an, out) => {
            const a = r0(v);
            const b = r1(v);
            const local = { ...v };
            const yAt = overTime
              ? (u: number) => fn.run(model.atTime(v, u)) as number
              : (u: number) => {
                  local[varName] = u;
                  return fn.run(local) as number;
                };
            const pieces = curveOnFrame(f, path, yAt, a, b);
            out.item({ ...st, d: pieces.map((p) => polyline(p)).join(''), fill: 'none' });
            pieces.forEach((p) => out.extend(p, st.width! / 2));
            pieces.forEach((p) => out.path(p));
            if (pieces.length) {
              out.anchor('start', pieces[0][0]);
              const last = pieces[pieces.length - 1];
              out.anchor('end', last[last.length - 1]);
            }
          };
        break;
      }
      case 'points':
      case 'dataLine': {
        const table = tables[o.data];
        if (!table) err(`${path}.data`, `没有名为 ${o.data} 的数据`);
        const xs = column(`${path}.x`, table, o.x, f.x.dims);
        const ys = column(`${path}.y`, table, o.y, f.y.dims);
        if (xs && ys && xs.length !== ys.length) err(path, 'x 列和 y 列的行数不同');
        if (o.type === 'dataLine' && o.step !== undefined) {
          if (!['mid', 'pre', 'post'].includes(o.step)) err(`${path}.step`, "step 写 'mid'（x 是各格中心）、'pre' 或 'post'");
          else if (xs && xs.some((x, i) => i > 0 && !(x > xs[i - 1]))) err(`${path}.step`, '阶梯线的 x 要严格递增');
          else if (xs && o.step === 'mid' && xs.length < 2) err(`${path}.step`, "'mid' 至少要两个点");
          else if (xs && o.step === 'mid' && f.box) {
            const [xlo, xhi] = f.xRange!;
            const l = xs[0] - (xs[1] - xs[0]) / 2;
            const r = xs[xs.length - 1] + (xs[xs.length - 1] - xs[xs.length - 2]) / 2;
            if (l < xlo - 1e-12 * Math.abs(xlo) || r > xhi + 1e-12 * Math.abs(xhi)) err(`${path}.step`, '两端的半格超出了 x 范围（第一格从 x₁ − Δ/2 开始）');
          }
        }
        const markerSize = o.type === 'points' ? (o.size ?? 3.4) * PT : 0;
        if (o.type === 'points' && !(markerSize > 0)) err(`${path}.size`, '标记大小（pt）必须是正数');
        // a line drawn up to x = upto (an expression, usually of t): the curve grows as a video plays
        let upto: Num | null = null;
        if (o.type === 'dataLine' && o.upto !== undefined) {
          upto = scalar(`${path}.upto`, o.upto, f.x.dims);
          if (xs && xs.some((x, i) => i > 0 && x < xs[i - 1])) err(`${path}.upto`, 'upto 按 x 截断，x 列要从小到大排（不减）');
        }
        // error bars: lengths down/up (left/right); one column means the same both ways
        const yE = o.type === 'points' ? errPair(`${path}.yerr`, table, o.yerr, f.y.dims) : null;
        const xE = o.type === 'points' ? errPair(`${path}.xerr`, table, o.xerr, f.x.dims) : null;
        const yerr = yE?.lo ?? null;
        const yerrHi = yE?.hi ?? null;
        const xerr = xE?.lo ?? null;
        const xerrHi = xE?.hi ?? null;
        // on a plot frame every row must be drawable inside the box: nothing is cut off quietly
        if (f.box && xs && ys && !(o.type === 'points' && o.residual !== undefined)) {
          const [xlo, xhi] = f.xRange!;
          const [ylo, yhi] = f.yRange!;
          const tol = (a: number, b: number) => 1e-12 * Math.max(Math.abs(a), Math.abs(b));
          const problems: string[] = [];
          xs.forEach((x, i) => {
            const y = ys[i];
            const row = `第 ${rowNumber(table, i)} 行（${o.x} = ${table!.columns[o.x].values[i]}，${o.y} = ${table!.columns[o.y].values[i]}）`;
            if (f.xLog && !(x > 0)) problems.push(`${row}：x ≤ 0，不能画在对数轴上`);
            else if (f.yLog && !(y > 0)) problems.push(`${row}：y ≤ 0，不能画在对数轴上`);
            else if (x < xlo - tol(xlo, xhi) || x > xhi + tol(xlo, xhi) || y < ylo - tol(ylo, yhi) || y > yhi + tol(ylo, yhi)) problems.push(`${row} 在坐标范围外`);
            else if (yerr && f.yLog && !(y - yerr[i] > 0)) problems.push(`${row}：误差棒下端 ≤ 0，不能画在对数轴上`);
            else if (inBreak(f.xBreaks, x) || inBreak(f.yBreaks, y)) problems.push(`${row} 落在断轴的断口里`);
            else if (yerr && (y - yerr[i] < ylo - tol(ylo, yhi) || y + yerrHi![i] > yhi + tol(ylo, yhi))) problems.push(`${row}：误差棒超出了坐标范围`);
            else if (yerr && (inBreak(f.yBreaks, y - yerr[i]) || inBreak(f.yBreaks, y + yerrHi![i]))) problems.push(`${row}：误差棒端点落在断轴的断口里`);
            else if (xerr && f.xLog && !(x - xerr[i] > 0)) problems.push(`${row}：水平误差棒左端 ≤ 0，不能画在对数轴上`);
            else if (xerr && (x - xerr[i] < xlo - tol(xlo, xhi) || x + xerrHi![i] > xhi + tol(xlo, xhi))) problems.push(`${row}：水平误差棒超出了坐标范围`);
            else if (xerr && (inBreak(f.xBreaks, x - xerr[i]) || inBreak(f.xBreaks, x + xerrHi![i]))) problems.push(`${row}：水平误差棒端点落在断轴的断口里`);
          });
          if (problems.length) err(path, `${problems.slice(0, 5).join('；')}${problems.length > 5 ? `；另有 ${problems.length - 5} 行` : ''}。请调整坐标系的 range，或检查数据`);
        }
        // colour by value: each marker takes the colour-map entry of its value within `range`
        let byValue: { groups: (v: Values) => { colour: string; rows: number[] }[]; } | null = null;
        if (o.type === 'points' && o.colorBy !== undefined) {
          const cb = o.colorBy;
          const scale = scaleOf(`${path}.colorBy`, cb);
          const ext = extendOf(`${path}.colorBy.extend`, cb?.extend);
          const zr = cb ? heatRange(`${path}.colorBy`, { type: 'heatmap', range: cb.range } as Extract<DiagramObject, { type: 'heatmap' }>) : null;
          const zs = zr ? column(`${path}.colorBy.column`, table, cb.column, zr.dims) : null;
          if (zs && scale)
            byValue = {
              groups: (v) => {
                const lo = zr!.lo(v);
                const hi = zr!.hi(v);
                if (!(hi > lo)) throw new Error(`${path}.colorBy.range：上限要大于下限`);
                // one group per colour, in order of value (matplotlib's lookup: entry floor(t·256))
                const at = new Map<string, { t:number; rows: number[] }>();
                zs.forEach((z, i) => {
                  const tol = 1e-12 * Math.max(Math.abs(lo), Math.abs(hi));
                  if ((z < lo - tol && !ext.below) || ( z > hi + tol && !ext.above)) throw new Error(`${path}：第 ${rowNumber(table, i)} 行（${cb.column} = ${table!.columns[cb.column].values[i]}）在 colorBy 的范围外（有意如此写 extend）`);
                  const t =(z - lo) / (hi - lo);
                  const c = scale.at(t);
                  const g =at.get(c) ?? at.set(c, { t, rows: [] }).get(c)!;
                  g.t = Math.min(g.t, t);
                  g.rows.push(i);
                });
                return [...at].sort((a, b) => a[1].t - b[1].t).map(([c, g]) => ({ colour: c, rows: g. rows }));
              },
            };
        }
        let residual: FitInfo | undefined;
        if (o.type === 'points' && o.residual !== undefined) {
          residual = model.fits.get(o.residual);
          if (!residual) err(`${path}.residual`, asset.fits?.[o.residual] ? `拟合 ${o.residual} 有错误，见上` : `没有名为 ${o.residual} 的拟合`);
          else {
            residual.params.forEach((q) => collect?.add(q));
            if (!dimsEqual(residual.xDims, f.x.dims)) err(`${path}.residual`, `拟合 ${o.residual} 的自变量是 ${describeDims(residual.xDims)}，坐标系 x 轴是 ${describeDims(f.x.dims)}`);
          }
        }
        if (xs && ys)
          draw = (v, _an, out) => {
            const yv = residual ? ys.map((y, i) => y - residual!.curve(v, xs[i])) : ys;
            const pts = xs.map((x, i) => f.toPage([x, yv[i]]));
            if (yerr) {
              // error bars: ±1σ, with caps as wide as the marker
              const cap = markerSize / 2;
              const bars = xs.map((x, i) => [f.toPage([x, yv[i] - yerr[i]]), f.toPage([x, yv[i] + yerrHi![i]])] as const);
              const d = bars
                .map(([a, b], i) =>
                  f.pieces
                    ? dataPieces(f, [[xs[i], yv[i] - yerr[i]], [xs[i], yv[i] + yerrHi![i]]]).map((q) => polyline(q)).join('') +
                      `M${n(a[0] - cap)} ${n(a[1])}H${n(a[0] + cap)}M${n(b[0] - cap)} ${n(b[1])}H${n(b[0] + cap)}`
                    : `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}M${n(a[0] - cap)} ${n(a[1])}H${n(a[0] + cap)}M${n(b[0] - cap)} ${n(b[1])}H${n(b[0] + cap)}`,
                )
                .join('');
              out.item({ ...st, d, fill: 'none' });
              bars.forEach(([a, b]) => out.extend([a, b], cap));
            }
            if (xerr) {
              // horizontal error bars, caps as tall as the marker
              const cap = markerSize / 2;
              const bars = xs.map((x, i) => [f.toPage([x - xerr[i], yv[i]]), f.toPage([x + xerrHi![i], yv[i]])] as const);
              const d = bars
                .map(([a, b], i) =>
                  (f.pieces ? dataPieces(f, [[xs[i] - xerr[i], yv[i]], [xs[i] + xerrHi![i], yv[i]]]).map((q) => polyline(q)).join('') : `M${n(a[0])} ${n(a[1])}L${n(b[0])} ${n(b[1])}`) +
                  `M${n(a[0])} ${n(a[1] - cap)}V${n(a[1] + cap)}M${n(b[0])} ${n(b[1] - cap)}V${n(b[1] + cap)}`,
                )
                .join('');
              out.item({ ...st, d, fill: 'none' });
              bars.forEach(([a, b]) => out.extend([a, b], cap));
            }
            if (o.type === 'dataLine') {
              // a step line: the vertices of the steps, in data coordinates
              let data = xs.map((x, i) => [x, yv[i]] as [number, number]);
              if (o.step !== undefined) {
                const out2: [number, number][] = [];
                data.forEach(([x, y], i) => {
                  if (o.step === 'post') {
                    if (i > 0) out2.push([x, data[i - 1][1]]);
                    out2.push([x, y]);
                  } else if (o.step === 'pre') {
                    out2.push([x, y]);
                    if (i + 1 < data.length) out2.push([x, data[i + 1][1]]);
                  } else {
                    // mid: each level spans halfway to its neighbours; the ends half a spacing out
                    const left = i > 0 ? (data[i - 1][0] + x) / 2 : x - (data[1][0] - x) / 2;
                    const right = i + 1 < data.length ? (x + data[i + 1][0]) / 2 : x + (x - data[i - 1][0]) / 2;
                    out2.push([left, y], [right, y]);
                  }
                });
                data = out2;
              }
              if (upto) {
                // keep the vertices up to x = upto, and the point where the next segment reaches it: found along the
                // segment as drawn (straight on the page, so on a log axis too)
                const u = upto(v);
                const kept: [number, number][] = [];
                for (let i = 0; i < data.length; i++) {
                  const [x, y] = data[i];
                  if (x <= u) {
                    kept.push([x, y]);
                    continue;
                  }
                  if (i > 0 && data[i - 1][0] < u) {
                    const [px, py] = data[i - 1];
                    const X0 = f.toPage([px, py])[0];
                    const X1 = f.toPage([x, y])[0];
                    const tt = (f.toPage([u, py])[0] - X0) / (X1 - X0);
                    kept.push([u, f.yLog ? py * Math.pow(y / py, tt) : py + (y - py) * tt]);
                  }
                  break;
                }
                data = kept;
              }
              // on a broken frame the line stops at both edges of each gap
              const lines = f.pieces || o.step !== undefined || upto ? (f.box ? dataPieces(f, data) : [data.map((p) => f.toPage(p))]) : [pts];
              out.item({ ...st, d: lines.map((q) => polyline(q)).join(''), fill: 'none' });
              lines.forEach((q) => {
                out.extend(q, st.width! / 2);
                out.path(q);
              });
              // its ends, for directLabels: the first and last drawn points
              const drawn = lines.filter((q) => q.length);
              if (drawn.length) {
                out.anchor('start', drawn[0][0]);
                const last = drawn[drawn.length - 1];
                out.anchor('end', last[last.length - 1]);
              }
              return;
            }
            const R = markerSize / 2;
            const marker = (o.marker ?? 'circle') as Marker;
            const aspect = o.type === 'points' ? o.markerAspect : undefined;
            const fill = colour(o.fill) ?? st.stroke;
            // an outline (`edge`) makes open markers possible: fill 'none' or 'white' with an edge
            const edge = o.edge !== undefined ? { stroke: colour(o.edge), width: (o.edgeWidth ?? 0.5) * PT } : { stroke: 'none' };
            if (LINE_MARKERS.has(marker)) out.item({ ...st, d: pts.map(([x, y]) => markerPath(marker, x, y, R, n)).join(''), fill: 'none' });
            else if (aspect !== undefined && !(aspect > 0)) throw new Error(`${path}.markerAspect：宽高比要大于 0`);
            else if (byValue)
              // colour by value: one item per colour step, in row order within it
              byValue.groups(v).forEach(({ colour: c, rows }) => out.item({ ...st, ...edge, d: rows.map((i) => markerPath(marker, pts[i][0], pts[i][1], R, n, aspect)).join(''), fill: c }));
            else out.item({ ...st, ...edge, d: pts.map(([x, y]) => markerPath(marker, x, y, R, n, aspect)).join(''), fill });
            out.extend(
              pts.flatMap(([x, y]) => [[x - R, y - R], [x + R, y + R]] as [number, number][]),
              0,
            );
          };
        break;
      }
      default:
        err(path, `不认识的对象类型 ${JSON.stringify((o as { type?: string }).type)}`);
    }
    return draw;
  };

  /** n copies of a shape, each moved by k × step (in the frame's units). */
  const compileRepeat = (path: string, o: Extract<DiagramObject, { type: 'repeat' }>, f: Frame, deps: string[]): Draw | null => {
    if (!o.of || typeof o.of !== 'object' || (o.of as { type?: string }).type === 'repeat') {
      err(`${path}.of`, '要写出被重复的对象（不能再是 repeat）');
      return null;
    }
    const inner = o.of;
    const fi = inner.frame === undefined ? f : frameOf(`${path}.of`, inner.frame);
    const count = scalar(`${path}.count`, o.count, NONE);
    if (o.around !== undefined || o.angle !== undefined) {
      // copies turned about a point: copy k by k × angle, counter-clockwise as seen on the page
      if (o.step !== undefined) err(path, 'step（平移）和 around/angle（绕点旋转）只写一种');
      if (o.around === undefined || o.angle === undefined) err(path, '绕点旋转要同时写 around（中心点）和 angle（每份转的角度，如 \'45 deg\'）');
      const g = fi ?? f;
      const c = point(`${path}.around`, o.around, g, deps);
      const turn = angle(`${path}.angle`, o.angle);
      const shape = fi && compileShape(`${path}.of`, inner, fi, deps, strokeStyle(inner as Style));
      if (!shape || !count || !c || !turn) return null;
      return (v, an, out) => {
        const nRaw = count(v);
        const k = Math.round(nRaw);
        if (!(Math.abs(nRaw - k) < 1e-9) || k < 0 || k > 1000) throw new Error(`${path}.count：个数必须是 0 到 1000 的整数，现在是 ${nRaw}`);
        const [cx, cy] = c(v, an);
        for (let i = 0; i < k; i++) {
          const th = turn(v) * i;
          const [co, si] = [Math.cos(th), Math.sin(th)];
          // the page's y points down: counter-clockwise on the page is clockwise in these coordinates
          const move = (p: readonly [number, number]): [number, number] => {
            const [dx, dy] = [p[0] - cx, p[1] - cy];
            return [cx + dx * co + dy * si, cy - dx * si + dy * co];
          };
          const rot = `rotate(${n((-th * 180) / Math.PI)} ${n(cx)} ${n(cy)})`;
          const boxOf = (b: Box): Box => {
            const q = [move([b.x0, b.y0]), move([b.x1, b.y0]), move([b.x1, b.y1]), move([b.x0, b.y1])];
            return { x0: Math.min(...q.map((p) => p[0])), y0: Math.min(...q.map((p) => p[1])), x1: Math.max(...q.map((p) => p[0])), y1: Math.max(...q.map((p) => p[1])) };
          };
          shape(v, an, {
            item: (it) => out.item(i === 0 ? it : { ...it, transform: it.transform ? `${rot} ${it.transform}` : rot }),
            textSize: (pt) => out.textSize(pt),
            anchor: (name, p) => {
              const q = move(p);
              if (i === 0) out.anchor(name, q);
              out.anchor(`${name}_${i}`, q);
            },
            extend: (pts, pad) => out.extend(pts.map(move), pad),
            box: (b) => out.box(boxOf(b)),
            text: (t) => out.text?.({ ...t, box: boxOf(t.box) }),
            path: (pts) => out.path(pts.map(move)),
          });
        }
      };
    }
    // the step is in the units of the copied object's frame (a plot frame's axes, or page mm)
    const g = fi ?? f;
    const hint = g === frames.get('page') ? 'mm' : 'cm';
    const pageMm = (o.step ?? []).map((e, k) => {
      const d = k === 0 ? g.x.dims : g.y.dims;
      const bad = !!g.box && typeof e === 'string' && /\b(mm|cm)\s*$/.test(e) && !dimsEqual(d, LENGTH);
      if (bad) err(`${path}.step[${k}]`, `数据坐标系里 step 用坐标轴的单位（${describeDims(d)}），不是页面上的 mm；例如 x 轴 0–100 时写 step: [10, 0]`);
      return bad;
    });
    if (pageMm.some(Boolean)) return null;
    const sx = scalar(`${path}.step[0]`, o.step?.[0], g.x.dims, undefined, hint);
    const sy = scalar(`${path}.step[1]`, o.step?.[1], g.y.dims, undefined, hint);
    if (g.xLog || g.yLog || g.map || g.xBreaks?.length || g.yBreaks?.length) err(`${path}.step`, 'repeat 的平移只能在线性坐标系里（对数轴、地图、断轴上同一步长在页面上不等长）');
    const shape = fi && compileShape(`${path}.of`, inner, fi, deps, strokeStyle(inner as Style));
    if (!shape || !count || !sx || !sy) return null;
    const p0: [number, number] = [g.xRange?.[0] ?? 0, g.yRange?.[0] ?? 0];
    const o0 = g.toPage(p0);
    return (v, an, out) => {
      const nRaw = count(v);
      const k = Math.round(nRaw);
      if (!(Math.abs(nRaw - k) < 1e-9) || k < 0 || k > 1000) throw new Error(`${path}.count：个数必须是 0 到 1000 的整数，现在是 ${nRaw}`);
      for (let i = 0; i < k; i++) {
        // page displacement of i steps, through the frame's own mapping (axis scale, direction, reversal)
        const dx = g.toPage([p0[0] + sx(v) * i, p0[1]])[0] - o0[0];
        const dy = g.toPage([p0[0], p0[1] + sy(v) * i])[1] - o0[1];
        const move = (p: readonly [number, number]): [number, number] => [p[0] + dx, p[1] + dy];
        const shift = `translate(${n(dx)} ${n(dy)})`;
        shape(v, an, {
          item: (it) => out.item(i === 0 ? it : { ...it, transform: it.transform ? `${shift} ${it.transform}` : shift }),
          textSize: (pt) => out.textSize(pt),
          anchor: (name, p) => {
            const q = move(p);
            if (i === 0) out.anchor(name, q);
            out.anchor(`${name}_${i}`, q);
          },
          extend: (pts, pad) => out.extend(pts.map(move), pad),
          box: (b) => out.box({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy }),
          text: (t) => out.text?.({ ...t, box: { x0: t.box.x0 + dx, y0: t.box.y0 + dy, x1: t.box.x1 + dx, y1: t.box.y1 + dy } }),
          path: (pts) => out.path(pts.map(move)),
        });
      }
    };
  };

  for (const [id, obj] of Object.entries(asset.objects ?? {})) {
    const path = `objects.${id}`;
    // ·group: one series of an object split with `by` (made in where.ts)
    if (!/^[\p{L}_][\p{L}\p{N}_]*(·.+)?$/u.test(id)) {
      err(path, `对象名 "${id}" 只能用字母、数字和下划线`);
      continue;
    }
    const dash = (obj as { dash?: unknown }).dash;
    if (typeof dash === 'string' && !/^\s*\d+(\.\d+)?([\s,]+\d+(\.\d+)?)*\s*$/.test(dash)) {
      err(`${path}.dash`, `虚线写 dash: true，或写线段和间隔的长度（mm），例如 dash: '1.4 0.9'；"${dash}" 画不出来`);
    }
    if (id === 'page') {
      err(path, '"page" 是保留名（代表整个画幅）');
      continue;
    }
    const o = obj as DiagramObject;
    // colours and marker names that do not exist would be painted black or as circles without a word
    for (const key of ['fill', 'stroke', 'color', 'edge'] as const) {
      const v = (o as Record<string, unknown>)[key];
      if (typeof v === 'string' && !isColour(v)) err(`${path}.${key}`, `"${v}" 不是颜色：写调色板里的名字（${Object.keys(PALETTE).join('、')}）、CSS 颜色名或 #rrggbb`);
    }
    for (const key of ['colors', 'fills'] as const) {
      const m = (o as Record<string, unknown>)[key];
      if (m && typeof m === 'object') for (const [g, v] of Object.entries(m)) if (typeof v === 'string' && !isColour(v)) err(`${path}.${key}.${g}`, `"${v}" 不是颜色：写调色板里的名字（${Object.keys(PALETTE).join('、')}）、CSS 颜色名或 #rrggbb`);
    }
    {
      const mk = (o as { marker?: unknown }).marker;
      if (o.type === 'events') {
        if (mk !== undefined && !(typeof mk === 'string' && ['triangle', 'arrow', 'tick'].includes(mk))) err(`${path}.marker`, `events 的标记写 'triangle'、'arrow' 或 'tick'，不能写 ${JSON.stringify(mk)}`);
      } else if (mk !== undefined && !(typeof mk === 'string' && (MARKERS as readonly string[]).includes(mk))) err(`${path}.marker`, `没有 ${JSON.stringify(mk)} 这种标记，可用的有：${MARKERS.join('、')}`);
    }
    const f = frameOf(path, o.frame);
    onMap = !!f?.map;
    if (!f) continue;
    const deps: string[] = [];
    under = undefined;
    const before = errors.length;
    const reads = new Set<string>();
    collect = reads;
    let draw: Draw | null = null;
    // a gradient in fill or stroke (schematic objects only): drawn with a stand-in colour, then painted
    const grad = gradientOf(path, o, f, deps);
    const oc = grad ? ({ ...o, [grad.key]: GRADIENT_STANDIN } as DiagramObject) : o;
    if (oc.type === 'repeat') draw = compileRepeat(path, oc, f, deps);
    // bars, box plots, nodes and icons use `width` for their size: their line width is `lineWidth`
    else {
      // horizontal bars, box plots and summaries: drawn in the frame with x and y swapped (positions on y,
      // values on x), so every range, break and clipping rule applies to the right axis
      const horizontal = (oc as { horizontal?: unknown }).horizontal;
      if (horizontal !== undefined && horizontal !== false) {
        if (horizontal !== true) err(`${path}.horizontal`, 'horizontal 写 true（横向）');
        else if (!['bars', 'boxplot', 'summary', 'histogram'].includes(oc.type)) err(`${path}.horizontal`, '只有 bars、boxplot、summary、histogram 可以横向画');
        else if (!f.box) err(`${path}.horizontal`, '横向只用于数据坐标系（plot frame）');
      }
      const g = horizontal === true && f.box && ['bars', 'boxplot', 'summary', 'histogram'].includes(oc.type) ? swapFrame(f) : f;
      try {
        draw = compileShape(path, oc as Shape, g, deps, strokeStyle((SIZED.has(oc.type) ? { ...oc, width: (oc as { lineWidth?: number }).lineWidth } : oc) as Style));
      } catch (e) {
        // something this frame cannot give (a length on a map, …): the object's error, not a crash of the check
        err(path, e instanceof Error ? e.message : String(e));
      }
    }
    if (draw && grad) draw = paintGradient(id, draw, grad);
    collect = null;
    if (o.drag !== undefined) {
      const q = model.quantities.get(o.drag);
      if (!q || q.kind !== 'param') err(`${path}.drag`, `拖动提示 ${JSON.stringify(o.drag)} 不是参数`);
      else if (q.fixed) err(`${path}.drag`, `${o.drag} 是固定参数，不能拖动`);
    }
    if (draw && errors.length === before) objects.push({ id, deps, aux: !!o.aux, draw, reads: [...reads], ...(under ? { under } : {}) });
  }

  // anchor references: only to objects that exist, drawn before; no cycles
  const ids = new Set(Object.keys(asset.objects ?? {}));
  for (const o of objects) for (const d of o.deps) if (!ids.has(d)) err(`objects.${o.id}`, `引用了不存在的对象 ${d}`);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const ordered: CompiledObject[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (o: CompiledObject, stack: string[]) => {
    if (state.get(o.id) === 2) return;
    if (state.get(o.id) === 1) {
      err(`objects.${o.id}`, `锚点循环引用：${[...stack.slice(stack.indexOf(o.id)), o.id].join(' → ')}`);
      return;
    }
    state.set(o.id, 1);
    for (const d of o.deps) {
      const dep = byId.get(d);
      if (dep) visit(dep, [...stack, o.id]);
    }
    state.set(o.id, 2);
    ordered.push(o);
  };
  objects.forEach((o) => visit(o, []));

  const info: Record<string, ObjectInfo> = {};
  const paramsOf = (names: Iterable<string>) => {
    const out = new Set<string>();
    for (const r of names) for (const p of model.upstreamParams(r)) out.add(p);
    return out;
  };
  const timeIn = (names: string[]) => names.some((r) => r === 't' || !!model.quantities.get(r)?.usesTime);
  for (const o of ordered) {
    const params = paramsOf(o.reads);
    const uses = new Set<string>();
    let usesTime = timeIn(o.reads);
    for (const d of o.deps) {
      const di = info[d];
      if (!di) continue;
      uses.add(d);
      di.uses.forEach((u) => uses.add(u));
      di.params.forEach((p) => params.add(p));
      usesTime ||= di.usesTime;
    }
    const drag = (asset.objects[o.id] as { drag?: string }).drag;
    info[o.id] = { params: [...params], reads: o.reads, uses: [...uses], usesTime, ...(drag ? { drag } : {}) };
  }

  // ---- strobe figure ----------------------------------------------------------------------------
  let snapshotTimes: CompiledDiagram['snapshotTimes'];
  if (asset.snapshots !== undefined) {
    const sn = asset.snapshots;
    const list = Array.isArray(sn?.at) ? sn.at : [];
    if (list.length < 2 || list.length > 12) err('snapshots.at', '频闪图要写 2 到 12 个时刻');
    if (sn?.fade !== undefined && !(sn.fade > 0 && sn.fade <= 1)) err('snapshots.fade', '淡显程度要在 0 到 1 之间');
    const fs = list.map((e, i) => scalar(`snapshots.at[${i}]`, e, TIME));
    if (fs.every(Boolean) && list.length >= 2) snapshotTimes = (v) => fs.map((f) => f!(v));
  }

  // ---- checks -------------------------------------------------------------------------------
  const checks: CompiledDiagram['checks'] = [];
  const checkInfo: CheckInfo[] = [];
  const lookAt = (index: number, ids: string[], names: string[] = []) => {
    const objs = new Set<string>();
    for (const id of ids) {
      if (!info[id]) continue;
      objs.add(id);
      info[id].uses.forEach((u) => objs.add(u));
    }
    const params = paramsOf(names);
    let usesTime = timeIn(names);
    for (const id of objs) {
      info[id]?.params.forEach((p) => params.add(p));
      usesTime ||= !!info[id]?.usesTime;
    }
    checkInfo.push({ index, objects: [...objs], params: [...params], usesTime });
  };
  (asset.checks ?? []).forEach((c, index) => {
    const path = `checks[${index}]`;
    const result = (ok: boolean, message: string, margin?: number): CheckResult => ({ index, kind: c.kind, ok, message, ...(margin !== undefined ? { margin } : {}) });
    switch (c?.kind) {
      case 'holds': {
        const x = model.expression(path, c.expr);
        x.errors.forEach((m) => errors.push(m.message));
        if (!x.errors.length && x.type?.kind !== 'bool') err(path, 'holds 需要一个判断，例如 L0 - A > 1 cm');
        if (!x.errors.length && x.type?.kind === 'bool') {
          checks.push((v) => result(x.run(v) === true, c.message ?? c.expr));
          lookAt(index, [], x.reads);
        }
        break;
      }
      case 'attached': {
        const tol = c.tolerance === undefined ? () => 1e-3 : scalar(`${path}.tolerance`, c.tolerance, LENGTH);
        for (const ref of [c.a, c.b]) {
          const m = ANCHOR.exec(ref ?? '');
          if (!m) err(path, `"${ref}" 不是锚点`);
          else if (!ids.has(m[1])) err(path, `没有对象 ${m[1]}`);
        }
        if (tol) lookAt(index, [c.a, c.b].map((r) => ANCHOR.exec(r ?? '')?.[1] ?? ''));
        if (tol)
          checks.push((v, scene) => {
            const a = scene.anchors[c.a];
            const b = scene.anchors[c.b];
            if (!a || !b) return result(false, `${!a ? c.a : c.b} 不存在`);
            const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
            const limit = c.tolerance === undefined ? 1e-3 : tol(v) * 1000;
            return result(d <= limit, `${c.a} 与 ${c.b} 相连（相距 ${n(d)} mm）`, limit - d);
          });
        break;
      }
      case 'touch3d':
      case 'apart3d':
      case 'inside3d': {
        const s3 = scenes3d.get(c.scene);
        if (!s3) {
          err(path, `没有三维场景 ${c.scene}`);
          break;
        }
        const tol = c.kind === 'touch3d' && c.tolerance !== undefined ? scalar(`${path}.tolerance`, c.tolerance, LENGTH) : null;
        // apart3d `when`: only while the condition holds (an exploded state), not while the parts are assembled
        let when: ((v: Values) => boolean) | null = null;
        let whenReads: string[] = [];
        if (c.kind === 'apart3d' && c.when !== undefined) {
          const x = model.expression(`${path}.when`, c.when);
          x.errors.forEach((m) => errors.push(m.message));
          if (!x.errors.length && x.type?.kind !== 'bool') err(`${path}.when`, "when 是一个判断，例如 'k >= 0.9'");
          else if (!x.errors.length) {
            when = (v) => x.run(v) === true;
            whenReads = x.reads;
          }
        }
        lookAt(index, [c.scene], whenReads);
        checks.push((v, scene) => {
          if (when && !when(v)) return result(true, `${(c as { when?: string }).when} 不成立，未检查是否分开`);
          try {
            const r =
              c.kind === 'touch3d'
                ? s3.touch(v, scene.anchors, c.pairs, tol ? tol(v) : undefined)
                : c.kind === 'apart3d'
                  ? s3.apart(v, scene.anchors, c.parts)
                  : s3.inside(v, scene.anchors, scene.width, scene.height, c.parts);
            return result(r.ok, r.message, r.margin);
          } catch (e) {
            return result(false, e instanceof Error ? e.message : String(e));
          }
        });
        break;
      }
      case 'inside':
      case 'noOverlap': {
        if (!Array.isArray(c.objects) || !c.objects.length) err(path, '要列出对象');
        for (const id of c.objects ?? []) if (!ids.has(id)) err(path, `没有对象 ${id}`);
        lookAt(index, Array.isArray(c.objects) ? c.objects : []);
        checks.push((_v, scene) => {
          if (c.kind === 'inside') {
            let margin = Infinity;
            const outside = c.objects.filter((id) => {
              const b = scene.boxes[id];
              if (!b) return false;
              margin = Math.min(margin, b.x0, b.y0, scene.width - b.x1, scene.height - b.y1);
              return b.x0 < -1e-9 || b.y0 < -1e-9 || b.x1 > scene.width + 1e-9 || b.y1 > scene.height + 1e-9;
            });
            return result(!outside.length, c.message ?? (outside.length ? `${outside.join('、')} 超出画幅` : '都在画幅内'), Number.isFinite(margin) ? margin : undefined);
          }
          const hits: string[] = [];
          let margin = Infinity;
          for (let i = 0; i < c.objects.length; i++)
            for (let j = i + 1; j < c.objects.length; j++) {
              const a = scene.boxes[c.objects[i]];
              const b = scene.boxes[c.objects[j]];
              if (!a || !b) continue;
              // gap between the boxes along the axis where they are apart; negative when they overlap
              margin = Math.min(margin, Math.max(b.x0 - a.x1, a.x0 - b.x1, b.y0 - a.y1, a.y0 - b.y1));
              if (intersects(a, b)) hits.push(`${c.objects[i]} 与 ${c.objects[j]}`);
            }
          return result(!hits.length, c.message ?? (hits.length ? `${hits.join('、')} 重叠` : '互不重叠'), Number.isFinite(margin) ? margin : undefined);
        });
        break;
      }
      default:
        err(path, `不认识的检查 ${JSON.stringify((c as { kind?: string })?.kind)}`);
    }
  });

  // ---- automatic: text collisions (text crossed by lines, over other text, off the page) ---------
  // Static: it looks at the whole figure, so scans over time and parameters (which draw only what
  // the checks need) leave it out. Objects with `overlap: true` are exempt.
  {
    const exempt = new Set(Object.entries(asset.objects ?? {}).filter(([, o]) => (o as { overlap?: boolean }).overlap === true).map(([id]) => id));
    checks.push((_v, scene) => {
      if (scene.partial) return { index: -2, kind: 'textCollision', ok: true, message: '（只画了部分对象，未检查）' };
      const found = textCollisions(scene, exempt);
      return {
        index: -2,
        kind: 'textCollision',
        ok: !found.length,
        message: found.length
          ? `文字碰撞：${found.slice(0, 4).join('；')}${found.length > 4 ? `；另有 ${found.length - 4} 处` : ''}。移开文字，或给有意重叠的对象写 overlap: true`
          : '文字没有被线条穿过、互不重叠、都在画幅内',
      };
    });
    // insets drawn over the data of the plot area they sit in (an inset has no background),
    // and opaque shapes drawn after data marks, over them
    const hasInsets = Object.values(input.frames ?? {}).some((fr) => fr && 'inset' in fr);
    const hasShapes = Object.values(input.objects ?? {}).some((o) => o && ['rect', 'polyline', 'node', 'span', 'circle', 'ellipse', 'tokens', 'matrix', 'label'].includes((o as { type?: string }).type ?? ''));
    if (hasInsets || hasShapes)
      checks.push((_v, scene) => {
        if (scene.partial) return { index: -3, kind: 'insetCover', ok: true, message: '（只画了部分对象，未检查）' };
        return { index: -3, kind: 'insetCover', ...insetCoverMessage([...(hasInsets ? insetCovers(scene, input, asset, exempt) : []), ...shapeCovers(scene, input, exempt)]) };
      });
  }

  // ---- automatic: connections running along an outline (a connector down the edge of a box) -----------
  {
    const exempt = new Set(Object.entries(asset.objects ?? {}).filter(([, o]) => (o as { overlap?: boolean }).overlap === true).map(([id]) => id));
    const hasLinks = Object.values(input.objects ?? {}).some((o) => o && ['connector', 'line', 'polyline'].includes((o as { type?: string }).type ?? ''));
    if (hasLinks)
      checks.push((_v, scene) => {
        if (scene.partial) return { index: -4, kind: 'lineAlong', ok: true, message: '（只画了部分对象，未检查）' };
        const found = linesAlongOutlines(scene, input, exempt);
        return {
          index: -4,
          kind: 'lineAlong',
          ok: !found.length,
          message: found.length ? `连线贴着轮廓：${found.slice(0, 4).join('；')}${found.length > 4 ? `；另有 ${found.length - 4} 处` : ''}` : '连线都没有贴着其他对象的轮廓走',
        };
      });
    // arrows of hand-placed lines stopping just short of what they point at; at the figure's own values only
    // (not in the scans over ranges and time: an arrow growing towards its target is short of it on the way)
    if (Object.values(input.objects ?? {}).some((o) => o && ['line', 'polyline'].includes((o as { type?: string }).type ?? '') && (o as { arrow?: string }).arrow))
      checks.push((_v, scene) => {
        if (scene.partial) return { index: -5, kind: 'arrowHang', ok: true, message: '（只画了部分对象，未检查）' };
        const found = danglingArrows(scene, input, exempt);
        return {
          index: -5,
          kind: 'arrowHang',
          ok: !found.length,
          message: found.length ? `箭头悬空：${found.slice(0, 4).join('；')}${found.length > 4 ? `；另有 ${found.length - 4} 处` : ''}` : '箭头都接在对象上，或离开得足够远',
        };
      });
  }

  // ---- automatic: groups drawn over each other -------------------------------------------------
  if (Object.values(input.objects ?? {}).some((o) => o && (o as { type?: string }).type === 'group'))
    checks.push((_v, scene) => {
      if (scene.partial) return { index: -6, kind: 'groupOverlap', ok: true, message: '（只画了部分对象，未检查）' };
      // plot frames (with axes) are boxes a group must hold whole or stay off
      const plotBoxes = Object.fromEntries(
        [...frames.entries()].filter(([name, f]) => name !== 'page' && f.box && f.xRange && f.yRange && Object.values(input.objects ?? {}).some((o) => (o as { type?: string; frame?: string }).type === 'axes' && (o as { frame?: string }).frame === name)).map(([name, f]) => [name, f.box as Box]),
      );
      const found = groupOverlaps(scene, input, plotBoxes);
      return {
        index: -6,
        kind: 'groupOverlap',
        ok: !found.length,
        message: found.length ? `分组框重叠：${found.slice(0, 4).join('；')}：拉开，或让组整个套住它（写进 members）` : '分组框没有压住别的东西',
      };
    });

  // ---- automatic: accuracy of differential equations on the page ---------------------------
  // Every object drawn from an ODE solution is drawn again from a solution at a tenth of the
  // tolerance; the two must agree within ODE_PAGE_TOLERANCE on the page.
  const odeObjects = ordered
    .filter((o) => !o.aux && [o.id, ...(info[o.id]?.uses ?? [])].some((id) => odeDrawn.has(id) || ordered.find((x) => x.id === id)?.reads.some(fromOde)))
    .map((o) => o.id);
  if (odeObjects.length && !errors.length) {
    const index = -1;
    const fineCache = new Map<string, { key: number[]; anchors: [string, [number, number]][]; paths?: [number, number][][]; }>();
    lookAt(index, odeObjects);
    checkInfo[checkInfo.length - 1].usesTime = true;
    const params = [...model.quantities.values()].filter((q) => q.kind === 'param').map((q) => q.name);
    checks.push((v, scene) => {
      const result = (ok: boolean, message: string, margin?: number): CheckResult => ({ index, kind: 'odeAccuracy', ok, message, objects: odeObjects, ...(margin !== undefined ? { margin } : {}) });
      let fineValues: Values;
      try {
        fineValues = model.evaluate(v.t, Object.fromEntries(params.map((p) => [p, v[p]])), { fine: true });
      } catch (e) {
        return result(false, `微分方程精度自检：容差减为十分之一后无法求解（${e instanceof Error ? e.message : e}）`);
      }
      // redraw everything (attachments may pass through) with the finer solution
      const finePaths: Record<string, [number, number][][]> = {};
      const anchors: Anchors = {};
      livePaths = finePaths;
      try {
        for (const o of ordered) {
          const inf = info[o.id];
          const key = inf && !inf.usesTime ? inf.params.map((p) => fineValues[p]) : null;
          const hit = key && fineCache.get(o.id);
          if (key && hit && hit.key.length === key.length && hit.key.every((x, i) => Object.is(x, key[i]))) {
            for (const [k, pt] of hit.anchors) anchors[k] = pt;
            if (hit.paths) finePaths[o.id] = hit.paths;
            continue;
          }
          const anchorsSet: [string, [number, number]][] = [];
          const out: Out = {
            item: () => {},
            textSize: () => {},
            anchor: (name, pt) => {
              anchors[`${o.id}.${name}`] = pt;
              anchorsSet.push([`${o.id}.${name}`, pt]);
            },
            extend: () => {},
            box: () => {},
            path: (pts) => {
              if (pts.length > 1) (finePaths[o.id] ??= []).push(pts.map((pt) => [pt[0], pt[1]] as [number, number]));
            },
          };
          try {
            o.draw(fineValues, anchors, out);
            if (key) fineCache.set(o.id, { key, anchors: anchorsSet, paths: finePaths[o.id] });
          } catch {
            // reported by the normal drawing
          }
        }
      } finally {
        livePaths = scene.paths;
      }
      let worst = 0;
      let where = '';
      for (const id of odeObjects) {
        const a = scene.paths[id] ?? [];
        const b = finePaths[id] ?? [];
        if (a.length !== b.length) return result(false, `微分方程精度自检：容差减为十分之一后 ${id} 的形状不同（${a.length} 段对 ${b.length} 段）`, -1);
        for (let k = 0; k < a.length; k++) {
          const d = Math.max(polylineDistance(a[k], b[k]), polylineDistance(b[k], a[k]));
          if (d > worst) {
            worst = d;
            where = id;
          }
        }
        // anchors (e.g. the bob of a pendulum) as well as outlines
        for (const key of Object.keys(scene.anchors)) {
          if (!key.startsWith(`${id}.`) || !anchors[key]) continue;
          const d = Math.hypot(scene.anchors[key][0] - anchors[key][0], scene.anchors[key][1] - anchors[key][1]);
          if (d > worst) {
            worst = d;
            where = id;
          }
        }
      }
      const ok = worst <= ODE_PAGE_TOLERANCE;
      return result(
        ok,
        `微分方程精度自检：容差减为十分之一后，图上最大相差 ${worst < 1e-4 ? worst.toExponential(1) : n(worst)} mm${where && !ok ? `（${where}）` : ''}，${ok ? '不超过' : '超过'} ${ODE_PAGE_TOLERANCE} mm`,
        ODE_PAGE_TOLERANCE - worst,
      );
    });
  }

  // the credit line's characters must be loaded like any other text
  if (texts.some((t) => t.includes('{icons:credit}'))) texts.push(creditLine(usedIcons));
  return {
    asset,
    errors,
    model,
    objects: ordered,
    checks,
    texts,
    hasMath,
    info,
    checkInfo,
    snapshotTimes,
    icons: usedIcons,
    notes,
    bindPaths: (p) => {
      livePaths = p;
    },
    bindScene: (sc) => {
      liveScene = sc;
    },
  };
}

function pointToSegment([px, py]: readonly [number, number], [x0, y0, x1, y1]: readonly [number, number, number, number]) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const L = dx * dx + dy * dy;
  const t = L > 0 ? Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / L)) : 0;
  return Math.hypot(px - x0 - t * dx, py - y0 - t * dy);
}

/** Superscripts and subscripts: size relative to the text, and how far they are raised or lowered (× size). */
const SCRIPT_SCALE = 0.7;
const SUP_RISE = 0.36;
const SUB_DROP = 0.14;
const SUPERS: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '−', '⁼': '=', '⁽': '(', '⁾': ')',ⁿ: 'n',ⁱ: 'i' };
const SUBS: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '−', '₌': '=', '₍': '(', '₎': ')' };

/** Plain text cut into runs of ordinary, superscript and subscript characters (the latter as ordinary ones). */
export function scriptRuns(text: string): { script: 'base' | 'sup' | 'sub'; text: string }[] {
  const runs: { script: 'base' | 'sup' | 'sub'; text: string }[] = [];
  for (const ch of text) {
    const script = ch in SUPERS ? 'sup' : ch in SUBS ? 'sub' : 'base';
    const c = SUPERS[ch] ?? SUBS[ch] ?? ch;
    const last = runs[runs.length - 1];
    if (last && last.script === script) last.text += c;
    else runs.push({ script, text: c });
  }
  return runs;
}

/**
 * Inline style tags of plain text: <i>…</i> italic, <b>…</b> bold, <u>…</u> underlined, <color red>…</color> a
 * colour, <mark yellow>…</mark> on a coloured background.
 */
export const STYLE_TAG = /(<\/?[ibu]>|<color [^<>]+>|<\/color>|<mark [^<>]+>|<\/mark>)/;
const STYLE_TAGS = new RegExp(STYLE_TAG.source, 'g');
/** Text without its style tags. */
export const untagged = (t: string) => t.replace(STYLE_TAGS, '');

/**
 * Whether the style tags of a text pair up and nest ("<b>x <i>y</i></b>"); null when they do, else what is wrong.
 * `isColour` checks the colours of <color …>.
 */
export function styleTagProblem(text: string, isColourName: (c: string) => boolean): string | null {
  const open: string[] = [];
  for (const t of text.match(STYLE_TAGS) ?? []) {
    if (t.startsWith('</')) {
      const name = t.slice(2, -1);
      if (open.pop() !== name) return `${t} 前面没有对应的 <${name}>（<i>、<b>、<u>、<color 颜色>、<mark 颜色> 要成对并且一层套一层）`;
    } else {
      const name = t.startsWith('<color') ? 'color' : t.startsWith('<mark') ? 'mark' : t.slice(1, -1);
      if (name === 'color' || name === 'mark') {
        const c = t.slice(name.length + 2, -1).trim();
        if (!isColourName(c)) return `<${name} ${c}> 不是颜色（写调色板名，如 red、blue，或 #rrggbb）`;
      }
      if (open.includes(name)) return `<${name}> 里面又写了 <${name}>`;
      open.push(name);
    }
  }
  return open.length ? `<${open[open.length - 1]}> 没有写结束标记 </${open[open.length - 1]}>` : null;
}

/**
 * Lines of a text ('\n'), each carrying the style tags still open from the lines before it (closed again
 * at its end), so "<b>two\nlines</b>" is bold on both. Formulas ($…$) are left as they are.
 */
export function splitStyledLines(text: string): string[] {
  const open: string[] = [];
  return text.split('\n').map((line) => {
    const prefix = open.join('');
    // tags outside formulas
    for (const t of line.split(/(?<!\\)\$/).filter((_, i) => i % 2 === 0).join('').match(STYLE_TAGS) ?? []) {
      if (t.startsWith('</')) open.pop();
      else open.push(t);
    }
    const suffix = open.map((t) => (t.startsWith('<color') ? '</color>' : t.startsWith('<mark') ? '</mark>' : `</${t.slice(1)}`)).reverse().join('');
    return prefix + line + suffix;
  });
}

/** Plain text in styled runs: "<b>Ours</b> <i>E. coli</i>" → [{bold, "Ours"}, {" "}, {italic, "E. coli"}]. */
export function styleRuns(text: string): { italic: boolean; bold: boolean; underline?: boolean; color?: string; mark?: string; text: string }[] {
  let italic = false;
  let bold = false;
  let underline = false;
  const colors: string[] = [];
  const marks: string[] = [];
  const runs: { italic: boolean; bold: boolean; underline?: boolean; color?: string; mark?: string; text: string }[] = [];
  for (const part of text.split(STYLE_TAG)) {
    if (part === '<i>') italic = true;
    else if (part === '</i>') italic = false;
    else if (part === '<b>') bold = true;
    else if (part === '</b>') bold = false;
    else if (part === '<u>') underline = true;
    else if (part === '</u>') underline = false;
    else if (part.startsWith('<color ') && part.endsWith('>')) colors.push(part.slice(7, -1).trim());
    else if (part === '</color>') colors.pop();
    else if (part.startsWith('<mark ') && part.endsWith('>')) marks.push(part.slice(6, -1).trim());
    else if (part === '</mark>') marks.pop();
    else if (part)
      runs.push({ italic, bold, ...(underline ? { underline } : {}), ...(colors.length ? { color: colors[colors.length - 1] } : {}), ...(marks.length ? { mark: marks[marks.length - 1] } : {}), text: part });
  }
  return runs;
}

/** Plain text in upright and italic runs (other style tags dropped): "<i>E. coli</i> K-12" → [{italic, "E. coli"}, {upright, " K-12"}]. */
export function italicRuns(text: string): { italic: boolean; text: string }[] {
  return styleRuns(text).map((r) => ({ italic: r.italic, text: r.text }));
}

/** Text and formulas, alternating: "a $x$ b" → ["a ", "x", " b"]. A literal dollar is written \$. */
function splitMath(text: string): string[] {
  return text.split(/(?<!\\)\$/).map((s) => s.replace(/\\\$/g, '$'));
}

function formatTick(si: number, unit: string | undefined, format: string | undefined): string {
  // escape braces so the label is not read as a placeholder
  return formatTickRaw(si, unit, format).replace(/[{}]/g, (c) => c + c);
}

function formatTickRaw(si: number, unit: string | undefined, format: string | undefined) {
  // tick numbers carry no unit: the axis title names it
  const u = unit ? parseUnit(unit, { affine: true }) : { mul: 1, div: 1 };
  return formatValue(fromSI(si, u), '', format ?? '.3g');
}

export interface BuildOptions {
  /** Draw only these objects (the caller includes what they are attached to). Checks are then skipped. */
  only?: ReadonlySet<string>;
  /** Draw only what the checks look at, then run the checks. For scans and drag limits. */
  forChecks?: boolean;
}

/** Draws the diagram at time t (seconds), with parameter values overridden (in their own units). */
export function buildScene(c: CompiledDiagram, t = c.asset.at ?? 0, overrides: Record<string, number> = {}, options: BuildOptions = {}): Scene {
  const scene: Scene = {
    paths: {},
    width: c.asset.size?.width ?? 0,
    height: c.asset.size?.height ?? 0,
    items: [],
    anchors: {},
    boxes: {},
    checks: [],
    errors: [],
    textSizes: [],
    panelLabels: [],
    texts: [],
  };
  if (c.errors.length) return scene;
  if (options.only || options.forChecks) scene.partial = true;
  let values: Values;
  try {
    const si: Record<string, number> = {};
    for (const [k, v] of Object.entries(overrides)) {
      const q = c.model.quantities.get(k);
      if (q?.kind === 'param') si[k] = toSI(v, q.unit);
    }
    values = c.model.evaluate(t, si);
  } catch (e) {
    scene.errors.push(e instanceof Error ? e.message : String(e));
    return scene;
  }
  c.bindPaths(scene.paths);
  c.bindScene(scene);
  const only = options.forChecks ? (c.checkObjects ??= new Set(c.checkInfo.flatMap((i) => i.objects))) : options.only;
  const cache = (c.drawCache ??= new Map() as NonNullable<CompiledDiagram['drawCache']>);
  /** Where each object's items start (a group's moved beneath its members). */
  const startOf = new Map<string, number>();
  /** Moves the items an object just drew (from `first`) beneath the first item of its members, and the texts' draw order with them. */
  const sink = (o: CompiledObject, first: number, firstText: number) => {
    const starts = (o.under ?? []).map((m) => startOf.get(m)).filter((x): x is number => x !== undefined);
    const at = starts.length ? Math.min(...starts) : first;
    startOf.set(o.id, at);
    if (at >= first) return;
    const moved = scene.items.splice(first);
    scene.items.splice(at, 0, ...moved);
    const k = moved.length;
    scene.texts!.forEach((tx, i) => {
      if (i >= firstText) tx.order = tx.order! - (first - at);
      else if (tx.order! >= at) tx.order = tx.order! + k;
    });
    for (const [id, s0] of startOf) if (id !== o.id && s0 >= at) startOf.set(id, s0 + k);
  };
  for (const o of c.objects) {
    if (only && !only.has(o.id)) continue;
    // an object that does not change with time is drawn once per set of parameter values
    // (scans draw the same still curve hundreds of times otherwise)
    const inf = c.info[o.id];
    const key = inf && !inf.usesTime ? inf.params.map((p) => values[p]) : null;
    const hit = key && cache.get(o.id);
    if (key && hit && hit.key.length === key.length && hit.key.every((x, i) => Object.is(x, key[i]))) {
      const first0 = scene.items.length;
      const firstText0 = scene.texts!.length;
      scene.items.push(...hit.items);
      scene.textSizes.push(...hit.textSizes);
      scene.panelLabels!.push(...hit.panelLabels);
      // the cached texts' draw order counts from the object's own first item
      scene.texts!.push(...hit.texts.map((tx) => ({ ...tx, order: tx.order! + first0 })));
      sink(o, first0, firstText0);
      for (const [k, pt] of hit.anchors) scene.anchors[k] = pt;
      if (hit.paths) scene.paths[o.id] = hit.paths;
      if (hit.box) scene.boxes[o.id] = hit.box;
      continue;
    }
    const firstItem = scene.items.length;
    const firstSize = scene.textSizes.length;
    const firstLetter = scene.panelLabels!.length;
    const firstText = scene.texts!.length;
    const anchorsSet: [string, [number, number]][] = [];
    const boxPts: [number, number][] = [];
    let box: Box | null = null;
    const out: Out = {
      item: (i) => scene.items.push({ ...i, id: o.id, ...(o.aux ? { aux: true } : {}) }),
      textSize: (pt) => {
        if (!o.aux) scene.textSizes.push(Math.round(pt * 1000) / 1000);
      },
      panelLabel: (l) => {
        if (!o.aux) scene.panelLabels!.push({ ...l, size: Math.round(l.size * 1000) / 1000 });
      },
      text: (t) => {
        if (!o.aux) scene.texts!.push({ id: o.id, ...t, order: scene.items.length });
      },
      anchor: (name, p) => {
        scene.anchors[`${o.id}.${name}`] = p;
        anchorsSet.push([`${o.id}.${name}`, p]);
      },
      extend: (pts, pad = 0) => {
        for (const [x, y] of pts) boxPts.push([x - pad, y - pad], [x + pad, y + pad]);
      },
      box: (b) => {
        boxPts.push([b.x0, b.y0], [b.x1, b.y1]);
      },
      path: (pts) => {
        if (pts.length > 1) (scene.paths[o.id] ??= []).push(pts.map((p) => [p[0], p[1]] as [number, number]));
      },
    };
    try {
      o.draw(values, scene.anchors, out);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      scene.errors.push(msg.startsWith('objects.') ? msg : `objects.${o.id}：${msg}`);
      continue;
    }
    if (boxPts.length) {
      box = {
        x0: Math.min(...boxPts.map((p) => p[0])),
        y0: Math.min(...boxPts.map((p) => p[1])),
        x1: Math.max(...boxPts.map((p) => p[0])),
        y1: Math.max(...boxPts.map((p) => p[1])),
      };
      scene.boxes[o.id] = box;
    }
    if (key)
      cache.set(o.id, {
        key,
        items: scene.items.slice(firstItem),
        textSizes: scene.textSizes.slice(firstSize),
        panelLabels: scene.panelLabels!.slice(firstLetter),
        texts: scene.texts!.slice(firstText).map((tx) => ({ ...tx, order: tx.order! - firstItem })),
        anchors: anchorsSet,
        paths: scene.paths[o.id],
        box,
      });
    sink(o, firstItem, firstText);
  }
  // what failed first leads: an object that could not be drawn because another failed comes after it
  const followOn = (m: string) => /还没画出来|没有画出东西/.test(m);
  scene.errors = [...scene.errors.filter((m) => !followOn(m)), ...scene.errors.filter(followOn)];
  if (options.only && !options.forChecks) return scene;
  for (const check of c.checks) {
    try {
      scene.checks.push(check(values, scene));
    } catch (e) {
      scene.errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return scene;
}

/**
 * Points along a cubic Bézier, close enough that the chords stay within 0.005 mm of the curve: n chords with
 * n² ≥ max |B''| / (8 × 0.005), |B''| bounded by 6 × the largest second difference of the control points.
 */
function bezier(p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number]): [number, number][] {
  const dd = (a: [number, number], b: [number, number], c: [number, number]) => Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]);
  const m = 6 * Math.max(dd(p0, p1, p2), dd(p1, p2, p3));
  const k = Math.min(400, Math.max(8, Math.ceil(Math.sqrt(m / (8 * 0.005)))));
  return Array.from({ length: k + 1 }, (_, i) => {
    const t = i / k;
    const u = 1 - t;
    return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
  });
}

/** Points on an arc from angle a to b (radians, frame convention), at most 2° apart. */
function arcPoints(cx: number, cy: number, r: number, a: number, b: number, sy: number): [number, number][] {
  const k = Math.max(2, Math.ceil(Math.abs(b - a) / (Math.PI / 90)));
  return Array.from({ length: k + 1 }, (_, i) => {
    const t = a + ((b - a) * i) / k;
    return [cx + r * Math.cos(t), cy + sy * r * Math.sin(t)] as [number, number];
  });
}

/** The point at fraction u (0–1) of the total length of a set of polylines. */
export function pointAlong(pieces: [number, number][][], u: number): [number, number] {
  const segs: [readonly [number, number], readonly [number, number], number][] = [];
  let total = 0;
  for (const p of pieces)
    for (let i = 1; i < p.length; i++) {
      const L = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      segs.push([p[i - 1], p[i], L]);
      total += L;
    }
  if (!segs.length) return pieces[0]?.[0] ?? [0, 0];
  let left = u * total;
  for (const [a, b, L] of segs) {
    if (left <= L) {
      const f = L > 0 ? left / L : 0;
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    left -= L;
  }
  const last = segs[segs.length - 1][1];
  return [last[0], last[1]];
}

/**
 * The figure as exported: the scene at the static time, or, for a strobe figure,
 * the moments overlaid. Moving objects appear once per moment (earlier ones
 * fainter, ids marked id@k); still ones once. Checks hold for every moment:
 * a check is reported failing if it fails at any of them.
 */
export function buildFigure(c: CompiledDiagram, overrides: Record<string, number> = {}): Scene {
  const at = c.asset.at ?? 0;
  if (!c.snapshotTimes || c.errors.length) return buildScene(c, at, overrides);
  let times: number[];
  try {
    const si: Record<string, number> = {};
    for (const [k, v] of Object.entries(overrides)) {
      const q = c.model.quantities.get(k);
      if (q?.kind === 'param') si[k] = toSI(v, q.unit);
    }
    times = c.snapshotTimes(c.model.evaluate(at, si));
  } catch (e) {
    const scene = buildScene(c, at, overrides);
    scene.errors.push(e instanceof Error ? e.message : String(e));
    return scene;
  }
  const scenes = times.map((t) => buildScene(c, t, overrides));
  const last = scenes[scenes.length - 1];
  const fade = c.asset.snapshots?.fade ?? 0.3;
  const out: Scene = { ...last, items: [], errors: [...new Set(scenes.flatMap((s) => s.errors))], textSizes: [...new Set(scenes.flatMap((s) => s.textSizes))] };
  const moving = (id: string) => !!c.info[id]?.usesTime;
  scenes.forEach((s, k) => {
    const opacity = scenes.length === 1 ? 1 : fade + ((1 - fade) * k) / (scenes.length - 1);
    for (const item of s.items) {
      if (!moving(item.id)) {
        if (k === scenes.length - 1) out.items.push(item);
        continue;
      }
      out.items.push(k === scenes.length - 1 ? item : { ...item, id: `${item.id}@${k}`, opacity: (item.opacity ?? 1) * opacity });
    }
  });
  // still objects first (in drawing order), then the moments from earliest to latest
  out.items.sort((a, b) => Number(a.id.includes('@') || moving(a.id)) - Number(b.id.includes('@') || moving(b.id)));
  out.checks = last.checks.map((r) => scenes.map((s) => s.checks.find((x) => x.index === r.index)!).find((x) => x && !x.ok) ?? r);
  return out;
}

/** A colour darkened towards black by `k` (0–1); a colour that is not #rrggbb is kept. */
export function shadeHex(c: string | undefined, k: number): string | undefined {
  const m = c ? /^#([0-9a-f]{6})$/i.exec(c) : null;
  if (!m) return c;
  const v = [0, 2, 4].map((i) => Math.round(parseInt(m[1].slice(i, i + 2), 16) * (1 - k)));
  return `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The faces behind a box seen as a block `depth` mm deep, receding up and to the right at 45° (as feature maps
 * and tensors are drawn): its top and its right side, as SVG paths (page mm, y down).
 */
export function blockFaces(x0: number, y0: number, w: number, h: number, depth: number): { top: string; side: string; reach: [number, number] } {
  const dx = depth * Math.SQRT1_2;
  const dy = -depth * Math.SQRT1_2;
  const P = (x: number, y: number) => `${Math.round(x * 1e4) / 1e4} ${Math.round(y * 1e4) / 1e4}`;
  return {
    top: `M${P(x0, y0)}L${P(x0 + dx, y0 + dy)}L${P(x0 + w + dx, y0 + dy)}L${P(x0 + w, y0)}Z`,
    side: `M${P(x0 + w, y0)}L${P(x0 + w + dx, y0 + dy)}L${P(x0 + w + dx, y0 + h + dy)}L${P(x0 + w, y0 + h)}Z`,
    reach: [x0 + w + dx, y0 + dy],
  };
}

/** A rounded rectangle's path (radius clamped to half the shorter side). */
export function roundRectPath(x0: number, y0: number, x1: number, y1: number, r0: number): string {
  const q = (v: number) => String(Math.round(v * 1e4) / 1e4);
  const r = Math.max(0, Math.min(r0, (x1 - x0) / 2, (y1 - y0) / 2));
  if (r === 0) return `M${q(x0)} ${q(y0)}H${q(x1)}V${q(y1)}H${q(x0)}Z`;
  return `M${q(x0 + r)} ${q(y0)}H${q(x1 - r)}A${q(r)} ${q(r)} 0 0 1 ${q(x1)} ${q(y0 + r)}V${q(y1 - r)}A${q(r)} ${q(r)} 0 0 1 ${q(x1 - r)} ${q(y1)}H${q(x0 + r)}A${q(r)} ${q(r)} 0 0 1 ${q(x0)} ${q(y1 - r)}V${q(y0 + r)}A${q(r)} ${q(r)} 0 0 1 ${q(x0 + r)} ${q(y0)}Z`;
}

/** Where the ray from p along d leaves the polygon P (p inside): the nearest crossing with an edge ahead. */
export function rayExit(P: readonly (readonly [number, number])[], p: readonly [number, number], d: readonly [number, number]): [number, number] {
  let best = Infinity;
  for (let i = 0; i < P.length; i++) {
    const a = P[i];
    const b = P[(i + 1) % P.length];
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-15) continue;
    const t = ((a[0] - p[0]) * ey - (a[1] - p[1]) * ex) / den;
    const u = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
    if (t > 1e-12 && u >= -1e-12 && u <= 1 + 1e-12) best = Math.min(best, t);
  }
  return Number.isFinite(best) ? [p[0] + d[0] * best, p[1] + d[1] * best] : [p[0], p[1]];
}

/** The convex hull of points (Andrew's monotone chain), anticlockwise on the page as drawn (y down: clockwise). */
export function convexHull(points: readonly [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Atom colours (Jmol's CPK scheme, as most molecule figures use) and drawing radii relative to carbon
 * (covalent radii, Cordero et al. 2008, Dalton Trans. 2832: C sp3 0.76 Å = 1; Fe low spin).
 */
export const CPK: Record<string, { fill: string; r: number }> = {
  H: { fill: '#FFFFFF', r: 0.41 }, C: { fill: '#909090', r: 1.0 }, N: { fill: '#3050F8', r: 0.93 }, O: { fill: '#FF0D0D', r: 0.87 },
  F: { fill: '#90E050', r: 0.75 }, P: { fill: '#FF8000', r: 1.41 }, S: { fill: '#FFFF30', r: 1.38 }, Cl: { fill: '#1FF01F', r: 1.34 },
  Br: { fill: '#A62929', r: 1.58 }, I: { fill: '#940094', r: 1.83 }, Na: { fill: '#AB5CF2', r: 2.18 }, K: { fill: '#8F40D4', r: 2.67 },
  Mg: { fill: '#8AFF00', r: 1.86 }, Ca: { fill: '#3DFF00', r: 2.32 }, Fe: { fill: '#E06633', r: 1.74 }, Zn: { fill: '#7D80B0', r: 1.61 },
  Cu: { fill: '#C88033', r: 1.74 }, Si: { fill: '#F0C8A0', r: 1.46 }, B: { fill: '#FFB5B5', r: 1.11 },
};

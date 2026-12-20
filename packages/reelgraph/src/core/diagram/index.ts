/**
 * Parametric diagrams: helpers for video.tsx, and drawing.
 *
 *   const osc = diagram({ size: { width: 120, height: 60, unit: 'mm' }, params: {...}, objects: {...} });
 */
import { type BoxFrameSpec, type CellFrameSpec, type InsetFrameSpec, FIT_METHOD_TEXT, constantQuantity, dimsEqual, describeDims, parseUnit, toSI, param, type DerivedSpec, type FitSpec, type FrameSpec, type MapFrameSpec, type OdeSpec, type ParamSpec } from '../expr';
import { buildFigure, compileDiagram, italicRuns, mathOf, scriptRuns, type CompiledDiagram } from './build';
import { formulasOf, sansMath, sansMathNeeds } from './sansmath';
import { loadNaturalEarth, naturalEarthReady, parseNaturalEarthName } from './geo';
import { measureMargins, measureTitles, sameMargins, sameTitles } from './layout';
import { loadMath, mathReady, prepareFormulas } from './math';
import { browserFaceSources } from './fonts-browser';
import { loadText, setFaceSources, textReady, type TextFamily } from './text';
import type { AxisSpec, Check, DataTable, DiagramAsset, DiagramObject, Expr, IconSpec, ImageSpec, PictureChannel, Point, PointOn, Shape, Style, TextStyle } from './types';

const LENGTH_DIMS = parseUnit('m').dims;

export { param };
export { csv, DataError } from './data';
export { decodeImage, RasterError } from './raster';
import { decodeImage } from './raster';
export {
  compileDiagram,
  buildScene,
  buildFigure,
  pointAlong,
  PALETTE,
  PT,
  CURVE_TOLERANCE,
  ODE_PAGE_TOLERANCE,
  checkName,
  type Scene,
  type Item,
  type Box,
  type CheckResult,
  type CompiledDiagram,
  type ObjectInfo,
  type CheckInfo,
} from './build';
export { sampleCurve, maxDeviation } from './sample';
export { sceneToSvg } from './svg';
export { setFaceSources, FontError, type FaceSource } from './text';
export { TexError } from './math';
export type { DiagramAsset, DiagramObject, Shape, Expr, Point, PointOn, Style, TextStyle, AxisSpec, Check, DataTable, OdeSpec, FitSpec, IconSpec, ImageSpec, PictureChannel };

type Spec<T extends DiagramObject['type']> = Omit<Extract<DiagramObject, { type: T }>, 'type'>;
const make =
  <T extends DiagramObject['type']>(type: T) =>
  (spec: Spec<T>): Extract<DiagramObject, { type: T }> =>
    ({ type, ...spec }) as Extract<DiagramObject, { type: T }>;

export const line = make('line');
export const arrow = (spec: Spec<'line'>) => line({ arrow: 'end', ...spec });
export const polyline = make('polyline');
export const polygon = (spec: Spec<'polyline'>) => polyline({ closed: true, ...spec });
export const rect = make('rect');
export const circle = make('circle');
export const ellipse = make('ellipse');
export const sparkline = make('sparkline');
export const neurons = make('neurons');
export const expand = make('expand');
export const panel = make('panel');
export const key = make('key');
export const scatter = make('scatter');
export const graph = make('graph');
export const molecule = make('molecule');
export const hull = make('hull');
export const arc = make('arc');
export const spring = make('spring');
export const ground = make('ground');
export const guide = make('guide');
export const dimension = make('dimension');
export const vector = make('vector');
export const angleMark = make('angle');
export const label = make('label');
export const axes = make('axes');
export const legend = make('legend');
export const panelLabels = make('panelLabels');
export const band = make('band')
export const span = make('span')
export const table = make('table')
export const scene3d = make('scene3d')
export const geo = make('geo')
export const graticule = make('graticule')
/** A scale bar on a map: true length along the parallel through its left end. */
export const mapScale = make('mapScale');
export const brace = make('brace');
export const bars = make('bars');
export const histogram = make('histogram');
export const boxplot = make('boxplot')
export const summary = make('summary');
/** Brackets with P values (or stars) between groups, from tests run on the data. */
export const significance = make('significance');
export const heatmap = make('heatmap');
export const pie = make('pie');
export const pies = make('pies');
export const survival = make('survival');
export const letters = make('letters');
export const groupText = make('groupText');
export const colorbar = make('colorbar');
export const contour = make('contour');
export const plot = make('plot');
export const points = make('points');
export const dataLine = make('dataLine');
/** `count` copies of a shape, copy k moved by k × step: repeat({ of: circle({...}), count: 'n', step: ['d', 0] }). */
export const repeat = make('repeat');
export const picture = make('picture');
export const scaleBar = make('scaleBar');
export const zoom = make('zoom');
export const directLabels = make('directLabels');
export const callout = make('callout');
export const node = make('node');
export const connector = make('connector');
export const icon = make('icon');
export const events = make('events');
export const intervals = make('intervals');
/** A box around other objects, drawn beneath them: group({ members: ['enc', 'dec'], text: 'Model' }). */
export const group = make('group');
/** Boxes or icons in a row or column, evenly apart: arrange({ items: ['a', 'b', 'c'], at: ['10 mm', '20 mm'], gap: 6 }). */
export const arrange = make('arrange');
export const stages = make('stages');
export { look, LOOKS, type Look } from './looks';
/** A row (or column) of token boxes: tokens({ at: [...], items: ['[CLS]', 'The', 'cat'] }). */
export const tokens = make('tokens');
/** A grid of cells coloured by category (an attention mask): matrix({ at: [...], rows: ['1000', '1100', '1110'], colors: { 1: 'blue', 0: '#eeeeee' } }). */
export const matrix = make('matrix');

/** A raster image for `images`: image(pic, { pixelSize: '0.325 um', source: '…' }), pic from import pic from './x.tif?inline'. */
/**
 * A vector icon for `icons: { … }`: the SVG text (import it with `?raw`) and its licence. CC BY, MIT and BSD
 * icons need a credit: write `{icons:credit}` in the figure or put the line `reelgraph figure` prints in the legend.
 */
export function svgIcon(svg: string, options: Omit<IconSpec, 'type' | 'svg'>): IconSpec {
  return { type: 'icon', svg, ...options };
}

export function image(src: string, options: Omit<ImageSpec, 'type' | 'src'> = {}): ImageSpec {
  return { type: 'image', src, ...options };
}

/** Physical size of one pixel of an image (SI and the unit it was written in), or null (pixels). */
export function pixelSizeOf(img: ImageSpec): { x: number; y: number; unit: string } | null {
  if (img.pixelSize === undefined) return null;
  const [px, py] = Array.isArray(img.pixelSize) ? img.pixelSize : [img.pixelSize, img.pixelSize];
  const q = (e: Expr) => {
    const r = constantQuantity(e);
    if (!dimsEqual(r.dims, LENGTH_DIMS)) throw new Error(`pixelSize 应是长度，例如 '0.325 um'（这里是 ${describeDims(r.dims)}）`);
    if (!(r.value > 0)) throw new Error('pixelSize 应是正数');
    return r.value;
  };
  const unit = typeof px === 'string' ? (/[\p{L}µμÅ]+\s*$/u.exec(px.trim())?.[0] ?? 'm') : 'm';
  return { x: q(px), y: q(py), unit };
}

/**
 * A plot frame for showing an image (or a part of it) at `at` (mm, top left) and `width` (or `height`) mm,
 * the other side following the image's proportions, y running down the image. `region`: [x0, y0, x1, y1]
 * in the image's units (lengths with pixelSize, else pixels), default the whole image.
 */
export function imageFrame(img: ImageSpec, options: { at: readonly [number, number]; width?: number; height?: number; region?: readonly [Expr, Expr, Expr, Expr] }): BoxFrameSpec;
export function imageFrame(img: ImageSpec, options: { cell: string; region?: readonly [Expr, Expr, Expr, Expr] }): CellFrameSpec;
/** An image inside another plot frame: `inset.box` [left, top, width] (or with a height to fit within) as fractions of that frame's box. */
export function imageFrame(img: ImageSpec, options: { inset: InsetFrameSpec['inset']; region?: readonly [Expr, Expr, Expr, Expr] }): InsetFrameSpec;
export function imageFrame(
  img: ImageSpec,
  options:
    | { at: readonly [number, number]; width?: number; height?: number; region?: readonly [Expr, Expr, Expr, Expr] }
    | { cell: string; region?: readonly [Expr, Expr, Expr, Expr] }
    | { inset: InsetFrameSpec['inset']; region?: readonly [Expr, Expr, Expr, Expr] },
): BoxFrameSpec | CellFrameSpec | InsetFrameSpec {
  const d = decodeImage(img.src, img.page ?? 0);
  const ps = pixelSizeOf(img);
  const unit = ps?.unit ?? '';
  const per = ps ? toSI(1, parseUnit(unit)) : 1; // SI per written unit
  // the image in the written unit
  const W = ps ? (d.width * ps.x) / per : d.width;
  const H = ps ? (d.height * ps.y) / per : d.height;
  const val = (e: Expr) => {
    const r = constantQuantity(e);
    return ps ? r.value / per : r.value;
  };
  const [x0, y0, x1, y1] = options.region ? options.region.map(val) : [0, 0, W, H];
  if (!(x1 > x0 && y1 > y0)) throw new Error('imageFrame：region 应是 [x0, y0, x1, y1]，x1 > x0、y1 > y0');
  const q0 = (v: number) => (unit ? `${v} ${unit}` : v);
  // in a layout cell: as large as the cell allows, in the image's proportions
  if ('cell' in options) return { cell: options.cell, fit: 'contain', x: { range: [q0(x0), q0(x1)] }, y: { range: [q0(y0), q0(y1)], reverse: true } };
  if ('inset' in options) return { inset: options.inset, fit: 'contain', x: { range: [q0(x0), q0(x1)] }, y: { range: [q0(y0), q0(y1)], reverse: true } };
  let { width, height } = options;
  if (width === undefined && height === undefined) throw new Error('imageFrame：要给 width 或 height（mm）');
  if (width === undefined) width = (height! * (x1 - x0)) / (y1 - y0);
  else if (height === undefined) height = (width * (y1 - y0)) / (x1 - x0);
  else throw new Error('imageFrame：width 和 height 只给一个，另一个按图像比例算');
  const q = (v: number) => (unit ? `${v} ${unit}` : v);
  return { box: [options.at[0], options.at[1], width, height!], x: { range: [q(x0), q(x1)] }, y: { range: [q(y0), q(y1)], reverse: true } };
}

/** A point on the outline of another object, at fraction s (0–1) of its length: pointOn('track', 's'). */
export const pointOn = (on: string, s: Expr): PointOn => ({ on, s });

export function frame(spec: MapFrameSpec): MapFrameSpec;
export function frame(spec: FrameSpec): FrameSpec;
export function frame(spec: FrameSpec | MapFrameSpec): FrameSpec | MapFrameSpec {
  return spec;
}

/**
 * Boxes for a grid of plot frames, row by row: `panels({ box: [left, top, width, height], rows: 2,
 * cols: 2, gap: [8, 6] })` (mm). Panels in a column share their left and right edges exactly, panels in
 * a row their top and bottom, so shared axes line up. Use as frame({ box: P[0], … }).
 */
export function panels(spec: { box: readonly [number, number, number, number]; rows: number; cols: number; gap?: readonly [number, number] }): [number, number, number, number][] {
  const [l, t, w, h] = spec.box;
  const [gx, gy] = spec.gap ?? [0, 0];
  const { rows, cols } = spec;
  if (!(Number.isInteger(rows) && Number.isInteger(cols) && rows > 0 && cols > 0)) throw new Error('panels：rows 和 cols 应是正整数');
  const pw = (w - (cols - 1) * gx) / cols;
  const ph = (h - (rows - 1) * gy) / rows;
  if (!(pw > 0 && ph > 0)) throw new Error('panels：间距太大，面板没有宽度或高度了');
  const out: [number, number, number, number][] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([l + c * (pw + gx), t + r * (ph + gy), pw, ph]);
  return out;
}
/** A differential equation: ode({ init: { x: '1 cm', v: '0 m/s' }, rates: { x: 'v', v: '-k/m*x' }, to: '5 s' }). */
export const ode = (spec: OdeSpec): OdeSpec => spec;
/** A least-squares fit: fit({ data: 'run', x: 't', y: 'x', model: 'A*exp(-gamma*t)', params: { A: '1 cm', gamma: '1 1/s' } }). */
export const fit = (spec: FitSpec): FitSpec => spec;

export const holds = (expr: string, message?: string): Check => ({ kind: 'holds', expr, ...(message ? { message } : {}) });
export const attached = (a: string, b: string, tolerance?: Expr): Check => ({ kind: 'attached', a, b, ...(tolerance !== undefined ? { tolerance } : {}) });
export const inside = (objects: string[], message?: string): Check => ({ kind: 'inside', objects, ...(message ? { message } : {}) });
export const noOverlap = (objects: string[], message?: string): Check => ({ kind: 'noOverlap', objects, ...(message ? { message } : {}) });
/** 3-D scenes: these parts touch when assembled (within `tolerance`, default 0.01 mm). */
export const touch3d = (scene: string, pairs: [string, string][], tolerance?: Expr): Check => ({ kind: 'touch3d', scene, pairs, ...(tolerance !== undefined ? { tolerance } : {}) });
/** 3-D scenes: these parts (default all) do not overlap on the page. */
export const apart3d = (scene: string, parts?: string[], when?: string): Check => ({ kind: 'apart3d', scene, ...(parts ? { parts } : {}), ...(when ? { when } : {}) });
/** 3-D scenes: these parts (default all) lie on the page. */
export const inside3d = (scene: string, parts?: string[]): Check => ({ kind: 'inside3d', scene, ...(parts ? { parts } : {}) });

/** A diagram asset. Everything must be JSON: parameters, expressions as strings, objects. */
export function diagram(spec: Omit<DiagramAsset, 'type' | 'schema'> & { params?: Record<string, ParamSpec>; derived?: Record<string, DerivedSpec> }): DiagramAsset {
  return { type: 'diagram', schema: 1, ...spec };
}

/** Characters every diagram may print in numbers and units. */
const ALWAYS = '0123456789.,+-−−×·°%()[]/=:;²³⁻¹ abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZμΩÅ';

/** Loads the fonts and the formula engine a diagram needs. Resolves when buildScene can run. */
function needs(c: CompiledDiagram) {
  // texts a fit can write into a label ({fit:method})
  const fitText = c.asset.fits ? Object.values(FIT_METHOD_TEXT).flatMap((m) => Object.values(m)).join('') : '';
  // superscripts and subscripts are drawn as ordinary characters (scriptRuns)
  const runs = italicRuns(
    scriptRuns(ALWAYS + c.texts.join('') + fitText)
      .map((r) => r.text)
      .join(''),
  );
  // formulas set in the text font (style.math 'sans', the default): their upright and italic characters
  const sm = mathOf(c.asset.style) === 'sans' ? sansMathNeeds(c.texts) : { upright: '', italic: '' };
  const chars = runs.filter((r) => !r.italic).map((r) => r.text).join('') + sm.upright;
  // italic text (<i>…</i>) and the numbers and letters a placeholder inside it may print
  const italic = runs.some((r) => r.italic) || sm.italic ? ALWAYS + runs.filter((r) => r.italic).map((r) => r.text).join('') + sm.italic : '';
  const families = new Set<TextFamily>(['sans', c.asset.style?.family ?? 'sans']);
  for (const o of Object.values(c.asset.objects ?? {})) {
    const f = (o as TextStyle).family;
    if (f === 'mono' || f === 'serif' || f === 'carlito') families.add(f);
  }
  return { chars, italic, families: [...families] };
}

/** The Natural Earth scales the diagram's `geo` objects use. */
const naturalEarthScales = (c: CompiledDiagram | { asset: DiagramAsset }) =>
  [...new Set(Object.values(c.asset.objects ?? {}).flatMap((o) => (o && o.type === 'geo' ? [parseNaturalEarthName(o.source)?.scale] : [])).filter((x): x is '110m' | '50m' => !!x))];

export async function prepareDiagram(c: CompiledDiagram): Promise<void> {
  ensureFaceSources();
  // map outlines first: a geo object compiles only once its data is there
  const scales = naturalEarthScales(c.source ? { asset: c.source } : c).filter((sc) => !naturalEarthReady(sc));
  if (scales.length) {
    await Promise.all(scales.map((sc) => loadNaturalEarth(sc)));
    const again = compileDiagram(c.source ?? c.asset);
    for (const k of Object.keys(c)) delete (c as unknown as Record<string, unknown>)[k];
    Object.assign(c, again);
  }
  const { chars, italic, families } = needs(c);
  await Promise.all([...families.map((f) => loadText(f, chars)), ...families.map((f) => loadText(f, italic, true)), c.hasMath ? loadMath() : Promise.resolve()]);
  // formulas MathJax sets: typeset once here, so the glyph ranges it loads on demand are there when drawing
  if (c.hasMath) {
    const tex = mathOf(c.asset.style) === 'tex';
    await prepareFormulas(c.texts.flatMap((t) => formulasOf(t)).filter((f) => tex || !sansMath(f)));
  }
  settleLayout(c);
  settleArrangements(c);
}

/**
 * `arrange({ place: 'all' })`: the whole arrangement's `origin` point at `at`. Its first item hangs from an
 * invisible point at `at` by a shift; draw, measure how far the arrangement's box misses, shift by that, again
 * (the boxes do not depend on where they are, so one round settles it).
 */
function settleArrangements(c: CompiledDiagram) {
  if (c.errors.length || !c.source) return;
  settleGrids(c);
  const want = (o: unknown) => !!o && (o as { type?: string }).type === 'arrange' && (o as { place?: string }).place === 'all';
  if (!Object.values(c.source.objects ?? {}).some(want)) return;
  for (let round = 0; round < 3; round++) {
    const scene = buildFigure(c);
    if (scene.errors.length) return;
    const objects = { ...(c.source!.objects ?? {}) } as Record<string, Record<string, unknown>>;
    let moved = false;
    for (const [id, a] of Object.entries(objects)) {
      if (!want(a)) continue;
      const b = scene.boxes[id];
      const at = scene.anchors[`${id}·at.center`];
      if (!b || !at) continue;
      const o = String(a.origin ?? 'center');
      const x = /Left$|^left$/.test(o) ? b.x0 : /Right$|^right$/.test(o) ? b.x1 : (b.x0 + b.x1) / 2;
      const y = /^top/.test(o) ? b.y0 : /^bottom/.test(o) ? b.y1 : (b.y0 + b.y1) / 2;
      const [dx, dy] = [at[0] - x, at[1] - y];
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) continue;
      const [sx, sy] = (a.$shift as [number, number] | undefined) ?? [0, 0];
      objects[id] = { ...a, $shift: [Math.round((sx + dx) * 1e6) / 1e6, Math.round((sy + dy) * 1e6) / 1e6] };
      moved = true;
    }
    if (!moved) return;
    const next = compileDiagram({ ...c.source!, objects } as DiagramAsset, c.layout ? { margins: c.layout.margins, titles: c.layout.titles } : {});
    if (next.errors.length) return;
    if (next.layout) next.layout.done = true;
    for (const k of Object.keys(c)) delete (c as unknown as Record<string, unknown>)[k];
    Object.assign(c, next);
  }
}

/**
 * `arrange({ cols })`: a grid. Draw with the cells' current offsets, measure every item, size the columns and rows
 * from them and place each item's centre (or left side) in its cell; again until nothing moves (sizes do not depend
 * on where things are, so the second round only confirms the first).
 */
function settleGrids(c: CompiledDiagram) {
  const want = (o: unknown) => !!o && (o as { type?: string }).type === 'arrange' && (o as { cols?: number }).cols !== undefined;
  if (!Object.values(c.source?.objects ?? {}).some(want)) return;
  for (let round = 0; round < 3; round++) {
    const scene = buildFigure(c);
    if (scene.errors.length) return;
    const objects = { ...(c.source!.objects ?? {}) } as Record<string, Record<string, unknown>>;
    let moved = false;
    for (const [id, a] of Object.entries(objects)) {
      if (!want(a)) continue;
      const items = a.items as string[];
      const cols = a.cols as number;
      const boxes = items.map((k) => scene.boxes[k]);
      if (boxes.some((b) => !b)) continue;
      const rows = Math.ceil(items.length / cols);
      const gap = (a.gap as number | [number, number] | undefined) ?? 4;
      const [gx, gy] = Array.isArray(gap) ? gap : [gap, gap];
      const colW = Array.from({ length: cols }, (_, j) => Math.max(0, ...boxes.filter((_, k) => k % cols === j).map((b) => b!.x1 - b!.x0)));
      const rowH = Array.from({ length: rows }, (_, r) => Math.max(0, ...boxes.filter((_, k) => Math.floor(k / cols) === r).map((b) => b!.y1 - b!.y0)));
      const W = colW.reduce((s, w) => s + w, 0) + gx * (cols - 1);
      const H = rowH.reduce((s, h) => s + h, 0) + gy * (rows - 1);
      const o = String(a.origin ?? 'center');
      const fx = /Left$|^left$/.test(o) ? 0 : /Right$|^right$/.test(o) ? 1 : 0.5;
      const fy = /^top/.test(o) ? 0 : /^bottom/.test(o) ? 1 : 0.5;
      const left = a.align === 'left';
      const cells = items.map((_, k): [number, number] => {
        const j = k % cols;
        const r = Math.floor(k / cols);
        const x0 = -fx * W + colW.slice(0, j).reduce((s, w) => s + w + gx, 0);
        const y0 = -fy * H + rowH.slice(0, r).reduce((s, h) => s + h + gy, 0);
        // the item's own origin point (its centre, or its left side's middle) at the cell's
        return [Math.round((left ? x0 : x0 + colW[j] / 2) * 1e6) / 1e6, Math.round((y0 + rowH[r] / 2) * 1e6) / 1e6];
      });
      const old = a.$cells as [number, number][] | undefined;
      if (old && old.every((p, k) => Math.abs(p[0] - cells[k][0]) < 1e-6 && Math.abs(p[1] - cells[k][1]) < 1e-6)) continue;
      objects[id] = { ...a, $cells: cells };
      moved = true;
    }
    if (!moved) return;
    const next = compileDiagram({ ...c.source!, objects } as DiagramAsset, c.layout ? { margins: c.layout.margins, titles: c.layout.titles } : {});
    if (next.errors.length) return;
    if (next.layout) next.layout.done = true;
    for (const k of Object.keys(c)) delete (c as unknown as Record<string, unknown>)[k];
    Object.assign(c, next);
  }
}

/**
 * Grid layout: draw, measure what every cell draws outside its data area, place the cells again with
 * those margins, until nothing moves (tick labels do not depend on the box size,
 * so this settles in one or two rounds). The compiled diagram is replaced in place.
 */
function settleLayout(c: CompiledDiagram, verify = true) {
  if (!c.layout || c.layout.done || c.errors.length || !c.source) return;
  const source = c.source;
  for (let round = 0; round < 6; round++) {
    const scene = buildFigure(c);
    const margins = measureMargins(source, c.layout!.boxes, scene, c.asset.frames);
    // axis titles of a column (row) at one distance from their boxes, so they line up
    const titles = measureTitles(source, c.asset, scene.anchors);
    if (sameMargins(margins, c.layout!.margins) && sameTitles(titles, c.layout!.titles)) break;
    const next = compileDiagram(source, { margins, titles });
    if (next.errors.length) {
      // e.g. no room left: report it on this diagram (not the frames it could not place, which follow from it)
      const layout = next.errors.filter((e) => e.startsWith('layout'));
      c.errors.push(...(layout.length ? layout : next.errors));
      break;
    }
    for (const k of Object.keys(c)) delete (c as unknown as Record<string, unknown>)[k];
    Object.assign(c, next);
  }
  if (c.layout) c.layout.done = true;
  if (verify) verifyHeights(c);
}

/**
 * A note that suggests the page height at which an image or map fills its cell is worked out from the margins
 * measured at the current height. At another height the margins can change (graticule labels thinned differently,
 * tick numbers), so the suggestion is tried: the figure is laid out again at that height and, if a cell still has
 * room to spare, at the height that layout suggests, a few times. The note then gives a height that was checked.
 */
const FILL = /画幅高度改为 ([\d.]+) mm 正好填满/;
function verifyHeights(c: CompiledDiagram) {
  const notes = c.layout?.notes;
  if (!notes || !c.source || c.errors.length) return;
  const k = notes.findIndex((s) => FILL.test(s));
  if (k < 0) return;
  const tried: number[] = [];
  const first = FILL.exec(notes[k])![1];
  // every note suggesting the same height gets the same verdict (one row of panels gives one per panel)
  const mark = (text: string) => notes.forEach((s, i) => FILL.exec(s)?.[1] === first && (notes[i] = s.replace(FILL, text)));
  let H = Number(first);
  for (let round = 0; round < 5; round++) {
    tried.push(H);
    const t = compileDiagram({ ...c.source, size: { ...c.source.size, height: H } });
    if (t.errors.length) break;
    settleLayout(t, false);
    if (t.errors.length) break;
    const again = (t.layout?.notes ?? []).find((s) => FILL.test(s));
    if (!again) {
      mark(`画幅高度改为 ${H} mm 正好填满（已按这个高度重新排版核对）`);
      return;
    }
    const next = Number(FILL.exec(again)![1]);
    if (tried.includes(next)) break;
    H = next;
  }
  mark(`画幅高度改为约 ${tried[tried.length - 1]} mm 可以填满（标注的取舍随高度变化，试了 ${tried.join('、')} mm 都还有少量空余）`);
}

/** Whether a diagram can be drawn right away: its fonts (and the formula engine) are already loaded. */
export function isPrepared(c: CompiledDiagram): boolean {
  if (c.errors.length || (c.hasMath && !mathReady()) || (c.layout && !c.layout.done)) return false;
  // before the font files are known nothing looks missing: a first frame would be drawn without fonts and
  // show "no such character" (the editor's thumbnails, frame 0 of an export)
  ensureFaceSources();
  if (naturalEarthScales(c).some((sc) => !naturalEarthReady(sc))) return false;
  const { chars, italic, families } = needs(c);
  try {
    return families.every((f) => textReady(f, chars) && textReady(f, italic, true));
  } catch {
    return false;
  }
}

let sourcesSet = false;
/** In the browser, font files come from the page's @font-face rules. The server sets its own. */
export function ensureFaceSources() {
  if (sourcesSet) return;
  if (typeof document !== 'undefined') setFaceSources(browserFaceSources());
  sourcesSet = true;
}
export function markFaceSourcesSet() {
  sourcesSet = true;
}

export function isDiagram(asset: unknown): asset is DiagramAsset {
  return !!asset && typeof asset === 'object' && (asset as { type?: string }).type === 'diagram';
}
export type { CompiledDiagram as Compiled };
export { compileDiagram as compile };
export type { Style as DiagramStyle };
export { effectiveObject, expandFacets, facetEditPath, facetOrigins, writeObjectFields, type FacetSpec } from './facet';
export type { TableSpec } from './table';
export type { Scene3dSpec, PartSpec, HoleSpec, Line3dSpec, Point3 } from './three';
export type { GradientFill } from './gradient';
export { describeProjection, projectionEqualArea, readGeoJSON, readTopoJSON } from './geo';
export type { ProjectionSpec, FeatureKey } from './geo';
export { mapAspect } from '../expr';

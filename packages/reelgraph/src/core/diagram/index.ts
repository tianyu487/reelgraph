/**
 * Parametric diagrams: helpers for video.tsx, and drawing.
 *
 *   const osc = diagram({ size: { width: 120, height: 60, unit: 'mm' }, params: {...}, objects: {...} });
 */
import { FIT_METHOD_TEXT, param, type DerivedSpec, type FitSpec, type FrameSpec, type OdeSpec, type ParamSpec } from '../expr';
import { compileDiagram, type CompiledDiagram } from './build';
import { loadMath, mathReady } from './math';
import { browserFaceSources } from './fonts-browser';
import { loadText, setFaceSources, textReady } from './text';
import type { AxisSpec, Check, DataTable, DiagramAsset, DiagramObject, Expr, Point, PointOn, Shape, Style, TextStyle } from './types';

export { param };
export { csv, DataError } from './data';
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
export type { DiagramAsset, DiagramObject, Shape, Expr, Point, PointOn, Style, TextStyle, AxisSpec, Check, DataTable, OdeSpec, FitSpec };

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
export const band = make('band');
export const bars = make('bars');
export const histogram = make('histogram');
export const boxplot = make('boxplot');
export const heatmap = make('heatmap');
export const colorbar = make('colorbar');
export const contour = make('contour');
export const plot = make('plot');
export const points = make('points');
export const dataLine = make('dataLine');
/** `count` copies of a shape, copy k moved by k × step: repeat({ of: circle({...}), count: 'n', step: ['d', 0] }). */
export const repeat = make('repeat');

/** A point on the outline of another object, at fraction s (0–1) of its length: pointOn('track', 's'). */
export const pointOn = (on: string, s: Expr): PointOn => ({ on, s });

export const frame = (spec: FrameSpec): FrameSpec => spec;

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
  const chars = ALWAYS + c.texts.join('') + fitText;
  const families = new Set<'sans' | 'mono'>(['sans']);
  for (const o of Object.values(c.asset.objects ?? {})) if ((o as TextStyle).family === 'mono') families.add('mono');
  return { chars, families: [...families] };
}

export async function prepareDiagram(c: CompiledDiagram): Promise<void> {
  ensureFaceSources();
  const { chars, families } = needs(c);
  await Promise.all([...families.map((f) => loadText(f, chars)), c.hasMath ? loadMath() : Promise.resolve()]);
}

/** Whether a diagram can be drawn right away: its fonts (and the formula engine) are already loaded. */
export function isPrepared(c: CompiledDiagram): boolean {
  if (c.errors.length || (c.hasMath && !mathReady())) return false;
  const { chars, families } = needs(c);
  try {
    return families.every((f) => textReady(f, chars));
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

/**
 * A parametric diagram, as written in video.tsx. Plain JSON: parameters,
 * expressions, coordinate frames, objects, checks. Every number on the page
 * comes from a parameter, an expression or a literal with a unit.
 *
 * Values:
 * - `Expr` is a number or an expression string: '3 cm', 'L0 + x', '30 deg'.
 *   A bare number other than 0 is only accepted where no unit is needed.
 * - `Point` is [x, y] in the object's frame, or an anchor of an object drawn
 *   earlier: 'block.left'.
 */
import type { DerivedSpec, FitSpec, FrameSpec, OdeSpec, ParamSpec } from '../expr';

export type Expr = number | string;
/** A point on the outline of another object, at fraction `s` (0–1) of its length. */
export interface PointOn {
  on: string;
  s: Expr;
}
export type Point = readonly [Expr, Expr] | string | PointOn;

export interface Style {
  /** CSS colour or a palette name: black, blue, orange, green, red, purple, sky, yellow, gray. */
  stroke?: string;
  fill?: string;
  /** Line width in pt. */
  width?: number;
  dash?: boolean | string;
  opacity?: number;
}

interface Base extends Style {
  /** Coordinate frame name. Without one, coordinates are on the page (mm, y down). */
  frame?: string;
  /** Shown in the editor only, never exported: construction lines, reference grids. */
  aux?: boolean;
  label?: string;
  /** The parameter dragging this object changes in the editor (when it depends on several). */
  drag?: string;
}

export interface TextStyle {
  /** Font size in pt. */
  size?: number;
  weight?: number;
  family?: 'sans' | 'mono';
  color?: string;
  /** Which point of the text sits at `at`. */
  anchor?: 'start' | 'middle' | 'end';
  baseline?: 'top' | 'middle' | 'baseline' | 'bottom';
}

/** Everything that can be drawn once. */
export type Shape =
  | (Base & { type: 'line'; from: Point; to: Point; arrow?: 'start' | 'end' | 'both' })
  | (Base & { type: 'polyline'; points: Point[]; closed?: boolean })
  | (Base & { type: 'rect'; center: Point; size: readonly [Expr, Expr]; rotate?: Expr; radius?: Expr })
  | (Base & { type: 'circle'; center: Point; r: Expr })
  | (Base & { type: 'arc'; center: Point; r: Expr; from: Expr; to: Expr; arrow?: 'start' | 'end' | 'both' })
  | (Base & { type: 'spring'; from: Point; to: Point; coils?: number; diameter: Expr; lead?: Expr })
  | (Base & { type: 'ground'; from: Point; to: Point; side?: 'left' | 'right'; spacing?: Expr; depth?: Expr })
  | (Base & { type: 'guide'; x?: Expr; y?: Expr; extent?: readonly [Expr, Expr]; text?: string } & TextStyle)
  | (Base & { type: 'dimension'; from: Point; to: Point; offset?: Expr; text?: string } & TextStyle)
  | (Base & { type: 'vector'; from: Point; value: readonly [Expr, Expr]; scale: string; text?: string } & TextStyle)
  | (Base & { type: 'angle'; at: Point; from: Expr; to: Expr; r: Expr; text?: string } & TextStyle)
  | (Base & { type: 'label'; at: Point; text: string } & TextStyle)
  | (Base & { type: 'axes'; x?: AxisSpec; y?: AxisSpec; grid?: boolean } & TextStyle)
  /** A function of `var` (default x) over `range`; or, with `fit`, a fit's curve (default range: its data). */
  | (Base & { type: 'plot'; fn?: string; fit?: string; var?: string; range?: readonly [Expr, Expr] })
  | (Base & {
      type: 'points';
      data: string;
      x: string;
      y: string;
      marker?: 'circle' | 'square' | 'cross';
      /** Marker size in pt. */
      size?: number;
      /** Column of standard deviations of y: drawn as error bars (±1σ). */
      yerr?: string;
      /** Name of a fit: plots y − fit instead of y (residuals). */
      residual?: string;
    })
  | (Base & { type: 'dataLine'; data: string; x: string; y: string });

export type DiagramObject =
  | Shape
  /** `count` copies of `of`, copy k moved by k × `step` (in the frame's units). Anchors: name (first copy) and name_k. */
  | (Base & { type: 'repeat'; of: Shape; count: Expr; step: readonly [Expr, Expr] });

export interface AxisSpec {
  /** [from, to] in the frame's quantity, e.g. ['0 s', '2 s']. */
  range: readonly [Expr, Expr];
  /** Distance between ticks, e.g. '0.5 s'. */
  ticks?: Expr;
  /** Unit tick numbers are written in, e.g. 's'. */
  unit?: string;
  /** '.1f' etc. */
  format?: string;
  title?: string;
}

/** Data from a CSV file. Values as written, with the unit of each column. */
export interface DataTable {
  type: 'table';
  columns: Record<string, { unit: string; values: number[] }>;
  /** Where it came from, e.g. the file name. */
  source?: string;
}

export type Check =
  | { kind: 'holds'; expr: string; message?: string }
  | { kind: 'attached'; a: string; b: string; tolerance?: Expr }
  | { kind: 'inside'; objects: string[]; message?: string }
  | { kind: 'noOverlap'; objects: string[]; message?: string };

export interface DiagramAsset {
  type: 'diagram';
  schema: 1;
  label?: string;
  /** The page. mm for papers; px for screen-only diagrams. */
  size: { width: number; height: number; unit: 'mm' | 'px' };
  params?: Record<string, ParamSpec>;
  derived?: Record<string, DerivedSpec>;
  /** Differential equations; their states and event times become quantities. */
  odes?: Record<string, OdeSpec>;
  /** Least-squares fits to `data`; the fitted parameters become quantities. */
  fits?: Record<string, FitSpec>;
  frames?: Record<string, FrameSpec>;
  data?: Record<string, DataTable>;
  objects: Record<string, DiagramObject>;
  checks?: Check[];
  /** Defaults for every object. */
  style?: Style & { textSize?: number };
  /** Time shown in a static export, seconds. */
  at?: number;
  /**
   * Strobe figure: the static export overlays these moments (time expressions,
   * e.g. ['0 s', 'T/4', 'T/2']); earlier ones fainter, down to `fade` (default 0.3).
   * Objects that do not move are drawn once. Videos are not affected.
   */
  snapshots?: { at: Expr[]; fade?: number };
  /** Description for readers who cannot see the figure (SVG <desc>). */
  alt?: string;
  /** Journal page preset checked on export: 'nature-single', 'ieee-double', ... */
  preset?: string;
}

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
import type { WhereSpec } from './where';

/**
 * A colour map: a name (viridis, cividis, magma, plasma, inferno, coolwarm, gray, turbo, jet, hot; ColorBrewer
 * Greens, Blues, Reds, Oranges, Purples, Greys, YlOrRd, YlGnBu, BrBG, RdBu, PiYG, PuOr, PRGn, RdYlBu), the
 * same with '_r' (reversed), or { colors: [...] }: linear between the colours, evenly spaced (matplotlib's
 * LinearSegmentedColormap.from_list).
 */
export type ColormapSpec = string | { colors: readonly string[] };
import type { DerivedSpec, FitSpec, FrameSpec, IntegralSpec, MapFrameSpec, OdeSpec, ParamSpec, StatSpec } from '../expr';
import type { FacetSpec } from './facet';
import type { TableSpec } from './table';
import type { GradientFill } from './gradient';
import type { Scene3dSpec } from './three';
import type { FeatureKey } from './geo';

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
  /** Line width in pt (for bars, box plots, nodes and icons, whose `width` is their size: `lineWidth`). */
  width?: number;
  /** Line width in pt of objects whose `width` is a size (bars, boxplot, node, icon). */
  lineWidth?: number;
  dash?: boolean | string;
  opacity?: number;
}

/** Base with a gradient allowed in `fill` (shapes) or `stroke` (lines): see gradient.ts. */
type FillGradient = Omit<Base, 'fill'> & { fill?: string | GradientFill };
type StrokeGradient = Omit<Base, 'stroke'> & { stroke?: string | GradientFill };

/** Objects whose `width` is a size on an axis (the line width is `lineWidth`). */
type Sized = Omit<Base, 'width'>;

interface Base extends Style {
  /** Coordinate frame name. Without one, coordinates are on the page (mm, y down). */
  frame?: string;
  /** Shown in the editor only, never exported: construction lines, reference grids. */
  aux?: boolean;
  label?: string;
  /** The parameter dragging this object changes in the editor (when it depends on several). */
  drag?: string;
  /** Text and lines here may overlap others on purpose (a value written on a bar): the collision check skips it. */
  overlap?: boolean;
  /**
   * Objects that read a table: only the rows matching every condition. A text column: a name or a list
   * ({ group: 'ctrl' }); a numeric column: [lo, hi] inclusive, with units, null for no bound
   * ({ week: ['-104 week', '0 week'] }). Messages still give the rows' lines in the file.
   */
  where?: WhereSpec;
}

/**
 * One series per group of a text column (points, dataLine, band, bars): `by: 'group'`, `groups` the order
 * (default: as they appear; every group in the data must be listed), `colors` { group: colour } (default
 * blue, orange, green, red, …). A legend entry `{ of: 'obj' }` gives one line per group (text: the name),
 * or `{ of: 'obj', group: 'ctrl', text }` one of them.
 */
interface ByGroup {
  by?: string;
  groups?: string[];
  colors?: Record<string, string>;
  /** Points with `by`: each group's marker ({ ctrl: 'circle', drug: 'triangle' }; every group). */
  markers?: Record<string, string>;
}

export interface TextStyle {
  /** Font size in pt. */
  size?: number;
  weight?: number;
  family?: 'sans' | 'mono' | 'serif' | 'carlito' | 'sourcesans';
  color?: string;
  /** Which point of the text sits at `at`. */
  anchor?: 'start' | 'middle' | 'end';
  baseline?: 'top' | 'middle' | 'baseline' | 'bottom';
}

/** Everything that can be drawn once. */
export type Shape =
  /**
   * A brace or square bracket beside a stretch from `from` to `to` (both points in its frame; the stretch must
   * be vertical or horizontal on the page), with `text` outside it: 'dorsal' / 'ventral' beside rows of an image,
   * a group of panels. `side`: where the brace and text go ('left' | 'right' for a vertical stretch, 'above' |
   * 'below' for a horizontal one). Text beside a vertical brace is turned to run along it (reading upwards on
   * the left, downwards on the right). `depth` mm (default 1.6), `gap` mm between brace and text (default 0.8).
   */
  | (Base & {
      type: 'brace';
      from: Point;
      to: Point;
      text?: string;
      side: 'left' | 'right' | 'above' | 'below';
      shape?: 'brace' | 'bracket';
      depth?: number;
      gap?: number;
      /** A left or right brace's text written level beside its tip instead of turned along it. */
      upright?: boolean;
    } & TextStyle)
  /**
   * A straight line. In a plot frame both ends must lie inside the box (an end outside is an error, not cut
   * off quietly); `clip: true` cuts the line to the box instead (a reference line across the panel).
   */
  | (StrokeGradient & { type: 'line'; from: Point; to: Point; arrow?: 'start' | 'end' | 'both'; clip?: boolean })
  | (Omit<Base, 'fill' | 'stroke'> & { fill?: string | GradientFill; stroke?: string | GradientFill; type: 'polyline'; points: Point[]; closed?: boolean; /** Arrow heads of an open polyline. */ arrow?: 'start' | 'end' | 'both' })
  | (FillGradient & { type: 'rect'; center: Point; size: readonly [Expr, Expr]; rotate?: Expr; radius?: Expr })
  | (FillGradient & { type: 'circle'; center: Point; r: Expr })
  | (StrokeGradient & { type: 'arc'; center: Point; r: Expr; from: Expr; to: Expr; arrow?: 'start' | 'end' | 'both' })
  /**
   * An ellipse: radii `rx` along x and `ry` along y in the frame's units (or in mm, page lengths), turned by
   * `rotate` degrees counter-clockwise. Anchors center, left, right, top, bottom (of the unturned axes).
   */
  | (FillGradient & { type: 'ellipse'; center: Point; rx: Expr; ry: Expr; rotate?: number })
  /**
   * Two lines from the corners of `from` (a box, an object, a frame) to the facing corners of `to` (the panel that
   * shows it enlarged): gray and dashed unless written; `fill` shades the band between, `outline: true` boxes `from`.
   */
  | (Base & { type: 'expand'; from: string; to: string; outline?: boolean })
  /**
   * A panel: a `width` × `height` mm background (`fill`, default a light gray; `radius` 1.5) with an optional `title`
   * on a bar (`headerFill`) or at its top (`titleAt` 'left' | 'center'), placed by `at` and `origin` (default
   * 'topLeft'). Anchors: its box, and the area for its contents below the title, `padding` mm in (default 2):
   * bodyTopLeft, bodyTop, bodyTopRight, bodyLeft, bodyCenter, bodyRight, bodyBottom. Write it before its contents.
   */
  | (Base & {
      type: 'panel';
      at: Point;
      width: number;
      height: number;
      /** The outline's width (pt), when `stroke` is given: `width` is the panel's. */
      lineWidth?: number;
      origin?: 'center' | 'left' | 'right' | 'top' | 'bottom' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
      title?: string;
      titleAt?: 'left' | 'center';
      headerFill?: string;
      radius?: number;
      padding?: number;
    } & TextStyle)
  /**
   * A key for a schematic: per entry a swatch ('box', 'round', 'circle', 'line', 'dash', 'arrow', or 'marker' with
   * `marker`) in `fill` / `stroke`, and its `text`; entries in a column (or `dir: 'row'`), `gap` mm apart, from `at`
   * (top left).
   */
  | (Base & {
      type: 'key';
      at: Point;
      /** `dash: true` (or '1.2 0.9') dashes the swatch's edge or line: a frozen module, a skip path. */
      entries: { swatch?: 'box' | 'round' | 'circle' | 'line' | 'dash' | 'arrow' | 'marker'; marker?: string; fill?: string; stroke?: string; dash?: boolean | string; text: string }[];
      dir?: 'column' | 'row';
      gap?: number;
      /** Entries in this many columns (filled top to bottom), `columnGap` mm apart (default 4). */
      columns?: number;
      columnGap?: number;
    } & TextStyle)
  /**
   * Markers at `points` of a frame (`marker`, `size` mm, `fill`): an illustrative cloud — clusters, an embedding — not
   * data, which goes in a plot frame with `points` from a table. Anchors: its box and `p{k}` for each point.
   */
  | (Base & { type: 'scatter'; points: Point[]; marker?: string; size?: number })
  /**
   * A graph: `nodes` { name: [x, y] } drawn as circles of radius `r` mm (default 1.4, `fill`, names written in them
   * unless `labels: false`), `edges` [[a, b], …] cut at the circles (`directed: true` for arrows; `edgeColor`,
   * `edgeWidth`). Anchors: each node by name, and the box.
   */
  | (Base & {
      type: 'graph';
      nodes: Record<string, Point>;
      edges?: [string, string][];
      r?: number;
      directed?: boolean;
      labels?: boolean;
      edgeColor?: string;
      edgeWidth?: number;
    } & TextStyle)
  /**
   * A ball-and-stick molecule: `atoms` { name: { at, el } } in Jmol's CPK colours, sized by covalent radius (`r`
   * mm for carbon, default 1.2; drawn with the square root of the ratio), `bonds` [[a, b, order]] (1–3: parallel
   * lines). `labels: true` writes the element symbols. A schematic, not a computed geometry.
   */
  | (Base & {
      type: 'molecule';
      atoms: Record<string, { at: Point; el?: string }>;
      bonds?: [string, string, number?][];
      r?: number;
      labels?: boolean;
      edgeWidth?: number;
    } & TextStyle)
  /**
   * A rounded outline round objects (`of`) and/or `points`: their convex hull grown by `padding` mm (default 1.5),
   * gray dashed unless `stroke`/`fill` is written; drawn beneath the objects it holds.
   */
  | (Base & { type: 'hull'; of?: string[]; points?: Point[]; padding?: number })
  /**
   * A small illustrative shape in a `size` [w, h] mm box (a signal, a loss curve, a distribution): `fn` of x
   * from 0 to 1 (dimensionless, e.g. 'exp(-3 * x) * sin(14 * x)'; `count` bars for 'bars', default 8) or
   * `values` (heights, schematic), drawn as a 'line' (scaled to the box), 'area' or 'bars' (from zero; `fills`
   * by bar). No axes and no numbers: it is a picture, not data — real data goes in a plot frame.
   * `at` with `origin` (default 'center'); box anchors.
   */
  | (Base & {
      type: 'sparkline';
      /** Where it is (left out when an `arrange` places it). */
      at?: Point;
      size: readonly [number, number];
      fn?: string;
      values?: number[];
      count?: number;
      kind?: 'line' | 'bars' | 'area';
      fills?: string[];
      origin?: 'center' | 'left' | 'right' | 'top' | 'bottom' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
    })
  /**
   * A fully connected network: columns of `sizes[i]` units (circles of radius `r` mm, default 0.9), `step` mm
   * apart in a column (default 3), columns `gap` mm apart (default 8), every unit joined to every unit of the
   * next column (`edges: 'none'` for none; `edgeColor`, `edgeWidth`). `at` is the middle of the first column;
   * `fills` per column. Anchors: unit j of column i `l{i}n{j}`, `top{i}`, `bottom{i}`, and the box's.
   */
  | (Base & {
      type: 'neurons';
      at: Point;
      sizes: number[];
      gap?: number;
      step?: number;
      r?: number;
      edges?: 'all' | 'none';
      edgeColor?: string;
      edgeWidth?: number;
      fills?: string[];
    })
  | (Base & { type: 'spring'; from: Point; to: Point; coils?: number; diameter: Expr; lead?: Expr })
  | (Base & { type: 'ground'; from: Point; to: Point; side?: 'left' | 'right'; spacing?: Expr; depth?: Expr })
  | (Base & { type: 'guide'; x?: Expr; y?: Expr; extent?: readonly [Expr, Expr]; text?: string } & TextStyle)
  | (Base & { type: 'dimension'; from: Point; to: Point; offset?: Expr; text?: string } & TextStyle)
  /**
   * An arrow for a vector quantity, `scale` page length per unit. Its `text` goes beyond the tip (`textAt: 'tip'`,
   * default) or beside the middle of the arrow (`'left'` / `'right'` of its direction, 1.2 mm clear of the shaft).
   */
  | (StrokeGradient & { type: 'vector'; from: Point; value: readonly [Expr, Expr]; scale: string; text?: string; textAt?: 'tip' | 'left' | 'right' } & TextStyle)
  | (Base & { type: 'angle'; at: Point; from: Expr; to: Expr; r: Expr; text?: string } & TextStyle)
  /** Text at a point: several lines with '\n'; `rotate` turns it counter-clockwise (degrees) about `at`. By default `at` is the left end of the text (`anchor: 'start'`) at its vertical middle; write `anchor: 'middle'` to centre it. */
  | (Base & {
      type: 'label';
      /** Where it is (left out when an `arrange` places it). */
      at?: Point;
      text: string;
      rotate?: number;
      /** A colour drawn under the text, `padding` mm beyond it (default 0.5): text over a line or an arrow. */
      background?: string;
      padding?: number;
      /**
       * The widest the text may be (mm): it is broken into lines at spaces (`fit: 'wrap'`, the default; a formula is
       * never split) or set smaller (`fit: 'shrink'`, down to 5 pt). Text that cannot fit either way is an error.
       */
      maxWidth?: number;
      fit?: 'wrap' | 'shrink';
    } & TextStyle)
  /** Plot frames (`box`): axes on the box edges; `box` (default when both axes are given and neither is `hidden`) draws all four edges. */
  | (Base & { type: 'axes'; x?: AxisSpec; y?: AxisSpec; grid?: boolean; box?: boolean } & TextStyle)
  /**
   * A filled band between two boundaries: from data columns (`data`, `x`, `lo`, `hi`) or from
   * two expressions of `var` (`fn: [lower, upper]`, over `range`, default the x axis); or the confidence
   * band of a fit (`fit`, with `level`, e.g. 0.95, or `sigma`, e.g. 1 for ±1σ; over the fit's data by
   * default). Clipped to a plot frame's box.
   */
  | (Base & ByGroup & {
      type: 'band';
      data?: string;
      x?: string;
      lo?: string;
      hi?: string;
      /** With `data` and no `lo`: the area between `hi` and this level (default 0), e.g. the area under a spectrum. */
      base?: Expr;
      fn?: readonly [string, string];
      var?: string;
      range?: readonly [Expr, Expr];
      fit?: string;
      level?: number;
      sigma?: number;
    })
  /**
   * A shaded interval across a plot frame: `x: [from, to]` over the full height (a period, a treatment
   * window), `y: [from, to]` over the full width (a normal range), or both (a rectangle). Ends with units,
   * inside the axis ranges. Default fill light grey; put it first so the data are drawn over it.
   */
  /**
   * Outlines on a map frame (geo.ts): `source` 'natural-earth:countries' (also land, coastline, borders; ':50m'
   * for the finer scale; Natural Earth, public domain) or the name of a GeoJSON/TopoJSON in `geodata`. `select`
   * keeps some features (by `by`: 'iso_a3' default, 'iso_a2', 'name', …). A choropleth: `data`, `key` (a text
   * column of feature keys) and `value` (a column), coloured through `colormap` over `range`; a projection that is
   * not equal-area gets a warning (areas would mislead). `outline: true` draws the extent's edge.
   */
  | (Base & {
      type: 'geo';
      source: string;
      select?: string[];
      by?: FeatureKey;
      clip?: 'box' | 'extent';
      outline?: boolean;
      data?: string;
      key?: string;
      value?: string;
      range?: readonly [Expr, Expr];
      colormap?: ColormapSpec;
      /** Discrete colours: the range in this many equal bins (2–64), each the colour of its middle value. */
      steps?: number;
      /** Values below ('min') / above ('max') / beyond either end ('both') the range are allowed and take the end colour; the colour bar shows a triangle there. */
      extend?: 'min' | 'max' | 'both';
      acknowledge?: 'rainbow';
    })
  /** Meridians and parallels on a map frame every `step` degrees (or [lon, lat] steps). */
  | (Base & {
      type: 'graticule';
      step?: number | readonly [number, number];
      meridianLat?: readonly [number, number];
      /**
       * Degree labels where the lines leave the map: true (longitudes below, latitudes on the left) or
       * { lon: 'bottom' | 'top' | false, lat: 'left' | 'right' | false }. Every `labelEvery`-th line (default 1).
       */
      labels?: boolean | { lon?: 'bottom' | 'top' | false; lat?: 'left' | 'right' | false };
      labelEvery?: number | readonly [number, number];
      /** Label size, pt (default: the figure's text size). */
      size?: number;
      color?: string;
    })
  /**
   * A scale bar on a map frame: `length` (e.g. '500 km') drawn at the map's true scale along the parallel
   * through `at` ([lon, lat], the bar's left end), with its length written above. The check notes where
   * the scale changes across the map or differs north–south.
   */
  | (Base & { type: 'mapScale'; at: Point; length: Expr; text?: string; divisions?: number } & TextStyle)
  /** An exploded 3-D view: solids in one scene, drawn with correct hidden faces (three.ts). */
  | (Base & Scene3dSpec)
  /** A table of text templates (values from the model), journal-style rules: see table.ts. */
  | (Base & TableSpec & TextStyle)
  | (Base & { type: 'span'; x?: readonly [Expr, Expr]; y?: readonly [Expr, Expr] })
  /**
   * Bars from data: centred on x, `width` in x units, from `base` (default 0; the bottom of a log axis) to y.
   * `offset` moves them along x (series side by side; with `by`, `dodge: true` places the groups' bars next to
   * each other, each `width` wide), `stack` piles the bars of objects with the same name, in the order written,
   * `horizontal: true` lays them along the x axis (`x` stays the position column and `y` the length column).
   */
  | (Sized &
      ByGroup & {
        type: 'bars';
        data: string;
        x: string;
        y: string;
        width: Expr;
        base?: Expr;
        /** Error bar: one column (± that much), or [down, up] (two columns of lengths, for asymmetric errors). */
        yerr?: string | readonly [string, string];
        offset?: Expr;
        dodge?: boolean;
        /** Bars of objects with the same name pile up, in the order written: positive values upwards, negative ones downwards, each from 0. */
        stack?: string;
        /** Bars along x: `x` is then the position column and `y` the length (the frame's axes swapped for drawing). */
        horizontal?: boolean;
        /**
         * Each bar's value written beyond its end ('outside', default) or inside it near the end ('inside'; black or
         * white by contrast, an error if it does not fit), in `unit` (default the column's) with `format`.
         */
        labels?: { format?: string; unit?: string; size?: number; position?: 'outside' | 'inside' };
        /** Hatching over the fill: '/', '\\', '|', '-', 'x' (both diagonals) or '+'; lines `hatchSpacing` mm apart (default 1.2) in `hatchColor`. */
        hatch?: '/' | '\\' | '|' | '-' | 'x' | '+';
        hatchColor?: string;
        hatchSpacing?: number;
      })
  /**
   * A histogram of one column. The bins are given, never guessed: { from, to, width } in the column's
   * unit. Counts on y (or, with density, counts / (n · width)). Values outside the bins are an error.
   */
  | (Base & { type: 'histogram'; data: string; column: string; bins: { from: Expr; to: Expr; width: Expr }; density?: boolean; /** Bins along y, counts along x (the frame's axes swapped). */ horizontal?: boolean; hatch?: '/' | '\\' | '|' | '-' | 'x' | '+'; hatchColor?: string; hatchSpacing?: number })
  /**
   * A heat map: the colour of each cell is the value at its centre, from an expression of the two
   * variables (`fn`, `vars`, default ['x', 'y']) on `cells` [nx, ny], or from a regular grid in data
   * (`data`, `x`, `y`, `z`). `range` [lo, hi] (with units) maps to the colour table; values outside it are an error.
   */
  | (Base & {
      type: 'heatmap';
      fn?: string;
      vars?: readonly [string, string];
      cells?: readonly [number, number];
      data?: string;
      x?: string;
      y?: string;
      z?: string;
      range: readonly [Expr, Expr];
      colormap?: ColormapSpec;
      /** Discrete colours: the range in this many equal bins (2–64), each the colour of its middle value. */
      steps?: number;
      /** Values below ('min') / above ('max') / beyond either end ('both') the range are allowed and take the end colour; the colour bar shows a triangle there. */
      extend?: 'min' | 'max' | 'both';
      /** 'rainbow': jet is used knowingly (it is not perceptually uniform). */
      acknowledge?: 'rainbow';
      /**
       * Each cell's value written in it, centred: in `unit` (default the range's unit) with `format`
       * (default as many decimals as the range needs, at most 2), `size` pt; black or white, whichever
       * reads better on the cell. A number wider or taller than its cell is an error.
       */
      labels?: { format?: string; unit?: string; size?: number };
      /**
       * Cells with no value: from data, an (x, y) of the grid with no row; from `fn`, a value that is not a
       * finite number. Without `missing` such a cell is an error; with it, the cell is painted this colour
       * ('none' leaves it empty). The grid of a data heat map with missing cells needs `step` [dx, dy].
       */
      missing?: string;
      /** Data heat maps: the spacing of the grid [dx, dy] (with units); every row must lie on it. */
      step?: readonly [Expr, Expr];
    })
  /**
   * A pie chart centred at `at`, radius `r` mm: one slice per row of `data`, its angle in proportion to
   * `column` (no value below 0; their sum above 0), named by the text column `by` in the order of `groups`
   * (one row each), filled by `fills` (every group). Slices start at `start` (default 90 deg: 12 o'clock) and
   * run clockwise (or `direction: 'counterclockwise'`). `hole` (0–0.9 of r) makes a ring. `labels`
   * ({ show: 'percent' | 'value', format, size }) writes each share in its slice, black or white by contrast;
   * a label that does not fit in its slice is an error. Anchors: name.s1, s2… (the middle of each slice's arc).
   */
  | (Base & {
      type: 'pie';
      at: Point;
      r: number;
      data: string;
      column: string;
      by: string;
      groups: string[];
      fills: Record<string, string>;
      start?: Expr;
      direction?: 'clockwise' | 'counterclockwise';
      hole?: number;
      labels?: { show: 'percent' | 'value'; format?: string; size?: number };
    })
  /**
   * A small pie at each row's (x, y) in a plot or map frame: slices in proportion to the columns named in
   * `parts` (none below 0, row sum above 0), filled by `fills` (one per column). Radius `r` mm, or by area:
   * `sizeBy: { column, value, r }` gives a row whose column equals `value` radius `r` mm, and the area of
   * every pie in proportion to its column. `start` and `direction` as `pie`.
   */
  | (Base & {
      type: 'pies';
      data: string;
      x: string;
      y: string;
      parts: string[];
      fills: Record<string, string>;
      r?: number;
      sizeBy?: { column: string; value: Expr; r: number };
      start?: Expr;
      direction?: 'clockwise' | 'counterclockwise';
    })
  /**
   * Compact letter display: every pair of groups (`by`, `groups`, at x = 1, 2, … or `at`) is tested (`test`,
   * default 'welch'; 'student', 'mannwhitney'), P adjusted (`adjust`: required with 3 groups or more); groups
   * that share a letter do not differ at `alpha` (default 0.05) — Piepho's insert-and-absorb algorithm. Each
   * group's letters sit `gap` mm (default 1.5) above its highest value, or at `y`. `{name:method}` writes the test.
   */
  | (Base & {
      type: 'letters';
      data: string;
      column: string;
      by: string;
      groups: string[];
      at?: readonly Expr[];
      test?: 'welch' | 'student' | 'mannwhitney';
      adjust?: 'none' | 'bonferroni' | 'holm' | 'bh';
      alpha?: number;
      y?: Expr;
      gap?: number;
    } & TextStyle)
  /**
   * A line of text per group computed from its rows (`by`, `groups`, at x = 1, 2, … or `at`), at height `y`
   * (frame y): `text` with {n}, {mean}, {median}, {sd}, {min}, {max} (in the column's unit; `{mean:.1f}`
   * for a format), e.g. 'n = {n}'. Written centred on each group's position.
   */
  | (Base & {
      type: 'groupText';
      data: string;
      column: string;
      by: string;
      groups: string[];
      at?: readonly Expr[];
      y: Expr;
      text: string;
    } & TextStyle)
  /**
   * Kaplan–Meier survival curves: per group (`by`, `groups`, `colors`; or one curve) the product-limit estimate
   * from `time` and `event` (1 an event, 0 censored), a step line from S = 1 at t = 0 to the group's last time,
   * with a short vertical tick at each censored time (`censorMarks: false` leaves them out). S is a fraction:
   * a y axis in % shows it as percent. With two or more groups the log-rank test runs: `{name:p}`,
   * `{name:chi2}`, `{name:df}`, `{name:method}` (`method_zh`) write it in any text.
   */
  | (Base & {
      type: 'survival';
      data: string;
      time: string;
      event: string;
      by?: string;
      groups?: string[];
      colors?: Record<string, string>;
      censorMarks?: boolean;
    })
  /**
   * The colour scale of a heat map, as a bar in `box` [left, top, width, height] (page mm) with an axis.
   * Or, with `frame` (a plot frame) and no `box`: to the right of that frame's box, `gap` mm from it
   * (default 2), `barWidth` mm wide (default 3), as tall as the box; in a layout its cell makes room for it.
   */
  | (Base & {
      type: 'colorbar';
      of: string;
      box?: readonly [number, number, number, number];
      gap?: number;
      barWidth?: number;
      ticks?: Expr;
      /** Unit of the tick numbers; default the unit of the range (never bare SI numbers). */
      unit?: string;
      /** Tick numbers, e.g. '.1f' (default: as many decimals as the step needs). */
      format?: string;
      /** Several lines with '\n'. */
      title?: string;
    } & TextStyle)
  /** Lines where an expression of two variables equals each of `levels` (with units), within 0.01 mm. */
  /**
   * Or from a regular grid in data (`data`, `x`, `y`, `z`, as a data heat map): the level lines of the grid's
   * bilinear interpolation, within its cells' centres (a cell without a value leaves a gap).
   */
  | (Base & {
      type: 'contour';
      fn?: string;
      vars?: readonly [string, string];
      levels: readonly Expr[];
      grid?: readonly [number, number];
      data?: string;
      x?: string;
      y?: string;
      z?: string;
    })
  /** A key: one row per entry, the sample drawn in the style of the object it names. `at` is the top left. */
  | (Base & {
      type: 'legend';
      at: Point;
      /** `with`: a second object drawn in the same sample (a line through markers: { of: 'pts', with: 'line' }). */
      entries: { of: string; text?: string; group?: string; with?: string }[];
      /** A heading on the first row. */
      title?: string;
      /** Entries in this many columns (default 1); `direction: 'row'` puts them all in one row. */
      columns?: number;
      direction?: 'column' | 'row';
      /** 'columns' (default): down the first column first; 'rows': along the first row first. */
      order?: 'columns' | 'rows';
      /** mm between columns (default 3). */
      columnGap?: number;
      /** A box behind the key in this colour ('white' hides grid lines under it), `padding` mm round it (default 1), outlined in `border`. */
      background?: string;
      padding?: number;
      border?: string;
      /** Size (pt) of the point samples, when the data markers are too small to read in a key. */
      markerSize?: number;
    } & TextStyle)
  /**
   * Panel letters (a), (b), … for the plot frames whose axes are listed, in that order: aligned in
   * columns (left of the furthest tick numbers) and rows (above the highest). `format` e.g. '(a)', 'A'.
   */
  /**
   * Box plots of one column, one box per group of `by` (a text column) in the order of `groups`, at
   * x = 1, 2, … (or `at`). Quartiles by linear interpolation (Hyndman–Fan type 7, as numpy and R's
   * default); whiskers to the furthest data within 1.5 IQR (Tukey; `whisker` sets the factor, 'range' the
   * extremes) and the rest drawn as outliers.
   */
  | (Sized & {
      type: 'boxplot';
      data: string;
      column: string;
      by?: string;
      groups?: string[];
      at?: Expr | readonly Expr[];
      width: Expr;
      whisker?: number | 'range';
      /** Dashes of the whisker lines (e.g. '2 1', mm), the box and median staying solid. */
      whiskerDash?: string;
      size?: number;
      /**
       * Draw values beyond the whiskers as circles (default true). Write false when the same values are also
       * drawn as points (a box plot with every value shown), or each outlier appears twice.
       */
      outliers?: boolean;
      /** Outline colour of each group's box ({ ctrl: 'blue', … }; every group). */
      colors?: Record<string, string>;
      /** Fill of each group's box (every group); otherwise `fill` for all. */
      fills?: Record<string, string>;
      /** Along the x axis: `at` positions on y, values on x. */
      horizontal?: boolean;
    })
  /**
   * Summary marks per group over a strip plot (as boxplot: `data`, `column`, `by`, `groups` at x = 1, 2, … or
   * `at`): a horizontal line `width` wide at the centre and a whisker with caps. `stat`: 'mean-sd' (mean ± SD,
   * n − 1), 'mean-sem' (± SD/√n), 'mean-ci95' (± t₀.₉₇₅,ₙ₋₁·SD/√n) or 'median-iqr' (median, quartiles as numpy's
   * default). The caption should say which.
   */
  | (Sized & {
      type: 'summary';
      data: string;
      column: string;
      by?: string;
      groups?: string[];
      at?: Expr | readonly Expr[];
      width: Expr;
      stat: 'mean-sd' | 'mean-sem' | 'mean-ci95' | 'median-iqr';
      /** Colour of each group's marks ({ ctrl: 'black', … }; every group). */
      colors?: Record<string, string>;
      /** Draw each group's centre value as a bar (`width` wide, from 0) under its whisker: a bar chart of the rows. */
      bars?: boolean;
      /** Fill of each group's bar (every group); otherwise `fill`. */
      fills?: Record<string, string>;
      /** Along the x axis: `at` positions on y, values on x. */
      horizontal?: boolean;
    })
  /**
   * Significance brackets between groups (as boxplot: `data`, `column`, `by`, `groups` at x = 1, 2, … or
   * `at`). The tests run on the data (default Welch's t; `paired` names the column that pairs rows for
   * tests 'paired' and 'wilcoxon'), or the P values come from a table (`p`, with `method`); with several pairs `adjust` is required. `show`: 'p' (P = 0.003, P < 0.001) or 'stars'.
   * Brackets sit above what the objects listed before it in the same frame draw (or `above`), stacked.
   * Templates: {id:method} (English), {id:method_zh} (Chinese), {id:p1}, {id:stars1}, …
   */
  | (Base & {
      type: 'significance';
      data: string;
      column: string;
      by: string;
      groups: string[];
      at?: readonly Expr[];
      pairs: readonly (readonly [string, string])[];
      test?: 'welch' | 'student' | 'paired' | 'mannwhitney' | 'wilcoxon';
      /**
       * P values computed elsewhere (a mixed model, a post-hoc test in R): a table with the two group names
       * of each pair and its P value. Every pair drawn must have exactly one row, and every row must be drawn.
       * Requires `method` (the test and software, shown by {id:method}); `test`, `paired`, `alternative` do not apply.
       */
      p?: { data: string; a: string; b: string; p: string };
      method?: string;
      alternative?: 'two-sided' | 'less' | 'greater';
      adjust?: 'none' | 'bonferroni' | 'holm' | 'bh';
      show?: 'p' | 'stars';
      /** 90: each label turned to read upwards above its bracket (long P values over narrow groups). */
      rotate?: 90;
      paired?: string;
      above?: string[];
    } & TextStyle)
  | (Base & {
      type: 'panelLabels';
      of: string[];
      format?: string;
      start?: number;
      /**
       * The letter of each panel, in the order of `of`, instead of a, b, c, …: for a figure whose other
       * panels are elsewhere (['a', 'b', 'c', 'f', 'g']) or that continues another (['e', 'f']). `format` still applies.
       */
      letters?: string[];
      /** A title after each letter on the same line ('(a) Pretraining'), in the order of `of` ('' for none). */
      titles?: string[];
      /** The titles' size (pt; default the figure's text size) and weight (default 400). */
      titleSize?: number;
      titleWeight?: number;
    } & TextStyle)
  /** A function of `var` (default x) over `range`; or, with `fit`, a fit's curve (default range: its data). */
  | (Base & { type: 'plot'; fn?: string; fit?: string; var?: string; range?: readonly [Expr, Expr] })
  | (Base & ByGroup & {
      type: 'points';
      data: string;
      x: string;
      y: string;
      /** Filled shapes (circle, square, diamond, triangle, triangleDown, star: equal areas at one size) or lines (cross, plus). */
      marker?: 'circle' | 'square' | 'rect' | 'diamond' | 'triangle' | 'triangleDown' | 'star' | 'cross' | 'plus';
      /** 'rect': width / height (default 2); its area is the square's at the same size. */
      markerAspect?: number;
      /** Outline colour of filled markers; with `fill: 'none'` (or white) they are open. */
      edge?: string;
      /** Outline width in pt (default 0.5). */
      edgeWidth?: number;
      /**
       * Fill each marker from a colour map by the value in `column` within `range` (with units); a value
       * outside the range is an error. `colorbar({ of })` draws its scale.
       */
      colorBy?: { column: string; range: readonly [Expr, Expr]; colormap?: ColormapSpec; acknowledge?: 'rainbow'; steps?: number; extend?: 'min' | 'max' | 'both' };
      /** Marker size in pt. */
      size?: number;
      /** Column of standard deviations of y: drawn as error bars (±1σ). */
      /** One column (± that much), or [down, up]: two columns of lengths, for asymmetric errors. */
      yerr?: string | readonly [string, string];
      /** Column of uncertainties of x (same unit as x, e.g. ±2σ of a dated age): horizontal error bars. */
      xerr?: string | readonly [string, string];
      /** Name of a fit: plots y − fit instead of y (residuals). */
      residual?: string;
    })
  | (Base &
      ByGroup & {
        type: 'dataLine';
        data: string;
        x: string;
        y: string;
        /**
         * A step line (binned spectra, counts): 'mid' changes level halfway between neighbouring x (x are bin
         * centres), 'post' at each x for the interval after it, 'pre' for the interval before it.
         */
        step?: 'mid' | 'pre' | 'post';
        /**
         * Draw the line only up to this x (an expression in x's unit, usually of `t`, e.g. '2 s * t / 1 s'): in a
         * video the curve grows. The last vertex is where the line reaches it, on the segment as drawn.
         */
        upto?: Expr;
      })
  /**
   * A raster image (micrograph, photograph, rendering) filling its plot frame: the frame's x and y ranges
   * select the part of the image shown, in the image's units (`pixelSize` lengths, or pixels without one);
   * use `y: { range, reverse: true }` so y runs down the image like its rows. The box must have the
   * image's proportions. Without `channels`: the image itself; gray and 16-bit images use `range`
   * (default the full scale of the file). With `channels`: grayscale images coloured and added together.
   */
  | (Base & {
      type: 'picture';
      image?: string;
      /** Display range [black, white] in stored values (gray, 16-bit or float images). */
      range?: readonly [number, number];
      channels?: PictureChannel[];
      /** Draw pixels as squares when enlarged (no smoothing). */
      pixelated?: boolean;
    })
  /**
   * A scale bar of `length` (e.g. '50 um') in an image's frame, in a corner of its box, labelled with
   * the length as written unless `text` says otherwise ('' for none).
   */
  | (Base & {
      type: 'scaleBar';
      length: Expr;
      corner?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
      /** Distance from the box edges, mm. Default 2. */
      inset?: number;
      /** Bar thickness, pt. Default 2. */
      thickness?: number;
      text?: string;
      /** Colour of bar and text. Default white. */
      color?: string;
      size?: number;
    })
  /**
   * The region shown by another image frame (`to`), outlined in this frame, with lines to that frame's box:
   * a magnified inset. Both frames must use the same units; `to`'s ranges must lie inside this frame's.
   * Several frames showing the same region (one per channel) are joined as one block: `to: ['b', 'c']`.
   */
  /**
   * Names written at the ends of curves instead of a legend, in each curve's colour. Labels that would
   * collide are spread apart (order kept, as little movement as possible), with a thin leader line when
   * one moved more than 0.8 mm.
   */
  | (Base & { type: 'directLabels'; /** A grouped line (`by`) names each group's line with the group's name; `group` picks one. */ entries: { of: string; text?: string; group?: string }[]; at?: 'end' | 'start'; /** mm from the curve end. Default 1. */ gap?: number } & TextStyle)
  /**
   * A note with an arrow pointing at `to`. `dir: 'auto'` (default) tries eight directions and takes the first
   * where the note and its arrow cross no line, text or box edge drawn before it (put callouts after what
   * they must avoid); or give a direction. `length`: arrow length in mm (default 5).
   */
  | (Base & {
      type: 'callout';
      to: Point;
      text: string;
      dir?: 'auto' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
      length?: number;
    } & TextStyle)
  /**
   * A box with text (flowcharts, pipelines, cartoons): sized to its text plus `padding` unless `width`/`height`
   * (mm) are given. Placed at `at`, or next to another node: `after` (to its right), `before`, `below`, `above`,
   * `gap` mm apart (default 6), centred on it. Lines in `text` are separated by '\n'.
   * `image: 'name'` (from `images`) fills the box with that picture, cut to the box's proportions (height from the
   * picture's when not given); `placeholder: 'photo' | 'video' | 'render'` stands in for a picture still to come
   * (grey, with a pictogram; `check` reminds you to replace it). Both need `width`; `text` is then optional.
   */
  | (Base & {
      type: 'node';
      text?: string;
      image?: string;
      placeholder?: 'photo' | 'video' | 'render';
      at?: Point;
      after?: string;
      before?: string;
      below?: string;
      above?: string;
      gap?: number;
      width?: number;
      height?: number;
      padding?: readonly [number, number];
      /** With a fixed `width`: the text is broken into lines at spaces to fit inside it (less `padding`). */
      wrap?: boolean;
      /**
       * 'circle': round, sized to the text (an operator node ⊕, ×); 'trapezoid': narrowing towards `taper`
       * ('right' default, 'left', 'up', 'down') to `narrow` × its width (default 0.6) — an encoder or decoder;
       * 'cylinder': a database or memory; 'arrow': a block arrow pointing right.
       */
      shape?: 'rect' | 'round' | 'ellipse' | 'pill' | 'circle' | 'trapezoid' | 'cylinder' | 'arrow';
      taper?: 'right' | 'left' | 'up' | 'down';
      narrow?: number;
      /** Layers drawn behind it, each 1.2 mm up and right (a stack of N copies: N layers, documents, heads). */
      stack?: number;
      /** A block `depth` mm deep (its top and right side drawn behind, darker): a feature map, a tensor. 'rect' only. */
      depth?: number;
      /** Which point of the box goes to `at` (default its centre). */
      origin?: 'center' | 'left' | 'right' | 'top' | 'bottom' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
      /** With after/before: line up tops or bottoms instead of centres (with below/above: left or right edges). */
      align?: 'center' | 'top' | 'bottom' | 'left' | 'right';
      /** With after/before/below/above: centres `step` mm apart (instead of `gap` between the boxes). */
      step?: number;
    } & TextStyle)
  /**
   * A vector icon from `icons`, or a built-in line icon by name when `icons` has none of that name (database,
   * document, image, text, chat, user, users, robot, model, layers, network, brain, gear, search, lightbulb, globe,
   * cloud, server, chart, code, camera, video, audio, microphone, table, folder, check, cross, warning, star,
   * snowflake, fire, lock, filter, clock, tag, link, eye, play, target, tool, web, phone, car, arm, molecule, dna;
   * `stroke` is its colour, default dark gray). `width` or `height` mm (the other side follows its proportions). `at` is
   * where its `origin` point goes (default the centre); or `after`/`before`/`below`/`above` another node or
   * icon with `gap` mm, centred on it. Anchors: center, left, right, top, bottom and the four corners.
   */
  | (Base & {
      type: 'icon';
      icon: string;
      width?: number;
      height?: number;
      at?: Point;
      /** Which point of the icon's box goes to `at`. */
      origin?: 'center' | 'left' | 'right' | 'top' | 'bottom' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
      after?: string;
      before?: string;
      below?: string;
      above?: string;
      gap?: number;
      /** With after/before: line up the icons' bottoms or tops instead of centres (with below/above: left or right edges). */
      align?: 'center' | 'top' | 'bottom' | 'left' | 'right';
      /** With after/before/below/above: centres `step` mm apart (instead of `gap`). */
      step?: number;
      /** Mirror left–right. */
      flip?: boolean;
      /** A name under the icon (lines separated by '\n'), 1.2 mm below its box; `textAt: 'above'` puts it over. */
      text?: string;
      textAt?: 'below' | 'above';
    } & TextStyle)
  /**
   * An arrow between two objects (or points), from outline to outline. An end is a node, icon, group, tokens or
   * matrix (cut at its outline), any other object drawn before (a label, rect, brace, table: its box), a frame's
   * name (a plot: its box), or a point / anchor. `from` and `to` the same box: a loop on its `side`. `route:
   * 'elbow'` goes horizontally and vertically only: one level line where the boxes share some height (or
   * width), else out of the facing sides turning `via` of the way (0.5: half way); `route: 'corner'` bends
   * once, leaving the source's side and entering the target's top or bottom; `text` is written beside its
   * middle, or at `textAt` (0–1 of its length) on `textSide`.
   */
  | (Base & {
      type: 'connector';
      /** A list of names on one side (`to: ['a', 'b', 'c']`): one connector fanning out to each (or in from each). */
      from: string | Point | string[];
      to: string | Point | string[];
      /**
       * 'curve': an S-curve out of the facing sides (or with `bend` mm, a single bow off the straight join, positive to
       * the left going from → to); 'over' / 'under': a skip connection out of the tops (bottoms), `clearance` mm
       * (default 3) above (below) every box in the way, and into the other's top (bottom). A list end: 'elbow'
       * by default (a trunk splitting `via` of the way), or 'straight' / 'curve'.
       */
      /** 'auto': an orthogonal route around every other box, `margin` mm (default 2) off them, with few bends. */
      route?: 'straight' | 'elbow' | 'corner' | 'curve' | 'over' | 'under' | 'auto';
      margin?: number;
      arrow?: 'end' | 'start' | 'both' | 'none';
      /** Several lines with '\n'. */
      text?: string;
      bend?: number;
      clearance?: number;
      /** 'over' / 'under' at this height (a point or anchor, e.g. 'aux.top + 2 mm': 2 mm above aux; its y) instead of clearing all between. */
      level?: Point;
      /**
       * Moved sideways by `shift` mm, to the right of its direction for a positive shift (as seen on the page): two
       * connectors between the same boxes, one each way, with the same shift run side by side. For a straight
       * connector, or an elbow's level (upright) line.
       */
      shift?: number;
      /** 'elbow': where it turns (or a fan splits), as a fraction of the way from the source (default 0.5). */
      via?: number;
      /** The text at this fraction of the route's length (0 start, 1 end), clear of the route unless `textSide`. */
      textAt?: number;
      /** The text's side of the route there: 'above', 'below', 'left' or 'right' (0.8–1 mm off it). */
      textSide?: 'above' | 'below' | 'left' | 'right';
      /** A loop (from and to the same box): which side it goes out of (default 'right'), and how far (mm, default 5). */
      side?: 'top' | 'right' | 'bottom' | 'left';
      loopSize?: number;
      /** A list end is a fan even with two anchors (two entries with an anchor are otherwise one point). */
      fan?: boolean;
    } & TextStyle)
  /**
   * Moments on a time axis (a timeline: dosing, sampling, surgery): a marker at each `at` (in the frame's x
   * unit, e.g. '7 d') standing on height `y` (frame y, default its lower end) with its text above. Texts that
   * would overlap go up a row.
   */
  | (Base & {
      type: 'events';
      items: { at: Expr; text: string }[];
      y?: Expr;
      marker?: 'triangle' | 'arrow' | 'tick';
      /** 'above' (default): markers point down onto `y`, texts above; 'below': markers point up to `y`, texts below (a bar on top). */
      side?: 'above' | 'below';
    } & TextStyle)
  /**
   * Periods on a time axis: a bar from `from` to `to` at height `y` (frame y, default the middle), `height` mm
   * tall (default 4). `row` (0, 1, …) moves an item down by rows of `height` + `rowGap` mm (default 1): ranges
   * stacked in one object. The text goes inside when it fits; otherwise (`textAt: 'auto'`) to the right of the
   * bar, or above when there is no room on the right; `textAt` 'inside', 'right' or 'above' forces a place
   * ('inside' that does not fit is an error that gives the room needed).
   */
  | (Base & {
      type: 'intervals';
      items: { from: Expr; to: Expr; text?: string; fill?: string; row?: number }[];
      y?: Expr;
      height?: number;
      rowGap?: number;
      textAt?: 'auto' | 'inside' | 'right' | 'above';
    } & TextStyle)
  /**
   * A box around other objects (a stage of a pipeline, a module, "Training" / "Inference"): sized to the boxes of
   * its `members` (any drawn objects, other groups too) plus `padding` mm (default 3, or [x, y]), drawn beneath
   * them. `text` is its title inside the box (`textAt`: 'topLeft' default, 'top', 'topRight', 'bottomLeft',
   * 'bottom', 'bottomRight'), the padding on that side growing to hold it; 'aboveLeft' / 'above' put it outside,
   * over the box. Default: no fill, a gray dashed outline (`dash: false` for a solid one), corners `radius` 1.5 mm.
   * Anchors as a node's (center, left, right, top, bottom, corners): connectors and `after`/`below` reach it.
   */
  | (Base & {
      type: 'group';
      members: string[];
      /** mm: one number, [sides, top and bottom], or [top, right, bottom, left]. */
      padding?: number | readonly [number, number] | readonly [number, number, number, number];
      text?: string;
      textAt?: 'topLeft' | 'top' | 'topRight' | 'bottomLeft' | 'bottom' | 'bottomRight' | 'aboveLeft' | 'above';
      radius?: number;
    } & TextStyle)
  /**
   * Boxes and icons in a row (`dir: 'row'`, default) or a column, evenly apart: the first at `at` (with
   * `origin`) or where it is placed itself, each next one `gap` mm after (below) the one before (default 6),
   * or centres `step` mm apart, lined up by `align` (a row: 'center', 'top', 'bottom'; a column: 'center',
   * 'left', 'right'). The items must not be placed otherwise. The arrangement has a box's anchors (left,
   * right, top, bottom, center, corners) around all of them, for connectors and placement.
   */
  | (Base & {
      type: 'arrange';
      items: string[];
      dir?: 'row' | 'column';
      at?: Point;
      origin?: string;
      /** mm between the boxes; a grid takes [between columns, between rows]. */
      gap?: number | readonly [number, number];
      step?: number;
      align?: 'center' | 'top' | 'bottom' | 'left' | 'right';
      place?: 'first' | 'all';
      /**
       * A grid of this many columns, `items` written row by row: each column as wide as its widest item, each row as
       * tall as its tallest, items centred in their cells (`align: 'left'` puts them at the cells' left). The grid's
       * `origin` (default its centre) goes to `at`.
       */
      cols?: number;
    })
  /**
   * Tinted bands behind the figure, one per stage (stages.ts): `edges` mm along the page (n + 1 for n bands, columns
   * by default, `dir: 'rows'`), `fills` one colour each, `texts` the stage names in bold at the foot ('bottom', default)
   * or head; `extent` [from, to] mm across (default the whole page), `gap` mm between bands. Drawn beneath everything;
   * lines, text and 'auto' routes cross them freely.
   */
  | (Base & {
      type: 'stages';
      dir?: 'columns' | 'rows';
      edges: number[];
      extent?: readonly [number, number];
      fills: string[];
      texts?: string[];
      textAt?: 'bottom' | 'top' | 'left' | 'right';
      gap?: number;
      radius?: number;
    } & TextStyle)
  /**
   * A row (`dir: 'row'`, default) or column of token boxes: `items` are texts or { text, fill } ('{#}' in a text is
   * its number from 1, '{#0}' from 0); or `count` boxes with one `text` ('x_{#}' → x₁, x₂, …). `at` with `origin`
   * (default 'left': the first box's left middle; 'center': the row's middle) places the row. Boxes are `box`
   * [w, h] mm (default: as wide as the widest text plus 1.6 mm, 5 mm tall), `gap` mm apart (default 1), `shape`
   * 'rect' (default) or 'round'; `fill` for all, `fills` { k: colour } by index. Anchors: left, right, top,
   * bottom, center and corners of the row, and of box k: `c0`, `top0`, `bottom0`, `left0`, `right0`, … .
   * `ellipsis: k` draws a '⋯' instead of box k (a long sequence shortened).
   */
  | (Base & {
      type: 'tokens';
      at?: Point;
      items?: (string | { text: string; fill?: string })[];
      count?: number;
      text?: string;
      dir?: 'row' | 'column';
      origin?: 'left' | 'center' | 'right' | 'top' | 'bottom';
      box?: readonly [number, number];
      gap?: number;
      shape?: 'rect' | 'round';
      fills?: Record<string, string>;
      ellipsis?: number;
      /** Copies of the row behind, each 1.2 mm up and to the right (a batch, several sequences). */
      stack?: number;
      /** Each box a block `depth` mm deep (top and right side behind, darker). */
      depth?: number;
    } & TextStyle)
  /**
   * A grid of cells coloured by category (an attention or causal mask, a confusion pattern, a grid of patches):
   * `rows` as strings, one character per cell ('1100'), or `values` as lists; `colors` gives each category's
   * colour (every one used must be there). `cell` mm (a size or [w, h], default 3), `gap` mm between cells
   * (default 0; with 0 the grid lines are drawn in `stroke`, default white). `at` is the top left (`origin`
   * 'center' for the middle). `text: true` writes each value in its cell; `rowLabels` / `colLabels` name rows
   * (left) and columns (above). Anchors: the grid's sides and corners, and cell r, c's centre `r{r}c{c}`.
   */
  | (Base & {
      type: 'matrix';
      at?: Point;
      rows?: string[];
      values?: (string | number)[][];
      /** Each category's colour; or numbers through `colormap` (any plot colour map) over `range` [lo, hi]. */
      colors?: Record<string, string>;
      colormap?: ColormapSpec;
      range?: readonly [number, number];
      cell?: number | readonly [number, number];
      gap?: number;
      origin?: 'center' | 'left' | 'right' | 'top' | 'bottom' | 'topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight';
      text?: boolean;
      rowLabels?: string[];
      colLabels?: string[];
      /** A block `depth` mm deep (its top and right side drawn behind, darker): a tensor. */
      depth?: number;
      /** Cells outlined in `highlightColor` (default vermilion): 'r0c2', … */
      highlight?: string[];
      highlightColor?: string;
    } & TextStyle)
  | (Base & { type: 'zoom'; to: string | string[]; /** Connecting lines: 'auto' (default) or 'none'. */ lines?: 'auto' | 'none' });

/** One channel of a picture: a grayscale image (or one sample of a multi-sample image), its colour and display range. */
export interface PictureChannel {
  image: string;
  /** Sample index in a multi-sample image (0 = first). Default 0. */
  sample?: number;
  /** Palette name or #rrggbb. Usual: blue (DAPI/Hoechst), green, magenta, red, cyan, yellow, gray. */
  color: string;
  /** [black, full colour] in stored values. */
  range: readonly [number, number];
  /** Shown in a channel legend. */
  name?: string;
}

/** A raster image file, from `import pic from './cells.tif?inline'`. */
export interface ImageSpec {
  type: 'image';
  /** data URI of a PNG, JPEG or TIFF. */
  src: string;
  /** Physical size of one pixel, e.g. '0.325 um' (or [x, y] if not square). Without it, coordinates are pixels. */
  pixelSize?: Expr | readonly [Expr, Expr];
  /** TIFF stacks: which page (0 = first). */
  page?: number;
  /** Where it came from (file, instrument, acquisition settings). */
  source?: string;
}

/** A vector icon (Bioicons and the like): its SVG text and where it may be used from. */
export interface IconSpec {
  type: 'icon';
  /** The SVG file's text (`import x from './icons/mouse.svg?raw'`). */
  svg: string;
  /** 'CC0', 'CC BY 3.0', 'CC BY 4.0', 'CC BY-SA 3.0', 'CC BY-SA 4.0', 'MIT', 'BSD' or 'own'. */
  license: string;
  /** The icon's name in the credit line ("<title> icon by …"); default the key in `icons`. */
  title?: string;
  author?: string;
  authorUrl?: string;
  /** Where it came from (Bioicons page or file). */
  source?: string;
  /**
   * The part shown, [x, y, width, height] in the icon's own units (inside its viewBox): `reelgraph icons add`
   * measures the inked area so empty page around the drawing does not take room in the figure.
   */
  crop?: readonly [number, number, number, number];
}

export type DiagramObject =
  | Shape
  /**
   * `count` copies of `of`, copy k moved by k × `step` (in the frame's units), or turned by k × `angle` about
   * `around` (counter-clockwise on the page: petals, a ring of nodes, spokes). Anchors: name (first copy) and name_k.
   */
  | (Base & { type: 'repeat'; of: Shape; count: Expr; step?: readonly [Expr, Expr]; around?: Point; angle?: Expr });

export interface AxisSpec {
  /** [from, to] in the frame's quantity, e.g. ['0 s', '2 s']. Not for plot frames (`box`): their range is the frame's. */
  range?: readonly [Expr, Expr];
  /**
   * Distance between ticks, e.g. '0.5 s'. Plot frames: optional (a 1–2–2.5–5 step by default; decades on log axes).
   * Plot frames also take a list: tick positions (['0 s', '1.5 s', '4 s']), or positions with labels of their own
   * ([{ at: 0, text: 'Γ' }, { at: 0.42, text: 'K' }]); log axes too.
   */
  ticks?: Expr | readonly (Expr | { at: Expr; text: string })[];
  /** Plot frames, linear: ticks every `ticks` counted from this value (default 0): tickStart '1 s', ticks '2 s' → 1, 3, 5 s. */
  tickStart?: Expr;
  /**
   * Plot frames: this axis is a second scale of the frame's coordinate (a top x axis in wavelength over a
   * frequency axis): `fn` gives its value from the coordinate (`var`, default 'x' or 'y'), e.g. 'c / x'.
   * Ticks are chosen in fn's quantity (`unit`, `ticks` as its step) and each is placed where fn equals it, found
   * by root finding; fn must be finite and monotonic over the range. Put it on the other side (`side: 'top'`).
   */
  scale?: { fn: string; var?: string };
  /** Plot frames: minor ticks per step (linear; e.g. 5), or false to leave out the log axis' 2…9. */
  minor?: number | boolean;
  /** Plot frames: which edge of the box (x: bottom/top, y: left/right). A second y axis goes on the right. */
  side?: 'bottom' | 'top' | 'left' | 'right';
  /** Plot frames: ticks outside the box (default) or inside. */
  tickDir?: 'out' | 'in';
  /** Plot frames: false leaves out the tick numbers and the title (inner panels that share an axis). */
  labels?: boolean;
  /** Plot frames: true draws nothing of this axis (no line, ticks or numbers); the panel still gets its letter. */
  hidden?: boolean;
  /** Plot frames: named categories at 1, 2, … (box plots, bars by group) instead of numbers. */
  categories?: string[];
  /** Unit tick numbers are written in, e.g. 's'. */
  unit?: string;
  /**
   * '.1f' etc. Plot frames: tick numbers in this format (by default as many decimals as the step needs);
   * ',' alone keeps those decimals and groups thousands (12,500), as does a leading comma (',.0f').
   */
  format?: string;
  /**
   * Plot frames: tick labels turned by this many degrees, counter-clockwise (45 or 90 for long category
   * names on an x axis); each ends at its tick.
   */
  rotate?: number;
  /**
   * Plot frames with `categories` on x: a bracket under the tick labels from one category to another, with
   * a name under it (e.g. the treatment that several groups share). `from` and `to` are category names or
   * positions (1, 2, …).
   */
  groups?: { text: string; from: string | number; to: string | number }[];
  /** Lines separated by '\n' are stacked (the first on top, or on the left for a y title reading upwards). */
  title?: string;
  /**
   * Plot frames: distance (mm) from the box edge to the title, at least; the layout sets it so the titles
   * of a column (or row) line up. Never closer than the tick numbers allow.
   */
  titleOffset?: number;
}

/** Data from a CSV file. Values as written, with the unit of each column. */
export interface DataTable {
  type: 'table';
  /** Numbers with their unit; or, for unit 'text', names in `text` (to group rows by). */
  columns: Record<string, { unit: string; values: number[]; text?: string[] }>;
  /** Where it came from, e.g. the file name. */
  source?: string;
  /** Each row's line in the CSV file (header = line 1, comments counted), kept through `where` and `by`: for messages. */
  rows?: number[];
}

export type Check =
  | { kind: 'holds'; expr: string; message?: string }
  | { kind: 'attached'; a: string; b: string; tolerance?: Expr }
  | { kind: 'inside'; objects: string[]; message?: string }
  | { kind: 'noOverlap'; objects: string[]; message?: string }
  /** 3-D scenes (three.ts): parts that touch when assembled, parts apart on the page, parts on the page. */
  | { kind: 'touch3d'; scene: string; pairs: [string, string][]; tolerance?: Expr }
  /** `when`: a condition (e.g. 'k >= 0.9'): checked only while it holds (parts overlap while assembling). */
  | { kind: 'apart3d'; scene: string; parts?: string[]; when?: string }
  | { kind: 'inside3d'; scene: string; parts?: string[] };

/**
 * The figure as a grid: `cols` and `rows` are relative sizes of the data areas (axes boxes, images),
 * `gap` [x, y] mm between cells, `margin` [left, top, right, bottom] mm around the figure, and `cells`
 * names the grid positions: `a: [0, 0]`, `b: [0, 1, 2, 1]` ([row, col, rows spanned, cols spanned]).
 * Frames use `cell: 'a'` instead of `box`.
 */
export interface LayoutSpec {
  cols?: number[];
  rows?: number[];
  gap?: readonly [number, number];
  margin?: readonly [number, number, number, number];
  cells: Record<string, readonly [number, number] | readonly [number, number, number, number]>;
}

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
  /** Integrals of tabulated curves (exact for the straight lines through the rows), as quantities. See IntegralSpec. */
  integrals?: Record<string, IntegralSpec>;
  /** Statistics of data columns as quantities (max, min, mean, median, sd, n, sum, argmax, argmin), for text and expressions. */
  stats?: Record<string, StatSpec>;
  /** The same panel per group, written once: expanded (frames `facet·group`, objects `key·group`, fits `key_group`) before layout. See facet.ts. */
  facets?: Record<string, FacetSpec>;
  /** Coordinate frames; a map frame (`projection`, `lon`, `lat`) puts longitude/latitude through a projection (geo.ts). */
  frames?: Record<string, FrameSpec | MapFrameSpec>;
  /** Places frames written with `cell` (grid layout; see LayoutSpec). */
  layout?: LayoutSpec;
  data?: Record<string, DataTable>;
  /** Raster images: `image(src, { pixelSize })`. */
  images?: Record<string, ImageSpec>;
  /** Vector icons (`svgIcon(raw, { license, author, … })`), drawn with the `icon` object. */
  icons?: Record<string, IconSpec>;
  /** GeoJSON or TopoJSON (parsed JSON) for `geo` objects, by name. */
  geodata?: Record<string, unknown>;
  objects: Record<string, DiagramObject>;
  checks?: Check[];
  /** Defaults for every object. */
  /**
   * `math`: how `$…$` is set. 'sans' (default): in the italic of the text font (Arimo), as journals set symbols,
   * for the subset sansmath.ts covers (letters, Greek, scripts, operators); anything else falls back to TeX.
   * 'tex': always TeX (New Computer Modern), to match a LaTeX manuscript (the default when `family` is 'serif').
   * `family`: the text font of every object that names none: 'sans' (Arimo, default), 'serif' (Source Serif 4) or
   *   'carlito' (Calibri's widths: PowerPoint's and Word's default text) or 'sourcesans' (Source Sans 3, Myriad's sibling:
   *   Illustrator's default).
   */
  style?: Style & {
    textSize?: number;
    math?: 'sans' | 'tex';
    family?: 'sans' | 'serif' | 'carlito' | 'sourcesans';
    /** Defaults per object type, under each object's own fields: `{ node: { lineWidth: 0.6 }, connector: { width: 1 } }` (looks.ts). */
    defaults?: Partial<Record<string, Record<string, unknown>>>;
  };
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

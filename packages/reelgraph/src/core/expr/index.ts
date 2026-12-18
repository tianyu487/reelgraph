/**
 * Expressions, units and parameters for parametric diagrams.
 * See the design document: every number in a diagram comes from a parameter
 * or an expression, is checked for units, and is computed deterministically.
 */
export { parseExpr, locate, namesIn, ExprError, FUNCTIONS, CONSTANTS, type Node, type Span } from './parse';
export { analyze, compile, constValue, INTEGRAL_EPSREL, type Type, type Compiled } from './compile';
export {
  UNITS,
  unitOf,
  DIMENSIONLESS,
  parseUnit,
  toSI,
  fromSI,
  toSIDelta,
  fromSIDelta,
  isAffine,
  dimsEqual,
  describeDims,
  dimsSymbol,
  UnitError,
  LEVEL_DIMS,
  unitKind,
  type Dims,
  type UnitDef,
} from './units';
export {
  compileModel,
  ModelError,
  Evaluator,
  type ParamSpec,
  type DerivedSpec,
  type ModelInput,
  type CompiledModel,
  type Quantity,
  type ModelExpression,
  type OdeSpec,
  type FitSpec,
  type FitInfo,
  type IntegralSpec,
  type StatSpec,
} from './model';
export { formatValue, formatTemplate, formatWithUncertainty, FormatError, FIT_METHOD_TEXT } from './format';
export { makeFrame, makeMapFrame, mapAspect, parseScale, constantQuantity, FrameError, type Frame, type FrameSpec, type MapFrameSpec, type BoxFrameSpec, type CellFrameSpec, type InsetFrameSpec, type ScaleFrameSpec, type AxisRange, type SameAxis, type FramePiece, type Scale, type PageUnit } from './frame';

/** A parameter, for use in video.tsx: `A: param(0.03, 'm', { min: 0, max: 0.04, show: 'cm' })`. */
export function param(
  value: number,
  unit = '',
  options: Omit<import('./model').ParamSpec, 'value' | 'unit'> = {},
): import('./model').ParamSpec {
  return { value, unit, ...options };
}

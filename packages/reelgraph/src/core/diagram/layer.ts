/**
 * A diagram shown in a video layer: which diagram time t each frame shows, and
 * which parameter values the layer's keyframes give it.
 */
import { animatedParams, paramsAt } from '../pose';
import type { Layer } from '../types';
import type { CompiledDiagram } from './build';
import { describeValue, paramView } from './solve';
import type { DiagramAsset } from './types';

export interface Timing {
  /** Diagram time at the layer's first frame, seconds. */
  from: number;
  /** Diagram seconds per video second. */
  speed: number;
}

export function timingOf(asset: DiagramAsset, layer?: Pick<Layer, 'time'>): Timing {
  return { from: layer?.time?.from ?? asset.at ?? 0, speed: layer?.time?.speed ?? 1 };
}

/** Diagram time at a frame counted from the moment the layer appears. */
export const timeAt = (timing: Timing, frame: number, fps: number) => timing.from + (timing.speed * frame) / fps;

/** The (fractional) layer frame at which the diagram shows time t. */
export const frameAt = (timing: Timing, t: number, fps: number) => ((t - timing.from) / timing.speed) * fps;

/**
 * Problems with how a layer drives a diagram: a speed that is not positive, keyframes
 * naming something that is not a free parameter, values outside a parameter's range.
 */
export function layerProblems(
  c: CompiledDiagram,
  layer: Pick<Layer, 'time' | 'keyframes'>,
  where = '图层',
): { errors: string[]; warnings: string[] } {
  const out: string[] = [];
  const warnings: string[] = [];
  const speed = layer.time?.speed;
  if (speed !== undefined && !(typeof speed === 'number' && speed > 0 && Number.isFinite(speed))) out.push(`${where}的 time.speed 必须是正数，现在是 ${JSON.stringify(speed)}`);
  const from = layer.time?.from;
  if (from !== undefined && !(typeof from === 'number' && Number.isFinite(from))) out.push(`${where}的 time.from 必须是秒数，现在是 ${JSON.stringify(from)}`);
  for (const name of animatedParams(layer as Layer)) {
    const q = c.model.quantities.get(name);
    if (!q || q.kind !== 'param') {
      out.push(`${where}的关键帧里的 ${name} 不是这个图示的参数`);
      continue;
    }
    if (q.fixed) out.push(`${where}的关键帧在改固定参数 ${name}`);
    const view = paramView(c, name);
    for (const [key, k] of Object.entries(layer.keyframes ?? {})) {
      const v = k?.params?.[name];
      if (v === undefined) continue;
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        out.push(`${where}第 ${key} 帧关键帧里 ${name} 的值不是数字`);
        continue;
      }
      const tiny = 1e-9 * Math.max(1, Math.abs(v));
      if ((view.min !== undefined && v < view.min - tiny) || (view.max !== undefined && v > view.max + tiny)) {
        const range = `${view.min === undefined ? '−∞' : describeValue(view, view.min)} – ${view.max === undefined ? '∞' : describeValue(view, view.max)}`;
        // outside the range nothing guarantees the figure (the checks are scanned over the range only)
        out.push(`${where}第 ${key} 帧关键帧里 ${name} = ${describeValue(view, v)}，超出取值范围 ${range}：改关键帧的值，或放宽 param 的 min / max`);
      }
    }
  }
  return { errors: out, warnings };
}

/** Parameter values a layer's keyframes give the diagram at time t (as overrides). */
export function overridesAt(layer: Pick<Layer, 'keyframes'> | undefined, timing: Timing, t: number, fps: number): Record<string, number> {
  if (!layer?.keyframes) return {};
  return paramsAt(layer as Layer, frameAt(timing, t, fps));
}

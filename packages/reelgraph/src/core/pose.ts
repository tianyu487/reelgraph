import { easing } from './animate';
import type { EaseName, Keyframe, Layer } from './types';

/** The properties of a layer that keyframes can animate. */
export const POSE_KEYS = ['x', 'y', 'w', 'h', 'rotation', 'opacity', 'scale'] as const;
export type PoseKey = (typeof POSE_KEYS)[number];
export type Pose = Record<PoseKey, number>;

export const DEFAULT_EASE: EaseName = 'inOutCubic';

/** The layer's own values, used wherever no keyframe says otherwise. */
export function basePose(layer: Layer): Pose {
  return {
    x: layer.x,
    y: layer.y,
    w: layer.w,
    h: layer.h,
    rotation: layer.rotation ?? 0,
    opacity: layer.opacity ?? 1,
    scale: layer.scale ?? 1,
  };
}

export interface KeyframeEntry {
  /** Key in `layer.keyframes`. */
  key: string;
  /** Frame counted from the moment the layer appears. */
  frame: number;
  value: Keyframe;
}

/** Keyframes in time order. Entries whose key is not a frame number are ignored. */
export function keyframeList(layer: Layer): KeyframeEntry[] {
  return Object.entries(layer.keyframes ?? {})
    .map(([key, value]) => ({ key, frame: Number(key), value }))
    .filter((k) => Number.isInteger(k.frame) && k.frame >= 0 && k.value !== null && typeof k.value === 'object')
    .sort((a, b) => a.frame - b.frame);
}

export const hasKeyframes = (layer: Layer): boolean => keyframeList(layer).length > 0;

function ease(name: EaseName | undefined, t: number): number {
  if (name === 'hold') return 0;
  const fn = easing[(name ?? DEFAULT_EASE) as keyof typeof easing] ?? easing.inOutCubic;
  return fn(t);
}

/**
 * What the layer looks like at a frame (counted from the moment it appears).
 *
 * Each property is handled on its own: before its first keyframe it holds that
 * keyframe's value, after its last it holds the last, and in between it moves
 * with the easing of the keyframe it is heading to.
 */
export function poseAt(layer: Layer, frame: number): Pose {
  const pose = basePose(layer);
  const list = keyframeList(layer);
  if (list.length === 0) return pose;

  for (const prop of POSE_KEYS) {
    let before: KeyframeEntry | undefined;
    let after: KeyframeEntry | undefined;
    for (const k of list) {
      if (typeof k.value[prop] !== 'number') continue;
      if (k.frame <= frame) before = k;
      else {
        after = k;
        break;
      }
    }
    if (before && after) {
      const from = before.value[prop] as number;
      const to = after.value[prop] as number;
      const t = (frame - before.frame) / (after.frame - before.frame);
      pose[prop] = from + (to - from) * ease(after.value.ease, t);
    } else if (before ?? after) {
      pose[prop] = (before ?? after)!.value[prop] as number;
    }
  }
  return pose;
}

/** A complete keyframe for the pose, rounded to values that read well in a file. */
export function poseToKeyframe(pose: Pose): Required<Omit<Keyframe, 'ease' | 'params'>> {
  return {
    x: Math.round(pose.x),
    y: Math.round(pose.y),
    w: Math.round(pose.w),
    h: Math.round(pose.h),
    rotation: Math.round(pose.rotation * 10) / 10,
    opacity: Math.round(pose.opacity * 100) / 100,
    scale: Math.round(pose.scale * 1000) / 1000,
  };
}

/**
 * Diagram parameter values at a frame (counted from the moment the layer appears),
 * from the keyframes that mention them, eased like the pose. Parameters no
 * keyframe mentions are not in the result.
 */
export function paramsAt(layer: Layer, frame: number): Record<string, number> {
  const list = keyframeList(layer).filter((k) => k.value.params && typeof k.value.params === 'object');
  const out: Record<string, number> = {};
  const names = new Set(list.flatMap((k) => Object.keys(k.value.params!)));
  for (const name of names) {
    let before: KeyframeEntry | undefined;
    let after: KeyframeEntry | undefined;
    for (const k of list) {
      if (typeof k.value.params![name] !== 'number') continue;
      if (k.frame <= frame) before = k;
      else {
        after = k;
        break;
      }
    }
    if (before && after) {
      const from = before.value.params![name];
      const to = after.value.params![name];
      const t = (frame - before.frame) / (after.frame - before.frame);
      out[name] = from + (to - from) * ease(after.value.ease, t);
    } else if (before ?? after) out[name] = (before ?? after)!.value.params![name];
  }
  return out;
}

/** Names of the diagram parameters a layer's keyframes animate. */
export function animatedParams(layer: Layer): string[] {
  return [...new Set(keyframeList(layer).flatMap((k) => Object.keys(k.value.params ?? {})))];
}

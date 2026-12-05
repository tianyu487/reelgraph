import type { Pose } from '../core/pose';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const rotate = (x: number, y: number, deg: number): [number, number] => {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
};

/** The box as it is drawn: the layer's box grown or shrunk around its centre by `scale`. */
export function drawnBox(pose: Pose): Box & { rotation: number } {
  const w = pose.w * pose.scale;
  const h = pose.h * pose.scale;
  return { x: pose.x + (pose.w - w) / 2, y: pose.y + (pose.h - h) / 2, w, h, rotation: pose.rotation };
}

/** Whether a point lies inside a drawn box, rotated about its centre by `rotation` degrees. */
export function contains(box: Box & { rotation: number }, p: { x: number; y: number }): boolean {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const a = (-box.rotation * Math.PI) / 180;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const x = dx * Math.cos(a) - dy * Math.sin(a);
  const y = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(x) <= box.w / 2 && Math.abs(y) <= box.h / 2;
}

/** The upright rectangle that encloses a drawn (possibly rotated) box. This is what aligning works on. */
export function bounds(pose: Pose): Box {
  const d = drawnBox(pose);
  if (!d.rotation) return { x: d.x, y: d.y, w: d.w, h: d.h };
  const cx = d.x + d.w / 2;
  const cy = d.y + d.h / 2;
  const corners = [
    [-d.w / 2, -d.h / 2],
    [d.w / 2, -d.h / 2],
    [d.w / 2, d.h / 2],
    [-d.w / 2, d.h / 2],
  ].map(([x, y]) => rotate(x, y, d.rotation));
  const xs = corners.map((c) => c[0] + cx);
  const ys = corners.map((c) => c[1] + cy);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/**
 * A layer that covers the whole frame is a background. It sits under everything
 * one might want to select together, so box selection and "select all" skip it.
 */
export function coversFrame(pose: Pose, width: number, height: number): boolean {
  const b = bounds(pose);
  return b.x <= 1 && b.y <= 1 && b.x + b.w >= width - 1 && b.y + b.h >= height - 1;
}

export function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}

export const intersects = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export type AlignMode = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';

/**
 * How far each box has to move to line up inside `frame`.
 * Returns one [dx, dy] per box, in the order given.
 */
export function alignOffsets(boxes: Box[], frame: Box, mode: AlignMode): [number, number][] {
  return boxes.map((b) => {
    switch (mode) {
      case 'left':
        return [frame.x - b.x, 0];
      case 'centre':
        return [frame.x + frame.w / 2 - (b.x + b.w / 2), 0];
      case 'right':
        return [frame.x + frame.w - (b.x + b.w), 0];
      case 'top':
        return [0, frame.y - b.y];
      case 'middle':
        return [0, frame.y + frame.h / 2 - (b.y + b.h / 2)];
      case 'bottom':
        return [0, frame.y + frame.h - (b.y + b.h)];
    }
  });
}

/**
 * Offsets that make the gaps between boxes equal along one axis. The two
 * outermost boxes stay where they are. Returns one offset per box, in the order given.
 */
export function distributeOffsets(boxes: Box[], axis: 'x' | 'y'): number[] {
  const pos = (b: Box) => (axis === 'x' ? b.x : b.y);
  const size = (b: Box) => (axis === 'x' ? b.w : b.h);
  const order = boxes.map((_, i) => i).sort((a, b) => pos(boxes[a]) - pos(boxes[b]));
  const out = boxes.map(() => 0);
  if (boxes.length < 3) return out;
  const first = boxes[order[0]];
  const last = boxes[order[order.length - 1]];
  const span = pos(last) + size(last) - pos(first);
  const gap = (span - boxes.reduce((n, b) => n + size(b), 0)) / (boxes.length - 1);
  let at = pos(first);
  for (const i of order) {
    out[i] = at - pos(boxes[i]);
    at += size(boxes[i]) + gap;
  }
  return out;
}

/**
 * Where a layer goes when a group is scaled by `k` around a fixed point. The
 * layer's own size is changed through `scale`, so everything in it (text
 * included) grows with the group, and its centre moves away from the point.
 */
export function scaleAbout(pose: Pose, ax: number, ay: number, k: number): Pick<Pose, 'x' | 'y' | 'scale'> {
  const cx = ax + (pose.x + pose.w / 2 - ax) * k;
  const cy = ay + (pose.y + pose.h / 2 - ay) * k;
  return { x: cx - pose.w / 2, y: cy - pose.h / 2, scale: pose.scale * k };
}

/** Where a layer goes when a group is turned by `deg` around a point: its centre orbits, and it turns too. */
export function rotateAbout(pose: Pose, ox: number, oy: number, deg: number): Pick<Pose, 'x' | 'y' | 'rotation'> {
  const [dx, dy] = rotate(pose.x + pose.w / 2 - ox, pose.y + pose.h / 2 - oy, deg);
  const turned = (((pose.rotation + deg + 180) % 360) + 360) % 360 - 180;
  return { x: ox + dx - pose.w / 2, y: oy + dy - pose.h / 2, rotation: turned === -180 ? 180 : turned };
}

/**
 * How much a group grows when its corner handle is dragged to `p`, with the
 * opposite corner `anchor` fixed: the pointer projected onto the diagonal.
 * Keeps proportions, so the layers keep their shape.
 */
export function cornerScale(anchor: { x: number; y: number }, corner: { x: number; y: number }, p: { x: number; y: number }): number {
  const dx = corner.x - anchor.x;
  const dy = corner.y - anchor.y;
  const length = dx * dx + dy * dy;
  if (length === 0) return 1;
  return Math.max(0.05, ((p.x - anchor.x) * dx + (p.y - anchor.y) * dy) / length);
}

/**
 * Animation helpers. Everything here is a pure function of the frame number,
 * which is what makes preview and export show exactly the same picture.
 */

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));

export const easing = {
  linear: (t: number) => t,
  inQuad: (t: number) => t * t,
  outQuad: (t: number) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t: number) => t * t * t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
};

export type Easing = (t: number) => number;

/**
 * Maps a frame from an input range to an output range, clamped at both ends.
 *
 *   interpolate(frame, [0, 15], [0, 1])                // fade in over 15 frames
 *   interpolate(frame, [0, 20], [40, 0], easing.outCubic)
 */
export function interpolate(
  frame: number,
  input: [number, number],
  output: [number, number],
  ease: Easing = easing.linear,
): number {
  const [i0, i1] = input;
  const [o0, o1] = output;
  if (i1 === i0) return frame >= i1 ? o1 : o0;
  const t = ease(clamp((frame - i0) / (i1 - i0)));
  return o0 + (o1 - o0) * t;
}

/**
 * Damped spring from 0 to 1, evaluated at a frame. Deterministic: it always
 * simulates from frame 0, so scrubbing backwards gives the same value.
 */
export function spring(opts: {
  frame: number;
  fps: number;
  stiffness?: number;
  damping?: number;
  mass?: number;
}): number {
  const { frame, fps, stiffness = 120, damping = 14, mass = 1 } = opts;
  if (frame <= 0) return 0;
  const steps = Math.min(Math.round(frame * 4), 4000);
  const dt = 1 / (fps * 4);
  let x = 0;
  let v = 0;
  for (let i = 0; i < steps; i++) {
    const a = (-stiffness * (x - 1) - damping * v) / mass;
    v += a * dt;
    x += v * dt;
  }
  return x;
}

import { useEffect, useRef } from 'react';

/**
 * Real-time preview clock. It only decides which frame to show; what a frame
 * looks like is still a pure function of the frame number.
 */
export function usePlayback(opts: {
  playing: boolean;
  total: number;
  fps: number;
  getFrame: () => number;
  setFrame: (frame: number) => void;
}) {
  const ref = useRef(opts);
  ref.current = opts;

  useEffect(() => {
    if (!opts.playing) return;
    const { total, fps } = opts;
    const first = ref.current.getFrame() >= total - 1 ? 0 : ref.current.getFrame();
    const began = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const frame = (first + Math.floor(((now - began) / 1000) * fps)) % Math.max(1, total);
      if (frame !== ref.current.getFrame()) ref.current.setFrame(frame);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [opts.playing, opts.total, opts.fps]);
}

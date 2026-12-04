import { useFrame } from 'reelgraph';

/** Slowly drifting grid with a soft glow. A full-frame background. */
export function GridBackdrop({
  color = '#0e1116',
  line = 'rgba(255,255,255,0.06)',
  glow = '#ffb224',
  cell = 64,
}: {
  color?: string;
  line?: string;
  glow?: string;
  cell?: number;
}) {
  const { frame, fps, width, height } = useFrame();
  const t = frame / fps;
  const shift = (t * 12) % cell;
  const gx = width * (0.72 + 0.06 * Math.sin(t * 0.6));
  const gy = height * (0.3 + 0.08 * Math.cos(t * 0.45));

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', background: color, overflow: 'hidden' }}>
      <div
        style={{
          position: 'absolute',
          inset: -cell,
          backgroundImage: `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`,
          backgroundSize: `${cell}px ${cell}px`,
          transform: `translate(${shift}px, ${shift}px)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: gx - 420,
          top: gy - 420,
          width: 840,
          height: 840,
          borderRadius: '50%',
          background: `radial-gradient(closest-side, ${glow}33, transparent)`,
        }}
      />
    </div>
  );
}

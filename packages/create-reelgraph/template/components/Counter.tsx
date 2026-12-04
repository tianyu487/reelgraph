import { easing, interpolate, useFrame } from 'reelgraph';

/** A number that counts up from 0, with a label under it. */
export function Counter({
  to = 100,
  label = '',
  suffix = '',
  color = '#ffb224',
  frames = 45,
}: {
  to?: number;
  label?: string;
  suffix?: string;
  color?: string;
  frames?: number;
}) {
  // useFrame() is the only clock: never use timers or CSS animations in a video component.
  const { frame } = useFrame();
  const value = interpolate(frame, [0, frames], [0, to], easing.outCubic);
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
      <div style={{ fontSize: 160, fontWeight: 800, color, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
        {Math.round(value)}
        {suffix}
      </div>
      <div style={{ fontSize: 32, color: '#a9b1c3', marginTop: 16 }}>{label}</div>
    </div>
  );
}

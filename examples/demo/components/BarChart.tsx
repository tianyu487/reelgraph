import { easing, interpolate, useFrame } from 'reelgraph';

export interface Bar {
  label: string;
  value: number;
}

/** Horizontal bars that grow from zero, with a counting value label. */
export function BarChart({
  data = [],
  color = '#3dd6c4',
  unit = '',
  stagger = 5,
  grow = 24,
}: {
  data?: Bar[];
  color?: string;
  unit?: string;
  stagger?: number;
  grow?: number;
}) {
  const { frame } = useFrame();
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      {data.map((d, i) => {
        const t = interpolate(frame, [i * stagger, i * stagger + grow], [0, 1], easing.outCubic);
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <div style={{ width: 150, fontSize: 24, color: '#a9b1c3', textAlign: 'right', flexShrink: 0 }}>
              {d.label}
            </div>
            <div style={{ flex: 1, height: 44, borderRadius: 10, background: 'rgba(255,255,255,0.06)' }}>
              <div
                style={{
                  width: `${(d.value / max) * 100 * t}%`,
                  height: '100%',
                  borderRadius: 10,
                  background: color,
                  opacity: i === 0 ? 1 : 0.55,
                }}
              />
            </div>
            <div
              style={{
                width: 110,
                flexShrink: 0,
                font: '700 28px/1 ui-monospace, SFMono-Regular, Menlo, monospace',
                color: '#f4f1ea',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {Math.round(d.value * t)}
              {unit}
            </div>
          </div>
        );
      })}
    </div>
  );
}

import { spring, useFrame } from 'reelgraph';

export interface Step {
  title: string;
  body: string;
}

/** A row of numbered cards that pop in one after another. */
export function StepCards({
  steps = [],
  accent = '#ffb224',
  stagger = 8,
}: {
  steps?: Step[];
  accent?: string;
  stagger?: number;
}) {
  const { frame, fps } = useFrame();
  const gap = 24;

  return (
    <div style={{ display: 'flex', gap, width: '100%', height: '100%' }}>
      {steps.map((step, i) => {
        const p = spring({ frame: frame - i * stagger, fps, stiffness: 140, damping: 16 });
        return (
          <div
            key={i}
            style={{
              flex: 1,
              boxSizing: 'border-box',
              padding: 32,
              borderRadius: 20,
              background: '#171c26',
              border: '1px solid rgba(255,255,255,0.08)',
              opacity: Math.min(1, p * 1.4),
              transform: `translateY(${(1 - p) * 48}px)`,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 14,
                background: accent,
                color: '#0e1116',
                font: '800 26px/52px ui-monospace, SFMono-Regular, Menlo, monospace',
                textAlign: 'center',
              }}
            >
              {i + 1}
            </div>
            <div style={{ fontSize: 38, fontWeight: 700, color: '#f4f1ea', lineHeight: 1.2 }}>{step.title}</div>
            <div style={{ fontSize: 25, color: '#a9b1c3', lineHeight: 1.55 }}>{step.body}</div>
          </div>
        );
      })}
    </div>
  );
}

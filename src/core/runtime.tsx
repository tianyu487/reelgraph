import { Component, createContext, useContext, type ReactNode } from 'react';

export interface FrameInfo {
  /** Current frame, counted from the moment this layer appears. */
  frame: number;
  fps: number;
  /** How many frames this layer stays on screen. */
  duration: number;
  /** Size of the layer box in video pixels. */
  width: number;
  height: number;
  videoWidth: number;
  videoHeight: number;
}

export const FrameContext = createContext<FrameInfo>({
  frame: 0,
  fps: 30,
  duration: 1,
  width: 0,
  height: 0,
  videoWidth: 0,
  videoHeight: 0,
});

/**
 * The only clock a video component may use. Do not use timers, CSS animations
 * or Date.now(): the exporter renders frame by frame, not in real time.
 */
export const useFrame = (): FrameInfo => useContext(FrameContext);

export class ErrorBoundary extends Component<
  { children: ReactNode; label: string },
  { error: string | null }
> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  componentDidUpdate(prev: { children: ReactNode }) {
    if (this.state.error && prev.children !== this.props.children) this.setState({ error: null });
  }

  render() {
    if (this.state.error) {
      return <Placeholder title={this.props.label} detail={this.state.error} />;
    }
    return this.props.children;
  }
}

export function Placeholder({ title, detail }: { title: string; detail?: string }) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        boxSizing: 'border-box',
        border: '2px dashed #ff6b5e',
        background: 'rgba(255,107,94,0.12)',
        color: '#ff6b5e',
        font: '500 20px/1.4 system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        padding: 12,
        overflow: 'hidden',
      }}
    >
      <div>{title}</div>
      {detail && <div style={{ fontSize: 14, opacity: 0.8, marginTop: 4 }}>{detail}</div>}
    </div>
  );
}

/**
 * A diagram as a layer: drawn at the diagram time t = from + speed × frame / fps
 * (the layer's `time`), with parameter values from the layer's keyframes, scaled
 * to the layer box. The same scene the static export writes, as React elements.
 */
import { gradientDefs } from './gradient';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useFrame } from '../runtime';
import { buildScene, compileDiagram, type CompiledDiagram, type Item } from './build';
import { isPrepared, prepareDiagram } from './index';
import { layerProblems, timeAt, timingOf } from './layer';
import { paramsAt } from '../pose';
import type { Layer } from '../types';
import type { DiagramAsset } from './types';

/** Work the export page must wait for before taking a screenshot. */
const pending = new Set<Promise<unknown>>();
export async function diagramsSettled(): Promise<void> {
  while (pending.size) await Promise.all([...pending]);
}

const prepared = new WeakSet<object>();

/**
 * While editing, a diagram whose code is broken keeps showing its last valid
 * picture (with a note), so a half-typed expression does not blank the stage.
 * Exports turn this off: there a broken diagram must fail, not show old content.
 */
const lastValid = new Map<string, CompiledDiagram>();
let keepLastValid = true;
export function setKeepLastValid(on: boolean) {
  keepLastValid = on;
}

/** A raster image (see `imageSvg`): a nested viewport in image pixels, clipped to the box. */
export function ImageItemView({ image, opacity }: { image: NonNullable<Item['image']>; opacity?: number }) {
  const [bx, by, bw, bh] = image.box;
  const [ax, ay, aw, ah] = image.at;
  return (
    <svg x={bx} y={by} width={bw} height={bh} viewBox={image.view.join(' ')} preserveAspectRatio="none" overflow="hidden" opacity={opacity}>
      <image x={ax} y={ay} width={aw} height={ah} preserveAspectRatio="none" href={image.href} style={image.pixelated ? { imageRendering: 'pixelated' } : undefined} />
    </svg>
  );
}

function ItemView({ item }: { item: Item }) {
  const common = {
    transform: item.transform,
    fill: item.fill ?? 'none',
    stroke: item.stroke && item.stroke !== 'none' ? item.stroke : undefined,
    strokeWidth: item.stroke && item.stroke !== 'none' ? item.width : undefined,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeDasharray: item.dash,
    opacity: item.opacity,
    fillRule: item.fillRule,
  };
  if (item.image) return <ImageItemView image={item.image} opacity={common.opacity} />;
  if (item.icon) return <g dangerouslySetInnerHTML={{ __html: item.body ?? '' }} />;
  if (item.body !== undefined) return <g {...common} color={item.color} dangerouslySetInnerHTML={{ __html: item.body }} />;
  return <path d={item.d} {...common} />;
}

const errorStyle: CSSProperties = {
  width: '100%',
  height: '100%',
  boxSizing: 'border-box',
  padding: 8,
  overflow: 'hidden',
  background: '#fff4f2',
  border: '1px solid #d55e00',
  color: '#8a2c00',
  font: '12px/1.5 system-ui, sans-serif',
  whiteSpace: 'pre-wrap',
};

export function DiagramView({
  asset,
  id,
  layer,
  background = '#ffffff',
}: {
  asset: DiagramAsset;
  id?: string;
  layer?: Layer;
  background?: string;
}) {
  const { frame, fps } = useFrame();
  const fresh = useMemo(() => compileDiagram(asset), [asset]);
  const stale = fresh.errors.length && keepLastValid && id ? lastValid.get(id) : undefined;
  const compiled = stale ?? fresh;
  // fonts already loaded (another diagram, or on the server): draw at once, no empty first frame
  const [ready, setReady] = useState(() => prepared.has(compiled) || isPrepared(compiled));
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (prepared.has(compiled) || compiled.errors.length) return;
    let alive = true;
    const p = prepareDiagram(compiled)
      .then(() => {
        prepared.add(compiled);
        if (alive) setReady(true);
      })
      .catch((err) => alive && setLoadError(err instanceof Error ? err.message : String(err)));
    pending.add(p);
    void p.finally(() => pending.delete(p));
    return () => {
      alive = false;
    };
  }, [compiled]);

  if (ready && id && !compiled.errors.length && compiled === fresh) lastValid.set(id, compiled);
  if (compiled.errors.length) return <div style={errorStyle} data-reel-error="">{`图示有 ${compiled.errors.length} 处错误：\n${compiled.errors.slice(0, 6).join('\n')}`}</div>;
  if (loadError) return <div style={errorStyle} data-reel-error="">{loadError}</div>;
  if (!ready && !prepared.has(compiled) && !isPrepared(compiled)) return null;

  const driven = layer ? layerProblems(compiled, layer) : { errors: [], warnings: [] };
  if (driven.errors.length) return <div style={errorStyle} data-reel-error="">{`图示图层有 ${driven.errors.length} 处错误：\n${driven.errors.join('\n')}`}</div>;
  const t = timeAt(timingOf(asset, layer), frame, fps);
  const scene = buildScene(compiled, t, layer ? paramsAt(layer, frame) : {});
  return (
    <svg
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ display: 'block', background }}
      role="img"
      aria-label={asset.alt ?? asset.label}
    >
      {scene.items.some((i) => i.gradient) && <g dangerouslySetInnerHTML={{ __html: gradientDefs(scene.items) }} />}
      {scene.items.filter((i) => !i.aux).map((item, i) => (
        <ItemView key={i} item={item} />
      ))}
      {stale && (
        <text x={2} y={4} fontSize={3} fill="#d55e00">
          {`代码有 ${fresh.errors.length} 处错误，这里显示的是上一次有效的画面`}
        </text>
      )}
      {!stale && scene.errors.length > 0 && (
        <text x={2} y={4} fontSize={3} fill="#d55e00" data-reel-error="">
          {scene.errors[0]}
        </text>
      )}
    </svg>
  );
}

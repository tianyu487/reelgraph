import {
  createContext,
  memo,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type CSSProperties,
  type RefObject,
} from 'react';
import { clamp, easing } from './animate';
import { ErrorBoundary, FrameContext, Placeholder, useFrame, type FrameInfo } from './runtime';
import { captionBox, cueAt } from './captions';
import { fonts } from './fonts';
import { DiagramView } from './diagram/view';
import { poseAt } from './pose';
import { activeScenes, layerRange, mediaGain, mediaTime, sequenceEntries, totalFrames, trackRange } from './timeline';
import type {
  AnimPreset,
  Asset,
  CaptionsAsset,
  ComponentMap,
  Layer,
  LayerStyle,
  MediaOptions,
  Scene,
  TransitionType,
  VideoDoc,
} from './types';

/** The font text gets when its style names none: the bundled Noto Sans SC (see fonts.ts). */
export const DEFAULT_FONT = fonts.sans;

/**
 * How video and audio elements should behave where a scene is drawn.
 *
 * - Thumbnails and the exporter: not playing, not audible. Each element is
 *   simply parked on the frame that is being shown.
 * - Stage and preview: audible, and `playing` follows the play button.
 */
export const MediaContext = createContext<{ playing: boolean; audible: boolean }>({
  playing: false,
  audible: false,
});

/**
 * Keeps a media element on the timeline. The frame number stays the only
 * clock: while playing, the element runs freely and is pulled back when it
 * drifts; while paused (and during export) it is parked exactly on `time`.
 */
function useMediaSync(ref: RefObject<HTMLMediaElement | null>, time: number, gain: number) {
  const { playing, audible } = useContext(MediaContext);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.dataset.time = String(time); // the exporter checks the element really got here
    el.muted = !audible;
    el.volume = clamp(gain);
    if (playing) {
      if (Math.abs(el.currentTime - time) > 0.25) el.currentTime = time;
      if (el.paused) el.play().catch(() => undefined); // blocked autoplay: stay silent, keep drawing
    } else {
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - time) > 0.0005) el.currentTime = time;
    }
  });
}

/** Layers back to front. */
export function orderedLayers(scene: Scene): [string, Layer][] {
  return Object.entries(scene.layers)
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (a.entry[1].z ?? 0) - (b.entry[1].z ?? 0) || a.index - b.index)
    .map((x) => x.entry);
}

function presetStyle(preset: AnimPreset | undefined, t: number): { opacity: number; transform: string } {
  switch (preset) {
    case 'fade':
      return { opacity: t, transform: '' };
    case 'fadeUp':
      return { opacity: t, transform: `translateY(${(1 - t) * 40}px)` };
    case 'fadeDown':
      return { opacity: t, transform: `translateY(${(t - 1) * 40}px)` };
    case 'scale':
      return { opacity: t, transform: `scale(${0.82 + 0.18 * t})` };
    case 'slideLeft':
      return { opacity: t, transform: `translateX(${(1 - t) * 90}px)` };
    case 'slideRight':
      return { opacity: t, transform: `translateX(${(t - 1) * 90}px)` };
    default:
      return { opacity: 1, transform: '' };
  }
}

const VALIGN = { top: 'flex-start', middle: 'center', bottom: 'flex-end' } as const;

function boxStyle(style: LayerStyle): CSSProperties {
  return {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    background: style.background,
    borderRadius: style.radius,
    padding: style.padding,
  };
}

function VideoElement({ src, style, media }: { src: string; style: LayerStyle; media?: MediaOptions }) {
  const { frame, fps, duration } = useFrame();
  const ref = useRef<HTMLVideoElement>(null);
  useMediaSync(ref, mediaTime(media, frame, fps), mediaGain(media, frame, duration, fps));
  return (
    <video
      ref={ref}
      src={src}
      playsInline
      preload="auto"
      style={{ ...boxStyle(style), display: 'block', objectFit: style.fit ?? 'cover' }}
    />
  );
}

/** Seconds into the subtitles for the frame being drawn: the middle of the frame, like media. */
const captionTime = (media: MediaOptions | undefined, frame: number, fps: number) => mediaTime(media, frame, fps);

/**
 * The subtitle line for the current frame, in the box of its layer or track.
 * Unlike a text layer, the background hugs the words instead of filling the box.
 */
function CaptionElement({ asset, style, media }: { asset: CaptionsAsset; style: LayerStyle; media?: MediaOptions }) {
  const { frame, fps } = useFrame();
  const cue = cueAt(asset, captionTime(media, frame, fps));
  if (!cue) return null;
  const fontSize = style.fontSize ?? 36;
  const padding = style.padding ?? Math.round(fontSize * 0.28);
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: VALIGN[style.valign ?? 'bottom'],
        textAlign: style.align ?? 'center',
        fontFamily: style.fontFamily ?? DEFAULT_FONT,
        fontSize,
        fontWeight: style.fontWeight ?? 600,
        lineHeight: style.lineHeight ?? 1.35,
        letterSpacing: style.letterSpacing,
        color: style.color ?? '#ffffff',
      }}
    >
      <div>
        <span
          style={{
            display: 'inline-block',
            whiteSpace: 'pre-wrap',
            overflowWrap: 'break-word',
            maxWidth: '100%',
            boxSizing: 'border-box',
            padding: `${padding}px ${padding * 2}px`,
            borderRadius: style.radius ?? 8,
            background: style.background ?? 'rgba(0, 0, 0, 0.62)',
          }}
        >
          {cue.text}
        </span>
      </div>
    </div>
  );
}

/** A sound. Only exists where it can be heard; the exporter mixes sound separately. */
function AudioElement({
  src,
  media,
  frame,
  duration,
  fps,
}: {
  src: string;
  media?: MediaOptions;
  frame: number;
  duration: number;
  fps: number;
}) {
  const { audible } = useContext(MediaContext);
  const ref = useRef<HTMLAudioElement>(null);
  useMediaSync(ref, mediaTime(media, frame, fps), mediaGain(media, frame, duration, fps));
  if (!audible) return null;
  return <audio ref={ref} src={src} preload="auto" />;
}

function AssetView({
  asset,
  assetId,
  layer,
  style,
  media,
  components,
}: {
  asset: Asset;
  assetId?: string;
  layer?: Layer;
  style: LayerStyle;
  media?: MediaOptions;
  components: ComponentMap;
}) {
  if (asset.type === 'text') {
    return (
      <div
        style={{
          ...boxStyle(style),
          display: 'flex',
          flexDirection: 'column',
          justifyContent: VALIGN[style.valign ?? 'top'],
          textAlign: style.align ?? 'left',
          whiteSpace: 'pre-wrap',
          overflowWrap: 'break-word',
          fontFamily: style.fontFamily ?? DEFAULT_FONT,
          fontSize: style.fontSize ?? 48,
          fontWeight: style.fontWeight ?? 500,
          lineHeight: style.lineHeight ?? 1.25,
          letterSpacing: style.letterSpacing,
          color: style.color ?? '#ffffff',
        }}
      >
        <div>{asset.text}</div>
      </div>
    );
  }
  if (asset.type === 'image') {
    if (!asset.src) return <Placeholder title="图片为空" />;
    return (
      <img
        src={asset.src}
        alt=""
        draggable={false}
        style={{ ...boxStyle(style), display: 'block', objectFit: style.fit ?? 'contain' }}
      />
    );
  }
  if (asset.type === 'video') {
    if (!asset.src) return <Placeholder title="视频为空" />;
    return <VideoElement src={asset.src} style={style} media={media} />;
  }
  if (asset.type === 'audio') return null;
  if (asset.type === 'captions') return <CaptionElement asset={asset} style={style} media={media} />;
  if (asset.type === 'diagram') {
    return (
      <div style={boxStyle(style)}>
        <ErrorBoundary label="图示出错">
          <DiagramView asset={asset} id={assetId} layer={layer} background={style.background ?? '#ffffff'} />
        </ErrorBoundary>
      </div>
    );
  }

  const Comp = components[asset.component];
  if (!Comp) return <Placeholder title={`未找到组件 ${asset.component}`} detail="请在 video.tsx 的 components 中注册" />;
  return (
    <div style={{ ...boxStyle(style), fontFamily: DEFAULT_FONT, overflow: style.radius ? 'hidden' : undefined }}>
      <ErrorBoundary label={`组件 ${asset.component} 出错`}>
        <Comp {...asset.props} />
      </ErrorBoundary>
    </div>
  );
}

interface LayerViewProps {
  id: string;
  layer: Layer;
  asset: Asset;
  frame: number;
  start: number;
  duration: number;
  doc: VideoDoc;
  components: ComponentMap;
}

const LayerView = memo(function LayerView(p: LayerViewProps) {
  const { layer } = p;
  const local = p.frame - p.start;
  const pose = poseAt(layer, local);
  const n = Math.max(1, Math.min(layer.animFrames ?? 15, Math.floor(p.duration / 2)));
  const enter = presetStyle(layer.enter, easing.outCubic(clamp(local / n)));
  const exit = presetStyle(layer.exit, easing.outCubic(clamp((p.duration - 1 - local) / n)));

  const info = useMemo<FrameInfo>(
    () => ({
      frame: local,
      fps: p.doc.fps,
      duration: p.duration,
      width: pose.w,
      height: pose.h,
      videoWidth: p.doc.width,
      videoHeight: p.doc.height,
    }),
    [local, p.doc.fps, p.duration, pose.w, pose.h, p.doc.width, p.doc.height],
  );
  const turn = [pose.rotation ? `rotate(${pose.rotation}deg)` : '', pose.scale !== 1 ? `scale(${pose.scale})` : '']
    .join(' ')
    .trim();

  return (
    <div
      data-layer={p.id}
      style={{
        position: 'absolute',
        left: pose.x,
        top: pose.y,
        width: pose.w,
        height: pose.h,
        transform: turn || undefined,
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          opacity: pose.opacity * enter.opacity * exit.opacity,
          transform: `${enter.transform} ${exit.transform}`.trim() || undefined,
        }}
      >
        <FrameContext.Provider value={info}>
          <AssetView asset={p.asset} assetId={layer.asset} layer={layer} style={layer.style ?? {}} media={layer.media} components={p.components} />
        </FrameContext.Provider>
      </div>
    </div>
  );
});

/** One scene at one frame, drawn at the video's native pixel size. */
export function SceneView({
  doc,
  sceneId,
  frame,
  components,
}: {
  doc: VideoDoc;
  sceneId: string;
  frame: number;
  components: ComponentMap;
}) {
  const scene = doc.scenes[sceneId];
  if (!scene) return null;
  return (
    <div
      style={{
        position: 'relative',
        width: doc.width,
        height: doc.height,
        overflow: 'hidden',
        background: scene.background ?? '#000000',
        // Anything a component draws inherits the bundled font too.
        fontFamily: DEFAULT_FONT,
      }}
    >
      {orderedLayers(scene).map(([id, layer]) => {
        const asset = doc.assets[layer.asset];
        if (!asset) return null;
        const { start, duration } = layerRange(scene, layer);
        if (frame < start || frame >= start + duration) return null;
        if (asset.type === 'audio') {
          if (!asset.src) return null;
          return (
            <AudioElement
              key={id}
              src={asset.src}
              media={layer.media}
              frame={frame - start}
              duration={duration}
              fps={doc.fps}
            />
          );
        }
        return (
          <LayerView
            key={id}
            id={id}
            layer={layer}
            asset={asset}
            frame={frame}
            start={start}
            duration={duration}
            doc={doc}
            components={components}
          />
        );
      })}
    </div>
  );
}

/**
 * The whole-video sound tracks at a frame of the whole video. Draws nothing;
 * place it next to a SceneView or VideoView inside an audible MediaContext.
 */
export function Soundtrack({ doc, frame }: { doc: VideoDoc; frame: number }) {
  const total = totalFrames(doc);
  return (
    <>
      {Object.entries(doc.tracks ?? {}).map(([id, track]) => {
        const asset = doc.assets[track.asset];
        if (asset?.type !== 'audio' || !asset.src || total === 0) return null;
        const { start, duration } = trackRange(track, total);
        if (frame < start || frame >= start + duration) return null;
        return (
          <AudioElement key={id} src={asset.src} media={track.media} frame={frame - start} duration={duration} fps={doc.fps} />
        );
      })}
    </>
  );
}

/**
 * The whole-video subtitle tracks at a frame of the whole video, drawn over
 * the full frame. Goes above the scenes, so subtitles stay put during transitions.
 */
export function CaptionTracks({ doc, frame }: { doc: VideoDoc; frame: number }) {
  const total = totalFrames(doc);
  return (
    <>
      {Object.entries(doc.tracks ?? {}).map(([id, track]) => {
        const asset = doc.assets[track.asset];
        if (asset?.type !== 'captions' || total === 0) return null;
        const { start, duration } = trackRange(track, total);
        if (frame < start || frame >= start + duration) return null;
        const box = captionBox(doc, track);
        const info: FrameInfo = {
          frame: frame - start,
          fps: doc.fps,
          duration,
          width: box.w,
          height: box.h,
          videoWidth: doc.width,
          videoHeight: doc.height,
        };
        return (
          <div key={id} data-track={id} style={{ position: 'absolute', left: box.x, top: box.y, width: box.w, height: box.h }}>
            <FrameContext.Provider value={info}>
              <CaptionElement asset={asset} style={track.style ?? {}} media={track.media} />
            </FrameContext.Provider>
          </div>
        );
      })}
    </>
  );
}

/** Frame of the whole video at which a frame of one scene plays, or null for a draft scene. */
export function globalFrame(doc: VideoDoc, sceneId: string, frame: number): number | null {
  const entry = sequenceEntries(doc).find((e) => e.id === sceneId);
  return entry ? entry.start + frame : null;
}

/**
 * How the outgoing and the incoming scene are drawn at a point of a transition.
 * `p` runs from 0 (only the outgoing scene) to 1 (only the incoming one).
 */
function transitionStyles(
  type: TransitionType | null,
  p: number,
  width: number,
  height: number,
): { outgoing: CSSProperties; incoming: CSSProperties } {
  const e = easing.inOutCubic(clamp(p));
  switch (type) {
    case 'fade':
      // The outgoing scene stays opaque underneath, so the mix is exactly out*(1-p) + in*p.
      return { outgoing: {}, incoming: { opacity: p } };
    case 'fadeBlack':
      return { outgoing: { opacity: clamp(1 - 2 * p) }, incoming: { opacity: clamp(2 * p - 1) } };
    case 'slideLeft':
      return {
        outgoing: { transform: `translateX(${-e * width}px)` },
        incoming: { transform: `translateX(${(1 - e) * width}px)` },
      };
    case 'slideRight':
      return {
        outgoing: { transform: `translateX(${e * width}px)` },
        incoming: { transform: `translateX(${(e - 1) * width}px)` },
      };
    case 'slideUp':
      return {
        outgoing: { transform: `translateY(${-e * height}px)` },
        incoming: { transform: `translateY(${(1 - e) * height}px)` },
      };
    case 'slideDown':
      return {
        outgoing: { transform: `translateY(${e * height}px)` },
        incoming: { transform: `translateY(${(e - 1) * height}px)` },
      };
    case 'wipe':
      return { outgoing: {}, incoming: { clipPath: `inset(0 ${(1 - e) * 100}% 0 0)` } };
    case 'zoom':
      return {
        outgoing: { transform: `scale(${1 + 0.12 * e})` },
        incoming: { opacity: p, transform: `scale(${0.88 + 0.12 * e})` },
      };
    default:
      return { outgoing: {}, incoming: {} };
  }
}

/**
 * The whole video at one frame. Normally that is one scene; during a
 * transition the outgoing and the incoming scene are both drawn, each at its
 * own frame, and combined.
 */
export function VideoView({ doc, frame, components }: { doc: VideoDoc; frame: number; components: ComponentMap }) {
  const active = activeScenes(doc, frame);
  const incoming = active.length > 1 ? active[active.length - 1] : null;
  const styles = incoming
    ? transitionStyles(incoming.entry.transition, (incoming.frame + 0.5) / incoming.entry.overlap, doc.width, doc.height)
    : null;
  return (
    <>
      <div style={{ position: 'relative', width: doc.width, height: doc.height, overflow: 'hidden', background: '#000' }}>
        {/* One wrapper per scene, keyed by id: a scene keeps its elements (and its videos) when the other one leaves. */}
        {active.map(({ entry, frame: local }) => (
          <div
            key={entry.id}
            style={{
              position: 'absolute',
              inset: 0,
              ...(styles ? (entry.id === incoming!.entry.id ? styles.incoming : styles.outgoing) : {}),
            }}
          >
            <SceneView doc={doc} sceneId={entry.id} frame={local} components={components} />
          </div>
        ))}
        <CaptionTracks doc={doc} frame={frame} />
      </div>
      <Soundtrack doc={doc} frame={frame} />
    </>
  );
}

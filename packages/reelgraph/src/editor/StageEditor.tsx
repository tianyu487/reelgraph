/**
 * The stage: one scene at one frame, drawn by the same code the exporter uses,
 * with handles on top for moving, resizing and rotating layers by hand.
 * Several layers can be selected (Shift-click or drag a box) and moved together.
 */
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { captionBox } from '../core/captions';
import { keyframeList, poseAt } from '../core/pose';
import { formatTime, layerRange, totalFrames, trackRange } from '../core/timeline';
import { CaptionTracks, globalFrame, MediaContext, orderedLayers, SceneView, Soundtrack } from '../core/view';
import { cx } from './fields';
import {
  bounds,
  cornerScale,
  contains,
  coversFrame,
  drawnBox,
  intersects,
  rotate,
  rotateAbout,
  scaleAbout,
  union,
  type Box,
} from './geometry';
import {
  checkpoint,
  groupMembers,
  layerFrame,
  openDiagram,
  openScene,
  select,
  selectedLayerIds,
  selectLayers,
  setFrame,
  setPlaying,
  toggleLayerSelection,
  unlocked,
  updateLayerPose,
  updateLayersPose,
  updateTrack,
  useEditor,
} from './store';
import { Timeline } from './Timeline';
import { usePlayback } from './usePlayback';
import { tr } from './i18n';

interface Guide {
  axis: 'x' | 'y';
  at: number;
}

const HANDLES: [number, number][] = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];
// Indexed by direction in 45° steps, clockwise from "pointing right".
const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
const MIN_SIZE = 8;

/** Pull a moving box onto the frame's edges and centre lines when it gets close. */
function snapMove(box: Box, x: number, y: number, W: number, H: number, tolerance: number) {
  const guides: Guide[] = [];
  const snapAxis = (pos: number, size: number, total: number, axis: 'x' | 'y') => {
    const targets = [0, total / 2, total];
    const points = [pos, pos + size / 2, pos + size];
    let best: { delta: number; at: number } | null = null;
    for (const t of targets) {
      for (const p of points) {
        const delta = t - p;
        if (Math.abs(delta) <= tolerance && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, at: t };
      }
    }
    if (best) guides.push({ axis, at: best.at });
    return pos + (best?.delta ?? 0);
  };
  return { x: snapAxis(x, box.w, W, 'x'), y: snapAxis(y, box.h, H, 'y'), guides };
}

/**
 * New box after dragging a resize handle: the opposite corner or edge stays
 * where it is, also when the box is rotated. `sx`/`sy` say which handle (-1, 0, 1).
 */
function resizeBox(orig: Box, angle: number, [sx, sy]: [number, number], dx: number, dy: number): Box {
  const [lx, ly] = rotate(dx, dy, -angle);
  const w = Math.max(MIN_SIZE, orig.w + sx * lx);
  const h = Math.max(MIN_SIZE, orig.h + sy * ly);
  const [ax, ay] = rotate((-sx * orig.w) / 2, (-sy * orig.h) / 2, angle);
  const [bx, by] = rotate((sx * w) / 2, (sy * h) / 2, angle);
  const cx0 = orig.x + orig.w / 2 + ax + bx;
  const cy0 = orig.y + orig.h / 2 + ay + by;
  return { x: cx0 - w / 2, y: cy0 - h / 2, w, h };
}

function ResizeHandles({
  rotation,
  onStart,
}: {
  rotation: number;
  onStart: (e: ReactPointerEvent, handle: [number, number]) => void;
}) {
  return (
    <>
      {HANDLES.map(([sx, sy], i) => {
        const base = sy === 0 ? 0 : sx === 0 ? 2 : sx === sy ? 1 : 3;
        const turn = Math.round(rotation / 45);
        return (
          <div
            key={i}
            className="handle-resize"
            style={{ left: `${(sx + 1) * 50}%`, top: `${(sy + 1) * 50}%`, cursor: CURSORS[(((base + turn) % 4) + 4) % 4] }}
            onPointerDown={(e) => onStart(e, [sx, sy])}
          />
        );
      })}
    </>
  );
}

function SceneTabs() {
  const doc = useEditor((s) => s.doc);
  const sceneId = useEditor((s) => s.sceneId);
  const ids = [...doc.sequence, ...Object.keys(doc.scenes).filter((id) => !doc.sequence.includes(id))];
  return (
    <div className="scene-tabs">
      {ids.map((id) => {
        const order = doc.sequence.indexOf(id);
        return (
          <button key={id} className={cx('scene-tab', id === sceneId && 'is-active')} onClick={() => openScene(id)}>
            <span className="scene-tab-index">{order >= 0 ? order + 1 : tr("草稿")}</span>
            {doc.scenes[id].label ?? id}
          </button>
        );
      })}
    </div>
  );
}

export function StageEditor() {
  const doc = useEditor((s) => s.doc);
  const components = useEditor((s) => s.components);
  const sceneId = useEditor((s) => s.sceneId);
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const selection = useEditor((s) => s.selection);
  const scene = doc.scenes[sceneId];

  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<Box | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => {
      const s = Math.min((el.clientWidth - 56) / doc.width, (el.clientHeight - 56) / doc.height);
      setScale(Math.max(0.05, s));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc.width, doc.height]);

  usePlayback({
    playing,
    total: scene?.duration ?? 1,
    fps: doc.fps,
    getFrame: () => useEditor.getState().frame,
    setFrame,
  });

  if (!scene) {
    return <div className="empty">{tr("还没有场景。回到「流程」画布添加一个场景。")}</div>;
  }

  const selectedIds = selectedLayerIds(selection, sceneId);
  const single = selectedIds.length === 1 ? selectedIds[0] : null;
  const layers = orderedLayers(scene);
  const whole = globalFrame(doc, sceneId, frame);

  /** Where a layer is at the playhead (clamped to the time it is on screen). */
  const poseNow = (id: string) => poseAt(scene.layers[id], layerFrame(useEditor.getState(), sceneId, id));

  /** Layers that have a box on the stage at this frame, with that box. */
  const onStage = layers.flatMap(([id, layer]) => {
    if (doc.assets[layer.asset]?.type === 'audio') return [];
    const { start, duration } = layerRange(scene, layer);
    const visible = frame >= start && frame < start + duration;
    const pose = poseAt(layer, Math.max(0, Math.min(duration - 1, frame - start)));
    // A layer that covers the whole frame is a background: it is under everything you might want
    // to box-select, so dragging on it draws a selection box instead of moving it (click still selects it).
    const background = coversFrame(pose, doc.width, doc.height);
    return [{ id, visible, pose, background, locked: !!layer.locked }];
  });

  /** Runs `onMove` with the pointer's travel in video pixels until the button is released. */
  const track = (e: ReactPointerEvent, onMove: (dx: number, dy: number, ev: PointerEvent) => void, onEnd?: (moved: boolean) => void) => {
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved) {
        if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 3) return;
        moved = true;
        checkpoint();
      }
      onMove((ev.clientX - startX) / scale, (ev.clientY - startY) / scale, ev);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setGuides([]);
      onEnd?.(moved);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const startLayerDrag = (e: ReactPointerEvent, layerId: string, mode: 'move' | 'rotate' | [number, number]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    // Alt picks one member of a group on its own.
    if (mode === 'move' && e.shiftKey) return toggleLayerSelection(sceneId, layerId, e.altKey);

    // Dragging one of several selected layers moves them all. Otherwise a layer is picked
    // together with its group. Locked layers are only selected, never moved.
    const current = selectedLayerIds(useEditor.getState().selection, sceneId);
    const picked =
      mode !== 'move' || e.altKey
        ? [layerId]
        : current.length > 1 && current.includes(layerId)
          ? current
          : groupMembers(scene, layerId);
    if (picked.length === 1) select({ kind: 'layer', sceneId, layerId });
    else if (picked !== current) selectLayers(sceneId, picked);
    const ids = unlocked(scene, picked);
    if (!ids.includes(layerId)) return;

    // Everything is measured on the boxes as drawn at the playhead, so animated and scaled layers
    // behave like still ones. The result is written at the playhead (see updateLayersPose).
    const poses = ids.filter((id) => doc.assets[scene.layers[id].asset]?.type !== 'audio').map((id) => ({ id, pose: poseNow(id) }));
    const pose = poses.find((p) => p.id === layerId)!.pose;

    if (mode === 'move') {
      const group = union(poses.map((p) => bounds(p.pose)));
      // A selected layer is drawn above the others so its handles stay reachable, which also
      // puts it over layers stacked above it (a selected full-frame background covers them all).
      // So a click on it without moving picks the topmost layer stacked above it at that point.
      const wasSelected = current.includes(layerId);
      const rect = frameRef.current!.getBoundingClientRect();
      const at = { x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale };
      const altKey = e.altKey;
      const pickAbove = () => {
        const index = onStage.findIndex((l) => l.id === layerId);
        const above = onStage
          .slice(index + 1)
          .reverse()
          .find((l) => l.visible && !l.locked && contains(drawnBox(l.pose), at));
        if (!above) return;
        const members = altKey ? [above.id] : groupMembers(scene, above.id);
        if (members.length === 1) select({ kind: 'layer', sceneId, layerId: above.id });
        else selectLayers(sceneId, members);
      };
      return track(
        e,
        (dx, dy, ev) => {
        const to = ev.altKey
          ? { x: group.x + dx, y: group.y + dy, guides: [] }
          : snapMove(group, group.x + dx, group.y + dy, doc.width, doc.height, 6 / scale);
        setGuides(to.guides);
        updateLayersPose(
          sceneId,
          Object.fromEntries(
            poses.map((p) => [p.id, { x: Math.round(p.pose.x + to.x - group.x), y: Math.round(p.pose.y + to.y - group.y) }]),
          ),
          { history: false },
        );
        },
        (moved) => {
          if (!moved && wasSelected) pickAbove();
        },
      );
    }

    const orig = drawnBox(pose);
    if (mode === 'rotate') {
      const rect = frameRef.current!.getBoundingClientRect();
      const centre = { x: rect.left + (orig.x + orig.w / 2) * scale, y: rect.top + (orig.y + orig.h / 2) * scale };
      return track(e, (_dx, _dy, ev) => {
        let deg = (Math.atan2(ev.clientY - centre.y, ev.clientX - centre.x) * 180) / Math.PI + 90;
        deg = ((deg + 540) % 360) - 180;
        if (ev.shiftKey) deg = Math.round(deg / 15) * 15;
        else if (Math.abs(deg) < 2) deg = 0;
        updateLayerPose(sceneId, layerId, { rotation: Math.round(deg) }, { history: false });
      });
    }

    track(e, (dx, dy) => {
      const drawn = resizeBox(orig, pose.rotation, mode, dx, dy);
      const w = drawn.w / pose.scale;
      const h = drawn.h / pose.scale;
      updateLayerPose(
        sceneId,
        layerId,
        {
          x: Math.round(drawn.x + drawn.w / 2 - w / 2),
          y: Math.round(drawn.y + drawn.h / 2 - h / 2),
          w: Math.round(w),
          h: Math.round(h),
        },
        { history: false },
      );
    });
  };

  /**
   * Scaling or turning a multiple selection as one. Corner handles scale it
   * proportionally around the opposite corner; the round handle turns it
   * around its centre (Shift: 15° steps). Locked layers stay out of it.
   */
  const startGroupTransform = (e: ReactPointerEvent, mode: 'rotate' | [number, number]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    const ids = unlocked(scene, selectedLayerIds(useEditor.getState().selection, sceneId)).filter(
      (id) => doc.assets[scene.layers[id].asset]?.type !== 'audio',
    );
    if (ids.length === 0) return;
    const items = ids.map((id) => ({ id, pose: poseNow(id) }));
    const box = union(items.map((i) => bounds(i.pose)));
    const rect = frameRef.current!.getBoundingClientRect();
    const toVideo = (ev: { clientX: number; clientY: number }) => ({
      x: (ev.clientX - rect.left) / scale,
      y: (ev.clientY - rect.top) / scale,
    });
    const round = (change: Record<string, number>) =>
      Object.fromEntries(Object.entries(change).map(([k, v]) => [k, k === 'x' || k === 'y' ? Math.round(v) : v]));

    if (mode === 'rotate') {
      const ox = box.x + box.w / 2;
      const oy = box.y + box.h / 2;
      const start = toVideo(e);
      const a0 = Math.atan2(start.y - oy, start.x - ox);
      return track(e, (_dx, _dy, ev) => {
        const p = toVideo(ev);
        let deg = ((Math.atan2(p.y - oy, p.x - ox) - a0) * 180) / Math.PI;
        deg = ev.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg * 10) / 10;
        updateLayersPose(
          sceneId,
          Object.fromEntries(items.map((i) => [i.id, round(rotateAbout(i.pose, ox, oy, deg))])),
          { history: false },
        );
      });
    }

    const [sx, sy] = mode;
    const anchor = { x: sx > 0 ? box.x : box.x + box.w, y: sy > 0 ? box.y : box.y + box.h };
    const corner = { x: sx > 0 ? box.x + box.w : box.x, y: sy > 0 ? box.y + box.h : box.y };
    track(e, (_dx, _dy, ev) => {
      const k = cornerScale(anchor, corner, toVideo(ev));
      updateLayersPose(
        sceneId,
        Object.fromEntries(items.map((i) => [i.id, round(scaleAbout(i.pose, anchor.x, anchor.y, k))])),
        { history: false },
      );
    });
  };

  /** Whole-video subtitles have a box too. It belongs to the track, so it is the same in every scene. */
  const startTrackDrag = (e: ReactPointerEvent, trackId: string, mode: 'move' | [number, number]) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    select({ kind: 'track', id: trackId });
    const orig = captionBox(doc, doc.tracks![trackId]);
    track(e, (dx, dy, ev) => {
      let next: Box;
      if (mode === 'move') {
        const to = ev.altKey
          ? { x: orig.x + dx, y: orig.y + dy, guides: [] }
          : snapMove(orig, orig.x + dx, orig.y + dy, doc.width, doc.height, 6 / scale);
        setGuides(to.guides);
        next = { ...orig, x: to.x, y: to.y };
      } else {
        next = resizeBox(orig, 0, mode, dx, dy);
      }
      updateTrack(
        trackId,
        { x: Math.round(next.x), y: Math.round(next.y), w: Math.round(next.w), h: Math.round(next.h) },
        { history: false },
      );
    });
  };

  /**
   * Dragging on empty stage (or on a background layer) draws a box and selects what it touches.
   * A plain click selects the scene, or whatever `onClick` says.
   */
  const startMarquee = (e: ReactPointerEvent, onClick?: () => void) => {
    if (e.button !== 0 || (!onClick && e.target !== e.currentTarget)) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    const rect = frameRef.current!.getBoundingClientRect();
    const x0 = (e.clientX - rect.left) / scale;
    const y0 = (e.clientY - rect.top) / scale;
    const keep = e.shiftKey ? selectedLayerIds(useEditor.getState().selection, sceneId) : [];
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) < 4) return;
      moved = true;
      const x1 = (ev.clientX - rect.left) / scale;
      const y1 = (ev.clientY - rect.top) / scale;
      const box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      setMarquee(box);
      const hit = onStage
        .filter((l) => l.visible && !l.background && !l.locked && intersects(bounds(l.pose), box))
        .flatMap((l) => groupMembers(scene, l.id));
      selectLayers(sceneId, [...hit.reverse(), ...keep]);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (moved) return;
      if (onClick) onClick();
      else if (!e.shiftKey) select({ kind: 'scene', id: sceneId });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const focusText = (layerId: string) => {
    const assetId = scene.layers[layerId].asset;
    if (doc.assets[assetId]?.type === 'diagram') return openDiagram(assetId, { sceneId, layerId });
    if (doc.assets[assetId]?.type !== 'text') return;
    requestAnimationFrame(() => {
      const el = document.getElementById('inspector-text') as HTMLTextAreaElement | null;
      el?.focus();
      el?.select();
    });
  };

  // The route of the selected layer's centre through its keyframes.
  const selectedLayer = single ? scene.layers[single] : undefined;
  const path = selectedLayer
    ? keyframeList(selectedLayer).map((k) => {
        const at = poseAt(selectedLayer, k.frame);
        return { frame: k.frame, x: (at.x + at.w / 2) * scale, y: (at.y + at.h / 2) * scale };
      })
    : [];
  const pathStart = selectedLayer ? layerRange(scene, selectedLayer).start : 0;

  const group =
    selectedIds.length > 1 ? union(onStage.filter((l) => selectedIds.includes(l.id)).map((l) => bounds(l.pose))) : null;

  // Subtitle tracks that are showing at this point of the whole video.
  const total = totalFrames(doc);
  const subtitleTracks = Object.entries(doc.tracks ?? {}).flatMap(([id, t]) => {
    if (whole === null || doc.assets[t.asset]?.type !== 'captions') return [];
    const range = trackRange(t, total);
    return whole >= range.start && whole < range.start + range.duration ? [{ id, box: captionBox(doc, t) }] : [];
  });
  const selectedTrack = selection?.kind === 'track' ? selection.id : null;

  return (
    <div className="stage-view">
      <SceneTabs />
      <div className="stage-wrap" ref={wrapRef} onPointerDown={(e) => startMarquee(e)}>
        <div
          className="stage-frame"
          ref={frameRef}
          style={{ width: doc.width * scale, height: doc.height * scale }}
          onPointerDown={(e) => startMarquee(e)}
        >
          <div
            className="stage-scaled"
            style={{ transform: `scale(${scale})`, width: doc.width, height: doc.height }}
          >
            <MediaContext.Provider value={{ playing, audible: true }}>
              <SceneView doc={doc} sceneId={sceneId} frame={frame} components={components} />
              {/* Whole-video music and subtitles, at the point where this scene sits in the sequence. */}
              {whole !== null && <Soundtrack doc={doc} frame={whole} />}
              {whole !== null && <CaptionTracks doc={doc} frame={whole} />}
            </MediaContext.Provider>
          </div>

          {onStage.map(({ id, visible, pose, background, locked }) => {
            const selected = selectedIds.includes(id);
            // A locked layer cannot be picked on the stage; it shows only when picked on the timeline.
            if ((!visible || locked) && !selected) return null;
            const box = drawnBox(pose);
            return (
              <div
                key={id}
                className={cx(
                  'hit',
                  selected && 'is-selected',
                  !visible && 'is-hidden',
                  background && !selected && 'is-background',
                  locked && 'is-locked',
                )}
                style={{
                  left: box.x * scale,
                  top: box.y * scale,
                  width: box.w * scale,
                  height: box.h * scale,
                  transform: box.rotation ? `rotate(${box.rotation}deg)` : undefined,
                }}
                onPointerDown={(e) =>
                  background && !selected
                    ? startMarquee(e, () => (e.shiftKey ? toggleLayerSelection(sceneId, id) : select({ kind: 'layer', sceneId, layerId: id })))
                    : startLayerDrag(e, id, 'move')
                }
                onDoubleClick={() => focusText(id)}
              >
                {id === single && locked && <div className="hit-label">{id} {tr("· 已锁定")}</div>}
                {id === single && !locked && (
                  <>
                    <div className="hit-label">
                      {id}
                      {!visible && tr(" · 当前帧不可见")}
                    </div>
                    <div className="rotate-stem" />
                    <div className="rotate-handle" title={tr("旋转（按住 Shift 以 15° 吸附）")} onPointerDown={(e) => startLayerDrag(e, id, 'rotate')} />
                    <ResizeHandles rotation={box.rotation} onStart={(e, handle) => startLayerDrag(e, id, handle)} />
                  </>
                )}
              </div>
            );
          })}

          {subtitleTracks.map(({ id, box }) => (
            <div
              key={`track:${id}`}
              className={cx('hit hit-track', id === selectedTrack && 'is-selected')}
              style={{ left: box.x * scale, top: box.y * scale, width: box.w * scale, height: box.h * scale }}
              onPointerDown={(e) => startTrackDrag(e, id, 'move')}
              title={tr("整片字幕的显示区域：在所有场景里位置相同")}
            >
              {id === selectedTrack && (
                <>
                  <div className="hit-label">{tr("字幕 ·")} {id}</div>
                  <ResizeHandles rotation={0} onStart={(e, handle) => startTrackDrag(e, id, handle)} />
                </>
              )}
            </div>
          ))}

          {group && (
            <div
              className="group-box"
              style={{ left: group.x * scale, top: group.y * scale, width: group.w * scale, height: group.h * scale }}
            >
              <div className="hit-label">{selectedIds.length} {tr("个图层")}</div>
              {unlocked(scene, selectedIds).length > 0 && (
                <>
                  <div className="rotate-stem" />
                  <div
                    className="rotate-handle group-handle"
                    title={tr("整体旋转（按住 Shift 以 15° 吸附）")}
                    onPointerDown={(e) => startGroupTransform(e, 'rotate')}
                  />
                  {(
                    [
                      [-1, -1],
                      [1, -1],
                      [1, 1],
                      [-1, 1],
                    ] as [number, number][]
                  ).map(([sx, sy]) => (
                    <div
                      key={`${sx}${sy}`}
                      className="handle-resize group-handle"
                      title={tr("等比缩放整组")}
                      style={{ left: `${(sx + 1) * 50}%`, top: `${(sy + 1) * 50}%`, cursor: sx === sy ? 'nwse-resize' : 'nesw-resize' }}
                      onPointerDown={(e) => startGroupTransform(e, [sx, sy])}
                    />
                  ))}
                </>
              )}
            </div>
          )}

          {marquee && (
            <div
              className="marquee"
              style={{ left: marquee.x * scale, top: marquee.y * scale, width: marquee.w * scale, height: marquee.h * scale }}
            />
          )}

          {path.length > 1 && (
            <svg className="motion-path" width={doc.width * scale} height={doc.height * scale}>
              <polyline points={path.map((p) => `${p.x},${p.y}`).join(' ')} />
              {path.map((p) => (
                <rect
                  key={p.frame}
                  className={cx(frame - pathStart === p.frame && 'is-current')}
                  x={p.x - 4}
                  y={p.y - 4}
                  width={8}
                  height={8}
                  transform={`rotate(45 ${p.x} ${p.y})`}
                />
              ))}
            </svg>
          )}

          {guides.map((g, i) => (
            <div
              key={i}
              className="guide"
              style={
                g.axis === 'x'
                  ? { left: g.at * scale, top: 0, bottom: 0, width: 1 }
                  : { top: g.at * scale, left: 0, right: 0, height: 1 }
              }
            />
          ))}
        </div>
      </div>

      <div className="transport">
        <button className="btn btn-icon" onClick={() => setPlaying(!playing)} title={tr("播放 / 暂停（空格）")}>
          {playing ? '❚❚' : '▶'}
        </button>
        <span className="timecode">
          {formatTime(frame, doc.fps)} <em>/ {formatTime(scene.duration, doc.fps)}</em>
        </span>
        <span className="frame-count">
          {tr("第")} {frame + 1} / {scene.duration} {tr("帧")}
        </span>
        <span className="transport-hint">{tr("点编组里的图层选中整组，Alt 点选单个 · Shift 点选或拖框多选 · Alt 关闭吸附 · 方向键微调 · 有关键帧的图层：拖动即在当前帧打点")}</span>
      </div>
      <Timeline />
    </div>
  );
}

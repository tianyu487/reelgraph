/**
 * Timeline of the open scene: one bar per layer. Drag a bar to move it in
 * time, drag its ends to trim. Click or drag the ruler to scrub.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { keyframeList } from '../core/pose';
import { layerRange, sequenceEntries, totalFrames, trackRange } from '../core/timeline';
import { orderedLayers } from '../core/view';
import { cx } from './fields';
import { cueList } from '../core/captions';
import {
  checkpoint,
  moveKeyframe,
  select,
  selectedLayerIds,
  setFrame,
  setLocked,
  setPlaying,
  toggleLayerSelection,
  updateCue,
  updateLayer,
  useEditor,
  type Selection,
} from './store';
import { tr } from './i18n';

function LockIcon({ open }: { open: boolean }) {
  return (
    <svg width="11" height="12" viewBox="0 0 11 12" aria-hidden="true">
      <rect x="1" y="5.5" width="9" height="6" rx="1.3" fill="currentColor" />
      <path
        d={open ? 'M3 5.5V3.6a2.5 2.5 0 0 1 4.9-.7' : 'M3 5.5V3.6a2.5 2.5 0 0 1 5 0v1.9'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function rulerStep(seconds: number): number {
  if (seconds <= 4) return 0.5;
  if (seconds <= 12) return 1;
  if (seconds <= 40) return 5;
  return 10;
}

export function Timeline() {
  const doc = useEditor((s) => s.doc);
  const sceneId = useEditor((s) => s.sceneId);
  const frame = useEditor((s) => s.frame);
  const selection = useEditor((s) => s.selection);
  const scene = doc.scenes[sceneId];
  const trackRef = useRef<HTMLDivElement>(null);
  if (!scene) return null;

  const total = scene.duration;
  const pct = (frames: number) => `${(frames / total) * 100}%`;
  const selectedIds = selectedLayerIds(selection, sceneId);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;

  const frameAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(total - 1, Math.round(((clientX - rect.left) / rect.width) * total)));
  };

  const scrub = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setPlaying(false);
    setFrame(frameAt(e.clientX));
    const onMove = (ev: PointerEvent) => setFrame(frameAt(ev.clientX));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const dragBar = (e: ReactPointerEvent, layerId: string, mode: 'move' | 'start' | 'end') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if (e.shiftKey) return toggleLayerSelection(sceneId, layerId, true);
    select({ kind: 'layer', sceneId, layerId });
    const layer = scene.layers[layerId];
    if (layer.locked) return; // locked: can be picked here, not changed
    const orig = layerRange(scene, layer);
    const untilEnd = layer.duration === undefined;
    const width = trackRef.current!.getBoundingClientRect().width;
    const startX = e.clientX;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const delta = Math.round(((ev.clientX - startX) / width) * total);
      if (!moved) {
        if (delta === 0) return;
        moved = true;
        checkpoint();
      }
      const end = orig.start + orig.duration;
      if (mode === 'move') {
        const start = Math.max(0, Math.min(total - (untilEnd ? 1 : orig.duration), orig.start + delta));
        updateLayer(sceneId, layerId, { start, duration: untilEnd ? undefined : orig.duration }, { history: false });
      } else if (mode === 'start') {
        const start = Math.max(0, Math.min(end - 1, orig.start + delta));
        updateLayer(sceneId, layerId, { start, duration: untilEnd ? undefined : end - start }, { history: false });
      } else {
        const newEnd = Math.max(orig.start + 1, Math.min(total, end + delta));
        // Dragging the end back to the scene's end means "stay until the scene ends".
        updateLayer(
          sceneId,
          layerId,
          { duration: newEnd >= total ? undefined : newEnd - orig.start },
          { history: false },
        );
      }
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  /** Click a keyframe to jump to it; drag it to change when it happens. */
  const dragKeyframe = (e: ReactPointerEvent, layerId: string, key: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    select({ kind: 'layer', sceneId, layerId });
    const { start, duration } = layerRange(scene, scene.layers[layerId]);
    const origin = Number(key);
    setFrame(Math.min(total - 1, start + origin));
    if (scene.layers[layerId].locked) return;
    const width = trackRef.current!.getBoundingClientRect().width;
    const startX = e.clientX;
    let current = key;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const target = Math.max(0, Math.min(duration - 1, origin + Math.round(((ev.clientX - startX) / width) * total)));
      if (String(target) === current) return;
      if (!moved) {
        moved = true;
        checkpoint();
      }
      current = moveKeyframe(sceneId, layerId, current, target, { history: false });
      setFrame(Math.min(total - 1, start + target));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const seconds = total / doc.fps;
  const step = rulerStep(seconds);
  const ticks: number[] = [];
  for (let t = 0; t < seconds - step * 0.25; t += step) ticks.push(t);

  const rows = orderedLayers(scene).reverse();

  /**
   * Drag a subtitle line: the middle moves it, the ends change when it starts
   * or stops. Times snap to whole frames. A click without moving jumps the
   * playhead to the line. `owner` is what gets selected: the layer or the track.
   */
  const dragCue = (
    e: ReactPointerEvent,
    assetId: string,
    key: string,
    mode: 'move' | 'start' | 'end',
    owner: Selection,
    jumpTo: number,
    editable: boolean,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setPlaying(false);
    select(owner);
    const asset = doc.assets[assetId];
    const cue = asset?.type === 'captions' ? asset.cues[key] : undefined;
    if (!cue) return;
    const origStart = Number(key) / 1000;
    const origEnd = cue.end;
    const width = trackRef.current!.getBoundingClientRect().width;
    const startX = e.clientX;
    let current = key;
    let moved = false;
    const snap = (s: number) => Math.round(s * 1000) / 1000;

    const onMove = (ev: PointerEvent) => {
      if (!editable) return;
      const shift = Math.round(((ev.clientX - startX) / width) * total) / doc.fps;
      if (!moved) {
        if (shift === 0) return;
        moved = true;
        checkpoint();
      }
      const change =
        mode === 'move'
          ? { start: snap(Math.max(0, origStart + shift)), end: snap(Math.max(0, origStart + shift) + origEnd - origStart) }
          : mode === 'start'
            ? { start: snap(Math.max(0, Math.min(origEnd - 1 / doc.fps, origStart + shift))) }
            : { end: snap(Math.max(origStart + 1 / doc.fps, origEnd + shift)) };
      current = updateCue(assetId, current, change, { history: false });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (!moved) setFrame(Math.max(0, Math.min(total - 1, Math.round(jumpTo))));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  /**
   * The lines of a subtitle asset as blocks over its bar. `offset` is how
   * many frames of the layer or track have already passed where the bar begins.
   */
  const cueBlocks = (
    assetId: string,
    offset: number,
    barStart: number,
    barDuration: number,
    from: number,
    owner: Selection,
    editable = true,
  ) => {
    const asset = doc.assets[assetId];
    if (asset?.type !== 'captions') return null;
    return cueList(asset).flatMap((cue) => {
      const rawA = (cue.start - from) * doc.fps - offset;
      const rawB = (cue.end - from) * doc.fps - offset;
      const a = Math.max(0, rawA);
      const b = Math.min(barDuration, rawB);
      if (b - a < 0.5) return [];
      const drag = (mode: 'move' | 'start' | 'end') => (e: ReactPointerEvent) =>
        dragCue(e, assetId, cue.key, mode, owner, barStart + a, editable);
      return [
        <span
          key={cue.key}
          className={cx('tl-cue', !editable && 'is-locked')}
          style={{ left: pct(barStart + a), width: pct(b - a) }}
          title={tr("{0}s – {1}s\n{2}\n拖动移动 · 拖两端改时间 · 点击定位", cue.start.toFixed(2), cue.end.toFixed(2), cue.text)}
          onPointerDown={drag('move')}
        >
          {rawA >= 0 && <span className="tl-cue-grip tl-cue-grip-start" onPointerDown={drag('start')} />}
          <span className="tl-cue-text">{cue.text.replace(/\n/g, ' ')}</span>
          {rawB <= barDuration && <span className="tl-cue-grip tl-cue-grip-end" onPointerDown={drag('end')} />}
        </span>,
      ];
    });
  };

  // Whole-video tracks that sound or show during this scene, clipped to it. The track itself is
  // timed against the whole video and edited in the panel; its subtitle lines can be dragged here.
  const entries = sequenceEntries(doc);
  const entry = entries.find((e) => e.id === sceneId);
  // Frames this scene shares with the next one, while that one's transition runs.
  const overlapOut = entry ? (entries[entries.indexOf(entry) + 1]?.overlap ?? 0) : 0;
  const whole = totalFrames(doc);
  const music = Object.entries(doc.tracks ?? {}).flatMap(([id, track]) => {
    if (!entry) return [];
    const range = trackRange(track, whole);
    const start = Math.max(range.start, entry.start) - entry.start;
    const end = Math.min(range.start + range.duration, entry.start + entry.duration) - entry.start;
    return end > start ? [{ id, track, start, duration: end - start }] : [];
  });

  return (
    <div className="timeline">
      <div className="tl-row tl-ruler-row">
        <div className="tl-label tl-label-head">{tr("图层与声音（上方在前）")}</div>
        <div className="tl-track tl-ruler" ref={trackRef} onPointerDown={scrub}>
          {ticks.map((t) => (
            <span key={t} className="tl-tick" style={{ left: pct(t * doc.fps) }}>
              {t}s
            </span>
          ))}
          {entry && entry.overlap > 0 && (
            <div className="tl-transition" style={{ left: 0, width: pct(entry.overlap) }} title={tr("转场：与上一个场景重叠播放")} />
          )}
          {overlapOut > 0 && (
            <div
              className="tl-transition"
              style={{ left: pct(total - overlapOut), width: pct(overlapOut) }}
              title={tr("转场：与下一个场景重叠播放")}
            />
          )}
          <div className="tl-playhead-head" style={{ left: pct(frame) }} />
        </div>
      </div>
      <div className="tl-rows">
        {rows.length === 0 && <div className="tl-empty">{tr("这个场景还没有图层。在「流程」画布把素材连到场景上。")}</div>}
        {rows.map(([id, layer]) => {
          const { start, duration } = layerRange(scene, layer);
          const asset = doc.assets[layer.asset];
          return (
            <div
              key={id}
              className={cx('tl-row', selectedIds.includes(id) && 'is-selected')}
              onPointerDown={(e) =>
                e.shiftKey ? toggleLayerSelection(sceneId, id, true) : select({ kind: 'layer', sceneId, layerId: id })
              }
            >
              <div className="tl-label" title={id}>
                <span className={`tl-dot tl-dot-${asset?.type}`} />
                <span className="tl-name">{id}</span>
                {layer.group && (
                  <span className="tl-group" title={tr("编组 {0}：在舞台上点其中一个就选中整组", layer.group)}>
                    {layer.group}
                  </span>
                )}
                {asset?.type !== 'audio' && (
                  <button
                    className={cx('tl-lock', layer.locked && 'is-on')}
                    title={layer.locked ? tr("已锁定：舞台上不能选中、移动或删除。点击解锁") : tr("锁定")}
                    aria-label={layer.locked ? tr("解锁") : tr("锁定")}
                    aria-pressed={!!layer.locked}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setLocked(sceneId, [id], !layer.locked)}
                  >
                    <LockIcon open={!layer.locked} />
                  </button>
                )}
              </div>
              <div className="tl-track">
                <div
                  className={cx('tl-bar', `tl-bar-${asset?.type}`)}
                  style={{ left: pct(start), width: pct(duration) }}
                  onPointerDown={(e) => dragBar(e, id, 'move')}
                >
                  <span className="tl-grip tl-grip-start" onPointerDown={(e) => dragBar(e, id, 'start')} />
                  <span className="tl-bar-label">{asset?.type === 'text' ? asset.text.split('\n')[0] : asset?.label ?? layer.asset}</span>
                  <span className="tl-grip tl-grip-end" onPointerDown={(e) => dragBar(e, id, 'end')} />
                </div>
                {cueBlocks(layer.asset, 0, start, duration, layer.media?.from ?? 0, { kind: 'layer', sceneId, layerId: id }, !layer.locked)}
                {keyframeList(layer)
                  .filter((k) => k.frame < duration)
                  .map((k) => (
                    <span
                      key={k.key}
                      className={cx('tl-key', frame - start === k.frame && id === selectedId && 'is-current')}
                      style={{ left: pct(start + k.frame) }}
                      title={tr("关键帧 {0}s · 点击定位，拖动改变时间", (k.frame / doc.fps).toFixed(2))}
                      onPointerDown={(e) => dragKeyframe(e, id, k.key)}
                    />
                  ))}
              </div>
            </div>
          );
        })}
        {music.map(({ id, track, start, duration }) => (
          <div
            key={`track:${id}`}
            className={cx('tl-row', selection?.kind === 'track' && selection.id === id && 'is-selected')}
            onPointerDown={() => select({ kind: 'track', id })}
            title={tr("贯穿整片，不属于这个场景。在右侧面板调整")}
          >
            <div className="tl-label">
              <span className={`tl-dot tl-dot-${doc.assets[track.asset]?.type}`} />
              {doc.assets[track.asset]?.type === 'captions' ? tr("字幕") : '♪'} {id}
            </div>
            <div className="tl-track">
              {cueBlocks(
                track.asset,
                entry!.start + start - trackRange(track, whole).start,
                start,
                duration,
                track.media?.from ?? 0,
                { kind: 'track', id },
              )}
              <div className="tl-bar tl-bar-track" style={{ left: pct(start), width: pct(duration) }}>
                <span className="tl-bar-label">
                  {doc.assets[track.asset]?.type === 'captions' ? tr("整片字幕") : tr("整片配乐")} · {doc.assets[track.asset]?.label ?? track.asset}
                </span>
              </div>
            </div>
          </div>
        ))}
        <div className="tl-playhead-lane">
          <div className="tl-label" />
          <div className="tl-track">
            <div className="tl-playhead" style={{ left: pct(frame) }} />
          </div>
        </div>
      </div>
    </div>
  );
}

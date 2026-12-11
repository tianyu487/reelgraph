/** The finished video, start to end, exactly as the exporter will draw it. */
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { formatTime, locate, sequenceEntries, totalFrames, trackRange } from '../core/timeline';
import { MediaContext, VideoView } from '../core/view';
import { cx } from './fields';
import { openScene, useEditor } from './store';
import { usePlayback } from './usePlayback';
import { tr } from './i18n';

export function Preview() {
  const doc = useEditor((s) => s.doc);
  const components = useEditor((s) => s.components);
  const total = totalFrames(doc);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  const wrapRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () =>
      setScale(Math.max(0.05, Math.min((el.clientWidth - 48) / doc.width, (el.clientHeight - 48) / doc.height)));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [doc.width, doc.height]);

  usePlayback({ playing, total, fps: doc.fps, getFrame: () => frameRef.current, setFrame });

  // Space toggles playback here; App owns the same key for the stage.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (total === 0) {
    return <div className="empty">{tr("输出序列是空的。回到「流程」画布，把场景连到「输出」节点。")}</div>;
  }

  const current = Math.min(frame, total - 1);
  const at = locate(doc, current);
  const entries = sequenceEntries(doc);
  const tracks = Object.entries(doc.tracks ?? {});

  const scrub = (e: ReactPointerEvent) => {
    e.preventDefault();
    setPlaying(false);
    const seek = (clientX: number) => {
      const rect = barRef.current!.getBoundingClientRect();
      setFrame(Math.max(0, Math.min(total - 1, Math.round(((clientX - rect.left) / rect.width) * total))));
    };
    seek(e.clientX);
    const onMove = (ev: PointerEvent) => seek(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div className="preview">
      <div className="stage-wrap" ref={wrapRef}>
        <div className="stage-frame" style={{ width: doc.width * scale, height: doc.height * scale }}>
          <div className="stage-scaled" style={{ transform: `scale(${scale})`, width: doc.width, height: doc.height }}>
            <MediaContext.Provider value={{ playing, audible: true }}>
              <VideoView doc={doc} frame={current} components={components} />
            </MediaContext.Provider>
          </div>
        </div>
      </div>
      <div className="transport">
        <button className="btn btn-icon" onClick={() => setPlaying(!playing)} title={tr("播放 / 暂停（空格）")}>
          {playing ? '❚❚' : '▶'}
        </button>
        <span className="timecode">
          {formatTime(current, doc.fps)} <em>/ {formatTime(total, doc.fps)}</em>
        </span>
        <span className="frame-count">
          {doc.width}×{doc.height} · {doc.fps} fps
        </span>
        <span className="transport-hint">{tr("拖动下方色块定位 · 双击色块进入该场景的画面编辑")}</span>
      </div>
      <div className="preview-bar" ref={barRef} onPointerDown={scrub}>
        {entries.map((entry, i) => (
          <div
            key={entry.id}
            className={cx('preview-seg', at?.id === entry.id && 'is-active')}
            style={{ width: `${(((entries[i + 1]?.start ?? total) - entry.start) / total) * 100}%` }}
            onDoubleClick={() => openScene(entry.id)}
            title={tr("拖动定位 · 双击进入这个场景的画面编辑")}
          >
            <span>
              {i + 1} {doc.scenes[entry.id].label ?? entry.id}
            </span>
          </div>
        ))}
        {entries.map(
          (entry) =>
            entry.overlap > 0 && (
              <div
                key={`transition:${entry.id}`}
                className="preview-transition"
                style={{ left: `${(entry.start / total) * 100}%`, width: `${(entry.overlap / total) * 100}%` }}
              />
            ),
        )}
        <div className="preview-head" style={{ left: `${(current / total) * 100}%` }} />
      </div>
      {tracks.length > 0 && (
        <div className="preview-tracks">
          {tracks.map(([id, track]) => {
            const range = trackRange(track, total);
            return (
              <div key={id} className="preview-track">
                <div
                  className="preview-track-bar"
                  style={{ marginLeft: `${(range.start / total) * 100}%`, width: `${(range.duration / total) * 100}%` }}
                >
                  {doc.assets[track.asset]?.type === 'captions'
                    ? tr("字幕 · {0}", doc.assets[track.asset]?.label ?? track.asset)
                    : tr("♪ {0} · 音量 {1}%", doc.assets[track.asset]?.label ?? track.asset, Math.round((track.media?.volume ?? 1) * 100))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

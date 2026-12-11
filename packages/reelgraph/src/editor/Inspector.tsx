/**
 * Properties of whatever is selected. Every change made here is a manual edit:
 * it is stored in the canvas patch, never written into the code. Fields that
 * differ from the code show a ↺ to go back to the code's value.
 */
import { useRef, useState } from 'react';
import { captionBox, cueList, parseCaptions } from '../core/captions';
import { DEFAULT_EASE, hasKeyframes, keyframeList, poseAt, type PoseKey } from '../core/pose';
import { DEFAULT_TRANSITION_FRAMES, formatTime, layerRange, sequenceEntries, totalFrames, trackRange } from '../core/timeline';
import type { AnimPreset, Asset, EaseName, Json, LayerStyle, MediaOptions, TransitionType } from '../core/types';
import { ColorInput, JsonInput, NumberInput, OriginBadge, Row, Section, Select } from './fields';
import type { AlignMode } from './geometry';
import {
  addCue,
  addKeyframe,
  addLayer,
  alignLayers,
  distributeLayers,
  duplicateLayers,
  groupLayers,
  groupMembers,
  removeCue,
  selectLayers,
  setLocked,
  ungroupLayers,
  unlocked,
  replaceCues,
  selectedLayerIds,
  updateCue,
  updateTrackStyle,
  addTrack,
  clearKeyframes,
  duplicateAsset,
  duplicateLayer,
  duplicateScene,
  fieldOverridden,
  layerFrame,
  openDiagram,
  openScene,
  originOf,
  removeElements,
  removeKeyframe,
  removeLayer,
  reorderLayer,
  resetToCode,
  select,
  setFrame,
  setKeyframeEase,
  setSequence,
  setTransition,
  setView,
  updateAsset,
  updateLayer,
  updateLayerMedia,
  updateLayerPose,
  updateLayerStyle,
  updateScene,
  updateTrack,
  updateTrackMedia,
  edit,
  useEditor,
} from './store';
import { tr } from './i18n';

const PRESETS: readonly (readonly [AnimPreset, string])[] = [
  ['none', tr("无")],
  ['fade', tr("淡化")],
  ['fadeUp', tr("上浮")],
  ['fadeDown', tr("下沉")],
  ['scale', tr("缩放")],
  ['slideLeft', tr("向左滑")],
  ['slideRight', tr("向右滑")],
];

const EASES: readonly (readonly [EaseName, string])[] = [
  ['inOutCubic', tr("缓入缓出")],
  ['outCubic', tr("缓出")],
  ['inCubic', tr("缓入")],
  ['linear', tr("匀速")],
  ['outBack', tr("回弹")],
  ['hold', tr("保持后跳变")],
];

const TRANSITIONS: readonly (readonly [TransitionType | 'none', string])[] = [
  ['none', tr("无（硬切）")],
  ['fade', tr("交叉淡化")],
  ['fadeBlack', tr("闪黑")],
  ['slideLeft', tr("向左推入")],
  ['slideRight', tr("向右推入")],
  ['slideUp', tr("向上推入")],
  ['slideDown', tr("向下推入")],
  ['wipe', tr("擦除")],
  ['zoom', tr("缩放@@transition")],
];

const WEIGHTS = [
  ['300', tr("细")],
  ['400', tr("常规")],
  ['500', tr("中等")],
  ['600', tr("半粗")],
  ['700', tr("粗")],
  ['800', tr("特粗")],
] as const;

/** Reports whether a field of a code-defined element was changed by hand, and how to undo that. */
function useOverride(element: string[]) {
  const base = useEditor((s) => s.base);
  const patch = useEditor((s) => s.patch);
  const state = { base, patch };
  return (field: string[]) => ({
    overridden: fieldOverridden(state, element, field),
    onReset: () => resetToCode([...element, ...field]),
  });
}

const KIND_LABEL = { text: tr("文本"), image: tr("图片"), video: tr("视频"), audio: tr("音频"), captions: tr("字幕"), component: tr("组件"), diagram: tr("图示") } as const;

/** Without a project folder (hosted demo) files are embedded in the saved state, so keep them small. */
const INLINE_LIMIT = 2 * 1024 * 1024;

async function uploadFile(file: File): Promise<string> {
  if (__HAS_API__) {
    const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error ?? tr("上传失败（{0}）", res.status));
    return body.url as string;
  }
  if (file.size > INLINE_LIMIT) {
    throw new Error(tr("在线演示只能内嵌 2 MB 以内的文件。在本地运行时可以上传任意大小。"));
  }
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(tr("读取文件失败")));
    reader.readAsDataURL(file);
  });
}

function AssetContent({ id, asset, playhead }: { id: string; asset: Asset; playhead?: number }) {
  const doc = useEditor((s) => s.doc);
  const ov = useOverride(['assets', id]);
  const origin = useEditor((s) => originOf(s, ['assets', id]));
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const uses =
    Object.values(doc.scenes).reduce(
      (n, scene) => n + Object.values(scene.layers).filter((l) => l.asset === id).length,
      0,
    ) + Object.values(doc.tracks ?? {}).filter((t) => t.asset === id).length;

  return (
    <Section title={tr("内容")} action={<OriginBadge origin={origin} />}>
      {uses > 1 && <p className="note">{tr("这份素材被用了")} {uses} {tr("次，改一次全部更新。")}</p>}
      {asset.type === 'text' && (
        <Row label={tr("文字")} wide {...ov(['text'])}>
          <textarea
            id="inspector-text"
            value={asset.text}
            rows={Math.max(2, Math.min(8, asset.text.split('\n').length + 1))}
            onChange={(e) => updateAsset(id, { text: e.target.value }, { coalesce: `text:${id}` })}
          />
        </Row>
      )}
      {(asset.type === 'image' || asset.type === 'video' || asset.type === 'audio') && (
        <>
          <Row label={tr("{0}地址", KIND_LABEL[asset.type])} wide {...ov(['src'])}>
            <input
              type="text"
              value={asset.src.startsWith('data:') ? tr("（已内嵌的文件）") : asset.src}
              placeholder={tr("https://… 或点击下方上传")}
              spellCheck={false}
              onChange={(e) => updateAsset(id, { src: e.target.value }, { coalesce: `src:${id}` })}
            />
          </Row>
          <input
            ref={fileRef}
            type="file"
            accept={`${asset.type}/*`}
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setBusy(true);
              setUploadError('');
              try {
                updateAsset(id, { src: await uploadFile(file) });
              } catch (err) {
                setUploadError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          />
          <button className="btn btn-block" disabled={busy} onClick={() => fileRef.current?.click()}>
            {busy ? tr("上传中…") : tr("上传{0}", KIND_LABEL[asset.type])}
          </button>
          {uploadError && <p className="note note-error">{uploadError}</p>}
        </>
      )}
      {asset.type === 'captions' && <CueEditor id={id} playhead={playhead} />}
      {asset.type === 'diagram' && (
        <>
          <p className="note">
            {tr("参数化图示：")}{Object.keys(asset.params ?? {}).length} {tr("个参数、")}{Object.keys(asset.objects).length} {tr("个对象、")}{(asset.checks ?? []).length} {tr("项检查。 在图示视图里可以直接拖动、调参数、看检查。")}
          </p>
          <button className="btn btn-small btn-accent" onClick={() => openDiagram(id)}>
            {tr("编辑图示")}
          </button>
        </>
      )}
      {asset.type === 'component' && (
        <>
          <p className="note">
            {tr("代码组件")} <code>&lt;{asset.component} /&gt;</code>{tr("，下面是传给它的参数。")}
          </p>
          {Object.entries(asset.props).map(([key, value]) => {
            const setProp = (next: unknown, coalesce = true) =>
              edit(
                (d) => {
                  const a = d.assets[id];
                  if (a?.type !== 'component') return;
                  if (next === undefined) delete a.props[key];
                  else a.props[key] = next as Json;
                },
                coalesce ? { coalesce: `prop:${id}:${key}` } : {},
              );
            const o = ov(['props', key]);
            if (typeof value === 'number') {
              return (
                <Row key={key} label={key} {...o}>
                  <NumberInput value={value} onChange={(v) => setProp(v ?? 0)} />
                </Row>
              );
            }
            if (typeof value === 'boolean') {
              return (
                <Row key={key} label={key} {...o}>
                  <input type="checkbox" checked={value} onChange={(e) => setProp(e.target.checked, false)} />
                </Row>
              );
            }
            if (typeof value === 'string') {
              return (
                <Row key={key} label={key} {...o}>
                  {/^#[0-9a-f]{3,8}$/i.test(value) ? (
                    <ColorInput value={value} onChange={(v) => setProp(v ?? '')} />
                  ) : (
                    <input type="text" value={value} onChange={(e) => setProp(e.target.value)} />
                  )}
                </Row>
              );
            }
            return (
              <Row key={key} label={key} wide {...o}>
                <JsonInput value={value} onChange={(v) => setProp(v, false)} />
              </Row>
            );
          })}
          {Object.keys(asset.props).length === 0 && <p className="note">{tr("没有参数，使用组件的默认值。")}</p>}
        </>
      )}
    </Section>
  );
}

/** Type controls. Subtitles have different defaults: centred along the bottom, on a dark plate. */
function TextStyleFields({
  style,
  set,
  ov,
  captions,
}: {
  style: LayerStyle;
  set: (field: keyof LayerStyle, value: unknown) => void;
  ov: (field: string[]) => { overridden: boolean; onReset: () => void };
  captions: boolean;
}) {
  return (
    <>
      <div className="grid2">
        <Row label={tr("字号")} {...ov(['style', 'fontSize'])}>
          <NumberInput value={style.fontSize ?? (captions ? 36 : 48)} min={4} onChange={(v) => set('fontSize', v)} />
        </Row>
        <Row label={tr("字重")} {...ov(['style', 'fontWeight'])}>
          <Select
            value={String(style.fontWeight ?? (captions ? 600 : 500)) as '500'}
            options={WEIGHTS}
            onChange={(v) => set('fontWeight', Number(v))}
          />
        </Row>
        <Row label={tr("对齐")} {...ov(['style', 'align'])}>
          <Select
            value={style.align ?? (captions ? 'center' : 'left')}
            options={[['left', tr("左")], ['center', tr("居中")], ['right', tr("右")]] as const}
            onChange={(v) => set('align', v)}
          />
        </Row>
        <Row label={tr("垂直")} {...ov(['style', 'valign'])}>
          <Select
            value={style.valign ?? (captions ? 'bottom' : 'top')}
            options={[['top', tr("顶部")], ['middle', tr("居中")], ['bottom', tr("底部")]] as const}
            onChange={(v) => set('valign', v)}
          />
        </Row>
        <Row label={tr("行高")} {...ov(['style', 'lineHeight'])}>
          <NumberInput value={style.lineHeight ?? (captions ? 1.35 : 1.25)} step={0.05} min={0.5} onChange={(v) => set('lineHeight', v)} />
        </Row>
        <Row label={tr("字间距")} {...ov(['style', 'letterSpacing'])}>
          <NumberInput value={style.letterSpacing ?? 0} step={0.5} onChange={(v) => set('letterSpacing', v ? v : undefined)} />
        </Row>
      </div>
      <Row label={tr("文字颜色")} {...ov(['style', 'color'])}>
        <ColorInput value={style.color ?? '#ffffff'} onChange={(v) => set('color', v)} />
      </Row>
    </>
  );
}

const ALIGN: [AlignMode, string, string][] = [
  ['left', '⇤', tr("左对齐")],
  ['centre', '↔', tr("水平居中")],
  ['right', '⇥', tr("右对齐")],
  ['top', '⤒', tr("顶对齐")],
  ['middle', '↕', tr("垂直居中")],
  ['bottom', '⤓', tr("底对齐")],
];

/** One layer lines up with the frame of the video, several line up with each other. */
function AlignButtons({ sceneId, ids }: { sceneId: string; ids: string[] }) {
  return (
    <div className="align-bar">
      {ALIGN.map(([mode, glyph, label]) => (
        <button key={mode} className="btn btn-icon" title={label} aria-label={label} onClick={() => alignLayers(sceneId, ids, mode)}>
          {glyph}
        </button>
      ))}
      {ids.length > 2 && (
        <>
          <span className="toolbar-sep" />
          <button className="btn btn-icon" title={tr("横向等距分布")} aria-label={tr("横向等距分布")} onClick={() => distributeLayers(sceneId, ids, 'x')}>
            ⫴
          </button>
          <button className="btn btn-icon" title={tr("纵向等距分布")} aria-label={tr("纵向等距分布")} onClick={() => distributeLayers(sceneId, ids, 'y')}>
            ☰
          </button>
        </>
      )}
    </div>
  );
}

function MultiPanel({ sceneId, ids }: { sceneId: string; ids: string[] }) {
  const doc = useEditor((s) => s.doc);
  const scene = doc.scenes[sceneId];
  if (!scene) return null;
  const groups = new Set(ids.map((id) => scene.layers[id]?.group));
  const oneGroup = groups.size === 1 && !groups.has(undefined);
  const grouped = [...groups].some(Boolean);
  const anyUnlocked = ids.some((id) => !scene.layers[id]?.locked);
  const movable = unlocked(scene, ids);
  return (
    <>
      <header className="panel-head">
        <div>
          <div className="panel-kicker">{oneGroup ? tr("编组 {0}", [...groups][0]) : tr("多选")} · {scene.label ?? sceneId}</div>
          <h2>{ids.length} {tr("个图层")}</h2>
        </div>
      </header>
      <div className="panel-actions">
        {!oneGroup && (
          <button className="btn btn-small" onClick={() => groupLayers(sceneId, ids)} title={tr("编组后，在舞台上点其中一个就会选中整组（Ctrl/⌘ + G）")}>
            {tr("编组")}
          </button>
        )}
        {grouped && (
          <button className="btn btn-small" onClick={() => ungroupLayers(sceneId, ids)} title="Ctrl/⌘ + Shift + G">
            {tr("取消编组")}
          </button>
        )}
        <button className="btn btn-small" onClick={() => setLocked(sceneId, ids, anyUnlocked)}>
          {anyUnlocked ? tr("全部锁定") : tr("全部解锁")}
        </button>
        <button className="btn btn-small" onClick={() => duplicateLayers(sceneId, ids)}>{tr("复制")}</button>
        <button
          className="btn btn-small btn-danger"
          disabled={movable.length === 0}
          title={movable.length < ids.length ? tr("已锁定的图层不会被删除") : undefined}
          onClick={() => removeElements({ layers: movable.map((layerId) => ({ sceneId, layerId })) })}
        >
          {tr("删除")}
        </button>
      </div>
      <Section title={tr("对齐与分布")}>
        <AlignButtons sceneId={sceneId} ids={ids} />
        <p className="note">
          {tr("相互对齐：以选中图层的整体外框为准。")}{ids.length > 2 ? tr("等距分布时最外侧的两个图层不动。") : tr("选中三个以上可以等距分布。")}
          {tr("有关键帧的图层会在当前帧打点。")}
        </p>
      </Section>
      <Section title={tr("选中的图层")}>
        <ul className="link-list">
          {ids.map((id) => (
            <li key={id}>
              <button onClick={() => select({ kind: 'layer', sceneId, layerId: id })}>{id}</button>
            </li>
          ))}
        </ul>
        <p className="note">{tr("拖动其中任意一个会一起移动；方向键一起微调。")}</p>
      </Section>
    </>
  );
}

const seconds = (text: string): number | undefined => {
  const n = Number(text);
  return text.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** The lines of a subtitle asset: time in, time out, text. */
function CueEditor({ id, playhead }: { id: string; playhead?: number }) {
  const asset = useEditor((s) => s.doc.assets[id]);
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  if (asset?.type !== 'captions') return null;
  const cues = cueList(asset);
  const last = cues[cues.length - 1];
  const at = playhead ?? (last ? last.end + 0.2 : 0);

  return (
    <>
      <div className="cue-list">
        {cues.map((cue) => (
          <div key={cue.key} className={playhead !== undefined && playhead >= cue.start && playhead < cue.end ? 'cue is-current' : 'cue'}>
            <input
              type="number"
              step={0.1}
              min={0}
              defaultValue={cue.start}
              aria-label={tr("开始（秒）")}
              title={tr("开始（秒）")}
              onBlur={(e) => {
                const v = seconds(e.target.value);
                if (v !== undefined && v !== cue.start) updateCue(id, cue.key, { start: v });
                else e.target.value = String(cue.start);
              }}
            />
            <input
              key={cue.end}
              type="number"
              step={0.1}
              min={0}
              defaultValue={cue.end}
              aria-label={tr("结束（秒）")}
              title={tr("结束（秒）")}
              onBlur={(e) => {
                const v = seconds(e.target.value);
                if (v !== undefined && v !== cue.end) updateCue(id, cue.key, { end: v });
                else e.target.value = String(cue.end);
              }}
            />
            <button className="btn btn-tiny" onClick={() => removeCue(id, cue.key)} aria-label={tr("删除这条字幕")}>
              ✕
            </button>
            <textarea
              value={cue.text}
              rows={Math.max(1, cue.text.split('\n').length)}
              aria-label={tr("字幕内容")}
              onChange={(e) => updateCue(id, cue.key, { text: e.target.value }, { coalesce: `cue:${id}:${cue.key}` })}
            />
          </div>
        ))}
      </div>
      {cues.length === 0 && <p className="note">{tr("还没有字幕。逐条添加，或导入一个 .srt / .vtt 文件。")}</p>}
      <div className="cue-actions">
        <button className="btn btn-small" onClick={() => addCue(id, Math.round(at * 10) / 10)}>
          {tr("＋ 在")} {at.toFixed(1)}{tr("s 添加")}
        </button>
        <button className="btn btn-small" onClick={() => fileRef.current?.click()}>
          {tr("导入 SRT / VTT")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".srt,.vtt,text/plain,text/vtt"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            const parsed = parseCaptions(await file.text());
            if (parsed.length === 0) return setMessage(tr("没有在这个文件里读到字幕。需要 .srt 或 .vtt 格式。"));
            replaceCues(id, parsed);
            setMessage(tr("已导入 {0} 条，替换了原有字幕。", parsed.length));
          }}
        />
      </div>
      {message && <p className="note">{message}</p>}
      <p className="note">{tr("时间以秒计，从字幕开始播放的那一刻算起。时间框失焦后生效。")}</p>
    </>
  );
}

/** Playback options of a video or audio file, shared by scene layers and whole-video tracks. */
function MediaSection({
  media,
  set,
  ov,
  hasSound,
}: {
  media: MediaOptions | undefined;
  set: (key: keyof MediaOptions, value: number | undefined) => void;
  ov: (field: string[]) => { overridden: boolean; onReset: () => void };
  hasSound: string;
}) {
  return (
    <Section title={tr("播放")}>
      <div className="grid2">
        <Row label={tr("跳过")} {...ov(['media', 'from'])}>
          <NumberInput value={media?.from ?? 0} min={0} step={0.1} suffix="s" onChange={(v) => set('from', v ? v : undefined)} />
        </Row>
        <Row label={tr("音量")} {...ov(['media', 'volume'])}>
          <NumberInput
            value={Math.round((media?.volume ?? 1) * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={(v) => set('volume', v === undefined || v >= 100 ? undefined : v / 100)}
          />
        </Row>
        <Row label={tr("淡入")} {...ov(['media', 'fadeIn'])}>
          <NumberInput value={media?.fadeIn ?? 0} min={0} step={0.1} suffix="s" onChange={(v) => set('fadeIn', v ? v : undefined)} />
        </Row>
        <Row label={tr("淡出")} {...ov(['media', 'fadeOut'])}>
          <NumberInput value={media?.fadeOut ?? 0} min={0} step={0.1} suffix="s" onChange={(v) => set('fadeOut', v ? v : undefined)} />
        </Row>
      </div>
      <p className="note">{tr("「跳过」是从文件开头略去的时长。")}{hasSound}</p>
    </Section>
  );
}

function LayerPanel({ sceneId, layerId }: { sceneId: string; layerId: string }) {
  const doc = useEditor((s) => s.doc);
  const element = ['scenes', sceneId, 'layers', layerId];
  const origin = useEditor((s) => originOf(s, element));
  const ov = useOverride(element);
  const local = useEditor((s) => layerFrame(s, sceneId, layerId));
  const scene = doc.scenes[sceneId];
  const layer = scene?.layers[layerId];
  if (!scene || !layer) return null;
  const asset = doc.assets[layer.asset];
  const style: LayerStyle = layer.style ?? {};
  const range = layerRange(scene, layer);
  const fps = doc.fps;
  const key = `${sceneId}/${layerId}`;
  const isAudio = asset?.type === 'audio';
  const isMedia = isAudio || asset?.type === 'video';

  // With keyframes, the numbers below are the pose at the playhead and edits are recorded there.
  const animated = hasKeyframes(layer);
  const keyframes = keyframeList(layer);
  const pose = poseAt(layer, local);
  const onKeyframe = keyframes.some((k) => k.frame === local);
  const neutral: Record<PoseKey, number> = { x: 0, y: 0, w: 8, h: 8, rotation: 0, opacity: 1, scale: 1 };
  const setPose = (field: PoseKey) => (v: number | undefined) =>
    updateLayerPose(sceneId, layerId, { [field]: v ?? neutral[field] }, { coalesce: `${key}:${field}:${local}` });
  // A field counts as hand-edited if its own value or any keyframe of the layer was touched.
  const ovPose = (field: PoseKey) => (animated ? { overridden: false, onReset: () => undefined } : ov([field]));
  const jump = (frame: number) => setFrame(Math.min(scene.duration - 1, range.start + frame));
  const previous = [...keyframes].reverse().find((k) => k.frame < local);
  const next = keyframes.find((k) => k.frame > local);
  const setStyle = (field: keyof LayerStyle) => (v: unknown) =>
    updateLayerStyle(sceneId, layerId, field, v, { coalesce: `${key}:style:${field}` });

  return (
    <>
      <header className="panel-head">
        <div>
          <div className="panel-kicker">
            {isAudio ? tr("声音") : tr("图层")} · {scene.label ?? sceneId}
          </div>
          <h2>{layerId}</h2>
        </div>
        <OriginBadge origin={origin} />
      </header>
      <div className="panel-actions">
        {!isAudio && (
          <>
            <button className="btn btn-small" onClick={() => reorderLayer(sceneId, layerId, 'front')}>{tr("置顶")}</button>
            <button className="btn btn-small" onClick={() => reorderLayer(sceneId, layerId, 'back')}>{tr("置底")}</button>
          </>
        )}
        <button className="btn btn-small" onClick={() => duplicateLayer(sceneId, layerId)}>{tr("复制")}</button>
        <button className="btn btn-small btn-danger" onClick={() => removeLayer(sceneId, layerId)}>{tr("删除")}</button>
        {!isAudio && (
          <button
            className="btn btn-small"
            onClick={() => setLocked(sceneId, [layerId], !layer.locked)}
            title={tr("锁定后，舞台上不能选中、移动或删除这个图层（Ctrl/⌘ + Shift + L）")}
          >
            {layer.locked ? tr("解锁") : tr("锁定")}
          </button>
        )}
        {layer.group && (
          <button
            className="btn btn-small"
            onClick={() => selectLayers(sceneId, groupMembers(scene, layerId))}
            title={tr("这个图层属于编组 {0}", layer.group)}
          >
            {tr("选中整组")} {layer.group}
          </button>
        )}
        {origin === 'edited' && (
          <button className="btn btn-small" onClick={() => resetToCode(element)} title={tr("丢弃这个图层上的全部手动调整")}>
            {tr("↺ 还原为代码")}
          </button>
        )}
      </div>

      {asset && (
        <AssetContent
          id={layer.asset}
          asset={asset}
          playhead={asset.type === 'captions' ? (layer.media?.from ?? 0) + local / fps : undefined}
        />
      )}

      {isMedia && (
        <MediaSection
          media={layer.media}
          ov={ov}
          set={(field, v) => updateLayerMedia(sceneId, layerId, field, v, { coalesce: `${key}:media:${field}` })}
          hasSound={isAudio ? tr("这段声音只在这个场景里播放。要贯穿整片，请把音频节点连到「输出」。") : tr("视频自带的声音会混入成片；不需要时把音量设为 0。")}
        />
      )}

      {!isAudio && (
      <Section title={animated ? tr("位置与尺寸 · {0}s 处", (local / fps).toFixed(2)) : tr("位置与尺寸")}>
        <div className="grid2">
          <Row label="X" {...ovPose('x')}><NumberInput value={Math.round(pose.x)} onChange={setPose('x')} /></Row>
          <Row label="Y" {...ovPose('y')}><NumberInput value={Math.round(pose.y)} onChange={setPose('y')} /></Row>
          <Row label={tr("宽")} {...ovPose('w')}><NumberInput value={Math.round(pose.w)} min={8} onChange={setPose('w')} /></Row>
          <Row label={tr("高")} {...ovPose('h')}><NumberInput value={Math.round(pose.h)} min={8} onChange={setPose('h')} /></Row>
          <Row label={tr("旋转")} {...ovPose('rotation')}>
            <NumberInput value={Math.round(pose.rotation * 10) / 10} suffix="°" onChange={setPose('rotation')} />
          </Row>
          <Row label={tr("不透明度")} {...ovPose('opacity')}>
            <NumberInput
              value={Math.round(pose.opacity * 100)}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => setPose('opacity')(v === undefined ? undefined : v / 100)}
            />
          </Row>
          <Row label={tr("缩放")} {...ovPose('scale')}>
            <NumberInput
              value={Math.round(pose.scale * 100)}
              min={1}
              suffix="%"
              onChange={(v) => setPose('scale')(v === undefined ? undefined : v / 100)}
            />
          </Row>
        </div>
        <Row label={tr("对齐画面")}>
          <AlignButtons sceneId={sceneId} ids={[layerId]} />
        </Row>
      </Section>
      )}

      {!isAudio && (
      <Section
        title={tr("关键帧（{0}）", keyframes.length)}
        action={
          ov(['keyframes']).overridden ? (
            <button className="reset" title={tr("已手动调整。点击把这个图层的关键帧还原为代码中的")} onClick={ov(['keyframes']).onReset}>
              ↺
            </button>
          ) : undefined
        }
      >
        <div className="key-bar">
          <button className="btn btn-icon" disabled={!previous} onClick={() => previous && jump(previous.frame)} title={tr("上一个关键帧")} aria-label={tr("上一个关键帧")}>
            ◀
          </button>
          <button className="btn key-add" disabled={onKeyframe} onClick={() => addKeyframe(sceneId, layerId)}>
            {onKeyframe ? tr("◆ 当前帧已是关键帧") : tr("◇ 在 {0}s 打关键帧", (local / fps).toFixed(2))}
          </button>
          <button className="btn btn-icon" disabled={!next} onClick={() => next && jump(next.frame)} title={tr("下一个关键帧")} aria-label={tr("下一个关键帧")}>
            ▶
          </button>
        </div>
        {keyframes.length === 0 ? (
          <p className="note">
            {tr("让图层随时间移动、缩放、旋转或变透明：先在起点打一个关键帧，再把播放头移到别处，直接在舞台上拖动图层。")}
          </p>
        ) : (
          <>
            <ul className="key-list">
              {keyframes.map((k, i) => (
                <li key={k.key} className={k.frame === local ? 'is-current' : undefined}>
                  <button className="key-time" onClick={() => jump(k.frame)} title={tr("定位到这个关键帧")}>
                    ◆ {(k.frame / fps).toFixed(2)}s
                  </button>
                  {i === 0 ? (
                    <span className="key-first">{tr("起点")}</span>
                  ) : (
                    <Select
                      value={k.value.ease ?? DEFAULT_EASE}
                      options={EASES}
                      onChange={(v) => setKeyframeEase(sceneId, layerId, k.key, v === DEFAULT_EASE ? undefined : v)}
                    />
                  )}
                  <button className="btn btn-tiny" onClick={() => removeKeyframe(sceneId, layerId, k.key)} aria-label={tr("删除这个关键帧")}>
                    ✕
                  </button>
                </li>
              ))}
            </ul>
            <p className="note">
              {onKeyframe ? tr("正在编辑这个关键帧。") : tr("播放头在关键帧之间：现在拖动图层或改数值，会在这里新打一个关键帧。")}
              {tr("下拉框是到达该关键帧的运动方式。")}
            </p>
            <button className="btn btn-small" onClick={() => clearKeyframes(sceneId, layerId)}>
              {tr("清除全部关键帧")}
            </button>
          </>
        )}
      </Section>
      )}

      <Section title={tr("时间")}>
        <div className="grid2">
          <Row label={tr("开始")} {...ov(['start'])}>
            <NumberInput
              value={range.start / fps}
              min={0}
              step={0.1}
              suffix="s"
              onChange={(v) => updateLayer(sceneId, layerId, { start: Math.round((v ?? 0) * fps) }, { coalesce: `${key}:start` })}
            />
          </Row>
          <Row label={tr("时长")} {...ov(['duration'])}>
            <NumberInput
              value={layer.duration === undefined ? undefined : range.duration / fps}
              min={1 / fps}
              step={0.1}
              suffix="s"
              placeholder={tr("到场景结束")}
              onChange={(v) =>
                updateLayer(
                  sceneId,
                  layerId,
                  { duration: v === undefined ? undefined : Math.max(1, Math.round(v * fps)) },
                  { coalesce: `${key}:duration` },
                )
              }
            />
          </Row>
          {!isAudio && (
            <>
          <Row label={tr("入场")} {...ov(['enter'])}>
            <Select value={layer.enter ?? 'none'} options={PRESETS} onChange={(v) => updateLayer(sceneId, layerId, { enter: v === 'none' ? undefined : v })} />
          </Row>
          <Row label={tr("出场")} {...ov(['exit'])}>
            <Select value={layer.exit ?? 'none'} options={PRESETS} onChange={(v) => updateLayer(sceneId, layerId, { exit: v === 'none' ? undefined : v })} />
          </Row>
          <Row label={tr("动画帧数")} {...ov(['animFrames'])}>
            <NumberInput
              value={layer.animFrames ?? 15}
              min={1}
              onChange={(v) => updateLayer(sceneId, layerId, { animFrames: v }, { coalesce: `${key}:animFrames` })}
            />
          </Row>
            </>
          )}
        </div>
      </Section>

      {!isAudio && (
      <Section title={tr("样式")}>
        {(asset?.type === 'text' || asset?.type === 'captions') && (
          <TextStyleFields style={style} set={(field, v) => setStyle(field)(v)} ov={ov} captions={asset.type === 'captions'} />
        )}
        {(asset?.type === 'image' || asset?.type === 'video') && (
          <Row label={tr("填充方式")} {...ov(['style', 'fit'])}>
            <Select value={style.fit ?? (asset.type === 'video' ? 'cover' : 'contain')} options={[['contain', tr("完整显示")], ['cover', tr("铺满裁切")], ['fill', tr("拉伸")]] as const} onChange={setStyle('fit')} />
          </Row>
        )}
        <Row label={tr("底色")} {...ov(['style', 'background'])}>
          <ColorInput value={style.background} onChange={setStyle('background')} />
        </Row>
        <div className="grid2">
          <Row label={tr("圆角")} {...ov(['style', 'radius'])}>
            <NumberInput value={style.radius ?? 0} min={0} onChange={(v) => setStyle('radius')(v ? v : undefined)} />
          </Row>
          <Row label={tr("内边距")} {...ov(['style', 'padding'])}>
            <NumberInput value={style.padding ?? 0} min={0} onChange={(v) => setStyle('padding')(v ? v : undefined)} />
          </Row>
        </div>
      </Section>
      )}
    </>
  );
}

function TrackPanel({ id }: { id: string }) {
  const doc = useEditor((s) => s.doc);
  const element = ['tracks', id];
  const origin = useEditor((s) => originOf(s, element));
  const ov = useOverride(element);
  // Where the playhead is in the whole video, so "add a line here" lands at the right time.
  const whole = useEditor((s) => {
    const entry = sequenceEntries(s.doc).find((e) => e.id === s.sceneId);
    return s.view === 'stage' && entry ? entry.start + s.frame : 0;
  });
  const track = doc.tracks?.[id];
  if (!track) return null;
  const asset = doc.assets[track.asset];
  const fps = doc.fps;
  const range = trackRange(track, totalFrames(doc));
  const isCaptions = asset?.type === 'captions';
  const box = captionBox(doc, track);
  const playhead = (track.media?.from ?? 0) + Math.max(0, whole - range.start) / fps;
  const setBox = (field: 'x' | 'y' | 'w' | 'h') => (v: number | undefined) =>
    v !== undefined && updateTrack(id, { ...box, [field]: Math.round(v) }, { coalesce: `track:${id}:${field}` });
  const place = (valign: 'top' | 'middle' | 'bottom') => {
    const y = valign === 'top' ? doc.height * 0.05 : valign === 'middle' ? (doc.height - box.h) / 2 : doc.height * 0.95 - box.h;
    updateTrack(id, { ...box, x: Math.round((doc.width - box.w) / 2), y: Math.round(y) });
    updateTrackStyle(id, 'valign', valign === 'bottom' ? undefined : valign);
  };

  return (
    <>
      <header className="panel-head">
        <div>
          <div className="panel-kicker">{isCaptions ? tr("整片字幕") : tr("整片配乐")}</div>
          <h2>{id}</h2>
        </div>
        <OriginBadge origin={origin} />
      </header>
      <div className="panel-actions">
        <button className="btn btn-small btn-danger" onClick={() => removeElements({ tracks: [id] })}>{tr("移除")}</button>
        {origin === 'edited' && (
          <button className="btn btn-small" onClick={() => resetToCode(element)}>{tr("↺ 还原为代码")}</button>
        )}
      </div>
      {asset && <AssetContent id={track.asset} asset={asset} playhead={isCaptions ? playhead : undefined} />}
      {!isCaptions && (
        <MediaSection
          media={track.media}
          ov={ov}
          set={(field, v) => updateTrackMedia(id, field, v, { coalesce: `track:${id}:${field}` })}
          hasSound={tr("贯穿整片播放，不受场景切换影响。")}
        />
      )}
      {isCaptions && (
        <>
          <Section title={tr("显示区域")}>
            <div className="align-bar">
              <button className="btn btn-small" onClick={() => place('top')}>{tr("顶部")}</button>
              <button className="btn btn-small" onClick={() => place('middle')}>{tr("居中")}</button>
              <button className="btn btn-small" onClick={() => place('bottom')}>{tr("底部")}</button>
            </div>
            <div className="grid2">
              <Row label="X" {...ov(['x'])}><NumberInput value={box.x} onChange={setBox('x')} /></Row>
              <Row label="Y" {...ov(['y'])}><NumberInput value={box.y} onChange={setBox('y')} /></Row>
              <Row label={tr("宽")} {...ov(['w'])}><NumberInput value={box.w} min={8} onChange={setBox('w')} /></Row>
              <Row label={tr("高")} {...ov(['h'])}><NumberInput value={box.h} min={8} onChange={setBox('h')} /></Row>
            </div>
            <p className="note">{tr("在「画面」视图里也可以直接拖动这个区域。它在所有场景里位置相同，转场时不动。")}</p>
          </Section>
          <Section title={tr("样式")}>
            <TextStyleFields
              style={track.style ?? {}}
              set={(field, v) => updateTrackStyle(id, field, v, { coalesce: `track:${id}:style:${field}` })}
              ov={ov}
              captions
            />
            <Row label={tr("底色")} {...ov(['style', 'background'])}>
              <ColorInput
                value={track.style?.background}
                placeholder={tr("半透明黑")}
                onChange={(v) => updateTrackStyle(id, 'background', v, { coalesce: `track:${id}:style:background` })}
              />
            </Row>
          </Section>
        </>
      )}
      <Section title={tr("时间（相对整片）")}>
        <div className="grid2">
          <Row label={tr("开始")} {...ov(['start'])}>
            <NumberInput
              value={range.start / fps}
              min={0}
              step={0.1}
              suffix="s"
              onChange={(v) => updateTrack(id, { start: v ? Math.round(v * fps) : undefined }, { coalesce: `track:${id}:start` })}
            />
          </Row>
          <Row label={tr("时长")} {...ov(['duration'])}>
            <NumberInput
              value={track.duration === undefined ? undefined : range.duration / fps}
              min={1 / fps}
              step={0.1}
              suffix="s"
              placeholder={tr("到片尾")}
              onChange={(v) =>
                updateTrack(
                  id,
                  { duration: v === undefined ? undefined : Math.max(1, Math.round(v * fps)) },
                  { coalesce: `track:${id}:duration` },
                )
              }
            />
          </Row>
        </div>
      </Section>
    </>
  );
}

function AssetPanel({ id }: { id: string }) {
  const doc = useEditor((s) => s.doc);
  const origin = useEditor((s) => originOf(s, ['assets', id]));
  const asset = doc.assets[id];
  if (!asset) return null;
  const used = Object.entries(doc.scenes).flatMap(([sceneId, scene]) =>
    Object.entries(scene.layers)
      .filter(([, l]) => l.asset === id)
      .map(([layerId]) => ({ sceneId, layerId })),
  );
  const scenes = Object.keys(doc.scenes);
  const tracks = Object.entries(doc.tracks ?? {}).filter(([, t]) => t.asset === id);

  return (
    <>
      <header className="panel-head">
        <div>
          <div className="panel-kicker">{tr("素材 ·")} {KIND_LABEL[asset.type]}</div>
          <h2>{asset.label ?? id}</h2>
        </div>
      </header>
      <div className="panel-actions">
        <button className="btn btn-small" onClick={() => duplicateAsset(id)}>{tr("复制")}</button>
        <button className="btn btn-small btn-danger" onClick={() => removeElements({ assets: [id] })}>{tr("删除")}</button>
        {origin === 'edited' && (
          <button className="btn btn-small" onClick={() => resetToCode(['assets', id])}>{tr("↺ 还原为代码")}</button>
        )}
      </div>
      <AssetContent id={id} asset={asset} />
      <Section title={tr("用在 {0} 处", used.length + tracks.length)}>
        {used.length + tracks.length === 0 && (
          <p className="note">
            {tr("还没有用在任何地方。从节点右侧的圆点拖一条线到场景")}{asset.type === 'audio' && tr("，或连到「输出」作为整片配乐")}{tr("。")}
          </p>
        )}
        <ul className="link-list">
          {tracks.map(([trackId]) => (
            <li key={trackId}>
              <button onClick={() => select({ kind: 'track', id: trackId })}>
                {tr("整片配乐")} <em>/ {trackId}</em>
              </button>
            </li>
          ))}
          {used.map(({ sceneId, layerId }) => (
            <li key={`${sceneId}/${layerId}`}>
              <button
                onClick={() => {
                  openScene(sceneId);
                  select({ kind: 'layer', sceneId, layerId });
                }}
              >
                {doc.scenes[sceneId].label ?? sceneId} <em>/ {layerId}</em>
              </button>
            </li>
          ))}
        </ul>
        {scenes.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) addLayer(e.target.value, id);
            }}
          >
            <option value="">{tr("添加到场景…")}</option>
            {scenes.map((sid) => (
              <option key={sid} value={sid}>
                {doc.scenes[sid].label ?? sid}
              </option>
            ))}
          </select>
        )}
        {(asset.type === 'audio' || asset.type === 'captions') && (
          <button className="btn btn-block" onClick={() => addTrack(id)}>
            {asset.type === 'audio' ? tr("♪ 设为整片配乐") : tr("设为整片字幕")}
          </button>
        )}
      </Section>
    </>
  );
}

function ScenePanel({ id }: { id: string }) {
  const doc = useEditor((s) => s.doc);
  const view = useEditor((s) => s.view);
  const element = ['scenes', id];
  const origin = useEditor((s) => originOf(s, element));
  const ov = useOverride(element);
  const scene = doc.scenes[id];
  if (!scene) return null;
  const inSequence = doc.sequence.includes(id);
  const available = Object.entries(doc.assets);
  const entries = sequenceEntries(doc);
  const entry = entries.find((e) => e.id === id);
  const before = entry ? entries[entries.indexOf(entry) - 1] : undefined;
  const wanted = scene.transition?.duration ?? DEFAULT_TRANSITION_FRAMES;

  return (
    <>
      <header className="panel-head">
        <div>
          <div className="panel-kicker">{tr("场景")}{inSequence ? tr(" · 第 {0} 个", doc.sequence.indexOf(id) + 1) : tr(" · 草稿")}</div>
          <h2>{scene.label ?? id}</h2>
        </div>
        <OriginBadge origin={origin} />
      </header>
      <div className="panel-actions">
        {view !== 'stage' && (
          <button className="btn btn-small btn-accent" onClick={() => openScene(id)}>{tr("编辑画面")}</button>
        )}
        <button className="btn btn-small" onClick={() => duplicateScene(id)}>{tr("复制")}</button>
        <button className="btn btn-small btn-danger" onClick={() => removeElements({ scenes: [id] })}>{tr("删除")}</button>
      </div>
      <Section title={tr("场景")}>
        <Row label={tr("名称")} {...ov(['label'])}>
          <input type="text" value={scene.label ?? ''} onChange={(e) => updateScene(id, { label: e.target.value }, { coalesce: `label:${id}` })} />
        </Row>
        <Row label={tr("时长")} {...ov(['duration'])}>
          <NumberInput
            value={scene.duration / doc.fps}
            min={0.1}
            step={0.1}
            suffix="s"
            onChange={(v) => v !== undefined && updateScene(id, { duration: Math.round(v * doc.fps) }, { coalesce: `dur:${id}` })}
          />
        </Row>
        <Row label={tr("背景色")} {...ov(['background'])}>
          <ColorInput value={scene.background ?? '#000000'} onChange={(v) => updateScene(id, { background: v ?? '#000000' }, { coalesce: `bg:${id}` })} />
        </Row>
        <Row label={tr("接入输出")}>
          <input
            type="checkbox"
            checked={inSequence}
            onChange={(e) => setSequence(e.target.checked ? [...doc.sequence, id] : doc.sequence.filter((x) => x !== id))}
          />
        </Row>
      </Section>
      <Section title={tr("转场（进入本场景时）")}>
        {/* Reset the transition as a whole: removing one by hand leaves no "type" to point at. */}
        <Row label={tr("方式")} {...ov(['transition'])}>
          <Select
            value={scene.transition?.type ?? 'none'}
            options={TRANSITIONS}
            onChange={(v) => setTransition(id, v === 'none' ? null : { ...scene.transition, type: v })}
          />
        </Row>
        {scene.transition && (
          <Row label={tr("时长")} {...ov(['transition', 'duration'])}>
            <NumberInput
              value={wanted / doc.fps}
              min={1 / doc.fps}
              step={0.1}
              suffix="s"
              onChange={(v) =>
                v !== undefined &&
                setTransition(id, { ...scene.transition!, duration: Math.max(1, Math.round(v * doc.fps)) }, { coalesce: `transition:${id}` })
              }
            />
          </Row>
        )}
        <p className="note">
          {!inSequence
            ? tr("草稿场景不在成片里，接入输出后转场才生效。")
            : !before
              ? tr("这是第一个场景，前面没有画面可以过渡，转场不生效。")
              : !scene.transition
                ? tr("从「{0}」直接切过来。", doc.scenes[before.id]?.label ?? before.id)
                : tr("与「{0}」重叠播放 {1}，成片相应缩短。{2}", doc.scenes[before.id]?.label ?? before.id, formatTime(entry!.overlap, doc.fps), entry!.overlap < wanted ? tr("重叠最多占两个场景中较短者的一半，已自动缩短。") : '')}
        </p>
      </Section>
      <Section title={tr("图层（{0}）", Object.keys(scene.layers).length)}>
        <ul className="link-list">
          {Object.keys(scene.layers).map((layerId) => (
            <li key={layerId}>
              <button onClick={() => select({ kind: 'layer', sceneId: id, layerId })}>{layerId}</button>
            </li>
          ))}
        </ul>
        <select
          value=""
          onChange={(e) => {
            if (e.target.value) addLayer(id, e.target.value);
          }}
        >
          <option value="">{tr("添加素材为图层…")}</option>
          {available.map(([assetId, asset]) => (
            <option key={assetId} value={assetId}>
              {asset.label ?? assetId}
            </option>
          ))}
        </select>
      </Section>
    </>
  );
}

function OutputPanel({ onExport }: { onExport: () => void }) {
  const doc = useEditor((s) => s.doc);
  const ov = useOverride([]);
  const drafts = Object.keys(doc.scenes).filter((id) => !doc.sequence.includes(id));
  const tracks = Object.entries(doc.tracks ?? {});
  const sounds = Object.entries(doc.assets).filter(([, a]) => a.type === 'audio' || a.type === 'captions');
  const move = (index: number, by: number) => {
    const next = [...doc.sequence];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    setSequence(next);
  };
  const setVideo = (field: 'width' | 'height' | 'fps') => (v: number | undefined) => {
    if (v === undefined || v < 1) return;
    edit((d) => void (d[field] = Math.round(v)), { coalesce: `video:${field}` });
  };

  return (
    <>
      <header className="panel-head">
        <div>
          <div className="panel-kicker">{tr("输出")}</div>
          <h2>{doc.name ?? tr("未命名视频")}</h2>
        </div>
      </header>
      <div className="panel-actions">
        <button className="btn btn-small btn-accent" onClick={() => setView('preview')}>{tr("预览成片")}</button>
        <button className="btn btn-small" onClick={onExport}>{tr("导出 MP4")}</button>
      </div>
      <Section title={tr("画面@@frame")}>
        <div className="grid2">
          <Row label={tr("宽")} {...ov(['width'])}>
            <NumberInput value={doc.width} min={16} onChange={setVideo('width')} />
          </Row>
          <Row label={tr("高")} {...ov(['height'])}>
            <NumberInput value={doc.height} min={16} onChange={setVideo('height')} />
          </Row>
          <Row label={tr("帧率")} {...ov(['fps'])}>
            <NumberInput value={doc.fps} min={1} max={120} suffix="fps" onChange={setVideo('fps')} />
          </Row>
        </div>
      </Section>
      <Section
        title={tr("播放顺序 · {0}", formatTime(totalFrames(doc), doc.fps))}
        action={
          ov(['sequence']).overridden ? (
            <button className="reset" title={tr("还原为代码中的顺序")} onClick={ov(['sequence']).onReset}>↺</button>
          ) : undefined
        }
      >
        {doc.sequence.length === 0 && <p className="note">{tr("还没有场景接入输出。")}</p>}
        <ol className="sequence">
          {doc.sequence.map((id, i) => (
            <li key={id}>
              <button className="sequence-name" onClick={() => select({ kind: 'scene', id })}>
                {doc.scenes[id]?.label ?? id}
                <em>{formatTime(doc.scenes[id]?.duration ?? 0, doc.fps)}</em>
              </button>
              <button className="btn btn-tiny" disabled={i === 0} onClick={() => move(i, -1)} aria-label={tr("上移")}>↑</button>
              <button className="btn btn-tiny" disabled={i === doc.sequence.length - 1} onClick={() => move(i, 1)} aria-label={tr("下移")}>↓</button>
              <button className="btn btn-tiny" onClick={() => setSequence(doc.sequence.filter((x) => x !== id))} aria-label={tr("移出")}>✕</button>
            </li>
          ))}
        </ol>
        {drafts.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) setSequence([...doc.sequence, e.target.value]);
            }}
          >
            <option value="">{tr("接入草稿场景…")}</option>
            {drafts.map((id) => (
              <option key={id} value={id}>
                {doc.scenes[id].label ?? id}
              </option>
            ))}
          </select>
        )}
      </Section>
      <Section title={tr("整片音轨与字幕（{0}）", tracks.length)}>
        {tracks.length === 0 && <p className="note">{tr("贯穿整片的音乐、旁白或字幕。把音频或字幕节点连到「输出」，或在下面选择。")}</p>}
        <ul className="link-list">
          {tracks.map(([id, track]) => (
            <li key={id}>
              <button onClick={() => select({ kind: 'track', id })}>
                {doc.assets[track.asset]?.type === 'captions' ? tr("字幕") : '♪'} {doc.assets[track.asset]?.label ?? track.asset}
                {doc.assets[track.asset]?.type === 'audio' && <em>{tr("音量")} {Math.round((track.media?.volume ?? 1) * 100)}%</em>}
              </button>
            </li>
          ))}
        </ul>
        {sounds.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) addTrack(e.target.value);
            }}
          >
            <option value="">{tr("添加音频或字幕…")}</option>
            {sounds.map(([id, a]) => (
              <option key={id} value={id}>
                {a.label ?? id}
              </option>
            ))}
          </select>
        )}
      </Section>
    </>
  );
}

export function Inspector({ onExport }: { onExport: () => void }) {
  const selection = useEditor((s) => s.selection);
  const view = useEditor((s) => s.view);
  const sceneId = useEditor((s) => s.sceneId);

  if (selection?.kind === 'layer') {
    const ids = selectedLayerIds(selection, selection.sceneId);
    if (ids.length > 1) return <MultiPanel sceneId={selection.sceneId} ids={ids} />;
    return <LayerPanel key={`${selection.sceneId}/${selection.layerId}`} sceneId={selection.sceneId} layerId={selection.layerId} />;
  }
  if (selection?.kind === 'asset') return <AssetPanel key={selection.id} id={selection.id} />;
  if (selection?.kind === 'scene') return <ScenePanel key={selection.id} id={selection.id} />;
  if (selection?.kind === 'track') return <TrackPanel key={selection.id} id={selection.id} />;
  if (selection?.kind === 'output') return <OutputPanel onExport={onExport} />;
  if (view === 'stage' && sceneId) return <ScenePanel key={sceneId} id={sceneId} />;

  return (
    <div className="panel-empty">
      <h2>{tr("没有选中任何东西")}</h2>
      <p>{tr("点一个节点查看和修改它的属性。")}</p>
      <ul>
        <li>{tr("从素材右侧的圆点拖线到场景，素材就成为场景里的一个图层。")}</li>
        <li>{tr("把场景依次连到「输出」，决定播放顺序。")}</li>
        <li>{tr("把音频连到「输出」，作为贯穿整片的配乐。")}</li>
        <li>{tr("双击场景进入画面编辑，直接拖动、缩放、改时间。")}</li>
        <li>
          {tr("这里的每一处修改都只记在")} <code>canvas.json</code> {tr("里，不会改动代码。")}
        </li>
      </ul>
    </div>
  );
}

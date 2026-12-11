import { useEffect, useState } from 'react';
import { AiPanel, useAiPanelOpen } from './AiPanel';
import { ExportDialog } from './ExportDialog';
import { cx } from './fields';
import { FlowCanvas } from './FlowCanvas';
import { Inspector } from './Inspector';
import { BAKE_NOTE, LayersView } from './LayersView';
import { Preview } from './Preview';
import { ConflictBanner } from './ConflictBanner';
import { DiagramEditor } from './DiagramEditor';
import { StageEditor } from './StageEditor';
import {
  duplicateAsset,
  duplicateLayers,
  duplicateScene,
  groupLayers,
  setLocked,
  ungroupLayers,
  unlocked,
  layerFrame,
  redo,
  removeElements,
  select,
  selectedLayerIds,
  selectLayers,
  setFrame,
  setPlaying,
  setView,
  undo,
  updateLayersPose,
  useEditor,
  type View,
} from './store';
import { listChanges } from '../core/patch';
import { poseAt } from '../core/pose';
import { coversFrame } from './geometry';
import { lang, setLang, tr } from './i18n';

const TABS: [View, string, string][] = [
  ['flow', tr("流程"), tr("素材、场景和播放顺序的节点画布")],
  ['stage', tr("画面"), tr("所见即所得地调整一个场景")],
  ['preview', tr("预览"), tr("从头到尾播放成片")],
  ['layers', tr("调整记录"), tr("查看和还原所有手动调整")],
];

const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
};

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const typing = isTyping(e.target);

      if (mod && key === 'z' && !typing) {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && key === 'y' && !typing) {
        e.preventDefault();
        return redo();
      }
      if (typing) return;

      const { view, selection, playing, doc, frame, sceneId } = useEditor.getState();

      const picked = selectedLayerIds(selection, sceneId);

      if (mod && key === 'd') {
        e.preventDefault();
        if (selection?.kind === 'layer') duplicateLayers(selection.sceneId, picked);
        if (selection?.kind === 'asset') duplicateAsset(selection.id);
        if (selection?.kind === 'scene') duplicateScene(selection.id);
        return;
      }
      if (view !== 'stage') return;

      if (e.code === 'Space') {
        e.preventDefault();
        return setPlaying(!playing);
      }
      const scene = doc.scenes[sceneId];
      const duration = scene?.duration ?? 1;
      if (key === ',' || key === '.') {
        setPlaying(false);
        return setFrame(Math.max(0, Math.min(duration - 1, frame + (key === '.' ? 1 : -1))));
      }
      if (mod && key === 'a' && scene) {
        e.preventDefault();
        // Everything with a box on the stage, except backgrounds (same rule as box selection).
        const state = useEditor.getState();
        return selectLayers(
          sceneId,
          Object.keys(scene.layers).filter((id) => {
            const layer = scene.layers[id];
            if (layer.locked || doc.assets[layer.asset]?.type === 'audio') return false;
            return !coversFrame(poseAt(layer, layerFrame(state, sceneId, id)), doc.width, doc.height);
          }),
        );
      }
      if (key === 'escape') return select({ kind: 'scene', id: sceneId });
      if (picked.length === 0 || !scene) return;

      if (mod && key === 'g') {
        e.preventDefault();
        return e.shiftKey ? ungroupLayers(sceneId, picked) : void groupLayers(sceneId, picked);
      }
      if (mod && e.shiftKey && key === 'l') {
        e.preventDefault();
        return setLocked(sceneId, picked, picked.some((id) => !scene.layers[id]?.locked));
      }
      // Below: changes made on the stage, which locked layers are exempt from.
      const movable = unlocked(scene, picked);
      if (movable.length === 0) return;

      if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        return removeElements({ layers: movable.map((layerId) => ({ sceneId, layerId })) });
      }
      const step = e.shiftKey ? 10 : 1;
      const nudge: Record<string, [number, number]> = {
        arrowleft: [-step, 0],
        arrowright: [step, 0],
        arrowup: [0, -step],
        arrowdown: [0, step],
      };
      if (nudge[key]) {
        e.preventDefault();
        const [dx, dy] = nudge[key];
        const state = useEditor.getState();
        updateLayersPose(
          sceneId,
          Object.fromEntries(
            movable.map((id) => {
              const pose = poseAt(scene.layers[id], layerFrame(state, sceneId, id));
              return [id, { x: Math.round(pose.x) + dx, y: Math.round(pose.y) + dy }];
            }),
          ),
          { coalesce: `nudge:${movable.join(',')}` },
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function SaveStatus() {
  const saveState = useEditor((s) => s.saveState);
  const storage = useEditor((s) => s.storage);
  const where = storage === 'file' ? 'canvas.json' : tr("浏览器本地");
  const text =
    saveState === 'saving' ? tr("保存中…") : saveState === 'error' ? tr("保存失败") : tr("已保存到 {0}", where);
  return (
    <span className={cx('save-status', `save-${saveState}`)} title={tr("手动调整会自动保存，不会写入代码文件")}>
      <i />
      {text}
    </span>
  );
}

export function App() {
  const ready = useEditor((s) => s.ready);
  const view = useEditor((s) => s.view);
  const name = useEditor((s) => s.doc.name);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const orphanCount = useEditor((s) => s.orphans.length);
  const edits = useEditor((s) => listChanges(s.patch, s.base).length);
  const hasDiagrams = useEditor((s) => Object.values(s.doc.assets).some((a) => a.type === 'diagram'));
  const [exporting, setExporting] = useState(false);
  const [aiOpen, setAiOpen] = useAiPanelOpen();
  // Left by the bake dialog just before the page reloads with the rewritten code. It is only
  // believed if it is fresh and the manual edits really went down, i.e. the bake took effect.
  const [bakeNote, setBakeNote] = useState<{ baked: number; kept: number; before: number; at: number } | null>(() => {
    try {
      const note = JSON.parse(sessionStorage.getItem(BAKE_NOTE) ?? 'null');
      return note && Date.now() - note.at < 30_000 ? note : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.removeItem(BAKE_NOTE); // show it once
    } catch {
      // nothing to clear
    }
  }, [ready]);
  const baked = bakeNote && edits < bakeNote.before ? bakeNote : null;
  useShortcuts();

  if (!ready) return <div className="boot">{tr("正在载入项目…")}</div>;

  const showInspector = view === 'flow' || view === 'stage';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden />
          <strong>ReelGraph</strong>
          <span className="brand-project">{name ?? tr("未命名视频")}</span>
        </div>
        <nav className="tabs" aria-label={tr("视图")}>
          {[...TABS, ...(hasDiagrams ? ([['diagram', tr("图示"), tr("拖动参数化图示、查看检查结果")]] as [View, string, string][]) : [])].map(([id, label, title]) => (
            <button key={id} className={cx('tab', view === id && 'is-active')} title={title} onClick={() => setView(id)}>
              {label}
              {id === 'layers' && edits > 0 && <span className="tab-count">{edits}</span>}
            </button>
          ))}
        </nav>
        <div className="topbar-right">
          <SaveStatus />
          <button
            className="btn btn-lang"
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
            title={lang === 'zh' ? tr("切换到英文界面") : tr("切换到中文界面")}
            aria-label={tr("界面语言")}
            data-lang={lang}
          >
            {/* i18n-ignore-start: each language is named in itself */}
            {lang === 'zh' ? 'EN' : '中'}
            {/* i18n-ignore-end */}
          </button>
          <button className="btn btn-icon" onClick={undo} disabled={!canUndo} title={tr("撤销（Ctrl/⌘ + Z）")} aria-label={tr("撤销")}>
            ↶
          </button>
          <button className="btn btn-icon" onClick={redo} disabled={!canRedo} title={tr("重做（Ctrl/⌘ + Shift + Z）")} aria-label={tr("重做")}>
            ↷
          </button>
          {__HAS_API__ && (
            <button
              className={cx('btn', aiOpen && 'is-on')}
              onClick={() => setAiOpen(!aiOpen)}
              aria-pressed={aiOpen}
              title={tr("让 AI 修改 video.tsx 和组件")}
            >
              {tr("AI 助手")}
            </button>
          )}
          <button className="btn btn-accent" onClick={() => setExporting(true)}>
            {tr("导出 MP4")}
          </button>
        </div>
      </header>

      <ConflictBanner />

      {orphanCount > 0 && view !== 'layers' && (
        <div className="banner">
          {tr("有")} {orphanCount} {tr("处手动调整指向的元素在代码里已经不存在，已被搁置，不影响成片。")}
          <button className="btn btn-small" onClick={() => setView('layers')}>
            {tr("查看")}
          </button>
        </div>
      )}

      {baked && (
        <div className="banner banner-ok">
          {tr("已把")} {baked.baked} {tr("处手动调整写进 video.tsx，成片没有变化。")}
          {baked.kept > 0 && tr("{0} 处写不进源码，仍留在画布层。", baked.kept)}
          <button className="btn btn-small" onClick={() => setBakeNote(null)}>
            {tr("知道了")}
          </button>
        </div>
      )}

      <main className="main">
        <section className="workspace">
          {view === 'flow' && <FlowCanvas />}
          {view === 'stage' && <StageEditor />}
          {view === 'preview' && <Preview />}
          {view === 'layers' && <LayersView />}
          {view === 'diagram' && <DiagramEditor />}
        </section>
        {showInspector && (
          <aside className="inspector">
            <Inspector onExport={() => setExporting(true)} />
          </aside>
        )}
        {__HAS_API__ && aiOpen && <AiPanel onClose={() => setAiOpen(false)} />}
      </main>

      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
    </div>
  );
}

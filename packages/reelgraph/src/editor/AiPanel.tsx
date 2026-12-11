/**
 * AI panel: talk to a model that edits video.tsx and the components.
 *
 * The work happens on the dev server (scripts/ai-agent.mjs); this panel sends
 * messages and shows progress by polling. The conversation lives on the server,
 * so it survives the page reload that follows every change.
 */
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { cx } from './fields';
import { selectedLayerIds, useEditor, type EditorState } from './store';
import { tr } from './i18n';

interface LogEntry {
  id: number;
  kind: 'user' | 'assistant' | 'step' | 'check' | 'check-failed' | 'error' | 'note' | 'changes';
  text?: string;
  detail?: string;
  failed?: boolean;
  run?: number;
  files?: { path: string; created: boolean; deleted?: boolean; added: number; removed: number }[];
}

interface Backend {
  id: 'api' | 'claude-code' | 'codex';
  label: string;
  ready: boolean;
  detail?: string;
}

interface AiState {
  running: boolean;
  config: { ready: true; provider: string; model: string; host: string } | { ready: false; error: string };
  undoable: number | null;
  log: LogEntry[];
  backend: Backend['id'];
  backends: Backend[];
}

// i18n-ignore-start: what the AI is told about the editor's state, not interface text
const VIEW_NAMES: Record<EditorState['view'], string> = { flow: '流程', stage: '画面', preview: '预览', layers: '调整记录', diagram: '图示' };

/** What the user is looking at, so "this title" and "here" mean something to the model. */
export function describeContext(s: Pick<EditorState, 'view' | 'sceneId' | 'selection' | 'frame' | 'doc'> & { diagram?: EditorState['diagram'] }): string {
  const parts = [`视图：${VIEW_NAMES[s.view]}`];
  if (s.view === 'diagram' && s.diagram) parts.push(`正在编辑的图示：assets.${s.diagram.id}`);
  const scene = s.doc.scenes[s.sceneId];
  if (s.view === 'stage' && scene) {
    parts.push(`场景：${s.sceneId}${scene.label ? `（${scene.label}）` : ''}`);
    parts.push(`播放头：场景内第 ${s.frame} 帧（${(s.frame / s.doc.fps).toFixed(2)} 秒）`);
  }
  const sel = s.selection;
  if (sel?.kind === 'layer') {
    const ids = selectedLayerIds(sel, sel.sceneId);
    parts.push(`选中图层：${ids.map((id) => `${sel.sceneId}.${id}（素材 ${s.doc.scenes[sel.sceneId]?.layers[id]?.asset ?? '?'}）`).join('、')}`);
  } else if (sel?.kind === 'asset') parts.push(`选中素材：${sel.id}`);
  else if (sel?.kind === 'scene' && s.view !== 'stage') parts.push(`选中场景：${sel.id}`);
  else if (sel?.kind === 'track') parts.push(`选中整片轨道：${sel.id}`);
  return parts.join('；');
}
// i18n-ignore-end

async function call(path: string, body?: unknown): Promise<AiState> {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const OPEN_KEY = 'reelgraph:ai-open';

export function useAiPanelOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return sessionStorage.getItem(OPEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const set = useCallback((value: boolean) => {
    setOpen(value);
    try {
      sessionStorage.setItem(OPEN_KEY, value ? '1' : '0');
    } catch {
      // not remembered
    }
  }, []);
  return [open, set];
}

function Entry({ entry, undoable, onUndo, busy }: { entry: LogEntry; undoable: boolean; onUndo: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  switch (entry.kind) {
    case 'user':
      return <div className="ai-msg ai-user">{entry.text}</div>;
    case 'assistant':
      return <div className="ai-msg ai-assistant">{entry.text}</div>;
    case 'changes':
      return (
        <div className="ai-changes">
          <div className="ai-changes-title">{tr("改动了")} {entry.files!.length} {tr("个文件")}</div>
          {entry.files!.map((f) => (
            <div key={f.path} className="ai-file">
              <span className="mono">{f.path}</span>
              <span className="ai-delta">
                {f.created && <em>{tr("新建")} </em>}
                {f.deleted && <em>{tr("已删除")} </em>}
                <ins>+{f.added}</ins> <del>−{f.removed}</del>
              </span>
            </div>
          ))}
          {undoable && (
            <button className="btn btn-small ai-undo" onClick={onUndo} disabled={busy}>
              {tr("撤销这次修改")}
            </button>
          )}
        </div>
      );
    default:
      return (
        <div className={cx('ai-step', `ai-${entry.kind}`, entry.failed && 'ai-step-failed')}>
          <span className="ai-step-text">{entry.text}</span>
          {entry.detail && entry.kind !== 'step' && (
            <button className="ai-more" onClick={() => setOpen(!open)}>
              {open ? tr("收起") : tr("详情")}
            </button>
          )}
          {entry.detail && entry.kind === 'step' && <span className="ai-step-detail">{entry.detail}</span>}
          {open && <pre className="ai-detail">{entry.detail}</pre>}
        </div>
      );
  }
}

export function AiPanel({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<AiState | null>(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const context = useEditor(describeContext);
  const listRef = useRef<HTMLDivElement>(null);
  const running = state?.running ?? false;

  const refresh = useCallback(async () => {
    try {
      setState(await call('/api/ai'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(refresh, 600);
    return () => clearInterval(timer);
  }, [running, refresh]);

  const count = state?.log.length ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count, running]);

  const act = async (path: string, body: unknown = {}) => {
    try {
      setState(await call(path, body));
      setError('');
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || running) return;
    if (await act('/api/ai', { text, context })) setDraft('');
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const config = state?.config;

  return (
    <aside className="ai-panel" aria-label={tr("AI 助手")}>
      <header className="ai-head">
        <div>
          <strong>{tr("AI 助手")}</strong>
          {state?.backends && (
            <select
              className="ai-backend"
              aria-label={tr("由谁来改")}
              value={state.backend}
              disabled={running}
              onChange={(e) => void act('/api/ai/backend', { id: e.target.value })}
              title={tr("API：用你配置的 key 调用模型。本机 Claude Code / Codex：用你电脑上已登录的程序和它的套餐额度。")}
            >
              {state.backends.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                  {b.ready ? '' : tr("（不可用）")}
                </option>
              ))}
            </select>
          )}
          {config?.ready && (
            <div className="ai-model" title={`${config.provider} · ${config.host}`}>
              {config.model}
            </div>
          )}
        </div>
        <div className="ai-head-actions">
          <button className="btn btn-small" onClick={() => act('/api/ai/reset')} disabled={running || count === 0} title={tr("清空对话，开始新话题")}>
            {tr("新对话")}
          </button>
          <button className="btn btn-icon" onClick={onClose} aria-label={tr("关闭 AI 助手")} title={tr("关闭")}>
            ×
          </button>
        </div>
      </header>

      <div className="ai-log" ref={listRef}>
        {config && !config.ready && state?.backend !== 'api' && (
          <div className="ai-setup">
            <p>{config.error}</p>
            <p>
              {tr("先在终端里安装")} {state?.backend === 'codex' ? 'Codex CLI' : 'Claude Code'}{tr("，运行一次")} <code>{state?.backend === 'codex' ? 'codex' : 'claude'}</code>{' '}
              {tr("并登录你的账号，然后重新打开这个面板。")}
            </p>
            <p className="ai-hint">{tr("ReelGraph 不接触你的账号：它在项目文件夹里启动这个程序，用量算在你登录的套餐或账号上。")}</p>
          </div>
        )}
        {config && !config.ready && state?.backend === 'api' && (
          <div className="ai-setup">
            <p>{config.error}</p>
            <pre>{tr("# 项目文件夹里的 .env.local\nANTHROPIC_API_KEY=sk-ant-...\n\n# 或者 OpenAI 兼容的接口\nOPENAI_API_KEY=sk-...\nOPENAI_BASE_URL=https://api.deepseek.com/v1\nREELGRAPH_AI_MODEL=deepseek-chat")}</pre>
            <p className="ai-hint">{tr("key 只保存在你的电脑上，由本地的 reelgraph dev 调用模型，不会发到浏览器。")}</p>
          </div>
        )}
        {config?.ready && count === 0 && (
          <div className="ai-empty">
            <p>{tr("用一句话描述想要的改动，AI 会直接修改 video.tsx 和组件，检查通过后编辑器自动刷新。")}</p>
            <ul>
              <li>{tr("把开场标题改成「新品发布」，字号大一点")}</li>
              <li>{tr("在数据图表场景后面加一个结尾场景，放公司名字")}</li>
              <li>{tr("让选中的图层从左边滑入")}</li>
            </ul>
            <p className="ai-hint">
              {tr("手动调整不会丢；每次修改都可以撤销。")}
              {state?.backend !== 'api' && tr(" 由本机的程序直接改文件，用的是它登录的账号和额度；结束后 ReelGraph 记下改了什么并自动检查。")}
            </p>
          </div>
        )}
        {state?.log.map((entry) => (
          <Entry
            key={entry.id}
            entry={entry}
            undoable={entry.kind === 'changes' && entry.run === state.undoable}
            onUndo={() => act('/api/ai/undo')}
            busy={running}
          />
        ))}
        {running && (
          <div className="ai-working">
            <span className="ai-spinner" aria-hidden />
            {tr("正在修改…")}
            <button className="btn btn-tiny" onClick={() => act('/api/ai/stop')}>
              {tr("停止")}
            </button>
          </div>
        )}
        {error && <div className="ai-step ai-error">{error}</div>}
      </div>

      <footer className="ai-compose">
        <div className="ai-context" title={tr("会随消息一起发给 AI")}>
          {context}
        </div>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          placeholder={config?.ready === false ? tr("先配置模型") : tr("想怎么改？Enter 发送，Shift+Enter 换行")}
          disabled={config?.ready === false}
          rows={3}
          aria-label={tr("给 AI 的消息")}
        />
        <button className="btn btn-accent ai-send" onClick={send} disabled={running || !draft.trim() || config?.ready === false}>
          {tr("发送")}
        </button>
      </footer>
    </aside>
  );
}

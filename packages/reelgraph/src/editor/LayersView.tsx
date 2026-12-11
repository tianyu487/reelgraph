/**
 * Makes the two-layer model visible: every manual edit, next to the value the
 * code would give, with a way to drop it. Also shows the raw canvas.json.
 */
import { useEffect, useMemo, useState } from 'react';
import { flushAutosave } from './persist';
import { combinePatches, getIn, listChanges } from '../core/patch';
import { discardOrphans, resetAll, resetToCode, useEditor } from './store';
import { tr } from './i18n';

const ROOT: Record<string, string> = { assets: tr("素材"), scenes: tr("场景"), tracks: tr("配乐"), sequence: tr("播放顺序") };
const GROUP: Record<string, string> = {
  layers: tr("图层"),
  style: tr("样式"),
  media: tr("播放"),
  props: tr("参数"),
  keyframes: tr("关键帧"),
  transition: tr("转场"),
};

/**
 * Readable name for one step of a path. Only the structural steps are
 * translated; ids keep their own name (a scene may well be called "media").
 */
function segmentLabel(path: string[], i: number): string {
  if (i === 0) return ROOT[path[0]] ?? path[0];
  const structural = i === 2 || (i === 4 && path[0] === 'scenes');
  return structural ? (GROUP[path[i]] ?? path[i]) : path[i];
}

/** A whole node, layer or track that exists only on the canvas (as opposed to one field of it). */
const isElement = (path: string[]) =>
  path.length === 2 || (path.length === 4 && path[0] === 'scenes' && path[2] === 'layers');

function show(value: unknown): string {
  if (value === undefined) return '—';
  if (value === null) return tr("已删除");
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

interface BakeResult {
  baked: string[][];
  kept: { path: string[]; reason: string }[];
  changed?: boolean;
  error?: string;
}

/** What survives a page reload, so the outcome can be shown once the new code is loaded. */
export const BAKE_NOTE = 'reelgraph:baked';

/** First shows what baking would do (a dry run), then does it. */
function BakeDialog({ onClose, changeCount }: { onClose: () => void; changeCount: number }) {
  const [plan, setPlan] = useState<BakeResult | null>(null);
  const [state, setState] = useState<'planning' | 'ready' | 'writing' | 'failed'>('planning');
  const [error, setError] = useState('');

  const call = async (dry: boolean): Promise<BakeResult> => {
    await flushAutosave(); // the command reads canvas.json from disk
    const res = await fetch(`/api/bake${dry ? '?dry=1' : ''}`, { method: 'POST' });
    const body = (await res.json()) as BakeResult;
    if (!res.ok) throw new Error(body.error ?? tr("请求失败（{0}）", res.status));
    return body;
  };
  const fail = (err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
    setState('failed');
  };

  useEffect(() => {
    let stale = false;
    call(true)
      .then((result) => {
        if (stale) return;
        setPlan(result);
        setState('ready');
      })
      .catch((err) => !stale && fail(err));
    return () => {
      stale = true;
    };
  }, []);

  const run = () => {
    setState('writing');
    // The dev server reloads this page the moment video.tsx is written, usually before the answer
    // to the request arrives (the reload even makes the request look failed). So a note for after
    // the reload is left beforehand; the app only believes it if the edits are really gone by then.
    try {
      sessionStorage.setItem(
        BAKE_NOTE,
        JSON.stringify({ baked: plan?.baked.length ?? 0, kept: plan?.kept.length ?? 0, before: changeCount, at: Date.now() }),
      );
    } catch {
      // no storage: the note is simply not shown
    }
    call(false)
      .then(() => setTimeout(() => location.reload(), 600)) // in case the reload did not happen by itself
      .catch(fail);
  };

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && state !== 'writing' && onClose()}>
      <div className="modal modal-wide" role="dialog" aria-label={tr("固化到代码")}>
        <h2>{tr("固化到代码")}</h2>
        {state === 'planning' && <p>{tr("正在检查哪些调整可以写进源码…")}</p>}
        {state === 'failed' && <p className="error">{tr("没有固化：")}{error}</p>}
        {state === 'writing' && <p>{tr("正在写入 video.tsx，完成后页面会自动刷新…")}</p>}
        {state === 'ready' && plan && (
          <>
            <p>
              {tr("将把")} <b>{plan.baked.length}</b> {tr("处手动调整写进")} <code>video.tsx</code>{tr("，并从画布层移除。 成片不会有任何变化；节点在流程画布上的位置仍留在画布层。")}
            </p>
            {plan.kept.length > 0 && (
              <>
                <p>{tr("有")} {plan.kept.length} {tr("处写不进源码，会继续留在画布层，照常生效：")}</p>
                <ul className="bake-kept">
                  {plan.kept.map((k) => (
                    <li key={k.path.join('/')}>
                      <code>{k.path.join(' › ')}</code>
                      <span>{k.reason}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className="note">
              {tr("这一步会改写源码文件，撤销记录也会清空。建议先提交一次版本管理，之后用 git diff 看改了什么。")}
            </p>
          </>
        )}
        <div className="modal-foot">
          <button className="btn" onClick={onClose} disabled={state === 'writing'}>
            {state === 'failed' ? tr("关闭") : tr("取消")}
          </button>
          {state === 'ready' && plan && plan.baked.length > 0 && (
            <button className="btn btn-accent" onClick={run}>
              {tr("写入")} {plan.baked.length} {tr("处")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function LayersView() {
  const base = useEditor((s) => s.base);
  const patch = useEditor((s) => s.patch);
  const orphans = useEditor((s) => s.orphans);
  const storage = useEditor((s) => s.storage);
  const orphanPatch = useEditor((s) => s.orphanPatch);
  const saved = useMemo(() => combinePatches(orphanPatch, patch), [orphanPatch, patch]);
  const changes = listChanges(patch, base);
  const moved = Object.keys(patch.layout ?? {}).length;
  const [baking, setBaking] = useState(false);

  return (
    <div className="layers-view">
      <div className="layers-main">
        <div className="layers-intro">
          <h2>{tr("代码层 + 画布层 = 成片")}</h2>
          <p>
            <b>{tr("代码层")}</b>{tr("是")} <code>video.tsx</code> {tr("和")} <code>components/</code>
            {tr("：组件和时间轴，由你或 AI 编写，可以随时重写。")}
            <b>{tr("画布层")}</b>{tr("是你在画布上做的手动调整，只记录改过的字段，保存在")}{' '}
            <code>{storage === 'file' ? 'canvas.json' : tr("这个浏览器的本地存储")}</code>{tr("。 两层按元素的 id 合并，所以重新生成代码不会冲掉手动调整；没碰过的字段始终跟随最新代码。")}
          </p>
          <div className="stat-row">
            <div className="stat">
              <strong>{changes.length}</strong>
              <span>{tr("处手动调整")}</span>
            </div>
            <div className="stat">
              <strong>{moved}</strong>
              <span>{tr("个节点被摆放过")}</span>
            </div>
            <button className="btn btn-danger" disabled={changes.length + moved + orphans.length === 0} onClick={resetAll}>
              {tr("全部还原为代码")}
            </button>
            <button
              className="btn btn-accent"
              disabled={!__HAS_API__ || changes.length === 0}
              title={__HAS_API__ ? tr("把这些调整写进 video.tsx，画布层清空") : tr("在线演示没有连接本地项目。本地运行时可用，或在终端执行 npm run bake")}
              onClick={() => setBaking(true)}
            >
              {tr("固化到代码…")}
            </button>
          </div>
        </div>

        {orphans.length > 0 && (
          <div className="orphans">
            <h3>{tr("已搁置的调整（")}{orphans.length}{tr("）")}</h3>
            <p>
              {tr("这些手动调整指向的元素在代码里已经不存在（被删除或改了 id）。它们不会影响成片，会一直保留到你丢弃为止；元素以原 id 回到代码后会自动重新生效。")}
            </p>
            <ul>
              {orphans.map((path) => (
                <li key={path.join('/')}>
                  <code>{path.join(' / ')}</code>
                </li>
              ))}
            </ul>
            <button className="btn btn-small" onClick={discardOrphans}>
              {tr("丢弃这些调整")}
            </button>
          </div>
        )}

        <table className="changes">
          <thead>
            <tr>
              <th>{tr("位置")}</th>
              <th>{tr("代码中的值")}</th>
              <th>{tr("画布上的值")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {changes.length === 0 && (
              <tr>
                <td colSpan={4} className="changes-empty">
                  {tr("还没有手动调整。去「流程」或「画面」里拖一拖、改一改，再回来看。")}
                </td>
              </tr>
            )}
            {changes.map(({ path, value }) => {
              const original = getIn(base, path);
              return (
                <tr key={path.join('/')}>
                  <td>
                    {path.map((seg, i) => (
                      <span key={i} className="seg">
                        {segmentLabel(path, i)}
                      </span>
                    ))}
                  </td>
                  <td className="mono">{original === undefined ? tr("（代码中没有）") : show(original)}</td>
                  <td className="mono">{original === undefined && value !== null && isElement(path) ? tr("画布新增") : show(value)}</td>
                  <td>
                    <button className="btn btn-tiny" onClick={() => resetToCode(path)} title={tr("丢弃这处调整")}>
                      {original === undefined && isElement(path) ? tr("移除") : tr("↺ 还原")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {baking && <BakeDialog onClose={() => setBaking(false)} changeCount={changes.length} />}

      <aside className="layers-json">
        <h3>{storage === 'file' ? 'canvas.json' : tr("画布层（JSON）")}</h3>
        <pre>{JSON.stringify(saved, null, 2)}</pre>
      </aside>
    </div>
  );
}

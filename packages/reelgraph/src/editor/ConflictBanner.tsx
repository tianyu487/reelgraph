/**
 * "The code changed something you adjusted by hand: which one do you want?"
 *
 * A manual edit covers the code's value. When the code later changes that same
 * value (you edited video.tsx, or the AI did), silently keeping the manual value
 * would hide the new code, so the editor asks. Until you answer, the picture keeps
 * the manual value: nothing changes by itself.
 */
import { compileDiagram } from '../core/diagram/build';
import { describeValue, paramView } from '../core/diagram/solve';
import type { DiagramAsset } from '../core/diagram/types';
import type { Conflict } from '../core/patch';
import type { VideoDoc } from '../core/types';
import { keepManual, takeCodeValue, useEditor } from './store';
import { tr } from './i18n';

const raw = (v: unknown) => (v === null || v === undefined ? tr("（没有）") : typeof v === 'string' ? `“${v}”` : JSON.stringify(v));

/** What the path is and how its values read, in words where we know the field. */
export function describeConflict(doc: VideoDoc, c: Conflict): { what: string; was: string; now: string; manual: string } {
  const [kind, id, field, name, leaf] = c.path;
  const asset = kind === 'assets' ? doc.assets[id] : undefined;
  if (asset?.type === 'diagram' && field === 'params' && leaf === 'value' && c.path.length === 5) {
    try {
      const compiled = compileDiagram(asset as DiagramAsset);
      const p = paramView(compiled, name);
      const fmt = (v: unknown) => (typeof v === 'number' ? describeValue(p, v) : raw(v));
      return {
        what: tr("图示「{0}」的{1}{2}", (asset as DiagramAsset).label ?? id, p.label ? `${p.label} ` : tr("参数 "), name),
        was: fmt(c.was),
        now: fmt(c.now),
        manual: fmt(c.manual),
      };
    } catch {
      // fall through to the plain description
    }
  }
  return { what: c.path.join(' › '), was: raw(c.was), now: raw(c.now), manual: raw(c.manual) };
}

export function ConflictBanner() {
  const conflicts = useEditor((s) => s.conflicts);
  const doc = useEditor((s) => s.doc);
  if (!conflicts.length) return null;
  return (
    <div className="banner banner-conflict" role="alert" aria-label={tr("代码与手动调整冲突")}>
      <div className="conflict-list">
        {conflicts.map((c) => {
          const d = describeConflict(doc, c);
          return (
            <div key={c.path.join('/')} className="conflict" data-path={c.path.join('/')}>
              <span>
                {tr("代码把")} <strong>{d.what}</strong> {tr("从")} {d.was} {tr("改成了")} {d.now}{tr("，但你手动设为")} {d.manual}{tr("。保留哪一个？")}
              </span>
              <button className="btn btn-small" onClick={() => keepManual(c.path)}>
                {tr("保留手动值")} {d.manual}
              </button>
              <button className="btn btn-small btn-accent" onClick={() => takeCodeValue(c.path)}>
                {tr("改用代码的")} {d.now}
              </button>
            </div>
          );
        })}
      </div>
      <p className="note">{tr("选择之前，画面继续使用手动值。")}</p>
    </div>
  );
}

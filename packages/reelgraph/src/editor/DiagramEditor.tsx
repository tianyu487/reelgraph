/**
 * The diagram view: the figure large, dragged directly, with its parameters and checks.
 *
 * Dragging solves for a parameter (solve.ts) and writes the parameter into the
 * canvas layer, never a coordinate. Objects that depend on no parameter move by
 * their literal coordinates. While an expression is being typed and does not
 * compile, the last valid picture stays up, with the errors listed.
 *
 * Checks run three ways: at the current time (live), over the time the diagram
 * is shown, and over the parameter ranges (scan.ts, in the background).
 */
import { gradientDefs } from '../core/diagram/gradient';
import { ImageItemView } from '../core/diagram/view';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { fromSI, parseUnit, toSI } from '../core/expr';
import { buildFigure, buildScene, compileDiagram, type CheckResult, type CompiledDiagram, type Item, type Scene } from '../core/diagram/build';
import { prepareDiagram } from '../core/diagram/index';
import { effectiveObject, facetEditPath, writeObjectFields } from '../core/diagram/facet';
import { scanRange, scanTime, type RangeScan, type TimeScan } from '../core/diagram/scan';
import {
  describeValue,
  dragCandidates,
  dragTo,
  literalMove,
  nearestAnchor,
  paramView,
  precisionOf,
  startDrag,
  type DragResult,
  type DragSession,
  type ParamView,
} from '../core/diagram/solve';
import type { DiagramAsset, DiagramObject } from '../core/diagram/types';
import { layerProblems, overridesAt, timingOf } from '../core/diagram/layer';
import { animatedParams } from '../core/pose';
import { layerRange } from '../core/timeline';
import type { Layer } from '../core/types';
import { cx } from './fields';
import { checkpoint, edit, openDiagram, openScene, resetToCode, select, setView, useEditor } from './store';
import { tr } from './i18n';

const TYPE_LABEL: Record<string, string> = {
  line: tr("线段"),
  polyline: tr("折线"),
  rect: tr("矩形"),
  circle: tr("圆"),
  arc: tr("圆弧"),
  spring: tr("弹簧"),
  ground: tr("地面"),
  guide: tr("参考线"),
  dimension: tr("尺寸标注"),
  vector: tr("矢量"),
  angle: tr("角度标注"),
  label: tr("文字"),
  axes: tr("坐标轴"),
  plot: tr("函数曲线"),
  points: tr("数据点"),
  dataLine: tr("数据折线"),
  repeat: tr("重复"),
};

/** Which parameter dragging an object changes, remembered until the page is reloaded. */
const choices = new Map<string, string>();

const prepared = new WeakSet<CompiledDiagram>();

/**
 * The compiled diagram to show: the current one, or, while the code is broken
 * (does not compile, or cannot be drawn at this time), the last valid one.
 */
function useCompiled(id: string, asset: DiagramAsset | undefined, t: number, overrides: Record<string, number>) {
  const fresh = useMemo(() => (asset ? compileDiagram(asset) : null), [asset]);
  const last = useRef<{ id: string; c: CompiledDiagram } | null>(null);
  const [, bump] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (!fresh || fresh.errors.length || prepared.has(fresh)) return;
    let alive = true;
    prepareDiagram(fresh)
      .then(() => {
        prepared.add(fresh);
        if (alive) bump((n) => n + 1);
      })
      .catch((err) => alive && setLoadError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, [fresh]);
  let problems: string[] = fresh?.errors ?? [];
  if (fresh && !fresh.errors.length && prepared.has(fresh)) {
    const probe = buildScene(fresh, t, overrides);
    const previous = last.current?.id === id ? last.current.c : null;
    if (!probe.errors.length || !previous || previous === fresh) {
      last.current = { id, c: fresh };
      problems = [];
    } else problems = probe.errors;
  }
  const shown = last.current?.id === id ? last.current.c : null;
  return { fresh, shown, stale: !!fresh && shown !== fresh, problems, loadError };
}

/** Layers that show a diagram, as [sceneId, layerId, label]. */
function layersOf(doc: ReturnType<typeof useEditor.getState>['doc'], id: string): { sceneId: string; layerId: string; label: string }[] {
  const out: { sceneId: string; layerId: string; label: string }[] = [];
  for (const [sceneId, scene] of Object.entries(doc.scenes)) {
    for (const [layerId, layer] of Object.entries(scene.layers)) {
      if (layer.asset === id) out.push({ sceneId, layerId, label: `${scene.label ?? sceneId} › ${layerId}` });
    }
  }
  return out;
}

/**
 * What is being edited and over which diagram times:
 * - the diagram itself (opened from its tab, the flow canvas or the inspector): its own values,
 *   at its own speed, over as long as it is first shown in the video;
 * - the diagram in one video layer (opened from that layer): the layer's start, speed and
 *   keyframed parameters.
 */
function useSpan(id: string, asset: DiagramAsset | undefined) {
  const doc = useEditor((s) => s.doc);
  const open = useEditor((s) => s.diagram);
  const at = asset?.at ?? 0;
  const uses = layersOf(doc, id);
  const chosen = open?.id === id && open.sceneId && open.layerId && doc.scenes[open.sceneId]?.layers[open.layerId]?.asset === id ? { sceneId: open.sceneId, layerId: open.layerId } : null;
  const shown = chosen ?? uses[0] ?? null;
  const scene = shown && doc.scenes[shown.sceneId];
  const layer: Layer | undefined = (chosen && doc.scenes[chosen.sceneId]?.layers[chosen.layerId]) || undefined;
  const frames = scene && shown ? layerRange(scene, scene.layers[shown.layerId]).duration : 1;
  const timing = asset && layer ? timingOf(asset, layer) : { from: at, speed: 1 };
  const speed = timing.speed > 0 ? timing.speed : 1;
  return { from: timing.from, to: timing.from + (speed * Math.max(0, frames - 1)) / doc.fps, fps: doc.fps, speed, where: chosen, layer, uses };
}

type Span = ReturnType<typeof useSpan>;

/** Parameter values the layer's keyframes give at diagram time t. */
const keyedAt = (span: Span) => (t: number) => (span.layer ? overridesAt(span.layer, { from: span.from, speed: span.speed }, t, span.fps) : {});

/** Background scans, restarted when the diagram changes; sliced so the editor stays responsive. */
function useScans(c: CompiledDiagram | null, span: Span) {
  const [time, setTime] = useState<TimeScan | null>(null);
  const [range, setRange] = useState<RangeScan | null>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    setTime(null);
    setRange(null);
    setProgress(0);
    if (!c) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const animated = span.layer ? animatedParams(span.layer) : [];
    const keyed = keyedAt(span);
    const timed = (c.checkInfo.some((i) => i.usesTime) || animated.length > 0) && span.to > span.from;
    const times = timed ? Array.from({ length: 25 }, (_, i) => span.from + ((span.to - span.from) * i) / 24) : [c.asset.at ?? 0];
    const samples = Math.max(120, Math.round(((span.to - span.from) / span.speed) * span.fps));
    const timeGen = scanTime(c, { from: span.from, to: span.to, samples, overridesAt: keyed, animated });
    const rangeGen = scanRange(c, { times, overridesAt: keyed, animated });
    let phase: 'time' | 'range' = 'time';
    const slice = () => {
      if (stop) return;
      const until = performance.now() + 12;
      while (performance.now() < until) {
        const gen = phase === 'time' ? timeGen : rangeGen;
        const r = gen.next();
        if (r.done) {
          if (phase === 'time') {
            setTime(r.value as TimeScan);
            phase = 'range';
            continue;
          }
          setRange(r.value as RangeScan);
          setProgress(1);
          return;
        }
        if (phase === 'range') setProgress(r.value);
      }
      timer = setTimeout(slice, 0);
    };
    timer = setTimeout(slice, 250); // wait until edits settle
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [c, span.from, span.to, span.fps, span.speed, span.layer]);
  return { time, range, progress };
}

function ItemView({ item, red, faint }: { item: Item; red?: boolean; faint?: boolean }) {
  const stroked = item.stroke && item.stroke !== 'none';
  const common = {
    transform: item.transform,
    fill: red && item.fill && item.fill !== 'none' && item.d && !item.text ? 'rgba(213,94,0,0.18)' : (item.fill ?? 'none'),
    stroke: red ? '#D55E00' : stroked ? item.stroke : undefined,
    strokeWidth: red ? Math.max(item.width ?? 0, 0.5) : stroked ? item.width : undefined,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    strokeDasharray: red ? undefined : item.dash,
    opacity: faint ? 0.45 : item.opacity,
    fillRule: item.fillRule,
  };
  if (item.image) return <ImageItemView image={item.image} opacity={common.opacity} />;
  if (item.icon) return <g dangerouslySetInnerHTML={{ __html: item.body ?? '' }} />;
  if (item.body !== undefined) return <g {...common} color={red ? '#D55E00' : item.color} dangerouslySetInnerHTML={{ __html: item.body }} />;
  return <path d={item.d} {...common} />;
}

/** Items grouped by object, in drawing order. */
function groups(scene: Scene) {
  const out: { id: string; items: Item[] }[] = [];
  for (const item of scene.items) {
    const last = out[out.length - 1];
    if (last?.id === item.id) last.items.push(item);
    else out.push({ id: item.id, items: [item] });
  }
  return out;
}

/**
 * The object under the pointer: what is painted there (a fill, a stroke, a glyph),
 * looking a few pixels around for thin lines; else the smallest box that contains
 * the point (1 mm of slack).
 */
function pickObject(scene: Scene, client: { clientX: number; clientY: number }, page: readonly [number, number]): string | null {
  const ring = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [5, 5], [-5, 5], [5, -5], [-5, -5]];
  for (const [dx, dy] of ring) {
    for (const el of document.elementsFromPoint(client.clientX + dx, client.clientY + dy)) {
      const owner = el.closest('[data-object]');
      if (owner && !el.closest('[data-red]')) return owner.getAttribute('data-object');
      if (el.tagName === 'svg') break; // reached the canvas itself
    }
  }
  return hitObject(scene, page);
}

/** The object whose box contains a page point: the smallest one (1 mm of slack). */
function hitObject(scene: Scene, p: readonly [number, number]): string | null {
  let best: string | null = null;
  let area = Infinity;
  for (const [id, b] of Object.entries(scene.boxes)) {
    if (p[0] < b.x0 - 1 || p[0] > b.x1 + 1 || p[1] < b.y0 - 1 || p[1] > b.y1 + 1) continue;
    const a = (b.x1 - b.x0 + 2) * (b.y1 - b.y0 + 2);
    if (a < area) {
      area = a;
      best = id;
    }
  }
  return best;
}

const showUnit = (p: ParamView, v: number) => fromSI(toSI(v, parseUnit(p.unit, { affine: true })), parseUnit(p.show, { affine: true }));
const fromShow = (p: ParamView, v: number) => fromSI(toSI(v, parseUnit(p.show, { affine: true })), parseUnit(p.unit, { affine: true }));
const shortNumber = (v: number) => String(Number(v.toPrecision(10)));

type Tip = { x: number; y: number; text: string; kind: 'ok' | 'limit' | 'blocked' | 'info' | 'error' };

interface Drag {
  object: string;
  down: [number, number];
  start: [number, number];
  mode: 'param' | 'literal';
  session?: DragSession;
  compiled: CompiledDiagram;
  changed: boolean;
}

export function DiagramEditor() {
  const doc = useEditor((s) => s.doc);
  const base = useEditor((s) => s.base);
  const open = useEditor((s) => s.diagram);
  const diagrams = Object.entries(doc.assets).filter(([, a]) => a.type === 'diagram').map(([id]) => id);
  const id = open && doc.assets[open.id]?.type === 'diagram' ? open.id : diagrams[0];
  const asset = id ? (doc.assets[id] as DiagramAsset) : undefined;
  const span = useSpan(id ?? '', asset);
  const [t, setT] = useState(() => {
    const s = useEditor.getState();
    if (open?.sceneId && open.layerId && open.sceneId === s.sceneId) {
      const scene = s.doc.scenes[open.sceneId];
      const layer = scene?.layers[open.layerId];
      if (scene && layer) return span.from + (span.speed * Math.max(0, s.frame - layerRange(scene, layer).start)) / s.doc.fps;
    }
    return span.from;
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<{ objects: string[]; check: number } | null>(null);
  const [preview, setPreview] = useState<{ values: Record<string, number>; where: string } | null>(null);
  const tClamped = Math.min(Math.max(t, span.from), span.to);
  const keyed = keyedAt(span)(tClamped);
  const values = { ...keyed, ...preview?.values };
  const animated = span.layer ? animatedParams(span.layer) : [];
  const { fresh, shown, stale, problems, loadError } = useCompiled(id ?? '', asset, tClamped, values);
  const [chooser, setChooser] = useState<{ object: string; x: number; y: number; candidates: string[] } | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [strobe, setStrobe] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const scans = useScans(stale ? null : shown, span);

  useEffect(() => {
    setSelected(null);
    setHighlight(null);
    setPreview(null);
    setChooser(null);
    setStrobe(false);
  }, [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setChooser(null);
      setPreview(null);
      setHighlight(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!id || !asset) {
    return (
      <div className="diagram-empty">
        <h2>{tr("这个项目还没有图示")}</h2>
        <p>{tr("图示用")} <code>reelgraph/diagram</code> {tr("在 video.tsx 里描述，放进 assets 后就会出现在这里。")}</p>
      </div>
    );
  }

  const showStrobe = strobe && !!shown?.snapshotTimes;
  const scene = shown ? (showStrobe ? buildFigure(shown, preview?.values ?? {}) : buildScene(shown, tClamped, values)) : null;
  const usesTime =
    animated.length > 0 ||
    (!!shown && [...shown.model.quantities.values()].some((q) => (q.kind === 'derived' || q.kind === 'state') && q.usesTime)) ||
    !!shown?.checkInfo.some((i) => i.usesTime);
  const driven = shown && span.layer ? layerProblems(shown, span.layer, tr("图层 {0} ", span.where?.layerId ?? '')) : { errors: [], warnings: [] };

  const toPage = (e: { clientX: number; clientY: number }): [number, number] => {
    const svg = svgRef.current!;
    const m = svg.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return [p.x, p.y];
  };

  const writeParam = (name: string, value: number) => {
    edit((d) => {
      const a = d.assets[id] as DiagramAsset;
      if (a.params?.[name]) a.params[name].value = value;
    }, { history: false });
  };

  const tipFor = (r: DragResult, e: { clientX: number; clientY: number }): Tip => ({
    x: e.clientX,
    y: e.clientY,
    text: r.message,
    kind: r.status === 'ok' ? (r.failing.length ? 'error' : 'ok') : r.status === 'min' || r.status === 'max' ? 'limit' : r.status === 'blocked' ? 'blocked' : 'info',
  });

  const beginDrag = (e: ReactPointerEvent<SVGSVGElement>, object: string, param: string | null) => {
    if (!shown || !scene) return;
    const p = toPage(e);
    const anchor = nearestAnchor(scene.anchors, object, p);
    const start = anchor ? scene.anchors[`${object}.${anchor}`] : p;
    let session: DragSession | undefined;
    if (param && anchor) session = startDrag(shown, { object, anchor, param, t: tClamped, overrides: keyed });
    drag.current = { object, down: p, start: [start[0], start[1]], mode: param ? 'param' : 'literal', session, compiled: shown, changed: false };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    if (session) setTip({ x: e.clientX, y: e.clientY, text: tr("拖动改变 {0} {1} = {2}", session.param.label ?? '', param, describeValue(session.param)), kind: 'info' });
  };

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || !scene || !shown) return;
    setChooser(null);
    if (preview || showStrobe) return; // previewing other values or the strobe figure: nothing to drag
    const p = toPage(e);
    const object = pickObject(scene, e, p);
    setSelected(object);
    if (!object) return;
    const all = dragCandidates(shown, object);
    const candidates = all.filter((p) => !animated.includes(p));
    if (all.length > 0 && candidates.length === 0) {
      setTip({ x: e.clientX, y: e.clientY, text: tr("{0} 只取决于由图层关键帧控制的参数（{1}），在关键帧里修改它们", object, all.join(tr("、"))), kind: 'info' });
      return;
    }
    if (candidates.length === 0) return beginDrag(e, object, null);
    const remembered = choices.get(`${id}/${object}`);
    const hint = shown.info[object]?.drag;
    const param = hint ?? (remembered && candidates.includes(remembered) ? remembered : candidates.length === 1 ? candidates[0] : null);
    if (!param) {
      const box = (e.currentTarget as Element).getBoundingClientRect();
      setChooser({ object, x: e.clientX - box.left, y: e.clientY - box.top, candidates });
      return;
    }
    beginDrag(e, object, param);
  };

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) {
      if (scene && !preview) setHover(pickObject(scene, e, toPage(e)));
      return;
    }
    const p = toPage(e);
    const delta: [number, number] = [p[0] - d.down[0], p[1] - d.down[1]];
    if (!d.changed && Math.hypot(delta[0], delta[1]) < 0.3) return;
    if (d.mode === 'param' && d.session) {
      const r = dragTo(d.session, [d.start[0] + delta[0], d.start[1] + delta[1]], { ignoreChecks: e.altKey });
      setTip(tipFor(r, e));
      const current = (useEditor.getState().doc.assets[id] as DiagramAsset).params?.[r.param]?.value;
      if (r.status !== 'independent' && r.status !== 'invalid' && r.value !== current) {
        if (!d.changed) checkpoint();
        d.changed = true;
        writeParam(r.param, r.value);
      }
      return;
    }
    const moved = literalMove(d.compiled, d.object, delta);
    if ('error' in moved) {
      setTip({ x: e.clientX, y: e.clientY, text: tr("不能拖动：{0}", moved.error), kind: 'info' });
      return;
    }
    if (!d.changed) checkpoint();
    d.changed = true;
    setTip({ x: e.clientX, y: e.clientY, text: Object.entries(moved.changes).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(tr("，")), kind: 'ok' });
    // an object of the figure's own, or a facet's copy for one group (written into that group's `over`)
    edit((doc2) => {
      writeObjectFields(doc2.assets[id] as DiagramAsset, d.object, moved.changes);
    }, { history: false });
  };

  const onPointerUp = () => {
    // a message about why nothing can be dragged stays until the next press
    if (drag.current) setTip(null);
    drag.current = null;
  };

  const choose = (object: string, param: string) => {
    choices.set(`${id}/${object}`, param);
    setChooser(null);
  };

  const red = new Set(highlight?.objects ?? []);
  const box = selected && scene?.boxes[selected];
  const hoverBox = hover && hover !== selected && scene?.boxes[hover];

  return (
    <div className="diagram-view">
      <div className="diagram-main">
        <div className="diagram-bar">
          {diagrams.length > 1 && (
            <select value={id} onChange={(e) => openDiagram(e.target.value)} aria-label={tr("图示")}>
              {diagrams.map((d) => (
                <option key={d} value={d}>
                  {(doc.assets[d] as DiagramAsset).label ?? d}
                </option>
              ))}
            </select>
          )}
          <strong className="diagram-title">{asset.label ?? id}</strong>
          {span.uses.length > 0 && (
            <select
              className="diagram-context"
              aria-label={tr("编辑的对象")}
              title={tr("图示本身：静态图和它自己的参数值。视频图层：按这个图层的速度和关键帧显示。")}
              value={span.where ? `${span.where.sceneId}/${span.where.layerId}` : ''}
              onChange={(e) => {
                const [sceneId, layerId] = e.target.value.split('/');
                openDiagram(id, e.target.value ? { sceneId, layerId } : undefined);
              }}
            >
              <option value="">{tr("图示本身")}</option>
              {span.uses.map((u) => (
                <option key={`${u.sceneId}/${u.layerId}`} value={`${u.sceneId}/${u.layerId}`}>
                  {tr("视频图层：")}{u.label}
                </option>
              ))}
            </select>
          )}
          {usesTime && span.to > span.from && (
            <label className="diagram-time">
              <span>t</span>
              <input
                type="range"
                min={span.from}
                max={span.to}
                step={1 / span.fps}
                value={tClamped}
                aria-label={tr("时间")}
                onChange={(e) => setT(Number(e.target.value))}
              />
              <output>{tClamped.toFixed(3)} s</output>
            </label>
          )}
          {shown?.snapshotTimes && (
            <label className="diagram-toggle" title={tr("导出时把这几个时刻叠在一张图里（频闪图）")}>
              <input type="checkbox" checked={strobe} onChange={(e) => setStrobe(e.target.checked)} />
              {tr("频闪图（导出效果）")}
            </label>
          )}
          {span.where && (
            <button
              className="btn btn-small"
              onClick={() => {
                openScene(span.where!.sceneId);
                select({ kind: 'layer', ...span.where! });
                setView('stage');
              }}
            >
              {tr("回到画面")}
            </button>
          )}
          <FigureExport id={id} />
        </div>

        {stale && problems.length > 0 && (
          <div className="diagram-error" role="alert">
            <strong>
              {fresh?.errors.length ? tr("代码有 {0} 处错误", problems.length) : tr("这一时刻画不出来")}{tr("，画面保持上一次有效的状态。")}
            </strong>
            <ul>
              {problems.slice(0, 6).map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        )}
        {loadError && <div className="diagram-error">{loadError}</div>}
        {preview && (
          <div className="diagram-preview" role="status">
            {tr("正在预览")} {preview.where}{tr("（参数没有改动）")}
            <button
              className="btn btn-small"
              onClick={() => {
                checkpoint();
                for (const [k, v] of Object.entries(preview.values)) writeParam(k, v);
                setPreview(null);
              }}
            >
              {tr("采用这组值")}
            </button>
            <button className="btn btn-small" onClick={() => setPreview(null)}>
              {tr("退出预览")}
            </button>
          </div>
        )}

        <div className="diagram-canvas">
          {scene ? (
            <svg
              ref={svgRef}
              data-testid="diagram-canvas"
              viewBox={`-2 -2 ${scene.width + 4} ${scene.height + 4}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onPointerLeave={() => !drag.current && setHover(null)}
              className={cx(drag.current && 'is-dragging')}
            >
              <rect x={0} y={0} width={scene.width} height={scene.height} fill="#fff" />
              {scene.items.some((i) => i.gradient) && <g dangerouslySetInnerHTML={{ __html: gradientDefs(scene.items) }} />}
              {groups(scene).map((g, gi) => (
                <g key={`${g.id}-${gi}`} data-object={g.id}>
                  {g.items.map((item, i) => (
                    <ItemView key={i} item={item} faint={item.aux} />
                  ))}
                </g>
              ))}
              {groups(scene)
                .filter((g) => red.has(g.id))
                .map((g, gi) => (
                  <g key={`red-${g.id}-${gi}`} data-red={g.id} pointerEvents="none">
                    {g.items.map((item, i) => (
                      <ItemView key={i} item={item} red />
                    ))}
                  </g>
                ))}
              {hoverBox && (
                <rect className="diagram-hover" x={hoverBox.x0 - 0.8} y={hoverBox.y0 - 0.8} width={hoverBox.x1 - hoverBox.x0 + 1.6} height={hoverBox.y1 - hoverBox.y0 + 1.6} />
              )}
              {box && (
                <>
                  <rect className="diagram-selected" x={box.x0 - 0.8} y={box.y0 - 0.8} width={box.x1 - box.x0 + 1.6} height={box.y1 - box.y0 + 1.6} />
                  {Object.entries(scene.anchors)
                    .filter(([k]) => k.startsWith(`${selected}.`))
                    .map(([k, [x, y]]) => (
                      <circle key={k} className="diagram-anchor" cx={x} cy={y} r={0.7}>
                        <title>{k}</title>
                      </circle>
                    ))}
                </>
              )}
            </svg>
          ) : (
            <div className="diagram-empty">{fresh?.errors.length ? tr("图示有错误，还没有可以显示的画面。") : tr("正在准备字体和公式…")}</div>
          )}
          {chooser && (
            <div className="diagram-chooser" style={{ left: chooser.x, top: chooser.y }} role="dialog" aria-label={tr("拖动改变哪个参数")}>
              <div className="diagram-chooser-title">{tr("拖动改变：")}</div>
              {chooser.candidates.map((p) => {
                const v = shown && paramView(shown, p);
                return (
                  <button key={p} className="btn btn-small" onClick={() => choose(chooser.object, p)}>
                    {v?.label ? `${v.label} ` : ''}
                    {p}
                  </button>
                );
              })}
              <p className="note">{tr("选择会记住；可以在右侧「对象」里更换。")}</p>
            </div>
          )}
          {tip && (
            <div className={cx('diagram-tip', `tip-${tip.kind}`)} style={{ left: tip.x + 14, top: tip.y + 14 }} role="status">
              {tip.text}
            </div>
          )}
        </div>
      </div>

      <aside className="inspector diagram-panel">
        {shown && scene && (
          <>
            <ParamsPanel c={shown} id={id} base={base.assets[id] as DiagramAsset | undefined} keyed={keyed} layerId={span.where?.layerId} />
            {selected && shown.info[selected] && (
              <ObjectPanel key={selected} c={shown} problems={problems} id={id} object={selected} onChoose={(p) => choose(selected, p)} />
            )}
            <ChecksPanel
              c={shown}
              scene={scene}
              driven={driven}
              time={scans.time}
              range={scans.range}
              progress={scans.progress}
              usesTime={usesTime && span.to > span.from}
              onShow={(check, objects, at, values) => {
                setHighlight({ objects, check });
                if (at !== undefined) setT(at);
                if (values) setPreview(values);
              }}
              highlighted={highlight?.check ?? null}
            />
          </>
        )}
      </aside>
    </div>
  );
}

function ParamsPanel({
  c,
  id,
  base,
  keyed,
  layerId,
}: {
  c: CompiledDiagram;
  id: string;
  base: DiagramAsset | undefined;
  keyed: Record<string, number>;
  layerId?: string;
}) {
  const names = [...c.model.quantities.values()].filter((q) => q.kind === 'param').map((q) => q.name);
  if (!names.length) return null;
  return (
    <section className="section" aria-label={tr("参数")}>
      <div className="section-head">
        <h3>{tr("参数")}</h3>
      </div>
      {names.map((name) => (
        <ParamRow
          key={name}
          p={paramView(c, name, keyed)}
          id={id}
          code={base?.params?.[name]?.value}
          animatedBy={name in keyed ? (layerId ?? tr("图层")) : undefined}
        />
      ))}
    </section>
  );
}

function ParamRow({ p, id, code, animatedBy }: { p: ParamView; id: string; code: number | undefined; animatedBy?: string }) {
  const shownValue = showUnit(p, p.value);
  const [text, setText] = useState(shortNumber(shownValue));
  const [problem, setProblem] = useState('');
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(shortNumber(showUnit(p, p.value)));
  }, [p.value, p.show, p.unit]);
  const overridden = !animatedBy && code !== undefined && code !== p.value;
  const locked = p.fixed || !!animatedBy;
  const apply = (raw: string, history = true) => {
    const v = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(v)) return setProblem(tr("不是数字"));
    const value = fromShow(p, v);
    const tiny = precisionOf(p) * 1e-6;
    if ((p.min !== undefined && value < p.min - tiny) || (p.max !== undefined && value > p.max + tiny)) {
      return setProblem(tr("超出范围 {0} – {1}", p.min === undefined ? '' : describeValue(p, p.min), p.max === undefined ? '' : describeValue(p, p.max)));
    }
    setProblem('');
    edit(
      (d) => {
        const a = d.assets[id] as DiagramAsset;
        if (a.params?.[p.name]) a.params[p.name].value = Number(value.toPrecision(12));
      },
      history ? { coalesce: `param:${id}:${p.name}` } : { history: false },
    );
  };
  const lo = p.min === undefined ? undefined : showUnit(p, p.min);
  const hi = p.max === undefined ? undefined : showUnit(p, p.max);
  return (
    <div className="param-row" data-param={p.name}>
      <div className="param-head">
        <span className="param-name" title={p.source ? tr("来源：{0}", p.source) : undefined}>
          {p.label ? `${p.label} ` : ''}
          <code>{p.name}</code>
        </span>
        {p.fixed && <span className="badge badge-code" title={tr("固定参数：不参与拖动，也不在取值范围内检查")}>{tr("固定")}</span>}
        {animatedBy && (
          <span className="badge badge-canvas" title={tr("由图层 {0} 的关键帧控制：这里显示当前时刻的值。在关键帧里修改。", animatedBy)}>
            {tr("关键帧")}
          </span>
        )}
        {overridden && (
          <button
            className="reset"
            title={tr("已在画布上调整。代码里是 {0}，点击还原", describeValue(p, code!))}
            aria-label={tr("还原 {0}", p.name)}
            onClick={() => resetToCode(['assets', id, 'params', p.name, 'value'])}
          >
            ↺
          </button>
        )}
      </div>
      <div className="param-controls">
        <label className="num">
          <input
            type="number"
            value={text}
            disabled={locked}
            aria-label={tr("{0}（{1}）", p.name, p.show || tr("无单位"))}
            step={showUnit(p, precisionOf(p))}
            onFocus={() => (focused.current = true)}
            onBlur={() => {
              focused.current = false;
              setText(shortNumber(showUnit(p, p.value)));
              setProblem('');
            }}
            onChange={(e) => {
              setText(e.target.value);
              apply(e.target.value);
            }}
          />
          {p.show && <span className="num-suffix">{p.show}</span>}
        </label>
        {lo !== undefined && hi !== undefined && !locked && (
          <input
            type="range"
            min={lo}
            max={hi}
            step={showUnit(p, precisionOf(p))}
            value={shownValue}
            aria-label={tr("{0} 滑块", p.name)}
            onPointerDown={() => checkpoint()}
            onChange={(e) => apply(e.target.value, false)}
          />
        )}
      </div>
      {overridden && <div className="param-code">{tr("代码里：")}{describeValue(p, code!)}</div>}
      {problem && <div className="note note-error">{problem}</div>}
    </div>
  );
}

/** Fields of an object that hold expressions, as [label, path] pairs. */
function exprFields(o: DiagramObject): [string, (string | number)[]][] {
  const out: [string, (string | number)[]][] = [];
  const rec = o as unknown as Record<string, unknown>;
  const pointish = ['from', 'to', 'center', 'at', 'size', 'value', 'range', 'extent', 'step'];
  for (const key of ['from', 'to', 'center', 'at', 'size', 'value', 'range', 'extent', 'step', 'r', 'rotate', 'radius', 'diameter', 'lead', 'offset', 'x', 'y', 'fn', 'count', 'text']) {
    const v = rec[key];
    if (pointish.includes(key) && Array.isArray(v) && v.length === 2) {
      out.push([`${key} x`, [key, 0]], [`${key} y`, [key, 1]]);
    } else if (typeof v === 'string' || (typeof v === 'number' && key !== 'coils')) {
      out.push([key, [key]]);
    }
  }
  return out;
}

function ObjectPanel({
  c,
  problems,
  id,
  object,
  onChoose,
}: {
  c: CompiledDiagram;
  problems: string[];
  id: string;
  object: string;
  onChoose: (param: string) => void;
}) {
  const asset = useEditor((s) => s.doc.assets[id] as DiagramAsset | undefined);
  const spec = useMemo(() => effectiveObject(asset, object), [asset, object]);
  const info = c.info[object];
  const candidates = dragCandidates(c, object);
  const hint = info?.drag;
  const [choice, setChoice] = useState(() => hint ?? choices.get(`${id}/${object}`) ?? (candidates.length === 1 ? candidates[0] : ''));
  if (!spec || !info) return null;
  const errors = problems.filter((m) => m.startsWith(`objects.${object}.`) || m.startsWith(tr("objects.{0}：", object)));
  return (
    <section className="section" aria-label={tr("对象")}>
      <div className="section-head">
        <h3>
          {tr("对象")} <code>{object}</code> · {TYPE_LABEL[spec.type] ?? spec.type}
        </h3>
      </div>
      <p className="note">
        {info.params.length ? tr("取决于：{0}", info.params.join(tr("、"))) : tr("不取决于任何参数：拖动时直接改它的坐标")}
        {info.usesTime && tr("；随时间变化")}
      </p>
      {candidates.length > 1 && !hint && (
        <label className="row">
          <span className="row-label">{tr("拖动改变")}</span>
          <select
            value={choice}
            aria-label={tr("拖动改变")}
            onChange={(e) => {
              setChoice(e.target.value);
              onChoose(e.target.value);
            }}
          >
            <option value="" disabled>
              {tr("（第一次拖动时选择）")}
            </option>
            {candidates.map((p) => (
              <option key={p} value={p}>
                {paramView(c, p).label ? `${paramView(c, p).label} ` : ''}
                {p}
              </option>
            ))}
          </select>
        </label>
      )}
      {hint && <p className="note">{tr("拖动改变")} {hint}{tr("（代码里的 drag 提示）")}</p>}
      {exprFields(spec).map(([label, path]) => (
        <ExprField key={label} id={id} object={object} label={label} path={path} />
      ))}
      {errors.map((m) => (
        <p key={m} className="note note-error">
          {m}
        </p>
      ))}
    </section>
  );
}

function ExprField({ id, object, label, path }: { id: string; object: string; label: string; path: (string | number)[] }) {
  // a facet's object: as expanded for its group (the code's value is the expansion of the code's facet)
  const docAsset = useEditor((s) => s.doc.assets[id] as DiagramAsset | undefined);
  const baseAsset = useEditor((s) => s.base.assets[id] as DiagramAsset | undefined);
  const at = (o: unknown) => {
    let cur = o;
    for (const k of path) cur = (cur as Record<string | number, unknown> | undefined)?.[k];
    return cur;
  };
  const effective = useMemo(() => effectiveObject(docAsset, object), [docAsset, object]);
  const value = at(effective);
  const codeValue = useMemo(() => at(effectiveObject(baseAsset, object)), [baseAsset, object, path.join('.')]);
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value === undefined ? '' : String(value));
  }, [value]);
  const write = (raw: string) => {
    const trimmed = raw.trim();
    const next: string | number = trimmed === '0' ? 0 : typeof codeValue === 'number' && Number.isFinite(Number(trimmed)) && trimmed !== '' ? Number(trimmed) : raw;
    edit(
      (d) => {
        // the whole top-level field, with this part changed (a facet's patch replaces arrays whole)
        const a = d.assets[id] as DiagramAsset;
        const top = structuredClone((effectiveObject(a, object) as unknown as Record<string | number, unknown> | undefined)?.[path[0]]);
        if (path.length === 1) writeObjectFields(a, object, { [path[0]]: next });
        else {
          let cur = top as Record<string | number, unknown>;
          for (const k of path.slice(1, -1)) cur = cur[k] as Record<string | number, unknown>;
          cur[path[path.length - 1]] = next;
          writeObjectFields(a, object, { [path[0]]: top });
        }
      },
      { coalesce: `expr:${id}:${object}:${path.join('.')}` },
    );
  };
  const field = path.join('.');
  const overridden = codeValue !== undefined && String(codeValue) !== String(value);
  return (
    <div className="row">
      <div className="row-label">
        <span>{label}</span>
        {overridden && (
          <button
            className="reset"
            title={tr("代码里是 {0}，点击还原", String(codeValue))}
            onClick={() => {
              const where = docAsset && facetEditPath(docAsset, object);
              // a facet's object: drop the group's patch of this field (the facet's own value shows again)
              resetToCode(where && where[0] === 'facets' ? ['assets', id, ...where, String(path[0])] : ['assets', id, 'objects', object, ...path.map(String)]);
            }}
          >
            ↺
          </button>
        )}
      </div>
      <div className="row-control">
        <input
          className="expr-input"
          value={text}
          spellCheck={false}
          aria-label={`${object}.${field}`}
          onFocus={() => (focused.current = true)}
          onBlur={() => (focused.current = false)}
          onChange={(e) => {
            setText(e.target.value);
            write(e.target.value);
          }}
        />
      </div>
    </div>
  );
}

function ChecksPanel({
  c,
  scene,
  driven,
  time,
  range,
  progress,
  usesTime,
  onShow,
  highlighted,
}: {
  c: CompiledDiagram;
  scene: Scene;
  driven: { errors: string[]; warnings: string[] };
  time: TimeScan | null;
  range: RangeScan | null;
  progress: number;
  usesTime: boolean;
  onShow: (check: number, objects: string[], at?: number, values?: { values: Record<string, number>; where: string }) => void;
  highlighted: number | null;
}) {
  const relevant = (r: CheckResult) => {
    // the objects named in the check itself, not everything they hang on
    if (r.objects) return r.objects;
    const spec = c.asset.checks?.[r.index];
    if (!spec) return [];
    if (spec.kind === 'attached') return [spec.a, spec.b].map((x) => x.split('.')[0]);
    if (spec.kind === 'inside' || spec.kind === 'noOverlap') return spec.objects;
    return [];
  };
  const count = scene.checks.length;
  const failed = scene.checks.filter((r) => !r.ok).length;
  return (
    <section className="section" aria-label={tr("检查")}>
      <div className="section-head">
        <h3>{tr("检查")}</h3>
        <span className={cx('check-sum', failed ? 'is-bad' : 'is-good')}>{count === 0 ? tr("没有检查") : failed ? tr("{0} 项未通过", failed) : tr("全部通过")}</span>
      </div>
      {count === 0 && <p className="note">{tr("用 holds、attached、inside、noOverlap 为这张图写检查（见 AGENTS.md）。")}</p>}
      {[...driven.errors, ...driven.warnings, ...scene.errors].map((m) => (
        <p key={m} className="note note-error">
          {m}
        </p>
      ))}
      <ul className="check-list" aria-label={tr("当前时刻的检查")}>
        {scene.checks.map((r) => (
          <li key={r.index}>
            <button
              className={cx('check-item', r.ok ? 'is-ok' : 'is-bad', highlighted === r.index && 'is-active')}
              onClick={() => onShow(r.index, relevant(r))}
              data-check={r.index}
            >
              <span className="check-mark">{r.ok ? '✓' : '✗'}</span>
              <span>{r.message}</span>
            </button>
          </li>
        ))}
      </ul>

      {usesTime && count > 0 && (
        <>
          <h4 className="check-sub">{tr("整段时间")}</h4>
          {!time ? (
            <p className="note">{tr("检查中…")}</p>
          ) : time.failures.length === 0 ? (
            <p className="note check-good">{tr("整段时间内都通过（")}{time.samples} {tr("个时刻，失败处精确到 1 ms）")}</p>
          ) : (
            <ul className="check-list" aria-label={tr("随时间的检查")}>
              {time.failures.map((f) => (
                <li key={f.check.index}>
                  <button className={cx('check-item', 'is-bad', highlighted === f.check.index && 'is-active')} onClick={() => onShow(f.check.index, relevant(f.check), f.t)}>
                    <span className="check-mark">✗</span>
                    <span>
                      t = {f.t.toFixed(3)} {tr("s 起：")}{f.check.message}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {count > 0 && (
        <>
          <h4 className="check-sub">{tr("参数取值范围")}</h4>
          {!range ? (
            <div className="progress" aria-label={tr("取值范围检查进度")}>
              <div style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          ) : (
            <>
              {range.unbounded.map((p) => (
                <p key={p} className="note note-error">
                  {tr("参数")} {p} {tr("出现在检查里，但没有写取值范围（min–max），无法检查。")}
                </p>
              ))}
              {range.failures.length === 0 ? (
                <p className="note check-good">{tr("在整个取值范围内都通过（")}{range.samples} {tr("组参数）")}</p>
              ) : (
                <ul className="check-list" aria-label={tr("取值范围内的检查")}>
                  {range.failures.map((f) => (
                    <li key={f.check.index}>
                      <button
                        className={cx('check-item', 'is-bad', highlighted === f.check.index && 'is-active')}
                        onClick={() => onShow(f.check.index, relevant(f.check), f.t, { values: f.values, where: f.where })}
                      >
                        <span className="check-mark">✗</span>
                        <span>
                          {f.where} {tr("时")}{f.t !== undefined && usesTime ? tr("（t = {0} s）", f.t.toFixed(2)) : ''}{tr("：")}{f.check.message}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {range.failures.length > 0 && <p className="note">{tr("缩小参数的取值范围，或修改图。点一项可以预览那组值。")}</p>}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Exports this diagram as SVG, PDF and PNG through the dev server (`reelgraph figure`). */
function FigureExport({ id }: { id: string }) {
  const [state, setState] = useState<{ running: boolean; files?: string[]; warnings?: string[]; error?: string } | null>(null);
  const saveState = useEditor((s) => s.saveState);
  if (!__HAS_API__) return null;
  const run = async () => {
    setState({ running: true });
    // the export reads canvas.json: wait for the manual edits to be saved
    for (let i = 0; i < 50 && useEditor.getState().saveState !== 'saved'; i++) await new Promise((r) => setTimeout(r, 100));
    try {
      const res = await fetch('/api/figure', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
      const body = await res.json();
      setState({ running: false, ...body });
    } catch {
      setState({ running: false, error: tr("连接不到本地开发服务。请确认 npm run dev 仍在运行。") });
    }
  };
  return (
    <div className="figure-export">
      <button className="btn btn-small btn-accent" onClick={run} disabled={state?.running || saveState === 'error'}>
        {state?.running ? tr("导出中…") : tr("导出 SVG / PDF / PNG")}
      </button>
      {state && !state.running && (
        <div className="figure-export-result" role="status">
          {state.error && <p className="note note-error">{state.error}</p>}
          {(state.warnings ?? []).map((w) => (
            <p key={w} className="note note-error">
              {w}
            </p>
          ))}
          {state.files && (
            <p className="note">
              {tr("已导出到 figures/：")}
              {state.files.map((f) => (
                <a key={f} href={`/api/figure/file?name=${encodeURIComponent(f)}`} download={f}>
                  {f}
                </a>
              ))}
            </p>
          )}
          <button className="btn btn-tiny" onClick={() => setState(null)}>
            {tr("关闭")}
          </button>
        </div>
      )}
    </div>
  );
}

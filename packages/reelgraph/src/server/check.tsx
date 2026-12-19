/**
 * Checks a project the way the editor will use it, without a browser.
 * Loaded on the dev server with Vite's ssrLoadModule after the AI panel changed
 * code: the structure must hold together and every scene must draw. Problems are
 * reported in words a model (or a person) can act on.
 */
import { renderToString } from 'react-dom/server';
import { buildFigure, compileDiagram, markFaceSourcesSet, prepareDiagram, setFaceSources, checkName } from '../core/diagram';
import { colourAudit, layoutNotes, offPage, seriesRelations, markersOf, styleNotes } from '../core/diagram/audit';
import { fontsReady } from '../core/diagram/fonts-node';
import { layerProblems, overridesAt, timingOf } from '../core/diagram/layer';
import { firstDrawError, run, scanRange, scanText, scanTime } from '../core/diagram/scan';
import type { DiagramAsset } from '../core/diagram/types';
import { resolveDoc, type Patch } from '../core/patch';
import { animatedParams } from '../core/pose';
import { layerRange, sequenceEntries, totalFrames } from '../core/timeline';
import type { VideoDoc, VideoProject } from '../core/types';
import { kindsOf } from './figure';
import { VideoView } from '../core/view';

export interface CheckResult {
  errors: string[];
  warnings: string[];
  /** One line about the video, e.g. "6 个场景，19.6 秒". */
  summary: string;
}

const firstLines = (err: unknown) =>
  err instanceof Error ? `${err.message}${err.stack ? `\n${err.stack.split('\n').slice(1, 4).join('\n')}` : ''}` : String(err);

/**
 * Diagrams must be right, not only drawable: they compile, their checks hold at
 * the static time, over each parameter's whole range, and over the time each
 * layer shows them (with the layer's speed and keyframed parameters).
 */
async function checkDiagrams(doc: VideoDoc, errors: string[], warnings: string[]) {
  const ids = Object.keys(doc.assets).filter((id) => doc.assets[id]?.type === 'diagram');
  if (!ids.length) return;
  fontsReady(setFaceSources, markFaceSourcesSet);
  for (const id of ids) {
    const asset = doc.assets[id] as DiagramAsset;
    const c = compileDiagram(asset);
    if (c.errors.length) {
      errors.push(...c.errors.slice(0, 8).map((m) => `图示 ${id}：${m}`));
      continue;
    }
    await prepareDiagram(c);
    // the layout is settled by drawing; what does not fit is found there
    if (c.errors.length) {
      errors.push(...c.errors.slice(0, 8).map((m) => `图示 ${id}：${m}`));
      continue;
    }
    const figure = buildFigure(c);
    figure.errors.forEach((m) => errors.push(`图示 ${id} 在静态时刻画不出来：${m}`));
    for (const r of figure.checks) if (!r.ok) errors.push(`图示 ${id} 的检查未通过（${checkName(r.index)}）：${r.message}`);
    // the compiled asset: objects split by `by` (name·group) with their frames, insets and cells placed, legends expanded
    // notes of the figure itself (thinned labels, how a map's scale varies, box plots of few values, …)
    for (const s of [...(c.notes ?? []), ...(c.layout?.notes ?? []), ...offPage(figure), ...layoutNotes(figure, c.asset), ...styleNotes(figure, c.asset)]) warnings.push(`图示 ${id}（建议）：${s}`);
    for (const s of colourAudit(figure, kindsOf(c.asset), seriesRelations(c.asset), markersOf(c.asset))) warnings.push(`图示 ${id}（建议）：${s}`);
    const range = run(scanRange(c, { times: [asset.at ?? 0] }));
    for (const p of range.unbounded) errors.push(`图示 ${id}：参数 ${p} 出现在检查里，但没有取值范围（min–max）`);
    for (const f of range.failures) {
      if (figure.checks.find((r) => r.index === f.check.index && !r.ok)) continue;
      errors.push(`图示 ${id}：在取值范围内检查未通过（${checkName(f.check.index)}）：${f.where} 时，${f.check.message}。请缩小这些参数的取值范围（min–max），或修改图。`);
    }
    // text collisions need the whole picture; each parameter alone at the ends of its range
    // and insets over data: the whole-picture checks that already fail at the current values are not repeated
    {
      const failed = figure.checks.filter((r) => (r.index === -2 || r.index === -3 || r.index === -4) && !r.ok).map((r) => r.index);
      if (failed.length < 3) {
        const text = run(scanText(c, { times: [asset.at ?? 0], skip: failed }));
        if (text) errors.push(`图示 ${id}：在取值范围内检查未通过（${checkName(text.index)}）：${text.where} 时，${text.message}。请修改图，或缩小这个参数的取值范围。`);
      }
    }
    for (const [sceneId, scene] of Object.entries(doc.scenes)) {
      for (const [layerId, layer] of Object.entries(scene.layers)) {
        if (layer.asset !== id) continue;
        const where = `场景 ${sceneId} 的图层 ${layerId}`;
        const driven = layerProblems(c, layer, `${where} `);
        errors.push(...driven.errors);
        warnings.push(...driven.warnings);
        if (driven.errors.length) continue;
        const timing = timingOf(asset, layer);
        const frames = layerRange(scene, layer).duration;
        const to = timing.from + (timing.speed * Math.max(0, frames - 1)) / doc.fps;
        const animated = animatedParams(layer);
        const keyed = (t: number) => overridesAt(layer, timing, t, doc.fps);
        const samples = Math.max(120, frames);
        const time = run(scanTime(c, { from: timing.from, to, samples, overridesAt: keyed, animated }));
        for (const f of time.failures) errors.push(`${where}：图示 ${id} 在 t = ${f.t.toFixed(3)} s 起检查未通过（${checkName(f.check.index)}）：${f.check.message}`);
        // text collisions at 60 moments over the time the layer shows
        const moments = Array.from({ length: 60 }, (_, k) => timing.from + ((to - timing.from) * k) / 59);
        // every moment must draw: a frame that cannot would show its error message in the video
        const broken = firstDrawError(c, { times: [...moments, to], overridesAt: keyed });
        if (broken) {
          errors.push(`${where}：图示 ${id} 在 t = ${broken.t.toFixed(3)} s 画不出来（图层的时间从 ${timing.from} s 走到 ${Number(to.toFixed(3))} s）：${broken.message}`);
          continue;
        }
        const text = run(scanText(c, { times: moments, overridesAt: keyed, animated, ranges: false }));
        if (text) errors.push(`${where}：图示 ${id} 在 t = ${text.t.toFixed(3)} s 检查未通过（${checkName(text.index)}）：${text.message}`);
      }
    }
  }
}

const ANIM_PRESETS: unknown[] = ['none', 'fade', 'fadeUp', 'fadeDown', 'scale', 'slideLeft', 'slideRight'];
const EASE_NAMES: unknown[] = ['linear', 'inQuad', 'outQuad', 'inOutQuad', 'inCubic', 'outCubic', 'inOutCubic', 'outBack', 'hold'];
const TRANSITIONS: unknown[] = ['fade', 'fadeBlack', 'slideLeft', 'slideRight', 'slideUp', 'slideDown', 'wipe', 'zoom'];

export async function checkProject(project: VideoProject | undefined, patch: Patch = {}, options: { structureOnly?: boolean } = {}): Promise<CheckResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!project || typeof project !== 'object' || !project.doc) {
    return { errors: ['video.tsx 的默认导出不是 defineVideo({...}) 的结果。'], warnings, summary: '' };
  }
  const { doc, components = {} } = project;
  for (const key of ['width', 'height', 'fps'] as const) {
    if (!(Number(doc[key]) > 0)) errors.push(`defineVideo 的 ${key} 必须是正数，现在是 ${JSON.stringify(doc[key])}。`);
  }
  const assets = doc.assets ?? {};
  const scenes = doc.scenes ?? {};
  for (const [id, asset] of Object.entries(assets)) {
    if (asset?.type === 'component' && !components[asset.component]) {
      errors.push(`素材 ${id} 使用组件 "${asset.component}"，但它没有登记在 defineVideo 的 components 里。`);
    }
  }
  for (const [sceneId, scene] of Object.entries(scenes)) {
    if (!Number.isInteger(scene?.duration) || scene.duration <= 0) {
      errors.push(`场景 ${sceneId} 的 duration 必须是正整数（帧数），现在是 ${JSON.stringify(scene?.duration)}。`);
    }
    for (const [layerId, layer] of Object.entries(scene?.layers ?? {})) {
      if (!assets[layer.asset]) errors.push(`场景 ${sceneId} 的图层 ${layerId} 引用了不存在的素材 ${layer.asset}。`);
      const where = `场景 ${sceneId} 的图层 ${layerId}`;
      // names that are not in the list would be ignored silently (no animation, linear easing)
      for (const key of ['enter', 'exit'] as const) {
        const v = layer[key];
        if (v !== undefined && !ANIM_PRESETS.includes(v)) errors.push(`${where}的 ${key} 写的是 ${JSON.stringify(v)}，可用的有：${ANIM_PRESETS.join('、')}。`);
      }
      const dur = Number.isInteger(scene?.duration) ? scene.duration : 0;
      if (dur > 0 && typeof layer.start === 'number' && layer.start >= dur) warnings.push(`${where}从第 ${layer.start} 帧开始，但场景只有 ${dur} 帧：它不会按预期出现。`);
      const life = dur > 0 ? dur - Math.max(0, Math.round(layer.start ?? 0)) : 0;
      const shown = Math.min(life, Math.round(layer.duration ?? life));
      for (const [k, kf] of Object.entries(layer.keyframes ?? {})) {
        if (kf?.ease !== undefined && !EASE_NAMES.includes(kf.ease)) errors.push(`${where}第 ${k} 帧关键帧的 ease 写的是 ${JSON.stringify(kf.ease)}，可用的有：${EASE_NAMES.join('、')}。`);
        if (!/^\d+$/.test(k)) errors.push(`${where}的关键帧 ${JSON.stringify(k)} 不是帧号（从图层出现时数起的非负整数）。`);
        else if (shown > 0 && Number(k) > shown - 1) warnings.push(`${where}的关键帧在第 ${k} 帧，但这个图层只显示 ${shown} 帧（0–${shown - 1}）：动画到不了这个关键帧的值。`);
      }
    }
    // a diagram layer paints its page (white unless style.background says otherwise): one laid over another hides it
    {
      const diagrams = Object.entries(scene?.layers ?? {}).filter(([, l]) => (assets[l.asset] as { type?: string } | undefined)?.type === 'diagram');
      const span = (l: (typeof diagrams)[number][1]) => {
        const a = Math.max(0, Math.round(l.start ?? 0));
        return [a, a + Math.round(l.duration ?? scene.duration - a)] as const;
      };
      diagrams.forEach(([upId, up], k) => {
        const bg = up.style?.background;
        if (bg === 'transparent' || bg === 'none') return;
        for (const [loId, lo] of diagrams.slice(0, k)) {
          const [a0, a1] = span(up);
          const [b0, b1] = span(lo);
          if (Math.min(a1, b1) <= Math.max(a0, b0)) continue;
          const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
          const [ux, uy, uw, uh] = [num(up.x, 0), num(up.y, 0), num(up.w, doc.width), num(up.h, doc.height)];
          const [lx, ly, lw, lh] = [num(lo.x, 0), num(lo.y, 0), num(lo.w, doc.width), num(lo.h, doc.height)];
          const ox = Math.max(0, Math.min(ux + uw, lx + lw) - Math.max(ux, lx));
          const oy = Math.max(0, Math.min(uy + uh, ly + lh) - Math.max(uy, ly));
          if (ox * oy >= 0.5 * lw * lh) {
            warnings.push(`场景 ${sceneId}：图示图层 ${upId} 盖在图层 ${loId} 上面，图示图层的底是不透明的，会把下面的图挡住。要叠放，给上面的图层写 style: { background: 'transparent' }。`);
            break; // once per covering layer
          }
        }
      });
    }
    const tr = scene?.transition;
    if (tr !== undefined && !TRANSITIONS.includes(tr?.type)) errors.push(`场景 ${sceneId} 的转场 type 写的是 ${JSON.stringify(tr?.type)}，可用的有：${TRANSITIONS.join('、')}。`);
  }
  for (const id of doc.sequence ?? []) {
    if (!scenes[id]) errors.push(`sequence 里的场景 ${id} 不存在。`);
  }
  // a scene is one stretch of the film: listed twice it would still play once
  for (const id of new Set((doc.sequence ?? []).filter((s, k, all) => all.indexOf(s) !== k))) {
    errors.push(`sequence 里场景 ${id} 写了不止一次：一个场景只播放一次。要重复播放，用 scene(...) 再定义一个内容相同的场景（换一个名字）。`);
  }
  for (const [id, track] of Object.entries(doc.tracks ?? {})) {
    if (!assets[track.asset]) errors.push(`整片轨道 ${id} 引用了不存在的素材 ${track.asset}。`);
  }
  if (errors.length || options.structureOnly) return { errors, warnings, summary: '' };

  const { doc: final, orphans } = resolveDoc(doc, patch);
  if (orphans.length) {
    warnings.push(
      `画布层里有 ${orphans.length} 处手动调整找不到对应元素（${orphans
        .slice(0, 5)
        .map((o) => o.join('/'))
        .join('、')}）。多半是改了 id；如果是同一个元素，请恢复原来的 id。`,
    );
  }
  const entries = sequenceEntries(final);
  if (entries.length === 0) warnings.push('sequence 是空的，成片没有画面。');

  for (const entry of entries) {
    const frames = [...new Set([entry.start, entry.start + Math.floor(entry.duration / 2), entry.start + entry.duration - 1])];
    for (const frame of frames) {
      try {
        renderToString(<VideoView doc={final} frame={frame} components={components} />);
      } catch (err) {
        errors.push(`场景 ${entry.id} 在第 ${frame} 帧画不出来：${firstLines(err)}`);
        break;
      }
    }
  }
  if (!errors.length) {
    try {
      await checkDiagrams(final, errors, warnings);
    } catch (err) {
      errors.push(`检查图示时出错：${firstLines(err)}`);
    }
  }
  const total = totalFrames(final);
  return {
    errors,
    warnings,
    summary: `${entries.length} 个场景，${(total / final.fps).toFixed(1)} 秒`,
  };
}

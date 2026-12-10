/**
 * Checks a project the way the editor will use it, without a browser.
 * Loaded on the dev server with Vite's ssrLoadModule after the AI panel changed
 * code: the structure must hold together and every scene must draw. Problems are
 * reported in words a model (or a person) can act on.
 */
import { renderToString } from 'react-dom/server';
import { buildFigure, compileDiagram, markFaceSourcesSet, prepareDiagram, setFaceSources, checkName } from '../core/diagram';
import { colourAudit, seriesRelations, markersOf } from '../core/diagram/audit';
import { fontsReady } from '../core/diagram/fonts-node';
import { layerProblems, overridesAt, timingOf } from '../core/diagram/layer';
import { run, scanRange, scanText, scanTime } from '../core/diagram/scan';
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
      const failed = figure.checks.filter((r) => (r.index === -2 || r.index === -3) && !r.ok).map((r) => r.index);
      if (failed.length < 2) {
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
        const text = run(scanText(c, { times: moments, overridesAt: keyed, animated, ranges: false }));
        if (text) errors.push(`${where}：图示 ${id} 在 t = ${text.t.toFixed(3)} s 检查未通过（${checkName(text.index)}）：${text.message}`);
      }
    }
  }
}

export async function checkProject(project: VideoProject | undefined, patch: Patch = {}): Promise<CheckResult> {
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
    }
  }
  for (const id of doc.sequence ?? []) {
    if (!scenes[id]) errors.push(`sequence 里的场景 ${id} 不存在。`);
  }
  for (const [id, track] of Object.entries(doc.tracks ?? {})) {
    if (!assets[track.asset]) errors.push(`整片轨道 ${id} 引用了不存在的素材 ${track.asset}。`);
  }
  if (errors.length) return { errors, warnings, summary: '' };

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

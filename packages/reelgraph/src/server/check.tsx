/**
 * Checks a project the way the editor will use it, without a browser.
 * Loaded on the dev server with Vite's ssrLoadModule after the AI panel changed
 * code: the structure must hold together and every scene must draw. Problems are
 * reported in words a model (or a person) can act on.
 */
import { renderToString } from 'react-dom/server';
import { resolveDoc, type Patch } from '../core/patch';
import { sequenceEntries, totalFrames } from '../core/timeline';
import type { VideoProject } from '../core/types';
import { VideoView } from '../core/view';

export interface CheckResult {
  errors: string[];
  warnings: string[];
  /** One line about the video, e.g. "6 个场景，19.6 秒". */
  summary: string;
}

const firstLines = (err: unknown) =>
  err instanceof Error ? `${err.message}${err.stack ? `\n${err.stack.split('\n').slice(1, 4).join('\n')}` : ''}` : String(err);

export function checkProject(project: VideoProject | undefined, patch: Patch = {}): CheckResult {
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
  const total = totalFrames(final);
  return {
    errors,
    warnings,
    summary: `${entries.length} 个场景，${(total / final.fps).toFixed(1)} 秒`,
  };
}

import type { VideoDoc } from './types';

/**
 * The canvas layer is a JSON Merge Patch (RFC 7396) over the code layer:
 *
 *   final video = mergePatch(code document, canvas patch)
 *
 * - an object in the patch is merged key by key
 * - `null` deletes the key
 * - anything else (numbers, strings, arrays) replaces the value
 *
 * Because the patch only names the fields that were touched by hand, the code
 * can be rewritten freely and every untouched field follows the new code.
 */
export type Patch = { [key: string]: any };

export const isObj = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

export function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return ka.length === kb.length && ka.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

export function mergePatch<T>(target: T, patch: any): T {
  if (!isObj(patch)) return clone(patch) as T;
  const out: Record<string, any> = isObj(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out as T;
}

/**
 * Smallest patch such that mergePatch(base, patch) equals next.
 * Returns undefined when there is nothing to change.
 */
export function diff(base: any, next: any): any {
  if (isObj(base) && isObj(next)) {
    let out: Record<string, any> | undefined;
    for (const key of Object.keys(next)) {
      if (next[key] === undefined) continue;
      const d = base[key] === undefined ? clone(next[key]) : diff(base[key], next[key]);
      if (d !== undefined) (out ??= {})[key] = d;
    }
    for (const key of Object.keys(base)) {
      if (base[key] !== undefined && next[key] === undefined) (out ??= {})[key] = null;
    }
    return out;
  }
  return deepEqual(base, next) ? undefined : clone(next);
}

export function getIn(obj: any, path: readonly string[]): any {
  let cur = obj;
  for (const key of path) {
    if (!isObj(cur)) return undefined;
    cur = cur[key];
  }
  return cur;
}

export function setIn(obj: Record<string, any>, path: readonly string[], value: any): void {
  let cur = obj;
  for (const key of path.slice(0, -1)) {
    if (!isObj(cur[key])) cur[key] = {};
    cur = cur[key];
  }
  const last = path[path.length - 1];
  if (value === undefined) delete cur[last];
  else cur[last] = value;
}

/** Deep merge that keeps `null` (unlike mergePatch). Used to combine two patches. */
export function combinePatches(a: Patch, b: Patch): Patch {
  const out: Patch = { ...a };
  for (const [key, value] of Object.entries(b)) {
    out[key] = isObj(value) && isObj(out[key]) ? combinePatches(out[key], value) : value;
  }
  return out;
}

export interface Change {
  path: string[];
  value: unknown;
}

/**
 * The manual edits in a patch, one entry per changed field. Something that does
 * not exist in the code at all (a node added on the canvas) is a single entry.
 * Node positions on the flow canvas (`layout`) are not listed.
 */
export function listChanges(patch: Patch, base: unknown, path: string[] = [], out: Change[] = []): Change[] {
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'layout' && path.length === 0) continue;
    const next = [...path, key];
    if (isObj(value) && getIn(base, next) !== undefined) listChanges(value, base, next, out);
    else out.push({ path: next, value });
  }
  return out;
}

export interface Resolved {
  doc: VideoDoc;
  /** Paths of patch entries whose target no longer exists in the code. */
  orphans: string[][];
  /** The part of the patch that belongs to those orphans. Kept so it can come back. */
  orphanPatch: Patch;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Applies the canvas patch to the code document and drops anything left
 * half-defined. That happens when the code deletes or renames an element that
 * had manual edits: the patch then only holds a few fields of it. Those edits
 * are reported as orphans instead of breaking the video.
 */
export function resolveDoc(base: VideoDoc, patch: Patch | null | undefined): Resolved {
  const safePatch = isObj(patch) ? splitCanvas(patch).patch : {};
  const doc = clone(mergePatch(base, safePatch)) as VideoDoc;
  const orphans: string[][] = [];

  if (!isObj(doc.assets)) doc.assets = {};
  if (!isObj(doc.scenes)) doc.scenes = {};

  for (const [id, asset] of Object.entries(doc.assets)) {
    const ok =
      isObj(asset) &&
      ((asset.type === 'text' && typeof asset.text === 'string') ||
        ((asset.type === 'image' || asset.type === 'video' || asset.type === 'audio') &&
          typeof asset.src === 'string') ||
        (asset.type === 'captions' && isObj(asset.cues)) ||
        (asset.type === 'component' && typeof asset.component === 'string') ||
        (asset.type === 'diagram' && isObj(asset.objects) && isObj(asset.size)));
    if (!ok) {
      delete doc.assets[id];
      orphans.push(['assets', id]);
    } else if (asset.type === 'component' && !isObj(asset.props)) {
      asset.props = {};
    } else if (asset.type === 'captions') {
      // A cue edited by hand whose line the code has since dropped can be left with half its fields.
      for (const [key, cue] of Object.entries(asset.cues)) {
        if (!/^\d+$/.test(key) || !isObj(cue) || !isNum(cue.end) || typeof cue.text !== 'string') delete asset.cues[key];
      }
    }
  }

  for (const [sceneId, scene] of Object.entries(doc.scenes)) {
    if (!isObj(scene) || !isNum(scene.duration)) {
      delete doc.scenes[sceneId];
      orphans.push(['scenes', sceneId]);
      continue;
    }
    if (!isObj(scene.layers)) scene.layers = {};
    if (scene.transition !== undefined && (!isObj(scene.transition) || typeof scene.transition.type !== 'string')) {
      delete scene.transition; // e.g. only a duration is left of a transition the code removed
    }
    for (const [layerId, layer] of Object.entries(scene.layers)) {
      const ok =
        isObj(layer) &&
        typeof layer.asset === 'string' &&
        doc.assets[layer.asset] !== undefined &&
        isNum(layer.x) &&
        isNum(layer.y) &&
        isNum(layer.w) &&
        isNum(layer.h);
      if (!ok) {
        delete scene.layers[layerId];
        orphans.push(['scenes', sceneId, 'layers', layerId]);
        continue;
      }
      if (layer.keyframes !== undefined) {
        if (!isObj(layer.keyframes)) delete layer.keyframes;
        else {
          for (const [key, kf] of Object.entries(layer.keyframes)) {
            if (!isObj(kf) || !/^\d+$/.test(key)) delete layer.keyframes[key];
          }
          if (Object.keys(layer.keyframes).length === 0) delete layer.keyframes;
        }
      }
    }
  }

  if (!isObj(doc.tracks)) doc.tracks = {};
  for (const [id, track] of Object.entries(doc.tracks)) {
    const kind = isObj(track) && typeof track.asset === 'string' ? doc.assets[track.asset]?.type : undefined;
    if (kind !== 'audio' && kind !== 'captions') {
      delete doc.tracks[id];
      orphans.push(['tracks', id]);
    }
  }

  doc.sequence = (Array.isArray(doc.sequence) ? doc.sequence : []).filter(
    (id, i, all) => doc.scenes[id] !== undefined && all.indexOf(id) === i,
  );

  const orphanPatch: Patch = {};
  const reported: string[][] = [];
  for (const path of orphans) {
    const value = getIn(safePatch, path);
    // Only edits made by hand are orphans. A broken element in the code itself is just dropped.
    if (value === undefined || value === null) continue;
    setIn(orphanPatch, path, value);
    reported.push(path);
  }
  return { doc, orphans: reported, orphanPatch };
}

// ---- what the code said when a manual edit was made ------------------------------------

/**
 * Key in canvas.json beside the patch (not part of it): for each manually edited
 * path ("assets/osc/params/A/value"), the code's value at the moment of the edit
 * (null: the code had nothing there). When the code later says something else,
 * the editor asks which one to keep instead of silently covering the new code.
 */
export const CODE_AT_EDIT = '$codeAtEdit';
export type CodeRecord = Record<string, unknown>;

/** canvas.json → the patch, and the record of code values (keys starting with $ are not patch). */
export function splitCanvas(file: Patch): { patch: Patch; record: CodeRecord } {
  const patch: Patch = {};
  for (const [k, v] of Object.entries(isObj(file) ? file : {})) if (!k.startsWith('$')) patch[k] = v;
  const record = isObj(file?.[CODE_AT_EDIT]) ? (file[CODE_AT_EDIT] as CodeRecord) : {};
  return { patch, record };
}

/** The patch and the record as canvas.json holds them. */
export function joinCanvas(patch: Patch, record: CodeRecord): Patch {
  return Object.keys(record).length ? { ...patch, [CODE_AT_EDIT]: record } : patch;
}

const codeValue = (base: unknown, path: string[]) => {
  const v = getIn(base, path);
  return v === undefined ? null : clone(v);
};

/**
 * The record for a patch: paths already recorded keep the code value they had when
 * they were first edited; newly edited paths get the code's value now; paths no
 * longer edited are dropped.
 */
export function updateRecord(record: CodeRecord, patch: Patch, base: unknown): CodeRecord {
  const out: CodeRecord = {};
  for (const { path } of listChanges(patch, base)) {
    const key = path.join('/');
    out[key] = key in record ? record[key] : codeValue(base, path);
  }
  return out;
}

export interface Conflict {
  path: string[];
  /** The code's value when the manual edit was made (null: nothing there). */
  was: unknown;
  /** The code's value now. */
  now: unknown;
  /** The manual value, which the editor keeps showing until the user decides. */
  manual: unknown;
}

/** Manual edits whose code value has changed since they were made. */
export function findConflicts(base: unknown, patch: Patch, record: CodeRecord): Conflict[] {
  const out: Conflict[] = [];
  for (const { path, value } of listChanges(patch, base)) {
    const key = path.join('/');
    if (!(key in record)) continue;
    const now = codeValue(base, path);
    if (!deepEqual(record[key], now)) out.push({ path, was: record[key], now, manual: value });
  }
  return out;
}

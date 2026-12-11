import { create } from 'zustand';
import {
  combinePatches,
  deepEqual,
  diff,
  findConflicts,
  getIn,
  joinCanvas,
  resolveDoc,
  setIn,
  splitCanvas,
  updateRecord,
  type CodeRecord,
  type Conflict,
  type Patch,
} from '../core/patch';
import { cueKey, cueList, toCues, type CueInput } from '../core/captions';
import { hasKeyframes, poseAt, poseToKeyframe, type Pose } from '../core/pose';
import { alignOffsets, bounds, distributeOffsets, union, type AlignMode } from './geometry';
import { layerRange } from '../core/timeline';
import type {
  Asset,
  ComponentMap,
  EaseName,
  Layer,
  MediaOptions,
  Scene,
  Track,
  Transition,
  VideoDoc,
} from '../core/types';
import { tr } from './i18n';

export type View = 'flow' | 'stage' | 'preview' | 'layers' | 'diagram';

/** The diagram open in the diagram view, and the layer it was opened from (for its time span). */
export interface OpenDiagram {
  id: string;
  sceneId?: string;
  layerId?: string;
}

export type Selection =
  /** `layerId` is the layer that was picked last; `also` holds the rest of a multiple selection. */
  | { kind: 'layer'; sceneId: string; layerId: string; also?: string[] }
  | { kind: 'asset'; id: string }
  | { kind: 'scene'; id: string }
  | { kind: 'track'; id: string }
  | { kind: 'output' }
  | null;

export interface EditorState {
  ready: boolean;
  /** The code layer, exactly as video.tsx defines it. Never edited here. */
  base: VideoDoc;
  /** What you see and edit: code layer + canvas patch. */
  doc: VideoDoc;
  /** The canvas patch, always equal to diff(base, doc). This is what gets saved. */
  patch: Patch;
  orphans: string[][];
  orphanPatch: Patch;
  /** For each manually edited path, the code's value when the edit was made (saved with the patch). */
  codeRecord: CodeRecord;
  /** Manual edits whose code value has changed since: the editor asks which one to keep. */
  conflicts: Conflict[];
  components: ComponentMap;
  storage: 'file' | 'browser';
  saveState: 'saved' | 'saving' | 'error';
  view: View;
  diagram: OpenDiagram | null;
  sceneId: string;
  selection: Selection;
  frame: number;
  playing: boolean;
  past: VideoDoc[];
  future: VideoDoc[];
}

const emptyDoc: VideoDoc = { width: 1280, height: 720, fps: 30, assets: {}, scenes: {}, sequence: [], tracks: {} };

export const useEditor = create<EditorState>(() => ({
  ready: false,
  base: emptyDoc,
  doc: emptyDoc,
  patch: {},
  orphans: [],
  orphanPatch: {},
  codeRecord: {},
  conflicts: [],
  components: {},
  storage: 'browser',
  saveState: 'saved',
  view: 'flow',
  diagram: null,
  sceneId: '',
  selection: null,
  frame: 0,
  playing: false,
  past: [],
  future: [],
}));

const get = useEditor.getState;
const set = useEditor.setState;

/** What should be written to canvas.json right now. */
export function patchToSave(state: EditorState = get()): Patch {
  return joinCanvas(combinePatches(state.orphanPatch, state.patch), state.codeRecord);
}

/** Record and conflicts for a new patch: recorded code values stay until the user decides. */
function records(base: VideoDoc, patch: Patch, orphanPatch: Patch, record: CodeRecord) {
  const codeRecord = updateRecord(record, combinePatches(orphanPatch, patch), base);
  return { codeRecord, conflicts: findConflicts(base, patch, codeRecord) };
}

export function init(code: VideoDoc, components: ComponentMap, file: Patch, storage: 'file' | 'browser') {
  const base: VideoDoc = { ...code, tracks: code.tracks ?? {} };
  const { patch, record } = splitCanvas(file);
  const resolved = resolveDoc(base, patch);
  const normalized = diff(base, resolved.doc) ?? {};
  const firstScene = resolved.doc.sequence[0] ?? Object.keys(resolved.doc.scenes)[0] ?? '';
  set({
    ready: true,
    base,
    components,
    doc: resolved.doc,
    patch: normalized,
    orphans: resolved.orphans,
    orphanPatch: resolved.orphanPatch,
    ...records(base, normalized, resolved.orphanPatch, record),
    storage,
    sceneId: firstScene,
    frame: posterFrame(resolved.doc.scenes[firstScene]?.duration ?? 1),
    past: [],
    future: [],
  });
  restorePlace();
}

const PLACE_KEY = 'reelgraph:place';

/**
 * Saving video.tsx reloads the page. Remember where the user was (view, scene,
 * playhead, selection) for this tab, so the reload lands on the same picture.
 */
export function rememberPlace() {
  subscribePlace ??= useEditor.subscribe((s, prev) => {
    if (s.view === prev.view && s.sceneId === prev.sceneId && s.frame === prev.frame && s.selection === prev.selection && s.diagram === prev.diagram) return;
    try {
      sessionStorage.setItem(PLACE_KEY, JSON.stringify({ view: s.view, sceneId: s.sceneId, frame: s.frame, selection: s.selection, diagram: s.diagram }));
    } catch {
      // no storage: start from the default place next time
    }
  });
}
let subscribePlace: (() => void) | undefined;

function restorePlace() {
  try {
    const place = JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? 'null');
    const scene = place && get().doc.scenes[place.sceneId];
    if (!scene) return;
    const views: View[] = ['flow', 'stage', 'preview', 'layers', 'diagram'];
    const diagram: OpenDiagram | null = place.diagram && get().doc.assets[place.diagram.id]?.type === 'diagram' ? place.diagram : null;
    const hasDiagrams = Object.values(get().doc.assets).some((a) => a.type === 'diagram');
    const view: View = views.includes(place.view) && (place.view !== 'diagram' || diagram || hasDiagrams) ? place.view : 'flow';
    set({
      view,
      diagram,
      sceneId: place.sceneId,
      frame: Math.max(0, Math.min(scene.duration - 1, Number(place.frame) || 0)),
      ...(place.selection !== undefined ? { selection: liveSelection(get().doc, place.selection) } : {}),
    });
  } catch {
    // nothing saved, or storage unavailable
  }
}

/** The part of a selection that still exists in this document. */
function liveSelection(doc: VideoDoc, selection: Selection): Selection {
  if (!selection || typeof selection !== 'object') return null;
  if (selection.kind === 'layer') {
    const layers = doc.scenes[selection.sceneId]?.layers ?? {};
    const alive = [selection.layerId, ...(selection.also ?? [])].filter((id) => layers[id]);
    return alive.length ? { kind: 'layer', sceneId: selection.sceneId, layerId: alive[0], also: alive.slice(1) } : null;
  }
  if (selection.kind === 'asset' && !doc.assets[selection.id]) return null;
  if (selection.kind === 'scene' && !doc.scenes[selection.id]) return null;
  if (selection.kind === 'track' && !doc.tracks?.[selection.id]) return null;
  if (!['layer', 'asset', 'scene', 'track', 'output'].includes(selection.kind)) return null;
  return selection;
}

function commit(doc: VideoDoc, extra: Partial<EditorState> = {}) {
  const state = get();
  let { sceneId, selection } = { ...state, ...extra };
  if (!doc.scenes[sceneId]) sceneId = doc.sequence[0] ?? Object.keys(doc.scenes)[0] ?? '';
  selection = liveSelection(doc, selection);
  const frame = Math.min(state.frame, Math.max(0, (doc.scenes[sceneId]?.duration ?? 1) - 1));
  const patch = diff(state.base, doc) ?? {};
  set({ ...extra, doc, patch, sceneId, selection, frame, ...records(state.base, patch, extra.orphanPatch ?? state.orphanPatch, state.codeRecord) });
}

/** Remember the current document as an undo step. Call once before a drag starts. */
export function checkpoint() {
  const { doc, past } = get();
  set({ past: [...past.slice(-99), doc], future: [] });
}

/**
 * Change the document. `history: false` is for continuous gestures (dragging),
 * where checkpoint() was already called when the gesture began.
 */
export interface EditOptions {
  history?: boolean;
  /** Edits with the same key within a second share one undo step (typing, nudging). */
  coalesce?: string;
}

let lastCoalesce = { key: '', at: 0 };

export function edit(fn: (doc: VideoDoc) => void, opts: EditOptions = {}) {
  const before = get().doc;
  const next = structuredClone(before);
  fn(next);
  if (deepEqual(before, next)) return;
  const now = Date.now();
  const merged = opts.coalesce !== undefined && opts.coalesce === lastCoalesce.key && now - lastCoalesce.at < 1000;
  if (opts.history !== false && !merged) checkpoint();
  lastCoalesce = { key: opts.coalesce ?? '', at: now };
  commit(next);
}

export function undo() {
  const { past, future, doc } = get();
  if (past.length === 0) return;
  set({ past: past.slice(0, -1), future: [doc, ...future] });
  commit(past[past.length - 1]);
}

export function redo() {
  const { past, future, doc } = get();
  if (future.length === 0) return;
  set({ past: [...past, doc], future: future.slice(1) });
  commit(future[0]);
}

export const select = (selection: Selection) => set({ selection });

/** Ids of the selected layers of a scene, the one picked last first. Empty when something else is selected. */
export function selectedLayerIds(selection: Selection, sceneId: string): string[] {
  if (selection?.kind !== 'layer' || selection.sceneId !== sceneId) return [];
  return [selection.layerId, ...(selection.also ?? [])];
}

export function selectLayers(sceneId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return select({ kind: 'scene', id: sceneId });
  select({ kind: 'layer', sceneId, layerId: unique[0], also: unique.slice(1) });
}

/** The layer and the other members of its group, if it has one. */
export function groupMembers(scene: Scene | undefined, layerId: string): string[] {
  const group = scene?.layers[layerId]?.group;
  if (!scene || !group) return [layerId];
  return [layerId, ...Object.keys(scene.layers).filter((id) => id !== layerId && scene.layers[id].group === group)];
}

/** Of the given layers, the ones that may be changed on the stage. */
export function unlocked(scene: Scene | undefined, ids: string[]): string[] {
  return ids.filter((id) => scene?.layers[id] && !scene.layers[id].locked);
}

/** Put layers in one new group (taking them out of any group they were in). Two or more needed. */
export function groupLayers(sceneId: string, ids: string[]): string | null {
  const scene = get().doc.scenes[sceneId];
  const members = ids.filter((id) => scene?.layers[id]);
  if (!scene || members.length < 2) return null;
  const taken = new Set(Object.values(scene.layers).map((l) => l.group));
  let n = 1;
  while (taken.has(`g${n}`)) n++;
  const group = `g${n}`;
  edit((doc) => {
    for (const id of members) doc.scenes[sceneId].layers[id].group = group;
  });
  selectLayers(sceneId, members);
  return group;
}

/** Dissolve the groups that any of the given layers belong to. */
export function ungroupLayers(sceneId: string, ids: string[]) {
  edit((doc) => {
    const scene = doc.scenes[sceneId];
    if (!scene) return;
    const groups = new Set(ids.map((id) => scene.layers[id]?.group).filter(Boolean));
    for (const layer of Object.values(scene.layers)) if (layer.group && groups.has(layer.group)) delete layer.group;
  });
}

export function setLocked(sceneId: string, ids: string[], locked: boolean) {
  edit((doc) => {
    for (const id of ids) {
      const layer = doc.scenes[sceneId]?.layers[id];
      if (!layer) continue;
      if (locked) layer.locked = true;
      else delete layer.locked;
    }
  });
}

/** Add a layer (with its group, unless `single`) to the selection or take it out (Shift-click). */
export function toggleLayerSelection(sceneId: string, layerId: string, single = false) {
  const current = selectedLayerIds(get().selection, sceneId);
  const members = single ? [layerId] : groupMembers(get().doc.scenes[sceneId], layerId);
  selectLayers(
    sceneId,
    current.includes(layerId) ? current.filter((id) => !members.includes(id)) : [...members, ...current],
  );
}
export const setView = (view: View) => set({ view, playing: false });

/** Opens a diagram in the diagram view; `from` is the layer it is shown in, if any. */
export function openDiagram(id: string, from?: { sceneId: string; layerId: string }) {
  set({ view: 'diagram', diagram: { id, ...from }, playing: false, ...(from ? { sceneId: from.sceneId } : {}) });
}
export const setFrame = (frame: number) => set({ frame });
export const setPlaying = (playing: boolean) => set({ playing });

/** A frame late enough for entrance animations to have finished: a good one to edit on. */
const posterFrame = (duration: number) => Math.max(0, Math.min(duration - 1, Math.round(duration * 0.6)));

export function openScene(sceneId: string) {
  const duration = get().doc.scenes[sceneId]?.duration ?? 1;
  set({
    sceneId,
    view: 'stage',
    frame: posterFrame(duration),
    playing: false,
    selection: { kind: 'scene', id: sceneId },
  });
}

function uid(prefix: string, taken: Record<string, unknown>): string {
  if (!(prefix in taken)) return prefix;
  for (let i = 2; ; i++) if (!(`${prefix}-${i}` in taken)) return `${prefix}-${i}`;
}

const round = (n: number) => Math.round(n);

// ---------------------------------------------------------------- layers

export function updateLayer(sceneId: string, layerId: string, changes: Partial<Layer>, opts?: EditOptions) {
  edit((doc) => {
    const layer = doc.scenes[sceneId]?.layers[layerId];
    if (!layer) return;
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) delete (layer as any)[key];
      else (layer as any)[key] = typeof value === 'number' ? Math.round(value * 100) / 100 : value;
    }
  }, opts);
}

// ---------------------------------------------------------------- pose and keyframes

/** The playhead as a frame of one layer (counted from the moment the layer appears). */
export function layerFrame(state: Pick<EditorState, 'doc' | 'frame'>, sceneId: string, layerId: string): number {
  const scene = state.doc.scenes[sceneId];
  const layer = scene?.layers[layerId];
  if (!scene || !layer) return 0;
  const range = layerRange(scene, layer);
  return Math.max(0, Math.min(range.duration - 1, state.frame - range.start));
}

/** Values that mean "nothing special" are left out of the file. */
function writeStatic(layer: Layer, changes: Partial<Pose>) {
  for (const [key, raw] of Object.entries(changes) as [keyof Pose, number][]) {
    const value = Math.round(raw * 1000) / 1000;
    const neutral = (key === 'rotation' && value === 0) || ((key === 'opacity' || key === 'scale') && value === 1);
    if (neutral) delete layer[key];
    else layer[key] = value;
  }
}

/**
 * Change where a layer is or what it looks like, at the playhead.
 *
 * A layer without keyframes simply changes. A layer with keyframes gets the
 * change recorded at the current frame, in the keyframe that is there or in a
 * new one. A property that no other keyframe mentions then holds that value
 * for the whole layer, which is what moving a still layer should do.
 */
export function updateLayerPose(sceneId: string, layerId: string, changes: Partial<Pose>, opts?: EditOptions) {
  updateLayersPose(sceneId, { [layerId]: changes }, opts);
}

/** The same for several layers at once, as one undo step. */
export function updateLayersPose(sceneId: string, changes: Record<string, Partial<Pose>>, opts?: EditOptions) {
  const state = get();
  edit((doc) => {
    for (const [layerId, change] of Object.entries(changes)) {
      const layer = doc.scenes[sceneId]?.layers[layerId];
      if (!layer) continue;
      if (!hasKeyframes(layer)) {
        writeStatic(layer, change);
        continue;
      }
      const frame = layerFrame(state, sceneId, layerId);
      const keyframes = (layer.keyframes ??= {});
      const rounded = Object.fromEntries(Object.entries(change).map(([k, v]) => [k, Math.round((v as number) * 1000) / 1000]));
      // Only what was changed is recorded, so properties the user did not touch keep their own animation.
      keyframes[String(frame)] = { ...keyframes[String(frame)], ...rounded };
    }
  }, opts);
}

/** Where each of the given layers is right now, at the playhead. */
function posesAt(sceneId: string, ids: string[]): { id: string; pose: Pose }[] {
  const state = get();
  const scene = state.doc.scenes[sceneId];
  return ids.flatMap((id) => {
    const layer = scene?.layers[id];
    // Sounds have no place on the stage, and locked layers stay where they are.
    if (!layer || layer.locked || state.doc.assets[layer.asset]?.type === 'audio') return [];
    return [{ id, pose: poseAt(layer, layerFrame(state, sceneId, id)) }];
  });
}

/** Line layers up. One layer aligns to the frame of the video, several align to each other. */
export function alignLayers(sceneId: string, ids: string[], mode: AlignMode) {
  const items = posesAt(sceneId, ids);
  if (items.length === 0) return;
  const { width, height } = get().doc;
  const boxes = items.map((i) => bounds(i.pose));
  const frame = items.length === 1 ? { x: 0, y: 0, w: width, h: height } : union(boxes);
  const offsets = alignOffsets(boxes, frame, mode);
  updateLayersPose(
    sceneId,
    Object.fromEntries(
      items.map((item, i) => [
        item.id,
        offsets[i][0] !== 0 ? { x: Math.round(item.pose.x + offsets[i][0]) } : { y: Math.round(item.pose.y + offsets[i][1]) },
      ]),
    ),
  );
}

/** Make the gaps between three or more layers equal. */
export function distributeLayers(sceneId: string, ids: string[], axis: 'x' | 'y') {
  const items = posesAt(sceneId, ids);
  if (items.length < 3) return;
  const offsets = distributeOffsets(items.map((i) => bounds(i.pose)), axis);
  updateLayersPose(
    sceneId,
    Object.fromEntries(items.map((item, i) => [item.id, { [axis]: Math.round(item.pose[axis] + offsets[i]) }])),
  );
}

/** Record the layer's current pose as a keyframe at the playhead. */
export function addKeyframe(sceneId: string, layerId: string) {
  const frame = layerFrame(get(), sceneId, layerId);
  edit((doc) => {
    const layer = doc.scenes[sceneId]?.layers[layerId];
    if (!layer) return;
    const keyframes = (layer.keyframes ??= {});
    keyframes[String(frame)] = { ...poseToKeyframe(poseAt(layer, frame)), ...(keyframes[String(frame)] ?? {}) };
  });
}

export function removeKeyframe(sceneId: string, layerId: string, key: string) {
  edit((doc) => {
    const layer = doc.scenes[sceneId]?.layers[layerId];
    if (!layer?.keyframes) return;
    delete layer.keyframes[key];
    if (Object.keys(layer.keyframes).length === 0) delete layer.keyframes;
  });
}

export function clearKeyframes(sceneId: string, layerId: string) {
  edit((doc) => {
    const layer = doc.scenes[sceneId]?.layers[layerId];
    if (!layer?.keyframes) return;
    // Keep the layer where it is right now instead of jumping back to its pre-animation values.
    writeStatic(layer, poseToKeyframe(poseAt(layer, layerFrame(get(), sceneId, layerId))));
    delete layer.keyframes;
  });
}

/** Move a keyframe in time. Landing on another keyframe replaces that one. */
export function moveKeyframe(sceneId: string, layerId: string, from: string, toFrame: number, opts?: EditOptions): string {
  const to = String(Math.max(0, Math.round(toFrame)));
  if (to === from) return from;
  edit((doc) => {
    const keyframes = doc.scenes[sceneId]?.layers[layerId]?.keyframes;
    if (!keyframes?.[from]) return;
    keyframes[to] = keyframes[from];
    delete keyframes[from];
  }, opts);
  return to;
}

export function setKeyframeEase(sceneId: string, layerId: string, key: string, ease: EaseName | undefined) {
  edit((doc) => {
    const kf = doc.scenes[sceneId]?.layers[layerId]?.keyframes?.[key];
    if (!kf) return;
    if (ease === undefined) delete kf.ease;
    else kf.ease = ease;
  });
}

/** Set how a scene comes in from the previous one. `null` makes it a hard cut. */
export function setTransition(sceneId: string, transition: Transition | null, opts?: EditOptions) {
  edit((doc) => {
    const scene = doc.scenes[sceneId];
    if (!scene) return;
    if (transition) scene.transition = transition;
    else delete scene.transition;
  }, opts);
}

/** Set or clear one key of a nested options object (`style`, `media`), dropping the object when it empties. */
function setOption(owner: { style?: object; media?: object }, group: 'style' | 'media', key: string, value: unknown) {
  const next: Record<string, unknown> = { ...(owner[group] ?? {}) };
  if (value === undefined || value === '') delete next[key];
  else next[key] = value;
  if (Object.keys(next).length) (owner as any)[group] = next;
  else delete owner[group];
}

export function updateLayerStyle(sceneId: string, layerId: string, key: string, value: unknown, opts?: EditOptions) {
  edit((doc) => {
    const layer = doc.scenes[sceneId]?.layers[layerId];
    if (layer) setOption(layer, 'style', key, value);
  }, opts);
}

export function updateLayerMedia(
  sceneId: string,
  layerId: string,
  key: keyof MediaOptions,
  value: number | undefined,
  opts?: EditOptions,
) {
  edit((doc) => {
    const layer = doc.scenes[sceneId]?.layers[layerId];
    if (layer) setOption(layer, 'media', key, value);
  }, opts);
}

/** Default box for a new layer, centred in the frame. */
function defaultLayer(doc: VideoDoc, assetId: string, scene: Scene): Layer {
  const asset = doc.assets[assetId];
  const zs = Object.values(scene.layers).map((l) => l.z ?? 0);
  const z = zs.length ? Math.max(...zs) + 1 : 0;
  const box = (w: number, h: number) => ({ x: round((doc.width - w) / 2), y: round((doc.height - h) / 2), w, h });
  if (asset?.type === 'text') {
    return {
      asset: assetId,
      ...box(round(doc.width * 0.6), round(doc.height * 0.16)),
      z,
      style: { fontSize: round(doc.height / 12), align: 'center', color: '#ffffff' },
      enter: 'fadeUp',
    };
  }
  if (asset?.type === 'image') return { asset: assetId, ...box(round(doc.height * 0.5), round(doc.height * 0.5)), z, enter: 'fade' };
  // A sound has no box on the stage.
  if (asset?.type === 'audio') return { asset: assetId, x: 0, y: 0, w: 0, h: 0 };
  if (asset?.type === 'captions') {
    const w = round(doc.width * 0.8);
    const h = round(doc.height * 0.16);
    return { asset: assetId, x: round((doc.width - w) / 2), y: round(doc.height * 0.95 - h), w, h, z };
  }
  if (asset?.type === 'video') {
    const w = round(doc.width * 0.6);
    return { asset: assetId, ...box(w, round((w * 9) / 16)), z, style: { fit: 'cover' } };
  }
  return { asset: assetId, ...box(round(doc.width * 0.6), round(doc.height * 0.5)), z, enter: 'fade' };
}

export function addLayer(sceneId: string, assetId: string): string | null {
  let created: string | null = null;
  edit((doc) => {
    const scene = doc.scenes[sceneId];
    if (!scene || !doc.assets[assetId]) return;
    created = uid(assetId, scene.layers);
    scene.layers[created] = defaultLayer(doc, assetId, scene);
  });
  if (created) set({ selection: { kind: 'layer', sceneId, layerId: created } });
  return created;
}

export const removeLayer = (sceneId: string, layerId: string) => removeElements({ layers: [{ sceneId, layerId }] });

export const duplicateLayer = (sceneId: string, layerId: string) => duplicateLayers(sceneId, [layerId]);

/** Copies of the given layers, slightly offset, in front of everything. The copies end up selected. */
export function duplicateLayers(sceneId: string, ids: string[]) {
  const created: string[] = [];
  edit((doc) => {
    const scene = doc.scenes[sceneId];
    if (!scene) return;
    let z = Math.max(0, ...Object.values(scene.layers).map((l) => l.z ?? 0));
    // Copies of members of one group form a new group of their own; copies are never locked.
    const taken = new Set(Object.values(scene.layers).map((l) => l.group));
    const renamed = new Map<string, string>();
    for (const id of ids) {
      const layer = scene.layers[id];
      if (!layer) continue;
      const copy = structuredClone(layer);
      copy.x += 24;
      copy.y += 24;
      copy.z = ++z;
      delete copy.locked;
      if (copy.group) {
        if (!renamed.has(copy.group)) {
          let n = 1;
          while (taken.has(`g${n}`)) n++;
          taken.add(`g${n}`);
          renamed.set(copy.group, `g${n}`);
        }
        copy.group = renamed.get(copy.group);
      }
      // An animated layer is where its keyframes say, so those move too.
      for (const kf of Object.values(copy.keyframes ?? {})) {
        if (typeof kf.x === 'number') kf.x += 24;
        if (typeof kf.y === 'number') kf.y += 24;
      }
      const copyId = uid(id, scene.layers);
      scene.layers[copyId] = copy;
      created.push(copyId);
    }
  });
  if (created.length) selectLayers(sceneId, created);
}

export function reorderLayer(sceneId: string, layerId: string, direction: 'front' | 'back') {
  edit((doc) => {
    const scene = doc.scenes[sceneId];
    const layer = scene?.layers[layerId];
    if (!scene || !layer) return;
    const others = Object.entries(scene.layers)
      .filter(([id]) => id !== layerId)
      .map(([, l]) => l.z ?? 0);
    if (others.length === 0) return;
    layer.z = direction === 'front' ? Math.max(...others) + 1 : Math.min(...others) - 1;
  });
}

// ---------------------------------------------------------------- assets

export function updateAsset(id: string, changes: Record<string, unknown>, opts?: EditOptions) {
  edit((doc) => {
    const asset = doc.assets[id];
    if (asset) Object.assign(asset, changes);
  }, opts);
}

export function addAsset(asset: Asset, position?: { x: number; y: number }): string {
  const prefix = asset.type === 'component' ? asset.component.toLowerCase() : asset.type;
  let id = '';
  edit((doc) => {
    id = uid(prefix, doc.assets);
    doc.assets[id] = asset;
    if (position) (doc.layout ??= {})[`asset:${id}`] = position;
  });
  set({ selection: { kind: 'asset', id } });
  return id;
}

export interface Removal {
  tracks?: string[];
  assets?: string[];
  scenes?: string[];
  layers?: { sceneId: string; layerId: string }[];
  /** Scenes to take out of the playback order (they stay on the canvas as drafts). */
  unsequence?: string[];
}

/** Remove several things as one undo step. Layers that used a removed asset go with it. */
export function removeElements(r: Removal) {
  edit((doc) => {
    for (const { sceneId, layerId } of r.layers ?? []) delete doc.scenes[sceneId]?.layers[layerId];
    for (const id of r.tracks ?? []) delete doc.tracks?.[id];
    for (const id of r.assets ?? []) {
      delete doc.assets[id];
      if (doc.layout) delete doc.layout[`asset:${id}`];
      for (const [trackId, track] of Object.entries(doc.tracks ?? {})) {
        if (track.asset === id) delete doc.tracks![trackId];
      }
      for (const scene of Object.values(doc.scenes)) {
        for (const [layerId, layer] of Object.entries(scene.layers)) {
          if (layer.asset === id) delete scene.layers[layerId];
        }
      }
    }
    for (const id of r.scenes ?? []) {
      delete doc.scenes[id];
      if (doc.layout) delete doc.layout[`scene:${id}`];
    }
    const gone = new Set([...(r.scenes ?? []), ...(r.unsequence ?? [])]);
    doc.sequence = doc.sequence.filter((id) => !gone.has(id));
  });
}

export function duplicateAsset(id: string) {
  const { doc } = get();
  const asset = doc.assets[id];
  if (!asset) return;
  const at = doc.layout?.[`asset:${id}`];
  addAsset(structuredClone(asset), at ? { x: at.x + 30, y: at.y + 30 } : undefined);
}

// ---------------------------------------------------------------- scenes

export function updateScene(id: string, changes: Partial<Scene>, opts?: EditOptions) {
  edit((doc) => {
    const scene = doc.scenes[id];
    if (!scene) return;
    Object.assign(scene, changes);
    scene.duration = Math.max(1, Math.round(scene.duration));
  }, opts);
}

export function addScene(position?: { x: number; y: number }): string {
  let id = '';
  edit((doc) => {
    id = uid('scene', doc.scenes);
    doc.scenes[id] = { label: tr("新场景"), duration: doc.fps * 3, background: '#0e1116', layers: {} };
    if (position) (doc.layout ??= {})[`scene:${id}`] = position;
  });
  set({ selection: { kind: 'scene', id } });
  return id;
}

export function duplicateScene(id: string) {
  let created = '';
  edit((doc) => {
    const scene = doc.scenes[id];
    if (!scene) return;
    created = uid(id, doc.scenes);
    doc.scenes[created] = { ...structuredClone(scene), label: tr("{0} 副本", scene.label ?? id) };
    const at = doc.layout?.[`scene:${id}`];
    if (at) (doc.layout ??= {})[`scene:${created}`] = { x: at.x + 40, y: at.y + 300 };
  });
  if (created) set({ selection: { kind: 'scene', id: created } });
}

// ---------------------------------------------------------------- whole-video sound tracks

export function addTrack(assetId: string): string | null {
  let created: string | null = null;
  edit((doc) => {
    const kind = doc.assets[assetId]?.type;
    if (kind !== 'audio' && kind !== 'captions') return;
    const tracks = (doc.tracks ??= {});
    created = uid(assetId, tracks);
    tracks[created] = { asset: assetId };
  });
  if (created) set({ selection: { kind: 'track', id: created } });
  return created;
}

export function updateTrack(id: string, changes: Partial<Track>, opts?: EditOptions) {
  edit((doc) => {
    const track = doc.tracks?.[id];
    if (!track) return;
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined) delete (track as any)[key];
      else (track as any)[key] = value;
    }
  }, opts);
}

export function updateTrackMedia(id: string, key: keyof MediaOptions, value: number | undefined, opts?: EditOptions) {
  edit((doc) => {
    const track = doc.tracks?.[id];
    if (track) setOption(track, 'media', key, value);
  }, opts);
}

export function updateTrackStyle(id: string, key: string, value: unknown, opts?: EditOptions) {
  edit((doc) => {
    const track = doc.tracks?.[id];
    if (track) setOption(track, 'style', key, value);
  }, opts);
}

// ---------------------------------------------------------------- subtitle lines

const captionsOf = (doc: VideoDoc, assetId: string) => {
  const asset = doc.assets[assetId];
  return asset?.type === 'captions' ? asset : null;
};

/** Change a line. Changing its start moves it to a new key; the new key is returned. */
export function updateCue(assetId: string, key: string, changes: Partial<CueInput>, opts?: EditOptions): string {
  let next = key;
  edit((doc) => {
    const asset = captionsOf(doc, assetId);
    const cue = asset?.cues[key];
    if (!asset || !cue) return;
    const start = changes.start ?? Number(key) / 1000;
    const end = Math.max(start + 0.05, changes.end ?? cue.end);
    // Lines are keyed by start time: never land exactly on another line and replace it.
    if (cueKey(start) !== key && asset.cues[cueKey(start)]) return;
    next = cueKey(start);
    delete asset.cues[key];
    asset.cues[next] = { end: Math.round(end * 1000) / 1000, text: changes.text ?? cue.text };
  }, opts);
  return next;
}

/** Add a line at a time, by default two seconds long but never running into the next one. */
export function addCue(assetId: string, start: number): string {
  let key = '';
  edit((doc) => {
    const asset = captionsOf(doc, assetId);
    if (!asset) return;
    const following = cueList(asset).find((c) => c.start > start + 0.05);
    key = cueKey(start);
    if (asset.cues[key]) return;
    asset.cues[key] = { end: Math.round(Math.min(start + 2, following?.start ?? Infinity) * 1000) / 1000, text: tr("新字幕") };
  });
  return key;
}

export function removeCue(assetId: string, key: string) {
  edit((doc) => {
    delete captionsOf(doc, assetId)?.cues[key];
  });
}

/** Replace all lines, for example with the contents of an imported .srt file. */
export function replaceCues(assetId: string, list: CueInput[]) {
  edit((doc) => {
    const asset = captionsOf(doc, assetId);
    if (asset) asset.cues = toCues(list);
  });
}

// ---------------------------------------------------------------- sequence

export function setSequence(sequence: string[]) {
  edit((doc) => {
    doc.sequence = sequence.filter((id, i) => doc.scenes[id] && sequence.indexOf(id) === i);
  });
}

/** Wire scene `from` to play right before `to` ('output' means: play last). */
export function connectSequence(from: string, to: string): boolean {
  const seq = get().doc.sequence;
  if (from === to) return false;
  const without = seq.filter((id) => id !== from);
  if (to === 'output') {
    setSequence([...without, from]);
    return true;
  }
  if (without.includes(to)) {
    const at = without.indexOf(to);
    setSequence([...without.slice(0, at), from, ...without.slice(at)]);
    return true;
  }
  if (seq.includes(from)) {
    const at = seq.indexOf(from);
    setSequence([...seq.slice(0, at + 1), to, ...seq.slice(at + 1)]);
    return true;
  }
  return false;
}

export const removeFromSequence = (id: string) => removeElements({ unsequence: [id] });

// ---------------------------------------------------------------- canvas layer

export function setLayout(positions: Record<string, { x: number; y: number }>) {
  edit((doc) => {
    doc.layout = { ...(doc.layout ?? {}) };
    for (const [key, pos] of Object.entries(positions)) doc.layout[key] = { x: round(pos.x), y: round(pos.y) };
  });
}

export type Origin = 'code' | 'edited' | 'canvas';

/** Where an element comes from: untouched code, code with manual edits, or added on the canvas. */
export function originOf(state: Pick<EditorState, 'base' | 'patch'>, path: string[]): Origin {
  if (getIn(state.base, path) === undefined) return 'canvas';
  return getIn(state.patch, path) === undefined ? 'code' : 'edited';
}

/**
 * True when `field` of a code-defined element was changed by hand.
 * Elements added on the canvas have no code value to compare with, so never count.
 */
export const fieldOverridden = (
  state: Pick<EditorState, 'base' | 'patch'>,
  element: string[],
  field: string[],
): boolean =>
  getIn(state.base, element) !== undefined && getIn(state.patch, [...element, ...field]) !== undefined;

/** Drop the manual edit at a path so the value from the code shows again. */
export function resetToCode(path: string[]) {
  const { base } = get();
  const original = getIn(base, path);
  // Something that only exists on the canvas: "reset" means remove it, along with what depends on it.
  if (original === undefined && path.length === 2 && path[0] === 'assets') return removeElements({ assets: [path[1]] });
  if (original === undefined && path.length === 2 && path[0] === 'scenes') return removeElements({ scenes: [path[1]] });
  edit((doc) => {
    setIn(doc as any, path, original === undefined ? undefined : structuredClone(original));
    // Bringing back a layer or track also brings back the code asset it uses, if that was deleted by hand.
    const users = [...Object.values(doc.scenes).flatMap((s) => Object.values(s.layers)), ...Object.values(doc.tracks ?? {})];
    for (const user of users) {
      if (!doc.assets[user.asset] && base.assets[user.asset]) {
        doc.assets[user.asset] = structuredClone(base.assets[user.asset]);
      }
    }
  });
}

export function resetAll() {
  checkpoint();
  set({ orphans: [], orphanPatch: {} });
  commit(resolveDoc(get().base, {}).doc);
}

export function discardOrphans() {
  const s = get();
  set({ orphans: [], orphanPatch: {}, patch: { ...s.patch }, ...records(s.base, s.patch, {}, s.codeRecord) });
}

/** Keep the manual value: from now on the code's current value is what it was edited against. */
export function keepManual(path: string[]) {
  const s = get();
  const key = path.join('/');
  const now = getIn(s.base, path);
  const codeRecord = { ...s.codeRecord, [key]: now === undefined ? null : structuredClone(now) };
  set({ codeRecord, conflicts: findConflicts(s.base, s.patch, codeRecord), patch: { ...s.patch } });
}

/** Use the code's new value: the manual edit goes (one undo step). */
export const takeCodeValue = (path: string[]) => resetToCode(path);

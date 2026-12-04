import { cueList, type CueInput } from './captions';
import type { Layer, MediaOptions, Scene, Track, TransitionType, VideoDoc } from './types';

/** When a layer is on screen, in frames relative to its scene. */
export function layerRange(scene: Scene, layer: Layer): { start: number; duration: number } {
  const start = Math.max(0, Math.min(Math.round(layer.start ?? 0), Math.max(0, scene.duration - 1)));
  const max = scene.duration - start;
  const duration = Math.max(1, Math.min(Math.round(layer.duration ?? max), max));
  return { start, duration };
}

export const DEFAULT_TRANSITION_FRAMES = 15;

export interface SequenceEntry {
  id: string;
  /** First frame of this scene in the finished video. */
  start: number;
  duration: number;
  /** How this scene comes in, or null for a hard cut. */
  transition: TransitionType | null;
  /** Frames during which this scene and the previous one are both on screen. 0 for a hard cut. */
  overlap: number;
}

/**
 * The scenes of the finished video with their place on its timeline.
 *
 * A transition makes two scenes play at the same time, so the incoming scene
 * starts before the outgoing one ends and the video gets shorter by the
 * overlap. An overlap never takes more than half of either scene, which also
 * guarantees that at most two scenes are on screen at once.
 */
export function sequenceEntries(doc: VideoDoc): SequenceEntry[] {
  const out: SequenceEntry[] = [];
  for (const id of doc.sequence) {
    const scene = doc.scenes[id];
    if (!scene) continue;
    const prev = out[out.length - 1];
    let overlap = 0;
    if (prev && scene.transition) {
      const wanted = Math.round(scene.transition.duration ?? DEFAULT_TRANSITION_FRAMES);
      overlap = Math.max(0, Math.min(wanted, Math.floor(Math.min(prev.duration, scene.duration) / 2)));
    }
    out.push({
      id,
      start: prev ? prev.start + prev.duration - overlap : 0,
      duration: scene.duration,
      transition: overlap > 0 ? scene.transition!.type : null,
      overlap,
    });
  }
  return out;
}

export function totalFrames(doc: VideoDoc): number {
  const last = sequenceEntries(doc).at(-1);
  return last ? last.start + last.duration : 0;
}

export interface ActiveScene {
  entry: SequenceEntry;
  /** Frame inside that scene. */
  frame: number;
}

/**
 * The scenes on screen at a frame of the whole video, outgoing first.
 * One scene normally, two during a transition.
 */
export function activeScenes(doc: VideoDoc, frame: number): ActiveScene[] {
  const entries = sequenceEntries(doc);
  if (entries.length === 0) return [];
  const last = entries[entries.length - 1];
  const f = Math.max(0, Math.min(frame, last.start + last.duration - 1));
  return entries.filter((e) => f >= e.start && f < e.start + e.duration).map((entry) => ({ entry, frame: f - entry.start }));
}

/** The scene that owns a frame of the whole video (the incoming one during a transition), and the frame inside it. */
export function locate(doc: VideoDoc, frame: number): { id: string; frame: number } | null {
  const active = activeScenes(doc, frame).at(-1);
  return active ? { id: active.entry.id, frame: active.frame } : null;
}

export const formatTime = (frames: number, fps: number): string => `${(frames / fps).toFixed(2)}s`;

/** When a whole-video track sounds, in frames of the whole video. */
export function trackRange(track: Track, total: number): { start: number; duration: number } {
  const start = Math.max(0, Math.min(Math.round(track.start ?? 0), Math.max(0, total - 1)));
  const max = Math.max(1, total - start);
  return { start, duration: Math.max(1, Math.min(Math.round(track.duration ?? max), max)) };
}

/**
 * Position in the source file, in seconds, for a frame of a layer or track.
 * Aims at the middle of the frame so a seek never lands on the frame before.
 */
export const mediaTime = (media: MediaOptions | undefined, frame: number, fps: number): number =>
  Math.max(0, media?.from ?? 0) + (Math.max(0, frame) + 0.5) / fps;

/** Loudness (0 to 1) at a frame, with the fades applied. */
export function mediaGain(media: MediaOptions | undefined, frame: number, duration: number, fps: number): number {
  const volume = Math.max(0, Math.min(1, media?.volume ?? 1));
  const fadeIn = (media?.fadeIn ?? 0) * fps;
  const fadeOut = (media?.fadeOut ?? 0) * fps;
  const up = fadeIn > 0 ? Math.min(1, (frame + 1) / fadeIn) : 1;
  const down = fadeOut > 0 ? Math.min(1, (duration - frame) / fadeOut) : 1;
  return volume * Math.max(0, up) * Math.max(0, down);
}

/** One piece of sound in the finished video. All times in seconds. */
export interface AudioClip {
  /** What it is, for messages: `scene/layer` or `track`. */
  id: string;
  src: string;
  /** When it starts in the finished video. */
  at: number;
  /** Where in the source file it starts. */
  from: number;
  duration: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
}

/**
 * Every sound of the video with its place on the final timeline: audio layers,
 * the sound of video layers, and whole-video tracks. The exporter mixes exactly this list.
 */
export function audioClips(doc: VideoDoc): AudioClip[] {
  const clips: AudioClip[] = [];
  const fps = doc.fps;
  const push = (id: string, src: string, start: number, duration: number, media: MediaOptions | undefined) => {
    const volume = Math.max(0, Math.min(1, media?.volume ?? 1));
    if (!src || volume === 0 || duration <= 0) return;
    const seconds = duration / fps;
    clips.push({
      id,
      src,
      at: start / fps,
      from: Math.max(0, media?.from ?? 0),
      duration: seconds,
      volume,
      fadeIn: Math.min(Math.max(0, media?.fadeIn ?? 0), seconds),
      fadeOut: Math.min(Math.max(0, media?.fadeOut ?? 0), seconds),
    });
  };

  for (const entry of sequenceEntries(doc)) {
    const scene = doc.scenes[entry.id];
    for (const [layerId, layer] of Object.entries(scene.layers)) {
      const asset = doc.assets[layer.asset];
      if (asset?.type !== 'audio' && asset?.type !== 'video') continue;
      const range = layerRange(scene, layer);
      push(`${entry.id}/${layerId}`, asset.src, entry.start + range.start, range.duration, layer.media);
    }
  }

  const total = totalFrames(doc);
  for (const [id, track] of Object.entries(doc.tracks ?? {})) {
    const asset = doc.assets[track.asset];
    if (asset?.type !== 'audio' || total === 0) continue;
    const range = trackRange(track, total);
    push(id, asset.src, range.start, range.duration, track.media);
  }
  return clips;
}

/**
 * Every subtitle line with its place on the final timeline, in seconds: lines
 * of subtitle layers move with their scene, lines of whole-video tracks keep
 * their own times. Lines are cut to the time their layer or track is on screen.
 * This is what gets written next to the exported video as an .srt file.
 */
export function captionCues(doc: VideoDoc): CueInput[] {
  const out: CueInput[] = [];
  const fps = doc.fps;
  const add = (assetId: string, startFrame: number, duration: number, from: number) => {
    const asset = doc.assets[assetId];
    if (asset?.type !== 'captions') return;
    const begin = startFrame / fps;
    const finish = (startFrame + duration) / fps;
    for (const cue of cueList(asset)) {
      const start = Math.max(begin, begin + cue.start - from);
      const end = Math.min(finish, begin + cue.end - from);
      if (end - start > 0.01) out.push({ start, end, text: cue.text });
    }
  };
  for (const entry of sequenceEntries(doc)) {
    const scene = doc.scenes[entry.id];
    for (const layer of Object.values(scene.layers)) {
      const range = layerRange(scene, layer);
      add(layer.asset, entry.start + range.start, range.duration, layer.media?.from ?? 0);
    }
  }
  const total = totalFrames(doc);
  for (const track of Object.values(doc.tracks ?? {})) {
    if (total === 0) continue;
    const range = trackRange(track, total);
    add(track.asset, range.start, range.duration, track.media?.from ?? 0);
  }
  return out.sort((a, b) => a.start - b.start);
}

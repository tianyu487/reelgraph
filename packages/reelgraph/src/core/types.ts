import type { DiagramAsset } from './diagram/types';
import type { ComponentType } from 'react';

export type Json = string | number | boolean | Json[] | { [key: string]: Json };

/** Content that can be placed in scenes. One asset can feed any number of layers. */
export interface TextAsset {
  type: 'text';
  text: string;
  label?: string;
}
export interface ImageAsset {
  type: 'image';
  src: string;
  label?: string;
}
/** A video file. Its picture is a layer on the stage; its sound goes into the mix. */
export interface VideoAsset {
  type: 'video';
  src: string;
  label?: string;
}
/** A sound file: music, voice-over, effects. Has no picture. */
export interface AudioAsset {
  type: 'audio';
  src: string;
  label?: string;
}
/** A React component written in code (see components/), referenced by name. */
export interface ComponentAsset {
  type: 'component';
  component: string;
  props: Record<string, Json>;
  label?: string;
}
/** One subtitle line. Its start time (in milliseconds) is its key in `CaptionsAsset.cues`. */
export interface Cue {
  /** Seconds. */
  end: number;
  text: string;
}
/**
 * Subtitles: lines of text with times, like an .srt file. Placed in a scene
 * they follow that scene; wired to the output they run over the whole video.
 */
export interface CaptionsAsset {
  type: 'captions';
  cues: Record<string, Cue>;
  label?: string;
}
export type { DiagramAsset };
export type Asset = TextAsset | ImageAsset | VideoAsset | AudioAsset | CaptionsAsset | ComponentAsset | DiagramAsset;

/** How a video or audio file is played by one layer or track. Times are in seconds. */
export interface MediaOptions {
  /** Where in the source file playback starts. */
  from?: number;
  /** 0 (silent) to 1 (as recorded). */
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
}

export type AnimPreset = 'none' | 'fade' | 'fadeUp' | 'fadeDown' | 'scale' | 'slideLeft' | 'slideRight';

export interface LayerStyle {
  // text
  fontSize?: number;
  color?: string;
  fontWeight?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  lineHeight?: number;
  letterSpacing?: number;
  fontFamily?: string;
  // image
  fit?: 'cover' | 'contain' | 'fill';
  // box
  background?: string;
  radius?: number;
  padding?: number;
}

export type EaseName =
  | 'linear'
  | 'inQuad'
  | 'outQuad'
  | 'inOutQuad'
  | 'inCubic'
  | 'outCubic'
  | 'inOutCubic'
  | 'outBack'
  /** No movement between keyframes: the value jumps when this keyframe is reached. */
  | 'hold';

/**
 * What a layer looks like at one moment. Any subset of the properties may be
 * given; each property is animated between the keyframes that mention it.
 */
export interface Keyframe {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rotation?: number;
  opacity?: number;
  scale?: number;
  /**
   * Diagram layers: parameter values at this moment, in each parameter's own unit
   * (as in `param(...)`), e.g. `{ A: 0.03 }`. Animated like the other properties.
   */
  params?: Record<string, number>;
  /** How the layer moves from the previous keyframe to this one. Default: inOutCubic. */
  ease?: EaseName;
}

export type TransitionType =
  | 'fade'
  | 'fadeBlack'
  | 'slideLeft'
  | 'slideRight'
  | 'slideUp'
  | 'slideDown'
  | 'wipe'
  | 'zoom';

/** How a scene takes over from the one before it. The two scenes overlap for `duration` frames. */
export interface Transition {
  type: TransitionType;
  /** Frames. Default 15. */
  duration?: number;
}

/** One placement of an asset inside a scene: where, when and how it appears. */
export interface Layer {
  asset: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  opacity?: number;
  /** Size multiplier around the centre of the box. 1 is natural size. */
  scale?: number;
  /** Layers with the same group id are selected and moved together on the stage. Editing only. */
  group?: string;
  /** A locked layer cannot be picked, moved or deleted on the stage. Editing only. */
  locked?: boolean;
  /** Stacking order. Higher is in front. */
  z?: number;
  /** Frames, relative to the scene start. */
  start?: number;
  /** Frames. Omitted means "until the scene ends". */
  duration?: number;
  enter?: AnimPreset;
  exit?: AnimPreset;
  /** Length of the enter and exit animation in frames. */
  animFrames?: number;
  style?: LayerStyle;
  /** Only for video and audio assets. */
  media?: MediaOptions;
  /**
   * Diagram layers: the diagram's time t (seconds) while the layer is shown is
   * `from + speed × (frame since the layer appeared) / fps`. Default: from the
   * diagram's `at` (or 0), speed 1. Speed 0.25 shows the physics four times slower.
   */
  time?: { from?: number; speed?: number };
  /**
   * Animation over time, keyed by frame number counted from the moment the
   * layer appears: `{ 0: { x: 96 }, 30: { x: 400, ease: 'outCubic' } }`.
   * A property that no keyframe mentions keeps the layer's own value.
   */
  keyframes?: Record<string, Keyframe>;
}

/**
 * Something that runs over the whole video, across scene cuts: background
 * music, a continuous voice-over, or subtitles. On the canvas: an audio or
 * subtitle node wired to the output.
 */
export interface Track {
  asset: string;
  /** Frames, relative to the start of the video. */
  start?: number;
  /** Frames. Omitted means "until the video ends". */
  duration?: number;
  media?: MediaOptions;
  /** Subtitles only: where they are drawn. Defaults to a band along the bottom. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Subtitles only: how the text looks. */
  style?: LayerStyle;
}

export interface Scene {
  label?: string;
  /** Frames. */
  duration: number;
  background?: string;
  /** How this scene comes in from the previous one. Ignored for the first scene. */
  transition?: Transition;
  layers: Record<string, Layer>;
}

/**
 * The whole video as plain JSON. Everything is keyed by a stable id so that
 * manual canvas edits can be stored as a patch against it (see patch.ts).
 */
export interface VideoDoc {
  name?: string;
  width: number;
  height: number;
  fps: number;
  assets: Record<string, Asset>;
  scenes: Record<string, Scene>;
  /** Scene ids in playback order. Scenes not listed are drafts and are not rendered. */
  sequence: string[];
  /** Sounds and subtitles that span the whole video, keyed by id. */
  tracks?: Record<string, Track>;
  /** Node positions on the flow canvas, keyed by `asset:<id>`, `scene:<id>` or `output`. */
  layout?: Record<string, { x: number; y: number }>;
}

export type ComponentMap = Record<string, ComponentType<any>>;

export interface VideoProject {
  doc: VideoDoc;
  components: ComponentMap;
}

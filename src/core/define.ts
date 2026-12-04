import { parseCaptions, toCues, type CueInput } from './captions';
import type {
  AudioAsset,
  CaptionsAsset,
  LayerStyle,
  ComponentAsset,
  ComponentMap,
  ImageAsset,
  Json,
  Layer,
  MediaOptions,
  Scene,
  TextAsset,
  Track,
  VideoAsset,
  VideoDoc,
  VideoProject,
} from './types';

/**
 * Entry point of the code layer. Call it from project/video.tsx.
 * Everything except `components` must be JSON-serialisable.
 */
export function defineVideo(input: VideoDoc & { components?: ComponentMap }): VideoProject {
  const { components = {}, ...doc } = input;
  return { doc: JSON.parse(JSON.stringify({ tracks: {}, ...doc })) as VideoDoc, components };
}

export const text = (value: string, extra: { label?: string } = {}): TextAsset => ({
  type: 'text',
  text: value,
  ...extra,
});

export const image = (src: string, extra: { label?: string } = {}): ImageAsset => ({
  type: 'image',
  src,
  ...extra,
});

export const video = (src: string, extra: { label?: string } = {}): VideoAsset => ({
  type: 'video',
  src,
  ...extra,
});

export const audio = (src: string, extra: { label?: string } = {}): AudioAsset => ({
  type: 'audio',
  src,
  ...extra,
});

/**
 * Subtitles, from a list of lines or from the text of an .srt / .vtt file:
 *
 *   captions([{ start: 0.5, end: 2.4, text: 'Hello' }])
 *   import srt from './assets/talk.srt?raw';  captions(srt)
 */
export const captions = (source: string | CueInput[], extra: { label?: string } = {}): CaptionsAsset => ({
  type: 'captions',
  cues: toCues(typeof source === 'string' ? parseCaptions(source) : source),
  ...extra,
});

export const component = (
  name: string,
  props: Record<string, Json> = {},
  extra: { label?: string } = {},
): ComponentAsset => ({ type: 'component', component: name, props, ...extra });

export const scene = (value: Scene): Scene => value;

export const layer = (asset: string, rest: Omit<Layer, 'asset'>): Layer => ({ asset, ...rest });

/** A sound inside one scene. It has no box on the stage, only a time range and media options. */
export const audioLayer = (
  asset: string,
  rest: { start?: number; duration?: number } & MediaOptions = {},
): Layer => {
  const { start, duration, ...media } = rest;
  return {
    asset,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    ...(start !== undefined && { start }),
    ...(duration !== undefined && { duration }),
    ...(Object.keys(media).length > 0 && { media }),
  };
};

/**
 * A sound or subtitles over the whole video (see `tracks` in defineVideo).
 * For subtitles, `x y w h` and `style` say where and how they are drawn.
 */
export const track = (
  asset: string,
  rest: { start?: number; duration?: number; x?: number; y?: number; w?: number; h?: number; style?: LayerStyle } & MediaOptions = {},
): Track => {
  const { start, duration, x, y, w, h, style, ...media } = rest;
  const given = Object.fromEntries(Object.entries({ start, duration, x, y, w, h, style }).filter(([, v]) => v !== undefined));
  return { asset, ...given, ...(Object.keys(media).length > 0 && { media }) };
};

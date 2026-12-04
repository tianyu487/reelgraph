import type { CaptionsAsset, Cue, Track, VideoDoc } from './types';

/** One line of a subtitle file. Times in seconds. */
export interface CueInput {
  start: number;
  end: number;
  text: string;
}

export interface CueEntry extends CueInput {
  /** Key in `asset.cues`: the start time in milliseconds. */
  key: string;
}

export const cueKey = (start: number): string => String(Math.max(0, Math.round(start * 1000)));

/** Cues in time order. Malformed entries are ignored. */
export function cueList(asset: CaptionsAsset): CueEntry[] {
  return Object.entries(asset.cues ?? {})
    .filter(([key, cue]) => /^\d+$/.test(key) && cue && typeof cue.text === 'string' && typeof cue.end === 'number')
    .map(([key, cue]) => ({ key, start: Number(key) / 1000, end: cue.end, text: cue.text }))
    .sort((a, b) => a.start - b.start);
}

/** The cue shown at a time, if any. When cues overlap, the one that started last wins. */
export function cueAt(asset: CaptionsAsset, seconds: number): CueEntry | null {
  let found: CueEntry | null = null;
  for (const cue of cueList(asset)) {
    if (cue.start > seconds) break;
    if (seconds < cue.end) found = cue;
  }
  return found;
}

/** Cues keyed by start time, the form they are stored in. A later cue with the same start replaces the earlier one. */
export function toCues(list: CueInput[]): Record<string, Cue> {
  const out: Record<string, Cue> = {};
  for (const cue of list) {
    if (!(cue.end > cue.start) || !cue.text.trim()) continue;
    out[cueKey(cue.start)] = { end: Math.round(cue.end * 1000) / 1000, text: cue.text.trim() };
  }
  return out;
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function parseTime(text: string): number | null {
  const m = TIME.exec(text);
  if (!m) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;
}

/**
 * Reads SubRip (.srt) or WebVTT (.vtt) text. Both are blocks separated by a
 * blank line, each with a `start --> end` line followed by the text. Anything
 * that is not such a block (the WEBVTT header, notes, cue numbers) is skipped,
 * and inline tags like <i> or {\an8} are removed.
 */
export function parseCaptions(source: string): CueInput[] {
  const cues: CueInput[] = [];
  for (const block of source.replace(/\r/g, '').replace(/^﻿/, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((line) => line.includes('-->'));
    if (at < 0) continue;
    const [from, to] = lines[at].split('-->');
    const start = parseTime(from);
    const end = parseTime(to ?? '');
    const text = lines
      .slice(at + 1)
      .join('\n')
      .replace(/<[^>]+>|\{\\[^}]+\}/g, '')
      .trim();
    if (start === null || end === null || !text) continue;
    cues.push({ start, end, text });
  }
  return cues;
}

const stamp = (seconds: number): string => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
};

export function formatSrt(cues: CueInput[]): string {
  return cues.map((cue, i) => `${i + 1}\n${stamp(cue.start)} --> ${stamp(cue.end)}\n${cue.text}\n`).join('\n');
}

/** Where a whole-video subtitle track is drawn. Without a box of its own it sits along the bottom. */
export function captionBox(doc: VideoDoc, track: Track): { x: number; y: number; w: number; h: number } {
  const w = track.w ?? Math.round(doc.width * 0.8);
  const h = track.h ?? Math.round(doc.height * 0.16);
  return {
    x: track.x ?? Math.round((doc.width - w) / 2),
    y: track.y ?? Math.round(doc.height * 0.95 - h),
    w,
    h,
  };
}

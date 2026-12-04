/**
 * Export page. The exporter (scripts/render-core.mjs) opens this page in a
 * headless browser, asks for one frame at a time and takes a screenshot.
 * It draws exactly what the editor preview draws: code layer + canvas patch.
 */
import '../fonts.css';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import project from 'virtual:reelgraph/project';
import { resolveDoc } from '../core/patch';
import type { CueInput } from '../core/captions';
import { loadFontsFor } from '../core/fonts';
import { audioClips, captionCues, sequenceEntries, totalFrames, type AudioClip, type SequenceEntry } from '../core/timeline';
import { VideoView } from '../core/view';
import { diagramsSettled, setKeepLastValid } from '../core/diagram/view';

// an export must show the code as it is: a broken diagram fails, it never shows an older picture
setKeepLastValid(false);

declare global {
  interface Window {
    __reel?: {
      ready: boolean;
      info: { width: number; height: number; fps: number; totalFrames: number; name: string };
      /** Every sound of the video, for the exporter to mix. */
      audio: AudioClip[];
      /** Every subtitle line on the final timeline, for the .srt file written next to the video. */
      captions: CueInput[];
      /** The scenes on the final timeline, with their transitions. */
      scenes: SequenceEntry[];
      /** Videos that could not be brought to the requested frame in time. */
      warnings: string[];
      setFrame(frame: number): Promise<void>;
    };
  }
}

const warnings = new Set<string>();

const waitFor = (video: HTMLVideoElement, events: string[], ms: number) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      events.forEach((e) => video.removeEventListener(e, finish));
      resolve();
    };
    const timer = setTimeout(finish, ms);
    events.forEach((e) => video.addEventListener(e, finish));
  });

/**
 * A video is ready when it sits on the time the page asked for (see
 * useMediaSync, which records it in data-time) and holds the picture for it.
 *
 * The time is checked rather than trusted: a seek requested before the file's
 * metadata has arrived can be dropped, leaving the video on its first frame.
 * Gives up after a while so one broken file cannot hang the export; the
 * failure is reported instead.
 */
async function videoReady(video: HTMLVideoElement): Promise<void> {
  const name = video.currentSrc || video.src;
  const asked = Number(video.dataset.time ?? 0);
  const deadline = performance.now() + 15_000;
  while (performance.now() < deadline) {
    if (video.error) {
      warnings.add(`视频无法解码：${name}`);
      return;
    }
    // Past the end of the file the browser parks on the last frame.
    const target = Number.isFinite(video.duration) ? Math.min(asked, video.duration) : asked;
    const onTarget = Math.abs(video.currentTime - target) < 0.002;
    if (video.readyState >= 2 && !video.seeking && onTarget) return;
    if (video.readyState >= 1 && !video.seeking && !onTarget) video.currentTime = target;
    await waitFor(video, ['seeked', 'loadedmetadata', 'loadeddata', 'canplay', 'error'], 200);
  }
  warnings.add(`视频加载超时：${name}`);
}

async function settle(): Promise<void> {
  await diagramsSettled(); // fonts and formulas of diagrams
  await Promise.all(Array.from(document.querySelectorAll('video')).map(videoReady));
  const images = Array.from(document.images);
  await Promise.all(
    images.map((img) =>
      img.complete
        ? img.decode().catch(() => undefined)
        : new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          }),
    ),
  );
  // Bundled fonts come in pieces by character range and load only when needed: ask for the
  // pieces this frame's text uses, then wait for anything else the layout started loading.
  await loadFontsFor(document.body.innerText);
  await document.fonts.ready;
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

async function main() {
  const patch = await fetch('/api/canvas')
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}));
  const { doc } = resolveDoc(project.doc, patch);
  const root = createRoot(document.getElementById('root')!);

  const setFrame = async (frame: number) => {
    flushSync(() => root.render(<VideoView doc={doc} frame={frame} components={project.components} />));
    await settle();
  };

  await setFrame(0);
  window.__reel = {
    ready: true,
    info: {
      width: doc.width,
      height: doc.height,
      fps: doc.fps,
      totalFrames: totalFrames(doc),
      name: doc.name ?? 'video',
    },
    audio: audioClips(doc),
    captions: captionCues(doc),
    scenes: sequenceEntries(doc),
    get warnings() {
      return [...warnings];
    },
    setFrame,
  };
}

main();

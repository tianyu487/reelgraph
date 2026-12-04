/**
 * Where the canvas patch is kept.
 *
 * - With the dev server running: project/canvas.json on disk, next to the code.
 * - In a static build (hosted demo): this browser's localStorage.
 */
import type { Patch } from '../core/patch';
import { patchToSave, useEditor } from './store';

const storageKey = (name: string) => `reelgraph:canvas:${name}`;

export async function loadPatch(projectName: string): Promise<{ patch: Patch; storage: 'file' | 'browser' }> {
  if (__HAS_API__) {
    try {
      const res = await fetch('/api/canvas');
      if (res.ok) return { patch: await res.json(), storage: 'file' };
    } catch {
      // fall through to browser storage
    }
  }
  try {
    const saved = localStorage.getItem(storageKey(projectName));
    if (saved) return { patch: JSON.parse(saved), storage: 'browser' };
  } catch {
    // storage unavailable or corrupt: start from the seed
  }
  return { patch: (__CANVAS_SEED__ as Patch) ?? {}, storage: 'browser' };
}

async function write(patch: Patch, projectName: string, storage: 'file' | 'browser', keepalive = false) {
  if (storage === 'file') {
    const res = await fetch('/api/canvas', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
      keepalive,
    });
    if (!res.ok) throw new Error(`save failed: ${res.status}`);
  } else {
    localStorage.setItem(storageKey(projectName), JSON.stringify(patch));
  }
}

let saveNow: (keepalive?: boolean) => Promise<void> = async () => undefined;

/** Writes any unsaved edits right away. Resolves when they are on disk. */
export const flushAutosave = () => saveNow();

export function startAutosave() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let writing: Promise<void> = Promise.resolve();

  const flush = (keepalive = false) => {
    if (!dirty) return writing;
    dirty = false;
    clearTimeout(timer);
    const state = useEditor.getState();
    writing = write(patchToSave(state), state.base.name ?? 'video', state.storage, keepalive)
      .then(() => {
        if (!dirty) useEditor.setState({ saveState: 'saved' });
      })
      .catch(() => useEditor.setState({ saveState: 'error' }));
    return writing;
  };
  saveNow = flush;

  useEditor.subscribe((state, prev) => {
    if (state.patch === prev.patch && state.orphanPatch === prev.orphanPatch) return;
    dirty = true;
    if (state.saveState !== 'saving') useEditor.setState({ saveState: 'saving' });
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), 250);
  });

  // A code change reloads the page; do not lose the last quarter second of edits.
  window.addEventListener('pagehide', () => void flush(true));
}

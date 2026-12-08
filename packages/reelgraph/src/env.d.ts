/** True when the dev server (and its file API) is running. False in a static build. */
declare const __HAS_API__: boolean;
/** In a static build: the contents of canvas.json at build time. */
declare const __CANVAS_SEED__: Record<string, unknown> | null;

/** The user's project: the default export of video.tsx in the project folder (see scripts/vite-config.mjs). */
declare module 'virtual:reelgraph/project' {
  const project: import('./core/types').VideoProject;
  export default project;
}

/** fontkit ships no types; src/core/diagram/text.ts declares the part it uses. */
declare module 'fontkit';
declare module 'pngjs';

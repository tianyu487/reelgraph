/**
 * Types for a ReelGraph project: importing files (`import clip from './assets/a.mp4'`,
 * `import srt from './talk.srt?raw'`) works as in any Vite project.
 * Use it from the project's tsconfig: "types": ["reelgraph/client"].
 */
/// <reference types="vite/client" />

/** fontkit ships no types; reelgraph declares the part it uses (src/core/diagram/text.ts). */
declare module 'fontkit';

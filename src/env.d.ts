/** True when the dev server (and its file API) is running. False in a static build. */
declare const __HAS_API__: boolean;
/** In a static build: the contents of project/canvas.json at build time. */
declare const __CANVAS_SEED__: Record<string, unknown> | null;

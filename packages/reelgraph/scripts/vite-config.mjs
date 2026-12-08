/**
 * The Vite configuration behind every reelgraph command.
 *
 * The editor (this package) and the video (the user's project folder) live in
 * different places: the editor may be inside node_modules, the project is
 * wherever the user keeps it. Vite's root is this package, so its pages and
 * source are found; the project is reached through the `virtual:reelgraph/project`
 * module, which resolves to `<project>/video.tsx`, and through the file API.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { projectApi } from './project-api.mjs';

export const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const coreEntry = path.join(packageDir, 'src/core/index.ts');
export const corePatch = path.join(packageDir, 'src/core/patch.ts');
export const diagramEntry = path.join(packageDir, 'src/core/diagram/index.ts');

const PROJECT_ID = 'virtual:reelgraph/project';

/**
 * The project folder for a command: the given folder, or the current one.
 * It must contain video.tsx.
 */
export function findProject(dir = process.cwd()) {
  const projectDir = path.resolve(dir);
  const entry = path.join(projectDir, 'video.tsx');
  if (!fs.existsSync(entry)) {
    throw new Error(
      `${projectDir} 里没有 video.tsx。请在项目文件夹里运行，或用 --project 指定项目文件夹。` +
        '新建项目：npm create reelgraph@latest my-video',
    );
  }
  return { projectDir, entry };
}

function readCanvasSeed(projectDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectDir, 'canvas.json'), 'utf8'));
  } catch {
    return {};
  }
}

/** Points `virtual:reelgraph/project` at the project's video.tsx (a real file, so editing it reloads the page). */
function projectModule(entry) {
  return {
    name: 'reelgraph-project-module',
    enforce: 'pre',
    resolveId(id) {
      if (id === PROJECT_ID) return entry;
    },
  };
}

/**
 * @param {object} opts
 * @param {string} opts.projectDir
 * @param {'serve' | 'build'} opts.command
 * @param {boolean} [opts.singleFile]  Build one self-contained HTML file (the hosted demo).
 * @param {string} [opts.outDir]       Build output folder.
 * @param {object} [opts.server]       Extra Vite server options (port, host, middlewareMode...).
 */
/**
 * Vite's cache for a project: in its node_modules. When node_modules is a link to a shared
 * folder (test copies of the examples), two dev servers would share one cache and disturb
 * each other's dependency optimisation, so the cache goes in the project folder instead.
 */
function cacheDirFor(projectDir) {
  const modules = path.join(projectDir, 'node_modules');
  try {
    if (fs.lstatSync(modules).isSymbolicLink()) return path.join(projectDir, '.vite-reelgraph');
  } catch {
    // no node_modules yet
  }
  return path.join(modules, '.vite-reelgraph');
}

export function createConfig({ projectDir, command, singleFile = false, outDir, server = {}, logLevel = 'info' }) {
  const { entry } = findProject(projectDir);
  return {
    configFile: false,
    root: packageDir,
    // Keep Vite's cache with the project, not inside node_modules/reelgraph, which may be read-only.
    cacheDir: cacheDirFor(projectDir),
    logLevel,
    // microscope images: import cells from './cells.tif?inline' (Vite knows PNG and JPEG already)
    assetsInclude: ['**/*.tif', '**/*.tiff'],
    plugins: [
      react(),
      projectModule(entry),
      // Dev only: lets the editor read and write canvas.json, upload files, export and bake.
      ...(command === 'serve' ? [projectApi({ projectDir })] : []),
      ...(singleFile ? [viteSingleFile()] : []),
    ],
    resolve: {
      alias: [
        { find: /^reelgraph$/, replacement: coreEntry },
        { find: /^reelgraph\/diagram$/, replacement: diagramEntry },
      ],
      // The project's components and the editor must share one React.
      dedupe: ['react', 'react-dom'],
    },
    define: {
      __HAS_API__: JSON.stringify(command === 'serve'),
      __CANVAS_SEED__: JSON.stringify(command === 'serve' ? null : readCanvasSeed(projectDir)),
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', '@xyflow/react', 'zustand', 'utif2', 'jpeg-js'],
    },
    server: {
      ...server,
      fs: { allow: [packageDir, projectDir] },
    },
    build: {
      outDir: outDir ?? path.join(projectDir, 'dist'),
      emptyOutDir: true,
      assetsInlineLimit: singleFile ? 100_000_000 : 4096,
      chunkSizeWarningLimit: 4000,
      rollupOptions: singleFile ? { input: path.join(packageDir, 'index.html') } : undefined,
    },
  };
}

/** A Vite server for scripts (render, bake) that only need to load modules or serve pages. */
export async function createProjectServer(projectDir, server = {}) {
  const { createServer } = await import('vite');
  return createServer(createConfig({ projectDir, command: 'serve', server, logLevel: 'error' }));
}

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { projectApi } from './scripts/project-api.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const canvasFile = path.join(root, 'project/canvas.json');

function readCanvasSeed() {
  try {
    return JSON.parse(fs.readFileSync(canvasFile, 'utf8'));
  } catch {
    return {};
  }
}

export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    // Dev only: lets the editor read and write project/canvas.json, upload images and export MP4.
    projectApi({ root }),
    // `npm run build:demo` produces one self-contained HTML file for hosting a demo.
    ...(mode === 'demo' ? [viteSingleFile()] : []),
  ],
  resolve: {
    alias: { reelgraph: path.join(root, 'src/core/index.ts') },
  },
  define: {
    __HAS_API__: JSON.stringify(command === 'serve'),
    __CANVAS_SEED__: JSON.stringify(command === 'serve' ? null : readCanvasSeed()),
  },
  build: {
    assetsInlineLimit: mode === 'demo' ? 100_000_000 : 4096,
    chunkSizeWarningLimit: 2000,
  },
}));

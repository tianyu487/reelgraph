import '@xyflow/react/dist/style.css';
import './editor.css';
import '../fonts.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import project from 'virtual:reelgraph/project';
import { App } from './App';
import { loadPatch, startAutosave } from './persist';
import { init, rememberPlace } from './store';

// The code layer is imported like any module, so saving video.tsx
// reloads the editor with the new code and the same canvas patch on top.
loadPatch(project.doc.name ?? 'video').then(({ patch, storage }) => {
  init(project.doc, project.components, patch, storage);
  rememberPlace();
  startAutosave();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

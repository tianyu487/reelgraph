# reelgraph

Write a video in code (React components and a timeline), then adjust it by hand on a node
canvas and a stage editor. Manual edits are stored separately in `canvas.json`, so the code
can be regenerated, by you or an AI agent, without losing them. The editor has an AI panel
that edits the code for you (set ANTHROPIC_API_KEY, or OPENAI_API_KEY with OPENAI_BASE_URL and
REELGRAPH_AI_MODEL for any OpenAI-compatible API, in the project's .env.local).

Start a project:

```bash
npm create reelgraph@latest my-video
cd my-video && npm install && npm run dev
```

Commands (run in a project folder, the one with `video.tsx`):

```
reelgraph dev      open the editor
reelgraph render   export out/video.mp4 and out/video.srt (needs Chrome and FFmpeg)
reelgraph still    export chosen frames as PNG, e.g. --frames 0,90,300
reelgraph bake     write manual canvas edits back into video.tsx
reelgraph build    one self-contained HTML file of the editor, for hosting a demo
```

Documentation: https://github.com/tianyu487/reelgraph#readme (English, 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch)

MIT licensed.

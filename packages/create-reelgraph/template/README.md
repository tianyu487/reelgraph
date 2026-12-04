# {{name}}

A video made with [ReelGraph](https://github.com/tianyu487/reelgraph).

```bash
npm run dev         # open the editor
npm run render      # export out/video.mp4 (needs Chrome and FFmpeg)
npm run bake        # write manual canvas edits back into video.tsx
npm run typecheck
```

- `video.tsx`: the video, in code.
- `components/`: React components used in it.
- `canvas.json`: adjustments made by hand in the editor. Keep it in version control.
- `AGENTS.md`: rules for AI coding agents working on this project.

The editor's **AI 助手** panel edits the code for you. Put a key in `.env.local`
(ignored by git) and restart `npm run dev`:

```bash
ANTHROPIC_API_KEY=sk-ant-...
# or an OpenAI-compatible API:
# OPENAI_API_KEY=sk-...
# OPENAI_BASE_URL=https://api.deepseek.com/v1
# REELGRAPH_AI_MODEL=deepseek-chat
```

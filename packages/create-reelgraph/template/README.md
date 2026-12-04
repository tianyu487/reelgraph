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

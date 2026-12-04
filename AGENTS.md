# Notes for AI coding agents working on this repository

This is the ReelGraph source (a monorepo), not a video project.

- `packages/reelgraph`: the editor, the runtime and the `reelgraph` command. Published to npm as `reelgraph`.
- `packages/create-reelgraph`: `npm create reelgraph`; copies `template/` into a new folder.
- `examples/demo`: the sample video. When you change the video itself (`video.tsx`, `components/`),
  follow `examples/demo/AGENTS.md`, which is the same file every new project gets.

Checks, from the repository root:

```bash
npm run typecheck
npm test
npm run render       # exports examples/demo/out/video.mp4
```

Keep `examples/demo/AGENTS.md` and `packages/create-reelgraph/template/AGENTS.md` identical.
Both package versions move together (see the `version` fields).

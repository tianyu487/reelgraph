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
npm run test:visual  # renders frames of the demo and compares them with packages/reelgraph/tests/visual/golden
npm run test:e2e     # drives the editor in Chrome (Playwright, uses the installed Google Chrome)
```

A change that is meant to alter how the demo looks: check the frames, then run
`npm run test:visual -- --update` and commit the new golden images with the change.
A visual failure writes actual / expected / diff images to `test-results/visual/`.
The browser tests edit a temporary copy of the demo, never `examples/demo` itself.
The AI panel's tests use `packages/reelgraph/e2e/mock-model.mjs`, a scripted OpenAI-compatible server; no key needed.

Keep `examples/demo/AGENTS.md` and `packages/create-reelgraph/template/AGENTS.md` identical.
Both package versions move together (see the `version` fields).

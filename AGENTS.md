# Notes for AI coding agents working on this repository

This is the ReelGraph source (a monorepo), not a video project.

- `packages/reelgraph`: the editor, the runtime and the `reelgraph` command. Published to npm as `reelgraph`.
- `packages/create-reelgraph`: `npm create reelgraph`; copies `template/` into a new folder.
- `examples/figures`: parametric diagrams (`reelgraph/diagram`, source in `packages/reelgraph/src/core/diagram`).
  Precision rules: units are checked at compile time, curves stay within 0.01 mm, CSV values are
  kept exactly; `tests/diagram.test.ts` measures the output against values computed independently.
  Do not loosen a tolerance to make a test pass. The PDF checks need poppler-utils (`pdftotext`, `pdftoppm`).
  Editing diagrams (dragging by solving for a parameter, scans over time and parameter ranges) is in
  `solve.ts` and `scan.ts`, tested in `tests/diagram-edit.test.ts`; the diagram view is `src/editor/DiagramEditor.tsx`.
  Diagrams in videos (layer `time`, keyframed parameters) are in `layer.ts`; `tests/diagram-video.test.tsx`
  checks that a video frame draws exactly the static figure, and the visual test compares a frame of the
  encoded MP4 with it. The project check after AI edits (`src/server/check.tsx`) runs every diagram's checks.
  Numerics are in `src/core/numeric` (Dormand–Prince ODE solver, Brent root finding, special functions,
  Levenberg–Marquardt): `tests/numeric.test.ts` compares them with 50-digit mpmath values
  (`tests/numeric/reference.py` regenerates `reference.json`), closed forms and the NIST StRD certified
  fits (`tests/numeric/nist/`). ODEs and fits enter diagrams through `odes`/`fits` in the model
  (`src/core/expr/model.ts`), tested in `tests/diagram-sim.test.ts`.
- Manual edits record the code value they were made against (`$codeAtEdit` in canvas.json, ignored by
  `resolveDoc`); when the code changes such a value the editor asks which to keep (`ConflictBanner.tsx`).
- `examples/demo`: the sample video. When you change the video itself (`video.tsx`, `components/`),
  follow `examples/demo/AGENTS.md`, which is the same file every new project gets.

Checks, from the repository root:

```bash
npm run typecheck
npm test
npm run render       # exports examples/demo/out/video.mp4
npm run test:visual  # renders frames of the demo and compares them with packages/reelgraph/tests/visual/golden,
                     # then exports examples/figures (SVG/PDF/PNG) and checks them (tests/visual/figures.mjs)
npm run figures      # exports examples/figures to examples/figures/figures/
npm run test:e2e     # drives the editor in Chrome (Playwright, uses the installed Google Chrome)
```

A change that is meant to alter how the demo looks: check the frames, then run
`npm run test:visual -- --update` and commit the new golden images with the change.
A visual failure writes actual / expected / diff images to `test-results/visual/`.
The browser tests edit temporary copies of the demo and of `examples/figures` (each with its own dev
server; `e2e/diagram.spec.ts` uses the latter), never the examples themselves.
The AI panel's tests use `packages/reelgraph/e2e/mock-model.mjs`, a scripted OpenAI-compatible server; no key needed.
The panel can also hand the work to Claude Code or Codex installed on the machine (`scripts/ai-cli.mjs`);
their tests use `tests/fake-agent/agent.mjs`, which prints the same JSON lines. `reelgraph check`
(`scripts/check.mjs`) runs the panel's project check from the command line.
`e2e/ai-diagram.spec.ts` adds a diagram to the demo copy through the scripted model and puts the copy back afterwards.

Keep `examples/demo/AGENTS.md` and `packages/create-reelgraph/template/AGENTS.md` identical.
Both package versions move together (see the `version` fields).

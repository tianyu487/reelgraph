import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import { copyDemo, copyFigures, repoDir } from './tests/demo-copy.mjs';

// One throwaway copy of the demo for the whole run. The config is loaded again in each
// worker; they inherit the environment variable and reuse the copy.
process.env.REELGRAPH_E2E_PROJECT ??= copyDemo('reelgraph-e2e-');
const project = process.env.REELGRAPH_E2E_PROJECT;
// A second copy, of examples/figures, for the diagram tests (its own dev server).
process.env.REELGRAPH_E2E_FIGURES ??= copyFigures('reelgraph-e2e-figures-');
const figures = process.env.REELGRAPH_E2E_FIGURES;
const port = Number(process.env.REELGRAPH_E2E_PORT ?? 5191);
// A stand-in for the model API behind the AI panel (e2e/mock-model.mjs).
const modelPort = port + 1;
const figuresPort = port + 2;
process.env.REELGRAPH_E2E_FIGURES_URL = `http://127.0.0.1:${figuresPort}`;
// tests/fake-agent/agent.mjs stands in for `claude` and `codex`; the AI test writes its turns here
process.env.REELGRAPH_E2E_AGENT_SCRIPT ??= `${project}-agent-turns.json`;
const fakeAgent = fileURLToPath(new URL('./tests/fake-agent/agent.mjs', import.meta.url));

export default defineConfig({
  testDir: './e2e',
  // The tests share one editor and one project folder, so they run one after another.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  outputDir: `${repoDir}/test-results/e2e`,
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: `${repoDir}/playwright-report` }]]
    : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    // The system's Chrome, the same browser the exporter uses. No browser download.
    channel: 'chrome',
    viewport: { width: 1500, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: `node e2e/mock-model.mjs ${modelPort}`,
      url: `http://127.0.0.1:${modelPort}/`,
      reuseExistingServer: false,
      timeout: 10_000,
    },
    {
      command: `node bin/reelgraph.mjs dev --project "${project}" --port ${port} --host 127.0.0.1`,
      url: `http://127.0.0.1:${port}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        REELGRAPH_AI_PROVIDER: 'openai',
        OPENAI_API_KEY: 'test-key',
        OPENAI_BASE_URL: `http://127.0.0.1:${modelPort}/v1`,
        REELGRAPH_AI_MODEL: 'mock-model',
        REELGRAPH_CLAUDE_BIN: fakeAgent,
        REELGRAPH_CODEX_BIN: fakeAgent,
        REELGRAPH_FAKE_AGENT: process.env.REELGRAPH_E2E_AGENT_SCRIPT,
      },
    },
    {
      command: `node bin/reelgraph.mjs dev --project "${figures}" --port ${figuresPort} --host 127.0.0.1`,
      url: `http://127.0.0.1:${figuresPort}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});

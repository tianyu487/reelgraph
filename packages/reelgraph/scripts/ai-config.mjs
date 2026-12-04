/**
 * Which model the AI panel talks to, read from environment variables or from
 * `.env` / `.env.local` in the project folder (the environment wins).
 *
 *   ANTHROPIC_API_KEY   Claude, through the Anthropic API (ANTHROPIC_BASE_URL to change the address)
 *   OPENAI_API_KEY      any OpenAI-compatible API: OpenAI, DeepSeek, Qwen, Kimi, a local server...
 *   OPENAI_BASE_URL       its address, e.g. https://api.deepseek.com/v1 (default https://api.openai.com/v1)
 *   REELGRAPH_AI_MODEL  the model name; required for OpenAI-compatible APIs
 *   REELGRAPH_AI_PROVIDER  'anthropic' or 'openai', when both keys are set (default: anthropic)
 *
 * The key stays on this machine: the browser never sees it, the dev server makes the calls.
 */
import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-5-5';

/** KEY=value lines; # comments; optional quotes. Enough for API keys and URLs. */
export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    const quoted = /^(['"])(.*)\1$/.exec(value);
    if (quoted) value = quoted[2];
    else value = value.replace(/\s+#.*$/, '');
    out[m[1]] = value;
  }
  return out;
}

function readEnvFiles(projectDir) {
  const out = {};
  for (const name of ['.env', '.env.local']) {
    try {
      Object.assign(out, parseEnv(fs.readFileSync(path.join(projectDir, name), 'utf8')));
    } catch {
      // no such file
    }
  }
  return out;
}

/**
 * @returns {{ ok: true, provider: 'anthropic' | 'openai', model: string, apiKey: string, baseUrl: string }
 *         | { ok: false, error: string }}
 */
export function loadAiConfig(projectDir, env = process.env) {
  const vars = { ...readEnvFiles(projectDir), ...Object.fromEntries(Object.entries(env).filter(([, v]) => v)) };
  const anthropic = vars.ANTHROPIC_API_KEY;
  const openai = vars.OPENAI_API_KEY;
  const wanted = vars.REELGRAPH_AI_PROVIDER?.toLowerCase();
  const provider = wanted === 'openai' || (!anthropic && openai) ? 'openai' : anthropic ? 'anthropic' : null;

  if (!provider) {
    return {
      ok: false,
      error:
        '还没有配置 AI 模型。在项目文件夹的 .env.local 里写上 ANTHROPIC_API_KEY=…（Claude），' +
        '或 OPENAI_API_KEY=… 加 OPENAI_BASE_URL 和 REELGRAPH_AI_MODEL（OpenAI 兼容的接口，如 DeepSeek、通义千问），然后重启 reelgraph dev。',
    };
  }
  if (provider === 'anthropic') {
    if (!anthropic) return { ok: false, error: 'REELGRAPH_AI_PROVIDER=anthropic，但没有设置 ANTHROPIC_API_KEY。' };
    return {
      ok: true,
      provider,
      apiKey: anthropic,
      model: vars.REELGRAPH_AI_MODEL || DEFAULT_ANTHROPIC_MODEL,
      baseUrl: (vars.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, ''),
    };
  }
  if (!openai) return { ok: false, error: 'REELGRAPH_AI_PROVIDER=openai，但没有设置 OPENAI_API_KEY。' };
  if (!vars.REELGRAPH_AI_MODEL) {
    return { ok: false, error: '使用 OpenAI 兼容接口时需要用 REELGRAPH_AI_MODEL 指定模型名，例如 deepseek-chat、qwen-plus。' };
  }
  return {
    ok: true,
    provider,
    apiKey: openai,
    model: vars.REELGRAPH_AI_MODEL,
    baseUrl: (vars.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  };
}

/** What the editor may show about the configuration: never the key. */
export function describeConfig(config) {
  if (!config.ok) return { ready: false, error: config.error };
  let host = config.baseUrl;
  try {
    host = new URL(config.baseUrl).host;
  } catch {
    // keep as written
  }
  return { ready: true, provider: config.provider, model: config.model, host };
}

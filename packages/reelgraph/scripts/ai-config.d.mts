export type AiConfig =
  | { ok: true; provider: 'anthropic' | 'openai'; model: string; apiKey: string; baseUrl: string }
  | { ok: false; error: string };
export const DEFAULT_ANTHROPIC_MODEL: string;
export function parseEnv(text: string): Record<string, string>;
export function loadAiConfig(projectDir: string, env?: Record<string, string | undefined>): AiConfig;
export function describeConfig(
  config: AiConfig,
): { ready: true; provider: string; model: string; host: string } | { ready: false; error: string };

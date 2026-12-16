export type TtsConfig =
  | { ok: true; provider: 'dashscope' | 'openai'; apiKey: string; baseUrl: string; model: string; voice: string; rate?: number; instruction?: string }
  | { ok: false; error: string };
export interface ScriptLine { start: number; end: number; text: string; say: string }
export interface VoiceLine extends ScriptLine { file: string; seconds: number }
export const VOICE_DIR: string;
export function dashscopeHost(url: string): string;
export function loadTtsConfig(projectDir: string, env?: Record<string, string | undefined>): TtsConfig;
export function voiceSettings(cfg: Extract<TtsConfig, { ok: true }>): Record<string, unknown>;
export function clipName(settings: Record<string, unknown>, say: string): string;
export function synthesize(cfg: Extract<TtsConfig, { ok: true }>, text: string, fetchImpl?: typeof fetch): Promise<Buffer>;
export function mp3Seconds(buf: Uint8Array): number | null;
export function mergeScript(cues: { start: number; end: number; text: string }[], old?: unknown[]): ScriptLine[];
export function fitReport(lines: VoiceLine[], totalSeconds: number): { errors: string[]; notes: string[] };
export function voiceoverModule(lines: VoiceLine[], fps: number): string;
export function staleVoiceover(manifest: unknown, cues: { start: number; text: string }[], fps: number): string | null;
export function runVoiceover(opts: {
  projectDir: string;
  dryRun?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  log?: (s: string) => void;
}): Promise<{ script: ScriptLine[]; todo?: ScriptLine[]; lines?: VoiceLine[]; errors?: string[]; notes?: string[]; written: boolean }>;

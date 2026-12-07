import type { callModel, Tool } from './ai-models.mjs';
export const TOOLS: Tool[];
export function resolveToolPath(
  projectDir: string,
  given: string,
  mode: 'read' | 'write',
): { file: string; rel: string; reference: boolean };
export function listProjectFiles(projectDir: string): string[];
export function lineDelta(before: string | null, after: string | null): { added: number; removed: number };
export function snapshotProject(projectDir: string): Map<string, string>;
export function diffSnapshots(a: Map<string, string>, b: Map<string, string>): Map<string, { before: string | null; after: string | null }>;
export type Backend = 'api' | 'claude-code' | 'codex';
export interface AiSession {
  state(): {
    running: boolean;
    config: any;
    undoable: number | null;
    log: any[];
    backend: Backend;
    backends: { id: Backend; label: string; ready: boolean; detail?: string }[];
  };
  /** Looks for Claude Code and Codex on this machine (cached for 30 s). */
  refresh(): Promise<void>;
  setBackend(id: Backend): void;
  /** The editor wrote canvas.json; an agent run must leave it as the editor wrote it. */
  canvasWritten(text: string): void;
  send(text: string, context?: string): boolean;
  stop(): void;
  undo(): boolean;
  reset(): void;
}
export function createAiSession(opts: {
  projectDir: string;
  load: (id: string) => Promise<any>;
  invalidate: () => void;
  hold?: (on: boolean) => void;
  reload?: () => void;
  model?: typeof callModel | ((config: any, req: any) => Promise<any>);
  config?: () => any;
}): AiSession;

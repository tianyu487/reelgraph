import type { callModel, Tool } from './ai-models.mjs';
export const TOOLS: Tool[];
export function resolveToolPath(
  projectDir: string,
  given: string,
  mode: 'read' | 'write',
): { file: string; rel: string; reference: boolean };
export function listProjectFiles(projectDir: string): string[];
export function lineDelta(before: string | null, after: string | null): { added: number; removed: number };
export interface AiSession {
  state(): { running: boolean; config: any; undoable: number | null; log: any[] };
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

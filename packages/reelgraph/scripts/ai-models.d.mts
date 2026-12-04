import type { AiConfig } from './ai-config.mjs';
export type Message =
  | { role: 'user'; content: string }
  | { role: 'assistant'; text: string; calls?: ToolCall[]; reasoning?: string }
  | { role: 'tool'; results: { id: string; name: string; content: string; isError?: boolean }[] };
export interface ToolCall {
  id: string;
  name: string;
  input: any;
}
export interface Reply {
  text: string;
  calls: ToolCall[];
  reasoning?: string;
  truncated: boolean;
}
export interface Tool {
  name: string;
  description: string;
  schema: object;
}
export function toAnthropic(messages: Message[]): { role: 'user' | 'assistant'; content: any[] }[];
export function toOpenAI(system: string, messages: Message[]): any[];
export function fromAnthropic(body: any): Reply;
export function fromOpenAI(body: any): Reply;
export function callModel(
  config: AiConfig & { ok: true },
  req: { system: string; messages: Message[]; tools: Tool[]; signal?: AbortSignal },
): Promise<Reply>;

import type { ViteDevServer } from 'vite';
export const packageDir: string;
export const coreEntry: string;
export const corePatch: string;
export const diagramEntry: string;
export function findProject(dir?: string): { projectDir: string; entry: string };
export function createConfig(opts: object): object;
export function createProjectServer(projectDir: string, server?: object): Promise<ViteDevServer>;

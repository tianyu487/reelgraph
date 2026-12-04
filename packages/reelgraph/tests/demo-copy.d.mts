/** The repository root. */
export const repoDir: string;
/** The demo project the tests copy. */
export const demoDir: string;
/** Copy the demo into a fresh temporary folder with an empty canvas layer; returns its path. */
export function copyDemo(prefix?: string): string;

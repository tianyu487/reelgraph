/** The repository root. */
export const repoDir: string;
/** The demo project the tests copy. */
export const demoDir: string;
/** examples/figures, the diagram project the diagram tests copy. */
export const figuresDir: string;
/** Copy the demo (or another example) into a fresh temporary folder with an empty canvas layer; returns its path. */
export function copyDemo(prefix?: string, from?: string): string;
/** Copy examples/figures the same way. */
export function copyFigures(prefix?: string): string;

export interface CheckResult { errors: string[]; warnings: string[]; summary: string }
export function checkFolder(projectDir: string): Promise<CheckResult>;
export function runCheck(opts: { projectDir: string; json?: boolean }): Promise<CheckResult>;

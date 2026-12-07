/** Writes a file through a temporary file and a rename, so readers never see it half written. */
export function writeFileAtomic(file: string, text: string): void;

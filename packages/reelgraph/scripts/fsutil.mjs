import fs from 'node:fs';

/**
 * Writes a file so that a reader never sees it half written (the editor, an AI agent or a test may
 * read canvas.json while it is saved): write a temporary file next to it, then rename over it.
 */
export function writeFileAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text);
  try {
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

import { randomUUID } from 'node:crypto';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export function writeAtomically(outPath: string, bytes: string | Uint8Array) {
  mkdirSync(dirname(outPath), { recursive: true });
  const temporary = join(
    dirname(outPath),
    `.${basename(outPath)}.${randomUUID()}.tmp`,
  );
  try {
    writeFileSync(temporary, bytes, { flag: 'wx' });
    renameSync(temporary, outPath);
  } finally {
    rmSync(temporary, { force: true });
  }
}

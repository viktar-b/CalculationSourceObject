import { randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

export function protectInput(
  inputPath: string,
  outPath: string,
  outputLabel = outPath,
  createError: (message: string) => Error = (message) => new Error(message),
) {
  const resolvedInput = resolve(inputPath);
  const resolvedOut = resolve(outPath);
  if (resolvedInput === resolvedOut) {
    throw createError(
      `${outputLabel} must be different from the input file ${resolvedInput}`,
    );
  }
  if (!existsSync(resolvedOut) || !existsSync(resolvedInput)) return;
  let same = false;
  try {
    same = realpathSync(resolvedOut) === realpathSync(resolvedInput);
  } catch {
    same = false;
  }
  if (!same) {
    try {
      const inStat = lstatSync(resolvedInput);
      const outStat = lstatSync(resolvedOut);
      same =
        inStat.dev === outStat.dev &&
        inStat.ino !== 0 &&
        inStat.ino === outStat.ino;
    } catch {
      same = false;
    }
  }
  if (same) {
    throw createError(
      `${outputLabel} must be different from the input file ${resolvedInput}`,
    );
  }
}

export function protectEvidenceInput(
  inputPath: string,
  outPath: string,
  createError: (message: string) => Error = (message) => new Error(message),
) {
  const evidenceDir = resolve(`${outPath}.evidence`);
  protectInput(inputPath, evidenceDir, evidenceDir, createError);
  const resolvedInput = resolve(inputPath);
  if (resolvedInput.startsWith(`${evidenceDir}${sep}`)) {
    throw createError(
      `${evidenceDir} must not contain the input file ${resolvedInput}`,
    );
  }
}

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

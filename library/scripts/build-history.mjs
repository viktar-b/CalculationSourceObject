import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePython } from './lib-runner-utils.mjs';

const EXTRACTOR_SCRIPT = fileURLToPath(
  new URL('./extract-formula-history.py', import.meta.url),
);

export function buildLibraryHistory(libraryDir, options = {}) {
  const python = resolvePython(libraryDir);
  const args = [EXTRACTOR_SCRIPT, libraryDir];
  if (options.maxCommits !== undefined) {
    args.push(String(options.maxCommits));
  }
  const result = spawnSync(python, args, {
    cwd: libraryDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: false,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Formula history extraction failed (exit ${result.status}):\n${result.stderr || result.stdout}`,
    );
  }
  const parsed = JSON.parse(result.stdout);
  const byId = new Map(Object.entries(parsed.byId ?? {}));
  return { index: parsed.index, byId };
}

export function writeLibraryHistory(libraryDir, outDir, options = {}) {
  const { index, byId } = buildLibraryHistory(libraryDir, options);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index), 'utf8');
  for (const [id, payload] of byId) {
    writeFileSync(
      join(outDir, `${id}.json`),
      JSON.stringify(payload),
      'utf8',
    );
  }
  return { reportCount: byId.size, shallow: Boolean(index?.shallow) };
}

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePython } from './lib-runner-utils.mjs';

const EXTRACTOR_SCRIPT = fileURLToPath(
  new URL('./extract-formula-history.py', import.meta.url),
);

function resolveHistoryPython(libraryDir, preferred) {
  if (preferred) return preferred;
  try {
    return resolvePython(libraryDir);
  } catch {
    // extract-formula-history.py uses only the Python standard library, so any
    // system Python 3.10+ works in environments without a local .venv (e.g. Vercel).
    for (const candidate of ['python3.12', 'python3.11', 'python3', 'python']) {
      if (
        (candidate.includes('/') || candidate.includes('\\')) &&
        !existsSync(candidate)
      ) {
        continue;
      }
      const probe = spawnSync(candidate, ['--version'], {
        encoding: 'utf8',
        shell: false,
      });
      if (!probe.error && probe.status === 0) {
        return candidate;
      }
    }
    throw new Error(
      'Python 3 interpreter not found for formula history extraction. Set PYTHON or install python3.',
    );
  }
}

export function buildLibraryHistory(libraryDir, options = {}) {
  const absLibraryDir = resolve(libraryDir);
  const python = resolveHistoryPython(absLibraryDir, options.python);
  const args = [EXTRACTOR_SCRIPT, absLibraryDir];
  if (options.maxCommits !== undefined) {
    args.push(String(options.maxCommits));
  }
  const result = spawnSync(python, args, {
    cwd: absLibraryDir,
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

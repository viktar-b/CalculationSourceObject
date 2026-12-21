import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';

const DEFAULT_IGNORED_ENTRIES = new Set([
  '_cso_bindings',
  '__pycache__',
  'node_modules',
]);

const venvPythonRel =
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';

export function failUsage(message, asJson) {
  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  } else {
    process.stderr.write(`${message}\n`);
  }
  process.exit(2);
}

export function parseConcurrencyValue(raw, source, asJson) {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 64) {
    failUsage(`${source} must be an integer between 1 and 64`, asJson);
  }
  return parsed;
}

export function resolveConcurrency(concurrencyArg, asJson) {
  if (concurrencyArg !== undefined) return concurrencyArg;
  const envConcurrency = process.env.CSO_VERIFY_CONCURRENCY?.trim();
  if (envConcurrency) {
    return parseConcurrencyValue(
      envConcurrency,
      'CSO_VERIFY_CONCURRENCY',
      asJson,
    );
  }
  return Math.min(4, Math.max(1, availableParallelism()));
}

function resolveGitCommonCheckoutRoot(startDir) {
  const result = spawnSync('git', ['rev-parse', '--git-common-dir'], {
    cwd: startDir,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) return null;
  const raw = result.stdout.trim();
  if (!raw) return null;
  return dirname(resolve(startDir, raw));
}

export function resolvePython(libraryDir) {
  const configured = process.env.PYTHON?.trim();
  if (configured) {
    if (
      (configured.includes('/') || configured.includes('\\')) &&
      !existsSync(configured)
    ) {
      throw new Error(`Python interpreter not found: ${configured}`);
    }
    return configured;
  }
  const candidates = [
    join(libraryDir, '.venv', venvPythonRel),
    join(libraryDir, '..', '.venv', venvPythonRel),
  ];
  const commonCheckoutRoot = resolveGitCommonCheckoutRoot(libraryDir);
  if (commonCheckoutRoot) {
    const sharedCandidate = join(commonCheckoutRoot, '.venv', venvPythonRel);
    if (!candidates.includes(sharedCandidate)) {
      candidates.push(sharedCandidate);
    }
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Python interpreter not found (checked ${candidates.join(' and ')}). Set PYTHON or run workspace setup.`,
  );
}

export function toPosixRelPath(baseDir, filePath) {
  return relative(baseDir, filePath).split(sep).join('/');
}

function isDefaultIgnoredEntry(name) {
  return name.startsWith('.') || DEFAULT_IGNORED_ENTRIES.has(name);
}

export function walkDirectory(
  dir,
  onEntry,
  { shouldIgnore = isDefaultIgnoredEntry } = {},
) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (shouldIgnore(entry.name)) continue;
    const fullPath = join(dir, entry.name);
    onEntry(entry, fullPath);
    if (entry.isDirectory()) {
      walkDirectory(fullPath, onEntry, { shouldIgnore });
    }
  }
}

export function collectFiles(dir, predicate, options) {
  const out = [];
  walkDirectory(
    dir,
    (entry, fullPath) => {
      if (!entry.isDirectory() && predicate(entry.name, fullPath)) {
        out.push(fullPath);
      }
    },
    options,
  );
  return out.sort();
}

export function collectCalculationFiles(dir) {
  return collectFiles(dir, (name) => name.endsWith('.cso.py'));
}

export function collectTestCaseFiles(dir) {
  return collectFiles(dir, (name) => name.endsWith('.cases.json'), {
    shouldIgnore: (name) => name.startsWith('.'),
  });
}

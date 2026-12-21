import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const VENV_PYTHON_REL =
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';
const DEFAULT_PYTHON = process.platform === 'win32' ? 'python' : 'python3';

const gitCommonCheckoutCache = new Map<string, string | null>();

function resolveGitCommonCheckoutRoot(checkoutRoot: string): string | null {
  const normalizedRoot = resolve(checkoutRoot);
  if (gitCommonCheckoutCache.has(normalizedRoot)) {
    return gitCommonCheckoutCache.get(normalizedRoot) ?? null;
  }
  const result = spawnSync('git', ['rev-parse', '--git-common-dir'], {
    cwd: normalizedRoot,
    encoding: 'utf8',
  });
  if (result.error || result.status !== 0) {
    gitCommonCheckoutCache.set(normalizedRoot, null);
    return null;
  }
  const raw = result.stdout.trim();
  if (!raw) {
    gitCommonCheckoutCache.set(normalizedRoot, null);
    return null;
  }
  const commonCheckoutRoot = dirname(resolve(normalizedRoot, raw));
  gitCommonCheckoutCache.set(normalizedRoot, commonCheckoutRoot);
  return commonCheckoutRoot;
}

export function resolvePython(
  checkoutRoot: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const configured = env.PYTHON?.trim();
  if (configured) return configured;

  const localVenvPython = join(checkoutRoot, '.venv', VENV_PYTHON_REL);
  if (existsSync(localVenvPython)) return localVenvPython;

  const commonCheckoutRoot = resolveGitCommonCheckoutRoot(checkoutRoot);
  if (commonCheckoutRoot) {
    const sharedVenvPython = join(commonCheckoutRoot, '.venv', VENV_PYTHON_REL);
    if (existsSync(sharedVenvPython)) return sharedVenvPython;
  }

  return DEFAULT_PYTHON;
}

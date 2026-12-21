import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolvePython } from './resolve-python.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const result = spawnSync(
  resolvePython(repoRoot),
  [
    fileURLToPath(
      new URL('../packages/cso-python/tests/run.py', import.meta.url),
    ),
  ],
  { stdio: 'inherit' },
);

if (result.error) {
  process.stderr.write(`${result.error.message}\n`);
}
process.exitCode = result.status ?? 1;

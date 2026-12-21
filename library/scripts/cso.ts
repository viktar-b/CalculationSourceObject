import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePython } from './lib-runner-utils.mjs';

const project = fileURLToPath(new URL('..', import.meta.url));

let python: string;
try {
  python = resolvePython(project);
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
}

const require = createRequire(import.meta.url);
const cli = join(
  dirname(require.resolve('@cs-object/cli/package.json')),
  'dist/cli.js',
);
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: process.cwd(),
  env: { ...process.env, PYTHON: python },
  stdio: 'inherit',
});
if (result.error) {
  process.stderr.write(`${result.error.message}\n`);
  process.exit(1);
}
process.exit(result.status ?? 1);

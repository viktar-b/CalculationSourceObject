import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const python =
  process.env.PYTHON?.trim() ||
  join(
    project,
    '.venv',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
if (!existsSync(python)) {
  process.stderr.write(
    `Python interpreter not found at ${python}. Run npm run setup first.\n`,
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

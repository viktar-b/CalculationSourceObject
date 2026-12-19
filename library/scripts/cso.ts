import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('..', import.meta.url));
const venvPythonRel =
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';

function resolvePython(): string {
  const configured = process.env.PYTHON?.trim();
  if (configured) {
    if (
      (configured.includes('/') || configured.includes('\\')) &&
      !existsSync(configured)
    ) {
      throw new Error(
        `Configured PYTHON interpreter not found at ${configured}.`,
      );
    }
    return configured;
  }
  const candidates = [
    join(project, '.venv', venvPythonRel),
    join(project, '..', '.venv', venvPythonRel),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Python interpreter not found. Checked ${candidates.join(' and ')}. Set PYTHON or create the workspace .venv and run "npm run repo -- rebuild-wheel" from the repository root.`,
  );
}

let python: string;
try {
  python = resolvePython();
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

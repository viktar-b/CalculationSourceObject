import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
/** Build/test disposable copies with no workspace ancestors or example data. */
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { cleanupTempDir } from './temp-artifacts.ts';

const repository = fileURLToPath(new URL('..', import.meta.url));
const output = realpathSync(
  mkdtempSync(join(tmpdir(), 'cso-isolated-projects-')),
);
const archives = join(output, 'archives');
mkdirSync(archives);
const commands: {
  project: string;
  command: string;
  args: string[];
  status: number | null;
  log: string;
}[] = [];
const environment = { ...process.env, NEXT_TELEMETRY_DISABLED: '1' };
for (const key of ['NODE_PATH', 'PYTHONPATH', 'PYTHONHOME', 'VIRTUAL_ENV'])
  Reflect.deleteProperty(environment, key);
function run(project: string, cwd: string, command: string, args: string[]) {
  const result = spawnSync(command, args, {
    cwd,
    env: environment,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const log = join(output, `${commands.length + 1}-${project}.log`);
  writeFileSync(log, (result.stdout ?? '') + (result.stderr ?? ''));
  commands.push({ project, command, args, status: result.status, log });
  writeFileSync(
    join(output, 'progress.json'),
    JSON.stringify({ output, commands }, null, 2),
  );
  if (result.error || result.status !== 0)
    throw new Error(
      `${project}: ${command} ${args.join(' ')} failed; see ${log}\n${result.error ?? result.stderr}`,
    );
  return result.stdout;
}
const omit = new Set([
  'node_modules',
  'dist',
  '.next',
  '__pycache__',
  '.venv',
  '.ruff_cache',
  'build',
  'coverage',
  '_cso_bindings',
]);
function copyProject(relative: string, name: string) {
  const destination = join(output, name, 'project');
  cpSync(join(repository, relative), destination, {
    recursive: true,
    filter: (path) =>
      !path
        .split('/')
        .some(
          (part) =>
            omit.has(part) ||
            part.endsWith('.egg-info') ||
            part.endsWith('.tsbuildinfo'),
        ),
  });
  return destination;
}
process.stdout.write(`Isolation artifacts: ${output}\n`);
let passed = false;
try {
  const dependencies = new Map<string, string>();
  // The initializer embeds the declared Python sources when its npm archive is built.
  const pythonSource = copyProject('packages/cso-python', 'python-source');
  run('python-source', pythonSource, 'npm', [
    'pack',
    '--pack-destination',
    archives,
  ]);
  const pythonArchive = readdirSync(archives).find((name) =>
    name.startsWith('cs-object-python-source-'),
  );
  if (!pythonArchive) throw new Error('Missing Python source package');
  dependencies.set('@cs-object/python-source', join(archives, pythonArchive));
  for (const [name, relative] of [
    ['core', 'packages/cso-core'],
    ['react', 'packages/cso-react'],
    ['cli', 'packages/cso-cli'],
    ['demo', 'apps/demo'],
    ['library', 'library'],
    ['initializer', 'packages/create-cs-object'],
  ]) {
    const directory = copyProject(relative, name);
    const manifest = z
      .looseObject({
        name: z.string(),
        dependencies: z.record(z.string(), z.string()).optional(),
        devDependencies: z.record(z.string(), z.string()).optional(),
      })
      .parse(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')));
    for (const [dependency, archive] of dependencies) {
      if (manifest.dependencies?.[dependency])
        manifest.dependencies[dependency] = `file:${archive}`;
      if (manifest.devDependencies?.[dependency])
        manifest.devDependencies[dependency] = `file:${archive}`;
    }
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify(manifest, null, 2),
    );
    run(name, directory, 'npm', ['install', '--no-audit', '--no-fund']);
    run(name, directory, 'npm', ['run', 'build']);
    run(name, directory, 'npm', ['run', 'typecheck']);
    run(name, directory, 'npm', ['--ignore-scripts', 'test']);
    if (name !== 'demo' && name !== 'library') {
      const packed = run(name, directory, 'npm', [
        'pack',
        '--ignore-scripts',
        '--pack-destination',
        archives,
        '--json',
      ]);
      const [{ filename }] = z
        .array(z.object({ filename: z.string() }))
        .nonempty()
        .parse(JSON.parse(packed));
      dependencies.set(manifest.name, join(archives, filename));
    }
    process.stdout.write(
      `${name}: isolated build, typecheck and tests passed\n`,
    );
  }
  const directory = copyProject('packages/cso-python', 'python');
  const python = process.env.PYTHON ?? 'python3';
  const venv = join(output, 'python', 'environment');
  run('python', directory, python, ['-m', 'venv', venv]);
  const installedPython = join(
    venv,
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
  run('python', directory, installedPython, [
    '-m',
    'pip',
    'wheel',
    '--no-deps',
    '--wheel-dir',
    archives,
    '.',
  ]);
  const wheel = readdirSync(archives).find((name) => name.endsWith('.whl'));
  if (!wheel) throw new Error('Missing built Python wheel');
  run('python', directory, installedPython, [
    '-m',
    'pip',
    'install',
    '--no-index',
    '--no-deps',
    join(archives, wheel),
  ]);
  run('python', directory, installedPython, [
    '-m',
    'pip',
    'install',
    '-r',
    'tests/requirements.txt',
  ]);
  run('python', directory, installedPython, ['-I', 'tests/run.py']);
  const identity = realpathSync(
    run('python', directory, installedPython, [
      '-I',
      '-c',
      'import cso_python; print(cso_python.__file__)',
    ]).trim(),
  );
  if (!identity.startsWith(`${venv}${sep}`)) {
    throw new Error(`Unexpected Python import: ${identity}`);
  }
  const artifacts = readdirSync(archives).map((name) => ({
    path: join(archives, name),
    sha256: createHash('sha256')
      .update(readFileSync(join(archives, name)))
      .digest('hex'),
  }));
  writeFileSync(
    join(output, 'qualification.json'),
    JSON.stringify(
      {
        ok: true,
        output,
        commands,
        artifacts,
        python: installedPython,
        packages: Object.fromEntries(dependencies),
        isolation:
          'Each source copy contains only project-owned files; dependencies are installed from package manifests, with declared local packages resolved to the archives built here.',
      },
      null,
      2,
    ),
  );
  process.stdout.write(
    `All seven isolated projects passed: ${join(output, 'qualification.json')}\n`,
  );
  passed = true;
} finally {
  cleanupTempDir(output, { passed, label: 'isolation artifacts' });
}

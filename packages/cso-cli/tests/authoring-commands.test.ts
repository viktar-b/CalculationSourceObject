import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const dirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cso-cli-authoring-'));
  dirs.push(dir);
  return dir;
}

function runCli(args: string[], env: NodeJS.ProcessEnv = process.env) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env,
  });
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('authoring, calc, lint, and render-pages CLI commands', () => {
  test('--help exits 0 without invoking Python', () => {
    const env = { ...process.env, PYTHON: '/nonexistent/python' };
    for (const args of [
      ['--help'],
      ['authoring', '--help'],
      ['calc', '--help'],
      ['calc', 'check', '--help'],
      ['lint', '--help'],
      ['render-pages', '--help'],
    ]) {
      const res = runCli(args, env);
      expect(res.status, args.join(' ')).toBe(0);
      expect(res.stdout.length, args.join(' ')).toBeGreaterThan(20);
    }
  });

  test('calc new scaffolds a clean calculation, optional SVG, and reports.json registration', () => {
    const dir = makeTempDir();
    const target = join(dir, 'calcs', 'beam_check.cso.py');
    const reports = join(dir, 'reports.json');

    const created = runCli([
      'calc',
      'new',
      target,
      '--id',
      'beam-check',
      '--title',
      'Beam check',
      '--with-svg',
      '--register',
      reports,
      '--json',
    ]);
    expect(created.status, created.stderr).toBe(0);
    const payload = JSON.parse(created.stdout) as {
      ok: boolean;
      id: string;
      registered: boolean;
      created: string[];
    };
    expect(payload.ok).toBe(true);
    expect(payload.id).toBe('beam-check');
    expect(payload.registered).toBe(true);
    expect(existsSync(target)).toBe(true);
    expect(existsSync(join(dir, 'calcs', 'diagram.svg'))).toBe(true);

    const source = readFileSync(target, 'utf8');
    expect(source).toContain('bounds(gt=0)');
    expect(source).not.toContain('text(');

    const manifest = JSON.parse(readFileSync(reports, 'utf8')) as {
      id: string;
      source: string;
      function: string;
    }[];
    expect(manifest).toEqual([
      {
        id: 'beam-check',
        title: 'Beam check',
        source: 'calcs/beam_check.cso.py',
        function: 'calculate',
      },
    ]);

    const duplicate = runCli(['calc', 'new', target, '--json']);
    expect(duplicate.status).toBe(1);
    expect(JSON.parse(duplicate.stdout).diagnostics[0].code).toBe('FILE_EXISTS');
  });

  test('invalid arguments exit 2 across new commands', () => {
    const dir = makeTempDir();
    for (const args of [
      ['calc', 'unknown'],
      ['calc', 'new'],
      ['calc', 'new', join(dir, 'plain.py')],
      ['calc', 'new', join(dir, 'bad-name.cso.py')],
      ['calc', 'callers'],
      ['calc', 'check'],
      ['calc', 'check', '--all', '--affected', 'HEAD'],
      ['lint', '--unknown'],
      ['render-pages'],
      ['render-pages', join(dir, 'a.pdf')],
      ['render-pages', join(dir, 'a.pdf'), '--out-dir', dir, '--dpi', '10'],
      ['render-pages', join(dir, 'a.pdf'), '--out-dir', dir, '--prefix', 'a/b'],
    ]) {
      const res = runCli(args);
      expect(res.status, args.join(' ')).toBe(2);
    }
  });

  test('render-pages reports missing PDF as exit 1 JSON', () => {
    const dir = makeTempDir();
    const res = runCli([
      'render-pages',
      join(dir, 'missing.pdf'),
      '--out-dir',
      join(dir, 'pages'),
      '--json',
    ]);
    expect(res.status).toBe(1);
    expect(JSON.parse(res.stdout).diagnostics[0].code).toBe('MISSING_PDF');
  });
});

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { runWithConcurrency } from '../src/calc.ts';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const pythonExecutable = process.env.PYTHON?.trim() || 'python3';
const hasCsoPython =
  spawnSync(pythonExecutable, ['-I', '-m', 'cso_python', '--help'], {
    stdio: 'ignore',
  }).status === 0;
const dirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cso-cli-authoring-'));
  dirs.push(dir);
  return dir;
}

function runCli(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  cwd?: string,
) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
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
      if (args[0] === 'lint') {
        expect(res.stdout).toContain('--all');
      }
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
    expect(JSON.parse(duplicate.stdout).diagnostics[0].code).toBe(
      'FILE_EXISTS',
    );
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
      ['calc', 'check', '--all', '--concurrency'],
      ['calc', 'check', '--all', '--concurrency', '0'],
      ['calc', 'check', '--all', '--concurrency', 'abc'],
      ['lint', '--unknown'],
      ['lint', '--all', join(dir, 'a.cso.py')],
      ['lint', join(dir, 'a.cso.py'), '--all'],
      ['lint', '--all', '--project-root'],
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

  test.skipIf(process.platform === 'win32')(
    'lint --all forwards target directory and --project-root to cso_python lint',
    () => {
      const dir = makeTempDir();
      const record = join(dir, 'argv.json');
      const stubPython = join(dir, 'stub-python');
      writeFileSync(
        stubPython,
        `#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2)));
process.stdout.write(JSON.stringify({
  ok: true,
  root: process.cwd(),
  checkedFiles: 1,
  counts: { error: 0, warning: 0, info: 0 },
  findings: [],
}));
`,
        { mode: 0o755 },
      );
      const env = { ...process.env, PYTHON: stubPython };

      const allDefault = runCli(['lint', '--all', '--json'], env, dir);
      expect(allDefault.status, allDefault.stderr).toBe(0);
      expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual([
        '-I',
        '-X',
        'utf8',
        '-m',
        'cso_python',
        'lint',
        '.',
      ]);

      const projectDir = join(dir, 'subproject');
      const scopedWithRoot = runCli(
        ['lint', '--project-root', projectDir, '--json'],
        env,
        tmpdir(),
      );
      expect(scopedWithRoot.status, scopedWithRoot.stderr).toBe(0);
      expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual([
        '-I',
        '-X',
        'utf8',
        '-m',
        'cso_python',
        'lint',
        '.',
        '--project-root',
        projectDir,
      ]);

      const allWithRoot = runCli(
        ['lint', '--all', '--project-root', projectDir, '--strict', '--json'],
        env,
        tmpdir(),
      );
      expect(allWithRoot.status, allWithRoot.stderr).toBe(0);
      expect(JSON.parse(readFileSync(record, 'utf8'))).toEqual([
        '-I',
        '-X',
        'utf8',
        '-m',
        'cso_python',
        'lint',
        projectDir,
        '--project-root',
        projectDir,
        '--strict',
      ]);
    },
  );

  test.skipIf(!hasCsoPython)(
    'lint --all checks all calculations in cwd or --project-root and reports findings',
    () => {
      const dir = makeTempDir();
      const env = { ...process.env, PYTHON: pythonExecutable };
      const first = join(dir, 'calculations', 'one.cso.py');
      const second = join(dir, 'calculations', 'nested', 'two.cso.py');
      expect(runCli(['calc', 'new', first, '--json'], env).status).toBe(0);
      expect(runCli(['calc', 'new', second, '--json'], env).status).toBe(0);

      const cleanText = runCli(['lint', '--all'], env, dir);
      expect(cleanText.status, cleanText.stderr).toBe(0);
      expect(cleanText.stdout).toContain(
        'Checked 2 file(s): 0 error(s), 0 warning(s), 0 info.',
      );

      const cleanJson = runCli(['lint', '--all', '--json'], env, dir);
      expect(cleanJson.status, cleanJson.stderr).toBe(0);
      expect(JSON.parse(cleanJson.stdout)).toMatchObject({
        ok: true,
        checkedFiles: 2,
        counts: { error: 0, warning: 0, info: 0 },
      });

      const fromElsewhere = runCli(
        ['lint', '--all', '--project-root', dir, '--json'],
        env,
        tmpdir(),
      );
      expect(fromElsewhere.status, fromElsewhere.stderr).toBe(0);
      expect(JSON.parse(fromElsewhere.stdout)).toMatchObject({
        ok: true,
        checkedFiles: 2,
        counts: { error: 0, warning: 0, info: 0 },
      });

      const warningCalc = join(dir, 'calculations', 'warn_case.cso.py');
      writeFileSync(
        warningCalc,
        [
          'from typing import Annotated',
          'from cso_python import CalculationResults, calculation, section, symbol',
          '',
          '@calculation(id="warn-case", title="Warn case")',
          '@section(title="Warn", root=True)',
          'def calculate(',
          '    x: Annotated[float, symbol(glyph="x_{w}", description="Input", unit="m")] = 2.0,',
          ') -> CalculationResults:',
          '    assert x > 0',
          '    y: Annotated[float, symbol(glyph="y_{w}", description="Output", unit="m")] = x * 2',
          '    return {"y": y}',
          '',
        ].join('\n'),
        'utf8',
      );

      const nonStrict = runCli(['lint', '--all', '--json'], env, dir);
      expect(nonStrict.status, nonStrict.stderr).toBe(0);
      expect(JSON.parse(nonStrict.stdout)).toMatchObject({
        ok: true,
        checkedFiles: 3,
        counts: { error: 0, warning: 1, info: 0 },
      });

      const strictRun = runCli(
        ['lint', '--all', '--strict', '--json'],
        env,
        dir,
      );
      expect(strictRun.status).toBe(1);
      expect(JSON.parse(strictRun.stdout)).toMatchObject({
        ok: false,
        checkedFiles: 3,
        counts: { error: 0, warning: 1, info: 0 },
      });

      writeFileSync(warningCalc, 'def broken(:\n', 'utf8');
      const errored = runCli(['lint', '--all', '--json'], env, dir);
      expect(errored.status).toBe(1);
      const errorPayload = JSON.parse(errored.stdout) as {
        ok: boolean;
        counts: { error: number };
        findings: { code: string }[];
      };
      expect(errorPayload.ok).toBe(false);
      expect(errorPayload.counts.error).toBe(1);
      expect(errorPayload.findings[0]?.code).toBe('SOURCE_PARSE_ERROR');
    },
  );

  test('calc check --manifest --layout --json emits structured HTML_RENDERING_FAILED JSON when Chromium cannot launch', () => {
    const dir = makeTempDir();
    const emptyBrowsers = join(dir, 'no-browsers');
    const calcPath = join(dir, 'sample.cso.py');
    const manifestPath = join(dir, 'reports.json');
    expect(
      runCli([
        'calc',
        'new',
        calcPath,
        '--id',
        'sample-calc',
        '--register',
        manifestPath,
        '--json',
      ]).status,
    ).toBe(0);

    const res = runCli(
      ['calc', 'check', '--manifest', manifestPath, '--layout', '--json'],
      {
        ...process.env,
        PLAYWRIGHT_BROWSERS_PATH: emptyBrowsers,
      },
    );
    expect(res.status).toBe(1);
    expect(res.stderr).toBe('');
    const payload = JSON.parse(res.stdout) as {
      ok: boolean;
      checked: number;
      results: {
        id: string;
        ok: boolean;
        diagnostics: { code: string; stage: string; message: string }[];
      }[];
    };
    expect(payload.ok).toBe(false);
    expect(payload.checked).toBe(1);
    expect(payload.results).toHaveLength(1);
    expect(payload.results[0]?.id).toBe('sample-calc');
    expect(payload.results[0]?.ok).toBe(false);
    expect(payload.results[0]?.diagnostics[0]?.code).toBe(
      'HTML_RENDERING_FAILED',
    );
    expect(payload.results[0]?.diagnostics[0]?.stage).toBe('rendering');
    expect(payload.results[0]?.diagnostics[0]?.message.length).toBeGreaterThan(
      0,
    );
  });

  test('runWithConcurrency waits for in-flight sibling workers to settle before rethrowing and stops pulling new items', async () => {
    const started: number[] = [];
    const finished: number[] = [];
    let releaseSibling!: () => void;
    const siblingGate = new Promise<void>((resolve) => {
      releaseSibling = resolve;
    });

    const runPromise = runWithConcurrency([0, 1, 2, 3], 2, async (item) => {
      started.push(item);
      if (item === 0) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        throw new Error('worker-0 boom');
      }
      if (item === 1) {
        await siblingGate;
        finished.push(item);
        return item;
      }
      finished.push(item);
      return item;
    });

    let settledEarly = false;
    const observed = runPromise.catch((error) => {
      settledEarly = true;
      return error;
    });

    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(started).toEqual([0, 1]);
    expect(settledEarly).toBe(false);

    releaseSibling();
    const caught = await observed;
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe('worker-0 boom');
    expect(finished).toEqual([1]);
    expect(started).toEqual([0, 1]);
  });
});

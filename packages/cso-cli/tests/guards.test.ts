import { spawnSync } from 'node:child_process';
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'vitest';
import { UsageError } from '../src/arguments.ts';
import { protectInput } from '../src/atomic-file.ts';
import { runPythonProcess } from '../src/python-process.ts';
import { parseVerifiedArgs } from '../src/verified-arguments.ts';

const cli = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'cso-guards-'));
  roots.push(dir);
  const source = join(dir, 'calc.cso.py');
  const reference = join(dir, 'ref.json');
  writeFileSync(source, '# sentinel source\n');
  writeFileSync(reference, '{"sentinel":true}\n');
  return { dir, source, reference };
}

test('parseVerifiedArgs rejects outputs matching source, reference, symlinks, or evidence dir', () => {
  const { dir, source, reference } = makeWorkspace();
  const symlink = join(dir, 'alias.html');
  symlinkSync(source, symlink);
  const hardlink = join(dir, 'hard.html');
  linkSync(source, hardlink);
  expect(() => protectInput(source, hardlink)).toThrow(/must be different/);

  for (const command of ['html', 'pdf'] as const) {
    for (const out of [source, reference, symlink, hardlink]) {
      expect(() =>
        parseVerifiedArgs(command, [
          source,
          '--function',
          'calc',
          '--reference',
          reference,
          '--out',
          out,
        ]),
      ).toThrow(UsageError);
    }
    const evidenceOut = join(dir, 'calc');
    const nestedDir = join(dir, 'calc.evidence');
    mkdirSync(nestedDir, { recursive: true });
    const nestedSource = join(nestedDir, 'inner.cso.py');
    writeFileSync(nestedSource, '# nested\n');
    expect(() =>
      parseVerifiedArgs(command, [
        nestedSource,
        '--function',
        'calc',
        '--out',
        evidenceOut,
      ]),
    ).toThrow(UsageError);
    expect(() =>
      parseVerifiedArgs(command, [
        nestedSource,
        '--function',
        'calc',
        '--out',
        evidenceOut,
        '--no-evidence',
      ]),
    ).not.toThrow();
  }
});

test('dev-export and dev-render refuse to overwrite --source', () => {
  const { source } = makeWorkspace();
  for (const command of ['dev-export', 'dev-render'] as const) {
    const result = spawnSync(
      process.execPath,
      [cli, command, '--source', source, '--function', 'calc', '--out', source],
      { encoding: 'utf8', cwd: resolve('.') },
    );
    expect(result.status).toBe(2);
    expect(readFileSync(source, 'utf8')).toBe('# sentinel source\n');
  }
});

test('runPythonProcess and cso bindings handle empty and invalid PYTHON values without throwing', () => {
  const { dir } = makeWorkspace();
  const previous = process.env.PYTHON;
  try {
    process.env.PYTHON = 'a\0b';
    const invalid = runPythonProcess({
      command: 'bindings',
      args: [dir],
      maxBuffer: 1024 * 1024,
    });
    expect(invalid.error).toBeInstanceOf(Error);

    for (const value of ['', '   ']) {
      process.env.PYTHON = value;
      const empty = runPythonProcess({
        command: 'bindings',
        args: [dir],
        maxBuffer: 1024 * 1024,
      });
      expect(empty.error === undefined || empty.error instanceof Error).toBe(
        true,
      );
      if (empty.error) {
        expect(empty.error.message).not.toMatch(/ERR_INVALID_ARG_VALUE/);
      }
    }
  } finally {
    if (previous === undefined) delete process.env.PYTHON;
    else process.env.PYTHON = previous;
  }

  for (const value of ['', '   ']) {
    const result = spawnSync(process.execPath, [cli, 'bindings', dir], {
      encoding: 'utf8',
      env: { ...process.env, PATH: '', PYTHON: value },
    });
    expect(result.status).toBe(1);
    const parsed = JSON.parse(result.stdout) as {
      ok: boolean;
      diagnostics: { code: string }[];
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.diagnostics[0]?.code).toBe('PYTHON_PROCESS_FAILED');
  }
});

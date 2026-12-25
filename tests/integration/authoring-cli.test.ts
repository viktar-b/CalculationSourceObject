import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test } from 'vitest';
import { resolveAffectedLibrarySeeds } from '../../scripts/repo-cli.ts';
import { resolvePython } from '../../scripts/resolve-python.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(root, 'packages/cso-cli/dist/cli.js');
const repoCli = join(root, 'scripts/repo-cli.ts');
const tsxBin = join(
  root,
  'node_modules/.bin',
  process.platform === 'win32' ? 'tsx.cmd' : 'tsx',
);
const python = resolvePython(root);
const dirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cso-authoring-cli-int-'));
  dirs.push(dir);
  return dir;
}

function runCso(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    env: { ...process.env, PYTHON: python },
    maxBuffer: 32 * 1024 * 1024,
  });
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('authoring CLI integration with installed cs-object', () => {
  test('authoring lists topics and exports the full tree', () => {
    const dir = makeTempDir();
    const listed = runCso(['authoring', '--list', '--json']);
    expect(listed.status, listed.stderr).toBe(0);
    const listPayload = JSON.parse(listed.stdout) as {
      ok: boolean;
      topics: { topic: string }[];
    };
    expect(listPayload.ok).toBe(true);
    expect(listPayload.topics.some((t) => t.topic === 'core')).toBe(true);
    expect(
      listPayload.topics.some((t) => t.topic === 'skills/author-calc'),
    ).toBe(true);
    expect(
      listPayload.topics.some((t) => t.topic === 'skills/review-calc'),
    ).toBe(true);

    const outDir = join(dir, 'docs');
    const exported = runCso(['authoring', '--out-dir', outDir, '--json']);
    expect(exported.status, exported.stderr).toBe(0);
    expect(existsSync(join(outDir, 'authoring-contract.md'))).toBe(true);
    expect(
      existsSync(join(outDir, 'authoring/references/tables-and-checks.md')),
    ).toBe(true);
    expect(existsSync(join(outDir, 'authoring/examples/minimal.cso.py'))).toBe(
      true,
    );
    expect(
      existsSync(join(outDir, '.agents/skills/author-calc/SKILL.md')),
    ).toBe(true);
    expect(
      existsSync(join(outDir, '.agents/skills/review-calc/SKILL.md')),
    ).toBe(true);

    const listedCalcs = runCso(['calc', 'list', outDir, '--json']);
    expect(listedCalcs.status, listedCalcs.stderr).toBe(0);
    expect(JSON.parse(listedCalcs.stdout).calculations).toEqual([]);

    const checked = runCso([
      'authoring',
      '--out-dir',
      outDir,
      '--check',
      '--json',
    ]);
    expect(checked.status, checked.stderr).toBe(0);
    expect(JSON.parse(checked.stdout).ok).toBe(true);

    writeFileSync(
      join(outDir, '.agents/skills/author-calc/SKILL.md'),
      'modified\n',
      'utf8',
    );
    const drifted = runCso([
      'authoring',
      '--out-dir',
      outDir,
      '--check',
      '--json',
    ]);
    expect(drifted.status).toBe(1);
    expect(JSON.parse(drifted.stdout).stale).toEqual([
      '.agents/skills/author-calc/SKILL.md',
    ]);
  });

  test('calc new -> list -> callers -> check --bindings --lint --strict passes and catches broken files', () => {
    const dir = makeTempDir();
    const base = join(dir, 'base.cso.py');
    const created = runCso(['calc', 'new', base, '--with-svg', '--json']);
    expect(created.status, created.stderr).toBe(0);

    const caller = join(dir, 'caller.cso.py');
    writeFileSync(
      caller,
      [
        'from typing import Annotated',
        'from _cso_bindings.base import calculate as run_base',
        'from cso_python import CalculationResults, bounds, calculation, section, symbol',
        '',
        '@calculation(id="caller", title="Caller")',
        '@section(id="caller", title="Caller", root=True)',
        'def calculate(',
        '    input_value: Annotated[float, symbol(glyph="x_{top}", description="Top input", unit="mm"), bounds(gt=0)] = 50.0,',
        ') -> CalculationResults:',
        '    sub = run_base(input_value=input_value)',
        '    doubled: Annotated[float, symbol(glyph="y_{top}", description="Doubled", unit="mm")] = sub["result_value"] * 2',
        '    return {"doubled": doubled}',
        '',
      ].join('\n'),
      'utf8',
    );

    const callers = runCso([
      'calc',
      'callers',
      base,
      '--project-root',
      dir,
      '--json',
    ]);
    expect(callers.status, callers.stderr).toBe(0);
    expect(JSON.parse(callers.stdout).callers).toEqual([
      { path: 'caller.cso.py', imports: ['calculate'] },
    ]);

    const checked = runCso([
      'calc',
      'check',
      '--all',
      '--project-root',
      dir,
      '--bindings',
      '--lint',
      '--strict',
      '--json',
    ]);
    expect(checked.status, checked.stdout + checked.stderr).toBe(0);
    const checkPayload = JSON.parse(checked.stdout) as {
      ok: boolean;
      checked: number;
    };
    expect(checkPayload.ok).toBe(true);
    expect(checkPayload.checked).toBe(2);

    const broken = join(dir, 'broken.cso.py');
    writeFileSync(broken, 'def bad(:\n', 'utf8');
    const brokenCheck = runCso([
      'calc',
      'check',
      broken,
      '--project-root',
      dir,
      '--json',
    ]);
    expect(brokenCheck.status).toBe(1);
    const brokenPayload = JSON.parse(brokenCheck.stdout) as {
      ok: boolean;
      results: { ok: boolean; diagnostics: { code: string }[] }[];
    };
    expect(brokenPayload.ok).toBe(false);
    expect(brokenPayload.results[0]?.diagnostics[0]?.code).toBe(
      'DISCOVERY_ERROR',
    );

    const lintBroken = runCso(['lint', broken, '--strict', '--json']);
    expect(lintBroken.status).toBe(1);
    expect(JSON.parse(lintBroken.stdout).ok).toBe(false);
  });

  test('repo-cli lists core and clause library calculations and resolves callers', () => {
    const listed = spawnSync(
      tsxBin,
      [repoCli, 'lib', 'list', '--scope', 'core', '--json'],
      { encoding: 'utf8', env: { ...process.env, PYTHON: python } },
    );
    expect(listed.status, listed.stderr).toBe(0);
    const payload = JSON.parse(listed.stdout) as {
      ok: boolean;
      count: number;
      calculations: { path: string }[];
    };
    expect(payload.ok).toBe(true);
    expect(payload.count).toBeGreaterThanOrEqual(20);
    expect(
      payload.calculations.every((item) => item.path.startsWith('core/')),
    ).toBe(true);

    const callers = spawnSync(
      tsxBin,
      [repoCli, 'lib', 'callers', 'en1993-yield-strength', '--json'],
      { encoding: 'utf8', env: { ...process.env, PYTHON: python } },
    );
    expect(callers.status, callers.stderr).toBe(0);
    const callersPayload = JSON.parse(callers.stdout) as {
      ok: boolean;
      callers: unknown[];
    };
    expect(callersPayload.ok).toBe(true);
    expect(callersPayload.callers.length).toBeGreaterThan(0);
  });

  test('repo-cli accepts bare PYTHON command names on PATH and guards multi-target lint failures', () => {
    const barePython = basename(python);
    const pythonDir = dirname(python);
    const pathWithVenv = `${pythonDir}${delimiter}${process.env.PATH ?? ''}`;
    const listed = spawnSync(
      tsxBin,
      [
        repoCli,
        'lib',
        'list',
        '--scope',
        'standards/en1993/gen1/cen/clauses',
        '--json',
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, PYTHON: barePython, PATH: pathWithVenv },
      },
    );
    expect(listed.status, listed.stderr).toBe(0);
    const listedPayload = JSON.parse(listed.stdout) as {
      ok: boolean;
      count: number;
    };
    expect(listedPayload.ok).toBe(true);
    expect(listedPayload.count).toBeGreaterThan(0);

    const failedLint = spawnSync(
      tsxBin,
      [
        repoCli,
        'lib',
        'lint',
        'en1993-yield-strength',
        'square-section-properties',
        '--json',
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, PYTHON: 'cso-nonexistent-python-cmd' },
      },
    );
    expect(failedLint.status).toBe(1);
    const lintPayload = JSON.parse(failedLint.stdout) as {
      ok: boolean;
      counts: { error: number };
      findings: { code: string; severity: string }[];
    };
    expect(lintPayload.ok).toBe(false);
    expect(lintPayload.counts.error).toBe(2);
    expect(lintPayload.findings).toHaveLength(2);
    expect(
      lintPayload.findings.every((item) => item.severity === 'error'),
    ).toBe(true);
  });

  test('resolveAffectedLibrarySeeds tracks cross-directory .py helpers, transitive helpers, and relative figure() SVGs', () => {
    const libraryCalcsDir = join(root, 'library/calculations');

    // 1. Editing ndp_types.py seeds all 59 importing CEN .cso.py modules across directories
    const ndpSeeds = resolveAffectedLibrarySeeds(
      ['standards/en1993/gen1/cen/clauses/ndp_types.py'],
      libraryCalcsDir,
    );
    expect(ndpSeeds.length).toBeGreaterThanOrEqual(59);
    expect(ndpSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_check.cso.py',
    );
    expect(ndpSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/welded_i/beam_column_check.cso.py',
    );
    expect(ndpSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
    );

    // 2. Editing cen/assemblies/hot_rolled_i/inputs.py seeds BOTH CEN and UK hot_rolled_i assemblies
    const inputsSeeds = resolveAffectedLibrarySeeds(
      ['standards/en1993/gen1/cen/assemblies/hot_rolled_i/inputs.py'],
      libraryCalcsDir,
    );
    expect(inputsSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_check.cso.py',
    );
    expect(inputsSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
    );
    expect(inputsSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_check.cso.py',
    );
    expect(inputsSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_column_check.cso.py',
    );
    expect(inputsSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
    );
    expect(inputsSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/interaction.cso.py',
    );

    // 3. Editing cen/assemblies/hot_rolled_i/diagram.svg seeds BOTH CEN and UK hot_rolled_i assemblies
    const svgSeeds = resolveAffectedLibrarySeeds(
      ['standards/en1993/gen1/cen/assemblies/hot_rolled_i/diagram.svg'],
      libraryCalcsDir,
    );
    expect(svgSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_check.cso.py',
    );
    expect(svgSeeds).toContain(
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/properties.cso.py',
    );
    expect(svgSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_check.cso.py',
    );
    expect(svgSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_column_check.cso.py',
    );
    expect(svgSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
    );
    expect(svgSeeds).toContain(
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/interaction.cso.py',
    );

    // 4. Transitive helper -> helper -> .cso.py imports (relative + absolute) in a synthetic tree
    const dir = makeTempDir();
    mkdirSync(join(dir, 'standards/en1993/gen1/cen/clauses'), {
      recursive: true,
    });
    mkdirSync(join(dir, 'standards/en1993/gen1/uk/clauses'), {
      recursive: true,
    });
    mkdirSync(join(dir, 'standards/en1993/gen1/uk/assemblies/beam'), {
      recursive: true,
    });
    writeFileSync(
      join(dir, 'standards/en1993/gen1/cen/clauses/base_types.py'),
      'X = 1\n',
      'utf8',
    );
    writeFileSync(
      join(dir, 'standards/en1993/gen1/uk/clauses/mid_helper.py'),
      'from standards.en1993.gen1.cen.clauses.base_types import X\n',
      'utf8',
    );
    writeFileSync(
      join(dir, 'standards/en1993/gen1/uk/assemblies/beam/check.cso.py'),
      'from ...clauses.mid_helper import X\n',
      'utf8',
    );
    expect(
      resolveAffectedLibrarySeeds(
        ['standards/en1993/gen1/cen/clauses/base_types.py'],
        dir,
      ),
    ).toEqual(['standards/en1993/gen1/uk/assemblies/beam/check.cso.py']);
  });
});

import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';
import {
  cleanupTempDir,
  shouldKeepTempArtifacts,
} from '../../scripts/temp-artifacts.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(root, 'packages/cso-cli/dist/cli.js');
const architectureContractScript = join(
  root,
  'library/scripts/architecture-contract.mjs',
);
const testLibraryScript = join(root, 'library/scripts/test-library.mjs');
const verifyLibraryScript = join(root, 'library/scripts/verify-library.mjs');
const repoCli = join(root, 'scripts/repo-cli.ts');
const tsxCli = join(root, 'node_modules/tsx/dist/cli.mjs');
const python = resolvePython(root);
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runNode(args: string[]) {
  return spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PYTHON: python },
    maxBuffer: 32 * 1024 * 1024,
  });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('parallel library verification and multi-branch test runner', () => {
  test('cso calc check --manifest --layout --concurrency runs in parallel with deterministic manifest order', () => {
    const dir = makeTempDir('cso-parallel-check-');
    const manifestPath = join(dir, 'reports.json');
    const calcFiles = ['first', 'second', 'third'];
    const entries = calcFiles.map((name, idx) => {
      const filePath = join(dir, `${name}.cso.py`);
      writeFileSync(
        filePath,
        [
          'from typing import Annotated',
          'from cso_python import CalculationResults, bounds, calculation, section, symbol',
          '',
          `@calculation(id=${JSON.stringify(name)}, title=${JSON.stringify(`Calc ${name}`)})`,
          `@section(id=${JSON.stringify(name)}, title=${JSON.stringify(`Calc ${name}`)}, root=True)`,
          'def calculate(',
          `    x: Annotated[float, symbol(glyph="x_{in}", description="Input", unit="mm"), bounds(gt=0)] = ${(idx + 1) * 10}.0,`,
          ') -> CalculationResults:',
          '    y: Annotated[float, symbol(glyph="y_{out}", description="Scaled", unit="mm")] = x * 2.0',
          '    return {"y": y}',
          '',
        ].join('\n'),
        'utf8',
      );
      return {
        id: name,
        title: `Calc ${name}`,
        source: `${name}.cso.py`,
        function: 'calculate',
      };
    });
    writeFileSync(
      manifestPath,
      `${JSON.stringify(entries, null, 2)}\n`,
      'utf8',
    );

    const res = runNode([
      cli,
      'calc',
      'check',
      '--manifest',
      manifestPath,
      '--layout',
      '--concurrency',
      '2',
      '--json',
    ]);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const payload = JSON.parse(res.stdout) as {
      ok: boolean;
      checked: number;
      results: { id: string; ok: boolean }[];
    };
    expect(payload.ok).toBe(true);
    expect(payload.checked).toBe(3);
    expect(payload.results.map((item) => item.id)).toEqual(calcFiles);
    expect(payload.results.every((item) => item.ok)).toBe(true);
  }, 60_000);

  test('test-library passes declarative branch, rejection, and invariant suites', () => {
    const res = runNode([
      testLibraryScript,
      '--suite',
      'sections-symmetry-and-bounds',
      '--concurrency',
      '2',
      '--json',
    ]);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    const payload = JSON.parse(res.stdout) as {
      ok: boolean;
      suites: number;
      cases: { total: number; passed: number; failed: number };
      rejections: { total: number; passed: number; failed: number };
      invariants: { total: number; passed: number; failed: number };
    };
    expect(payload.ok).toBe(true);
    expect(payload.suites).toBe(1);
    expect(payload.cases.total).toBeGreaterThan(0);
    expect(payload.cases.failed).toBe(0);
    expect(payload.rejections.total).toBeGreaterThan(0);
    expect(payload.rejections.failed).toBe(0);
    expect(payload.invariants.total).toBeGreaterThan(0);
    expect(payload.invariants.failed).toBe(0);
  }, 30_000);

  test('test-library rejects suites that hardcode expected numeric outputs or degenerate point ranges', () => {
    const dir = makeTempDir('cso-policy-guard-');
    writeFileSync(
      join(dir, 'hardcoded.cases.json'),
      JSON.stringify({
        schemaVersion: '1',
        suite: 'bad-hardcoded',
        description: 'Disallowed hardcoded expected output',
        cases: [
          {
            id: 'c1',
            target: 'en1993-yield-strength',
            branch: 'S355',
            inputs: { thickness: 16.0 },
            expected: { yield_strength: 355.0 },
          },
        ],
      }),
      'utf8',
    );
    const hardcodedRes = runNode([
      testLibraryScript,
      '--cases-dir',
      dir,
      '--json',
    ]);
    expect(hardcodedRes.status).toBe(1);
    expect(JSON.parse(hardcodedRes.stdout).ok).toBe(false);

    const dir2 = makeTempDir('cso-point-range-');
    writeFileSync(
      join(dir2, 'point-range.cases.json'),
      JSON.stringify({
        schemaVersion: '1',
        suite: 'bad-point-range',
        description: 'Disallowed degenerate point range',
        cases: [
          {
            id: 'c1',
            target: 'en1993-yield-strength',
            branch: 'S355',
            inputs: { thickness: 16.0 },
            checks: [
              { kind: 'range', output: 'yield_strength', ge: 355.0, le: 355.0 },
            ],
          },
        ],
      }),
      'utf8',
    );
    const pointRangeRes = runNode([
      testLibraryScript,
      '--cases-dir',
      dir2,
      '--json',
    ]);
    expect(pointRangeRes.status).toBe(1);
    expect(JSON.parse(pointRangeRes.stdout).error).toContain(
      'non-degenerate interval',
    );

    const conflictingRanges: {
      name: string;
      check: Record<string, unknown>;
      expectedError: string;
    }[] = [
      {
        name: 'bypass-gt-ge-le',
        check: {
          kind: 'range',
          output: 'yield_strength',
          gt: 354.0,
          ge: 355.0,
          le: 355.0,
        },
        expectedError: 'cannot specify both gt and ge',
      },
      {
        name: 'inverted-gt-ge-lt',
        check: {
          kind: 'range',
          output: 'yield_strength',
          gt: 100.0,
          ge: 200.0,
          lt: 150.0,
        },
        expectedError: 'non-degenerate interval',
      },
      {
        name: 'conflicting-lt-le',
        check: {
          kind: 'range',
          output: 'yield_strength',
          ge: 0.0,
          lt: 10.0,
          le: 5.0,
        },
        expectedError: 'cannot specify both lt and le',
      },
    ];
    for (const variant of conflictingRanges) {
      const variantDir = makeTempDir(`cso-range-${variant.name}-`);
      writeFileSync(
        join(variantDir, `${variant.name}.cases.json`),
        JSON.stringify({
          schemaVersion: '1',
          suite: variant.name,
          description: 'Disallowed conflicting/bypass range bounds',
          cases: [
            {
              id: 'c1',
              target: 'en1993-yield-strength',
              branch: 'S355',
              inputs: { thickness: 16.0 },
              checks: [variant.check],
            },
          ],
        }),
        'utf8',
      );
      const res = runNode([
        testLibraryScript,
        '--cases-dir',
        variantDir,
        '--json',
      ]);
      expect(res.status, variant.name).toBe(1);
      expect(JSON.parse(res.stdout).error, variant.name).toContain(
        variant.expectedError,
      );
    }
  });

  test('test-library exits non-zero when a guard rejection or physics invariant fails', () => {
    const dir = makeTempDir('cso-failing-suite-');
    writeFileSync(
      join(dir, 'failing.cases.json'),
      JSON.stringify({
        schemaVersion: '1',
        suite: 'failing-suite',
        description:
          'Intentional failures for rejection and monotonicity checks',
        cases: [
          {
            id: 'pr-low',
            target: 'en1993-perry-robertson-buckling',
            branch: 'Low slenderness',
            inputs: { slenderness: 0.5, imperfection_factor: 0.34 },
          },
          {
            id: 'pr-high',
            target: 'en1993-perry-robertson-buckling',
            branch: 'High slenderness',
            inputs: { slenderness: 1.5, imperfection_factor: 0.34 },
          },
        ],
        rejections: [
          {
            id: 'unexpectedly-valid',
            target: 'en1993-perry-robertson-buckling',
            guard: 'bounds',
            reason: 'Valid input must fail a rejection test',
            inputs: { slenderness: 1.0, imperfection_factor: 0.34 },
          },
        ],
        invariants: [
          {
            id: 'wrong-direction',
            kind: 'monotonicity',
            description: 'Wrong monotonicity direction should fail',
            output: 'reduction_factor',
            direction: 'non-decreasing',
            cases: ['pr-low', 'pr-high'],
          },
        ],
      }),
      'utf8',
    );
    const res = runNode([testLibraryScript, '--cases-dir', dir, '--json']);
    expect(res.status).toBe(1);
    const payload = JSON.parse(res.stdout) as {
      ok: boolean;
      rejections: { failed: number };
      invariants: { failed: number };
      results: {
        rejections: { diagnostics: { code: string }[] }[];
        invariants: { diagnostics: { code: string }[] }[];
      }[];
    };
    expect(payload.ok).toBe(false);
    expect(payload.rejections.failed).toBe(1);
    expect(payload.invariants.failed).toBe(1);
    expect(payload.results[0]?.rejections[0]?.diagnostics[0]?.code).toBe(
      'EXPECTED_REJECTION_PASSED',
    );
    expect(payload.results[0]?.invariants[0]?.diagnostics[0]?.code).toBe(
      'MONOTONICITY_VIOLATED',
    );
  }, 30_000);

  test('verify-library, test-library, and repo-cli validate --concurrency usage', () => {
    for (const argv of [
      [verifyLibraryScript, '--concurrency', '0', '--json'],
      [testLibraryScript, '--concurrency', '0', '--json'],
      [
        tsxCli,
        repoCli,
        'lib',
        'verify',
        '--all',
        '--concurrency',
        '0',
        '--json',
      ],
      [tsxCli, repoCli, 'lib', 'test', '--concurrency', '0', '--json'],
    ]) {
      const res = runNode(argv);
      expect(res.status, argv.join(' ')).toBe(2);
    }
  });

  test('architecture-contract rejects unbraced non-ASCII subscripts in text() and accepts braced ones', async () => {
    const { checkArchitectureContract } = (await import(
      pathToFileURL(architectureContractScript).href
    )) as {
      checkArchitectureContract: (
        libraryDir: string,
        reports: readonly Record<string, unknown>[],
      ) => { ok: boolean };
    };

    const buildSyntheticLibrary = (
      textCallSource: string,
      options?: { relDir?: string; registerReport?: boolean },
    ) => {
      const dir = makeTempDir('cso-arch-subscript-');
      const relDir =
        options?.relDir ?? 'calculations/standards/en1993/gen1/cen/clauses';
      const targetDir = join(dir, relDir);
      mkdirSync(targetDir, { recursive: true });
      writeFileSync(
        join(targetDir, 'sample.cso.py'),
        [
          'from typing import Annotated',
          'from cso_python import CalculationResults, calculation, section, symbol, text',
          '',
          '@calculation(id="en1993-sample", title="Sample")',
          '@section(id="sample", title="Sample", root=True)',
          'def calculate(',
          '    x: Annotated[float, symbol(glyph="x_{in}", description="Input", unit="mm")] = 1.0,',
          ') -> CalculationResults:',
          ...textCallSource.split('\n').map((line) => `    ${line}`),
          '    return {"x": x}',
          '',
        ].join('\n'),
        'utf8',
      );
      const reports =
        options?.registerReport === false
          ? []
          : [
              {
                id: 'en1993-sample',
                title: 'Sample',
                source: `${relDir}/sample.cso.py`,
                function: 'calculate',
                kind: 'shared',
                group: 'Shared · EN 1993',
              },
            ];
      return { dir, reports };
    };

    const bad = buildSyntheticLibrary(
      `text(\n    id="scope",\n    content=${JSON.stringify('Normal stress σ_⊥ > 0 and shear stress τ_∥ govern.')},\n)`,
    );
    expect(() => checkArchitectureContract(bad.dir, bad.reports)).toThrow(
      /unbraced non-ASCII\/non-Greek subscript in text\(\).*"σ_⊥" -> "σ_\{⊥\}".*"τ_∥" -> "τ_\{∥\}"/u,
    );

    const commentedKwargs = buildSyntheticLibrary(
      [
        'text(',
        '    # prose',
        '    content="stress σ_⊥",',
        '    # identifier',
        '    id="scope",',
        ')',
      ].join('\n'),
    );
    expect(() =>
      checkArchitectureContract(commentedKwargs.dir, commentedKwargs.reports),
    ).toThrow(/unbraced non-ASCII\/non-Greek subscript in text\(\).*"σ_⊥"/u);

    const crlfContinuation = buildSyntheticLibrary(
      'text(id="scope", content="line1 \\\r\nσ_⊥")',
    );
    expect(() =>
      checkArchitectureContract(crlfContinuation.dir, crlfContinuation.reports),
    ).toThrow(/unbraced non-ASCII\/non-Greek subscript in text\(\).*"σ_⊥"/u);

    const layerAGeometry = buildSyntheticLibrary(
      'text(id="scope", content="Layer A geometry stress σ_⊥")',
      {
        relDir: 'calculations/core/geometry/sections',
        registerReport: false,
      },
    );
    expect(() =>
      checkArchitectureContract(layerAGeometry.dir, layerAGeometry.reports),
    ).toThrow(/unbraced non-ASCII\/non-Greek subscript in text\(\).*"σ_⊥"/u);

    const good = buildSyntheticLibrary(
      `text(\n    id="scope",\n    content=${JSON.stringify('Normal stress σ_{⊥} > 0, τ_{∥}, a_w, γ_M2, α_θ, weld_throat_area, a_\\, a_–, a_—, and https://example.com/a_⊥.')},\n)`,
    );
    expect(checkArchitectureContract(good.dir, good.reports).ok).toBe(true);
  });

  test('architecture-contract enforces Layout A 4-rank DAG, Python keyword rejection, and CEN citation hygiene', async () => {
    const { checkArchitectureContract } = (await import(
      pathToFileURL(architectureContractScript).href
    )) as {
      checkArchitectureContract: (
        libraryDir: string,
        reports: readonly Record<string, unknown>[],
      ) => { ok: boolean };
    };

    const minimalCalc = (extraLines: readonly string[] = []) =>
      [
        'from typing import Annotated',
        'from cso_python import CalculationResults, calculation, section, symbol',
        ...extraLines,
        '',
        '@calculation(id="sample", title="Sample")',
        '@section(id="sample", title="Sample", root=True)',
        'def calculate(',
        '    x: Annotated[float, symbol(glyph="x_{in}", description="Input", unit="mm")] = 1.0,',
        ') -> CalculationResults:',
        '    return {"x": x}',
        '',
      ].join('\n');

    const writePy = (dir: string, relPath: string, content: string) => {
      const full = join(dir, relPath);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, content, 'utf8');
    };

    // 1. Rejects Python keyword directory segments (e.g. Iceland "is") and accepts safe "is_na"
    const kwBad = makeTempDir('cso-arch-kw-bad-');
    writePy(
      kwBad,
      'calculations/standards/en1993/gen1/is/clauses/national_annex.cso.py',
      minimalCalc(),
    );
    expect(() => checkArchitectureContract(kwBad, [])).toThrow(
      /Python keyword/u,
    );

    const kwGood = makeTempDir('cso-arch-kw-good-');
    writePy(
      kwGood,
      'calculations/standards/en1993/gen1/is_na/clauses/national_annex.cso.py',
      minimalCalc(),
    );
    expect(checkArchitectureContract(kwGood, []).ok).toBe(true);

    // 2. Rejects core -> standards and core/geometry/primitives -> core/geometry/sections
    const coreUp = makeTempDir('cso-arch-core-up-');
    writePy(
      coreUp,
      'calculations/core/geometry/sections/box/calculate.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1993.gen1.cen.clauses.material.yield_strength import calculate as fy',
      ]),
    );
    expect(() => checkArchitectureContract(coreUp, [])).toThrow(
      /core\/ module must not import from standards\//u,
    );

    const primToSec = makeTempDir('cso-arch-prim-sec-');
    writePy(
      primToSec,
      'calculations/core/geometry/primitives/helper.cso.py',
      minimalCalc([
        'from _cso_bindings.core.geometry.sections.square.calculate import calculate as sq',
      ]),
    );
    expect(() => checkArchitectureContract(primToSec, [])).toThrow(
      /core\/geometry\/primitives\/ must not import from core\/geometry\/sections\//u,
    );

    // 3. Ecosystem isolation (eurocode cannot import us)
    const crossEco = makeTempDir('cso-arch-eco-');
    writePy(
      crossEco,
      'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.aisc360.ed2022.us.clauses.tension import calculate as t',
      ]),
    );
    expect(() => checkArchitectureContract(crossEco, [])).toThrow(
      /cross-ecosystem import disallowed/u,
    );

    // 4. Edition isolation (gen1 cannot import gen2)
    const crossEd = makeTempDir('cso-arch-ed-');
    writePy(
      crossEd,
      'calculations/standards/en1994/gen1/cen/clauses/sample.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1993.gen2.cen.clauses.resistance.tension import calculate as t',
      ]),
    );
    expect(() => checkArchitectureContract(crossEd, [])).toThrow(
      /cross-edition import disallowed/u,
    );

    // 5. Jurisdiction monotonicity (cen cannot import uk; uk cannot import de; uk CAN import cen)
    const cenToUk = makeTempDir('cso-arch-cen-uk-');
    writePy(
      cenToUk,
      'calculations/standards/en1992/gen1/cen/clauses/sample.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1992.gen1.uk.clauses.national_annex import calculate as na',
      ]),
    );
    expect(() => checkArchitectureContract(cenToUk, [])).toThrow(
      /base jurisdiction "cen" must not import national overlay "uk"/u,
    );

    const ukToDe = makeTempDir('cso-arch-uk-de-');
    writePy(
      ukToDe,
      'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1993.gen1.de.clauses.national_annex import calculate as na',
      ]),
    );
    expect(() => checkArchitectureContract(ukToDe, [])).toThrow(
      /jurisdiction "uk" must not import sibling jurisdiction "de"/u,
    );

    // 6. Standard tier & layer rank (clauses cannot import assemblies; en1993 cannot import en1994; en1994 CAN import en1993)
    const clauseToAsm = makeTempDir('cso-arch-layer-');
    writePy(
      clauseToAsm,
      'calculations/standards/en1992/gen1/cen/clauses/sample.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1992.gen1.cen.assemblies.beam.flexure import calculate as flx',
      ]),
    );
    expect(() => checkArchitectureContract(clauseToAsm, [])).toThrow(
      /clauses\/ must not import from assemblies\//u,
    );

    const badTier = makeTempDir('cso-arch-tier-');
    writePy(
      badTier,
      'calculations/standards/en1993/gen1/uk/assemblies/beam/check.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1994.gen1.cen.clauses.shear import calculate as sh',
      ]),
    );
    expect(() => checkArchitectureContract(badTier, [])).toThrow(
      /standard "en1993" \(tier 2\) must not import "en1994" \(tier 3\)/u,
    );

    const validDag = makeTempDir('cso-arch-valid-dag-');
    writePy(
      validDag,
      'calculations/standards/en1994/gen1/uk/assemblies/composite_beam/check.cso.py',
      minimalCalc([
        'from _cso_bindings.core.geometry.sections.rectangle.calculate import calculate as rect',
        'from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.bending import calculate as bnd',
        'from _cso_bindings.standards.en1993.gen1.uk.clauses.national_annex import calculate as na',
      ]),
    );
    expect(checkArchitectureContract(validDag, []).ok).toBe(true);

    // 7. CEN citation hygiene rejects BS EN / DIN EN / NF EN / NEN EN / BS 4-1 / BS 5950 in cen/ & reports.json
    const cenCitationSrc = makeTempDir('cso-arch-cen-src-');
    writePy(
      cenCitationSrc,
      'calculations/standards/en1992/gen1/cen/clauses/sample.cso.py',
      minimalCalc(['# Per BS EN 1992-1-1 Cl. 3.1']),
    );
    expect(() => checkArchitectureContract(cenCitationSrc, [])).toThrow(
      /national standard prefix\/reference "BS EN" is disallowed/u,
    );

    const cenCitationManifest = makeTempDir('cso-arch-cen-manifest-');
    writePy(
      cenCitationManifest,
      'calculations/standards/en1992/gen1/cen/clauses/sample.cso.py',
      minimalCalc(),
    );
    expect(() =>
      checkArchitectureContract(cenCitationManifest, [
        {
          id: 'en1992-sample',
          title: 'Sample',
          source:
            'calculations/standards/en1992/gen1/cen/clauses/sample.cso.py',
          function: 'calculate',
          standards: ['DIN EN 1992-1-1'],
        },
      ]),
    ).toThrow(/national standard prefix\/reference "DIN EN" is disallowed/u);
  });

  test('temp-artifacts cleans passing local dirs while preserving CI, CSO_KEEP_ARTIFACTS, and failures', () => {
    expect(shouldKeepTempArtifacts({})).toBe(false);
    expect(
      shouldKeepTempArtifacts({ CI: 'false', CSO_KEEP_ARTIFACTS: '0' }),
    ).toBe(false);
    expect(shouldKeepTempArtifacts({ CI: 'true' })).toBe(true);
    expect(shouldKeepTempArtifacts({ CSO_KEEP_ARTIFACTS: '1' })).toBe(true);
    expect(shouldKeepTempArtifacts({ CSO_KEEP_ARTIFACTS: 'true' })).toBe(true);

    const localPassDir = makeTempDir('cso-temp-cleanup-pass-');
    expect(cleanupTempDir(localPassDir, { passed: true, env: {} })).toBe(true);
    expect(existsSync(localPassDir)).toBe(false);

    const localFailDir = makeTempDir('cso-temp-cleanup-fail-');
    expect(cleanupTempDir(localFailDir, { passed: false, env: {} })).toBe(
      false,
    );
    expect(existsSync(localFailDir)).toBe(true);

    const ciPassDir = makeTempDir('cso-temp-cleanup-ci-');
    expect(
      cleanupTempDir(ciPassDir, { passed: true, env: { CI: 'true' } }),
    ).toBe(false);
    expect(existsSync(ciPassDir)).toBe(true);

    const keepPassDir = makeTempDir('cso-temp-cleanup-keep-');
    expect(
      cleanupTempDir(keepPassDir, {
        passed: true,
        env: { CSO_KEEP_ARTIFACTS: '1' },
      }),
    ).toBe(false);
    expect(existsSync(keepPassDir)).toBe(true);

    const busyDir = makeTempDir('cso-temp-cleanup-busy-');
    const stderrSpy = vi
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
    const failingRemove = vi.fn(() => {
      throw new Error('EBUSY: resource busy or locked');
    });
    try {
      expect(
        cleanupTempDir(busyDir, {
          passed: true,
          label: 'locked temp dir',
          env: {},
          remove: failingRemove,
        }),
      ).toBe(false);
      expect(failingRemove).toHaveBeenCalledWith(busyDir, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      });
      expect(stderrSpy).toHaveBeenCalledWith(
        expect.stringContaining('EBUSY: resource busy or locked'),
      );
    } finally {
      stderrSpy.mockRestore();
    }
  });

  test('resolvePython honors PYTHON override, local .venv, linked worktree common-dir fallback, and non-git fallback', () => {
    const venvRel =
      process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';
    const expectedDefault = process.platform === 'win32' ? 'python' : 'python3';

    const nonGitDir = realpathSync(makeTempDir('cso-resolve-py-nongit-'));
    expect(resolvePython(nonGitDir, { PYTHON: '  /custom/python3.12  ' })).toBe(
      '/custom/python3.12',
    );
    expect(resolvePython(nonGitDir, {})).toBe(expectedDefault);

    const localVenvDir = realpathSync(makeTempDir('cso-resolve-py-local-'));
    const localVenvPython = join(localVenvDir, '.venv', venvRel);
    mkdirSync(
      join(
        localVenvDir,
        '.venv',
        process.platform === 'win32' ? 'Scripts' : 'bin',
      ),
      {
        recursive: true,
      },
    );
    writeFileSync(localVenvPython, '', 'utf8');
    expect(resolvePython(localVenvDir, {})).toBe(localVenvPython);

    const worktreeSandbox = realpathSync(makeTempDir('cso-resolve-py-wt-'));
    const mainRepo = join(worktreeSandbox, 'main');
    const linkedWorktree = join(worktreeSandbox, 'linked');
    mkdirSync(mainRepo, { recursive: true });
    const runGit = (cwd: string, args: string[]) => {
      const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
      expect(res.status, res.stdout + res.stderr).toBe(0);
    };
    runGit(mainRepo, ['init']);
    writeFileSync(join(mainRepo, 'README.md'), 'init\n', 'utf8');
    runGit(mainRepo, ['add', 'README.md']);
    runGit(mainRepo, [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '-m',
      'init',
    ]);
    runGit(mainRepo, ['worktree', 'add', linkedWorktree, '-b', 'wt-branch']);

    const sharedVenvPython = join(mainRepo, '.venv', venvRel);
    mkdirSync(
      join(mainRepo, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin'),
      {
        recursive: true,
      },
    );
    writeFileSync(sharedVenvPython, '', 'utf8');
    expect(resolvePython(linkedWorktree, {})).toBe(sharedVenvPython);
  });
});

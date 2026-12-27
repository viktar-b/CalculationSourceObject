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
const extractFormulaHistoryScript = join(
  root,
  'library/scripts/extract-formula-history.py',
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
        options?.relDir ??
        'calculations/standards/en1993/gen1/cen/clauses/material';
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
                shortTitle: 'Sample clause',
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
      minimalCalc().replace(
        'title="Sample"',
        'title="Iceland National Annex parameters"',
      ),
    );
    expect(
      checkArchitectureContract(kwGood, [
        {
          id: 'is-en1993-national-annex',
          title: 'Iceland National Annex parameters',
          shortTitle: 'Partial factors & NDPs',
          source:
            'calculations/standards/en1993/gen1/is_na/clauses/national_annex.cso.py',
          function: 'calculate',
          projectRoot: 'calculations',
          kind: 'shared',
        },
      ]).ok,
    ).toBe(true);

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

    // 7. Strict zero-allowlist CEN citation hygiene rejects BS EN / DIN EN / NF EN / NEN EN / BS 4-1 / BS 5950 / UK NA / NA.2. / national_annex / AD 351 / DASt / CNC2M in cen/ & reports.json
    const cenCitationSrc = makeTempDir('cso-arch-cen-src-');
    writePy(
      cenCitationSrc,
      'calculations/standards/en1992/gen1/cen/clauses/sample.cso.py',
      minimalCalc(['# Per BS EN 1992-1-1 Cl. 3.1']),
    );
    expect(() => checkArchitectureContract(cenCitationSrc, [])).toThrow(
      /national standard prefix\/reference "BS EN" is disallowed/u,
    );

    const cenUkNaSrc = makeTempDir('cso-arch-cen-ukna-');
    writePy(
      cenUkNaSrc,
      'calculations/standards/en1993/gen1/cen/clauses/sample.cso.py',
      minimalCalc(['# Per UK NA Cl. NA.2.17']),
    );
    expect(() =>
      checkArchitectureContract(cenUkNaSrc, [
        {
          id: 'en1993-sample',
          title: 'Sample',
          source:
            'calculations/standards/en1993/gen1/cen/clauses/sample.cso.py',
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/national standard prefix\/reference "UK NA" is disallowed/u);

    const cenNationalAnnexSrc = makeTempDir('cso-arch-cen-na-id-');
    writePy(
      cenNationalAnnexSrc,
      'calculations/standards/en1993/gen1/cen/clauses/sample.cso.py',
      minimalCalc(['# legacy national_annex selector']),
    );
    expect(() =>
      checkArchitectureContract(cenNationalAnnexSrc, [
        {
          id: 'en1993-sample',
          title: 'Sample',
          source:
            'calculations/standards/en1993/gen1/cen/clauses/sample.cso.py',
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(
      /national standard prefix\/reference "national_annex" is disallowed/u,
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

    // 8. Stray files at calculations/, core/, standards/<std>/<ed>/<jur>/, and assemblies/ root
    const strayTop = makeTempDir('cso-arch-stray-top-');
    writePy(strayTop, 'calculations/stray.cso.py', minimalCalc());
    expect(() => checkArchitectureContract(strayTop, [])).toThrow(
      /invalid location under calculations\//u,
    );

    const strayCore = makeTempDir('cso-arch-stray-core-');
    writePy(strayCore, 'calculations/core/stray.py', 'X = 1\n');
    expect(() => checkArchitectureContract(strayCore, [])).toThrow(
      /must live inside core\/geometry\/\{primitives,sections\}\//u,
    );

    const strayJur = makeTempDir('cso-arch-stray-jur-');
    writePy(
      strayJur,
      'calculations/standards/en1993/gen1/cen/stray.py',
      'X = 1\n',
    );
    expect(() => checkArchitectureContract(strayJur, [])).toThrow(
      /must live inside standards\/<standard>\/<edition>\/<jurisdiction>\/\{clauses,assemblies\}\//u,
    );

    const strayAsm = makeTempDir('cso-arch-stray-asm-');
    writePy(
      strayAsm,
      'calculations/standards/en1993/gen1/cen/assemblies/stray.cso.py',
      minimalCalc(),
    );
    expect(() => checkArchitectureContract(strayAsm, [])).toThrow(
      /must live inside standards\/<standard>\/<edition>\/<jurisdiction>\/assemblies\/<profile>\//u,
    );

    // 9. Prototype-chain names (toString / constructor) are rejected cleanly
    const protoStd = makeTempDir('cso-arch-proto-std-');
    writePy(
      protoStd,
      'calculations/standards/toString/gen1/cen/clauses/x.cso.py',
      minimalCalc(),
    );
    expect(() => checkArchitectureContract(protoStd, [])).toThrow(
      /unknown standard directory "toString"/u,
    );

    const protoLayer = makeTempDir('cso-arch-proto-layer-');
    writePy(
      protoLayer,
      'calculations/standards/en1993/gen1/cen/constructor/x.cso.py',
      minimalCalc(),
    );
    expect(() => checkArchitectureContract(protoLayer, [])).toThrow(
      /invalid layer directory "constructor"/u,
    );

    // 10. Broad package-level imports inside calculation files are rejected
    for (const [label, importStmt] of [
      ['bindings-standards', 'from _cso_bindings import standards'],
      ['import-core', 'import core'],
      ['import-standards', 'import standards'],
      ['from-standards-en1993', 'from standards import en1993'],
      ['import-bindings', 'import _cso_bindings'],
    ]) {
      const broadDir = makeTempDir(`cso-arch-broad-${label}-`);
      const rel = 'calculations/standards/en1993/gen1/cen/clauses/x.cso.py';
      writePy(broadDir, rel, minimalCalc([importStmt]));
      expect(
        () =>
          checkArchitectureContract(broadDir, [
            {
              id: 'en1993-x',
              title: 'X',
              source: rel,
              function: 'calculate',
              kind: 'shared',
              group: 'Shared · EN 1993',
              projectRoot: 'calculations',
            },
          ]),
        label,
      ).toThrow(/broad package-level import/u);
    }

    // 11. Helper .py files under en1993/ are scanned for legacy glyphs and is_class_* flags
    const helperGlyphDir = makeTempDir('cso-arch-helper-glyph-');
    const profileRel = 'calculations/standards/en1993/gen1/cen/assemblies/beam';
    writePy(helperGlyphDir, `${profileRel}/diagram.svg`, '<svg></svg>\n');
    writePy(
      helperGlyphDir,
      `${profileRel}/inputs.py`,
      [
        'from typing import Annotated, TypeAlias',
        'from cso_python import symbol',
        'ElasticModulus: TypeAlias = Annotated[float, symbol(glyph="Z_xx", description="Modulus", unit="mm^3")]',
        '',
      ].join('\n'),
    );
    writePy(helperGlyphDir, `${profileRel}/check.cso.py`, minimalCalc());
    expect(() =>
      checkArchitectureContract(helperGlyphDir, [
        {
          id: 'en1993-beam-check',
          title: 'Beam check',
          source: `${profileRel}/check.cso.py`,
          function: 'calculate',
        },
      ]),
    ).toThrow(
      /inputs\.py: legacy BS 5950 \/ K\/S\/Z\/x-x section-property glyphs/u,
    );

    // 12. BS 5950 references are rejected globally across the entire library, including non-CEN overlays
    const overlayBs5950 = makeTempDir('cso-arch-overlay-bs5950-');
    writePy(
      overlayBs5950,
      'calculations/standards/en1993/gen1/uk/clauses/na.cso.py',
      minimalCalc(['# Legacy BS 5950 note']),
    );
    expect(() => checkArchitectureContract(overlayBs5950, [])).toThrow(
      /legacy BS 5950 references are disallowed/u,
    );

    // 13. Universal projectRoot enforcement on overlays and non-EN1993 calculations importing _cso_bindings.*
    const overlayMissingRoot = makeTempDir('cso-arch-overlay-root-');
    const overlayRel =
      'calculations/standards/en1993/gen1/uk/clauses/na.cso.py';
    writePy(
      overlayMissingRoot,
      overlayRel,
      minimalCalc([
        'from _cso_bindings.standards.en1993.gen1.cen.clauses.national_annex import calculate as cen_na',
      ]),
    );
    expect(() =>
      checkArchitectureContract(overlayMissingRoot, [
        {
          id: 'en1993-uk-na',
          title: 'UK NA',
          source: overlayRel,
          function: 'calculate',
        },
      ]),
    ).toThrow(/must set "projectRoot": "calculations" in reports\.json/u);

    const nonEn1993MissingRoot = makeTempDir('cso-arch-en1992-root-');
    const en1992Rel =
      'calculations/standards/en1992/gen1/cen/clauses/resistance/beam.cso.py';
    writePy(
      nonEn1993MissingRoot,
      en1992Rel,
      minimalCalc([
        'from _cso_bindings.core.geometry.sections.rectangle.calculate import calculate as rect',
      ]).replace('title="Sample"', 'title="Beam"'),
    );
    expect(() =>
      checkArchitectureContract(nonEn1993MissingRoot, [
        {
          id: 'en1992-beam',
          title: 'Beam',
          shortTitle: 'Beam resistance',
          source: en1992Rel,
          function: 'calculate',
        },
      ]),
    ).toThrow(/must set "projectRoot": "calculations" in reports\.json/u);

    // Commented _cso_bindings mentions must not trigger false-positive projectRoot errors
    const commentOnlyRoot = makeTempDir('cso-arch-comment-root-');
    writePy(
      commentOnlyRoot,
      en1992Rel,
      minimalCalc([
        '# from _cso_bindings.core.geometry.sections.rectangle.calculate import calculate',
      ]).replace('title="Sample"', 'title="Beam"'),
    );
    expect(
      checkArchitectureContract(commentOnlyRoot, [
        {
          id: 'en1992-beam',
          title: 'Beam',
          shortTitle: 'Beam resistance',
          source: en1992Rel,
          function: 'calculate',
        },
      ]).ok,
    ).toBe(true);

    // 14. National overlay manifest rules (prefix, projectRoot, kind: "shared" for clauses)
    const badOverlayPrefix = makeTempDir('cso-arch-overlay-prefix-');
    writePy(
      badOverlayPrefix,
      'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
      minimalCalc(),
    );
    expect(() =>
      checkArchitectureContract(badOverlayPrefix, [
        {
          id: 'en1993-uk-sample',
          title: 'UK sample',
          source: 'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
          function: 'calculate',
          projectRoot: 'calculations',
          kind: 'shared',
        },
      ]),
    ).toThrow(/national overlay report id must start with "uk-"/u);

    expect(() =>
      checkArchitectureContract(badOverlayPrefix, [
        {
          id: 'uk-sample',
          title: 'UK sample',
          source: 'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
          function: 'calculate',
          projectRoot: 'calculations',
          kind: 'report',
        },
      ]),
    ).toThrow(/national overlay clause module must set "kind": "shared"/u);

    const ukClauseToCenAsm = makeTempDir('cso-arch-uk-clause-asm-');
    writePy(
      ukClauseToCenAsm,
      'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
      minimalCalc([
        'from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.properties import calculate as props',
      ]),
    );
    expect(() =>
      checkArchitectureContract(ukClauseToCenAsm, [
        {
          id: 'uk-sample',
          title: 'UK sample',
          source: 'calculations/standards/en1993/gen1/uk/clauses/sample.cso.py',
          function: 'calculate',
          projectRoot: 'calculations',
          kind: 'shared',
        },
      ]),
    ).toThrow(/clauses\/ must not import from assemblies\//u);

    // 15. PR #323 hardened guardrails: hyphenated/spaced CEN purity, global BS 5950 manifest ban,
    //     Option 2A ndp_types.py no-Final rule, and overlay assemblies kind !== "shared".
    for (const [label, fieldPatch, expectedToken] of [
      ['hyphen-bs-en-tag', { tags: ['bs-en-1993'] }, 'bs-en'],
      ['hyphen-uk-na-tag', { tags: ['uk-na'] }, 'uk-na'],
      ['hyphen-din-na-tag', { tags: ['din-na'] }, 'din-na'],
      ['hyphen-nf-na-tag', { tags: ['nf-na'] }, 'nf-na'],
      ['hyphen-nen-na-tag', { tags: ['nen-na'] }, 'nen-na'],
      [
        'hyphen-national-annex-id',
        { id: 'en1993-national-annex' },
        'national-annex',
      ],
      [
        'spaced-uk-na-title',
        { title: 'UK National Annex factors' },
        'UK National Annex',
      ],
      [
        'spaced-din-na-desc',
        { description: 'Uses DIN National Annex' },
        'DIN National Annex',
      ],
      ['slash-na-std', { standards: ['EN 1993-1-1/NA'] }, 'EN 1993-1-1/NA'],
      ['hyphen-ad-351-tag', { tags: ['ad-351'] }, 'ad-351'],
      ['hyphen-bs-4-1-tag', { tags: ['bs-4-1'] }, 'bs-4-1'],
    ] as const) {
      const cenBlindSpot = makeTempDir(`cso-arch-cen-bs-${label}-`);
      const rel =
        'calculations/standards/en1993/gen1/cen/clauses/sample.cso.py';
      writePy(cenBlindSpot, rel, minimalCalc());
      expect(
        () =>
          checkArchitectureContract(cenBlindSpot, [
            {
              id: 'en1993-sample',
              title: 'Sample',
              source: rel,
              function: 'calculate',
              kind: 'shared',
              group: 'Shared · EN 1993',
              ...fieldPatch,
            },
          ]),
        label,
      ).toThrow(
        new RegExp(
          `national standard prefix/reference "${expectedToken.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}" is disallowed`,
          'u',
        ),
      );
    }

    // Global BS 5950 / bs-5950 ban on ALL reports.json entries (including UK and DE overlays)
    for (const [label, fieldPatch] of [
      ['overlay-bs5950-tag', { tags: ['bs-5950'] }],
      ['overlay-bs5950-desc', { description: 'Migrated from BS 5950 design' }],
    ] as const) {
      const overlayManifestBs = makeTempDir(`cso-arch-overlay-bs-${label}-`);
      const rel = 'calculations/standards/en1993/gen1/uk/clauses/na.cso.py';
      writePy(overlayManifestBs, rel, minimalCalc());
      expect(
        () =>
          checkArchitectureContract(overlayManifestBs, [
            {
              id: 'uk-en1993-na',
              title: 'UK NA parameters',
              source: rel,
              function: 'calculate',
              projectRoot: 'calculations',
              kind: 'shared',
              ...fieldPatch,
            },
          ]),
        label,
      ).toThrow(/legacy BS 5950 reference/u);
    }

    // Option 2A ndp_types.py rule: reject Final annotations/assignments, ignore comments & strings
    const badNdpTypes = makeTempDir('cso-arch-ndp-final-bad-');
    writePy(
      badNdpTypes,
      'calculations/standards/en1993/gen1/cen/clauses/ndp_types.py',
      [
        'from typing import Annotated, Final',
        'from cso_python import symbol',
        'GAMMA_M0: Final[Annotated[float, symbol(glyph="γ_{M0}", description="Partial factor", unit="")]] = 1.0',
        '',
      ].join('\n'),
    );
    expect(() => checkArchitectureContract(badNdpTypes, [])).toThrow(
      /Final constants are disallowed in CEN ndp_types\.py/u,
    );

    const goodNdpTypes = makeTempDir('cso-arch-ndp-final-good-');
    writePy(
      goodNdpTypes,
      'calculations/standards/en1993/gen1/cen/clauses/ndp_types.py',
      [
        '# Comments mentioning Final are allowed by Option 2A',
        'from typing import Annotated, TypeAlias',
        'from cso_python import bounds, symbol',
        'GammaM0: TypeAlias = Annotated[float, symbol(glyph="γ_{M0}", description="Final partial factor input", unit=""), bounds(gt=0.0)]',
        '',
      ].join('\n'),
    );
    expect(checkArchitectureContract(goodNdpTypes, []).ok).toBe(true);

    // Overlay assemblies/ entries must NOT have kind: "shared"
    const badOverlayAsmKind = makeTempDir('cso-arch-overlay-asm-shared-');
    const ukAsmRel =
      'calculations/standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_check.cso.py';
    writePy(badOverlayAsmKind, ukAsmRel, minimalCalc());
    expect(() =>
      checkArchitectureContract(badOverlayAsmKind, [
        {
          id: 'uk-en1993-hot-rolled-i-beam-check',
          title: 'UK NA beam check',
          shortTitle: 'ULS beam check',
          source: ukAsmRel,
          function: 'calculate',
          projectRoot: 'calculations',
          kind: 'shared',
        },
      ]),
    ).toThrow(
      /national overlay assembly module must not set "kind": "shared"/u,
    );

    // Naming guardrails: missing shortTitle, redundant prefixes, BS 5950 / CEN prefixes,
    // raw math underscores, sibling duplicates, unregistered stems/topics, and title drift
    const namingDir = makeTempDir('cso-arch-naming-guardrails-');
    const matRel =
      'calculations/standards/en1993/gen1/cen/clauses/material/elastic_constants.cso.py';
    const matRel2 =
      'calculations/standards/en1993/gen1/cen/clauses/material/yield_strength.cso.py';
    writePy(
      namingDir,
      matRel,
      minimalCalc().replace('title="Sample"', 'title="Elastic constants"'),
    );
    writePy(
      namingDir,
      matRel2,
      minimalCalc().replace('title="Sample"', 'title="Yield strength"'),
    );

    // Missing shortTitle rejected
    expect(() =>
      checkArchitectureContract(namingDir, [
        {
          id: 'en1993-elastic-constants',
          title: 'Elastic constants',
          source: matRel,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
        {
          id: 'en1993-yield-strength',
          title: 'Yield strength',
          shortTitle: 'Yield strength',
          source: matRel2,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/missing required non-empty "shortTitle"/u);

    // Redundant EN 1993 prefix and raw math underscore in shortTitle rejected
    expect(() =>
      checkArchitectureContract(namingDir, [
        {
          id: 'en1993-elastic-constants',
          title: 'Elastic constants',
          shortTitle: 'EN 1993: Elastic M_cr',
          source: matRel,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
        {
          id: 'en1993-yield-strength',
          title: 'Yield strength',
          shortTitle: 'Yield strength',
          source: matRel2,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/redundant standard\/jurisdiction prefix.*raw math subscript/su);

    // Duplicate sibling shortTitle rejected
    expect(() =>
      checkArchitectureContract(namingDir, [
        {
          id: 'en1993-elastic-constants',
          title: 'Elastic constants',
          shortTitle: 'Steel properties',
          source: matRel,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
        {
          id: 'en1993-yield-strength',
          title: 'Yield strength',
          shortTitle: 'Steel properties',
          source: matRel2,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/duplicate sibling shortTitle/u);

    // Manifest vs Python @calculation(title) drift rejected
    expect(() =>
      checkArchitectureContract(namingDir, [
        {
          id: 'en1993-elastic-constants',
          title: 'Drifted manifest title',
          shortTitle: 'Elastic constants',
          source: matRel,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
        {
          id: 'en1993-yield-strength',
          title: 'Yield strength',
          shortTitle: 'Yield strength',
          source: matRel2,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/does not match @calculation\(title="Elastic constants"\)/u);

    // Unregistered assembly stem rejected
    const badStemDir = makeTempDir('cso-arch-bad-stem-');
    const badStemRel =
      'calculations/standards/en1993/gen1/cen/assemblies/hot_rolled_i/unknown_check.cso.py';
    writePy(
      badStemDir,
      'calculations/standards/en1993/gen1/cen/assemblies/hot_rolled_i/diagram.svg',
      '<svg/>',
    );
    writePy(
      badStemDir,
      'calculations/standards/en1993/gen1/cen/assemblies/hot_rolled_i/inputs.py',
      'X = 1\n',
    );
    writePy(badStemDir, badStemRel, minimalCalc());
    expect(() =>
      checkArchitectureContract(badStemDir, [
        {
          id: 'en1993-hot-rolled-i-unknown',
          title: 'Sample',
          shortTitle: 'Unknown check',
          source: badStemRel,
          function: 'calculate',
          kind: 'report',
        },
      ]),
    ).toThrow(/unregistered assembly stem "unknown_check"/u);

    // Unregistered clause topic rejected
    const badTopicDir = makeTempDir('cso-arch-bad-topic-');
    const badTopicRel =
      'calculations/standards/en1993/gen1/cen/clauses/mysteries/sample.cso.py';
    writePy(badTopicDir, badTopicRel, minimalCalc());
    expect(() =>
      checkArchitectureContract(badTopicDir, [
        {
          id: 'en1993-mystery',
          title: 'Sample',
          shortTitle: 'Mystery clause',
          source: badTopicRel,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/unregistered clause topic "mysteries"/u);

    // Non-literal / f-string @calculation(title=...) rejected and multi-function files bind by report.function
    const nonLiteralDir = makeTempDir('cso-arch-nonliteral-title-');
    const nonLiteralRel =
      'calculations/standards/en1993/gen1/cen/clauses/material/sample.cso.py';
    writePy(
      nonLiteralDir,
      nonLiteralRel,
      minimalCalc().replace('title="Sample"', 'title=f"Sample"'),
    );
    expect(() =>
      checkArchitectureContract(nonLiteralDir, [
        {
          id: 'en1993-sample',
          title: 'Sample',
          shortTitle: 'Sample clause',
          source: nonLiteralRel,
          function: 'calculate',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/could not extract string literal @calculation\(title=\.\.\.\)/u);

    const multiFnDir = makeTempDir('cso-arch-multifn-title-');
    const multiFnRel =
      'calculations/standards/en1993/gen1/cen/clauses/material/multi.cso.py';
    writePy(
      multiFnDir,
      multiFnRel,
      [
        'from typing import Annotated',
        'from cso_python import CalculationResults, calculation, section, symbol',
        '',
        '@calculation(id="en1993-first", title="First title")',
        '@section(id="first", title="First", root=True)',
        'def calc_first(',
        '    x: Annotated[float, symbol(glyph="x_{in}", description="Input", unit="mm")] = 1.0,',
        ') -> CalculationResults:',
        '    return {"x": x}',
        '',
        '@calculation(id="en1993-second", title="Second title")',
        '@section(id="second", title="Second", root=True)',
        'def calc_second(',
        '    x: Annotated[float, symbol(glyph="x_{in}", description="Input", unit="mm")] = 1.0,',
        ') -> CalculationResults:',
        '    return {"x": x}',
        '',
      ].join('\n'),
    );
    expect(() =>
      checkArchitectureContract(multiFnDir, [
        {
          id: 'en1993-second',
          title: 'First title',
          shortTitle: 'Second clause',
          source: multiFnRel,
          function: 'calc_second',
          kind: 'shared',
          group: 'Shared · EN 1993',
        },
      ]),
    ).toThrow(/does not match @calculation\(title="Second title"\)/u);
  });

  test('extract-formula-history tracks branchDiff across move + heavy edit, deleted helpers, and deleted commits', () => {
    const repoDir = realpathSync(makeTempDir('cso-formula-history-'));
    const libDir = join(repoDir, 'library');

    const runGit = (args: string[]) => {
      const res = spawnSync('git', args, {
        cwd: repoDir,
        encoding: 'utf8',
      });
      expect(
        res.status,
        `git ${args.join(' ')}\n${res.stdout}\n${res.stderr}`,
      ).toBe(0);
      return res.stdout.trim();
    };
    const commitAll = (message: string) => {
      runGit(['add', '-A']);
      runGit([
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        message,
      ]);
      return runGit(['rev-parse', 'HEAD']);
    };
    const writeFile = (relPath: string, content: string) => {
      const full = join(repoDir, relPath);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, content, 'utf8');
    };

    runGit(['init', '-b', 'main']);

    const oldHelperRel = 'library/calculations/shared/steel/annexes.py';
    const oldCalcRel = 'library/calculations/shared/steel/sample.cso.py';
    const newHelperRel =
      'library/calculations/standards/en1993/gen1/cen/clauses/annexes.py';
    const newCalcRel =
      'library/calculations/standards/en1993/gen1/cen/clauses/sample.cso.py';

    const helperSource = (gammaVal: string) =>
      [
        'from typing import Annotated, Final',
        'from cso_python import symbol',
        '',
        `GAMMA_M0: Final[Annotated[float, symbol(glyph="\\\\gamma_{{M0}}", description="Partial factor", unit="")]] = ${gammaVal}`,
        '',
      ].join('\n');

    const initialCalcSource = [
      'from typing import Annotated',
      'from cso_python import CalculationResults, bounds, calculation, section, symbol',
      'from .annexes import GAMMA_M0',
      '',
      '@calculation(id="sample-calc", title="Sample calculation")',
      '@section(id="sample", title="Sample calculation", root=True)',
      'def calculate(',
      '    x: Annotated[float, symbol(glyph="x", description="Input length", unit="mm"), bounds(gt=0)] = 100.0,',
      ') -> CalculationResults:',
      '    y: Annotated[float, symbol(glyph="y", description="Scaled value", unit="mm")] = x * 2.0 / GAMMA_M0',
      '    return {"y": y}',
      '',
    ].join('\n');

    writeFile(oldHelperRel, helperSource('1.0'));
    writeFile(oldCalcRel, initialCalcSource);
    writeFile(
      'library/reports.json',
      `${JSON.stringify(
        [
          {
            id: 'sample-calc',
            title: 'Sample calculation',
            source: 'calculations/shared/steel/sample.cso.py',
            function: 'calculate',
          },
        ],
        null,
        2,
      )}\n`,
    );
    commitAll('feat(library): initial calculation');

    // Historical commit touching ONLY annexes.py (which will later be deleted)
    writeFile(oldHelperRel, helperSource('1.05'));
    const helperOnlySha = commitAll(
      'fix(library): update GAMMA_M0 helper constant',
    );

    // Feature branch: commit 1 moves files cleanly; commit 2 heavily edits (>60% changed lines) and deletes annexes.py
    runGit(['checkout', '-b', 'refactor/move-and-edit']);
    mkdirSync(
      join(repoDir, 'library/calculations/standards/en1993/gen1/cen/clauses'),
      {
        recursive: true,
      },
    );
    runGit(['mv', oldHelperRel, newHelperRel]);
    runGit(['mv', oldCalcRel, newCalcRel]);
    writeFile(
      'library/reports.json',
      `${JSON.stringify(
        [
          {
            id: 'sample-calc',
            title: 'Sample calculation',
            source:
              'calculations/standards/en1993/gen1/cen/clauses/sample.cso.py',
            function: 'calculate',
          },
        ],
        null,
        2,
      )}\n`,
    );
    commitAll('refactor(library): move sample calculation to CEN-first layout');

    const heavilyEditedCalcSource = [
      '"""Rewritten CEN-first calculation with completely restructured annotations and formulas."""',
      '',
      'from typing import Annotated',
      'from cso_python import CalculationResults, bounds, calculation, document_section, section, symbol, text',
      '',
      '',
      '@calculation(',
      '    id="sample-calc",',
      '    title="Rewritten EN 1993 sample calculation",',
      ')',
      '@section(',
      '    id="sample",',
      '    title="Rewritten EN 1993 sample calculation",',
      '    root=True,',
      ')',
      'def calculate(',
      '    x: Annotated[',
      '        float,',
      '        symbol(',
      '            glyph="x",',
      '            description="Nominal input dimension",',
      '            unit="mm",',
      '        ),',
      '        bounds(gt=0, le=5000),',
      '    ] = 120.0,',
      '    k_factor: Annotated[',
      '        float,',
      '        symbol(',
      '            glyph="k_f",',
      '            description="Amplification multiplier",',
      '            unit="",',
      '        ),',
      '        bounds(gt=0),',
      '    ] = 3.0,',
      ') -> CalculationResults:',
      '    with document_section(id="body", title="Design resistance"):',
      '        text(id="note", content="Evaluated directly without legacy annexes helper.")',
      '        y: Annotated[',
      '            float,',
      '            symbol(',
      '                glyph="y",',
      '                description="Amplified design length",',
      '                unit="mm",',
      '            ),',
      '        ] = x * k_factor + 15.0',
      '    return {"y": y}',
      '',
    ].join('\n');
    writeFile(newCalcRel, heavilyEditedCalcSource);
    runGit(['rm', newHelperRel]);
    commitAll(
      'feat(library): heavily rewrite sample calculation and remove annexes.py',
    );

    // Confirm single-step git diff -M against main drops rename detection (D + A instead of R)
    const rawDiff = runGit([
      'diff',
      '--name-status',
      '-M',
      'main',
      '--',
      'library/calculations',
    ]);
    expect(rawDiff).toContain(`D\t${oldCalcRel}`);
    expect(rawDiff).toContain(`A\t${newCalcRel}`);
    expect(rawDiff).not.toMatch(/^R\d+\t.*sample\.cso\.py/mu);

    const runExtractor = () => {
      const res = spawnSync(python, [extractFormulaHistoryScript, libDir], {
        cwd: repoDir,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      });
      expect(res.status, res.stdout + res.stderr).toBe(0);
      return JSON.parse(res.stdout) as {
        byId: Record<
          string,
          {
            branchDiff?: {
              baseRef: string;
              changes: {
                key: string;
                status: string;
                changedAspects: string[];
              }[];
            };
            commits: {
              sha: string;
              removedCount: number;
              changes: {
                key: string;
                status: string;
                changedAspects: string[];
              }[];
            }[];
          }
        >;
      };
    };

    const payload = runExtractor();
    const reportHistory = payload.byId['sample-calc'];
    expect(reportHistory).toBeDefined();

    // 1. branchDiff resolves across move + >60% edit and reports actual formula changes
    expect(reportHistory?.branchDiff).toBeDefined();
    expect(reportHistory?.branchDiff?.baseRef).toBe('main');
    const formulaChange = reportHistory?.branchDiff?.changes.find(
      (c) => c.key === 'y',
    );
    expect(formulaChange?.status).toBe('modified');
    expect(formulaChange?.changedAspects).toContain('formula');

    // 2. Historical commit touching only the later-deleted annexes.py helper is preserved
    const helperCommit = reportHistory?.commits.find(
      (c) => c.sha === helperOnlySha,
    );
    expect(helperCommit).toBeDefined();
    expect(
      helperCommit?.changes.some(
        (c) =>
          c.key === 'const:GAMMA_M0' &&
          c.status === 'modified' &&
          c.changedAspects.includes('value'),
      ),
    ).toBe(true);

    // 3. Deleted historical commit does not emit a bogus "every step removed" diff
    runGit(['rm', newCalcRel]);
    const deletedSha = commitAll(
      'chore(library): temporarily delete sample calculation',
    );
    writeFile(newCalcRel, heavilyEditedCalcSource);

    const payloadAfterDelete = runExtractor();
    const historyAfterDelete = payloadAfterDelete.byId['sample-calc'];
    expect(
      historyAfterDelete?.commits.find((c) => c.sha === deletedSha),
    ).toBeUndefined();
    expect(
      historyAfterDelete?.commits.some((c) => c.sha === helperOnlySha),
    ).toBe(true);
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

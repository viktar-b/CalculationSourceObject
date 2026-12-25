import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CommandReportSchema,
  deriveApplicability,
  parseExecutionResponse,
  verifyExecution,
} from '@cs-object/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');
const libraryCalcs = join(repoRoot, 'library/calculations');
const python = resolvePython(repoRoot);

const WELDED_I_MODULES = [
  'standards/en1993/gen1/cen/assemblies/welded_i/properties.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/effective_compression.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/effective_bending.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/compression.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/bending_ltb.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/shear_web.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/tension.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/interaction.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/beam_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/welded_i/beam_column_check.cso.py',
] as const;

let tempDir = '';
let workCalcs = '';

function runCso(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: tempDir,
    encoding: 'utf8',
    env: { ...process.env, PYTHON: python },
    maxBuffer: 32 * 1024 * 1024,
  });
}

function verifyCase(relSource: string, inputs: Record<string, number> = {}) {
  const inputArgs = Object.entries(inputs).flatMap(([key, value]) => [
    '--input',
    `${key}=${value}`,
  ]);
  const res = runCso([
    'verify',
    join(workCalcs, relSource),
    '--function',
    'calculate',
    '--project-root',
    workCalcs,
    ...inputArgs,
    '--format',
    'json',
  ]);
  const parsed = CommandReportSchema.parse(JSON.parse(res.stdout));
  return { status: res.status, stderr: res.stderr, parsed };
}

function executeAndDeriveOutcomes(
  relSource: string,
  inputs: Record<string, number> = {},
) {
  const proc = spawnSync(
    python,
    [
      '-I',
      '-X',
      'utf8',
      '-m',
      'cso_python',
      'execute',
      join(workCalcs, relSource),
      '--function',
      'calculate',
      '--project-root',
      workCalcs,
      '--inputs-json',
      JSON.stringify(inputs),
      '--supported-execution-protocol',
      '5',
    ],
    {
      cwd: tempDir,
      encoding: 'utf8',
      env: { ...process.env, PYTHON: python },
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  expect(proc.status, proc.stderr || proc.stdout).toBe(0);
  const parsed = parseExecutionResponse(JSON.parse(proc.stdout));
  expect(parsed.success).toBe(true);
  if (!parsed.success || !parsed.data.ok) {
    throw new Error(`Execution failed for ${relSource}: ${proc.stdout}`);
  }
  const execution = parsed.data.execution;
  const verified = verifyExecution({ execution });
  expect(verified.ok, JSON.stringify(verified.diagnostics)).toBe(true);
  expect(verified.checks.formulaConsistency.status).toBe('passed');

  const derived = deriveApplicability(execution);
  const checks: Record<string, 'pass' | 'fail' | 'not-applicable'> = {};
  for (const outcome of execution.checkOutcomes ?? []) {
    const key = JSON.stringify([outcome.invocationId, outcome.checkId]);
    const reasons = derived.reasonsByCheck.get(key) ?? [];
    checks[outcome.checkId] =
      reasons.length > 0 ? 'not-applicable' : outcome.value ? 'pass' : 'fail';
  }
  const applicability: Record<string, 'applicable' | 'not-applicable'> = {};
  for (const outcome of execution.applicabilityOutcomes ?? []) {
    applicability[outcome.applicabilityId] = outcome.value
      ? 'applicable'
      : 'not-applicable';
  }
  const rootOutputs: Record<string, number> = {};
  for (const item of execution.authoring?.outputs ?? []) {
    if (item.invocationId === execution.entry.invocationId) {
      rootOutputs[item.name] = item.value;
    }
  }
  const moduleCounts: Record<string, number> = {};
  for (const inv of execution.invocations) {
    moduleCounts[inv.moduleId] = (moduleCounts[inv.moduleId] ?? 0) + 1;
  }
  return {
    checks,
    applicability,
    rootOutputs,
    moduleCounts,
  };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-welded-i-'));
  workCalcs = join(tempDir, 'calculations');
  cpSync(libraryCalcs, workCalcs, {
    recursive: true,
    filter: (path) =>
      !path.includes('__pycache__') && !path.includes('_cso_bindings'),
  });
  const gen = runCso(['bindings', workCalcs]);
  if (gen.status !== 0) {
    throw new Error(`cso bindings failed:\n${gen.stdout}\n${gen.stderr}`);
  }
}, 60_000);

afterAll(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('EN 1993 welded I-section profile suite', () => {
  test('bindings check and strict lint pass across all 10 welded_i modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const relSource of WELDED_I_MODULES) {
      const lint = runCso([
        'lint',
        join(workCalcs, relSource),
        '--project-root',
        workCalcs,
        '--strict',
        '--json',
      ]);
      expect(lint.status, `${relSource}: ${lint.stdout}\n${lint.stderr}`).toBe(
        0,
      );
      const payload = JSON.parse(lint.stdout) as {
        ok: boolean;
        counts: { error: number; warning: number };
      };
      expect(payload.ok).toBe(true);
      expect(payload.counts.error).toBe(0);
      expect(payload.counts.warning).toBe(0);
    }
  }, 60_000);

  test('all 10 modules enforce single-call constant/property discipline and beam_column_check exports uniform 11 keys', () => {
    const expectedBeamColumnKeys = [
      'section_class',
      'governing_buckling_resistance',
      'plastic_shear_resistance',
      'active_bending_resistance',
      'compression_utilization',
      'shear_utilization',
      'bending_utilization',
      'cross_section_interaction_utilization',
      'member_interaction_utilization_6_61',
      'member_interaction_utilization_6_62',
      'governing_utilization',
    ];

    for (const relSource of WELDED_I_MODULES) {
      const result = executeAndDeriveOutcomes(relSource);
      const elasticCount =
        result.moduleCounts[
          'standards/en1993/gen1/cen/clauses/material/elastic_constants.cso.py'
        ] ?? 0;
      const annexCount = Object.entries(result.moduleCounts)
        .filter(([moduleId]) => moduleId.endsWith('/national_annex.cso.py'))
        .reduce((acc, [, count]) => acc + count, 0);
      const propertiesCount =
        result.moduleCounts[
          'standards/en1993/gen1/cen/assemblies/welded_i/properties.cso.py'
        ] ?? 0;

      expect(
        elasticCount,
        `${relSource} elastic_constants`,
      ).toBeLessThanOrEqual(1);
      expect(annexCount, `${relSource} pure CEN zero national_annex`).toBe(0);
      expect(propertiesCount, `${relSource} properties`).toBe(1);

      if (relSource.endsWith('/properties.cso.py')) {
        expect(elasticCount, `${relSource} pure geometry elastic`).toBe(0);
        expect(annexCount, `${relSource} pure geometry annex`).toBe(0);
      }

      if (relSource.endsWith('/beam_column_check.cso.py')) {
        expect(
          result.moduleCounts[
            'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py'
          ] ?? 0,
          `${relSource} unused web_transverse_force`,
        ).toBe(0);
        expect(Object.keys(result.rootOutputs), relSource).toEqual(
          expectedBeamColumnKeys,
        );
      }
    }
  }, 120_000);

  test('welded_i beam_check produces Pass, Fail, Applicable, and propagated Not-applicable outcomes', () => {
    const source =
      'standards/en1993/gen1/cen/assemblies/welded_i/beam_check.cso.py';

    const safeInputs = {
      applied_moment_y: 250,
      applied_shear: 180,
      applied_transverse_force: 120,
    };
    const safeVerify = verifyCase(source, safeInputs);
    expect(safeVerify.status).toBe(0);
    expect(safeVerify.parsed.checks.formulaConsistency.status).toBe('passed');
    const safeOutcomes = executeAndDeriveOutcomes(source, safeInputs);
    expect(safeOutcomes.applicability['shear-buckling-exemption']).toBe(
      'applicable',
    );
    expect(safeOutcomes.checks['shear-utilization']).toBe('pass');
    expect(safeOutcomes.checks['bending-utilization']).toBe('pass');
    expect(safeOutcomes.checks['ltb-utilization']).toBe('pass');
    expect(safeOutcomes.checks['web-transverse-force-utilization']).toBe(
      'pass',
    );
    expect(safeOutcomes.checks['governing-utilization']).toBe('pass');

    const failInputs = {
      applied_moment_y: 800,
      applied_shear: 180,
      applied_transverse_force: 120,
    };
    const failVerify = verifyCase(source, failInputs);
    expect(failVerify.status).toBe(0);
    const failOutcomes = executeAndDeriveOutcomes(source, failInputs);
    expect(failOutcomes.applicability['shear-buckling-exemption']).toBe(
      'applicable',
    );
    expect(failOutcomes.checks['bending-utilization']).toBe('fail');
    expect(failOutcomes.checks['governing-utilization']).toBe('fail');

    const naInputs = {
      section_depth: 700,
      section_width: 220,
      web_thickness: 8,
      flange_thickness: 14,
      weld_throat: 5,
      applied_moment_y: 250,
      applied_shear: 150,
      applied_transverse_force: 80,
    };
    const naVerify = verifyCase(source, naInputs);
    expect(naVerify.status).toBe(0);
    const naOutcomes = executeAndDeriveOutcomes(source, naInputs);
    expect(naOutcomes.applicability['shear-buckling-exemption']).toBe(
      'not-applicable',
    );
    expect(naOutcomes.checks['shear-utilization']).toBe('not-applicable');
    expect(naOutcomes.checks['governing-utilization']).toBe('not-applicable');
    expect(naOutcomes.checks['bending-utilization']).not.toBe('not-applicable');
  }, 120_000);

  test('welded_i beam_column_check produces Pass, Fail, Applicable, and Cl. 6.2.8 low-shear Not-applicable propagation', () => {
    const source =
      'standards/en1993/gen1/cen/assemblies/welded_i/beam_column_check.cso.py';

    const safeInputs = {
      applied_axial_force: 500,
      applied_moment_y: 85,
      applied_moment_z: 20,
      applied_shear: 120,
    };
    const safeVerify = verifyCase(source, safeInputs);
    expect(safeVerify.status).toBe(0);
    const safeOutcomes = executeAndDeriveOutcomes(source, safeInputs);
    expect(safeOutcomes.applicability['shear-buckling-exemption']).toBe(
      'applicable',
    );
    expect(safeOutcomes.applicability['low-shear-interaction']).toBe(
      'applicable',
    );
    for (const id of [
      'compression-utilization',
      'shear-utilization',
      'bending-utilization',
      'cross-section-interaction-utilization',
      'member-interaction-6-61',
      'member-interaction-6-62',
      'governing-utilization',
    ]) {
      expect(safeOutcomes.checks[id], `safe ${id}`).toBe('pass');
    }

    const failInputs = {
      applied_axial_force: 3000,
      applied_moment_y: 450,
      applied_moment_z: 150,
      applied_shear: 120,
    };
    const failVerify = verifyCase(source, failInputs);
    expect(failVerify.status).toBe(0);
    const failOutcomes = executeAndDeriveOutcomes(source, failInputs);
    expect(failOutcomes.applicability['low-shear-interaction']).toBe(
      'applicable',
    );
    expect(failOutcomes.checks['cross-section-interaction-utilization']).toBe(
      'fail',
    );
    expect(failOutcomes.checks['governing-utilization']).toBe('fail');

    const highShearInputs = {
      applied_axial_force: 500,
      applied_moment_y: 85,
      applied_moment_z: 20,
      applied_shear: 450,
    };
    const naVerify = verifyCase(source, highShearInputs);
    expect(naVerify.status).toBe(0);
    const naOutcomes = executeAndDeriveOutcomes(source, highShearInputs);
    expect(naOutcomes.applicability['low-shear-interaction']).toBe(
      'not-applicable',
    );
    expect(naOutcomes.checks['compression-utilization']).toBe('pass');
    expect(naOutcomes.checks['shear-utilization']).toBe('pass');
    for (const id of [
      'bending-utilization',
      'cross-section-interaction-utilization',
      'member-interaction-6-61',
      'member-interaction-6-62',
      'governing-utilization',
    ]) {
      expect(naOutcomes.checks[id], `high-shear ${id}`).toBe('not-applicable');
    }
  }, 120_000);

  test('html --check-layout passes across all 10 welded_i modules', () => {
    for (const relSource of WELDED_I_MODULES) {
      const outHtml = join(tempDir, `${relSource.replace(/[/.]/g, '_')}.html`);
      const res = runCso([
        'html',
        join(workCalcs, relSource),
        '--function',
        'calculate',
        '--project-root',
        workCalcs,
        '--out',
        outHtml,
        '--check-layout',
        '--no-evidence',
        '--format',
        'json',
      ]);
      const parsed = CommandReportSchema.parse(JSON.parse(res.stdout));
      expect(
        res.status,
        `${relSource} layout failed: ${JSON.stringify(parsed.diagnostics)}`,
      ).toBe(0);
      expect(parsed.ok, relSource).toBe(true);
      expect(parsed.checks.rendering.status, relSource).toBe('passed');

      if (
        relSource.endsWith('/beam_check.cso.py') ||
        relSource.endsWith('/beam_column_check.cso.py')
      ) {
        const rendered = readFileSync(outHtml, 'utf8');
        expect(rendered, relSource).toContain(
          'data-check="governing-utilization"',
        );
        expect(rendered, relSource).toContain('data-check-result="pass"');
        expect(rendered, relSource).toContain(
          'data-applicability-result="applicable"',
        );
      }
    }
  }, 240_000);
});

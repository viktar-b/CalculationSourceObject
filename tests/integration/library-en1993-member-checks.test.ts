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

const MEMBER_CHECK_MODULES = [
  'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_column_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/pfc/beam_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/pfc/beam_column_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/chs/beam_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/chs/beam_column_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/shs/beam_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/shs/beam_column_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/rhs/beam_check.cso.py',
  'standards/en1993/gen1/cen/assemblies/rhs/beam_column_check.cso.py',
] as const;

const UK_MEMBER_CHECK_MODULES = [
  'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/hot_rolled_i/beam_column_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/welded_i/beam_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/welded_i/beam_column_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/pfc/beam_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/pfc/beam_column_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/rhs/beam_check.cso.py',
  'standards/en1993/gen1/uk/assemblies/rhs/beam_column_check.cso.py',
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
    assetCount: execution.assets?.length ?? 0,
  };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-member-checks-'));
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

describe('EN 1993 composed ULS beam and beam-column design check assemblies', () => {
  test('bindings check and strict lint pass across all 10 member design check modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const relSource of [
      ...MEMBER_CHECK_MODULES,
      ...UK_MEMBER_CHECK_MODULES,
    ]) {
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

  test('all 10 assemblies follow single-call constant/property discipline and beam-column checks expose uniform return keys', () => {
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

    for (const relSource of [
      ...MEMBER_CHECK_MODULES,
      ...UK_MEMBER_CHECK_MODULES,
    ]) {
      const result = executeAndDeriveOutcomes(relSource);
      const elasticCount =
        result.moduleCounts[
          'standards/en1993/gen1/cen/clauses/material/elastic_constants.cso.py'
        ] ?? 0;
      const annexCount = Object.entries(result.moduleCounts)
        .filter(([moduleId]) => moduleId.endsWith('/national_annex.cso.py'))
        .reduce((acc, [, count]) => acc + count, 0);
      const propertiesCount = Object.entries(result.moduleCounts)
        .filter(([moduleId]) => moduleId.endsWith('/properties.cso.py'))
        .reduce((acc, [, count]) => acc + count, 0);

      expect(
        elasticCount,
        `${relSource} elastic_constants`,
      ).toBeLessThanOrEqual(1);
      expect(annexCount, `${relSource} pure CEN zero national_annex`).toBe(0);
      expect(propertiesCount, `${relSource} properties`).toBe(1);

      if (relSource.endsWith('/beam_column_check.cso.py')) {
        expect(
          result.moduleCounts[
            'standards/en1993/gen1/cen/clauses/resistance/web_transverse_force.cso.py'
          ] ?? 0,
          `${relSource} unused web_transverse_force`,
        ).toBe(0);
        expect(result.assetCount, `${relSource} diagram assets`).toBe(2);
        expect(Object.keys(result.rootOutputs), relSource).toEqual(
          expectedBeamColumnKeys,
        );
      } else {
        expect(result.assetCount, `${relSource} diagram assets`).toBe(3);
      }
    }

    // Flat sibling UK member check assemblies compose CEN properties + UK ltb_curves
    // directly without wrapping top-level CEN beam_check/beam_column_check sheets.
    for (const relSource of UK_MEMBER_CHECK_MODULES) {
      const result = executeAndDeriveOutcomes(relSource);
      const wrappedTopLevel = Object.keys(result.moduleCounts).filter(
        (moduleId) =>
          moduleId.includes('/cen/assemblies/') &&
          (moduleId.endsWith('/beam_check.cso.py') ||
            moduleId.endsWith('/beam_column_check.cso.py')),
      );
      expect(wrappedTopLevel, `${relSource} flat sibling discipline`).toEqual(
        [],
      );
      expect(
        result.moduleCounts[
          'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py'
        ] ?? 0,
        `${relSource} uk ltb_curves`,
      ).toBe(1);
      if (relSource.endsWith('/beam_column_check.cso.py')) {
        expect(Object.keys(result.rootOutputs), relSource).toEqual(
          expectedBeamColumnKeys,
        );
      }
    }
  }, 120_000);

  test('beam_check assemblies produce Pass, Fail, Applicable, and propagated Not-applicable outcomes across all 5 profiles', () => {
    const beamCases: {
      profile: string;
      source: string;
      applicabilityId: string;
      safeInputs: Record<string, number>;
      failInputs: Record<string, number>;
      notApplicableInputs: Record<string, number>;
    }[] = [
      {
        profile: 'hot_rolled_i',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_check.cso.py',
        applicabilityId: 'shear-buckling-exemption',
        safeInputs: {
          applied_moment_y: 250,
          applied_shear: 180,
          applied_transverse_force: 120,
        },
        failInputs: {
          applied_moment_y: 700,
          applied_shear: 180,
          applied_transverse_force: 120,
        },
        notApplicableInputs: {
          section_depth: 600,
          section_width: 200,
          web_thickness: 6,
          flange_thickness: 12,
          root_radius: 12,
          applied_moment_y: 250,
          applied_shear: 150,
          applied_transverse_force: 80,
        },
      },
      {
        profile: 'pfc',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/beam_check.cso.py',
        applicabilityId: 'shear-buckling-exemption',
        safeInputs: {
          applied_moment_y: 55,
          applied_shear: 100,
          applied_transverse_force: 80,
        },
        failInputs: {
          applied_moment_y: 260,
          applied_shear: 100,
          applied_transverse_force: 80,
        },
        notApplicableInputs: {
          section_depth: 500,
          section_width: 120,
          web_thickness: 6,
          flange_thickness: 14,
          root_radius: 10,
          applied_moment_y: 80,
          applied_shear: 100,
          applied_transverse_force: 50,
        },
      },
      {
        profile: 'chs',
        source: 'standards/en1993/gen1/cen/assemblies/chs/beam_check.cso.py',
        applicabilityId: 'chs-shell-shear-exemption',
        safeInputs: { applied_moment_y: 30, applied_shear: 100 },
        failInputs: { applied_moment_y: 120, applied_shear: 100 },
        notApplicableInputs: {
          outside_diameter: 508,
          wall_thickness: 5,
          applied_moment_y: 100,
          applied_shear: 100,
        },
      },
      {
        profile: 'shs',
        source: 'standards/en1993/gen1/cen/assemblies/shs/beam_check.cso.py',
        applicabilityId: 'shear-buckling-exemption',
        safeInputs: { applied_moment_y: 110, applied_shear: 180 },
        failInputs: { applied_moment_y: 350, applied_shear: 180 },
        notApplicableInputs: {
          section_depth: 400,
          wall_thickness: 6,
          applied_moment_y: 150,
          applied_shear: 100,
        },
      },
      {
        profile: 'rhs',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/beam_check.cso.py',
        applicabilityId: 'shear-buckling-exemption',
        safeInputs: { applied_moment_y: 75, applied_shear: 160 },
        failInputs: { applied_moment_y: 250, applied_shear: 160 },
        notApplicableInputs: {
          section_depth: 400,
          section_width: 200,
          wall_thickness: 6,
          applied_moment_y: 120,
          applied_shear: 150,
        },
      },
    ];

    for (const tc of beamCases) {
      // Safe: cso verify passes, all checks pass, applicability applicable
      const safeVerify = verifyCase(tc.source, tc.safeInputs);
      expect(safeVerify.status, `${tc.profile} safe verify`).toBe(0);
      expect(safeVerify.parsed.checks.formulaConsistency.status).toBe('passed');
      const safeOutcomes = executeAndDeriveOutcomes(tc.source, tc.safeInputs);
      expect(safeOutcomes.applicability[tc.applicabilityId], tc.profile).toBe(
        'applicable',
      );
      expect(safeOutcomes.checks['shear-utilization'], tc.profile).toBe('pass');
      expect(safeOutcomes.checks['bending-utilization'], tc.profile).toBe(
        'pass',
      );
      expect(safeOutcomes.checks['governing-utilization'], tc.profile).toBe(
        'pass',
      );

      // Over-utilized: cso verify still succeeds while bending & governing checks Fail
      const failVerify = verifyCase(tc.source, tc.failInputs);
      expect(failVerify.status, `${tc.profile} fail verify`).toBe(0);
      const failOutcomes = executeAndDeriveOutcomes(tc.source, tc.failInputs);
      expect(failOutcomes.applicability[tc.applicabilityId], tc.profile).toBe(
        'applicable',
      );
      expect(failOutcomes.checks['bending-utilization'], tc.profile).toBe(
        'fail',
      );
      expect(failOutcomes.checks['governing-utilization'], tc.profile).toBe(
        'fail',
      );

      // Not-applicable: applicability false propagates onto shear and governing checks
      const naVerify = verifyCase(tc.source, tc.notApplicableInputs);
      expect(naVerify.status, `${tc.profile} not-applicable verify`).toBe(0);
      const naOutcomes = executeAndDeriveOutcomes(
        tc.source,
        tc.notApplicableInputs,
      );
      expect(naOutcomes.applicability[tc.applicabilityId], tc.profile).toBe(
        'not-applicable',
      );
      expect(naOutcomes.checks['shear-utilization'], tc.profile).toBe(
        'not-applicable',
      );
      expect(naOutcomes.checks['governing-utilization'], tc.profile).toBe(
        'not-applicable',
      );
      expect(naOutcomes.checks['bending-utilization'], tc.profile).not.toBe(
        'not-applicable',
      );
    }
  }, 180_000);

  test('beam_column_check assemblies produce Pass, Fail, and Cl. 6.2.8 low-shear Not-applicable propagation across all 5 profiles', () => {
    const bcCases: {
      profile: string;
      source: string;
      safeInputs: Record<string, number>;
      failInputs: Record<string, number>;
      highShearNaInputs: Record<string, number>;
    }[] = [
      {
        profile: 'hot_rolled_i',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/beam_column_check.cso.py',
        safeInputs: {
          applied_axial_force: 500,
          applied_moment_y: 85,
          applied_moment_z: 20,
          applied_shear: 120,
        },
        failInputs: {
          applied_axial_force: 1500,
          applied_moment_y: 250,
          applied_moment_z: 75,
          applied_shear: 120,
        },
        highShearNaInputs: {
          applied_axial_force: 500,
          applied_moment_y: 85,
          applied_moment_z: 20,
          applied_shear: 450,
        },
      },
      {
        profile: 'pfc',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/beam_column_check.cso.py',
        safeInputs: {
          applied_axial_force: 140,
          applied_moment_y: 35,
          applied_moment_z: 5,
          applied_shear: 90,
        },
        failInputs: {
          applied_axial_force: 450,
          applied_moment_y: 120,
          applied_moment_z: 25,
          applied_shear: 90,
        },
        highShearNaInputs: {
          applied_axial_force: 140,
          applied_moment_y: 35,
          applied_moment_z: 5,
          applied_shear: 400,
        },
      },
      {
        profile: 'chs',
        source:
          'standards/en1993/gen1/cen/assemblies/chs/beam_column_check.cso.py',
        safeInputs: {
          applied_axial_force: 220,
          applied_moment_y: 16,
          applied_moment_z: 6,
          applied_shear: 80,
        },
        failInputs: {
          applied_axial_force: 750,
          applied_moment_y: 65,
          applied_moment_z: 30,
          applied_shear: 80,
        },
        highShearNaInputs: {
          applied_axial_force: 220,
          applied_moment_y: 16,
          applied_moment_z: 6,
          applied_shear: 300,
        },
      },
      {
        profile: 'shs',
        source:
          'standards/en1993/gen1/cen/assemblies/shs/beam_column_check.cso.py',
        safeInputs: {
          applied_axial_force: 450,
          applied_moment_y: 45,
          applied_moment_z: 20,
          applied_shear: 140,
        },
        failInputs: {
          applied_axial_force: 1800,
          applied_moment_y: 220,
          applied_moment_z: 90,
          applied_shear: 140,
        },
        highShearNaInputs: {
          applied_axial_force: 450,
          applied_moment_y: 45,
          applied_moment_z: 20,
          applied_shear: 500,
        },
      },
      {
        profile: 'rhs',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/beam_column_check.cso.py',
        safeInputs: {
          applied_axial_force: 300,
          applied_moment_y: 40,
          applied_moment_z: 10,
          applied_shear: 120,
        },
        failInputs: {
          applied_axial_force: 1200,
          applied_moment_y: 160,
          applied_moment_z: 60,
          applied_shear: 120,
        },
        highShearNaInputs: {
          applied_axial_force: 300,
          applied_moment_y: 40,
          applied_moment_z: 10,
          applied_shear: 500,
        },
      },
    ];

    for (const tc of bcCases) {
      // Safe: all checks Pass, low-shear applicability Applicable
      const safeVerify = verifyCase(tc.source, tc.safeInputs);
      expect(safeVerify.status, `${tc.profile} safe verify`).toBe(0);
      const safeOutcomes = executeAndDeriveOutcomes(tc.source, tc.safeInputs);
      expect(
        safeOutcomes.applicability['low-shear-interaction'],
        tc.profile,
      ).toBe('applicable');
      for (const id of [
        'compression-utilization',
        'shear-utilization',
        'bending-utilization',
        'cross-section-interaction-utilization',
        'member-interaction-6-61',
        'member-interaction-6-62',
        'governing-utilization',
      ]) {
        expect(safeOutcomes.checks[id], `${tc.profile} safe ${id}`).toBe(
          'pass',
        );
      }

      // Over-utilized: interaction and governing checks Fail
      const failVerify = verifyCase(tc.source, tc.failInputs);
      expect(failVerify.status, `${tc.profile} fail verify`).toBe(0);
      const failOutcomes = executeAndDeriveOutcomes(tc.source, tc.failInputs);
      expect(
        failOutcomes.applicability['low-shear-interaction'],
        tc.profile,
      ).toBe('applicable');
      expect(failOutcomes.checks['governing-utilization'], tc.profile).toBe(
        'fail',
      );
      expect(
        failOutcomes.checks['cross-section-interaction-utilization'],
        tc.profile,
      ).toBe('fail');

      // High shear (V_Ed > 0.5 V_pl,Rd): low-shear-interaction is Not applicable and
      // propagates onto bending, interaction, and governing checks while compression & shear pass
      const naVerify = verifyCase(tc.source, tc.highShearNaInputs);
      expect(naVerify.status, `${tc.profile} high-shear verify`).toBe(0);
      const naOutcomes = executeAndDeriveOutcomes(
        tc.source,
        tc.highShearNaInputs,
      );
      expect(
        naOutcomes.applicability['low-shear-interaction'],
        tc.profile,
      ).toBe('not-applicable');
      expect(naOutcomes.checks['compression-utilization'], tc.profile).toBe(
        'pass',
      );
      expect(naOutcomes.checks['shear-utilization'], tc.profile).toBe('pass');
      for (const id of [
        'bending-utilization',
        'cross-section-interaction-utilization',
        'member-interaction-6-61',
        'member-interaction-6-62',
        'governing-utilization',
      ]) {
        expect(naOutcomes.checks[id], `${tc.profile} high-shear ${id}`).toBe(
          'not-applicable',
        );
      }
    }
  }, 180_000);

  test('html --check-layout passes across all 10 assemblies with rendered check and applicability badges', () => {
    for (const relSource of [
      ...MEMBER_CHECK_MODULES,
      ...UK_MEMBER_CHECK_MODULES,
    ]) {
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

      const rendered = readFileSync(outHtml, 'utf8');
      expect(rendered, relSource).toContain(
        'data-check="governing-utilization"',
      );
      expect(rendered, relSource).toContain('data-check-result="pass"');
      expect(rendered, relSource).toContain(
        'data-applicability-result="applicable"',
      );
    }
  }, 240_000);
});

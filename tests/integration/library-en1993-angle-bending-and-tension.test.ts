import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CommandReportSchema,
  parseExecutionResponse,
  verifyExecution,
} from '@cs-object/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');
const libraryCalcs = join(repoRoot, 'library/calculations');
const python = resolvePython(repoRoot);

const ANGLE_BENDING_AND_TENSION_MODULES = [
  {
    source:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_bending.cso.py',
    propertiesModule:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/properties.cso.py',
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_bending.cso.py',
    propertiesModule:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/properties.cso.py',
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/tension.cso.py',
    propertiesModule:
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/properties.cso.py',
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/tension.cso.py',
    propertiesModule:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/properties.cso.py',
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/tension.cso.py',
    propertiesModule:
      'standards/en1993/gen1/cen/assemblies/tee_split_from_i/properties.cso.py',
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/ehs/tension.cso.py',
    propertiesModule:
      'standards/en1993/gen1/cen/assemblies/ehs/properties.cso.py',
  },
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

function executeAndVerify(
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
  expect(proc.status, `${relSource}: ${proc.stderr || proc.stdout}`).toBe(0);
  const parsed = parseExecutionResponse(JSON.parse(proc.stdout));
  expect(parsed.success, relSource).toBe(true);
  if (!parsed.success || !parsed.data.ok) {
    throw new Error(`Execution failed for ${relSource}: ${proc.stdout}`);
  }
  const execution = parsed.data.execution;
  const verified = verifyExecution({ execution });
  expect(verified.ok, JSON.stringify(verified.diagnostics)).toBe(true);
  expect(verified.checks.formulaConsistency.status).toBe('passed');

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
  return { rootOutputs, moduleCounts };
}

function expectRelClose(actual: number, expected: number, relTol = 1e-12) {
  const scale = Math.max(1, Math.abs(expected));
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(relTol * scale);
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-angle-bending-tension-'));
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

describe('EN 1993 angle effective bending and remaining tension modules', () => {
  test('bindings check and strict lint pass across all 6 new modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of ANGLE_BENDING_AND_TENSION_MODULES) {
      const lint = runCso([
        'lint',
        join(workCalcs, mod.source),
        '--project-root',
        workCalcs,
        '--strict',
        '--json',
      ]);
      expect(lint.status, `${mod.source}: ${lint.stdout}\n${lint.stderr}`).toBe(
        0,
      );
      const payload = JSON.parse(lint.stdout) as {
        ok: boolean;
        counts: { error: number; warning: number };
      };
      expect(payload.ok, mod.source).toBe(true);
      expect(payload.counts.error, mod.source).toBe(0);
      expect(payload.counts.warning, mod.source).toBe(0);
    }
  }, 60_000);

  test('single-call constant and property discipline holds across all 6 modules', () => {
    for (const mod of ANGLE_BENDING_AND_TENSION_MODULES) {
      const { moduleCounts } = executeAndVerify(mod.source);
      expect(
        moduleCounts[
          'standards/en1993/gen1/cen/clauses/material/elastic_constants.cso.py'
        ] ?? 0,
        `${mod.source} elastic_constants`,
      ).toBe(0);
      const annexCount = Object.entries(moduleCounts)
        .filter(([moduleId]) => moduleId.endsWith('/national_annex.cso.py'))
        .reduce((acc, [, count]) => acc + count, 0);
      expect(annexCount, `${mod.source} pure CEN zero national_annex`).toBe(0);
      expect(
        moduleCounts[mod.propertiesModule] ?? 0,
        `${mod.source} properties`,
      ).toBe(1);
    }
  }, 90_000);

  test('degeneracy and 2x single-angle tension symmetry invariants hold exactly', () => {
    const eaBend = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/effective_bending.cso.py',
      {
        side_length: 200,
        thickness: 10,
        root_radius: 16,
        toe_radius: 8,
        steel_grade: 355,
      },
    ).rootOutputs;
    for (const bendingAxis of [1, 2]) {
      const uaBend = executeAndVerify(
        'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_bending.cso.py',
        {
          long_leg: 200,
          short_leg: 200,
          thickness: 10,
          root_radius: 16,
          toe_radius: 8,
          steel_grade: 355,
          bending_axis: bendingAxis,
        },
      ).rootOutputs;
      expect(uaBend.tip_plastic_compressed_fraction).toBe(1);
      expect(uaBend.section_class).toBe(eaBend.section_class);
      expectRelClose(uaBend.tip_effective_area, eaBend.tip_effective_area);
      expectRelClose(
        uaBend.tip_effective_modulus,
        eaBend.tip_effective_modulus_y,
      );
      expectRelClose(uaBend.heel_effective_area, eaBend.heel_effective_area);
      expectRelClose(
        uaBend.heel_effective_modulus,
        eaBend.heel_effective_modulus_y,
      );
      expectRelClose(
        uaBend.effective_second_moment,
        eaBend.effective_second_moment_y,
      );
      expectRelClose(uaBend.effective_modulus, eaBend.effective_modulus_y);
    }

    const b2bEaBend = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/effective_bending.cso.py',
      {
        side_length: 200,
        thickness: 10,
        root_radius: 16,
        toe_radius: 8,
        angle_spacing: 10,
        steel_grade: 355,
      },
    ).rootOutputs;
    for (const orientation of [1, 2]) {
      const b2bUaBend = executeAndVerify(
        'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_bending.cso.py',
        {
          long_leg: 200,
          short_leg: 200,
          thickness: 10,
          root_radius: 16,
          toe_radius: 8,
          angle_spacing: 10,
          angle_orientation: orientation,
          steel_grade: 355,
        },
      ).rootOutputs;
      expect(b2bUaBend.stem_sc_plastic_compressed_fraction).toBe(1);
      expect(b2bUaBend.section_class).toBe(b2bEaBend.section_class);
      expectRelClose(
        b2bUaBend.stem_sc_effective_modulus,
        b2bEaBend.stem_sc_effective_modulus,
      );
      expectRelClose(
        b2bUaBend.flange_fc_effective_modulus,
        b2bEaBend.flange_fc_effective_modulus,
      );
      expectRelClose(
        b2bUaBend.effective_second_moment_y,
        b2bEaBend.effective_second_moment_y,
      );
      expectRelClose(
        b2bUaBend.effective_modulus_y,
        b2bEaBend.effective_modulus_y,
      );
    }

    for (const boltCount of [1, 2, 3]) {
      const singleEa = executeAndVerify(
        'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        {
          side_length: 100,
          thickness: 10,
          root_radius: 12,
          toe_radius: 6,
          steel_grade: 355,
          bolt_count: boltCount,
          hole_diameter: 22,
          edge_distance_e2: 40,
          bolt_pitch_p1: 75,
        },
      ).rootOutputs;
      const pairEa = executeAndVerify(
        'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/tension.cso.py',
        {
          side_length: 100,
          thickness: 10,
          root_radius: 12,
          toe_radius: 6,
          angle_spacing: 10,
          steel_grade: 355,
          connection_mode: 2,
          bolt_count: boltCount,
          hole_diameter: 22,
          edge_distance_e2: 40,
          bolt_pitch_p1: 75,
        },
      ).rootOutputs;
      expectRelClose(pairEa.area, 2.0 * singleEa.area);
      expectRelClose(pairEa.net_area, 2.0 * singleEa.net_area);
      expectRelClose(
        pairEa.connection_ultimate_resistance,
        2.0 * singleEa.single_leg_ultimate_resistance,
      );
      expectRelClose(
        pairEa.tension_resistance,
        2.0 * singleEa.tension_resistance,
      );
    }

    for (const leg of [1, 2]) {
      const singleUa = executeAndVerify(
        'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        {
          long_leg: 150,
          short_leg: 90,
          thickness: 12,
          root_radius: 12,
          toe_radius: 6,
          steel_grade: 355,
          connected_leg: leg,
          bolt_count: 2,
          hole_diameter: 22,
          edge_distance_e2: 35,
          bolt_pitch_p1: 75,
        },
      ).rootOutputs;
      const pairUa = executeAndVerify(
        'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/tension.cso.py',
        {
          long_leg: 150,
          short_leg: 90,
          thickness: 12,
          root_radius: 12,
          toe_radius: 6,
          angle_spacing: 10,
          angle_orientation: leg,
          steel_grade: 355,
          connection_mode: 2,
          bolt_count: 2,
          hole_diameter: 22,
          edge_distance_e2: 35,
          bolt_pitch_p1: 75,
        },
      ).rootOutputs;
      expectRelClose(
        pairUa.effective_net_area,
        2.0 * singleUa.effective_net_area,
      );
      expectRelClose(
        pairUa.tension_resistance,
        2.0 * singleUa.tension_resistance,
      );
    }

    const chsTens = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/chs/tension.cso.py',
      {
        outside_diameter: 200,
        wall_thickness: 10,
        manufacturing_process: 1,
        steel_grade: 355,
        delivery_condition: 1,
        gamma_m2: 1.25,
        net_area_ratio: 0.8,
      },
    ).rootOutputs;
    const ehsTens = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/ehs/tension.cso.py',
      {
        major_outer_diameter: 200,
        minor_outer_diameter: 200,
        wall_thickness: 10,
        manufacturing_process: 1,
        steel_grade: 355,
        delivery_condition: 1,
        gamma_m2: 1.25,
        net_area_ratio: 0.8,
      },
    ).rootOutputs;
    expectRelClose(ehsTens.area, chsTens.area);
    expectRelClose(ehsTens.net_area, chsTens.net_area);
    expectRelClose(
      ehsTens.plastic_tension_resistance,
      chsTens.plastic_tension_resistance,
    );
    expectRelClose(
      ehsTens.ultimate_tension_resistance,
      chsTens.ultimate_tension_resistance,
    );
    expectRelClose(ehsTens.tension_resistance, chsTens.tension_resistance);
  }, 120_000);

  test('Table 5.2 alpha classification, true psi_tip > 0 toe-clipping, and Cl. 6.2.3(2)(a) welded tension regressions hold', () => {
    const ua150x75 = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_bending.cso.py',
      {
        long_leg: 150,
        short_leg: 75,
        thickness: 15,
        root_radius: 12,
        toe_radius: 6,
        steel_grade: 355,
        bending_axis: 1,
      },
    ).rootOutputs;
    expect(ua150x75.section_class_tip).toBe(1);
    expect(ua150x75.section_class).toBe(1);
    expectRelClose(ua150x75.tip_plastic_compressed_fraction, 0.862033, 1e-4);

    const b2b150x75 = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_bending.cso.py',
      {
        long_leg: 150,
        short_leg: 75,
        thickness: 15,
        root_radius: 12,
        toe_radius: 6,
        angle_spacing: 10,
        angle_orientation: 1,
        steel_grade: 355,
      },
    ).rootOutputs;
    expect(b2b150x75.stem_sc_class).toBe(1);
    expect(b2b150x75.section_class).toBe(1);
    expectRelClose(
      b2b150x75.stem_sc_plastic_compressed_fraction,
      ua150x75.tip_plastic_compressed_fraction,
    );

    const ua150x90 = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_bending.cso.py',
      {
        long_leg: 150,
        short_leg: 90,
        thickness: 15,
        root_radius: 12,
        toe_radius: 6,
        steel_grade: 355,
        bending_axis: 1,
      },
    ).rootOutputs;
    expect(ua150x90.section_class_tip).toBe(2);
    expect(ua150x90.section_class).toBe(2);
    expectRelClose(ua150x90.tip_plastic_compressed_fraction, 0.923009, 1e-4);

    const b2b150x90 = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_bending.cso.py',
      {
        long_leg: 150,
        short_leg: 90,
        thickness: 15,
        root_radius: 12,
        toe_radius: 6,
        angle_spacing: 10,
        angle_orientation: 1,
        steel_grade: 355,
      },
    ).rootOutputs;
    expect(b2b150x90.stem_sc_class).toBe(2);
    expect(b2b150x90.section_class).toBe(2);
    expectRelClose(
      b2b150x90.stem_sc_plastic_compressed_fraction,
      ua150x90.tip_plastic_compressed_fraction,
    );

    const uaPsiPos = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_bending.cso.py',
      {
        long_leg: 300,
        short_leg: 120,
        thickness: 6,
        root_radius: 15,
        toe_radius: 6,
        steel_grade: 460,
        en10025_part: 4,
        bending_axis: 2,
      },
    ).rootOutputs;
    expect(uaPsiPos.section_class_tip).toBe(4);
    expect(uaPsiPos.section_class_heel).toBe(4);
    expect(uaPsiPos.tip_stress_ratio).toBeGreaterThan(0);
    expectRelClose(uaPsiPos.tip_effective_area, 2269.98, 1e-4);
    expectRelClose(uaPsiPos.tip_effective_modulus, 6485.8, 1e-4);

    const b2bPsiPos = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_bending.cso.py',
      {
        long_leg: 300,
        short_leg: 120,
        thickness: 6,
        root_radius: 15,
        toe_radius: 6,
        angle_spacing: 10,
        angle_orientation: 2,
        steel_grade: 460,
        en10025_part: 4,
      },
    ).rootOutputs;
    expect(b2bPsiPos.stem_sc_class).toBe(4);
    expect(b2bPsiPos.stem_sc_stress_ratio).toBeGreaterThan(0);
    expectRelClose(b2bPsiPos.stem_sc_stress_ratio, uaPsiPos.tip_stress_ratio);
    expectRelClose(
      b2bPsiPos.stem_sc_effective_area,
      2.0 * uaPsiPos.tip_effective_area,
    );
    expectRelClose(
      b2bPsiPos.stem_sc_effective_modulus,
      2.0 * uaPsiPos.tip_effective_modulus,
    );

    const b2bEaWeldedCen = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_equal_angles/tension.cso.py',
      {
        side_length: 100,
        thickness: 10,
        root_radius: 12,
        toe_radius: 6,
        angle_spacing: 10,
        steel_grade: 355,
        gamma_m2: 1.25,
        connection_mode: 3,
      },
    ).rootOutputs;
    expectRelClose(
      b2bEaWeldedCen.tension_resistance,
      b2bEaWeldedCen.plastic_tension_resistance,
    );
    expect(b2bEaWeldedCen.tension_resistance).toBeGreaterThan(
      b2bEaWeldedCen.ultimate_tension_resistance,
    );

    const b2bUaWeldedCenEqual = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/tension.cso.py',
      {
        long_leg: 100,
        short_leg: 100,
        thickness: 10,
        root_radius: 12,
        toe_radius: 6,
        angle_spacing: 10,
        angle_orientation: 1,
        steel_grade: 355,
        gamma_m2: 1.25,
        connection_mode: 3,
      },
    ).rootOutputs;
    expectRelClose(
      b2bUaWeldedCenEqual.tension_resistance,
      b2bEaWeldedCen.tension_resistance,
    );

    const b2bUaWeldedCen = executeAndVerify(
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/tension.cso.py',
      {
        long_leg: 150,
        short_leg: 90,
        thickness: 10,
        root_radius: 12,
        toe_radius: 6,
        angle_spacing: 10,
        angle_orientation: 1,
        steel_grade: 355,
        gamma_m2: 1.25,
        connection_mode: 3,
      },
    ).rootOutputs;
    expectRelClose(
      b2bUaWeldedCen.tension_resistance,
      b2bUaWeldedCen.plastic_tension_resistance,
    );
    expect(b2bUaWeldedCen.tension_resistance).toBeGreaterThan(
      b2bUaWeldedCen.ultimate_tension_resistance,
    );
  }, 120_000);

  test('html --check-layout passes across all 6 new modules', () => {
    for (const mod of ANGLE_BENDING_AND_TENSION_MODULES) {
      const outHtml = join(
        tempDir,
        `${mod.source.replaceAll('/', '_').replace('.cso.py', '.html')}`,
      );
      const res = runCso([
        'html',
        join(workCalcs, mod.source),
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
        `${mod.source} layout failed: ${JSON.stringify(parsed.diagnostics)}`,
      ).toBe(0);
      expect(parsed.ok, mod.source).toBe(true);
      expect(parsed.checks.rendering.status, mod.source).toBe('passed');
    }
  }, 180_000);
});

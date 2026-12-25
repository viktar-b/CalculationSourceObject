import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CommandReportSchema } from '@cs-object/core';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { resolvePython } from '../../scripts/resolve-python.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const cli = join(repoRoot, 'packages/cso-cli/dist/cli.js');
const libraryCalcs = join(repoRoot, 'library/calculations');
const python = resolvePython(repoRoot);

const REMAINING_PROFILE_MODULES = [
  {
    source:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/unequal_angle/compression_one_leg.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/compression_one_leg.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/properties.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/compression.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/ehs/effective_compression.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/ehs/compression.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/ehs/bending.cso.py',
    composed: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
    composed: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/pfc/compression_web_connected.cso.py',
    composed: true,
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

function verifyCase(
  relSource: string,
  inputs: Record<string, number> = {},
  _composed = true,
) {
  const inputArgs = Object.entries(inputs).flatMap(([key, value]) => [
    '--input',
    `${key}=${value}`,
  ]);
  const rootArgs = ['--project-root', workCalcs];
  const res = runCso([
    'verify',
    join(workCalcs, relSource),
    '--function',
    'calculate',
    ...rootArgs,
    ...inputArgs,
    '--format',
    'json',
  ]);
  const parsed = CommandReportSchema.parse(JSON.parse(res.stdout));
  return { status: res.status, stderr: res.stderr, parsed };
}

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-remaining-profiles-'));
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

describe('EN 1993 remaining profiles compile-first and physics-invariant checks', () => {
  test('bindings check and strict lint pass across all 15 new and updated modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of REMAINING_PROFILE_MODULES) {
      const rootArgs = mod.composed ? ['--project-root', workCalcs] : [];
      const lint = runCso([
        'lint',
        join(workCalcs, mod.source),
        ...rootArgs,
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
  }, 90_000);

  test('multi-branch cso verify passes across all branches of every new and updated module', () => {
    const validCases: {
      label: string;
      source: string;
      composed?: boolean;
      inputs?: Record<string, number>;
    }[] = [
      // unequal_angle
      {
        label: 'unequal_angle properties default',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/properties.cso.py',
      },
      {
        label: 'unequal_angle properties equal-leg limit (zero fillets)',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/properties.cso.py',
        inputs: {
          long_leg: 100,
          short_leg: 100,
          thickness: 10,
          root_radius: 0,
          toe_radius: 0,
        },
      },
      {
        label: 'unequal_angle eff_comp Class 3 S275',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 100,
          short_leg: 65,
          thickness: 10,
          root_radius: 10,
          toe_radius: 5,
          steel_grade: 275,
        },
      },
      {
        label: 'unequal_angle eff_comp Class 4 S460 EN 10025-4',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/effective_compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 200,
          short_leg: 100,
          thickness: 10,
          root_radius: 15,
          toe_radius: 7.5,
          steel_grade: 460,
          en10025_part: 4,
        },
      },
      {
        label: 'unequal_angle compression Class 3 CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 100,
          short_leg: 65,
          thickness: 10,
          root_radius: 10,
          toe_radius: 5,
          gamma_m1: 1.0,
        },
      },
      {
        label: 'unequal_angle compression Class 4 DIN gamma_M1=1.1',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 200,
          short_leg: 100,
          thickness: 10,
          root_radius: 15,
          toe_radius: 7.5,
          steel_grade: 355,
          gamma_m1: 1.1,
          buckling_length_u: 3000,
          buckling_length_v: 1500,
        },
      },
      {
        label: 'unequal_angle compression_one_leg Class 3 CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/compression_one_leg.cso.py',
        composed: true,
        inputs: {
          long_leg: 100,
          short_leg: 65,
          thickness: 10,
          root_radius: 10,
          toe_radius: 5,
          gamma_m1: 1.0,
        },
      },
      {
        label: 'unequal_angle compression_one_leg Class 4 DIN gamma_M1=1.1',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/compression_one_leg.cso.py',
        composed: true,
        inputs: {
          long_leg: 200,
          short_leg: 100,
          thickness: 10,
          root_radius: 15,
          toe_radius: 7.5,
          gamma_m1: 1.1,
        },
      },
      {
        label: 'unequal_angle tension 1 bolt long leg',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: { connected_leg: 1, bolt_count: 1, edge_distance_e2: 40 },
      },
      {
        label: 'unequal_angle tension 2 bolts low pitch short leg',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: {
          connected_leg: 2,
          bolt_count: 2,
          hole_diameter: 22,
          bolt_pitch_p1: 50,
        },
      },
      {
        label: 'unequal_angle tension 2 bolts mid pitch',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: {
          connected_leg: 1,
          bolt_count: 2,
          hole_diameter: 22,
          bolt_pitch_p1: 80,
        },
      },
      {
        label: 'unequal_angle tension 1 bolt long leg with narrow short leg',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: {
          long_leg: 150,
          short_leg: 50,
          thickness: 10,
          root_radius: 8,
          toe_radius: 4,
          connected_leg: 1,
          bolt_count: 1,
          hole_diameter: 42,
          edge_distance_e2: 60,
        },
      },
      {
        label: 'unequal_angle tension 3 bolts high pitch CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: {
          connected_leg: 1,
          bolt_count: 3,
          hole_diameter: 22,
          bolt_pitch_p1: 120,
          gamma_m2: 1.25,
        },
      },
      // equal_leg_angle completions
      {
        label: 'equal_leg_angle compression_one_leg Class 3 CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/compression_one_leg.cso.py',
        composed: true,
        inputs: {
          side_length: 100,
          thickness: 12,
          root_radius: 12,
          toe_radius: 6,
        },
      },
      {
        label: 'equal_leg_angle compression_one_leg Class 4 DIN gamma_M1=1.1',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/compression_one_leg.cso.py',
        composed: true,
        inputs: {
          side_length: 150,
          thickness: 10,
          root_radius: 16,
          toe_radius: 8,
          gamma_m1: 1.1,
        },
      },
      {
        label: 'equal_leg_angle tension 1 bolt',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        composed: true,
        inputs: { bolt_count: 1, hole_diameter: 22, edge_distance_e2: 40 },
      },
      {
        label: 'equal_leg_angle tension 2 bolts interpolated',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        composed: true,
        inputs: { bolt_count: 2, hole_diameter: 22, bolt_pitch_p1: 80 },
      },
      {
        label: 'equal_leg_angle tension 3 bolts low pitch',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        composed: true,
        inputs: { bolt_count: 3, hole_diameter: 22, bolt_pitch_p1: 50 },
      },
      // back_to_back_unequal_angles
      {
        label: '2L unequal properties long legs back-to-back',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/properties.cso.py',
        inputs: { angle_orientation: 1, angle_spacing: 10 },
      },
      {
        label: '2L unequal properties short legs back-to-back',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/properties.cso.py',
        inputs: { angle_orientation: 2, angle_spacing: 0 },
      },
      {
        label: '2L unequal eff_comp Class 3 long back-to-back',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 100,
          short_leg: 65,
          thickness: 10,
          root_radius: 10,
          toe_radius: 5,
          angle_orientation: 1,
        },
      },
      {
        label: '2L unequal eff_comp Class 4 short back-to-back',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/effective_compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 200,
          short_leg: 100,
          thickness: 10,
          root_radius: 15,
          toe_radius: 7.5,
          angle_orientation: 2,
          steel_grade: 355,
        },
      },
      {
        label: '2L unequal compression long back-to-back CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/compression.cso.py',
        composed: true,
        inputs: { angle_orientation: 1, gamma_m1: 1.0 },
      },
      {
        label:
          '2L unequal compression short back-to-back Class 4 DIN gamma_M1=1.1',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/compression.cso.py',
        composed: true,
        inputs: {
          long_leg: 200,
          short_leg: 100,
          thickness: 10,
          root_radius: 15,
          toe_radius: 7.5,
          angle_orientation: 2,
          gamma_m1: 1.1,
        },
      },
      // ehs completions
      {
        label: 'ehs eff_comp Class 1 hot-finished',
        source:
          'standards/en1993/gen1/cen/assemblies/ehs/effective_compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 200,
          minor_outer_diameter: 100,
          wall_thickness: 12.5,
          steel_grade: 355,
        },
      },
      {
        label: 'ehs eff_comp Class 2',
        source:
          'standards/en1993/gen1/cen/assemblies/ehs/effective_compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 300,
          minor_outer_diameter: 150,
          wall_thickness: 14,
          steel_grade: 355,
        },
      },
      {
        label: 'ehs eff_comp Class 3',
        source:
          'standards/en1993/gen1/cen/assemblies/ehs/effective_compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 300,
          minor_outer_diameter: 150,
          wall_thickness: 11,
          steel_grade: 355,
        },
      },
      {
        label: 'ehs eff_comp Class 4 short shell',
        source:
          'standards/en1993/gen1/cen/assemblies/ehs/effective_compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 400,
          minor_outer_diameter: 200,
          wall_thickness: 6,
          shell_length: 80,
          fabrication_quality: 25,
          steel_grade: 355,
        },
      },
      {
        label: 'ehs eff_comp Class 4 long shell BC1',
        source:
          'standards/en1993/gen1/cen/assemblies/ehs/effective_compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 400,
          minor_outer_diameter: 200,
          wall_thickness: 6,
          shell_length: 12000,
          boundary_condition_factor: 6,
          fabrication_quality: 40,
          steel_grade: 355,
        },
      },
      {
        label: 'ehs compression hot-finished S460 curve a0',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 250,
          minor_outer_diameter: 125,
          wall_thickness: 12,
          manufacturing_process: 1,
          steel_grade: 460,
          delivery_condition: 2,
        },
      },
      {
        label: 'ehs compression cold-formed Class 4 curve c',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/compression.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 400,
          minor_outer_diameter: 200,
          wall_thickness: 6,
          manufacturing_process: 2,
          steel_grade: 355,
          gamma_m1_shell: 1.1,
        },
      },
      {
        label: 'ehs bending major y-y high aspect ratio (h/b > 1.357)',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/bending.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 300,
          minor_outer_diameter: 150,
          wall_thickness: 8,
          bending_axis: 1,
          rho_v: 0.2,
        },
      },
      {
        label: 'ehs bending major y-y low aspect ratio (h/b <= 1.357)',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/bending.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 220,
          minor_outer_diameter: 180,
          wall_thickness: 6,
          bending_axis: 1,
        },
      },
      {
        label: 'ehs bending minor z-z Class 4',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/bending.cso.py',
        composed: true,
        inputs: {
          major_outer_diameter: 400,
          minor_outer_diameter: 200,
          wall_thickness: 6,
          bending_axis: 2,
          gamma_m1_shell: 1.1,
        },
      },
      // rhs minor-axis z-z effective bending
      {
        label: 'rhs eff_bending default major y-y Class 1',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
        composed: true,
      },
      {
        label: 'rhs eff_bending major y-y Class 4',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
        composed: true,
        inputs: {
          section_depth: 300,
          section_width: 200,
          wall_thickness: 4,
          bending_axis: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'rhs eff_bending minor z-z Class 4 cold-formed',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
        composed: true,
        inputs: {
          section_depth: 300,
          section_width: 150,
          wall_thickness: 5,
          manufacturing_process: 2,
          bending_axis: 2,
          steel_grade: 355,
        },
      },
      // pfc web-connected compression
      {
        label: 'pfc web-connected compression Class 1-2 CEN',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/compression_web_connected.cso.py',
        composed: true,
        inputs: {
          section_depth: 300,
          section_width: 90,
          web_thickness: 9,
          flange_thickness: 15.5,
          root_radius: 12,
          steel_grade: 355,
        },
      },
      {
        label:
          'pfc web-connected compression Class 4 slender web DIN gamma_M1=1.1',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/compression_web_connected.cso.py',
        composed: true,
        inputs: {
          section_depth: 430,
          section_width: 100,
          web_thickness: 6,
          flange_thickness: 12,
          root_radius: 12,
          steel_grade: 460,
          en10025_part: 3,
          gamma_m1: 1.1,
        },
      },
      {
        label: 'pfc web-connected compression Class 4 thin flange S460',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/compression_web_connected.cso.py',
        composed: true,
        inputs: {
          section_depth: 300,
          section_width: 150,
          web_thickness: 12,
          flange_thickness: 8,
          root_radius: 12,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
    ];

    for (const item of validCases) {
      const { status, stderr, parsed } = verifyCase(
        item.source,
        item.inputs,
        item.composed ?? false,
      );
      expect(status, `${item.label}: ${stderr}`).toBe(0);
      expect(parsed.ok, item.label).toBe(true);
      expect(parsed.checks.formulaConsistency.status, item.label).toBe(
        'passed',
      );
    }
  }, 180_000);

  test('invalid inputs are rejected cleanly by bounds, Literal, and assert guards', () => {
    const invalidCases: {
      label: string;
      source: string;
      composed?: boolean;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'unequal_angle long_leg < short_leg',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/properties.cso.py',
        inputs: { long_leg: 80, short_leg: 100, thickness: 10 },
      },
      {
        label: 'unequal_angle tension e_2 <= 0.5 d_0',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: { hole_diameter: 22, edge_distance_e2: 11 },
      },
      {
        label: 'unequal_angle tension short leg e_2 >= short_leg',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: {
          long_leg: 150,
          short_leg: 90,
          thickness: 12,
          connected_leg: 2,
          bolt_count: 1,
          hole_diameter: 22,
          edge_distance_e2: 120,
        },
      },
      {
        label: 'unequal_angle tension short leg hole_diameter >= short_leg - t',
        source:
          'standards/en1993/gen1/cen/assemblies/unequal_angle/tension.cso.py',
        composed: true,
        inputs: {
          long_leg: 150,
          short_leg: 50,
          thickness: 10,
          root_radius: 8,
          toe_radius: 4,
          connected_leg: 2,
          bolt_count: 1,
          hole_diameter: 42,
          edge_distance_e2: 30,
        },
      },
      {
        label: 'equal_leg_angle tension invalid bolt_count',
        source:
          'standards/en1993/gen1/cen/assemblies/equal_leg_angle/tension.cso.py',
        composed: true,
        inputs: { bolt_count: 4 },
      },
      {
        label: '2L unequal compression spacing > 3 t_t',
        source:
          'standards/en1993/gen1/cen/assemblies/back_to_back_unequal_angles/compression.cso.py',
        composed: true,
        inputs: { thickness: 10, angle_spacing: 35 },
      },
      {
        label: 'ehs bending major < minor diameter',
        source: 'standards/en1993/gen1/cen/assemblies/ehs/bending.cso.py',
        composed: true,
        inputs: { major_outer_diameter: 150, minor_outer_diameter: 200 },
      },
      {
        label: 'rhs effective_bending invalid bending_axis',
        source:
          'standards/en1993/gen1/cen/assemblies/rhs/effective_bending.cso.py',
        composed: true,
        inputs: { bending_axis: 3 },
      },
      {
        label: 'pfc web-connected S420 with EN 10025-2',
        source:
          'standards/en1993/gen1/cen/assemblies/pfc/compression_web_connected.cso.py',
        composed: true,
        inputs: { steel_grade: 420, en10025_part: 2 },
      },
    ];

    for (const item of invalidCases) {
      const { status, parsed } = verifyCase(
        item.source,
        item.inputs,
        item.composed ?? false,
      );
      expect(status, item.label).not.toBe(0);
      expect(parsed.ok, item.label).toBe(false);
    }
  }, 60_000);

  test('non-duplicative physics invariants and degenerate limits hold across all new and updated modules', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.properties import calculate as eq_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.effective_compression import calculate as eq_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.compression import calculate as eq_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.compression_one_leg import calculate as eq_bb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.equal_leg_angle.tension import calculate as eq_tens
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.properties import calculate as uneq_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.effective_compression import calculate as uneq_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.compression import calculate as uneq_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.compression_one_leg import calculate as uneq_bb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.unequal_angle.tension import calculate as uneq_tens
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_equal_angles.compression import calculate as eq_2l_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.properties import calculate as uneq_2l_props
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.effective_compression import calculate as uneq_2l_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.back_to_back_unequal_angles.compression import calculate as uneq_2l_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.effective_compression import calculate as chs_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.compression import calculate as chs_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.bending_ltb import calculate as chs_bend
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.effective_compression import calculate as ehs_ec
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.compression import calculate as ehs_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.ehs.bending import calculate as ehs_bend
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.effective_bending import calculate as rhs_eb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.compression import calculate as pfc_comp
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.compression_web_connected import calculate as pfc_web

# 1. Degenerate limit: unequal_angle(h=b) == equal_leg_angle(h)
leg, t, r1, r2 = 150.0, 10.0, 16.0, 8.0
ep = eq_props(side_length=leg, thickness=t, root_radius=r1, toe_radius=r2)
up = uneq_props(long_leg=leg, short_leg=leg, thickness=t, root_radius=r1, toe_radius=r2)
assert math.isclose(up["area"], ep["area"], rel_tol=1e-12)
assert math.isclose(up["centroid_y"], ep["centroid_distance"], rel_tol=1e-12)
assert math.isclose(up["centroid_z"], ep["centroid_distance"], rel_tol=1e-12)
assert math.isclose(up["second_moment_y"], ep["second_moment_y"], rel_tol=1e-12)
assert math.isclose(up["second_moment_z"], ep["second_moment_y"], rel_tol=1e-12)
assert math.isclose(up["second_moment_u"], ep["second_moment_u"], rel_tol=1e-12)
assert math.isclose(up["second_moment_v"], ep["second_moment_v"], rel_tol=1e-12)
assert math.isclose(up["radius_of_gyration_u"], ep["radius_of_gyration_u"], rel_tol=1e-12)
assert math.isclose(up["radius_of_gyration_v"], ep["radius_of_gyration_v"], rel_tol=1e-12)
assert math.isclose(up["elastic_modulus_u"], ep["elastic_modulus_u"], rel_tol=1e-12)
assert math.isclose(up["elastic_modulus_v"], ep["elastic_modulus_v"], rel_tol=1e-12)
assert math.isclose(up["torsional_constant"], ep["torsional_constant"], rel_tol=1e-12)
assert math.isclose(up["principal_axis_angle_deg"], 45.0, abs_tol=1e-12)
assert abs(up["shear_centre_v"]) < 1e-11

eec = eq_ec(side_length=leg, thickness=t, root_radius=r1, toe_radius=r2, steel_grade=355)
uec = uneq_ec(long_leg=leg, short_leg=leg, thickness=t, root_radius=r1, toe_radius=r2, steel_grade=355)
assert uec["section_class"] == eec["section_class"]
assert math.isclose(uec["effective_area"], eec["effective_area"], rel_tol=1e-12)

ecmp = eq_comp(side_length=leg, thickness=t, root_radius=r1, toe_radius=r2, steel_grade=355, buckling_length_u=2000.0, buckling_length_v=2000.0, buckling_length_t=2000.0)
ucmp = uneq_comp(long_leg=leg, short_leg=leg, thickness=t, root_radius=r1, toe_radius=r2, steel_grade=355, buckling_length_u=2000.0, buckling_length_v=2000.0, buckling_length_t=2000.0)
assert math.isclose(ucmp["governing_buckling_resistance"], ecmp["governing_buckling_resistance"], rel_tol=1e-11)

ebb = eq_bb(side_length=leg, thickness=t, root_radius=r1, toe_radius=r2, buckling_length_v=2200.0, buckling_length_y=2200.0, buckling_length_z=2200.0)
ubb = uneq_bb(long_leg=leg, short_leg=leg, thickness=t, root_radius=r1, toe_radius=r2, buckling_length_v=2200.0, buckling_length_y=2200.0, buckling_length_z=2200.0)
assert math.isclose(ubb["governing_buckling_resistance"], ebb["governing_buckling_resistance"], rel_tol=1e-12)

et = eq_tens(side_length=leg, thickness=t, root_radius=r1, toe_radius=r2, bolt_count=2, hole_diameter=22.0, bolt_pitch_p1=75.0)
for conn_leg in (1, 2):
    ut = uneq_tens(long_leg=leg, short_leg=leg, thickness=t, root_radius=r1, toe_radius=r2, connected_leg=conn_leg, bolt_count=2, hole_diameter=22.0, bolt_pitch_p1=75.0)
    assert math.isclose(ut["tension_resistance"], et["tension_resistance"], rel_tol=1e-12)

# 2. Degenerate limit: back_to_back_unequal_angles(h=b) == back_to_back_equal_angles(h)
e2l = eq_2l_comp(side_length=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, buckling_length_y=2500.0, buckling_length_z=2500.0, buckling_length_t=2500.0)
for orientation in (1, 2):
    u2l = uneq_2l_comp(long_leg=100.0, short_leg=100.0, thickness=10.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, angle_orientation=orientation, buckling_length_y=2500.0, buckling_length_z=2500.0, buckling_length_t=2500.0)
    assert math.isclose(u2l["area"], e2l["area"], rel_tol=1e-12)
    assert math.isclose(u2l["effective_area"], e2l["effective_area"], rel_tol=1e-12)
    assert math.isclose(u2l["governing_buckling_resistance"], e2l["governing_buckling_resistance"], rel_tol=1e-12)

# Orientation invariance of gross area and torsional constant for unequal 2L
p2l_1 = uneq_2l_props(long_leg=150.0, short_leg=90.0, thickness=12.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, angle_orientation=1)
p2l_2 = uneq_2l_props(long_leg=150.0, short_leg=90.0, thickness=12.0, root_radius=12.0, toe_radius=6.0, angle_spacing=10.0, angle_orientation=2)
assert math.isclose(p2l_1["area"], p2l_2["area"], rel_tol=1e-12)
assert math.isclose(p2l_1["torsional_constant"], p2l_2["torsional_constant"], rel_tol=1e-12)
assert p2l_1["second_moment_y"] > p2l_2["second_moment_y"]
assert p2l_2["second_moment_z"] > p2l_1["second_moment_z"]

# 3. Degenerate limit: EHS(a=b) == CHS across Class 1 and Class 4 (D_e == D, A_eff, N_b,Rd, M_c,Rd)
for d, wt in ((168.3, 6.3), (406.4, 4.0)):
    cc_ec = chs_ec(outside_diameter=d, wall_thickness=wt, steel_grade=355, shell_length=4000.0)
    ec_ec = ehs_ec(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=wt, steel_grade=355, shell_length=4000.0)
    assert math.isclose(ec_ec["equivalent_diameter"], d, rel_tol=1e-12)
    assert ec_ec["section_class"] == cc_ec["section_class"]
    assert math.isclose(ec_ec["effective_area"], cc_ec["effective_area"], rel_tol=1e-12)

    cc_cmp = chs_comp(outside_diameter=d, wall_thickness=wt, steel_grade=355, buckling_length=4000.0, buckling_length_t=4000.0)
    ec_cmp = ehs_comp(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=wt, steel_grade=355, buckling_length_y=4000.0, buckling_length_z=4000.0, buckling_length_t=4000.0)
    assert math.isclose(ec_cmp["shell_buckling_resistance"], cc_cmp["shell_buckling_resistance"], rel_tol=1e-12)
    assert math.isclose(ec_cmp["compression_resistance"], cc_cmp["compression_resistance"], rel_tol=1e-12)
    assert math.isclose(ec_cmp["buckling_resistance"], cc_cmp["buckling_resistance"], rel_tol=1e-12)
    assert math.isclose(ec_cmp["governing_compression_resistance"], cc_cmp["governing_compression_resistance"], rel_tol=1e-12)

    cc_bnd = chs_bend(outside_diameter=d, wall_thickness=wt, steel_grade=355, shell_length=3000.0)
    for axis in (1, 2):
        ec_bnd = ehs_bend(major_outer_diameter=d, minor_outer_diameter=d, wall_thickness=wt, steel_grade=355, bending_axis=axis, shell_length=3000.0)
        assert math.isclose(ec_bnd["equivalent_diameter"], d, rel_tol=1e-12)
        assert ec_bnd["section_class"] == cc_bnd["section_class"]
        assert math.isclose(ec_bnd["bending_resistance"], cc_bnd["bending_resistance"], rel_tol=1e-12)

# 4. Physical bounds & monotonicity: A_eff <= A, N_b,Rd <= N_c,Rd, length monotonicity
prev_nb = float("inf")
for L in (800.0, 2000.0, 4000.0):
    u = uneq_comp(long_leg=200.0, short_leg=100.0, thickness=10.0, root_radius=15.0, toe_radius=7.5, buckling_length_u=L, buckling_length_v=L, buckling_length_t=L)
    assert 0 < u["effective_area"] <= u["area"]
    assert 0 < u["governing_buckling_resistance"] <= u["compression_resistance"] + 1e-9
    assert u["governing_buckling_resistance"] <= prev_nb + 1e-9
    prev_nb = u["governing_buckling_resistance"]

u2l_ec4 = uneq_2l_ec(long_leg=200.0, short_leg=100.0, thickness=10.0, root_radius=15.0, toe_radius=7.5, steel_grade=355)
assert u2l_ec4["section_class"] == 4
assert 0 < u2l_ec4["effective_area"] < u2l_ec4["area"]

ehs4 = ehs_comp(major_outer_diameter=400.0, minor_outer_diameter=200.0, wall_thickness=6.0, steel_grade=355)
assert ehs4["section_class"] == 4
assert 0 < ehs4["effective_area"] < ehs4["area"]
assert 0 < ehs4["governing_compression_resistance"] <= ehs4["compression_resistance"] + 1e-9

# 5. Single-leg tension bounds: N_t,1leg,Rd <= N_u,Rd & N_pl,Rd, short-leg <= long-leg, pitch monotonicity
t_short = uneq_tens(connected_leg=2, bolt_count=2, hole_diameter=22.0, bolt_pitch_p1=75.0)
t_low = uneq_tens(connected_leg=1, bolt_count=2, hole_diameter=22.0, bolt_pitch_p1=55.0)
t_high = uneq_tens(connected_leg=1, bolt_count=2, hole_diameter=22.0, bolt_pitch_p1=110.0)
assert 0 < t_short["single_leg_ultimate_resistance"] <= t_short["plastic_tension_resistance"]
assert t_short["tension_resistance"] <= t_high["tension_resistance"]
assert t_low["tension_resistance"] <= t_high["tension_resistance"]
assert 0 < t_high["single_leg_ultimate_resistance"] <= t_high["plastic_tension_resistance"]

# 1-bolt large e_2 must never exceed Cl. 6.2.3(2)(b) net-section fracture cap N_u,Rd
et_large_e2 = eq_tens(
    side_length=200.0,
    thickness=10.0,
    root_radius=16.0,
    toe_radius=8.0,
    steel_grade=460,
    en10025_part=3,
    gamma_m2=1.25,
    bolt_count=1,
    hole_diameter=14.0,
    edge_distance_e2=180.0,
)
assert et_large_e2["single_leg_ultimate_resistance"] > et_large_e2["ultimate_tension_resistance"]
assert et_large_e2["tension_resistance"] <= et_large_e2["ultimate_tension_resistance"] + 1e-12
assert math.isclose(
    et_large_e2["tension_resistance"],
    et_large_e2["gross_tension_resistance"],
    rel_tol=1e-12,
)

ut_large_e2 = uneq_tens(
    long_leg=200.0,
    short_leg=100.0,
    thickness=10.0,
    root_radius=15.0,
    toe_radius=7.5,
    steel_grade=460,
    en10025_part=3,
    gamma_m2=1.25,
    connected_leg=1,
    bolt_count=1,
    hole_diameter=18.0,
    edge_distance_e2=170.0,
)
assert ut_large_e2["single_leg_ultimate_resistance"] > ut_large_e2["ultimate_tension_resistance"]
assert ut_large_e2["tension_resistance"] <= ut_large_e2["ultimate_tension_resistance"] + 1e-12
assert math.isclose(
    ut_large_e2["tension_resistance"],
    ut_large_e2["gross_tension_resistance"],
    rel_tol=1e-12,
)

# 6. PFC web-connected <= concentric buckling resistance across classes, exact Class 4 W_eff,z <= W_el,z
for kw in (
    {"section_depth": 300.0, "section_width": 90.0, "web_thickness": 9.0, "flange_thickness": 15.5, "root_radius": 12.0, "steel_grade": 355},
    {"section_depth": 430.0, "section_width": 100.0, "web_thickness": 6.0, "flange_thickness": 12.0, "root_radius": 12.0, "steel_grade": 460, "en10025_part": 3},
    {"section_depth": 300.0, "section_width": 150.0, "web_thickness": 12.0, "flange_thickness": 8.0, "root_radius": 12.0, "steel_grade": 460, "en10025_part": 3},
):
    conc = pfc_comp(**kw, buckling_length_y=4000.0, buckling_length_z=4000.0, buckling_length_t=4000.0)
    web = pfc_web(**kw, buckling_length_y=4000.0, buckling_length_z=4000.0, buckling_length_t=4000.0)
    assert math.isclose(web["concentric_buckling_resistance"], conc["governing_buckling_resistance"], rel_tol=1e-12)
    assert 0 < web["governing_web_connected_resistance"] < web["concentric_buckling_resistance"]
    if web["section_class"] == 4:
        assert 0 < web["effective_modulus_z"] < web["elastic_modulus_z"]
    else:
        assert math.isclose(web["effective_modulus_z"], web["elastic_modulus_z"], rel_tol=1e-12)

# 7. RHS effective_bending backward compatibility (axis=1) and minor-axis z-z (axis=2)
r_def = rhs_eb(section_depth=300.0, section_width=150.0, wall_thickness=5.0, steel_grade=355)
r_maj = rhs_eb(section_depth=300.0, section_width=150.0, wall_thickness=5.0, steel_grade=355, bending_axis=1)
r_min = rhs_eb(section_depth=300.0, section_width=150.0, wall_thickness=5.0, steel_grade=355, bending_axis=2)
assert math.isclose(r_maj["effective_modulus_y"], r_def["effective_modulus_y"], rel_tol=1e-12)
assert r_min["section_class"] == 4
assert 0 < r_min["effective_area"] < r_min["area"]
assert 0 < r_min["effective_modulus_z"] < r_min["elastic_modulus_z"]

sq_maj = rhs_eb(section_depth=250.0, section_width=250.0, wall_thickness=4.0, steel_grade=355, bending_axis=1)
sq_min = rhs_eb(section_depth=250.0, section_width=250.0, wall_thickness=4.0, steel_grade=355, bending_axis=2)
assert math.isclose(sq_min["effective_second_moment_z"], sq_maj["effective_second_moment_y"], rel_tol=1e-12)
assert math.isclose(sq_min["effective_modulus_z"], sq_maj["effective_modulus_y"], rel_tol=1e-12)
`;

    const res = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(res.status, `${res.stdout}\n${res.stderr}`).toBe(0);
  }, 60_000);
});

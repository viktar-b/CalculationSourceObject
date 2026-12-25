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

const INTERACTION_MODULES = [
  'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
  'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
  'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
  'standards/en1993/gen1/cen/assemblies/pfc/interaction.cso.py',
  'standards/en1993/gen1/cen/assemblies/chs/interaction.cso.py',
  'standards/en1993/gen1/cen/assemblies/shs/interaction.cso.py',
  'standards/en1993/gen1/cen/assemblies/rhs/interaction.cso.py',
] as const;

const UK_INTERACTION_MODULES = [
  'standards/en1993/gen1/uk/assemblies/hot_rolled_i/interaction.cso.py',
  'standards/en1993/gen1/uk/assemblies/welded_i/interaction.cso.py',
  'standards/en1993/gen1/uk/assemblies/pfc/interaction.cso.py',
  'standards/en1993/gen1/uk/assemblies/rhs/interaction.cso.py',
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

beforeAll(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-interaction-'));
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

describe('EN 1993-1-1 combined axial and biaxial bending interaction (Cl. 6.2.9 & Cl. 6.3.3 Annex B)', () => {
  test('bindings check and strict lint pass across all interaction modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const relSource of [
      ...INTERACTION_MODULES,
      ...UK_INTERACTION_MODULES,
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

  test('multi-branch cso verify passes across classes, families, Table B.1/B.2, overloads, and zero-axial limits', () => {
    const validCases: {
      label: string;
      source: string;
      inputs?: Record<string, number>;
    }[] = [
      // Layer B: interaction_cross_section
      {
        label: 'CS Class 1 I/H low axial (unreduced M_N,y and M_N,z)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 1,
          applied_axial_force: 250,
          applied_moment_y: 180,
          applied_moment_z: 35,
          web_area_ratio: 0.4,
        },
      },
      {
        label: 'CS Class 2 I/H moderate axial (n > a, reduced M_N,y and M_N,z)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 2,
          profile_family: 1,
          applied_axial_force: 1500,
          applied_moment_y: 120,
          applied_moment_z: 40,
          web_area_ratio: 0.35,
        },
      },
      {
        label: 'CS Class 1 I/H zero-axial uniaxial y-y bending',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 1,
          applied_axial_force: 0,
          applied_moment_y: 250,
          applied_moment_z: 0,
        },
      },
      {
        label: 'CS Class 1 I/H zero-axial uniaxial z-z bending',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 1,
          applied_axial_force: 0,
          applied_moment_y: 0,
          applied_moment_z: 90,
        },
      },
      {
        label: 'CS Class 1 I/H pure compression (zero moments)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 1,
          applied_axial_force: 1000,
          applied_moment_y: 0,
          applied_moment_z: 0,
        },
      },
      {
        label: 'CS Class 1 I/H axial overload n >= 1.0',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 1,
          applied_axial_force: 3000,
          applied_moment_y: 100,
          applied_moment_z: 20,
        },
      },
      {
        label: 'CS Class 1 CHS normal axial',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 2,
          applied_axial_force: 1000,
          applied_moment_y: 120,
          applied_moment_z: 60,
        },
      },
      {
        label: 'CS Class 1 CHS axial overload n >= 1.0',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 2,
          applied_axial_force: 2600,
          applied_moment_y: 80,
          applied_moment_z: 40,
        },
      },
      {
        label: 'CS Class 1 RHS/SHS normal axial (un-capped alpha=beta)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 3,
          applied_axial_force: 1000,
          applied_moment_y: 140,
          applied_moment_z: 45,
          web_area_ratio: 0.65,
          flange_area_ratio: 0.25,
        },
      },
      {
        label:
          'CS Class 1 RHS/SHS high axial near 1/sqrt(1.13) singularity guard',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 3,
          applied_axial_force: 2353,
          applied_moment_y: 40,
          applied_moment_z: 15,
          web_area_ratio: 0.45,
          flange_area_ratio: 0.3,
        },
      },
      {
        label: 'CS Class 1 RHS/SHS axial overload n >= 1.0',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 1,
          profile_family: 3,
          applied_axial_force: 2800,
          applied_moment_y: 50,
          applied_moment_z: 20,
        },
      },
      {
        label: 'CS Class 2 general/monosymmetric linear fallback',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 2,
          profile_family: 4,
          applied_axial_force: 600,
          applied_moment_y: 120,
          applied_moment_z: 30,
        },
      },
      {
        label: 'CS Class 3 linear elastic interaction',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: {
          section_class: 3,
          profile_family: 1,
          applied_axial_force: 600,
          applied_moment_y: 120,
          applied_moment_z: 30,
        },
      },
      // Layer B: interaction_member_annex_b
      {
        label: 'Annex B Class 1 I-section Table B.1 (not susceptible)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 1,
          annex_b_section_type: 1,
          torsional_susceptibility: 1,
          slenderness_y: 0.7,
          slenderness_z: 0.85,
        },
      },
      {
        label:
          'Annex B Class 1 I-section Table B.2 low slenderness (lambda_z < 0.4)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 1,
          annex_b_section_type: 1,
          torsional_susceptibility: 2,
          slenderness_y: 0.3,
          slenderness_z: 0.25,
          c_mlt: 0.4,
        },
      },
      {
        label:
          'Annex B Class 2 I-section Table B.2 high slenderness (> 1.0 caps)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 2,
          annex_b_section_type: 1,
          torsional_susceptibility: 2,
          slenderness_y: 1.4,
          slenderness_z: 1.6,
        },
      },
      {
        label: 'Annex B Class 1 hollow section Table B.1',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 1,
          annex_b_section_type: 2,
          torsional_susceptibility: 1,
          slenderness_y: 0.8,
          slenderness_z: 1.2,
        },
      },
      {
        label: 'Annex B Class 3 Table B.1 (not susceptible)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 3,
          annex_b_section_type: 1,
          torsional_susceptibility: 1,
          slenderness_y: 0.75,
          slenderness_z: 1.15,
        },
      },
      {
        label: 'Annex B Class 3 Table B.2 (susceptible)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 3,
          annex_b_section_type: 1,
          torsional_susceptibility: 2,
          slenderness_y: 0.75,
          slenderness_z: 1.25,
          c_mlt: 0.6,
        },
      },
      {
        label: 'Annex B extreme axial overload (non-negative k_ij clamp)',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: {
          section_class: 1,
          annex_b_section_type: 1,
          torsional_susceptibility: 2,
          applied_axial_force: 5000,
          slenderness_y: 0.15,
          slenderness_z: 0.2,
          c_mlt: 0.4,
        },
      },
      // Layer C: hot_rolled_i/interaction
      {
        label: 'hot_rolled_i Class 1 CEN Table B.2 default',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
      },
      {
        label: 'hot_rolled_i Class 1 UK NA overlay Table B.2 default',
        source:
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/interaction.cso.py',
      },
      {
        label: 'welded_i UK NA overlay Table B.2 default',
        source:
          'standards/en1993/gen1/uk/assemblies/welded_i/interaction.cso.py',
      },
      {
        label: 'hot_rolled_i Class 1 laterally restrained Table B.1',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
        inputs: {
          torsional_susceptibility: 1,
          applied_axial_force: 900,
          applied_moment_y: 150,
          applied_moment_z: 40,
        },
      },
      {
        label: 'hot_rolled_i Class 3 CEN general case',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
        inputs: {
          section_depth: 340,
          section_width: 220,
          web_thickness: 8,
          flange_thickness: 11,
          root_radius: 12,
          steel_grade: 275,
          ltb_method: 2,
          applied_axial_force: 400,
          applied_moment_y: 90,
          applied_moment_z: 20,
        },
      },
      {
        label: 'hot_rolled_i S460 EN 10025-3 zero-axial limit',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
        inputs: {
          section_depth: 250,
          section_width: 250,
          web_thickness: 12,
          flange_thickness: 20,
          root_radius: 15,
          steel_grade: 460,
          en10025_part: 3,
          applied_axial_force: 0,
          applied_moment_y: 200,
          applied_moment_z: 0,
          c_my: 1,
          c_mz: 1,
          c_mlt: 1,
        },
      },
      // Layer C: pfc/interaction
      {
        label: 'pfc Class 2 CEN Table B.2 default',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/interaction.cso.py',
      },
      {
        label: 'pfc Class 1 S275 UK NA Cl. 6.3.2.3',
        source: 'standards/en1993/gen1/uk/assemblies/pfc/interaction.cso.py',
        inputs: {
          steel_grade: 275,
          ltb_method: 1,
          moment_modification_kc: 0.85,
          applied_axial_force: 180,
          applied_moment_y: 40,
          applied_moment_z: 6,
        },
      },
      {
        label: 'pfc Class 3 laterally restrained Table B.1 CEN',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/interaction.cso.py',
        inputs: {
          section_depth: 330,
          section_width: 90,
          web_thickness: 8,
          flange_thickness: 14,
          root_radius: 12,
          steel_grade: 275,
          torsional_susceptibility: 1,
        },
      },
      // Layer C: chs/interaction
      {
        label: 'chs Class 1 hot-finished CEN default',
        source: 'standards/en1993/gen1/cen/assemblies/chs/interaction.cso.py',
      },
      {
        label: 'chs Class 2 cold-formed',
        source: 'standards/en1993/gen1/cen/assemblies/chs/interaction.cso.py',
        inputs: {
          outside_diameter: 219.1,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          applied_axial_force: 250,
          applied_moment_y: 25,
          applied_moment_z: 10,
        },
      },
      {
        label: 'chs Class 3 hot-finished S460NH CEN',
        source: 'standards/en1993/gen1/cen/assemblies/chs/interaction.cso.py',
        inputs: {
          outside_diameter: 219.1,
          wall_thickness: 5.5,
          manufacturing_process: 1,
          steel_grade: 460,
          delivery_condition: 2,
        },
      },
      // Layer C: shs/interaction
      {
        label: 'shs Class 1 hot-finished CEN default',
        source: 'standards/en1993/gen1/cen/assemblies/shs/interaction.cso.py',
      },
      {
        label: 'shs Class 2 cold-formed',
        source: 'standards/en1993/gen1/cen/assemblies/shs/interaction.cso.py',
        inputs: {
          section_depth: 160,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
        },
      },
      {
        label: 'shs Class 3 hot-finished CEN',
        source: 'standards/en1993/gen1/cen/assemblies/shs/interaction.cso.py',
        inputs: {
          section_depth: 180,
          wall_thickness: 5,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      // Layer C: rhs/interaction
      {
        label: 'rhs Class 1 hot-finished Table B.1 default',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/interaction.cso.py',
      },
      {
        label: 'rhs Class 1 deep slender hot-finished Table B.2 UK NA',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/interaction.cso.py',
        inputs: {
          section_depth: 300,
          section_width: 100,
          wall_thickness: 10,
          manufacturing_process: 1,
          ltb_method: 1,
          buckling_length_lt: 18000,
          torsional_susceptibility: 2,
          moment_modification_kc: 0.85,
        },
      },
      {
        label: 'rhs Class 2 cold-formed Table B.2 UK NA',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/interaction.cso.py',
        inputs: {
          section_depth: 220,
          section_width: 100,
          wall_thickness: 6.3,
          manufacturing_process: 2,
          ltb_method: 1,
          buckling_length_lt: 15000,
          torsional_susceptibility: 2,
        },
      },
      {
        label: 'rhs Class 3 hot-finished CEN',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/interaction.cso.py',
        inputs: {
          section_depth: 180,
          section_width: 100,
          wall_thickness: 5,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'rhs degenerate square h = b with torsional_susceptibility = 2',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/interaction.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 200,
          wall_thickness: 10,
          buckling_length_lt: 20000,
          torsional_susceptibility: 2,
        },
      },
    ];

    for (const tc of validCases) {
      const outcome = verifyCase(tc.source, tc.inputs ?? {});
      expect(
        outcome.status,
        `${tc.label} failed: ${JSON.stringify(outcome.parsed.diagnostics)}`,
      ).toBe(0);
      expect(outcome.parsed.ok, tc.label).toBe(true);
      expect(outcome.parsed.checks.formulaConsistency.status, tc.label).toBe(
        'passed',
      );
    }
  }, 180_000);

  test('invalid-input bounds, Literal choices, and Class 4 scope guards reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      inputs: Record<string, number>;
    }[] = [
      // Layer B Class 4 guards & bounds
      {
        label: 'CS Class 4 guard rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: { section_class: 4 },
      },
      {
        label: 'CS invalid profile family rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: { profile_family: 5 },
      },
      {
        label: 'CS negative axial force rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: { applied_axial_force: -10 },
      },
      {
        label: 'CS zero axial resistance rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: { axial_resistance: 0 },
      },
      {
        label: 'CS web_area_ratio > 1 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_cross_section.cso.py',
        inputs: { web_area_ratio: 1.2 },
      },
      {
        label: 'Annex B Class 4 guard rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: { section_class: 4 },
      },
      {
        label: 'Annex B invalid torsional_susceptibility rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: { torsional_susceptibility: 3 },
      },
      {
        label: 'Annex B c_my below 0.4 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: { c_my: 0.35 },
      },
      {
        label: 'Annex B c_mlt at 0.25 singularity boundary rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: { c_mlt: 0.25 },
      },
      {
        label: 'Annex B c_mz above 1.0 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: { c_mz: 1.05 },
      },
      {
        label: 'Annex B zero slenderness_y rejected',
        source:
          'standards/en1993/gen1/cen/clauses/resistance/interaction_member_annex_b.cso.py',
        inputs: { slenderness_y: 0 },
      },
      // Layer C Class 4 guards across all 5 profiles
      {
        label: 'hot_rolled_i Class 4 slender web rejected by guard',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
        inputs: {
          section_depth: 450,
          section_width: 190,
          web_thickness: 9,
          flange_thickness: 14,
          root_radius: 10,
          steel_grade: 355,
        },
      },
      {
        label: 'pfc Class 4 slender section rejected by guard',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/interaction.cso.py',
        inputs: {
          section_depth: 500,
          section_width: 150,
          web_thickness: 4,
          flange_thickness: 6,
          root_radius: 8,
          steel_grade: 460,
          en10025_part: 3,
        },
      },
      {
        label: 'chs Class 4 slender tube rejected by guard',
        source: 'standards/en1993/gen1/cen/assemblies/chs/interaction.cso.py',
        inputs: {
          outside_diameter: 508,
          wall_thickness: 5,
          steel_grade: 355,
        },
      },
      {
        label: 'shs Class 4 slender tube rejected by guard',
        source: 'standards/en1993/gen1/cen/assemblies/shs/interaction.cso.py',
        inputs: {
          section_depth: 320,
          wall_thickness: 5,
          steel_grade: 355,
        },
      },
      {
        label: 'rhs Class 4 slender tube rejected by guard',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/interaction.cso.py',
        inputs: {
          section_depth: 400,
          section_width: 260,
          wall_thickness: 5,
          steel_grade: 355,
        },
      },
      // Profile domain preconditions
      {
        label: 'hot_rolled_i S420 with EN 10025-2 rejected',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/interaction.cso.py',
        inputs: { steel_grade: 420, en10025_part: 2 },
      },
      {
        label: 'chs cold-formed t > 40mm rejected',
        source: 'standards/en1993/gen1/cen/assemblies/chs/interaction.cso.py',
        inputs: {
          outside_diameter: 300,
          wall_thickness: 45,
          manufacturing_process: 2,
        },
      },
    ];

    for (const tc of invalidCases) {
      const outcome = verifyCase(tc.source, tc.inputs);
      expect(outcome.status, `${tc.label} should reject`).not.toBe(0);
      expect(outcome.parsed.ok, `${tc.label} should report ok=false`).toBe(
        false,
      );
    }
  }, 120_000);

  test('html --check-layout passes across all 11 CEN and UK interaction modules', () => {
    for (const relSource of [
      ...INTERACTION_MODULES,
      ...UK_INTERACTION_MODULES,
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
    }
  }, 300_000);

  test('non-duplicative physics invariants hold across Layer B and all 5 profiles', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.interaction_cross_section import calculate as calc_cs
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.interaction_member_annex_b import calculate as calc_mb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.interaction import calculate as i_int
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.bending_ltb import calculate as i_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.interaction import calculate as pfc_int
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.bending_ltb import calculate as pfc_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.interaction import calculate as chs_int
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.bending_ltb import calculate as chs_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.interaction import calculate as shs_int
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.bending_ltb import calculate as shs_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.interaction import calculate as rhs_int
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.bending_ltb import calculate as rhs_bltb

# 1. Layer B Cl. 6.2.9 bounds, zero-axial uniaxial limit, Class 1/2 <= Class 3, and overload finiteness
for fam in (1, 2, 3, 4):
    cs_m_only = calc_cs(
        section_class=1,
        profile_family=fam,
        applied_axial_force=0.0,
        applied_moment_y=200.0,
        applied_moment_z=0.0,
        moment_resistance_y=500.0,
    )
    assert math.isclose(cs_m_only["cross_section_utilization"], 200.0 / 500.0, rel_tol=1e-12)
    assert math.isclose(cs_m_only["reduced_moment_resistance_y"], 500.0, rel_tol=1e-12)

    cs_n_only = calc_cs(
        section_class=1,
        profile_family=fam,
        applied_axial_force=1000.0,
        applied_moment_y=0.0,
        applied_moment_z=0.0,
        axial_resistance=2500.0,
    )
    assert math.isclose(cs_n_only["cross_section_utilization"], 1000.0 / 2500.0, rel_tol=1e-12)

    cs_c1 = calc_cs(section_class=1, profile_family=fam, applied_axial_force=800.0, applied_moment_y=150.0, applied_moment_z=30.0)
    cs_c3 = calc_cs(section_class=3, profile_family=fam, applied_axial_force=800.0, applied_moment_y=150.0, applied_moment_z=30.0)
    assert 0.0 <= cs_c1["reduced_moment_resistance_y"] <= 500.0 + 1e-12
    assert 0.0 <= cs_c1["reduced_moment_resistance_z"] <= 180.0 + 1e-12
    assert cs_c1["cross_section_utilization"] <= cs_c3["cross_section_utilization"] + 1e-12

    # Overload n >= 1.0 stays finite, real, >= n, with zero reduced moment resistances
    for n_load in (2500.0, 3200.0):
        cs_over = calc_cs(section_class=1, profile_family=fam, applied_axial_force=n_load, applied_moment_y=100.0, applied_moment_z=25.0)
        assert math.isfinite(cs_over["cross_section_utilization"])
        assert cs_over["cross_section_utilization"] >= n_load / 2500.0
        assert math.isclose(cs_over["reduced_moment_resistance_y"], 0.0, abs_tol=1e-12)
        assert math.isclose(cs_over["reduced_moment_resistance_z"], 0.0, abs_tol=1e-12)

# RHS/SHS biaxial exponent singularity guard across n approaching and exceeding 1/sqrt(1.13)
for n_load in (1900.0, 2100.0, 2350.0, 2352.0, 2499.0, 2500.0, 3000.0):
    res = calc_cs(section_class=1, profile_family=3, applied_axial_force=n_load, applied_moment_y=50.0, applied_moment_z=20.0)
    assert math.isfinite(res["alpha_exponent"]) and 1.0 <= res["alpha_exponent"] <= 6.0
    assert math.isclose(res["alpha_exponent"], res["beta_exponent"], rel_tol=1e-12)
    assert math.isfinite(res["cross_section_utilization"])

# 2. Layer B Annex B monotonicity in N_Ed, M_y,Ed, M_z,Ed and C_my/C_mz ordering
for sc in (1, 3):
    for tor in (1, 2):
        r0 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=0.0, applied_moment_y=120.0, applied_moment_z=30.0)
        r1 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=400.0, applied_moment_y=120.0, applied_moment_z=30.0)
        r2 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=900.0, applied_moment_y=120.0, applied_moment_z=30.0)
        assert r0["governing_interaction_ratio"] <= r1["governing_interaction_ratio"] <= r2["governing_interaction_ratio"]

        rm_y1 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=400.0, applied_moment_y=0.0, applied_moment_z=30.0)
        rm_y2 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=400.0, applied_moment_y=150.0, applied_moment_z=30.0)
        assert rm_y1["governing_interaction_ratio"] <= rm_y2["governing_interaction_ratio"]

        rm_z1 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=400.0, applied_moment_y=120.0, applied_moment_z=0.0)
        rm_z2 = calc_mb(section_class=sc, torsional_susceptibility=tor, applied_axial_force=400.0, applied_moment_y=120.0, applied_moment_z=60.0)
        assert rm_z1["governing_interaction_ratio"] <= rm_z2["governing_interaction_ratio"]

        rc_low = calc_mb(section_class=sc, torsional_susceptibility=tor, c_my=0.5, c_mz=0.5)
        rc_high = calc_mb(section_class=sc, torsional_susceptibility=tor, c_my=1.0, c_mz=1.0)
        assert rc_low["k_yy"] < rc_high["k_yy"]
        assert rc_low["k_zz"] < rc_high["k_zz"]

# 3. Zero-axial uniaxial bending limit reduces exactly to bending_ltb utilization across all 5 profiles
i_zero = i_int(
    section_depth=250.0, section_width=250.0, web_thickness=10.0, flange_thickness=16.0, root_radius=15.0,
    applied_axial_force=0.0, applied_moment_y=120.0, applied_moment_z=0.0,
    buckling_length_lt=6000.0, torsional_susceptibility=2, c_my=1.0, c_mz=1.0, c_mlt=1.0,
)
i_b = i_bltb(
    section_depth=250.0, section_width=250.0, web_thickness=10.0, flange_thickness=16.0, root_radius=15.0,
    buckling_length_lt=6000.0,
)
assert math.isclose(i_zero["governing_utilization"], 120.0 / i_b["governing_bending_resistance"], rel_tol=1e-12)

pfc_zero = pfc_int(
    section_depth=300.0, section_width=90.0, web_thickness=9.0, flange_thickness=15.5, root_radius=12.0,
    applied_axial_force=0.0, applied_moment_y=45.0, applied_moment_z=0.0,
    buckling_length_lt=5000.0, torsional_susceptibility=2, c_my=1.0, c_mz=1.0, c_mlt=1.0,
)
pfc_b = pfc_bltb(
    section_depth=300.0, section_width=90.0, web_thickness=9.0, flange_thickness=15.5, root_radius=12.0,
    buckling_length_lt=5000.0,
)
assert math.isclose(pfc_zero["governing_utilization"], 45.0 / pfc_b["governing_bending_resistance"], rel_tol=1e-12)

chs_zero = chs_int(
    outside_diameter=168.3, wall_thickness=6.3,
    applied_axial_force=0.0, applied_moment_y=25.0, applied_moment_z=0.0,
    c_my=1.0, c_mz=1.0,
)
chs_b = chs_bltb(outside_diameter=168.3, wall_thickness=6.3)
assert math.isclose(chs_zero["governing_utilization"], 25.0 / chs_b["governing_bending_resistance"], rel_tol=1e-12)

shs_zero = shs_int(
    section_depth=200.0, wall_thickness=10.0,
    applied_axial_force=0.0, applied_moment_y=60.0, applied_moment_z=0.0,
    c_my=1.0, c_mz=1.0,
)
shs_b = shs_bltb(section_depth=200.0, wall_thickness=10.0)
assert math.isclose(shs_zero["governing_utilization"], 60.0 / shs_b["governing_bending_resistance"], rel_tol=1e-12)

rhs_zero = rhs_int(
    section_depth=300.0, section_width=100.0, wall_thickness=10.0,
    applied_axial_force=0.0, applied_moment_y=80.0, applied_moment_z=0.0,
    buckling_length_lt=18000.0, torsional_susceptibility=2, c_my=1.0, c_mz=1.0, c_mlt=1.0,
)
rhs_b = rhs_bltb(
    section_depth=300.0, section_width=100.0, wall_thickness=10.0,
    buckling_length_lt=18000.0,
)
assert math.isclose(rhs_zero["governing_utilization"], 80.0 / rhs_b["governing_bending_resistance"], rel_tol=1e-12)

# 4. Monotonicity in N_Ed, M_y,Ed, M_z,Ed and buckling length across all 5 Layer C profiles
for fn, base in (
    (i_int, {"section_depth": 250.0, "section_width": 250.0, "web_thickness": 10.0, "flange_thickness": 16.0, "root_radius": 15.0}),
    (pfc_int, {"section_depth": 300.0, "section_width": 90.0, "web_thickness": 9.0, "flange_thickness": 15.5, "root_radius": 12.0}),
    (chs_int, {"outside_diameter": 168.3, "wall_thickness": 6.3}),
    (shs_int, {"section_depth": 200.0, "wall_thickness": 10.0}),
    (rhs_int, {"section_depth": 200.0, "section_width": 100.0, "wall_thickness": 10.0}),
):
    u_n0 = fn(**base, applied_axial_force=0.0, applied_moment_y=20.0, applied_moment_z=5.0)
    u_n1 = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=5.0)
    u_n2 = fn(**base, applied_axial_force=350.0, applied_moment_y=20.0, applied_moment_z=5.0)
    assert u_n0["governing_utilization"] <= u_n1["governing_utilization"] <= u_n2["governing_utilization"]

    u_my0 = fn(**base, applied_axial_force=150.0, applied_moment_y=0.0, applied_moment_z=5.0)
    u_my1 = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=5.0)
    u_my2 = fn(**base, applied_axial_force=150.0, applied_moment_y=50.0, applied_moment_z=5.0)
    assert u_my0["governing_utilization"] <= u_my1["governing_utilization"] <= u_my2["governing_utilization"]

    u_mz0 = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=0.0)
    u_mz1 = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=5.0)
    u_mz2 = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=15.0)
    assert u_mz0["governing_utilization"] <= u_mz1["governing_utilization"] <= u_mz2["governing_utilization"]

    u_short = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=5.0, buckling_length_y=2500.0, buckling_length_z=2500.0)
    u_long = fn(**base, applied_axial_force=150.0, applied_moment_y=20.0, applied_moment_z=5.0, buckling_length_y=6000.0, buckling_length_z=6000.0)
    assert u_short["governing_utilization"] <= u_long["governing_utilization"]

# 5. Torsional susceptibility ordering on unrestrained vs restrained hot-rolled I-section
i_b1 = i_int(
    applied_axial_force=500.0, applied_moment_y=180.0, applied_moment_z=0.0,
    buckling_length_lt=8000.0, torsional_susceptibility=1,
)
i_b2 = i_int(
    applied_axial_force=500.0, applied_moment_y=180.0, applied_moment_z=0.0,
    buckling_length_lt=8000.0, torsional_susceptibility=2,
)
assert math.isclose(i_b1["ltb_reduction_factor"], 1.0, rel_tol=1e-12)
assert i_b2["ltb_reduction_factor"] < 1.0
assert i_b2["governing_utilization"] > i_b1["governing_utilization"]

# 6. Degenerate symmetry: RHS(h = b) == SHS(h) across Class 1 & 3, hot-finished & cold-formed, even with torsional_susceptibility = 2
for proc in (1, 2):
    for h, t in ((200.0, 10.0), (180.0, 5.0)):
        s_res = shs_int(
            section_depth=h, wall_thickness=t, manufacturing_process=proc,
            applied_axial_force=300.0, applied_moment_y=40.0, applied_moment_z=15.0,
            buckling_length_y=4500.0, buckling_length_z=3500.0, c_my=0.85, c_mz=0.9,
        )
        r_res = rhs_int(
            section_depth=h, section_width=h, wall_thickness=t, manufacturing_process=proc,
            applied_axial_force=300.0, applied_moment_y=40.0, applied_moment_z=15.0,
            buckling_length_y=4500.0, buckling_length_z=3500.0, buckling_length_lt=25000.0,
            torsional_susceptibility=2, c_my=0.85, c_mz=0.9,
        )
        assert r_res["section_class"] == s_res["section_class"]
        for key in s_res:
            if key == "section_class":
                continue
            assert math.isclose(r_res[key], s_res[key], rel_tol=1e-12), f"RHS(h=b)==SHS mismatch on {key}"

print("ALL_INTERACTION_INVARIANTS_OK")
`;
    const run = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).toContain('ALL_INTERACTION_INVARIANTS_OK');
  }, 60_000);
});

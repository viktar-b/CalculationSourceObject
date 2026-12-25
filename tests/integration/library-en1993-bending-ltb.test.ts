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

const BENDING_LTB_MODULES = [
  {
    source:
      'standards/en1993/gen1/cen/clauses/buckling/elastic_critical_moment.cso.py',
    needsProjectRoot: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
    needsProjectRoot: false,
  },
  {
    source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source:
      'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/pfc/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/shs/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/cen/assemblies/chs/effective_bending.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/uk/clauses/ltb_curves.cso.py',
    needsProjectRoot: true,
  },
  {
    source:
      'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/uk/assemblies/welded_i/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/uk/assemblies/pfc/bending_ltb.cso.py',
    needsProjectRoot: true,
  },
  {
    source: 'standards/en1993/gen1/uk/assemblies/rhs/bending_ltb.cso.py',
    needsProjectRoot: true,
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
  _needsProjectRoot = true,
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
  tempDir = mkdtempSync(join(tmpdir(), 'cso-en1993-bending-ltb-'));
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

describe('EN 1993-1-1 bending & LTB primitives and profile modules', () => {
  test('bindings check and strict lint pass across all bending & LTB modules', () => {
    const bindingsCheck = runCso(['bindings', workCalcs, '--check']);
    expect(bindingsCheck.status, bindingsCheck.stderr).toBe(0);

    for (const mod of BENDING_LTB_MODULES) {
      const rootArgs = mod.needsProjectRoot
        ? ['--project-root', workCalcs]
        : [];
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
      expect(payload.ok).toBe(true);
      expect(payload.counts.error).toBe(0);
      expect(payload.counts.warning).toBe(0);
    }
  }, 60_000);

  test('multi-branch cso verify passes across classes, LTB curves, UK/CEN NAs, and high shear', () => {
    const validCases: {
      label: string;
      source: string;
      needsProjectRoot?: boolean;
      inputs?: Record<string, number>;
    }[] = [
      // Layer B: elastic_critical_moment
      {
        label: 'M_cr open section default',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/elastic_critical_moment.cso.py',
        needsProjectRoot: false,
      },
      {
        label: 'M_cr hollow section (I_w = 0, C_1 > 1, end restraint)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/elastic_critical_moment.cso.py',
        needsProjectRoot: false,
        inputs: {
          second_moment_z: 8.9e6,
          torsional_constant: 2.3e7,
          warping_constant: 0,
          buckling_length_lt: 12000,
          moment_factor_c1: 1.35,
          effective_length_factor_k: 0.7,
          warping_length_factor_kw: 0.5,
        },
      },
      // Layer B: lateral_torsional
      {
        label: 'LTB rolled plateau (lambda_LT <= 0.4)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: {
          elastic_critical_moment: 5000,
          ltb_method: 1,
        },
      },
      {
        label: 'LTB rolled buckled with f-modification (k_c = 0.75)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: {
          elastic_critical_moment: 350,
          ltb_method: 1,
          moment_modification_kc: 0.75,
        },
      },
      {
        label: 'LTB rolled very slender (1/lambda_LT^2 cap)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: {
          elastic_critical_moment: 80,
          ltb_method: 1,
          moment_modification_kc: 0.8,
        },
      },
      {
        label: 'LTB general case plateau (lambda_LT <= 0.2)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: {
          elastic_critical_moment: 20000,
          ltb_method: 2,
        },
      },
      {
        label: 'LTB general case buckled (f-modification disabled)',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: {
          elastic_critical_moment: 350,
          ltb_method: 2,
          moment_modification_kc: 0.75,
        },
      },
      // Layer B: resistance/bending
      {
        label: 'Bending Class 1 unreduced',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: { section_class: 1, rho_v: 0 },
      },
      {
        label: 'Bending Class 2 high-shear web-only reduction',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: {
          section_class: 2,
          rho_v: 0.4,
          web_section_modulus: 300000,
        },
      },
      {
        label: 'Bending Class 3 high-shear full-section reduction',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: { section_class: 3, rho_v: 0.5, web_section_modulus: 0 },
      },
      {
        label: 'Bending Class 4 effective modulus',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: {
          section_class: 4,
          effective_modulus: 1100000,
          rho_v: 0.2,
        },
      },
      // Layer C: UK & CEN hot_rolled_i/bending_ltb
      {
        label: 'hot_rolled_i UK NA rolled h/b <= 2 (curve b)',
        source:
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 250,
          section_width: 250,
          web_thickness: 10,
          flange_thickness: 16,
          root_radius: 15,
          ltb_method: 1,
          buckling_length_lt: 6000,
        },
      },
      {
        label:
          'hot_rolled_i UK NA rolled 2 < h/b <= 3.1 (curve c, k_c < 1, high shear)',
        source:
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 450,
          section_width: 190,
          web_thickness: 9,
          flange_thickness: 14,
          root_radius: 10,
          ltb_method: 1,
          moment_factor_c1: 1.13,
          moment_modification_kc: 0.86,
          rho_v: 0.35,
        },
      },
      {
        label: 'hot_rolled_i UK NA rolled h/b > 3.1 (curve d)',
        source:
          'standards/en1993/gen1/uk/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 1056,
          section_width: 314,
          web_thickness: 36,
          flange_thickness: 64,
          root_radius: 30,
          ltb_method: 1,
          buckling_length_lt: 8000,
        },
      },
      {
        label: 'hot_rolled_i CEN rolled h/b > 3.1 (curve c)',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 1056,
          section_width: 314,
          web_thickness: 36,
          flange_thickness: 64,
          root_radius: 30,
          ltb_method: 1,
          buckling_length_lt: 8000,
        },
      },
      {
        label:
          'hot_rolled_i general case h/b <= 2 (curve a) and Class 3 high shear',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 320,
          section_width: 240,
          web_thickness: 8,
          flange_thickness: 10,
          root_radius: 10,
          steel_grade: 355,
          ltb_method: 2,
          rho_v: 0.25,
        },
      },
      {
        label: 'hot_rolled_i Class 4 S460 general case h/b > 2 (curve b)',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 900,
          section_width: 300,
          web_thickness: 6,
          flange_thickness: 8,
          root_radius: 10,
          steel_grade: 460,
          en10025_part: 3,
          ltb_method: 2,
          buckling_length_lt: 5000,
        },
      },
      // Layer C: UK welded_i/bending_ltb (NA.2.17(b) c/d + h/b > 3.1 Cl. 6.3.2.2 fallback)
      {
        label: 'welded_i UK NA h/b <= 2 (curve c, 0.2/1.0)',
        source:
          'standards/en1993/gen1/uk/assemblies/welded_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 400,
          section_width: 240,
          web_thickness: 10,
          flange_thickness: 18,
          weld_throat: 6,
          ltb_method: 1,
          buckling_length_lt: 6000,
        },
      },
      {
        label: 'welded_i UK NA h/b > 3.1 fallback to Cl. 6.3.2.2 (curve d)',
        source:
          'standards/en1993/gen1/uk/assemblies/welded_i/bending_ltb.cso.py',
        inputs: {
          section_depth: 800,
          section_width: 220,
          web_thickness: 12,
          flange_thickness: 22,
          weld_throat: 6,
          ltb_method: 1,
          buckling_length_lt: 6000,
        },
      },
      // Layer C: pfc/bending_ltb (CEN general case & UK NA.2.17 overlay)
      {
        label: 'pfc CEN general case default (curve d)',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/bending_ltb.cso.py',
      },
      {
        label: 'pfc UK NA Cl. 6.3.2.3 shallow channel h/b <= 2 (curve d, k_c)',
        source: 'standards/en1993/gen1/uk/assemblies/pfc/bending_ltb.cso.py',
        inputs: {
          section_depth: 180,
          section_width: 100,
          web_thickness: 8,
          flange_thickness: 12,
          root_radius: 10,
          ltb_method: 1,
          moment_modification_kc: 0.9,
        },
      },
      {
        label: 'pfc UK NA Cl. 6.3.2.3 medium channel 2 < h/b <= 3.1 (curve d)',
        source: 'standards/en1993/gen1/uk/assemblies/pfc/bending_ltb.cso.py',
        inputs: {
          section_depth: 260,
          section_width: 90,
          web_thickness: 10,
          flange_thickness: 14,
          root_radius: 12,
          ltb_method: 1,
        },
      },
      {
        label: 'pfc UK NA Cl. 6.3.2.3 deep channel h/b > 3.1 (curve d)',
        source: 'standards/en1993/gen1/uk/assemblies/pfc/bending_ltb.cso.py',
        inputs: {
          section_depth: 430,
          section_width: 100,
          web_thickness: 11,
          flange_thickness: 19,
          root_radius: 15,
          ltb_method: 1,
        },
      },
      {
        label: 'pfc Class 4 S460 with high shear',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/bending_ltb.cso.py',
        inputs: {
          section_depth: 500,
          section_width: 150,
          web_thickness: 4,
          flange_thickness: 6,
          root_radius: 8,
          steel_grade: 460,
          en10025_part: 3,
          rho_v: 0.3,
        },
      },
      // Layer C: chs/bending_ltb
      {
        label: 'chs Class 1 hot-finished CEN',
        source: 'standards/en1993/gen1/cen/assemblies/chs/bending_ltb.cso.py',
      },
      {
        label: 'chs Class 2 cold-formed high shear',
        source: 'standards/en1993/gen1/cen/assemblies/chs/bending_ltb.cso.py',
        inputs: {
          outside_diameter: 219.1,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          rho_v: 0.3,
        },
      },
      {
        label: 'chs Class 3 hot-finished S420NH',
        source: 'standards/en1993/gen1/cen/assemblies/chs/bending_ltb.cso.py',
        inputs: {
          outside_diameter: 273,
          wall_thickness: 6,
          manufacturing_process: 1,
          steel_grade: 420,
          delivery_condition: 2,
        },
      },
      {
        label: 'chs Class 4 cold-formed long shell (gamma_M1,sh)',
        source: 'standards/en1993/gen1/cen/assemblies/chs/bending_ltb.cso.py',
        inputs: {
          outside_diameter: 508,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 460,
          delivery_condition: 3,
          gamma_m1_shell: 1.1,
          shell_length: 6000,
        },
      },
      // Layer C: shs/bending_ltb
      {
        label: 'shs Class 1 hot-finished',
        source: 'standards/en1993/gen1/cen/assemblies/shs/bending_ltb.cso.py',
      },
      {
        label: 'shs Class 2 cold-formed high shear',
        source: 'standards/en1993/gen1/cen/assemblies/shs/bending_ltb.cso.py',
        inputs: {
          section_depth: 160,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          rho_v: 0.25,
        },
      },
      {
        label: 'shs Class 3 hot-finished CEN',
        source: 'standards/en1993/gen1/cen/assemblies/shs/bending_ltb.cso.py',
        inputs: {
          section_depth: 180,
          wall_thickness: 5,
          manufacturing_process: 1,
          steel_grade: 355,
        },
      },
      {
        label: 'shs Class 4 cold-formed S460NH',
        source: 'standards/en1993/gen1/cen/assemblies/shs/bending_ltb.cso.py',
        inputs: {
          section_depth: 320,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 460,
          delivery_condition: 2,
        },
      },
      // Layer C: rhs/bending_ltb (CEN general case & UK NA.2.17 overlay)
      {
        label: 'rhs CEN slender beam active LTB (general case)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 300,
          section_width: 100,
          wall_thickness: 8,
          buckling_length_lt: 15000,
        },
      },
      {
        label: 'rhs CEN short beam plateau (L_cr <= L_c)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 100,
          wall_thickness: 10,
          buckling_length_lt: 1500,
        },
      },
      {
        label: 'rhs UK NA Cl. 6.3.2.3 hot-finished h/b <= 2 (curve b)',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 100,
          wall_thickness: 8,
          manufacturing_process: 1,
          ltb_method: 1,
          buckling_length_lt: 20000,
        },
      },
      {
        label:
          'rhs UK NA Cl. 6.3.2.3 hot-finished 2 < h/b <= 3.1 (curve c, k_c)',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 300,
          section_width: 100,
          wall_thickness: 8,
          manufacturing_process: 1,
          ltb_method: 1,
          buckling_length_lt: 20000,
          moment_modification_kc: 0.85,
        },
      },
      {
        label: 'rhs UK NA Cl. 6.3.2.3 hot-finished h/b > 3.1 (curve d)',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 350,
          section_width: 100,
          wall_thickness: 8,
          manufacturing_process: 1,
          ltb_method: 1,
          buckling_length_lt: 20000,
        },
      },
      {
        label: 'rhs UK NA Cl. 6.3.2.3 cold-formed h/b <= 2 (curve c)',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 100,
          wall_thickness: 8,
          manufacturing_process: 2,
          ltb_method: 1,
          buckling_length_lt: 20000,
        },
      },
      {
        label: 'rhs UK NA Cl. 6.3.2.3 cold-formed h/b > 2 (curve d)',
        source: 'standards/en1993/gen1/uk/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 300,
          section_width: 100,
          wall_thickness: 8,
          manufacturing_process: 2,
          ltb_method: 1,
          buckling_length_lt: 20000,
        },
      },
      {
        label: 'rhs degenerate square limit h = b (LTB insusceptible)',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 200,
          section_width: 200,
          wall_thickness: 10,
          buckling_length_lt: 30000,
        },
      },
      {
        label: 'rhs Class 4 cold-formed high shear',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
        inputs: {
          section_depth: 400,
          section_width: 260,
          wall_thickness: 5,
          manufacturing_process: 2,
          steel_grade: 355,
          buckling_length_lt: 12000,
          rho_v: 0.3,
        },
      },
    ];

    for (const tc of validCases) {
      const outcome = verifyCase(
        tc.source,
        tc.inputs ?? {},
        tc.needsProjectRoot ?? true,
      );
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

  test('invalid-input bounds, Literal choices, and assert guards reject cleanly', () => {
    const invalidCases: {
      label: string;
      source: string;
      needsProjectRoot?: boolean;
      inputs: Record<string, number>;
    }[] = [
      {
        label: 'M_cr zero buckling length rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/elastic_critical_moment.cso.py',
        needsProjectRoot: false,
        inputs: { buckling_length_lt: 0 },
      },
      {
        label: 'M_cr negative warping constant rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/elastic_critical_moment.cso.py',
        needsProjectRoot: false,
        inputs: { warping_constant: -10 },
      },
      {
        label: 'M_cr zero C_1 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/elastic_critical_moment.cso.py',
        needsProjectRoot: false,
        inputs: { moment_factor_c1: 0 },
      },
      {
        label: 'LTB invalid method choice rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: { ltb_method: 3 },
      },
      {
        label: 'LTB k_c > 1.0 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: { moment_modification_kc: 1.2 },
      },
      {
        label: 'LTB lambda_lt_0 > 0.4 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: { lambda_lt_0: 0.5 },
      },
      {
        label: 'LTB beta_lt > 1.0 rejected',
        source:
          'standards/en1993/gen1/cen/clauses/buckling/lateral_torsional.cso.py',
        needsProjectRoot: false,
        inputs: { beta_lt: 1.2 },
      },
      {
        label: 'Bending invalid section class rejected',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: { section_class: 5 },
      },
      {
        label: 'Bending W_pl < W_el rejected',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: { plastic_modulus: 1000000, elastic_modulus: 1400000 },
      },
      {
        label: 'Bending W_eff > W_el rejected',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: { effective_modulus: 1500000, elastic_modulus: 1400000 },
      },
      {
        label: 'Bending rho_v > 1.0 rejected',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: { rho_v: 1.1 },
      },
      {
        label: 'Bending web_section_modulus > governing modulus rejected',
        source: 'standards/en1993/gen1/cen/clauses/resistance/bending.cso.py',
        inputs: {
          section_class: 3,
          elastic_modulus: 1400000,
          web_section_modulus: 1500000,
        },
      },
      {
        label: 'hot_rolled_i S420 with EN 10025-2 rejected',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: { steel_grade: 420, en10025_part: 2 },
      },
      {
        label: 'hot_rolled_i negative rho_v rejected',
        source:
          'standards/en1993/gen1/cen/assemblies/hot_rolled_i/bending_ltb.cso.py',
        inputs: { rho_v: -0.1 },
      },
      {
        label: 'pfc S235 with EN 10025-3 rejected',
        source: 'standards/en1993/gen1/cen/assemblies/pfc/bending_ltb.cso.py',
        inputs: { steel_grade: 235, en10025_part: 3 },
      },
      {
        label: 'chs cold-formed t > 40mm rejected',
        source: 'standards/en1993/gen1/cen/assemblies/chs/bending_ltb.cso.py',
        inputs: {
          outside_diameter: 300,
          wall_thickness: 45,
          manufacturing_process: 2,
        },
      },
      {
        label: 'shs hot-finished h <= 4t rejected',
        source: 'standards/en1993/gen1/cen/assemblies/shs/bending_ltb.cso.py',
        inputs: {
          section_depth: 40,
          wall_thickness: 10,
          manufacturing_process: 1,
        },
      },
      {
        label: 'rhs zero buckling length rejected',
        source: 'standards/en1993/gen1/cen/assemblies/rhs/bending_ltb.cso.py',
        inputs: { buckling_length_lt: 0 },
      },
    ];

    for (const tc of invalidCases) {
      const outcome = verifyCase(
        tc.source,
        tc.inputs,
        tc.needsProjectRoot ?? true,
      );
      expect(outcome.status, `${tc.label} should reject`).not.toBe(0);
      expect(outcome.parsed.ok, `${tc.label} should report ok=false`).toBe(
        false,
      );
    }
  }, 120_000);

  test('non-duplicative physics invariants hold across Layer B and all 5 profiles', () => {
    const invariantScript = `
import math
import sys

sys.path.insert(0, ${JSON.stringify(workCalcs)})

from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.elastic_critical_moment import calculate as calc_mcr
from _cso_bindings.standards.en1993.gen1.cen.clauses.buckling.lateral_torsional import calculate as calc_ltb
from _cso_bindings.standards.en1993.gen1.cen.clauses.resistance.bending import calculate as calc_bend
from _cso_bindings.standards.en1993.gen1.cen.assemblies.hot_rolled_i.bending_ltb import calculate as i_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.welded_i.bending_ltb import calculate as welded_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.pfc.bending_ltb import calculate as pfc_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.chs.bending_ltb import calculate as chs_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.shs.bending_ltb import calculate as shs_bltb
from _cso_bindings.standards.en1993.gen1.cen.assemblies.rhs.bending_ltb import calculate as rhs_bltb
from _cso_bindings.standards.en1993.gen1.uk.assemblies.hot_rolled_i.bending_ltb import calculate as uk_i_bltb
from _cso_bindings.standards.en1993.gen1.uk.assemblies.welded_i.bending_ltb import calculate as uk_welded_bltb
from _cso_bindings.standards.en1993.gen1.uk.assemblies.pfc.bending_ltb import calculate as uk_pfc_bltb
from _cso_bindings.standards.en1993.gen1.uk.assemblies.rhs.bending_ltb import calculate as uk_rhs_bltb

# 1. Layer B M_cr monotonicity in L_cr (decreasing) and C_1 (increasing)
mcr_short = calc_mcr(buckling_length_lt=3000.0, moment_factor_c1=1.0)
mcr_long = calc_mcr(buckling_length_lt=8000.0, moment_factor_c1=1.0)
mcr_c1_high = calc_mcr(buckling_length_lt=8000.0, moment_factor_c1=1.5)
assert mcr_short["elastic_critical_moment"] > mcr_long["elastic_critical_moment"] > 0
assert mcr_c1_high["elastic_critical_moment"] > mcr_long["elastic_critical_moment"]

# 2. Layer B LTB bounds, f-modification behavior, and monotonicity in M_cr
for method in (1, 2):
    ltb_low = calc_ltb(elastic_critical_moment=150.0, ltb_method=method, moment_modification_kc=1.0)
    ltb_high = calc_ltb(elastic_critical_moment=600.0, ltb_method=method, moment_modification_kc=1.0)
    assert 0.0 < ltb_low["ltb_reduction_factor"] <= 1.0
    assert 0.0 < ltb_high["ltb_reduction_factor"] <= 1.0
    assert ltb_low["buckling_moment_resistance"] <= ltb_high["buckling_moment_resistance"]

ltb_r_base = calc_ltb(elastic_critical_moment=350.0, ltb_method=1, moment_modification_kc=1.0)
ltb_r_kc = calc_ltb(elastic_critical_moment=350.0, ltb_method=1, moment_modification_kc=0.75)
assert ltb_r_kc["modified_ltb_reduction_factor"] >= ltb_r_base["modified_ltb_reduction_factor"]
assert ltb_r_kc["modified_ltb_reduction_factor"] <= 1.0
assert ltb_r_kc["buckling_moment_resistance"] >= ltb_r_base["buckling_moment_resistance"]

# General case disables f-modification
ltb_g_base = calc_ltb(elastic_critical_moment=350.0, ltb_method=2, moment_modification_kc=1.0)
ltb_g_kc = calc_ltb(elastic_critical_moment=350.0, ltb_method=2, moment_modification_kc=0.75)
assert math.isclose(ltb_g_kc["moment_modification_factor"], 1.0, rel_tol=1e-12)
assert math.isclose(ltb_g_kc["buckling_moment_resistance"], ltb_g_base["buckling_moment_resistance"], rel_tol=1e-12)

# 3. Layer B bending resistance class ordering and high-shear monotonicity
b_c1 = calc_bend(section_class=1, plastic_modulus=1600000.0, elastic_modulus=1400000.0, effective_modulus=1100000.0)
b_c2 = calc_bend(section_class=2, plastic_modulus=1600000.0, elastic_modulus=1400000.0, effective_modulus=1100000.0)
b_c3 = calc_bend(section_class=3, plastic_modulus=1600000.0, elastic_modulus=1400000.0, effective_modulus=1100000.0)
b_c4 = calc_bend(section_class=4, plastic_modulus=1600000.0, elastic_modulus=1400000.0, effective_modulus=1100000.0)
assert math.isclose(b_c1["bending_resistance"], b_c2["bending_resistance"], rel_tol=1e-12)
assert b_c1["bending_resistance"] > b_c3["bending_resistance"] > b_c4["bending_resistance"] > 0

b_v0 = calc_bend(section_class=1, rho_v=0.0, web_section_modulus=300000.0)
b_v_web = calc_bend(section_class=1, rho_v=0.4, web_section_modulus=300000.0)
b_v_full = calc_bend(section_class=1, rho_v=0.4, web_section_modulus=0.0)
assert b_v0["bending_resistance"] > b_v_web["bending_resistance"] > b_v_full["bending_resistance"] > 0

# 4. Profile LTB invariants (M_b,Rd <= M_c,Rd, non-increasing in L_cr, non-decreasing in C_1, 0 < chi <= 1)
for fn, base in (
    (i_bltb, {"section_depth": 450.0, "section_width": 190.0, "web_thickness": 9.0, "flange_thickness": 14.0, "root_radius": 10.0}),
    (pfc_bltb, {"section_depth": 300.0, "section_width": 90.0, "web_thickness": 9.0, "flange_thickness": 15.5, "root_radius": 12.0}),
    (rhs_bltb, {"section_depth": 300.0, "section_width": 100.0, "wall_thickness": 8.0}),
):
    r_short = fn(**base, buckling_length_lt=2000.0, moment_factor_c1=1.0)
    r_mid = fn(**base, buckling_length_lt=8000.0, moment_factor_c1=1.0)
    r_long = fn(**base, buckling_length_lt=20000.0, moment_factor_c1=1.0)
    r_c1 = fn(**base, buckling_length_lt=12000.0, moment_factor_c1=1.5)
    r_c1_base = fn(**base, buckling_length_lt=12000.0, moment_factor_c1=1.0)

    for res in (r_short, r_mid, r_long, r_c1, r_c1_base):
        assert 0.0 < res["ltb_reduction_factor"] <= 1.0
        assert 0.0 < res["modified_ltb_reduction_factor"] <= 1.0
        assert res["buckling_moment_resistance"] <= res["bending_resistance"] + 1e-9
        assert res["governing_bending_resistance"] <= res["bending_resistance"] + 1e-9
        assert res["governing_bending_resistance"] <= res["buckling_moment_resistance"] + 1e-9

    assert r_short["buckling_moment_resistance"] >= r_mid["buckling_moment_resistance"] >= r_long["buckling_moment_resistance"]
    assert r_c1["buckling_moment_resistance"] >= r_c1_base["buckling_moment_resistance"]

# 5. Deep rolled I-section UK NA overlay (curve d for h/b > 3.1) is more conservative than CEN (curve c)
i_uk = uk_i_bltb(
    section_depth=1056.0,
    section_width=314.0,
    web_thickness=36.0,
    flange_thickness=64.0,
    root_radius=30.0,
    ltb_method=1,
    buckling_length_lt=10000.0,
)
i_cen = i_bltb(
    section_depth=1056.0,
    section_width=314.0,
    web_thickness=36.0,
    flange_thickness=64.0,
    root_radius=30.0,
    ltb_method=1,
    buckling_length_lt=10000.0,
)
assert i_uk["imperfection_factor_lt"] > i_cen["imperfection_factor_lt"]
assert i_uk["buckling_moment_resistance"] < i_cen["buckling_moment_resistance"]

# 5b. Welded I-section UK NA.2.17(b) overlay (0.2/1.0 and h/b > 3.1 Cl. 6.3.2.2 fallback) vs CEN (0.4/0.75)
w_uk_shallow = uk_welded_bltb(
    section_depth=400.0,
    section_width=240.0,
    web_thickness=10.0,
    flange_thickness=18.0,
    weld_throat=6.0,
    ltb_method=1,
    buckling_length_lt=6000.0,
)
w_cen_shallow = welded_bltb(
    section_depth=400.0,
    section_width=240.0,
    web_thickness=10.0,
    flange_thickness=18.0,
    weld_throat=6.0,
    ltb_method=1,
    buckling_length_lt=6000.0,
)
assert math.isclose(w_uk_shallow["imperfection_factor_lt"], 0.49, rel_tol=1e-12)
assert math.isclose(w_cen_shallow["imperfection_factor_lt"], 0.49, rel_tol=1e-12)
assert w_uk_shallow["buckling_moment_resistance"] < w_cen_shallow["buckling_moment_resistance"]

w_uk_deep_m1 = uk_welded_bltb(
    section_depth=800.0,
    section_width=220.0,
    web_thickness=12.0,
    flange_thickness=22.0,
    weld_throat=6.0,
    ltb_method=1,
    moment_modification_kc=0.75,
    buckling_length_lt=6000.0,
)
w_uk_deep_m2 = uk_welded_bltb(
    section_depth=800.0,
    section_width=220.0,
    web_thickness=12.0,
    flange_thickness=22.0,
    weld_throat=6.0,
    ltb_method=2,
    moment_modification_kc=0.75,
    buckling_length_lt=6000.0,
)
assert math.isclose(w_uk_deep_m1["imperfection_factor_lt"], 0.76, rel_tol=1e-12)
assert math.isclose(
    w_uk_deep_m1["buckling_moment_resistance"],
    w_uk_deep_m2["buckling_moment_resistance"],
    rel_tol=1e-12,
)

# 6. RHS limiting length L_c invariant: L_cr <= L_c -> chi_LT == 1; L_cr > L_c -> chi_LT < 1
rhs_probe = rhs_bltb(section_depth=300.0, section_width=100.0, wall_thickness=8.0, buckling_length_lt=5000.0)
l_c = rhs_probe["ltb_limiting_length"]
assert l_c > 0
rhs_below = rhs_bltb(section_depth=300.0, section_width=100.0, wall_thickness=8.0, buckling_length_lt=0.95 * l_c)
rhs_above = rhs_bltb(section_depth=300.0, section_width=100.0, wall_thickness=8.0, buckling_length_lt=1.5 * l_c)
assert math.isclose(rhs_below["ltb_reduction_factor"], 1.0, rel_tol=1e-12)
assert rhs_above["ltb_reduction_factor"] < 1.0

# 7. CHS and SHS LTB insusceptibility: chi_LT == 1 and M_b,Rd == M_c,Rd == M_Rd
for fn, kw in (
    (chs_bltb, {"outside_diameter": 168.3, "wall_thickness": 6.3}),
    (chs_bltb, {"outside_diameter": 508.0, "wall_thickness": 5.0, "manufacturing_process": 2, "shell_length": 6000.0}),
    (shs_bltb, {"section_depth": 200.0, "wall_thickness": 10.0}),
    (shs_bltb, {"section_depth": 320.0, "wall_thickness": 5.0, "manufacturing_process": 2}),
):
    res = fn(**kw)
    assert math.isclose(res["ltb_reduction_factor"], 1.0, rel_tol=1e-12)
    assert math.isclose(res["buckling_moment_resistance"], res["bending_resistance"], rel_tol=1e-12)
    assert math.isclose(res["governing_bending_resistance"], res["bending_resistance"], rel_tol=1e-12)

# 8. Degenerate symmetry: RHS(h = b) == SHS(h) across EN 10210/10219, Class 1/4, and long span
for proc in (1, 2):
    for h, t in ((200.0, 10.0), (320.0, 5.0)):
        s_res = shs_bltb(section_depth=h, wall_thickness=t, manufacturing_process=proc)
        r_res = rhs_bltb(
            section_depth=h,
            section_width=h,
            wall_thickness=t,
            manufacturing_process=proc,
            buckling_length_lt=30000.0,
        )
        assert r_res["section_class"] == s_res["section_class"]
        for key in (
            "governing_section_modulus",
            "unreduced_bending_resistance",
            "bending_resistance",
            "ltb_reduction_factor",
            "buckling_moment_resistance",
            "governing_bending_resistance",
        ):
            assert math.isclose(r_res[key], s_res[key], rel_tol=1e-12), f"RHS(h=b)==SHS mismatch on {key}"

# 9. PFC UK NA.2.17 overlay invariant: constant curve d across all h/b ratios, and UK NA Cl. 6.3.2.3 >= CEN Cl. 6.3.2.2 general case
pfc_uk_shallow = uk_pfc_bltb(
    section_depth=180.0,
    section_width=100.0,
    web_thickness=8.0,
    flange_thickness=12.0,
    root_radius=10.0,
    ltb_method=1,
    buckling_length_lt=6000.0,
)
pfc_uk_mid = uk_pfc_bltb(
    section_depth=260.0,
    section_width=90.0,
    web_thickness=10.0,
    flange_thickness=14.0,
    root_radius=12.0,
    ltb_method=1,
    buckling_length_lt=6000.0,
)
pfc_uk_deep = uk_pfc_bltb(
    section_depth=430.0,
    section_width=100.0,
    web_thickness=11.0,
    flange_thickness=19.0,
    root_radius=15.0,
    ltb_method=1,
    buckling_length_lt=6000.0,
)
pfc_gen_shallow = uk_pfc_bltb(
    section_depth=180.0,
    section_width=100.0,
    web_thickness=8.0,
    flange_thickness=12.0,
    root_radius=10.0,
    ltb_method=2,
    buckling_length_lt=6000.0,
)
pfc_cen_shallow = pfc_bltb(
    section_depth=180.0,
    section_width=100.0,
    web_thickness=8.0,
    flange_thickness=12.0,
    root_radius=10.0,
    buckling_length_lt=6000.0,
)
assert math.isclose(pfc_uk_shallow["imperfection_factor_lt"], pfc_uk_mid["imperfection_factor_lt"], rel_tol=1e-12)
assert math.isclose(pfc_uk_mid["imperfection_factor_lt"], pfc_uk_deep["imperfection_factor_lt"], rel_tol=1e-12)
assert math.isclose(pfc_uk_shallow["imperfection_factor_lt"], pfc_gen_shallow["imperfection_factor_lt"], rel_tol=1e-12)
assert pfc_uk_shallow["buckling_moment_resistance"] > pfc_gen_shallow["buckling_moment_resistance"]
assert math.isclose(pfc_cen_shallow["buckling_moment_resistance"], pfc_gen_shallow["buckling_moment_resistance"], rel_tol=1e-12)

# 10. RHS UK NA.2.17 hollow-section overlay curve ordering and buckling resistance invariants
rhs_hf_le2 = uk_rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, ltb_method=1, buckling_length_lt=20000.0)
rhs_hf_mid = uk_rhs_bltb(section_depth=300.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, ltb_method=1, buckling_length_lt=20000.0)
rhs_hf_gt31 = uk_rhs_bltb(section_depth=350.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, ltb_method=1, buckling_length_lt=20000.0)
rhs_cf_le2 = uk_rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=2, ltb_method=1, buckling_length_lt=20000.0)
rhs_cf_gt2 = uk_rhs_bltb(section_depth=300.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=2, ltb_method=1, buckling_length_lt=20000.0)
rhs_gen_le2 = uk_rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, ltb_method=2, buckling_length_lt=20000.0)
rhs_cen_le2 = rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, buckling_length_lt=20000.0)

assert rhs_hf_le2["imperfection_factor_lt"] < rhs_hf_mid["imperfection_factor_lt"] < rhs_hf_gt31["imperfection_factor_lt"]
assert rhs_cf_le2["imperfection_factor_lt"] < rhs_cf_gt2["imperfection_factor_lt"]
assert math.isclose(rhs_cf_le2["imperfection_factor_lt"], rhs_hf_mid["imperfection_factor_lt"], rel_tol=1e-12)
assert math.isclose(rhs_cf_gt2["imperfection_factor_lt"], rhs_hf_gt31["imperfection_factor_lt"], rel_tol=1e-12)
assert math.isclose(rhs_hf_gt31["imperfection_factor_lt"], rhs_gen_le2["imperfection_factor_lt"], rel_tol=1e-12)
assert math.isclose(rhs_cen_le2["imperfection_factor_lt"], rhs_gen_le2["imperfection_factor_lt"], rel_tol=1e-12)

# Slender buckled span (> L_c,LT) at equal geometry & grade: UK NA hot-finished (curve b) > cold-formed (curve c) > CEN general case
l_c_uk = max(rhs_hf_le2["ltb_limiting_length"], rhs_cf_le2["ltb_limiting_length"])
l_slender = 2.0 * l_c_uk
rhs_uk_hf_slender = uk_rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, ltb_method=1, buckling_length_lt=l_slender)
rhs_uk_cf_slender = uk_rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=2, ltb_method=1, buckling_length_lt=l_slender)
rhs_cen_hf_slender = rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=1, buckling_length_lt=l_slender)
rhs_cen_cf_slender = rhs_bltb(section_depth=200.0, section_width=100.0, wall_thickness=8.0, manufacturing_process=2, buckling_length_lt=l_slender)

assert rhs_uk_hf_slender["buckling_moment_resistance"] > rhs_uk_cf_slender["buckling_moment_resistance"]
assert rhs_uk_hf_slender["buckling_moment_resistance"] > rhs_cen_hf_slender["buckling_moment_resistance"]
assert rhs_uk_cf_slender["buckling_moment_resistance"] > rhs_cen_cf_slender["buckling_moment_resistance"]

print("ALL_BENDING_LTB_INVARIANTS_OK")
`;
    const run = spawnSync(python, ['-c', invariantScript], {
      cwd: tempDir,
      encoding: 'utf8',
    });
    expect(run.status, `${run.stdout}\n${run.stderr}`).toBe(0);
    expect(run.stdout).toContain('ALL_BENDING_LTB_INVARIANTS_OK');
  }, 60_000);
});
